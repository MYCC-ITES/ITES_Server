"""WebAuthn-only admin authentication, sessions and audit helpers."""

from __future__ import annotations

import hashlib
import secrets
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from functools import wraps
from typing import Any

import click
from flask import current_app, g, has_request_context, jsonify, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from psycopg.types.json import Jsonb

from . import db

SESSION_COOKIE_DEFAULT = "admin_session"
CEREMONY_TTL_SECONDS = 5 * 60
PREVIEW_TOKEN_SALT = "ites-preview"
PREVIEW_TOKEN_TTL_SECONDS = 10 * 60
PAGE_PREVIEW_KEYS = {"site", "home", "about", "achievements"}
_buckets: dict[str, deque[float]] = defaultdict(deque)


class AuthError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


def _now() -> datetime:
    return datetime.now(timezone.utc)


def rp_id() -> str:
    return str(current_app.config.get("WEBAUTHN_RP_ID", "")).strip()


def rp_name() -> str:
    return str(current_app.config.get("WEBAUTHN_RP_NAME", "ITES 管理台")).strip()


def origins() -> list[str]:
    value = current_app.config.get("WEBAUTHN_ORIGINS", [])
    if isinstance(value, str):
        value = value.split(",")
    return [item.strip().rstrip("/") for item in value if item.strip()]


def admin_base_url() -> str:
    base = str(current_app.config.get("ADMIN_BASE_URL", "")).strip().rstrip("/")
    if base:
        return base
    allowed = origins()
    return allowed[0] if allowed else ""


def cookie_name() -> str:
    return str(current_app.config.get("ADMIN_COOKIE_NAME", SESSION_COOKIE_DEFAULT))


def cookie_secure() -> bool:
    return bool(current_app.config.get("SESSION_COOKIE_SECURE", True))


def session_idle_seconds() -> int:
    return int(current_app.config.get("SESSION_IDLE_MINUTES", 30)) * 60


def session_absolute_seconds() -> int:
    return int(current_app.config.get("SESSION_ABSOLUTE_HOURS", 12)) * 3600


def _preview_serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt=PREVIEW_TOKEN_SALT)


def make_preview_token(kind: str, content_id: int) -> str:
    return _preview_serializer().dumps({"kind": kind, "id": int(content_id)})


def make_page_preview_token(key: str) -> str:
    return _preview_serializer().dumps({"kind": "pages", "key": key})


def read_preview_token(token: str) -> dict[str, Any]:
    try:
        payload = _preview_serializer().loads(token, max_age=PREVIEW_TOKEN_TTL_SECONDS)
    except SignatureExpired as exc:
        raise AuthError("preview_expired", "预览链接已过期，请回到管理台重新生成。", 410) from exc
    except BadSignature as exc:
        raise AuthError("preview_invalid", "预览链接无效。", 403) from exc
    if not isinstance(payload, dict):
        raise AuthError("preview_invalid", "预览链接无效。", 403)
    kind = payload.get("kind")
    if kind == "pages":
        key = payload.get("key")
        if key not in PAGE_PREVIEW_KEYS:
            raise AuthError("preview_invalid", "预览链接无效。", 403)
        return {"kind": "pages", "key": key}
    content_id = payload.get("id")
    if kind not in {"works", "news", "team"} or not isinstance(content_id, int):
        raise AuthError("preview_invalid", "预览链接无效。", 403)
    return {"kind": kind, "id": content_id}


def client_ip() -> str:
    # Nginx 会用 $remote_addr 覆盖 X-Real-IP；后端只监听回环，不信任客户端自带 XFF。
    value = request.headers.get("X-Real-IP", "").strip()
    value = value or (request.remote_addr or "")
    return value[:64]


def user_agent() -> str:
    return request.headers.get("User-Agent", "")[:512]


def origin_allowed() -> bool:
    origin = request.headers.get("Origin", "").rstrip("/")
    return bool(origin and origin in origins())


def require_origin() -> None:
    if not origins():
        raise AuthError("server_config", "管理台未配置允许的 Origin", 500)
    if not origin_allowed():
        raise AuthError("origin_not_allowed", "请求来源不被允许", 403)


def hash_token(token: str) -> bytes:
    return hashlib.sha256(token.encode("utf-8")).digest()


