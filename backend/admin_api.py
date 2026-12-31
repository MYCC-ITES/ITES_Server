"""Admin API: WebAuthn registration/login, sessions, invites and audit."""

from __future__ import annotations

import json
import re
import threading
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote

from flask import Blueprint, current_app, g, jsonify, request
from psycopg import sql
from psycopg.errors import UniqueViolation
from webauthn import (
    base64url_to_bytes,
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers.structs import (
    AttestationConveyancePreference,
    AuthenticatorSelectionCriteria,
    AuthenticatorTransport,
    CredentialDeviceType,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from . import auth, content_assistant, db, media, ratelimit, recruitment
from . import content_repo as repo
from .api import fail, ok
from .richtext import clean_body

admin_bp = Blueprint("admin_api", __name__, url_prefix="/api/admin")

# 匿名方可在登录前创建待验证仪式，限制服务端同时挂起的数量。
MAX_PENDING_CEREMONIES = 1000
MAX_PENDING_CEREMONIES_PER_IP = 50

# ---------- helpers ----------


def _body() -> dict:
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        raise auth.AuthError("invalid_json", "请求体必须是 JSON 对象", 400)
    return payload


def _ceremony_id(value) -> uuid.UUID:
    try:
        return uuid.UUID(str(value))
    except (TypeError, ValueError) as exc:
        raise auth.AuthError("invalid_ceremony", "校验会话无效", 400) from exc


def _origin_guard() -> None:
    auth.require_origin()


def _rate(key: str, limit: int = 20, window: int = 60) -> None:
    retry_after = ratelimit.consume(f"{key}:{auth.client_ip()}", limit, window)
    if retry_after:
        raise auth.AuthError(
            "rate_limited",
            "操作过于频繁，请稍后再试",
            429,
            retry_after=retry_after,
        )


def _create_ceremony(
    conn,
    kind: str,
    challenge: bytes,
    *,
    admin_id: uuid.UUID | None = None,
    invite_id: uuid.UUID | None = None,
) -> uuid.UUID:
    conn.execute("DELETE FROM webauthn_ceremonies WHERE expires_at < now()")
    pending = conn.execute(
        """
        SELECT COUNT(*) AS n
          FROM webauthn_ceremonies
         WHERE used_at IS NULL AND expires_at > now()
        """
    ).fetchone()["n"]
    ip = auth.client_ip() or None
    per_ip = 0
    if ip:
        per_ip = conn.execute(
            """
            SELECT COUNT(*) AS n
              FROM webauthn_ceremonies
             WHERE used_at IS NULL AND expires_at > now() AND ip = %s
            """,
            (ip,),
        ).fetchone()["n"]
    if pending >= MAX_PENDING_CEREMONIES or per_ip >= MAX_PENDING_CEREMONIES_PER_IP:
        raise auth.AuthError(
            "rate_limited",
            "待验证的请求过多，请稍后再试",
            429,
            retry_after=60,
        )
    ceremony_id = uuid.uuid4()
    conn.execute(
        """
        INSERT INTO webauthn_ceremonies
            (id, kind, challenge, admin_id, invite_id, ip, user_agent, expires_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            ceremony_id,
            kind,
            challenge,
            admin_id,
            invite_id,
            auth.client_ip() or None,
            auth.user_agent() or None,
            datetime.now(timezone.utc) + timedelta(seconds=auth.CEREMONY_TTL_SECONDS),
        ),
    )
    return ceremony_id


def _consume_ceremony(conn, ceremony_id: uuid.UUID, kind: str) -> dict:
    row = conn.execute(
        """
        UPDATE webauthn_ceremonies
           SET used_at = now()
         WHERE id = %s AND kind = %s AND used_at IS NULL AND expires_at > now()
        RETURNING id, challenge, admin_id, invite_id
        """,
        (ceremony_id, kind),
    ).fetchone()
    if row is None:
        raise auth.AuthError("invalid_ceremony", "校验会话已失效，请重试", 400)
    return row


def _credential_descriptors(rows) -> list[PublicKeyCredentialDescriptor]:
    descriptors = []
    allowed = {item.value for item in AuthenticatorTransport}
    for row in rows:
        transports = []
        for transport in row.get("transports") or []:
            if transport in allowed:
                transports.append(AuthenticatorTransport(transport))
        descriptors.append(
            PublicKeyCredentialDescriptor(
                id=bytes(row["credential_id"]),
                transports=transports or None,
            )
        )
    return descriptors


def _aaguid(value) -> uuid.UUID | None:
    try:
        return uuid.UUID(str(value))
    except (TypeError, ValueError):
        return None


def _transports(credential: dict) -> list[str]:
    response = credential.get("response") if isinstance(credential, dict) else None
    values = response.get("transports") if isinstance(response, dict) else None
    if not isinstance(values, list):
        return []
    return [str(item) for item in values if isinstance(item, str)][:8]


def _credential_public_key(value) -> bytes:
    if isinstance(value, memoryview):
        return value.tobytes()
    if isinstance(value, bytearray):
        return bytes(value)
    return value


def _audit_failure(action: str, detail: dict) -> None:
    # 失败审计必须独立提交，否则会被登录事务回滚掉。
    with db._connect(db._dsn(), autocommit=True) as audit_conn:
        auth.audit(
            audit_conn,
            action,
            detail=detail,
            ip=auth.client_ip() or None,
            ua=auth.user_agent() or None,
        )


def _fail_from(exc: auth.AuthError):
    response = fail(exc.code, exc.message, exc.status)
    if exc.retry_after:
        response[0].headers["Retry-After"] = str(exc.retry_after)
    return response


# ---------- WebAuthn registration ----------


@admin_bp.post("/webauthn/register/options")
def register_options():
    try:
        _origin_guard()
        _rate("admin-register-options", 20, 60)
        payload = _body()
        token = str(payload.get("token", "")).strip()
        if not token:
            raise auth.AuthError("invalid_invite", "绑定链接无效或已过期", 400)
        if not auth.rp_id():
            raise auth.AuthError("server_config", "管理台未配置 RP ID", 500)

        conn = db.get_db()
        invite = conn.execute(
            """
            SELECT i.id AS invite_id, i.admin_id, a.handle, a.display_name, a.role
            FROM admin_invites i
            JOIN admins a ON a.id = i.admin_id
            WHERE i.token_hash = %s
              AND i.used_at IS NULL
              AND i.revoked_at IS NULL
              AND i.expires_at > now()
              AND a.status = 'active'
            """,
            (auth.hash_token(token),),
        ).fetchone()
        if invite is None:
            raise auth.AuthError("invalid_invite", "绑定链接无效或已过期", 400)

        existing = conn.execute(
            "SELECT credential_id, transports FROM admin_credentials WHERE admin_id = %s",
            (invite["admin_id"],),
        ).fetchall()
        options = generate_registration_options(
            rp_id=auth.rp_id(),
            rp_name=auth.rp_name(),
            user_id=invite["admin_id"].bytes,
            user_name=invite["handle"],
            user_display_name=invite["display_name"],
            exclude_credentials=_credential_descriptors(existing),
            authenticator_selection=AuthenticatorSelectionCriteria(
                resident_key=ResidentKeyRequirement.REQUIRED,
                require_resident_key=True,
                user_verification=UserVerificationRequirement.REQUIRED,
            ),
            attestation=AttestationConveyancePreference.NONE,
        )
        ceremony_id = _create_ceremony(
            conn,
            "register",
            options.challenge,
            admin_id=invite["admin_id"],
            invite_id=invite["invite_id"],
        )
        conn.commit()
        return ok(
            {
                "ceremony_id": str(ceremony_id),
                "publicKey": json.loads(options_to_json(options)),
            }
        )
    except auth.AuthError as exc:
        return _fail_from(exc)


@admin_bp.post("/webauthn/register/verify")
def register_verify():
    try:
        _origin_guard()
        _rate("admin-register-verify", 30, 60)
        payload = _body()
        ceremony_id = _ceremony_id(payload.get("ceremony_id"))
        credential = payload.get("credential")
        if not isinstance(credential, dict):
            raise auth.AuthError("invalid_credential", "注册凭据格式错误", 400)
        label = str(payload.get("label", "")).strip()[:64] or "通行密钥"

        conn = db.get_db()
        try:
            with conn.transaction():
                ceremony = _consume_ceremony(conn, ceremony_id, "register")
                if ceremony["invite_id"] is None or ceremony["admin_id"] is None:
                    raise auth.AuthError("invalid_ceremony", "校验会话无效", 400)
                invite = conn.execute(
                    """
                    SELECT i.id, i.admin_id, a.handle, a.display_name, a.role
                    FROM admin_invites i
                    JOIN admins a ON a.id = i.admin_id
                    WHERE i.id = %s
                      AND i.used_at IS NULL
                      AND i.revoked_at IS NULL
                      AND i.expires_at > now()
                      AND a.status = 'active'
                    FOR UPDATE OF i
                    """,
                    (ceremony["invite_id"],),
                ).fetchone()
                if invite is None:
                    raise auth.AuthError("invalid_invite", "绑定链接已失效", 409)

                verified = verify_registration_response(
                    credential=credential,
                    expected_challenge=bytes(ceremony["challenge"]),
                    expected_rp_id=auth.rp_id(),
                    expected_origin=auth.origins(),
                    require_user_verification=True,
                )

                inserted = conn.execute(
                    """
                    INSERT INTO admin_credentials
                        (admin_id, credential_id, public_key, sign_count, transports,
                         aaguid, backup_eligible, backup_state, label)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (credential_id) DO NOTHING
                    RETURNING id
                    """,
                    (
                        invite["admin_id"],
                        verified.credential_id,
                        verified.credential_public_key,
                        verified.sign_count,
                        _transports(credential),
                        _aaguid(verified.aaguid),
                        verified.credential_device_type == CredentialDeviceType.MULTI_DEVICE,
                        bool(verified.credential_backed_up),
                        label,
                    ),
                ).fetchone()
                if inserted is None:
                    raise auth.AuthError("credential_exists", "这把密钥已经绑定过", 409)

                used = conn.execute(
                    """
                    UPDATE admin_invites
                       SET used_at = now()
                     WHERE id = %s AND used_at IS NULL
                    RETURNING id
                    """,
                    (invite["id"],),
                ).fetchone()
                if used is None:
                    raise auth.AuthError("invite_used", "绑定链接已被使用", 409)

                conn.execute(
                    "UPDATE admins SET last_login_at = now() WHERE id = %s",
                    (invite["admin_id"],),
                )
                token, csrf, _session_id = auth.create_session(conn, invite["admin_id"])
                auth.audit(
                    conn,
                    "admin.bind_passkey",
                    actor_admin_id=invite["admin_id"],
                    entity="admin_credential",
                    entity_id=str(inserted["id"]),
                    detail={"label": label},
                    ip=auth.client_ip() or None,
                    ua=auth.user_agent() or None,
                )
                response = jsonify(
                    ok=True,
                    data={
                        "csrf_token": csrf,
                        "admin": {
                            "id": str(invite["admin_id"]),
                            "handle": invite["handle"],
                            "display_name": invite["display_name"],
                            "role": invite["role"],
                        },
                    },
                )
                auth.set_session_cookie(response, token)
                return response, 200
        except auth.AuthError:
            raise
    except auth.AuthError as exc:
        return _fail_from(exc)
    except Exception as exc:  # pragma: no cover - invalid WebAuthn payloads
        current_app.logger.warning("registration failed: %s", exc)
        return fail("webauthn_failed", "密钥注册验证失败", 400)


# ---------- WebAuthn login ----------


@admin_bp.post("/webauthn/login/options")
def login_options():
    try:
        _origin_guard()
        _rate("admin-login-options", 30, 60)
        # 该端点在登录前调用：空请求体保持兼容，非空时必须能解析为 JSON 对象。
        # handle 仅为历史兼容保留，发现式凭据流程不会使用它。
        if request.get_data(cache=True).strip():
            if not isinstance(request.get_json(silent=True), dict):
                raise auth.AuthError("invalid_json", "请求体必须是 JSON 对象", 400)
        if not auth.rp_id():
            raise auth.AuthError("server_config", "管理台未配置 RP ID", 500)
        # 忽略 handle：统一走 discoverable credential 流程，避免通过
        # allowCredentials 的形状差异枚举管理员 handle。
        options = generate_authentication_options(
            rp_id=auth.rp_id(),
            user_verification=UserVerificationRequirement.REQUIRED,
        )
        conn = db.get_db()
        ceremony_id = _create_ceremony(conn, "login", options.challenge)
        conn.commit()
        public_key = json.loads(options_to_json(options))
        public_key.pop("allowCredentials", None)
        return ok(
            {
                "ceremony_id": str(ceremony_id),
                "publicKey": public_key,
            }
        )
    except auth.AuthError as exc:
        return _fail_from(exc)


@admin_bp.post("/webauthn/login/verify")
def login_verify():
    try:
        _origin_guard()
        _rate("admin-login-verify", 30, 60)
        payload = _body()
        ceremony_id = _ceremony_id(payload.get("ceremony_id"))
        credential = payload.get("credential")
        if not isinstance(credential, dict):
            raise auth.AuthError("invalid_credential", "登录凭据格式错误", 400)
        try:
            raw_id = base64url_to_bytes(str(credential.get("rawId", "")))
        except Exception as exc:
            raise auth.AuthError("invalid_credential", "登录凭据格式错误", 400) from exc

        conn = db.get_db()
        try:
            with conn.transaction():
                ceremony = _consume_ceremony(conn, ceremony_id, "login")
                row = conn.execute(
                    """
                    SELECT c.id, c.admin_id, c.public_key, c.sign_count,
                           a.handle, a.display_name, a.role, a.status
                    FROM admin_credentials c
                    JOIN admins a ON a.id = c.admin_id
                    WHERE c.credential_id = %s
                    """,
                    (raw_id,),
                ).fetchone()
                if row is None or row["status"] != "active":
                    _audit_failure("admin.login_failed", {"reason": "unknown_credential"})
                    raise auth.AuthError("login_failed", "密钥验证失败", 401)

                try:
                    verified = verify_authentication_response(
                        credential=credential,
                        expected_challenge=bytes(ceremony["challenge"]),
                        expected_rp_id=auth.rp_id(),
                        expected_origin=auth.origins(),
                        credential_public_key=_credential_public_key(row["public_key"]),
                        credential_current_sign_count=int(row["sign_count"] or 0),
                        require_user_verification=True,
                    )
                except Exception as exc:
                    _audit_failure("admin.login_failed", {"reason": "verify_error"})
                    current_app.logger.warning("authentication failed: %s", exc)
                    raise auth.AuthError("login_failed", "密钥验证失败", 401) from exc

                stored = int(row["sign_count"] or 0)
                new_count = int(verified.new_sign_count or 0)
                if stored > 0 and new_count > 0 and new_count <= stored:
                    _audit_failure("admin.login_failed", {"reason": "sign_count"})
                    raise auth.AuthError("login_failed", "密钥验证失败", 401)

                conn.execute(
                    """
                    UPDATE admin_credentials
                       SET sign_count = GREATEST(sign_count, %s),
                           last_used_at = now(),
                           backup_state = %s
                     WHERE id = %s
                    """,
                    (new_count, bool(verified.credential_backed_up), row["id"]),
                )
                conn.execute(
                    "UPDATE admins SET last_login_at = now() WHERE id = %s",
                    (row["admin_id"],),
                )
                token, csrf, _session_id = auth.create_session(conn, row["admin_id"])
                auth.audit(
                    conn,
                    "admin.login",
                    actor_admin_id=row["admin_id"],
                    detail={"credential_id": str(row["id"])},
                    ip=auth.client_ip() or None,
                    ua=auth.user_agent() or None,
                )
        except auth.AuthError:
            raise
        response = jsonify(
            ok=True,
            data={
                "csrf_token": csrf,
                "admin": {
                    "id": str(row["admin_id"]),
                    "handle": row["handle"],
                    "display_name": row["display_name"],
                    "role": row["role"],
                },
            },
        )
        auth.set_session_cookie(response, token)
        return response, 200
    except auth.AuthError as exc:
        return _fail_from(exc)
    except Exception as exc:  # pragma: no cover - invalid WebAuthn payloads
        current_app.logger.warning("login failed: %s", exc)
        return fail("webauthn_failed", "密钥登录验证失败", 400)


# ---------- session ----------


@admin_bp.get("/session")
@auth.session_required
def session_info():
    session = g.admin_session
    return ok(
        {
            "admin": g.admin,
            "csrf_token": session["csrf_token"],
            "public_base_url": current_app.config.get("PUBLIC_BASE_URL", ""),
            "assistant": {
                "configured": bool(str(current_app.config.get("OCGA_API_KEY") or "").strip()),
                "max_files": int(
                    current_app.config.get(
                        "ASSISTANT_MAX_FILES",
                        content_assistant.DEFAULT_MAX_FILES,
                    )
                ),
                "max_file_bytes": int(
                    current_app.config.get(
                        "ASSISTANT_MAX_FILE_BYTES",
                        content_assistant.DEFAULT_MAX_FILE_BYTES,
                    )
                ),
                "max_total_bytes": int(
                    current_app.config.get(
                        "ASSISTANT_MAX_TOTAL_BYTES",
                        content_assistant.DEFAULT_MAX_TOTAL_BYTES,
                    )
                ),
            },
            "session": {
                "id": session["id"],
                "created_at": session["created_at"].isoformat(),
                "last_seen_at": session["last_seen_at"].isoformat(),
                "idle_expires_at": session["idle_expires_at"].isoformat(),
                "absolute_expires_at": session["absolute_expires_at"].isoformat(),
            },
        }
    )


@admin_bp.post("/logout")
@auth.session_required
def logout():
    conn = db.get_db()
    conn.execute(
        "UPDATE admin_sessions SET revoked_at = now() WHERE id = %s",
        (uuid.UUID(g.admin_session["id"]),),
    )
    auth.audit(
        conn,
        "admin.logout",
        actor_admin_id=uuid.UUID(g.admin["id"]),
        ip=auth.client_ip() or None,
        ua=auth.user_agent() or None,
    )
    conn.commit()
    response = jsonify(ok=True, data={"logged_out": True})
    auth.clear_session_cookie(response)
    return response


@admin_bp.get("/sessions")
@auth.session_required
def sessions_list():
    conn = db.get_db()
    rows = conn.execute(
        """
        SELECT id, ip, user_agent, created_at, last_seen_at, revoked_at
        FROM admin_sessions
        WHERE admin_id = %s
        ORDER BY created_at DESC
        LIMIT 50
        """,
        (uuid.UUID(g.admin["id"]),),
    ).fetchall()
    items = []
    for row in rows:
        items.append(
            {
                "id": str(row["id"]),
                "ip": str(row["ip"]) if row["ip"] else None,
                "user_agent": row["user_agent"],
                "created_at": row["created_at"].isoformat(),
                "last_seen_at": row["last_seen_at"].isoformat(),
                "revoked": row["revoked_at"] is not None,
                "current": str(row["id"]) == g.admin_session["id"],
            }
        )
    return ok(items)


@admin_bp.delete("/sessions/<session_id>")
@auth.session_required
def session_revoke(session_id: str):
    try:
        target_id = uuid.UUID(session_id)
    except ValueError:
        return fail("invalid_session", "会话不存在", 404)
    conn = db.get_db()
    row = conn.execute(
        "SELECT id, admin_id FROM admin_sessions WHERE id = %s",
        (target_id,),
    ).fetchone()
    if row is None:
        return fail("not_found", "会话不存在", 404)
    if str(row["admin_id"]) != g.admin["id"] and g.admin["role"] != "owner":
        return fail("forbidden", "权限不足", 403)
    conn.execute("UPDATE admin_sessions SET revoked_at = now() WHERE id = %s", (target_id,))
    auth.audit(
        conn,
        "admin.revoke_session",
        actor_admin_id=uuid.UUID(g.admin["id"]),
        entity="admin_session",
        entity_id=str(target_id),
        ip=auth.client_ip() or None,
        ua=auth.user_agent() or None,
    )
    conn.commit()
    response = jsonify(ok=True, data={"revoked": str(target_id)})
    if str(target_id) == g.admin_session["id"]:
        auth.clear_session_cookie(response)
    return response


# ---------- administrators (owner) ----------


@admin_bp.get("/admins")
@auth.session_required
@auth.role_required("owner")
def admins_list():
    conn = db.get_db()
    rows = conn.execute(
        """
        SELECT a.id, a.handle, a.display_name, a.role, a.status, a.created_at,
               a.last_login_at,
               (SELECT count(*) FROM admin_credentials c WHERE c.admin_id = a.id) AS keys,
               (SELECT count(*) FROM admin_sessions s
                 WHERE s.admin_id = a.id AND s.revoked_at IS NULL
                   AND s.idle_expires_at > now()) AS active_sessions
        FROM admins a
        ORDER BY a.created_at
        """
    ).fetchall()
    return ok(
        [
            {
                "id": str(row["id"]),
                "handle": row["handle"],
                "display_name": row["display_name"],
                "role": row["role"],
                "status": row["status"],
                "created_at": row["created_at"].isoformat(),
                "last_login_at": row["last_login_at"].isoformat() if row["last_login_at"] else None,
                "keys": row["keys"],
                "active_sessions": row["active_sessions"],
            }
            for row in rows
        ]
    )


@admin_bp.post("/invites")
@auth.session_required
@auth.role_required("owner")
def invite_create():
    try:
        payload = _body()
        try:
            admin_id = uuid.UUID(str(payload.get("admin_id", "")))
        except ValueError as exc:
            raise auth.AuthError("invalid_admin", "管理员不存在", 404) from exc
        conn = db.get_db()
        row = conn.execute(
            "SELECT id, status FROM admins WHERE id = %s",
            (admin_id,),
        ).fetchone()
        if row is None or row["status"] != "active":
            raise auth.AuthError("invalid_admin", "管理员不存在或已禁用", 404)
        token = auth.create_invite(
            conn,
            admin_id,
            purpose="rebind",
            created_by=uuid.UUID(g.admin["id"]),
            ttl_minutes=10,
        )
        auth.audit(
            conn,
            "admin.create_invite",
            actor_admin_id=uuid.UUID(g.admin["id"]),
            entity="admin",
            entity_id=str(admin_id),
            ip=auth.client_ip() or None,
            ua=auth.user_agent() or None,
        )
        conn.commit()
        return ok(
            {
                "url": auth.invite_url(token),
                "expires_in": 600,
            },
            201,
        )
    except auth.AuthError as exc:
        return _fail_from(exc)


def _credential_row(row) -> dict:
    return {
        "id": str(row["id"]),
        "label": row["label"],
        "transports": list(row["transports"] or []),
        "created_at": row["created_at"].isoformat(),
        "last_used_at": row["last_used_at"].isoformat() if row["last_used_at"] else None,
        "backup_eligible": bool(row["backup_eligible"]),
        "backup_state": bool(row["backup_state"]),
        "aaguid": str(row["aaguid"]) if row["aaguid"] else None,
    }


@admin_bp.get("/admins/<admin_id>/credentials")
@auth.session_required
@auth.role_required("owner")
def admin_credentials_list(admin_id: str):
    try:
        target = uuid.UUID(admin_id)
    except ValueError:
        return fail("not_found", "管理员不存在", 404)
    conn = db.get_db()
    admin_row = conn.execute(
        "SELECT handle, display_name, role, status FROM admins WHERE id = %s",
        (target,),
    ).fetchone()
    if admin_row is None:
        return fail("not_found", "管理员不存在", 404)
    rows = conn.execute(
        """
        SELECT id, label, transports, created_at, last_used_at,
               backup_eligible, backup_state, aaguid
        FROM admin_credentials
        WHERE admin_id = %s
        ORDER BY created_at
        """,
        (target,),
    ).fetchall()
    return ok(
        {
            "admin": {
                "id": str(target),
                "handle": admin_row["handle"],
                "display_name": admin_row["display_name"],
                "role": admin_row["role"],
                "status": admin_row["status"],
            },
            "items": [_credential_row(row) for row in rows],
        }
    )


@admin_bp.delete("/credentials/<credential_id>")
@auth.session_required
@auth.role_required("owner")
def admin_credential_revoke(credential_id: str):
    try:
        target = uuid.UUID(credential_id)
    except ValueError:
        return fail("not_found", "通行密钥不存在", 404)
    conn = db.get_db()
    row = conn.execute(
        """
        DELETE FROM admin_credentials
        WHERE id = %s
        RETURNING id, admin_id, label, credential_id
        """,
        (target,),
    ).fetchone()
    if row is None:
        return fail("not_found", "通行密钥不存在", 404)
    auth.audit(
        conn,
        "admin.revoke_credential",
        actor_admin_id=uuid.UUID(g.admin["id"]),
        entity="admin_credential",
        entity_id=str(row["id"]),
        detail={"admin_id": str(row["admin_id"]), "label": row["label"]},
        ip=auth.client_ip() or None,
        ua=auth.user_agent() or None,
    )
    conn.commit()
    return ok({"revoked": str(row["id"]), "admin_id": str(row["admin_id"])})


# ---------- contact messages ----------


def _message_notification(row) -> dict | None:
    status = row.get("notification_status")
    if not status:
        return None
    return {
        "status": status,
        "attempts": int(row.get("notification_attempts") or 0),
        "max_attempts": int(row.get("notification_max_attempts") or 0),
        "last_error": row.get("notification_last_error") or "",
        "next_attempt_at": (
            row["notification_next_attempt_at"].isoformat()
            if row.get("notification_next_attempt_at")
            else None
        ),
        "sent_at": (
            row["notification_sent_at"].isoformat() if row.get("notification_sent_at") else None
        ),
    }


def _message_row(row, *, include_body: bool) -> dict:
    data = {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "subject": row["subject"],
        "created_at": row["created_at"].isoformat(),
        "read_at": row["read_at"].isoformat() if row["read_at"] else None,
        "archived_at": row["archived_at"].isoformat() if row["archived_at"] else None,
        "notification": _message_notification(row),
    }
    if include_body:
        data["message"] = row["message"]
    else:
        data["excerpt"] = row["message"][:160]
    return data


MESSAGE_FILTER_SQL = {
    "inbox": "m.archived_at IS NULL",
    "unread": "m.archived_at IS NULL AND m.read_at IS NULL",
    "read": "m.archived_at IS NULL AND m.read_at IS NOT NULL",
    "archived": "m.archived_at IS NOT NULL",
    "all": "TRUE",
    # 兼容旧查询参数 unread=1&archived=1：未读且包含已归档。
    "unread_all": "m.read_at IS NULL",
}


def _message_status_filter() -> str | None:
    raw_status = request.args.get("status")
    if raw_status is not None:
        status = raw_status.strip().lower() or "inbox"
        return status if status in MESSAGE_FILTER_SQL else None
    unread_only = request.args.get("unread", "").lower() in {"1", "true", "yes"}
    include_archived = request.args.get("archived", "").lower() in {"1", "true", "yes"}
    if unread_only and include_archived:
        return "unread_all"
    if unread_only:
        return "unread"
    return "all" if include_archived else "inbox"


def _message_where(status: str, query: str) -> tuple[sql.Composed, list[str]]:
    """Build a fixed filter clause list and keep user search text in parameters."""
    clauses = [sql.SQL(MESSAGE_FILTER_SQL[status])]
    params: list[str] = []
    if query:
        pattern = f"%{query}%"
        clauses.extend(
            [
                sql.SQL(" AND "),
                sql.SQL(
                    "(m.name ILIKE %s OR m.email ILIKE %s OR m.subject ILIKE %s "
                    "OR m.message ILIKE %s)"
                ),
            ]
        )
        params.extend([pattern, pattern, pattern, pattern])
    return sql.Composed(clauses), params


@admin_bp.get("/messages")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_messages():
    try:
        page = max(1, int(request.args.get("page", "1")))
    except ValueError:
        page = 1
    try:
        page_size = int(request.args.get("page_size", "50"))
    except ValueError:
        page_size = 50
    page_size = min(100, max(1, page_size))
    status = _message_status_filter()
    if status is None:
        return fail(
            "validation_error",
            "status 只能是 inbox、unread、read、archived 或 all",
            400,
        )
    query = request.args.get("q", "").strip()[:100]
    conn = db.get_db()
    where_sql, filter_params = _message_where(status, query)
    count_query = sql.Composed(
        [
            sql.SQL("SELECT count(*) AS n FROM messages m WHERE "),
            where_sql,
        ]
    )
    total = int(
        conn.execute(
            count_query,
            filter_params,
        ).fetchone()["n"]
    )
    pages = max(1, (total + page_size - 1) // page_size)
    page = min(page, pages)
    page_query = sql.Composed(
        [
            sql.SQL(
                """
                SELECT
                    m.id, m.name, m.email, m.subject, m.message,
                    m.read_at, m.archived_at, m.created_at,
                    notification.status AS notification_status,
                    notification.attempts AS notification_attempts,
                    notification.max_attempts AS notification_max_attempts,
                    notification.last_error AS notification_last_error,
                    notification.next_attempt_at AS notification_next_attempt_at,
                    notification.sent_at AS notification_sent_at
                FROM messages m
                LEFT JOIN contact_notification_outbox notification
                    ON notification.message_id = m.id
                WHERE
                """
            ),
            where_sql,
            sql.SQL(
                """
                ORDER BY m.id DESC
                LIMIT %s OFFSET %s
                """
            ),
        ]
    )
    rows = conn.execute(
        page_query,
        (*filter_params, page_size, (page - 1) * page_size),
    ).fetchall()
    return ok(
        {
            "items": [_message_row(row, include_body=False) for row in rows],
            "total": total,
            "page": page,
            "pages": pages,
            "page_size": page_size,
            "status": status,
            "q": query,
            "unread": conn.execute(
                "SELECT count(*) AS n FROM messages WHERE read_at IS NULL AND archived_at IS NULL"
            ).fetchone()["n"],
        }
    )


@admin_bp.patch("/messages/bulk")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_messages_bulk_update():
    payload = _body()
    raw_ids = payload.get("ids")
    if not isinstance(raw_ids, list) or not raw_ids:
        return fail("validation_error", "请选择至少一条留言", 400)
    ids: list[int] = []
    for item in raw_ids[:101]:
        if isinstance(item, bool) or not isinstance(item, int) or item < 1:
            return fail("validation_error", "留言编号无效", 400)
        if item not in ids:
            ids.append(item)
    if len(raw_ids) > 100 or len(ids) > 100:
        return fail("validation_error", "一次最多处理 100 条留言", 400)
    read_present = "read" in payload
    archived_present = "archived" in payload
    if not read_present and not archived_present:
        return fail("validation_error", "没有可更新的字段", 400)
    archive_now = archived_present and bool(payload.get("archived"))
    read_change = read_present or archive_now
    read_value = bool(payload.get("read")) if read_present else archive_now

    conn = db.get_db()
    rows = conn.execute(
        """
        UPDATE messages SET
            read_at = CASE
                WHEN %s THEN CASE WHEN %s THEN COALESCE(read_at, now()) ELSE NULL END
                ELSE read_at
            END,
            archived_at = CASE
                WHEN %s THEN CASE WHEN %s THEN COALESCE(archived_at, now()) ELSE NULL END
                ELSE archived_at
            END
        WHERE id = ANY(%s)
        RETURNING id
        """,
        (
            read_change,
            read_value,
            archived_present,
            bool(payload.get("archived")),
            ids,
        ),
    ).fetchall()
    updated_ids = [int(row["id"]) for row in rows]
    auth.audit(
        conn,
        "contact.message_bulk_update",
        actor_admin_id=uuid.UUID(g.admin["id"]),
        entity="message",
        detail={
            "ids": updated_ids,
            "fields": sorted(key for key in payload if key in {"read", "archived"}),
        },
        ip=auth.client_ip() or None,
        ua=auth.user_agent() or None,
    )
    conn.commit()
    return ok({"updated": len(updated_ids), "ids": updated_ids})


def _message_detail_row(conn, message_id: int):
    return conn.execute(
        """
        SELECT
            m.id, m.name, m.email, m.subject, m.message,
            m.read_at, m.archived_at, m.created_at,
            notification.status AS notification_status,
            notification.attempts AS notification_attempts,
            notification.max_attempts AS notification_max_attempts,
            notification.last_error AS notification_last_error,
            notification.next_attempt_at AS notification_next_attempt_at,
            notification.sent_at AS notification_sent_at
        FROM messages m
        LEFT JOIN contact_notification_outbox notification
            ON notification.message_id = m.id
        WHERE m.id = %s
        """,
        (message_id,),
    ).fetchone()


@admin_bp.get("/messages/<int:message_id>")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_message_detail(message_id: int):
    row = _message_detail_row(db.get_db(), message_id)
    if row is None:
        return fail("not_found", "留言不存在", 404)
    return ok(_message_row(row, include_body=True))


@admin_bp.patch("/messages/<int:message_id>")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_message_update(message_id: int):
    payload = _body()
    read_present = "read" in payload
    archived_present = "archived" in payload
    if not read_present and not archived_present:
        return fail("validation_error", "没有可更新的字段", 400)
    archive_now = archived_present and bool(payload.get("archived"))
    read_change = read_present or archive_now
    read_value = bool(payload.get("read")) if read_present else archive_now
    conn = db.get_db()
    row = conn.execute(
        """
        UPDATE messages SET
            read_at = CASE
                WHEN %s THEN CASE WHEN %s THEN COALESCE(read_at, now()) ELSE NULL END
                ELSE read_at
            END,
            archived_at = CASE
                WHEN %s THEN CASE WHEN %s THEN COALESCE(archived_at, now()) ELSE NULL END
                ELSE archived_at
            END
        WHERE id = %s
        RETURNING id
        """,
        (
            read_change,
            read_value,
            archived_present,
            bool(payload.get("archived")),
            message_id,
        ),
    ).fetchone()
    if row is None:
        return fail("not_found", "留言不存在", 404)
    detail = _message_detail_row(conn, message_id)
    auth.audit(
        conn,
        "contact.message_update",
        actor_admin_id=uuid.UUID(g.admin["id"]),
        entity="message",
        entity_id=str(message_id),
        detail={"fields": sorted(key for key in payload if key in {"read", "archived"})},
        ip=auth.client_ip() or None,
        ua=auth.user_agent() or None,
    )
    conn.commit()
    return ok(_message_row(detail, include_body=True))


@admin_bp.post("/messages/<int:message_id>/notification/retry")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_message_notification_retry(message_id: int):
    notifier = current_app.extensions.get("ites_contact_notifier")
    if notifier is None or not getattr(notifier, "enabled", False):
        return fail("smtp_not_configured", "SMTP 留言通知尚未配置或已禁用", 503)
    conn = db.get_db()
    message = conn.execute("SELECT id FROM messages WHERE id = %s", (message_id,)).fetchone()
    if message is None:
        return fail("not_found", "留言不存在", 404)
    current = conn.execute(
        """
        SELECT status
        FROM contact_notification_outbox
        WHERE message_id = %s
        """,
        (message_id,),
    ).fetchone()
    if current is not None and current["status"] in {"pending", "retry", "sending", "sent"}:
        return fail("notification_not_retryable", "该留言邮件已发送或正在发送队列中", 409)
    row = conn.execute(
        """
        INSERT INTO contact_notification_outbox (
            message_id, status, attempts, max_attempts, next_attempt_at, last_error
        )
        VALUES (%s, 'pending', 0, %s, now(), '')
        ON CONFLICT (message_id) DO UPDATE SET
            status = 'pending',
            attempts = 0,
            max_attempts = EXCLUDED.max_attempts,
            next_attempt_at = now(),
            locked_at = NULL,
            sent_at = NULL,
            last_error = '',
            updated_at = now()
        RETURNING id, status, attempts, max_attempts, next_attempt_at, last_error, sent_at
        """,
        (message_id, int(getattr(notifier, "max_attempts", 6))),
    ).fetchone()
    auth.audit(
        conn,
        "contact.message_notification_retry",
        actor_admin_id=uuid.UUID(g.admin["id"]),
        entity="message",
        entity_id=str(message_id),
        detail={"status": "pending"},
        ip=auth.client_ip() or None,
        ua=auth.user_agent() or None,
    )
    conn.commit()
    notifier.wake()
    return ok(
        {
            "message_id": message_id,
            "notification": {
                "status": row["status"],
                "attempts": int(row["attempts"]),
                "max_attempts": int(row["max_attempts"]),
                "last_error": row["last_error"] or "",
                "next_attempt_at": (
                    row["next_attempt_at"].isoformat() if row["next_attempt_at"] else None
                ),
                "sent_at": row["sent_at"].isoformat() if row["sent_at"] else None,
            },
        }
    )


# ---------- recruitment applications ----------


@admin_bp.get("/recruitment/applications")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_recruitment_applications():
    status = request.args.get("status", "").strip()
    if status and status not in recruitment.APPLICATION_STATUSES:
        return fail("validation_error", "报名状态无效", 400)
    try:
        page = max(1, int(request.args.get("page", "1")))
    except ValueError:
        page = 1
    try:
        page_size = int(request.args.get("page_size", "20"))
    except ValueError:
        page_size = 20
    return ok(
        recruitment.admin_applications(
            status=status,
            query=request.args.get("q", ""),
            page=page,
            page_size=page_size,
        )
    )


@admin_bp.get("/recruitment/applications/<int:application_id>")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_recruitment_application(application_id: int):
    item = recruitment.admin_application(application_id)
    if item is None:
        return fail("not_found", "报名记录不存在", 404)
    return ok(item)


@admin_bp.patch("/recruitment/applications/<int:application_id>")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_recruitment_application_update(application_id: int):
    payload = _body()
    status = str(payload.get("status", "")).strip()
    if status not in recruitment.APPLICATION_STATUSES:
        return fail("validation_error", "报名状态无效", 400)
    raw_note = payload.get("note", "")
    if not isinstance(raw_note, str):
        return fail("validation_error", "进度说明必须是字符串", 400)
    note = raw_note.strip()
    if len(note) > 1000:
        return fail("validation_error", "进度说明不能超过 1000 个字符", 400)
    item = recruitment.update_application_status(
        application_id,
        status,
        note,
        uuid.UUID(g.admin["id"]),
    )
    if item is None:
        return fail("not_found", "报名记录不存在", 404)
    _content_audit(
        "recruitment.application.update",
        "recruitment_application",
        str(application_id),
    )
    return ok(item)


@admin_bp.get("/audit")
@auth.session_required
@auth.role_required("owner")
def audit_list():
    conn = db.get_db()
    rows = conn.execute(
        """
        SELECT a.id, a.action, a.entity, a.entity_id, a.detail, a.ip,
               a.created_at, u.handle AS actor
        FROM admin_audit a
        LEFT JOIN admins u ON u.id = a.actor_admin_id
        ORDER BY a.id DESC
        LIMIT 100
        """
    ).fetchall()
    return ok(
        [
            {
                "id": row["id"],
                "actor": row["actor"],
                "action": row["action"],
                "entity": row["entity"],
                "entity_id": row["entity_id"],
                "detail": row["detail"],
                "ip": str(row["ip"]) if row["ip"] else None,
                "created_at": row["created_at"].isoformat(),
            }
            for row in rows
        ]
    )


@admin_bp.post("/preview-token")
@auth.session_required
@auth.role_required("owner", "editor")
def create_preview_token():
    payload = _body()
    kind = str(payload.get("kind", "")).strip()
    if kind == "pages":
        key = str(payload.get("key", "")).strip()
        if key not in PAGE_KEYS and key != "easter_egg":
            return fail("not_found", "页面不存在", 404)
        item = repo.admin_page(key)
        if item is None:
            return fail("not_found", "页面不存在", 404)
        path = {
            "site": "/",
            "home": "/",
            "about": "/about",
            "achievements": "/achievements",
            "recruitment": "/join",
            "easter_egg": "/easter-egg",
        }[key]
        base = str(current_app.config.get("PUBLIC_BASE_URL", "")).strip().rstrip("/")
        if not base:
            return fail("preview_unavailable", "主站地址未配置，暂时无法生成预览链接", 503)
        token = auth.make_page_preview_token(key)
        _content_audit("content.preview", "page", key)
        return ok(
            {
                "url": f"{base}{path}?preview={quote(token)}",
                "expires_in": auth.PREVIEW_TOKEN_TTL_SECONDS,
            }
        )

    try:
        content_id = int(payload.get("id"))
    except (TypeError, ValueError) as exc:
        raise auth.AuthError("invalid_preview", "预览内容无效", 400) from exc
    if kind == "works":
        item = repo.admin_work(content_id)
        path = f"/works/{item['slug']}" if item else ""
    elif kind == "news":
        item = repo.admin_news_item(content_id)
        path = f"/news/{item['slug']}" if item else ""
    elif kind == "team":
        item = repo.admin_team_member(content_id)
        path = f"/team/{item['slug']}" if item else ""
    else:
        return fail("preview_unsupported", "该内容暂不支持网页预览", 400)
    if item is None or item.get("deleted_at"):
        return fail("not_found", "内容不存在", 404)
    base = str(current_app.config.get("PUBLIC_BASE_URL", "")).strip().rstrip("/")
    if not base:
        return fail("preview_unavailable", "主站地址未配置，暂时无法生成预览链接", 503)
    token = auth.make_preview_token(kind, content_id)
    _content_audit(
        "content.preview",
        {"works": "work", "news": "news", "team": "team"}[kind],
        str(content_id),
    )
    return ok(
        {
            "url": f"{base}{path}?preview={quote(token)}",
            "expires_in": auth.PREVIEW_TOKEN_TTL_SECONDS,
        }
    )


# ---------- content CRUD ----------

PAGE_KEYS = {"site", "home", "about", "achievements", "recruitment"}
CONTENT_STATUSES = {"draft", "published", "archived"}
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")


def _text(payload: dict, key: str, *, required: bool = True, max_len: int = 5000) -> str:
    raw = payload.get(key)
    if raw is None:
        value = ""
    elif isinstance(raw, bool) or not isinstance(raw, (str, int, float)):
        raise auth.AuthError("validation_error", f"字段格式错误：{key}", 400)
    else:
        value = str(raw).strip()
    if required and not value:
        raise auth.AuthError("validation_error", f"缺少字段：{key}", 400)
    if len(value) > max_len:
        raise auth.AuthError("validation_error", f"字段过长：{key}", 400)
    return value


def _body_blocks(payload: dict) -> list[dict]:
    try:
        return clean_body(payload.get("body", []))
    except ValueError as exc:
        raise auth.AuthError("validation_error", str(exc), 400) from exc


def _slug(payload: dict) -> str:
    value = _text(payload, "slug", max_len=80).lower()
    if not SLUG_RE.match(value):
        raise auth.AuthError("validation_error", "slug 只能包含小写字母、数字和连字符", 400)
    return value


def _status(payload: dict) -> str:
    value = str(payload.get("status", "draft")).strip()
    if value not in CONTENT_STATUSES:
        raise auth.AuthError("validation_error", "status 只能是 draft/published/archived", 400)
    return value


def _list(payload: dict, key: str) -> list:
    value = payload.get(key, [])
    if value is None:
        return []
    if not isinstance(value, list):
        raise auth.AuthError("validation_error", f"{key} 必须是数组", 400)
    return value


def _version(payload: dict, fallback=None) -> int:
    value = payload.get("version", fallback)
    try:
        version = int(value)
    except (TypeError, ValueError) as exc:
        raise auth.AuthError("invalid_version", "缺少 version，或版本号无效", 400) from exc
    if version < 1:
        raise auth.AuthError("invalid_version", "版本号无效", 400)
    return version


def _content_action(payload: dict) -> str:
    """Return draft/publish/archive; legacy callers may continue sending status."""
    raw_action = payload.get("action")
    if raw_action not in (None, ""):
        action = str(raw_action).strip().lower()
        if action not in {"draft", "publish", "archive"}:
            raise auth.AuthError(
                "validation_error",
                "action 只能是 draft、publish 或 archive",
                400,
            )
        return action
    status = str(payload.get("status", "draft")).strip()
    legacy_actions = {"draft": "draft", "published": "publish", "archived": "archive"}
    action = legacy_actions.get(status)
    if action is None:
        raise auth.AuthError("validation_error", "status 只能是 draft/published/archived", 400)
    return action


CONTENT_ACTION_STATUS = {
    "draft": "draft",
    "publish": "published",
    "archive": "archived",
}

WORK_PUBLISH_FIELDS = frozenset(
    {
        "slug",
        "title",
        "summary",
        "year",
        "featured",
        "cover",
        "cover_image",
        "gallery",
        "plan",
        "accent",
        "body",
        "meta",
        "results",
        "tags",
        "sort_order",
    }
)
NEWS_PUBLISH_FIELDS = frozenset(
    {
        "slug",
        "title",
        "date",
        "category",
        "summary",
        "featured",
        "accent",
        "image",
        "image_alt",
        "image_caption",
        "body",
        "sort_order",
    }
)
TEAM_PUBLISH_FIELDS = frozenset(
    {
        "slug",
        "name",
        "role",
        "grade",
        "initials",
        "avatar_url",
        "accent",
        "bio",
        "body",
        "skills",
        "project_slugs",
        "sort_order",
    }
)


def _require_publish_fields(payload: dict, fields: frozenset[str], label: str) -> None:
    missing = sorted(fields.difference(payload))
    if missing:
        raise auth.AuthError(
            "validation_error",
            f"发布会覆盖线上{label}，请提交完整字段；缺少：{', '.join(missing)}",
            400,
        )


def _work_payload(payload: dict, *, forced_status: str | None = None) -> dict:
    plans = _work_plans(payload)
    data = {
        "slug": _slug(payload),
        "title": _text(payload, "title", max_len=200),
        "summary": _text(payload, "summary", max_len=1000),
        "year": _text(payload, "year", max_len=20),
        "featured": bool(payload.get("featured", False)),
        "cover": _text(payload, "cover", required=False, max_len=40) or "grid",
        "cover_image": _image_url(payload, "cover_image"),
        "gallery": _work_gallery(payload),
        "plan": plans[0] if plans else {},
        "plans": plans,
        "accent": _text(payload, "accent", required=False, max_len=20) or "pink",
        "body": _body_blocks(payload),
        "meta": _list(payload, "meta"),
        "results": _list(payload, "results"),
        "tags": [str(item).strip()[:40] for item in _list(payload, "tags") if str(item).strip()],
        "status": forced_status or _status(payload),
        "sort_order": int(payload.get("sort_order", 0) or 0),
    }
    return data


def _work_gallery(payload: dict) -> list[dict[str, str]]:
    raw = payload.get("gallery", [])
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise auth.AuthError("validation_error", "gallery 必须是数组", 400)
    if len(raw) > 12:
        raise auth.AuthError("validation_error", "作品图片集最多 12 张", 400)
    gallery: list[dict[str, str]] = []
    for index, entry in enumerate(raw, start=1):
        if not isinstance(entry, dict):
            raise auth.AuthError("validation_error", f"第 {index} 张作品图片格式错误", 400)
        url = _image_url(entry, "url")
        if not url:
            raise auth.AuthError("validation_error", f"第 {index} 张作品图片缺少地址", 400)
        gallery.append(
            {
                "url": url,
                "alt": _text(entry, "alt", required=False, max_len=300),
                "caption": _text(entry, "caption", required=False, max_len=300),
            }
        )
    return gallery


def _work_plan_entry(raw: Any, index: int) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise auth.AuthError("validation_error", f"第 {index} 份项目计划书格式错误", 400)
    url = _text(raw, "url", required=False, max_len=500)
    if not url:
        raise auth.AuthError("validation_error", f"第 {index} 份项目计划书缺少文件地址", 400)
    if not re.fullmatch(r"/uploads/[0-9a-f]{64}\.pdf", url):
        raise auth.AuthError(
            "validation_error",
            "项目计划书必须先通过上传接口保存为 PDF",
            400,
        )
    filename = url.rsplit("/", 1)[-1]
    try:
        size = max(0, int(raw.get("bytes") or 0))
    except (TypeError, ValueError) as exc:
        raise auth.AuthError("validation_error", "项目计划书文件大小无效", 400) from exc
    return {
        "title": _text(raw, "title", required=False, max_len=120) or "项目计划书",
        "description": _text(raw, "description", required=False, max_len=1000),
        "url": url,
        "filename": filename,
        "original_name": _text(raw, "original_name", required=False, max_len=255) or filename,
        "mime": "application/pdf",
        "bytes": size,
    }


def _work_plans(payload: dict) -> list[dict[str, Any]]:
    if "plans" in payload:
        raw = payload.get("plans")
        if raw is None:
            return []
        if not isinstance(raw, list):
            raise auth.AuthError("validation_error", "plans 必须是数组", 400)
        entries = raw
    else:
        raw_plan = payload.get("plan")
        if raw_plan in (None, {}, ""):
            return []
        entries = [raw_plan]
    if len(entries) > 12:
        raise auth.AuthError("validation_error", "项目计划书最多上传 12 份", 400)
    plans: list[dict[str, Any]] = []
    seen_urls: set[str] = set()
    for index, entry in enumerate(entries, start=1):
        plan = _work_plan_entry(entry, index)
        if plan["url"] in seen_urls:
            continue
        seen_urls.add(plan["url"])
        plans.append(plan)
    return plans


def _news_payload(payload: dict, *, forced_status: str | None = None) -> dict:
    raw_date = _text(payload, "date", max_len=20)
    try:
        date.fromisoformat(raw_date)
    except ValueError as exc:
        raise auth.AuthError("validation_error", "date 必须是 YYYY-MM-DD", 400) from exc
    return {
        "slug": _slug(payload),
        "title": _text(payload, "title", max_len=200),
        "date": raw_date,
        "category": _text(payload, "category", max_len=40),
        "summary": _text(payload, "summary", max_len=1000),
        "featured": bool(payload.get("featured", False)),
        "accent": _text(payload, "accent", required=False, max_len=20) or "pink",
        "image": _text(payload, "image", required=False, max_len=500),
        "image_alt": _text(payload, "image_alt", required=False, max_len=300),
        "image_caption": _text(payload, "image_caption", required=False, max_len=300),
        "body": _body_blocks(payload),
        "status": forced_status or _status(payload),
        "sort_order": int(payload.get("sort_order", 0) or 0),
    }


def _image_url(payload: dict, field: str) -> str:
    value = _text(payload, field, required=False, max_len=500)
    if value and not value.startswith(("/uploads/", "/media/")):
        raise auth.AuthError("validation_error", "图片地址必须以 /uploads/ 或 /media/ 开头", 400)
    return value


def _team_payload(payload: dict, *, forced_status: str | None = None) -> dict:
    return {
        "slug": _slug(payload),
        "name": _text(payload, "name", max_len=80),
        "role": _text(payload, "role", max_len=120),
        "grade": _text(payload, "grade", max_len=120),
        "initials": _text(payload, "initials", max_len=8),
        "avatar_url": _image_url(payload, "avatar_url"),
        "accent": _text(payload, "accent", required=False, max_len=20) or "pink",
        "bio": _text(payload, "bio", required=False, max_len=3000),
        "body": _body_blocks(payload),
        "skills": [
            str(item).strip()[:40] for item in _list(payload, "skills") if str(item).strip()
        ],
        "project_slugs": [
            str(item).strip()[:80] for item in _list(payload, "project_slugs") if str(item).strip()
        ],
        "status": forced_status or _status(payload),
        "sort_order": int(payload.get("sort_order", 0) or 0),
    }


def _content_audit(action: str, entity: str, entity_id: str) -> None:
    conn = db.get_db()
    auth.audit(
        conn,
        action,
        actor_admin_id=uuid.UUID(g.admin["id"]),
        entity=entity,
        entity_id=entity_id,
        ip=auth.client_ip() or None,
        ua=auth.user_agent() or None,
    )
    conn.commit()


def _content_error(exc: Exception):
    if isinstance(exc, UniqueViolation):
        return fail("slug_exists", "slug 已存在", 409)
    if isinstance(exc, content_assistant.AssistantError):
        return _fail_from(auth.AuthError(exc.code, exc.message, exc.status))
    if isinstance(exc, media.MediaError):
        return _fail_from(auth.AuthError(exc.code, exc.message, exc.status))
    if isinstance(exc, auth.AuthError):
        return _fail_from(exc)
    current_app.logger.exception("content operation failed")
    return fail("content_failed", "内容操作失败", 400)


def _validate_page_data(key: str, data: dict) -> list[str]:
    """Return the missing/incorrect fields required by each structured page."""
    problems: list[str] = []

    def need_string(field: str) -> None:
        value = data.get(field)
        # 允许管理员清空可选文案，但字段必须存在且为字符串。
        if not isinstance(value, str):
            problems.append(field)

    def need_list(field: str, item_type: type) -> None:
        value = data.get(field)
        if not isinstance(value, list) or any(not isinstance(item, item_type) for item in value):
            problems.append(field)

    if key == "site":
        for field in (
            "name",
            "short_name",
            "college",
            "school",
            "slogan",
            "description",
            "email",
            "qq_group",
            "location",
            "office_hours",
        ):
            need_string(field)
    elif key == "home":
        hero = data.get("hero")
        if not isinstance(hero, dict):
            problems.append("hero")
        else:
            title_lines = hero.get("title_lines")
            if not isinstance(title_lines, list) or any(
                not isinstance(item, str) for item in title_lines
            ):
                problems.append("hero.title_lines")
            stats = hero.get("stats")
            if not isinstance(stats, list) or any(not isinstance(item, dict) for item in stats):
                problems.append("hero.stats")
        need_list("chips", dict)
        need_list("features", dict)
        if not isinstance(data.get("cta"), dict):
            problems.append("cta")
    elif key == "about":
        need_list("stats", dict)
        need_list("paragraphs", str)
        need_list("values", dict)
        need_list("timeline", dict)
    elif key == "achievements":
        need_list("stats", dict)
        need_list("items", dict)
    elif key == "recruitment":
        for field in ("eyebrow", "title", "lead"):
            need_string(field)
        application = data.get("application")
        if not isinstance(application, dict):
            problems.append("application")
        else:
            for field in ("deadline", "note"):
                if not isinstance(application.get(field), str):
                    problems.append(f"application.{field}")
            if not isinstance(application.get("open"), bool):
                problems.append("application.open")
        for field in ("process", "directions", "schedule", "faq"):
            need_list(field, dict)
    return problems


EASTER_EGG_PHOTO_LIMIT = 12
_EASTER_BUILTIN_MEDIA_RE = re.compile(r"^/media/[A-Za-z0-9._-]+$")
EASTER_EGG_TEXT_FIELDS = (
    ("eyebrow", "彩蛋页眉题", 80, True),
    ("title", "主标题", 80, True),
    ("title_highlight", "高亮标题", 80, True),
    ("lead", "首屏说明", 1200, True),
    ("hero_primary_label", "照片墙按钮文案", 40, True),
    ("shuffle_label", "随机排列按钮文案", 40, True),
    ("stamp_top", "印章顶部文案", 80, True),
    ("stamp_number", "印章数字", 16, True),
    ("stamp_bottom", "印章底部文案", 80, True),
    ("wall_eyebrow", "照片墙眉题", 80, True),
    ("wall_title", "照片墙标题", 120, True),
    ("wall_note", "照片墙说明", 240, False),
    ("outro_eyebrow", "结尾眉题", 80, True),
    ("outro_title", "结尾标题", 160, True),
    ("outro_note", "结尾说明", 400, False),
    ("outro_button", "回主页按钮文案", 60, True),
)


def _easter_egg_text(
    payload: dict,
    key: str,
    label: str,
    max_length: int,
    *,
    required: bool,
) -> str:
    raw = payload.get(key)
    if not isinstance(raw, str):
        raise auth.AuthError("validation_error", f"{label}必须是字符串", 400)
    value = raw.strip()
    if required and not value:
        raise auth.AuthError("validation_error", f"请填写{label}", 400)
    if len(value) > max_length:
        raise auth.AuthError(
            "validation_error",
            f"{label}不能超过 {max_length} 个字符",
            400,
        )
    return value


def _easter_egg_dimension(value: Any, label: str) -> int:
    if value in (None, ""):
        return 0
    if isinstance(value, bool):
        raise auth.AuthError("validation_error", f"{label}格式不正确", 400)
    try:
        number = int(value)
    except (TypeError, ValueError) as exc:
        raise auth.AuthError("validation_error", f"{label}格式不正确", 400) from exc
    if not 0 <= number <= 20_000:
        raise auth.AuthError("validation_error", f"{label}超出有效范围", 400)
    return number


def _normalize_easter_egg_data(conn, data: Any) -> dict[str, Any]:
    if not isinstance(data, dict):
        raise auth.AuthError("validation_error", "data 必须是 JSON 对象", 400)
    normalized: dict[str, Any] = {}
    for key, label, max_length, required in EASTER_EGG_TEXT_FIELDS:
        normalized[key] = _easter_egg_text(
            data,
            key,
            label,
            max_length,
            required=required,
        )

    raw_photos = data.get("photos")
    if not isinstance(raw_photos, list):
        raise auth.AuthError("validation_error", "photos 必须是数组", 400)
    if len(raw_photos) > EASTER_EGG_PHOTO_LIMIT:
        raise auth.AuthError(
            "validation_error",
            f"彩蛋页最多保存 {EASTER_EGG_PHOTO_LIMIT} 张照片",
            400,
        )

    photos: list[dict[str, Any]] = []
    for index, item in enumerate(raw_photos, start=1):
        if not isinstance(item, dict):
            raise auth.AuthError("validation_error", f"第 {index} 张照片格式不正确", 400)
        caption = _easter_egg_text(
            item,
            "caption",
            f"第 {index} 张照片标题",
            80,
            required=True,
        )
        alt = _easter_egg_text(
            item,
            "alt",
            f"第 {index} 张照片替代文本",
            200,
            required=False,
        )
        note = _easter_egg_text(
            item,
            "note",
            f"第 {index} 张照片说明",
            300,
            required=False,
        )
        raw_media_id = item.get("media_id")
        if raw_media_id in (None, ""):
            url = _easter_egg_text(
                item,
                "url",
                f"第 {index} 张照片地址",
                500,
                required=True,
            )
            if not _EASTER_BUILTIN_MEDIA_RE.fullmatch(url) or ".." in url:
                raise auth.AuthError(
                    "validation_error",
                    f"第 {index} 张照片不是有效的站点内置图片",
                    400,
                )
            photos.append(
                {
                    "media_id": None,
                    "url": url,
                    "srcset": "",
                    "width": _easter_egg_dimension(
                        item.get("width"),
                        f"第 {index} 张照片宽度",
                    ),
                    "height": _easter_egg_dimension(
                        item.get("height"),
                        f"第 {index} 张照片高度",
                    ),
                    "alt": alt or caption,
                    "caption": caption,
                    "note": note,
                }
            )
            continue

        if isinstance(raw_media_id, bool):
            raise auth.AuthError("validation_error", f"第 {index} 张照片 media_id 无效", 400)
        try:
            media_id = int(raw_media_id)
        except (TypeError, ValueError) as exc:
            raise auth.AuthError(
                "validation_error",
                f"第 {index} 张照片 media_id 无效",
                400,
            ) from exc
        if media_id <= 0:
            raise auth.AuthError("validation_error", f"第 {index} 张照片 media_id 无效", 400)
        row = conn.execute(
            """
            SELECT id, filename, original_name, mime, bytes, width, height,
                   sha256, source_mime, source_bytes, variants, kind
            FROM media
            WHERE id = %s AND kind = 'image'
            """,
            (media_id,),
        ).fetchone()
        if row is None:
            raise auth.AuthError(
                "validation_error",
                f"第 {index} 张照片不存在或已从图库删除",
                400,
            )
        payload = media.media_payload(row)
        photos.append(
            {
                "media_id": media_id,
                "url": payload["url"],
                "srcset": payload["srcset"],
                "width": int(payload["width"] or 0),
                "height": int(payload["height"] or 0),
                "alt": alt or payload["original_name"] or caption,
                "caption": caption,
                "note": note,
            }
        )
    normalized["photos"] = photos
    return normalized


_SLUG_QUERIES = {
    "works": (
        "SELECT 1 FROM works "
        "WHERE slug = %s AND deleted_at IS NULL "
        "AND (%s::int IS NULL OR id <> %s::int) LIMIT 1"
    ),
    "news": (
        "SELECT 1 FROM news "
        "WHERE slug = %s AND deleted_at IS NULL "
        "AND (%s::int IS NULL OR id <> %s::int) LIMIT 1"
    ),
    "team": (
        "SELECT 1 FROM team_members "
        "WHERE slug = %s AND deleted_at IS NULL "
        "AND (%s::int IS NULL OR id <> %s::int) LIMIT 1"
    ),
}


def _unique_slug(kind: str, slug: str, entity_id: str = "") -> str:
    """Keep generated slugs immediately saveable as drafts."""
    query = _SLUG_QUERIES.get(kind)
    if query is None:
        return slug
    current_id = int(entity_id) if entity_id.isdigit() else None
    base = slug[:80].rstrip("-") or {"works": "work", "news": "news", "team": "member"}[kind]
    conn = db.get_db()
    for suffix in range(1, 100):
        if suffix == 1:
            candidate = base
        else:
            tail = f"-{suffix}"
            candidate = base[: 80 - len(tail)].rstrip("-") + tail
        row = conn.execute(query, (candidate, current_id, current_id)).fetchone()
        if row is None:
            return candidate
    tail = f"-{uuid.uuid4().hex[:6]}"
    return base[: 80 - len(tail)].rstrip("-") + tail


# ---------- OCGA content preprocessing assistant ----------


MAX_ACTIVE_ASSISTANT_JOBS = 8
MAX_ACTIVE_ASSISTANT_JOBS_PER_ADMIN = 2


def _assistant_job_payload(row) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "job_id": str(row["id"]),
        "status": row["status"],
        "stage": row["stage"],
        "progress": int(row["progress"]),
        "message": row["message"],
        "created_at": row["created_at"].isoformat() if row["created_at"] else None,
        "updated_at": row["updated_at"].isoformat() if row["updated_at"] else None,
    }
    if row["status"] == "succeeded":
        payload["data"] = row["result"]
    elif row["status"] == "failed":
        stored = row["result"] if isinstance(row["result"], dict) else {}
        payload["error"] = {
            "code": row["error_code"] or "assistant_failed",
            "message": row["error_message"] or "内容预处理失败，请稍后重试",
        }
        payload["can_retry"] = isinstance(stored.get("_source"), dict)
    return payload


def _assistant_failure(exc: Exception) -> tuple[str, str, int]:
    if isinstance(exc, content_assistant.AssistantError):
        return exc.code, exc.message, exc.status
    if isinstance(exc, auth.AuthError):
        return exc.code, exc.message, exc.status
    if isinstance(exc, media.MediaError):
        return exc.code, exc.message, exc.status
    return "assistant_failed", "内容预处理失败，请稍后重试", 500


def _expire_stale_assistant_jobs(conn, stale_seconds: int) -> None:
    conn.execute(
        """
        UPDATE content_assistant_jobs
           SET status = 'failed',
               stage = 'failed',
               message = '预处理任务已超时，未完成',
               error_code = 'assistant_job_timeout',
               error_message = '预处理任务长时间无响应，请重试',
               error_status = 504,
               updated_at = now()
         WHERE status IN ('queued', 'processing')
           AND updated_at < now() - make_interval(secs => %s)
        """,
        (max(30, int(stale_seconds)),),
    )


def _run_content_assistant_job(
    app,
    *,
    job_id: uuid.UUID,
    admin_id: uuid.UUID,
    kind: str,
    page_key: str | None,
    entity_id: str,
    context: dict[str, Any],
    uploads: list[content_assistant.UploadedDocument],
    instructions: str,
    config: content_assistant.AssistantConfig,
    audit_entity: str,
    audit_entity_id: str,
    client_ip: str | None,
    user_agent: str | None,
    source_bundle: dict[str, Any] | None = None,
) -> None:
    with app.app_context():
        conn = db.get_db()

        def report(stage: str, percent: int, message: str) -> None:
            try:
                conn.execute(
                    """
                    UPDATE content_assistant_jobs
                       SET stage = %s,
                           progress = GREATEST(progress, %s),
                           message = %s,
                           updated_at = now()
                     WHERE id = %s AND status = 'processing'
                    """,
                    (
                        stage,
                        max(0, min(99, int(percent))),
                        message[:500],
                        job_id,
                    ),
                )
                conn.commit()
            except Exception:
                conn.rollback()
                current_app.logger.warning(
                    "failed to update content assistant job progress",
                    exc_info=True,
                )

        try:
            if source_bundle is None:
                extracted = content_assistant.extract_content_sources(
                    uploads=uploads,
                    config=config,
                    progress=report,
                )
                source_bundle = {
                    "context": context,
                    "instructions": instructions,
                    **extracted,
                }
                conn.execute(
                    """
                    UPDATE content_assistant_jobs
                       SET result = %s::jsonb,
                           updated_at = now()
                     WHERE id = %s AND status = 'processing'
                    """,
                    (
                        json.dumps({"_source": source_bundle}, ensure_ascii=False),
                        job_id,
                    ),
                )
                conn.commit()
            else:
                context = dict(source_bundle.get("context") or {})
                instructions = str(source_bundle.get("instructions") or "")

            payload = content_assistant.generate_content_from_sources(
                kind=kind,
                page_key=page_key,
                context=context,
                documents=source_bundle.get("documents") or [],
                files=source_bundle.get("files") or [],
                was_truncated=bool(source_bundle.get("was_truncated")),
                instructions=instructions,
                config=config,
                progress=report,
            )
            if kind == "pages":
                problems = _validate_page_data(str(page_key), payload["result"])
                if problems:
                    raise content_assistant.AssistantError(
                        "assistant_bad_output",
                        "预处理结果缺少页面字段：" + ", ".join(problems),
                        502,
                    )
            else:
                payload["result"]["slug"] = _unique_slug(
                    kind,
                    str(payload["result"].get("slug") or ""),
                    entity_id,
                )

            result_json = json.dumps(payload, ensure_ascii=False)
            updated = conn.execute(
                """
                UPDATE content_assistant_jobs
                   SET status = 'succeeded',
                       stage = 'succeeded',
                       progress = 100,
                       message = '预处理完成，结果已生成',
                       result = %s::jsonb,
                       error_code = NULL,
                       error_message = NULL,
                       error_status = NULL,
                       updated_at = now()
                 WHERE id = %s AND status = 'processing'
                """,
                (result_json, job_id),
            )
            if updated.rowcount:
                auth.audit(
                    conn,
                    "content.assistant.preprocess",
                    actor_admin_id=admin_id,
                    entity=audit_entity,
                    entity_id=audit_entity_id,
                    detail={
                        "model": config.model,
                        "files": len(source_bundle.get("files") or []),
                    },
                    ip=client_ip,
                    ua=user_agent,
                )
            conn.commit()
        except Exception as exc:
            try:
                conn.rollback()
            except Exception:
                pass
            code, message, status = _assistant_failure(exc)
            if status >= 500 and not isinstance(
                exc,
                (content_assistant.AssistantError, auth.AuthError, media.MediaError),
            ):
                current_app.logger.exception("content assistant job failed")
            try:
                conn.execute(
                    """
                    UPDATE content_assistant_jobs
                       SET status = 'failed',
                           stage = 'failed',
                           message = '预处理失败',
                           error_code = %s,
                           error_message = %s,
                           error_status = %s,
                           updated_at = now()
                     WHERE id = %s AND status = 'processing'
                    """,
                    (code, message, status, job_id),
                )
                conn.commit()
            except Exception:
                conn.rollback()
                current_app.logger.exception("failed to record content assistant job failure")


def _ensure_assistant_capacity(conn, admin_id: uuid.UUID) -> None:
    active_admin = conn.execute(
        """
        SELECT COUNT(*) AS n
          FROM content_assistant_jobs
         WHERE admin_id = %s
           AND status IN ('queued', 'processing')
           AND expires_at > now()
        """,
        (admin_id,),
    ).fetchone()["n"]
    if active_admin >= MAX_ACTIVE_ASSISTANT_JOBS_PER_ADMIN:
        raise auth.AuthError(
            "assistant_busy",
            "当前已有预处理任务正在运行，请等待完成后再试",
            429,
            retry_after=3,
        )
    active_total = conn.execute(
        """
        SELECT COUNT(*) AS n
          FROM content_assistant_jobs
         WHERE status IN ('queued', 'processing')
           AND expires_at > now()
        """
    ).fetchone()["n"]
    if active_total >= MAX_ACTIVE_ASSISTANT_JOBS:
        raise auth.AuthError(
            "assistant_busy",
            "系统当前预处理任务较多，请稍后重试",
            429,
            retry_after=5,
        )


def _start_content_assistant_worker(
    *,
    app,
    job_id: uuid.UUID,
    admin_id: uuid.UUID,
    kind: str,
    page_key: str | None,
    entity_id: str,
    context: dict[str, Any],
    uploads: list[content_assistant.UploadedDocument],
    instructions: str,
    config: content_assistant.AssistantConfig,
    audit_entity: str,
    audit_entity_id: str,
    client_ip: str | None,
    user_agent: str | None,
    source_bundle: dict[str, Any] | None = None,
) -> None:
    worker = threading.Thread(
        target=_run_content_assistant_job,
        kwargs={
            "app": app,
            "job_id": job_id,
            "admin_id": admin_id,
            "kind": kind,
            "page_key": page_key,
            "entity_id": entity_id,
            "context": context,
            "uploads": uploads,
            "instructions": instructions,
            "config": config,
            "audit_entity": audit_entity,
            "audit_entity_id": audit_entity_id,
            "client_ip": client_ip,
            "user_agent": user_agent,
            "source_bundle": source_bundle,
        },
        name=f"ites-assistant-{job_id.hex[:8]}",
        daemon=True,
    )
    try:
        worker.start()
    except Exception as exc:
        conn = db.get_db()
        conn.execute(
            """
            UPDATE content_assistant_jobs
               SET status = 'failed',
                   stage = 'failed',
                   error_code = 'assistant_start_failed',
                   error_message = '无法启动预处理任务，请重试',
                   error_status = 500,
                   updated_at = now()
             WHERE id = %s
            """,
            (job_id,),
        )
        conn.commit()
        raise auth.AuthError(
            "assistant_start_failed",
            "无法启动预处理任务，请重试",
            500,
        ) from exc


def _create_content_assistant_job(
    *,
    admin_id: uuid.UUID,
    kind: str,
    page_key: str | None,
    entity_id: str,
    context: dict[str, Any],
    uploads: list[content_assistant.UploadedDocument],
    instructions: str,
    config: content_assistant.AssistantConfig,
    audit_entity: str,
    audit_entity_id: str,
    client_ip: str | None,
    user_agent: str | None,
) -> dict[str, Any]:
    conn = db.get_db()
    _expire_stale_assistant_jobs(conn, config.timeout_seconds + 45)
    conn.execute("DELETE FROM content_assistant_jobs WHERE expires_at < now()")
    _ensure_assistant_capacity(conn, admin_id)

    job_id = uuid.uuid4()
    row = conn.execute(
        """
        INSERT INTO content_assistant_jobs
            (id, admin_id, kind, page_key, entity_id, status, stage, progress, message)
        VALUES (%s, %s, %s, %s, %s, 'processing', 'uploading', 3, %s)
        RETURNING id, status, stage, progress, message, created_at, updated_at
        """,
        (
            job_id,
            admin_id,
            kind,
            page_key,
            entity_id,
            "文件已上传，正在准备解析",
        ),
    ).fetchone()
    conn.commit()

    app = current_app._get_current_object()
    _start_content_assistant_worker(
        app=app,
        job_id=job_id,
        admin_id=admin_id,
        kind=kind,
        page_key=page_key,
        entity_id=entity_id,
        context=context,
        uploads=uploads,
        instructions=instructions,
        config=config,
        audit_entity=audit_entity,
        audit_entity_id=audit_entity_id,
        client_ip=client_ip,
        user_agent=user_agent,
    )
    return _assistant_job_payload(row)


@admin_bp.post("/content-assistant/preprocess")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_content_assistant_preprocess():
    retry_after = ratelimit.consume(
        f"content-assistant:{g.admin['id']}",
        10,
        60,
    )
    if retry_after:
        response, status = fail(
            "rate_limited",
            f"预处理请求过于频繁，请在 {retry_after} 秒后重试",
            429,
        )
        response.headers["Retry-After"] = str(retry_after)
        return response, status

    try:
        kind = str(request.form.get("kind") or "").strip()
        if kind not in content_assistant.ALLOWED_KINDS:
            raise auth.AuthError("validation_error", "不支持的预处理内容类型", 400)
        page_key = str(request.form.get("page_key") or "").strip() or None
        if kind == "pages" and page_key not in PAGE_KEYS:
            raise auth.AuthError("validation_error", "不支持预处理的页面", 400)
        if kind != "pages":
            page_key = None

        raw_context = request.form.get("context") or "{}"
        if len(raw_context.encode("utf-8")) > content_assistant.MAX_CONTEXT_BYTES:
            raise auth.AuthError("validation_error", "当前表单上下文过大", 400)
        try:
            context = json.loads(raw_context)
        except json.JSONDecodeError as exc:
            raise auth.AuthError("validation_error", "当前表单上下文不是有效 JSON", 400) from exc
        if not isinstance(context, dict):
            raise auth.AuthError("validation_error", "当前表单上下文必须是对象", 400)

        instructions = str(request.form.get("instructions") or "").strip()
        if len(instructions) > content_assistant.MAX_INSTRUCTION_CHARS:
            raise auth.AuthError(
                "validation_error",
                f"补充要求不能超过 {content_assistant.MAX_INSTRUCTION_CHARS} 个字符",
                400,
            )

        entity_id = str(request.form.get("entity_id") or "").strip()
        if entity_id and not entity_id.isdigit():
            raise auth.AuthError("validation_error", "内容编号无效", 400)

        config = content_assistant.AssistantConfig.from_mapping(current_app.config)
        uploads: list[content_assistant.UploadedDocument] = []
        for upload in request.files.getlist("files"):
            if upload is None or not upload.filename:
                continue
            data = upload.stream.read(config.max_file_bytes + 1)
            uploads.append(
                content_assistant.UploadedDocument(
                    name=upload.filename,
                    content_type=upload.mimetype or "",
                    data=data,
                )
            )
        if not uploads:
            raise auth.AuthError("validation_error", "请至少上传一个参考文件", 400)

        content_assistant.validate_uploads(uploads, config)
        entity = "page" if kind == "pages" else kind
        entity_value = str(page_key) if kind == "pages" else (entity_id or "new")
        job = _create_content_assistant_job(
            admin_id=uuid.UUID(g.admin["id"]),
            kind=kind,
            page_key=page_key,
            entity_id=entity_id,
            context=context,
            uploads=uploads,
            instructions=instructions,
            config=config,
            audit_entity=entity,
            audit_entity_id=entity_value,
            client_ip=auth.client_ip() or None,
            user_agent=auth.user_agent() or None,
        )
        return ok(job, 202)
    except Exception as exc:
        return _content_error(exc)


@admin_bp.get("/content-assistant/jobs/<job_id>")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_content_assistant_job(job_id: str):
    try:
        parsed_job_id = uuid.UUID(job_id)
    except (TypeError, ValueError):
        return fail("not_found", "预处理任务不存在", 404)
    try:
        admin_id = uuid.UUID(g.admin["id"])
        config = content_assistant.AssistantConfig.from_mapping(current_app.config)
        conn = db.get_db()
        _expire_stale_assistant_jobs(conn, config.timeout_seconds + 45)
        conn.commit()
        row = conn.execute(
            """
            SELECT id, status, stage, progress, message, result,
                   error_code, error_message, created_at, updated_at
              FROM content_assistant_jobs
             WHERE id = %s AND admin_id = %s
            """,
            (parsed_job_id, admin_id),
        ).fetchone()
        if row is None:
            return fail("not_found", "预处理任务不存在", 404)
        return ok(_assistant_job_payload(row))
    except Exception as exc:
        return _content_error(exc)


@admin_bp.post("/content-assistant/jobs/<job_id>/retry")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_content_assistant_job_retry(job_id: str):
    retry_after = ratelimit.consume(
        f"content-assistant-retry:{g.admin['id']}",
        10,
        60,
    )
    if retry_after:
        response, status = fail(
            "rate_limited",
            f"重试请求过于频繁，请在 {retry_after} 秒后重试",
            429,
        )
        response.headers["Retry-After"] = str(retry_after)
        return response, status

    try:
        parsed_job_id = uuid.UUID(job_id)
    except (TypeError, ValueError):
        return fail("not_found", "预处理任务不存在", 404)

    try:
        admin_id = uuid.UUID(g.admin["id"])
        config = content_assistant.AssistantConfig.from_mapping(current_app.config)
        conn = db.get_db()
        _expire_stale_assistant_jobs(conn, config.timeout_seconds + 45)
        conn.commit()
        row = conn.execute(
            """
            SELECT id, kind, page_key, entity_id, status, result
              FROM content_assistant_jobs
             WHERE id = %s AND admin_id = %s
            """,
            (parsed_job_id, admin_id),
        ).fetchone()
        if row is None:
            return fail("not_found", "预处理任务不存在", 404)
        if row["status"] != "failed":
            raise auth.AuthError("invalid_state", "只有失败的预处理任务可以重试", 409)
        stored = row["result"] if isinstance(row["result"], dict) else {}
        source_bundle = stored.get("_source")
        if not isinstance(source_bundle, dict):
            raise auth.AuthError(
                "retry_unavailable",
                "该任务没有可复用的解析结果，请重新上传文件",
                409,
            )

        _ensure_assistant_capacity(conn, admin_id)
        updated = conn.execute(
            """
            UPDATE content_assistant_jobs
               SET status = 'processing',
                   stage = 'generating',
                   progress = GREATEST(progress, 55),
                   message = '正在使用已解析文件重新生成（无需重新上传）',
                   error_code = NULL,
                   error_message = NULL,
                   error_status = NULL,
                   updated_at = now()
             WHERE id = %s AND admin_id = %s AND status = 'failed'
            RETURNING id, status, stage, progress, message, created_at, updated_at
            """,
            (parsed_job_id, admin_id),
        ).fetchone()
        if updated is None:
            raise auth.AuthError("invalid_state", "任务状态已变化，请刷新后重试", 409)
        conn.commit()

        kind = str(row["kind"])
        page_key = row["page_key"]
        entity_id = str(row["entity_id"] or "")
        entity = "page" if kind == "pages" else kind
        entity_value = str(page_key) if kind == "pages" else (entity_id or "new")
        _start_content_assistant_worker(
            app=current_app._get_current_object(),
            job_id=parsed_job_id,
            admin_id=admin_id,
            kind=kind,
            page_key=page_key,
            entity_id=entity_id,
            context=dict(source_bundle.get("context") or {}),
            uploads=[],
            instructions=str(source_bundle.get("instructions") or ""),
            config=config,
            audit_entity=entity,
            audit_entity_id=entity_value,
            client_ip=auth.client_ip() or None,
            user_agent=auth.user_agent() or None,
            source_bundle=source_bundle,
        )
        return ok(_assistant_job_payload(updated), 202)
    except Exception as exc:
        return _content_error(exc)


# --- works ---


@admin_bp.get("/works")
@auth.session_required
def admin_works():
    return ok(repo.admin_works())


@admin_bp.get("/works/<int:work_id>")
@auth.session_required
def admin_work(work_id: int):
    item = repo.admin_work(work_id)
    if item is None:
        return fail("not_found", "作品不存在", 404)
    return ok(item)


@admin_bp.post("/works")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_work_create():
    try:
        payload = _body()
        action = _content_action(payload)
        data = _work_payload(payload, forced_status=CONTENT_ACTION_STATUS[action])
        item = repo.create_work(data, uuid.UUID(g.admin["id"]))
        _content_audit("content.create.work", "work", str(item["id"]))
        return ok(item, 201)
    except Exception as exc:
        return _content_error(exc)


@admin_bp.put("/works/<int:work_id>")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_work_update(work_id: int):
    if repo.admin_work(work_id) is None:
        return fail("not_found", "作品不存在", 404)
    try:
        payload = _body()
        action = _content_action(payload)
        actor = uuid.UUID(g.admin["id"])
        if action == "draft":
            data = _work_payload(payload, forced_status="draft")
            item = repo.save_work_draft(work_id, data, _version(payload), actor)
            audit_action = "content.save_draft.work"
        elif action == "publish":
            _require_publish_fields(payload, WORK_PUBLISH_FIELDS, "作品")
            data = _work_payload(payload, forced_status="published")
            item = repo.publish_work(work_id, data, _version(payload), actor)
            audit_action = "content.publish.work"
        else:
            item = repo.archive_work(work_id, _version(payload), actor)
            audit_action = "content.archive.work"
        if item is None:
            return fail("version_conflict", "内容已被他人修改，请刷新后重试", 409)
        _content_audit(audit_action, "work", str(work_id))
        return ok(item)
    except Exception as exc:
        return _content_error(exc)


@admin_bp.delete("/works/<int:work_id>/draft")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_work_discard_draft(work_id: int):
    if repo.admin_work(work_id) is None:
        return fail("not_found", "作品不存在", 404)
    try:
        payload = _body()
        item = repo.discard_work_draft(work_id, _version(payload), uuid.UUID(g.admin["id"]))
        if item is None:
            return fail("version_conflict", "内容已被他人修改，请刷新后重试", 409)
        _content_audit("content.discard_draft.work", "work", str(work_id))
        return ok(item)
    except Exception as exc:
        return _content_error(exc)


@admin_bp.delete("/works/<int:work_id>")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_work_delete(work_id: int):
    if repo.admin_work(work_id) is None:
        return fail("not_found", "作品不存在", 404)
    try:
        payload = _body()
        if not repo.delete_work(work_id, _version(payload), uuid.UUID(g.admin["id"])):
            return fail("version_conflict", "内容已被他人修改，请刷新后重试", 409)
        _content_audit("content.delete.work", "work", str(work_id))
        return ok({"deleted": work_id})
    except Exception as exc:
        return _content_error(exc)


# --- news ---


@admin_bp.get("/news")
@auth.session_required
def admin_news():
    return ok(repo.admin_news())


@admin_bp.get("/news/<int:news_id>")
@auth.session_required
def admin_news_item(news_id: int):
    item = repo.admin_news_item(news_id)
    if item is None:
        return fail("not_found", "消息不存在", 404)
    return ok(item)


@admin_bp.post("/news")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_news_create():
    try:
        payload = _body()
        action = _content_action(payload)
        data = _news_payload(payload, forced_status=CONTENT_ACTION_STATUS[action])
        item = repo.create_news(data, uuid.UUID(g.admin["id"]))
        _content_audit("content.create.news", "news", str(item["id"]))
        return ok(item, 201)
    except Exception as exc:
        return _content_error(exc)


@admin_bp.put("/news/<int:news_id>")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_news_update(news_id: int):
    if repo.admin_news_item(news_id) is None:
        return fail("not_found", "消息不存在", 404)
    try:
        payload = _body()
        action = _content_action(payload)
        actor = uuid.UUID(g.admin["id"])
        if action == "draft":
            data = _news_payload(payload, forced_status="draft")
            item = repo.save_news_draft(news_id, data, _version(payload), actor)
            audit_action = "content.save_draft.news"
        elif action == "publish":
            _require_publish_fields(payload, NEWS_PUBLISH_FIELDS, "消息")
            data = _news_payload(payload, forced_status="published")
            item = repo.publish_news(news_id, data, _version(payload), actor)
            audit_action = "content.publish.news"
        else:
            item = repo.archive_news(news_id, _version(payload), actor)
            audit_action = "content.archive.news"
        if item is None:
            return fail("version_conflict", "内容已被他人修改，请刷新后重试", 409)
        _content_audit(audit_action, "news", str(news_id))
        return ok(item)
    except Exception as exc:
        return _content_error(exc)


@admin_bp.delete("/news/<int:news_id>/draft")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_news_discard_draft(news_id: int):
    if repo.admin_news_item(news_id) is None:
        return fail("not_found", "消息不存在", 404)
    try:
        payload = _body()
        item = repo.discard_news_draft(news_id, _version(payload), uuid.UUID(g.admin["id"]))
        if item is None:
            return fail("version_conflict", "内容已被他人修改，请刷新后重试", 409)
        _content_audit("content.discard_draft.news", "news", str(news_id))
        return ok(item)
    except Exception as exc:
        return _content_error(exc)


@admin_bp.delete("/news/<int:news_id>")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_news_delete(news_id: int):
    if repo.admin_news_item(news_id) is None:
        return fail("not_found", "消息不存在", 404)
    try:
        payload = _body()
        if not repo.delete_news(news_id, _version(payload), uuid.UUID(g.admin["id"])):
            return fail("version_conflict", "内容已被他人修改，请刷新后重试", 409)
        _content_audit("content.delete.news", "news", str(news_id))
        return ok({"deleted": news_id})
    except Exception as exc:
        return _content_error(exc)


# --- team ---


@admin_bp.post("/uploads")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_upload_image():
    retry_after = ratelimit.consume(f"upload:{g.admin['id']}", 60, 60)
    if retry_after:
        response, status = fail(
            "rate_limited",
            f"上传过于频繁，请在 {retry_after} 秒后重试",
            429,
        )
        response.headers["Retry-After"] = str(retry_after)
        return response, status
    upload = request.files.get("file")
    if upload is None or not upload.filename:
        return fail("invalid_file", "请选择要上传的图片", 400)
    try:
        result = media.save_upload(
            upload,
            max_items=int(current_app.config.get("GALLERY_LIMIT", 100)),
        )
    except media.MediaError as exc:
        return _fail_from(auth.AuthError(exc.code, exc.message, exc.status))
    _content_audit("content.upload", "media", str(result["id"]))
    return ok(result)


@admin_bp.post("/work-plan")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_upload_work_plan():
    retry_after = ratelimit.consume(f"upload-work-plan:{g.admin['id']}", 20, 60)
    if retry_after:
        response, status = fail(
            "rate_limited",
            f"上传过于频繁，请在 {retry_after} 秒后重试",
            429,
        )
        response.headers["Retry-After"] = str(retry_after)
        return response, status
    upload = request.files.get("file")
    if upload is None or not upload.filename:
        return fail("invalid_file", "请选择要上传的 PDF 项目计划书", 400)
    try:
        result = media.save_document_upload(upload)
    except media.MediaError as exc:
        return _fail_from(auth.AuthError(exc.code, exc.message, exc.status))
    _content_audit("content.upload.work_plan", "media", str(result["id"]))
    return ok(result)


# ---------- gallery and page heroes ----------


def _parse_hero_range(
    payload: dict,
    field: str,
    label: str,
    minimum: int,
    maximum: int,
) -> int | None:
    raw = payload.get(field)
    if raw in (None, ""):
        return None
    if isinstance(raw, bool):
        raise auth.AuthError(
            "validation_error",
            f"{label}必须是 {minimum}-{maximum} 的整数",
            400,
        )
    try:
        value = int(raw)
    except (TypeError, ValueError) as exc:
        raise auth.AuthError(
            "validation_error",
            f"{label}必须是 {minimum}-{maximum} 的整数",
            400,
        ) from exc
    if not minimum <= value <= maximum:
        raise auth.AuthError(
            "validation_error",
            f"{label}必须在 {minimum}-{maximum} 之间",
            400,
        )
    return value


def _parse_hero_layout(payload: dict) -> dict:
    raw_fit_mode = payload.get("fit_mode")
    if raw_fit_mode in (None, ""):
        fit_mode = None
    elif isinstance(raw_fit_mode, str) and raw_fit_mode in repo.HERO_FIT_MODES:
        fit_mode = raw_fit_mode
    else:
        raise auth.AuthError(
            "validation_error",
            "背景适配方式必须是 cover 或 contain",
            400,
        )
    return {
        "position_x": _parse_hero_range(payload, "position_x", "水平位置", 0, 100),
        "position_y": _parse_hero_range(payload, "position_y", "垂直位置", 0, 100),
        "mask_width": _parse_hero_range(payload, "mask_width", "渐变范围", 25, 95),
        "zoom": _parse_hero_range(
            payload,
            "zoom",
            "图片缩放",
            repo.HERO_ZOOM_MIN,
            repo.HERO_ZOOM_MAX,
        ),
        "fit_mode": fit_mode,
    }


@admin_bp.get("/gallery")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_gallery():
    limit = int(current_app.config.get("GALLERY_LIMIT", 100))
    return ok(repo.admin_gallery_payload(limit))


@admin_bp.delete("/gallery/<int:media_id>")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_gallery_delete(media_id: int):
    try:
        result = media.delete_media(media_id)
    except media.MediaError as exc:
        return _fail_from(auth.AuthError(exc.code, exc.message, exc.status))
    if result is None:
        return fail("not_found", "图片不存在", 404)
    _content_audit("gallery.delete", "media", str(media_id))
    return ok(result)


@admin_bp.patch("/gallery/<int:media_id>")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_gallery_rename(media_id: int):
    try:
        payload = _body()
        raw_name = payload.get("original_name")
        if not isinstance(raw_name, str):
            raise auth.AuthError("validation_error", "图片名称必须是字符串", 400)
        name = raw_name.strip()
        if not name:
            raise auth.AuthError("validation_error", "图片名称不能为空", 400)
        if len(name) > 120:
            raise auth.AuthError("validation_error", "图片名称不能超过 120 个字符", 400)
        if "/" in name or "\\" in name or re.search(r"[\x00-\x1f\x7f]", name):
            raise auth.AuthError(
                "validation_error",
                "图片名称不能包含路径分隔符或控制字符",
                400,
            )
        conn = db.get_db()
        row = conn.execute(
            """
            UPDATE media
            SET original_name = %s
            WHERE id = %s
            RETURNING id, original_name
            """,
            (name, media_id),
        ).fetchone()
        if row is None:
            conn.rollback()
            return fail("not_found", "图片不存在", 404)
        auth.audit(
            conn,
            "gallery.rename",
            actor_admin_id=uuid.UUID(g.admin["id"]),
            entity="media",
            entity_id=str(media_id),
            detail={"original_name": name},
            ip=auth.client_ip() or None,
            ua=auth.user_agent() or None,
        )
        conn.commit()
        return ok({"id": row["id"], "original_name": row["original_name"]})
    except Exception as exc:
        db.get_db().rollback()
        return _content_error(exc)


@admin_bp.put("/heroes/<page_key>")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_hero_update(page_key: str):
    if page_key not in repo.HERO_PAGE_KEYS:
        return fail("not_found", "页面背景槽位不存在", 404)

    try:
        payload = _body()
        requested_layout = _parse_hero_layout(payload)

        raw_media_id = payload.get("media_id")
        conn = db.get_db()
        if raw_media_id is None or raw_media_id == "":
            media_id: int | None = None
        else:
            if isinstance(raw_media_id, bool):
                raise auth.AuthError("validation_error", "media_id 必须是整数", 400)
            try:
                media_id = int(raw_media_id)
            except (TypeError, ValueError) as exc:
                raise auth.AuthError("validation_error", "media_id 必须是整数", 400) from exc
            if media_id <= 0:
                raise auth.AuthError("validation_error", "media_id 必须是正整数", 400)

        requested_x = requested_layout["position_x"]
        requested_y = requested_layout["position_y"]
        requested_mask = requested_layout["mask_width"]
        requested_zoom = requested_layout["zoom"]
        requested_fit_mode = requested_layout["fit_mode"]

        existing = conn.execute(
            """
            SELECT media_id, position_x, position_y, mask_width, zoom, fit_mode
            FROM page_heroes
            WHERE page_key = %s
            """,
            (page_key,),
        ).fetchone()
        page_defaults = repo.hero_default_config(page_key, conn)
        same_target = existing is not None and (
            (media_id is None and existing["media_id"] is None)
            or (
                media_id is not None
                and existing["media_id"] is not None
                and int(existing["media_id"]) == media_id
            )
        )

        selected: dict | None = None
        if media_id is not None:
            row = conn.execute(
                """
                SELECT m.id, m.filename, m.original_name, m.mime, m.bytes, m.width, m.height,
                       m.sha256, m.source_mime, m.source_bytes, m.variants, m.kind, m.created_at
                FROM media m
                WHERE m.id = %s AND m.kind = 'image'
                """,
                (media_id,),
            ).fetchone()
            if row is None:
                conn.rollback()
                return fail("not_found", "图库中不存在这张图片", 404)

        position_x = (
            requested_x
            if requested_x is not None
            else (int(existing["position_x"]) if same_target else page_defaults["position_x"])
        )
        position_y = (
            requested_y
            if requested_y is not None
            else (int(existing["position_y"]) if same_target else page_defaults["position_y"])
        )
        mask_width = (
            requested_mask
            if requested_mask is not None
            else (int(existing["mask_width"]) if same_target else page_defaults["mask_width"])
        )
        zoom = (
            requested_zoom
            if requested_zoom is not None
            else (int(existing["zoom"]) if same_target else page_defaults["zoom"])
        )
        fit_mode = (
            requested_fit_mode
            if requested_fit_mode is not None
            else (existing["fit_mode"] if same_target else page_defaults["fit_mode"])
        )

        conn.execute(
            """
            INSERT INTO page_heroes (
                page_key, media_id, position_x, position_y, mask_width, zoom, fit_mode,
                updated_by, updated_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, now())
            ON CONFLICT (page_key) DO UPDATE SET
                media_id = EXCLUDED.media_id,
                position_x = EXCLUDED.position_x,
                position_y = EXCLUDED.position_y,
                mask_width = EXCLUDED.mask_width,
                zoom = EXCLUDED.zoom,
                fit_mode = EXCLUDED.fit_mode,
                updated_by = EXCLUDED.updated_by,
                updated_at = now()
            """,
            (
                page_key,
                media_id,
                position_x,
                position_y,
                mask_width,
                zoom,
                fit_mode,
                uuid.UUID(g.admin["id"]),
            ),
        )
        if media_id is not None:
            selected = media.media_payload(row)
            selected["alt"] = row["original_name"] or "页面背景图"
            selected["position_x"] = position_x
            selected["position_y"] = position_y
            selected["mask_width"] = mask_width
            selected["zoom"] = zoom
            selected["fit_mode"] = fit_mode

        auth.audit(
            conn,
            "page_hero.update",
            actor_admin_id=uuid.UUID(g.admin["id"]),
            entity="page_hero",
            entity_id=page_key,
            detail={
                "media_id": media_id,
                "position_x": position_x,
                "position_y": position_y,
                "mask_width": mask_width,
                "zoom": zoom,
                "fit_mode": fit_mode,
            },
            ip=auth.client_ip() or None,
            ua=auth.user_agent() or None,
        )
        conn.commit()
    except Exception as exc:
        db.get_db().rollback()
        return _content_error(exc)
    return ok(
        {
            "page_key": page_key,
            "hero": selected,
            "heroes": repo.hero_payloads(),
        }
    )


@admin_bp.put("/heroes/<page_key>/default")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_hero_default_update(page_key: str):
    if page_key not in repo.HERO_PAGE_KEYS:
        return fail("not_found", "页面背景槽位不存在", 404)

    try:
        requested = _parse_hero_layout(_body())
        conn = db.get_db()
        current = conn.execute(
            """
            SELECT position_x, position_y, mask_width, zoom, fit_mode
            FROM page_heroes
            WHERE page_key = %s
            """,
            (page_key,),
        ).fetchone()
        previous_default = repo.hero_default_config(page_key, conn)

        def resolve(field: str):
            if requested[field] is not None:
                return requested[field]
            if current is not None:
                return current[field] if field == "fit_mode" else int(current[field])
            return previous_default[field]

        position_x = resolve("position_x")
        position_y = resolve("position_y")
        mask_width = resolve("mask_width")
        zoom = resolve("zoom")
        fit_mode = resolve("fit_mode")

        conn.execute(
            """
            INSERT INTO page_hero_defaults (
                page_key, position_x, position_y, mask_width, zoom, fit_mode,
                updated_by, updated_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, now())
            ON CONFLICT (page_key) DO UPDATE SET
                position_x = EXCLUDED.position_x,
                position_y = EXCLUDED.position_y,
                mask_width = EXCLUDED.mask_width,
                zoom = EXCLUDED.zoom,
                fit_mode = EXCLUDED.fit_mode,
                updated_by = EXCLUDED.updated_by,
                updated_at = now()
            """,
            (
                page_key,
                position_x,
                position_y,
                mask_width,
                zoom,
                fit_mode,
                uuid.UUID(g.admin["id"]),
            ),
        )
        auth.audit(
            conn,
            "page_hero.set_default",
            actor_admin_id=uuid.UUID(g.admin["id"]),
            entity="page_hero",
            entity_id=page_key,
            detail={
                "position_x": position_x,
                "position_y": position_y,
                "mask_width": mask_width,
                "zoom": zoom,
                "fit_mode": fit_mode,
            },
            ip=auth.client_ip() or None,
            ua=auth.user_agent() or None,
        )
        conn.commit()
    except Exception as exc:
        db.get_db().rollback()
        return _content_error(exc)
    return ok(
        {
            "page_key": page_key,
            "defaults": {
                "position_x": position_x,
                "position_y": position_y,
                "mask_width": mask_width,
                "zoom": zoom,
                "fit_mode": fit_mode,
                "is_custom": True,
            },
            "heroes": repo.hero_payloads(),
        }
    )


@admin_bp.get("/team")
@auth.session_required
def admin_team():
    return ok(repo.admin_team())


@admin_bp.get("/team/<int:member_id>")
@auth.session_required
def admin_team_member(member_id: int):
    item = repo.admin_team_member(member_id)
    if item is None:
        return fail("not_found", "成员不存在", 404)
    return ok(item)


@admin_bp.post("/team")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_team_create():
    try:
        payload = _body()
        action = _content_action(payload)
        data = _team_payload(payload, forced_status=CONTENT_ACTION_STATUS[action])
        item = repo.create_team(data, uuid.UUID(g.admin["id"]))
        _content_audit("content.create.team", "team_member", str(item["id"]))
        return ok(item, 201)
    except Exception as exc:
        return _content_error(exc)


@admin_bp.put("/team/<int:member_id>")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_team_update(member_id: int):
    if repo.admin_team_member(member_id) is None:
        return fail("not_found", "成员不存在", 404)
    try:
        payload = _body()
        action = _content_action(payload)
        actor = uuid.UUID(g.admin["id"])
        if action == "draft":
            data = _team_payload(payload, forced_status="draft")
            item = repo.save_team_draft(member_id, data, _version(payload), actor)
            audit_action = "content.save_draft.team_member"
        elif action == "publish":
            _require_publish_fields(payload, TEAM_PUBLISH_FIELDS, "成员")
            data = _team_payload(payload, forced_status="published")
            item = repo.publish_team(member_id, data, _version(payload), actor)
            audit_action = "content.publish.team_member"
        else:
            item = repo.archive_team(member_id, _version(payload), actor)
            audit_action = "content.archive.team_member"
        if item is None:
            return fail("version_conflict", "内容已被他人修改，请刷新后重试", 409)
        _content_audit(audit_action, "team_member", str(member_id))
        return ok(item)
    except Exception as exc:
        return _content_error(exc)


@admin_bp.delete("/team/<int:member_id>/draft")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_team_discard_draft(member_id: int):
    if repo.admin_team_member(member_id) is None:
        return fail("not_found", "成员不存在", 404)
    try:
        payload = _body()
        item = repo.discard_team_draft(member_id, _version(payload), uuid.UUID(g.admin["id"]))
        if item is None:
            return fail("version_conflict", "内容已被他人修改，请刷新后重试", 409)
        _content_audit("content.discard_draft.team_member", "team_member", str(member_id))
        return ok(item)
    except Exception as exc:
        return _content_error(exc)


@admin_bp.delete("/team/<int:member_id>")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_team_delete(member_id: int):
    if repo.admin_team_member(member_id) is None:
        return fail("not_found", "成员不存在", 404)
    try:
        payload = _body()
        if not repo.delete_team(member_id, _version(payload), uuid.UUID(g.admin["id"])):
            return fail("version_conflict", "内容已被他人修改，请刷新后重试", 409)
        _content_audit("content.delete.team", "team_member", str(member_id))
        return ok({"deleted": member_id})
    except Exception as exc:
        return _content_error(exc)


# --- easter egg ---


@admin_bp.get("/easter-egg")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_easter_egg():
    limit = int(current_app.config.get("GALLERY_LIMIT", 100))
    data = repo.easter_egg_admin_payload(limit)
    if data is None:
        return fail("not_found", "彩蛋页不存在", 404)
    return ok(data)


@admin_bp.put("/easter-egg")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_easter_egg_update():
    try:
        payload = _body()
        conn = db.get_db()
        data = _normalize_easter_egg_data(conn, payload.get("data"))
        action = str(payload.get("action", "draft")).strip()
        actor = uuid.UUID(g.admin["id"])
        if action == "publish":
            item = repo.publish_page(
                "easter_egg",
                data,
                _version(payload),
                actor,
            )
            audit_action = "content.publish.page"
        elif action == "draft":
            item = repo.save_page_draft(
                "easter_egg",
                data,
                _version(payload),
                actor,
            )
            audit_action = "content.save_page_draft"
        else:
            return fail("validation_error", "action 只能是 draft 或 publish", 400)
        if item is None:
            return fail("version_conflict", "内容已被他人修改，请刷新后重试", 409)
        _content_audit(audit_action, "page", "easter_egg")
        return ok(item)
    except Exception as exc:
        return _content_error(exc)


@admin_bp.delete("/easter-egg/draft")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_easter_egg_discard_draft():
    try:
        item = repo.discard_page_draft(
            "easter_egg",
            _version(_body()),
            uuid.UUID(g.admin["id"]),
        )
        if item is None:
            return fail("version_conflict", "内容已被他人修改，请刷新后重试", 409)
        _content_audit("content.discard_page_draft", "page", "easter_egg")
        return ok(item)
    except Exception as exc:
        return _content_error(exc)


# --- pages ---


@admin_bp.get("/pages")
@auth.session_required
def admin_pages():
    return ok(repo.admin_pages())


@admin_bp.get("/pages/<key>")
@auth.session_required
def admin_page(key: str):
    if key not in PAGE_KEYS:
        return fail("not_found", "页面不存在", 404)
    item = repo.admin_page(key)
    if item is None:
        return fail("not_found", "页面不存在", 404)
    return ok(item)


@admin_bp.put("/pages/<key>")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_page_update(key: str):
    if key not in PAGE_KEYS:
        return fail("not_found", "页面不存在", 404)
    try:
        payload = _body()
        data = payload.get("data")
        if not isinstance(data, dict):
            raise auth.AuthError("validation_error", "data 必须是 JSON 对象", 400)
        problems = _validate_page_data(key, data)
        if problems:
            raise auth.AuthError(
                "validation_error",
                "页面数据不完整或类型错误：" + ", ".join(problems),
                400,
            )
        action = str(payload.get("action", "draft")).strip()
        actor = uuid.UUID(g.admin["id"])
        if action == "publish":
            item = repo.publish_page(key, data, _version(payload), actor)
            audit_action = "content.publish.page"
        elif action == "draft":
            item = repo.save_page_draft(key, data, _version(payload), actor)
            audit_action = "content.save_page_draft"
        else:
            return fail("validation_error", "action 只能是 draft 或 publish", 400)
        if item is None:
            return fail("version_conflict", "内容已被他人修改，请刷新后重试", 409)
        _content_audit(audit_action, "page", key)
        return ok(item)
    except Exception as exc:
        return _content_error(exc)


@admin_bp.delete("/pages/<key>/draft")
@auth.session_required
@auth.role_required("owner", "editor")
def admin_page_discard_draft(key: str):
    if key not in PAGE_KEYS:
        return fail("not_found", "页面不存在", 404)
    try:
        payload = _body()
        item = repo.discard_page_draft(key, _version(payload), uuid.UUID(g.admin["id"]))
        if item is None:
            return fail("version_conflict", "内容已被他人修改，请刷新后重试", 409)
        _content_audit("content.discard_page_draft", "page", key)
        return ok(item)
    except Exception as exc:
        return _content_error(exc)