def rate_limited(key: str, limit: int = 10, window_seconds: int = 60) -> bool:
    now = _now().timestamp()
    bucket = _buckets[key]
    while bucket and now - bucket[0] > window_seconds:
        bucket.popleft()
    if len(bucket) >= limit:
        return True
    bucket.append(now)
    return False


def reset_rate_limits() -> None:
    _buckets.clear()


def audit(
    conn,
    action: str,
    *,
    actor_admin_id: uuid.UUID | None = None,
    entity: str | None = None,
    entity_id: str | None = None,
    detail: dict[str, Any] | None = None,
    ip: str | None = None,
    ua: str | None = None,
) -> None:
    conn.execute(
        """
        INSERT INTO admin_audit
            (actor_admin_id, action, entity, entity_id, detail, ip, user_agent)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        """,
        (
            actor_admin_id,
            action,
            entity,
            entity_id,
            Jsonb(detail or {}),
            ip,
            ua,
        ),
    )


def create_session(conn, admin_id: uuid.UUID) -> tuple[str, str, uuid.UUID]:
    token = secrets.token_urlsafe(32)
    csrf = secrets.token_urlsafe(32)
    session_id = uuid.uuid4()
    now = _now()
    conn.execute(
        """
        INSERT INTO admin_sessions
            (id, admin_id, token_hash, csrf_token, ip, user_agent,
             idle_expires_at, absolute_expires_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            session_id,
            admin_id,
            hash_token(token),
            csrf,
            client_ip() or None,
            user_agent() or None,
            now + timedelta(seconds=session_idle_seconds()),
            now + timedelta(seconds=session_absolute_seconds()),
        ),
    )
    return token, csrf, session_id


def set_session_cookie(response, token: str) -> None:
    response.set_cookie(
        cookie_name(),
        token,
        max_age=session_absolute_seconds(),
        httponly=True,
        secure=cookie_secure(),
        samesite="Strict",
        path="/",
    )


def clear_session_cookie(response) -> None:
    response.delete_cookie(cookie_name(), path="/", secure=cookie_secure(), samesite="Strict")


def session_payload(row) -> dict[str, Any]:
    return {
        "id": str(row["id"]),
        "admin_id": str(row["admin_id"]),
        "created_at": row["created_at"].isoformat(),
        "last_seen_at": row["last_seen_at"].isoformat(),
        "idle_expires_at": row["idle_expires_at"].isoformat(),
        "absolute_expires_at": row["absolute_expires_at"].isoformat(),
    }


def load_session() -> dict[str, Any] | None:
    token = request.cookies.get(cookie_name())
    if not token:
        return None
    conn = db.get_db()
    row = conn.execute(
        """
        SELECT s.id, s.admin_id, s.csrf_token, s.created_at, s.last_seen_at,
               s.idle_expires_at, s.absolute_expires_at,
               a.handle, a.display_name, a.role, a.status
        FROM admin_sessions s
        JOIN admins a ON a.id = s.admin_id
        WHERE s.token_hash = %s
          AND s.revoked_at IS NULL
          AND s.idle_expires_at > now()
          AND s.absolute_expires_at > now()
        """,
        (hash_token(token),),
    ).fetchone()
    if row is None:
        return None
    if row["status"] != "active":
        conn.execute("UPDATE admin_sessions SET revoked_at = now() WHERE id = %s", (row["id"],))
        conn.commit()
        return None

    now = _now()
    if row["last_seen_at"] < now - timedelta(seconds=60):
        idle_until = min(
            now + timedelta(seconds=session_idle_seconds()),
            row["absolute_expires_at"],
        )
        conn.execute(
            "UPDATE admin_sessions SET last_seen_at = now(), idle_expires_at = %s WHERE id = %s",
            (idle_until, row["id"]),
        )
        conn.commit()
        row["last_seen_at"] = now
        row["idle_expires_at"] = idle_until

    g.admin = {
        "id": str(row["admin_id"]),
        "handle": row["handle"],
        "display_name": row["display_name"],
        "role": row["role"],
    }
    g.admin_session = {
        "id": str(row["id"]),
        "admin_id": str(row["admin_id"]),
        "csrf_token": row["csrf_token"],
        "created_at": row["created_at"],
        "last_seen_at": row["last_seen_at"],
        "idle_expires_at": row["idle_expires_at"],
        "absolute_expires_at": row["absolute_expires_at"],
    }
    return g.admin_session


def unauthorized() -> tuple:
    return (
        jsonify(ok=False, error={"code": "unauthorized", "message": "请先登录"}),
        401,
    )


def csrf_failed() -> tuple:
    return (
        jsonify(ok=False, error={"code": "csrf_failed", "message": "CSRF 校验失败"}),
        403,
    )


def session_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if load_session() is None:
            return unauthorized()
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            supplied = request.headers.get("X-CSRF-Token", "")
            expected = g.admin_session["csrf_token"]
            if not secrets.compare_digest(supplied, expected):
                return csrf_failed()
            origin = request.headers.get("Origin", "").rstrip("/")
            if origin and origin not in origins():
                return csrf_failed()
        return view(*args, **kwargs)

    return wrapped


def role_required(*roles: str):
    def decorator(view):
        @wraps(view)
        def wrapped(*args, **kwargs):
            if getattr(g, "admin", {}).get("role") not in roles:
                return (
                    jsonify(ok=False, error={"code": "forbidden", "message": "权限不足"}),
                    403,
                )
            return view(*args, **kwargs)

        return wrapped

    return decorator


def create_invite(
    conn,
    admin_id: uuid.UUID,
    *,
    purpose: str = "bind",
    created_by: uuid.UUID | None = None,
    ttl_minutes: int = 10,
) -> str:
    token = secrets.token_urlsafe(32)
    conn.execute(
        """
        INSERT INTO admin_invites
            (admin_id, token_hash, purpose, created_by, expires_at, ip, user_agent)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        """,
        (
            admin_id,
            hash_token(token),
            purpose,
            created_by,
            _now() + timedelta(minutes=ttl_minutes),
            client_ip() if has_request_context() else None,
            user_agent() if has_request_context() else None,
        ),
    )
    return token


def invite_url(token: str) -> str:
    base = admin_base_url()
    return f"{base}/console-9f3c2a7e#bind={token}" if base else f"/console-9f3c2a7e#bind={token}"


# ---------- CLI ----------


@click.group("admin")
def admin_cli() -> None:
    """管理台账号与绑定链接。"""


@admin_cli.command("invite")
@click.option("--handle", required=True, help="管理员标识，如 yu-yiru")
@click.option("--display-name", default="", help="显示名（默认与 handle 相同）")
@click.option("--role", type=click.Choice(["owner", "editor", "viewer"]), default="editor")
@click.option("--rebind", is_flag=True, help="为已有管理员重新签发绑定链接")
def admin_invite(handle: str, display_name: str, role: str, rebind: bool) -> None:
    handle = handle.strip().lower()
    requested_name = display_name.strip() or handle
    existing = False
    with db._connect(db._dsn(), autocommit=False) as conn:
        row = conn.execute(
            "SELECT id, status, role, display_name FROM admins WHERE handle = %s",
            (handle,),
        ).fetchone()
        if row is not None and not rebind:
            raise click.ClickException(f"管理员 {handle} 已存在；重新绑定请加 --rebind")
        if row is not None:
            if row["status"] != "active":
                raise click.ClickException(f"管理员 {handle} 已禁用")
            existing = True
            admin_id = row["id"]
            actual_role = row["role"]
            actual_name = row["display_name"]
        else:
            admin_id = conn.execute(
                """
                INSERT INTO admins (handle, display_name, role)
                VALUES (%s, %s, %s)
                RETURNING id
                """,
                (handle, requested_name, role),
            ).fetchone()["id"]
            actual_role = role
            actual_name = requested_name
        token = create_invite(conn, admin_id, purpose="rebind" if existing else "bind")
        conn.commit()
    click.echo(f"管理员: {handle} ({actual_role})")
    if existing and (requested_name != actual_name or role != actual_role):
        click.echo(
            f"提示：--rebind 不会修改已有管理员的角色/显示名；"
            f"当前为 {actual_role} / {actual_name}"
        )
    click.echo(f"绑定链接（10 分钟内有效，仅显示一次）:\n{invite_url(token)}")


@admin_cli.group("credential")
def admin_credential_cli() -> None:
    """查看与吊销管理员的通行密钥。"""


@admin_credential_cli.command("list")
@click.argument("handle")
def admin_credential_list(handle: str) -> None:
    with db._connect(db._dsn(), autocommit=True) as conn:
        admin = conn.execute(
            "SELECT id, handle FROM admins WHERE handle = %s",
            (handle.strip().lower(),),
        ).fetchone()
        if admin is None:
            raise click.ClickException(f"管理员不存在: {handle}")
        rows = conn.execute(
            """
            SELECT id, label, transports, created_at, last_used_at
            FROM admin_credentials
            WHERE admin_id = %s
            ORDER BY created_at
            """,
            (admin["id"],),
        ).fetchall()
    if not rows:
        click.echo(f"{admin['handle']} 还没有通行密钥")
        return
    for row in rows:
        transports = ",".join(row["transports"] or [])
        click.echo(
            f"{row['id']}  {row['label'] or '-'}  "
            f"created={row['created_at'].isoformat()}  "
            f"last_used={row['last_used_at'].isoformat() if row['last_used_at'] else '-'}  "
            f"transports={transports or '-'}"
        )


@admin_credential_cli.command("revoke")
@click.argument("credential_id")
def admin_credential_revoke(credential_id: str) -> None:
    try:
        target = uuid.UUID(credential_id)
    except ValueError as exc:
        raise click.ClickException("通行密钥 ID 无效") from exc
    with db._connect(db._dsn(), autocommit=False) as conn:
        row = conn.execute(
            """
            DELETE FROM admin_credentials
            WHERE id = %s
            RETURNING id, admin_id, label
            """,
            (target,),
        ).fetchone()
        if row is None:
            raise click.ClickException(f"通行密钥不存在: {credential_id}")
        audit(
            conn,
            "admin.revoke_credential",
            entity="admin_credential",
            entity_id=str(row["id"]),
            detail={"source": "cli", "admin_id": str(row["admin_id"]), "label": row["label"]},
        )
        conn.commit()
    click.echo(f"已吊销通行密钥 {row['id']}（{row['label'] or '未命名'}）")


@admin_cli.command("list")
def admin_list() -> None:
    with db._connect(db._dsn(), autocommit=True) as conn:
        rows = conn.execute(
            """
            SELECT a.handle, a.display_name, a.role, a.status, a.last_login_at,
                   (SELECT count(*) FROM admin_credentials c WHERE c.admin_id = a.id) AS keys
            FROM admins a
            ORDER BY a.created_at
            """
        ).fetchall()
    if not rows:
        click.echo("还没有管理员；请执行 sudo ites admin invite --handle <handle> --role owner")
        return
    for row in rows:
        click.echo(
            f"{row['handle']:<20} {row['role']:<7} {row['status']:<8} "
            f"keys={row['keys']} last_login={row['last_login_at'] or '-'}"
        )


@admin_cli.command("disable")
@click.argument("handle")
@click.option(
    "--revoke-credentials",
    is_flag=True,
    help="同时吊销该管理员的全部通行密钥（重新启用不会恢复）",
)
def admin_disable(handle: str, revoke_credentials: bool) -> None:
    with db._connect(db._dsn(), autocommit=False) as conn:
        row = conn.execute(
            "UPDATE admins SET status = 'disabled' WHERE handle = %s RETURNING id",
            (handle.strip().lower(),),
        ).fetchone()
        if row is None:
            raise click.ClickException(f"管理员不存在: {handle}")
        conn.execute(
            "UPDATE admin_sessions SET revoked_at = now() WHERE admin_id = %s AND revoked_at IS NULL",
            (row["id"],),
        )
        revoked = 0
        if revoke_credentials:
            revoked = conn.execute(
                "DELETE FROM admin_credentials WHERE admin_id = %s", (row["id"],)
            ).rowcount
        conn.commit()
    click.echo(f"已禁用 {handle}，并吊销其全部会话")
    if revoke_credentials:
        click.echo(f"已吊销 {revoked} 把通行密钥")


@admin_cli.command("enable")
@click.argument("handle")
def admin_enable(handle: str) -> None:
    with db._connect(db._dsn(), autocommit=False) as conn:
        row = conn.execute(
            "UPDATE admins SET status = 'active' WHERE handle = %s RETURNING id",
            (handle.strip().lower(),),
        ).fetchone()
        if row is None:
            raise click.ClickException(f"管理员不存在: {handle}")
        conn.commit()
    click.echo(f"已启用 {handle}")
