from __future__ import annotations

import base64
import copy
import hashlib
import io
import json
import os
import tempfile
import time
import unittest
import uuid
from pathlib import Path
from unittest import mock
from urllib.parse import parse_qs, quote, urlsplit

import cbor2
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from PIL import Image

from backend import auth, content_assistant, create_app, media

RP_ID = "localhost"
ORIGIN = "http://localhost"


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def image_bytes(
    image_format: str = "PNG",
    *,
    size: tuple[int, int] = (600, 400),
    color: tuple[int, int, int] = (30, 160, 190),
    exif: Image.Exif | None = None,
) -> bytes:
    buffer = io.BytesIO()
    image = Image.new("RGB", size, color)
    options = {"exif": exif} if exif is not None else {}
    image.save(buffer, format=image_format, **options)
    return buffer.getvalue()


class SoftwareAuthenticator:
    """Minimal CTAP2-like authenticator used to exercise the WebAuthn flow."""

    def __init__(self) -> None:
        self.key = ec.generate_private_key(ec.SECP256R1())
        numbers = self.key.public_key().public_numbers()
        self.credential_id = os.urandom(16)
        self.cose_key = cbor2.dumps(
            {
                1: 2,  # kty: EC2
                3: -7,  # alg: ES256
                -1: 1,  # crv: P-256
                -2: numbers.x.to_bytes(32, "big"),
                -3: numbers.y.to_bytes(32, "big"),
            }
        )
        self.sign_count = 0

    def registration(self, challenge: str) -> dict:
        auth_data = (
            hashlib.sha256(RP_ID.encode()).digest()
            + bytes([0x45])  # UP + UV + AT
            + (0).to_bytes(4, "big")
            + b"\0" * 16
            + len(self.credential_id).to_bytes(2, "big")
            + self.credential_id
            + self.cose_key
        )
        attestation = cbor2.dumps({"fmt": "none", "attStmt": {}, "authData": auth_data})
        client_data = json.dumps(
            {
                "type": "webauthn.create",
                "challenge": challenge,
                "origin": ORIGIN,
                "crossOrigin": False,
            }
        ).encode("utf-8")
        return {
            "id": b64url(self.credential_id),
            "rawId": b64url(self.credential_id),
            "type": "public-key",
            "response": {
                "clientDataJSON": b64url(client_data),
                "attestationObject": b64url(attestation),
                "transports": ["usb"],
            },
            "clientExtensionResults": {},
        }

    def assertion(self, challenge: str, user_id: uuid.UUID) -> dict:
        self.sign_count += 1
        auth_data = (
            hashlib.sha256(RP_ID.encode()).digest()
            + bytes([0x05])  # UP + UV
            + self.sign_count.to_bytes(4, "big")
        )
        client_data = json.dumps(
            {
                "type": "webauthn.get",
                "challenge": challenge,
                "origin": ORIGIN,
                "crossOrigin": False,
            }
        ).encode("utf-8")
        signature = self.key.sign(
            auth_data + hashlib.sha256(client_data).digest(), ec.ECDSA(hashes.SHA256())
        )
        return {
            "id": b64url(self.credential_id),
            "rawId": b64url(self.credential_id),
            "type": "public-key",
            "response": {
                "authenticatorData": b64url(auth_data),
                "clientDataJSON": b64url(client_data),
                "signature": b64url(signature),
                "userHandle": b64url(user_id.bytes),
            },
            "clientExtensionResults": {},
        }


class AdminAuthTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.dsn = os.environ.get("TEST_DATABASE_URL", "")
        if not self.dsn:
            self.skipTest("TEST_DATABASE_URL 未设置")
        self._instance_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self._instance_dir.cleanup)
        self.app = create_app(
            {
                "TESTING": True,
                "DATABASE_URL": self.dsn,
                "AUTO_MIGRATE": True,
                "INSTANCE_PATH": self._instance_dir.name,
                "WEBAUTHN_RP_ID": RP_ID,
                "WEBAUTHN_RP_NAME": "ITES Test",
                "WEBAUTHN_ORIGINS": [ORIGIN],
                "ADMIN_BASE_URL": ORIGIN,
                "PUBLIC_BASE_URL": "https://preview.test",
                "SESSION_COOKIE_SECURE": False,
                "ADMIN_COOKIE_NAME": "admin_session",
            }
        )
        self.client = self.app.test_client()
        self.pool = self.app.extensions["ites_db_pool"]
        with self.pool.connection() as conn:
            conn.execute("TRUNCATE admins CASCADE")
            conn.execute("TRUNCATE rate_limits")
            conn.execute("TRUNCATE webauthn_ceremonies")

        self.admin_id = uuid.uuid4()
        self.token = "test-invite-token"
        with self.pool.connection() as conn:
            conn.execute(
                """
                INSERT INTO admins (id, handle, display_name, role)
                VALUES (%s, 'tester', 'Tester', 'owner')
                """,
                (self.admin_id,),
            )
            conn.execute(
                """
                INSERT INTO admin_invites (admin_id, token_hash, expires_at)
                VALUES (%s, %s, now() + interval '10 minutes')
                """,
                (self.admin_id, auth.hash_token(self.token)),
            )

    def tearDown(self) -> None:
        pool = getattr(self, "pool", None)
        if pool is not None:
            pool.close()

    def _headers(self, csrf: str | None = None) -> dict:
        headers = {"Origin": ORIGIN}
        if csrf:
            headers["X-CSRF-Token"] = csrf
        return headers

    def _register(self) -> tuple[SoftwareAuthenticator, str]:
        authenticator = SoftwareAuthenticator()
        options = self.client.post(
            "/api/admin/webauthn/register/options",
            json={"token": self.token, "label": "test key"},
            headers=self._headers(),
        )
        self.assertEqual(options.status_code, 200, options.get_json())
        data = options.get_json()["data"]
        verified = self.client.post(
            "/api/admin/webauthn/register/verify",
            json={
                "ceremony_id": data["ceremony_id"],
                "credential": authenticator.registration(data["publicKey"]["challenge"]),
                "label": "test key",
            },
            headers=self._headers(),
        )
        self.assertEqual(verified.status_code, 200, verified.get_json())
        return authenticator, verified.get_json()["data"]["csrf_token"]

    def test_register_login_logout_and_csrf(self) -> None:
        authenticator, csrf = self._register()
        self.assertIsNotNone(self.client.get_cookie("admin_session"))

        session = self.client.get("/api/admin/session")
        self.assertEqual(session.status_code, 200)
        session_data = session.get_json()["data"]
        self.assertEqual(session_data["admin"]["handle"], "tester")
        self.assertEqual(
            set(session_data["assistant"]),
            {"configured", "max_files", "max_file_bytes", "max_total_bytes"},
        )
        self.assertIsInstance(session_data["assistant"]["configured"], bool)

        no_csrf = self.client.post("/api/admin/logout", json={}, headers=self._headers())
        self.assertEqual(no_csrf.status_code, 403)

        logout = self.client.post("/api/admin/logout", json={}, headers=self._headers(csrf))
        self.assertEqual(logout.status_code, 200)

        options = self.client.post(
            "/api/admin/webauthn/login/options",
            json={"handle": "tester"},
            headers=self._headers(),
        )
        self.assertEqual(options.status_code, 200, options.get_json())
        data = options.get_json()["data"]
        self.assertNotIn("allowCredentials", data["publicKey"])

        login = self.client.post(
            "/api/admin/webauthn/login/verify",
            json={
                "ceremony_id": data["ceremony_id"],
                "credential": authenticator.assertion(
                    data["publicKey"]["challenge"], self.admin_id
                ),
            },
            headers=self._headers(),
        )
        self.assertEqual(login.status_code, 200, login.get_json())
        self.assertIsNotNone(self.client.get_cookie("admin_session"))

    def test_usernameless_options_omit_allow_credentials(self) -> None:
        self._register()
        response = self.client.post(
            "/api/admin/webauthn/login/options",
            json={},
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 200, response.get_json())
        public_key = response.get_json()["data"]["publicKey"]
        self.assertNotIn("allowCredentials", public_key)

    def test_content_crud_http_and_version_conflict(self) -> None:
        _authenticator, csrf = self._register()
        slug = "test-http-content-work"
        payload = {
            "slug": slug,
            "title": "HTTP 测试作品",
            "summary": "通过管理 API 创建的作品。",
            "year": "2026",
            "featured": False,
            "cover": "grid",
            "cover_image": "",
            "gallery": [],
            "plan": {},
            "plans": [],
            "accent": "teal",
            "body": [],
            "meta": [],
            "results": [],
            "tags": ["HTTP"],
            "status": "published",
            "sort_order": 99,
        }
        try:
            created = self.client.post(
                "/api/admin/works", json=payload, headers=self._headers(csrf)
            )
            self.assertEqual(created.status_code, 201, created.get_json())
            item = created.get_json()["data"]
            self.assertEqual(item["version"], 1)
            self.assertIn(
                slug,
                [row["slug"] for row in self.client.get("/api/works").get_json()["data"]["items"]],
            )

            update_payload = {**payload, "title": "HTTP 测试作品（更新）", "version": 1}
            updated = self.client.put(
                f"/api/admin/works/{item['id']}", json=update_payload, headers=self._headers(csrf)
            )
            self.assertEqual(updated.status_code, 200, updated.get_json())
            self.assertEqual(updated.get_json()["data"]["version"], 2)

            conflict = self.client.put(
                f"/api/admin/works/{item['id']}",
                json={**update_payload, "version": 1},
                headers=self._headers(csrf),
            )
            self.assertEqual(conflict.status_code, 409)

            deleted = self.client.delete(
                f"/api/admin/works/{item['id']}",
                json={"version": 2},
                headers=self._headers(csrf),
            )
            self.assertEqual(deleted.status_code, 200, deleted.get_json())
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM works WHERE slug = %s", (slug,))

    def test_publish_rejects_incomplete_payload_for_all_content_types(self) -> None:
        _authenticator, csrf = self._register()
        cases = [
            (
                "works",
                "test-http-incomplete-work",
                self._work_payload(
                    "test-http-incomplete-work",
                    cover_image="/media/club-logo.png",
                ),
                "cover_image",
                "/media/club-logo.png",
            ),
            (
                "news",
                "test-http-incomplete-news",
                {
                    "slug": "test-http-incomplete-news",
                    "title": "不完整发布测试消息",
                    "date": "2026-12-20",
                    "category": "测试",
                    "summary": "验证发布缺字段会被拒绝。",
                    "featured": False,
                    "accent": "pink",
                    "image": "/media/welcome-2026-09.jpg",
                    "image_alt": "封面",
                    "image_caption": "说明",
                    "body": [],
                    "status": "draft",
                    "sort_order": 99,
                },
                "image",
                "/media/welcome-2026-09.jpg",
            ),
            (
                "team",
                "test-http-incomplete-team",
                {
                    "slug": "test-http-incomplete-team",
                    "name": "不完整发布测试成员",
                    "role": "测试角色",
                    "grade": "2026 级",
                    "initials": "TM",
                    "avatar_url": "/media/club-logo.png",
                    "accent": "teal",
                    "bio": "验证发布缺字段会被拒绝。",
                    "body": [],
                    "skills": ["测试"],
                    "project_slugs": [],
                    "status": "draft",
                    "sort_order": 99,
                },
                "avatar_url",
                "/media/club-logo.png",
            ),
        ]
        created_ids: list[tuple[str, int]] = []
        try:
            for kind, _slug, payload, missing_field, expected_value in cases:
                created = self.client.post(
                    f"/api/admin/{kind}",
                    json=payload,
                    headers=self._headers(csrf),
                )
                self.assertEqual(created.status_code, 201, created.get_json())
                item_id = created.get_json()["data"]["id"]
                created_ids.append((kind, item_id))

                incomplete = {
                    **payload,
                    "action": "publish",
                    "version": created.get_json()["data"]["version"],
                }
                incomplete.pop(missing_field)
                rejected = self.client.put(
                    f"/api/admin/{kind}/{item_id}",
                    json=incomplete,
                    headers=self._headers(csrf),
                )
                self.assertEqual(rejected.status_code, 400, rejected.get_json())
                self.assertIn(missing_field, rejected.get_json()["error"]["message"])

                reloaded = self.client.get(
                    f"/api/admin/{kind}/{item_id}",
                    headers=self._headers(),
                )
                self.assertEqual(reloaded.status_code, 200, reloaded.get_json())
                self.assertEqual(reloaded.get_json()["data"][missing_field], expected_value)
        finally:
            for kind, item_id in created_ids:
                self.client.delete(
                    f"/api/admin/{kind}/{item_id}",
                    json={"version": 1},
                    headers=self._headers(csrf),
                )
            with self.pool.connection() as conn:
                conn.execute(
                    "DELETE FROM works WHERE slug = %s",
                    ("test-http-incomplete-work",),
                )
                conn.execute(
                    "DELETE FROM news WHERE slug = %s",
                    ("test-http-incomplete-news",),
                )
                conn.execute(
                    "DELETE FROM team_members WHERE slug = %s",
                    ("test-http-incomplete-team",),
                )

    def test_published_work_draft_stays_private_until_explicit_publish(self) -> None:
        _authenticator, csrf = self._register()
        slug = "test-http-published-draft"
        payload = self._work_payload(slug, status="published", title="线上标题")
        try:
            created = self.client.post(
                "/api/admin/works", json=payload, headers=self._headers(csrf)
            )
            self.assertEqual(created.status_code, 201, created.get_json())
            item = created.get_json()["data"]
            self.assertEqual(
                self.client.get(f"/api/works/{slug}").get_json()["data"]["title"],
                "线上标题",
            )

            draft_payload = {
                **payload,
                "title": "未发布草稿标题",
                "featured": True,
                "version": item["version"],
                "action": "draft",
            }
            saved = self.client.put(
                f"/api/admin/works/{item['id']}",
                json=draft_payload,
                headers=self._headers(csrf),
            )
            self.assertEqual(saved.status_code, 200, saved.get_json())
            saved_data = saved.get_json()["data"]
            self.assertEqual(saved_data["title"], "未发布草稿标题")
            self.assertEqual(saved_data["status"], "published")
            self.assertTrue(saved_data["has_draft"])
            self.assertTrue(saved_data["draft_updated_at"])
            self.assertEqual(saved_data["updated_at"], item["updated_at"])

            reloaded = self.client.get(
                f"/api/admin/works/{item['id']}",
                headers=self._headers(),
            )
            self.assertEqual(reloaded.status_code, 200, reloaded.get_json())
            self.assertEqual(reloaded.get_json()["data"]["title"], "未发布草稿标题")

            public = self.client.get(f"/api/works/{slug}")
            self.assertEqual(public.status_code, 200, public.get_json())
            self.assertEqual(public.get_json()["data"]["title"], "线上标题")
            public_item = next(
                row
                for row in self.client.get("/api/works").get_json()["data"]["items"]
                if row["slug"] == slug
            )
            self.assertFalse(public_item["featured"])

            preview_token = self.client.post(
                "/api/admin/preview-token",
                json={"kind": "works", "id": item["id"]},
                headers=self._headers(csrf),
            )
            self.assertEqual(preview_token.status_code, 200, preview_token.get_json())
            token = preview_token.get_json()["data"]["url"].split("preview=", 1)[1]
            preview = self.client.get(f"/api/preview/{token}")
            self.assertEqual(preview.status_code, 200, preview.get_json())
            self.assertEqual(preview.get_json()["data"]["title"], "未发布草稿标题")
            self.assertEqual(
                self.client.get(f"/works/{slug}?preview={token}").status_code,
                200,
            )

            discarded = self.client.delete(
                f"/api/admin/works/{item['id']}/draft",
                json={"version": saved_data["version"]},
                headers=self._headers(csrf),
            )
            self.assertEqual(discarded.status_code, 200, discarded.get_json())
            discarded_data = discarded.get_json()["data"]
            self.assertFalse(discarded_data["has_draft"])
            self.assertEqual(discarded_data["title"], "线上标题")

            saved_again = self.client.put(
                f"/api/admin/works/{item['id']}",
                json={
                    **draft_payload,
                    "version": discarded_data["version"],
                },
                headers=self._headers(csrf),
            )
            self.assertEqual(saved_again.status_code, 200, saved_again.get_json())
            published = self.client.put(
                f"/api/admin/works/{item['id']}",
                json={
                    **payload,
                    "title": "已发布新标题",
                    "featured": True,
                    "version": saved_again.get_json()["data"]["version"],
                    "action": "publish",
                },
                headers=self._headers(csrf),
            )
            self.assertEqual(published.status_code, 200, published.get_json())
            published_data = published.get_json()["data"]
            self.assertFalse(published_data["has_draft"])
            self.assertEqual(published_data["status"], "published")
            public = self.client.get(f"/api/works/{slug}")
            self.assertEqual(public.status_code, 200, public.get_json())
            self.assertEqual(public.get_json()["data"]["title"], "已发布新标题")
            self.assertTrue(public.get_json()["data"]["featured"])

            archived = self.client.put(
                f"/api/admin/works/{item['id']}",
                json={"version": published_data["version"], "action": "archive"},
                headers=self._headers(csrf),
            )
            self.assertEqual(archived.status_code, 200, archived.get_json())
            self.assertEqual(archived.get_json()["data"]["status"], "archived")
            self.assertEqual(self.client.get(f"/api/works/{slug}").status_code, 404)
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM works WHERE slug = %s", (slug,))

    def test_news_and_team_published_drafts_do_not_unpublish_content(self) -> None:
        _authenticator, csrf = self._register()
        news_slug = "test-http-news-draft"
        member_slug = "test-http-team-draft"
        news_payload = {
            "slug": news_slug,
            "title": "线上消息",
            "date": "2026-12-20",
            "category": "测试",
            "summary": "用于验证消息草稿不会下架。",
            "featured": False,
            "accent": "pink",
            "image": "",
            "image_alt": "",
            "image_caption": "",
            "body": [],
            "status": "published",
            "sort_order": 99,
        }
        team_payload = {
            "slug": member_slug,
            "name": "线上成员",
            "role": "测试角色",
            "grade": "2026 级",
            "initials": "TS",
            "avatar_url": "",
            "accent": "teal",
            "bio": "用于验证成员草稿不会下架。",
            "body": [
                {
                    "heading": "个人简介",
                    "paragraphs": ["用于验证成员富文本正文草稿不会下架。"],
                    "bullets": [],
                }
            ],
            "skills": ["测试"],
            "project_slugs": [],
            "status": "published",
            "sort_order": 99,
        }
        try:
            news = self.client.post(
                "/api/admin/news", json=news_payload, headers=self._headers(csrf)
            )
            member = self.client.post(
                "/api/admin/team", json=team_payload, headers=self._headers(csrf)
            )
            self.assertEqual(news.status_code, 201, news.get_json())
            self.assertEqual(member.status_code, 201, member.get_json())
            news_id = news.get_json()["data"]["id"]
            member_id = member.get_json()["data"]["id"]

            news_draft = self.client.put(
                f"/api/admin/news/{news_id}",
                json={**news_payload, "title": "未发布消息草稿", "version": 1, "action": "draft"},
                headers=self._headers(csrf),
            )
            team_draft = self.client.put(
                f"/api/admin/team/{member_id}",
                json={**team_payload, "name": "未发布成员草稿", "version": 1, "action": "draft"},
                headers=self._headers(csrf),
            )
            self.assertEqual(news_draft.status_code, 200, news_draft.get_json())
            self.assertEqual(team_draft.status_code, 200, team_draft.get_json())
            self.assertTrue(news_draft.get_json()["data"]["has_draft"])
            self.assertTrue(team_draft.get_json()["data"]["has_draft"])

            public_news = self.client.get(f"/api/news/{news_slug}")
            public_member = self.client.get(f"/api/team/{member_slug}")
            self.assertEqual(public_news.status_code, 200, public_news.get_json())
            self.assertEqual(public_member.status_code, 200, public_member.get_json())
            self.assertEqual(public_news.get_json()["data"]["title"], "线上消息")
            self.assertEqual(public_member.get_json()["data"]["name"], "线上成员")
            self.assertEqual(
                public_member.get_json()["data"]["body"][0]["paragraphs"],
                ["用于验证成员富文本正文草稿不会下架。"],
            )

            news_published = self.client.put(
                f"/api/admin/news/{news_id}",
                json={**news_payload, "title": "已发布消息", "version": 2, "action": "publish"},
                headers=self._headers(csrf),
            )
            team_published = self.client.put(
                f"/api/admin/team/{member_id}",
                json={**team_payload, "name": "已发布成员", "version": 2, "action": "publish"},
                headers=self._headers(csrf),
            )
            self.assertEqual(news_published.status_code, 200, news_published.get_json())
            self.assertEqual(team_published.status_code, 200, team_published.get_json())
            self.assertEqual(
                self.client.get(f"/api/news/{news_slug}").get_json()["data"]["title"],
                "已发布消息",
            )
            self.assertEqual(
                self.client.get(f"/api/team/{member_slug}").get_json()["data"]["name"],
                "已发布成员",
            )
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM news WHERE slug = %s", (news_slug,))
                conn.execute("DELETE FROM team_members WHERE slug = %s", (member_slug,))

    def test_rich_text_is_sanitized_and_preview_token_reads_draft(self) -> None:
        _authenticator, csrf = self._register()
        slug = "test-http-rich-preview"
        payload = {
            "slug": slug,
            "title": "富文本预览测试",
            "summary": "验证清洗和预览链接。",
            "year": "2026",
            "featured": False,
            "cover": "grid",
            "accent": "pink",
            "body": [
                {
                    "heading": "正文",
                    "html": (
                        '<p onclick="alert(1)">段落<script>alert(1)</script>'
                        '<span style="font-size:24px;color:red;position:fixed">大字</span></p>'
                    ),
                }
            ],
            "meta": [],
            "results": [],
            "tags": [],
            "status": "draft",
            "sort_order": 99,
        }
        try:
            created = self.client.post(
                "/api/admin/works", json=payload, headers=self._headers(csrf)
            )
            self.assertEqual(created.status_code, 201, created.get_json())
            item = created.get_json()["data"]
            html = item["body"][0]["html"]
            self.assertIn("font-size:24px", html)
            self.assertIn("color:red", html)
            self.assertNotIn("script", html)
            self.assertNotIn("onclick", html)
            self.assertNotIn("position", html)

            self.assertEqual(self.client.get(f"/api/works/{slug}").status_code, 404)
            preview = self.client.post(
                "/api/admin/preview-token",
                json={"kind": "works", "id": item["id"]},
                headers=self._headers(csrf),
            )
            self.assertEqual(preview.status_code, 200, preview.get_json())
            url = preview.get_json()["data"]["url"]
            self.assertTrue(url.startswith(f"https://preview.test/works/{slug}?preview="))
            token = url.split("preview=", 1)[1]
            detail = self.client.get(f"/works/{slug}?preview={token}")
            self.assertEqual(detail.status_code, 200)
            self.assertIn(b"data-work-content", detail.data)
            self.assertEqual(self.client.get(f"/works/{slug}").status_code, 404)
            public = self.client.get(f"/api/preview/{token}")
            self.assertEqual(public.status_code, 200, public.get_json())
            self.assertEqual(public.get_json()["data"]["title"], "富文本预览测试")
            self.assertEqual(public.headers["Cache-Control"], "no-store")

            invalid = self.client.get("/api/preview/not-a-token")
            self.assertEqual(invalid.status_code, 403)
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM works WHERE slug = %s", (slug,))

    def test_team_rich_body_is_sanitized_and_returned(self) -> None:
        _authenticator, csrf = self._register()
        slug = "test-http-team-rich"
        payload = {
            "slug": slug,
            "name": "富文本成员",
            "role": "嵌入式开发",
            "grade": "2026 级",
            "initials": "RW",
            "avatar_url": "",
            "accent": "teal",
            "bio": "成员卡片摘要。",
            "body": [
                {
                    "heading": "个人简介",
                    "html": (
                        '<p onclick="alert(1)">负责嵌入式开发<script>alert(1)</script>'
                        '<span style="color:red;position:fixed">重点成员</span></p>'
                    ),
                }
            ],
            "skills": ["嵌入式"],
            "project_slugs": [],
            "status": "published",
            "sort_order": 99,
        }
        try:
            created = self.client.post(
                "/api/admin/team",
                json=payload,
                headers=self._headers(csrf),
            )
            self.assertEqual(created.status_code, 201, created.get_json())
            body_html = created.get_json()["data"]["body"][0]["html"]
            self.assertIn("color:red", body_html)
            self.assertNotIn("script", body_html)
            self.assertNotIn("onclick", body_html)
            self.assertNotIn("position", body_html)

            detail = self.client.get(f"/api/team/{slug}")
            self.assertEqual(detail.status_code, 200, detail.get_json())
            public_item = detail.get_json()["data"]
            self.assertEqual(public_item["bio"], "成员卡片摘要。")
            self.assertEqual(public_item["body"][0]["heading"], "个人简介")
            self.assertIn("负责嵌入式开发", public_item["body"][0]["html"])
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM team_members WHERE slug = %s", (slug,))

    def test_page_preview_token_reads_draft(self) -> None:
        _authenticator, csrf = self._register()
        response = self.client.get("/api/admin/pages/about")
        if response.status_code == 404:
            self.skipTest("about 页面未初始化")
        page = response.get_json()["data"]
        original = copy.deepcopy(page["data"])
        draft = copy.deepcopy(original)
        draft["title"] = "页面预览草稿标题"
        try:
            saved = self.client.put(
                "/api/admin/pages/about",
                json={"data": draft, "version": page["version"], "action": "draft"},
                headers=self._headers(csrf),
            )
            self.assertEqual(saved.status_code, 200, saved.get_json())
            saved_data = saved.get_json()["data"]
            self.assertTrue(saved_data["has_draft"])
            self.assertEqual(
                self.client.get("/api/about").get_json()["data"]["title"],
                original["title"],
            )

            token_response = self.client.post(
                "/api/admin/preview-token",
                json={"kind": "pages", "key": "about"},
                headers=self._headers(csrf),
            )
            self.assertEqual(token_response.status_code, 200, token_response.get_json())
            url = token_response.get_json()["data"]["url"]
            self.assertTrue(url.startswith("https://preview.test/about?preview="))
            preview = self.client.get("/api/preview/" + url.split("preview=", 1)[1])
            self.assertEqual(preview.status_code, 200, preview.get_json())
            preview_data = preview.get_json()["data"]
            self.assertEqual(preview_data["kind"], "pages")
            self.assertEqual(preview_data["data"]["title"], "页面预览草稿标题")

            discarded = self.client.delete(
                "/api/admin/pages/about/draft",
                json={"version": saved_data["version"]},
                headers=self._headers(csrf),
            )
            self.assertEqual(discarded.status_code, 200, discarded.get_json())
            self.assertFalse(discarded.get_json()["data"]["has_draft"])

            published = self.client.put(
                "/api/admin/pages/about",
                json={
                    "data": original,
                    "version": discarded.get_json()["data"]["version"],
                    "action": "publish",
                },
                headers=self._headers(csrf),
            )
            self.assertEqual(published.status_code, 200, published.get_json())
            self.assertFalse(published.get_json()["data"]["has_draft"])
            self.assertEqual(
                self.client.get("/api/about").get_json()["data"]["title"],
                original["title"],
            )
        finally:
            current = self.client.get("/api/admin/pages/about").get_json()["data"]
            self.client.put(
                "/api/admin/pages/about",
                json={
                    "data": original,
                    "version": current["version"],
                    "action": "publish",
                },
                headers=self._headers(csrf),
            )

    def test_unknown_handle_does_not_leak(self) -> None:
        response = self.client.post(
            "/api/admin/webauthn/login/options",
            json={"handle": "nobody"},
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 200, response.get_json())
        public_key = response.get_json()["data"]["publicKey"]
        self.assertNotIn("allowCredentials", public_key)

    def test_login_options_rejects_malformed_json(self) -> None:
        response = self.client.post(
            "/api/admin/webauthn/login/options",
            data="{bad",
            content_type="application/json",
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.get_json()["error"]["code"], "invalid_json")

    def test_login_options_allows_empty_body(self) -> None:
        response = self.client.post(
            "/api/admin/webauthn/login/options",
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 200, response.get_json())

    def test_login_options_rate_limit_returns_retry_after(self) -> None:
        response = None
        for _ in range(31):
            response = self.client.post(
                "/api/admin/webauthn/login/options",
                json={},
                headers=self._headers(),
            )
        self.assertIsNotNone(response)
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.get_json()["error"]["code"], "rate_limited")
        self.assertGreaterEqual(int(response.headers["Retry-After"]), 1)

    def test_origin_is_required(self) -> None:
        response = self.client.post(
            "/api/admin/webauthn/register/options",
            json={"token": self.token},
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.get_json()["error"]["code"], "origin_not_allowed")

    def test_invalid_invite(self) -> None:
        response = self.client.post(
            "/api/admin/webauthn/register/options",
            json={"token": "wrong-token"},
            headers=self._headers(),
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.get_json()["error"]["code"], "invalid_invite")

    def _work_payload(self, slug: str, **overrides) -> dict:
        payload = {
            "slug": slug,
            "title": "测试作品",
            "summary": "用于回归测试的作品。",
            "year": "2026",
            "featured": False,
            "cover": "grid",
            "cover_image": "",
            "gallery": [],
            "plan": {},
            "plans": [],
            "accent": "teal",
            "body": [],
            "meta": [],
            "results": [],
            "tags": [],
            "status": "draft",
            "sort_order": 99,
        }
        payload.update(overrides)
        return payload

    def test_null_and_overlong_body_are_rejected(self) -> None:
        _authenticator, csrf = self._register()
        null_title = self.client.post(
            "/api/admin/works",
            json=self._work_payload("test-http-null-title", title=None),
            headers=self._headers(csrf),
        )
        self.assertEqual(null_title.status_code, 400)

        too_many_blocks = self.client.post(
            "/api/admin/works",
            json=self._work_payload(
                "test-http-too-many-blocks",
                body=[{"heading": f"h{i}", "paragraphs": ["p"]} for i in range(101)],
            ),
            headers=self._headers(csrf),
        )
        self.assertEqual(too_many_blocks.status_code, 400)

        string_paragraphs = self.client.post(
            "/api/admin/works",
            json=self._work_payload("test-http-string-paragraphs", body=[{"paragraphs": "abc"}]),
            headers=self._headers(csrf),
        )
        self.assertEqual(string_paragraphs.status_code, 400)

        long_paragraph = self.client.post(
            "/api/admin/works",
            json=self._work_payload(
                "test-http-long-paragraph", body=[{"paragraphs": ["x" * 6000]}]
            ),
            headers=self._headers(csrf),
        )
        self.assertEqual(long_paragraph.status_code, 400)
        with self.pool.connection() as conn:
            conn.execute("DELETE FROM works WHERE slug LIKE 'test-http-%'")

    def test_plain_text_fields_are_stripped(self) -> None:
        _authenticator, csrf = self._register()
        created = self.client.post(
            "/api/admin/works",
            json=self._work_payload(
                "test-http-rich-plain",
                body=[
                    {
                        "heading": "<img src=x onerror=alert(1)>",
                        "paragraphs": ["<script>alert(1)</script>安全文本"],
                        "html": '<a href="javascript:alert(1)">点击</a>',
                    }
                ],
            ),
            headers=self._headers(csrf),
        )
        self.assertEqual(created.status_code, 201, created.get_json())
        item = created.get_json()["data"]
        self.assertEqual(item["body"][0]["heading"], "")
        self.assertEqual(item["body"][0]["paragraphs"], ["alert(1)安全文本"])
        self.assertEqual(item["body"][0]["html"], "<a>点击</a>")
        with self.pool.connection() as conn:
            conn.execute("DELETE FROM works WHERE slug = 'test-http-rich-plain'")

    def test_rich_text_extended_blocks_survive_sanitizing(self) -> None:
        _authenticator, csrf = self._register()
        html = (
            "<h5>五级标题</h5><h6>六级标题</h6>"
            '<pre class="language-python"><code>print("x")</code></pre>'
            "<hr>"
            "<table><thead><tr><th>功能</th></tr></thead>"
            '<tbody><tr><td colspan="2">表格</td></tr></tbody></table>'
            '<img src="/media/example.png" alt="示例" width="320" onerror="alert(1)">'
            '<img src="data:image/png;base64,AAAA" alt="粘贴图片">'
            '<img src="data:image/svg+xml;base64,AAAA" alt="不允许的图片">'
            '<img src=" data:image/svg+xml;base64,AAAA" alt="不允许的图片">'
            '<p><a href="data:text/html;base64,AAAA">危险链接</a></p>'
            '<p><a href=" data:text/html;base64,AAAA">空格危险链接</a></p>'
            '<p>foo href="data:text/html" bar</p>'
            '<p style="background-color:#fff3cd;text-align:justify;position:fixed">高亮</p>'
            '<p><span style="text-decoration-line: underline">下划线</span></p>'
            '<p><a href="https://example.com" style="color:#e74c3c">红色链接</a></p>'
            "<blockquote><p>引用</p></blockquote>"
        )
        slug = "test-http-rich-extended"
        try:
            created = self.client.post(
                "/api/admin/works",
                json=self._work_payload(slug, body=[{"heading": "正文", "html": html}]),
                headers=self._headers(csrf),
            )
            self.assertEqual(created.status_code, 201, created.get_json())
            cleaned = created.get_json()["data"]["body"][0]["html"]
            for fragment in (
                "<h5>五级标题</h5>",
                "<h6>六级标题</h6>",
                'class="language-python"',
                "<table>",
                'colspan="2"',
                'src="/media/example.png"',
                'width="320"',
                'src="data:image/png;base64,AAAA"',
                "background-color:#fff3cd",
                "text-align:justify",
                "text-decoration-line: underline",
                "color:#e74c3c",
                "<hr>",
                "<blockquote>",
            ):
                self.assertIn(fragment, cleaned)
            self.assertNotIn("onerror", cleaned)
            self.assertNotIn("position", cleaned)
            self.assertNotIn("script", cleaned)
            self.assertNotIn("svg+xml", cleaned)
            self.assertNotIn('<a href="data:', cleaned)
            self.assertIn('foo href="data:text/html" bar', cleaned)
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM works WHERE slug = %s", (slug,))

    def test_page_publish_requires_complete_data(self) -> None:
        _authenticator, csrf = self._register()
        about = self.client.get("/api/admin/pages/about").get_json()["data"]
        invalid = self.client.put(
            "/api/admin/pages/about",
            json={"data": {"title": "x"}, "version": about["version"], "action": "publish"},
            headers=self._headers(csrf),
        )
        self.assertEqual(invalid.status_code, 400, invalid.get_json())
        self.assertEqual(invalid.get_json()["error"]["code"], "validation_error")

        valid = self.client.put(
            "/api/admin/pages/about",
            json={"data": about["data"], "version": about["version"], "action": "publish"},
            headers=self._headers(csrf),
        )
        self.assertEqual(valid.status_code, 200, valid.get_json())

    def test_soft_deleted_content_is_404_and_slug_can_be_reused(self) -> None:
        _authenticator, csrf = self._register()
        slug = "test-http-soft-delete-reuse"
        payload = self._work_payload(slug)
        created = self.client.post("/api/admin/works", json=payload, headers=self._headers(csrf))
        self.assertEqual(created.status_code, 201, created.get_json())
        work_id = created.get_json()["data"]["id"]
        deleted = self.client.delete(
            f"/api/admin/works/{work_id}", json={"version": 1}, headers=self._headers(csrf)
        )
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(self.client.get(f"/api/admin/works/{work_id}").status_code, 404)
        self.assertEqual(
            self.client.put(
                f"/api/admin/works/{work_id}",
                json={**payload, "version": 2},
                headers=self._headers(csrf),
            ).status_code,
            404,
        )
        recreated = self.client.post("/api/admin/works", json=payload, headers=self._headers(csrf))
        self.assertEqual(recreated.status_code, 201, recreated.get_json())
        with self.pool.connection() as conn:
            conn.execute("DELETE FROM works WHERE slug = %s", (slug,))

    def test_credentials_can_be_listed_and_revoked(self) -> None:
        authenticator, csrf = self._register()
        listed = self.client.get(
            f"/api/admin/admins/{self.admin_id}/credentials", headers=self._headers()
        )
        self.assertEqual(listed.status_code, 200, listed.get_json())
        items = listed.get_json()["data"]["items"]
        self.assertEqual(len(items), 1)
        revoked = self.client.delete(
            f"/api/admin/credentials/{items[0]['id']}", headers=self._headers(csrf)
        )
        self.assertEqual(revoked.status_code, 200, revoked.get_json())
        self.assertEqual(
            self.client.get(
                f"/api/admin/admins/{self.admin_id}/credentials", headers=self._headers()
            ).get_json()["data"]["items"],
            [],
        )
        options = self.client.post(
            "/api/admin/webauthn/login/options",
            json={"handle": "tester"},
            headers=self._headers(),
        )
        data = options.get_json()["data"]
        login = self.client.post(
            "/api/admin/webauthn/login/verify",
            json={
                "ceremony_id": data["ceremony_id"],
                "credential": authenticator.assertion(
                    data["publicKey"]["challenge"], self.admin_id
                ),
            },
            headers=self._headers(),
        )
        self.assertEqual(login.status_code, 401)

    def test_messages_list_detail_and_mark_read(self) -> None:
        _authenticator, csrf = self._register()
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO messages (name, email, subject, message)
                VALUES ('测试留言', 'test-message@example.com', '主题', '这是一条测试留言正文。')
                RETURNING id
                """
            ).fetchone()
        message_id = row["id"]

        def list_ids(query: str = "") -> list[int]:
            response = self.client.get(f"/api/admin/messages{query}", headers=self._headers())
            self.assertEqual(response.status_code, 200, response.get_json())
            return [item["id"] for item in response.get_json()["data"]["items"]]

        try:
            self.assertIn(message_id, list_ids())
            self.assertIn(message_id, list_ids("?unread=1"))
            self.assertIn(message_id, list_ids("?archived=1"))

            detail = self.client.get(f"/api/admin/messages/{message_id}", headers=self._headers())
            self.assertEqual(detail.status_code, 200, detail.get_json())
            self.assertEqual(detail.get_json()["data"]["message"], "这是一条测试留言正文。")

            marked = self.client.patch(
                f"/api/admin/messages/{message_id}",
                json={"read": True},
                headers=self._headers(csrf),
            )
            self.assertEqual(marked.status_code, 200, marked.get_json())
            self.assertIsNotNone(marked.get_json()["data"]["read_at"])
            self.assertNotIn(message_id, list_ids("?unread=1"))

            archived = self.client.patch(
                f"/api/admin/messages/{message_id}",
                json={"archived": True},
                headers=self._headers(csrf),
            )
            self.assertEqual(archived.status_code, 200, archived.get_json())
            self.assertIsNotNone(archived.get_json()["data"]["archived_at"])
            self.assertNotIn(message_id, list_ids())
            self.assertIn(message_id, list_ids("?archived=1"))

            restored = self.client.patch(
                f"/api/admin/messages/{message_id}",
                json={"read": False, "archived": False},
                headers=self._headers(csrf),
            )
            self.assertEqual(restored.status_code, 200, restored.get_json())
            self.assertIsNone(restored.get_json()["data"]["read_at"])
            self.assertIsNone(restored.get_json()["data"]["archived_at"])
            self.assertIn(message_id, list_ids())
            self.assertIn(message_id, list_ids("?unread=1"))
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM messages WHERE id = %s", (message_id,))

    def test_message_notification_status_and_manual_retry(self) -> None:
        _authenticator, csrf = self._register()

        class FakeNotifier:
            enabled = True
            max_attempts = 6

            def __init__(self) -> None:
                self.wakes = 0

            def wake(self) -> None:
                self.wakes += 1

        notifier = FakeNotifier()
        self.app.extensions["ites_contact_notifier"] = notifier
        with self.pool.connection() as conn:
            message = conn.execute(
                """
                INSERT INTO messages (name, email, subject, message)
                VALUES ('通知测试', 'notify@example.com', '邮件通知', '用于验证通知状态。')
                RETURNING id
                """
            ).fetchone()
            message_id = int(message["id"])
            conn.execute(
                """
                INSERT INTO contact_notification_outbox (
                    message_id, status, attempts, max_attempts, last_error
                )
                VALUES (%s, 'failed', 6, 6, 'SMTPAuthenticationError: bad credentials')
                """,
                (message_id,),
            )
        try:
            listing = self.client.get("/api/admin/messages", headers=self._headers())
            self.assertEqual(listing.status_code, 200, listing.get_json())
            item = next(
                entry for entry in listing.get_json()["data"]["items"] if entry["id"] == message_id
            )
            self.assertEqual(item["notification"]["status"], "failed")
            self.assertEqual(item["notification"]["attempts"], 6)

            detail = self.client.get(
                f"/api/admin/messages/{message_id}",
                headers=self._headers(),
            )
            self.assertEqual(detail.status_code, 200, detail.get_json())
            self.assertIn(
                "bad credentials", detail.get_json()["data"]["notification"]["last_error"]
            )

            retried = self.client.post(
                f"/api/admin/messages/{message_id}/notification/retry",
                json={},
                headers=self._headers(csrf),
            )
            self.assertEqual(retried.status_code, 200, retried.get_json())
            self.assertEqual(retried.get_json()["data"]["notification"]["status"], "pending")
            self.assertEqual(retried.get_json()["data"]["notification"]["attempts"], 0)
            self.assertEqual(notifier.wakes, 1)

            duplicate = self.client.post(
                f"/api/admin/messages/{message_id}/notification/retry",
                json={},
                headers=self._headers(csrf),
            )
            self.assertEqual(duplicate.status_code, 409, duplicate.get_json())
            self.assertEqual(
                duplicate.get_json()["error"]["code"],
                "notification_not_retryable",
            )

            notifier.enabled = False
            disabled = self.client.post(
                f"/api/admin/messages/{message_id}/notification/retry",
                json={},
                headers=self._headers(csrf),
            )
            self.assertEqual(disabled.status_code, 503, disabled.get_json())
            self.assertEqual(disabled.get_json()["error"]["code"], "smtp_not_configured")
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM messages WHERE id = %s", (message_id,))

    def test_message_search_filters_and_bulk_actions(self) -> None:
        _authenticator, csrf = self._register()
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                INSERT INTO messages (name, email, subject, message)
                VALUES
                    ('Alice', 'alice@example.com', '招新咨询', '想了解训练营安排。'),
                    ('Bob', 'bob@example.com', '项目合作', '希望交流嵌入式项目。')
                RETURNING id, name
                """
            ).fetchall()
            archived_id = conn.execute(
                """
                INSERT INTO messages
                    (name, email, subject, message, read_at, archived_at)
                VALUES
                    ('Carol', 'carol@example.com', '归档留言', '已经处理完成的留言。',
                     now(), now())
                RETURNING id
                """
            ).fetchone()["id"]
        ids = [int(row["id"]) for row in rows]
        by_name = {row["name"]: int(row["id"]) for row in rows}
        alice_id, bob_id = by_name["Alice"], by_name["Bob"]

        def listed(query: str) -> list[int]:
            response = self.client.get(f"/api/admin/messages{query}", headers=self._headers())
            self.assertEqual(response.status_code, 200, response.get_json())
            return [int(item["id"]) for item in response.get_json()["data"]["items"]]

        try:
            self.assertEqual(listed("?status=unread"), [bob_id, alice_id])
            self.assertEqual(listed("?q=Alice"), [alice_id])
            self.assertEqual(listed("?q=%E5%90%88%E4%BD%9C"), [bob_id])
            self.assertEqual(listed("?status=archived"), [archived_id])
            invalid = self.client.get(
                "/api/admin/messages?status=invalid",
                headers=self._headers(),
            )
            self.assertEqual(invalid.status_code, 400)

            marked = self.client.patch(
                "/api/admin/messages/bulk",
                json={"ids": [alice_id, bob_id], "read": True},
                headers=self._headers(csrf),
            )
            self.assertEqual(marked.status_code, 200, marked.get_json())
            self.assertEqual(marked.get_json()["data"]["updated"], 2)
            self.assertEqual(listed("?status=read"), [bob_id, alice_id])
            self.assertEqual(listed("?status=unread"), [])

            archived = self.client.patch(
                "/api/admin/messages/bulk",
                json={"ids": [alice_id, bob_id], "archived": True},
                headers=self._headers(csrf),
            )
            self.assertEqual(archived.status_code, 200, archived.get_json())
            self.assertEqual(set(listed("?status=archived")), {alice_id, bob_id, archived_id})
            self.assertNotIn(alice_id, listed("?status=inbox"))
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM messages WHERE id = ANY(%s)", (ids + [archived_id],))

    def test_upload_image_role_and_validation(self) -> None:
        _authenticator, csrf = self._register()
        png = image_bytes("PNG")
        digest = hashlib.sha256(png).hexdigest()
        work_slug = "test-http-media-srcset"
        try:
            upload = self.client.post(
                "/api/admin/uploads",
                data={"file": (io.BytesIO(png), "avatar.png")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
            self.assertEqual(upload.status_code, 200, upload.get_json())
            result = upload.get_json()["data"]
            url = result["url"]
            self.assertTrue(url.endswith(f"{digest}.webp"))
            self.assertEqual(result["mime"], "image/webp")
            self.assertEqual((result["width"], result["height"]), (600, 400))
            self.assertIn("sm", result["variants"])
            self.assertNotIn("md", result["variants"])
            self.assertIn("480w", result["srcset"])
            stored = Path(self.app.instance_path) / "uploads" / result["filename"]
            self.assertTrue(stored.is_file())
            served = self.client.get(url)
            self.assertEqual(served.status_code, 200)
            self.assertEqual(
                served.headers["Cache-Control"],
                "public, max-age=31536000, immutable",
            )
            served.close()
            with Image.open(stored) as image:
                self.assertEqual(image.format, "WEBP")
                self.assertEqual(image.size, (600, 400))

            duplicate = self.client.post(
                "/api/admin/uploads",
                data={"file": (io.BytesIO(png), "renamed.png")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
            self.assertEqual(duplicate.status_code, 200, duplicate.get_json())
            self.assertTrue(duplicate.get_json()["data"]["deduplicated"])
            self.assertEqual(duplicate.get_json()["data"]["url"], url)
            with self.pool.connection() as conn:
                count = conn.execute(
                    "SELECT count(*) AS n FROM media WHERE sha256 = %s",
                    (digest,),
                ).fetchone()["n"]
            self.assertEqual(count, 1)

            work = self.client.post(
                "/api/admin/works",
                json=self._work_payload(
                    work_slug,
                    status="published",
                    cover_image=url,
                ),
                headers=self._headers(csrf),
            )
            self.assertEqual(work.status_code, 201, work.get_json())
            public_item = next(
                item
                for item in self.client.get("/api/works").get_json()["data"]["items"]
                if item["slug"] == work_slug
            )
            self.assertIn("480w", public_item["cover_image_srcset"])

            invalid = self.client.post(
                "/api/admin/uploads",
                data={"file": (io.BytesIO(b"not an image"), "avatar.txt")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
            self.assertEqual(invalid.status_code, 400)

            viewer_id = uuid.uuid4()
            viewer_token = "viewer-session-token"
            viewer_csrf = "viewer-csrf-token"
            with self.pool.connection() as conn:
                conn.execute(
                    """
                    INSERT INTO admins (id, handle, display_name, role)
                    VALUES (%s, 'viewer', 'Viewer', 'viewer')
                    """,
                    (viewer_id,),
                )
                conn.execute(
                    """
                    INSERT INTO admin_sessions
                        (admin_id, token_hash, csrf_token, idle_expires_at, absolute_expires_at)
                    VALUES (%s, %s, %s, now() + interval '1 hour', now() + interval '1 hour')
                    """,
                    (viewer_id, auth.hash_token(viewer_token), viewer_csrf),
                )

            viewer_client = self.app.test_client()
            viewer_client.set_cookie("admin_session", viewer_token)
            forbidden = viewer_client.post(
                "/api/admin/uploads",
                data={"file": (io.BytesIO(png), "avatar.png")},
                headers={
                    "Origin": ORIGIN,
                    "X-CSRF-Token": viewer_csrf,
                },
                content_type="multipart/form-data",
            )
            self.assertEqual(forbidden.status_code, 403, forbidden.get_json())
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM works WHERE slug = %s", (work_slug,))
                conn.execute("DELETE FROM media WHERE sha256 = %s", (digest,))

    def test_work_gallery_and_plan_upload_publish_download(self) -> None:
        _authenticator, csrf = self._register()
        image_raw = image_bytes("PNG", size=(520, 320), color=(80, 150, 210))
        pdf_raw = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"
        pdf_raw_2 = b"%PDF-1.5\n2 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"
        image_digest = hashlib.sha256(image_raw).hexdigest()
        pdf_digest = hashlib.sha256(pdf_raw).hexdigest()
        pdf_digest_2 = hashlib.sha256(pdf_raw_2).hexdigest()
        slug = "test-http-work-gallery-plan"
        try:
            image_upload = self.client.post(
                "/api/admin/uploads",
                data={"file": (io.BytesIO(image_raw), "gallery.png")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
            self.assertEqual(image_upload.status_code, 200, image_upload.get_json())
            image = image_upload.get_json()["data"]

            invalid_plan = self.client.post(
                "/api/admin/work-plan",
                data={"file": (io.BytesIO(b"not a pdf"), "plan.txt")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
            self.assertEqual(invalid_plan.status_code, 400)
            self.assertEqual(invalid_plan.get_json()["error"]["code"], "invalid_file")

            plan_upload = self.client.post(
                "/api/admin/work-plan",
                data={"file": (io.BytesIO(pdf_raw), "项目计划书.pdf")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
            self.assertEqual(plan_upload.status_code, 200, plan_upload.get_json())
            plan_file = plan_upload.get_json()["data"]
            self.assertEqual(plan_file["kind"], "document")
            self.assertEqual(plan_file["mime"], "application/pdf")
            self.assertTrue(plan_file["url"].endswith(f"{pdf_digest}.pdf"))
            self.assertEqual(
                plan_file["download_url"],
                f"/api/work-files/{pdf_digest}.pdf",
            )

            duplicate = self.client.post(
                "/api/admin/work-plan",
                data={"file": (io.BytesIO(pdf_raw), "计划书副本.pdf")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
            self.assertEqual(duplicate.status_code, 200, duplicate.get_json())
            self.assertTrue(duplicate.get_json()["data"]["deduplicated"])

            plan_upload_2 = self.client.post(
                "/api/admin/work-plan",
                data={"file": (io.BytesIO(pdf_raw_2), "项目实施计划.pdf")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
            self.assertEqual(plan_upload_2.status_code, 200, plan_upload_2.get_json())
            plan_file_2 = plan_upload_2.get_json()["data"]
            self.assertTrue(plan_file_2["url"].endswith(f"{pdf_digest_2}.pdf"))

            first_plan = {
                "url": plan_file["url"],
                "filename": plan_file["filename"],
                "original_name": plan_file["original_name"],
                "mime": plan_file["mime"],
                "bytes": plan_file["bytes"],
                "title": "项目总体计划书",
                "description": "包含项目背景、技术路线、成员分工与实施进度。",
            }
            second_plan = {
                "url": plan_file_2["url"],
                "filename": plan_file_2["filename"],
                "original_name": plan_file_2["original_name"],
                "mime": plan_file_2["mime"],
                "bytes": plan_file_2["bytes"],
                "title": "项目实施计划",
                "description": "包含阶段目标、人员安排与验收节点。",
            }

            too_many = self.client.post(
                "/api/admin/works",
                json=self._work_payload(
                    slug,
                    gallery=[
                        {"url": image["url"], "alt": f"图 {index}", "caption": ""}
                        for index in range(13)
                    ],
                ),
                headers=self._headers(csrf),
            )
            self.assertEqual(too_many.status_code, 400)

            unsafe = self.client.post(
                "/api/admin/works",
                json=self._work_payload(
                    slug,
                    gallery=[{"url": "javascript:alert(1)", "alt": "", "caption": ""}],
                ),
                headers=self._headers(csrf),
            )
            self.assertEqual(unsafe.status_code, 400)

            too_many_plans = self.client.post(
                "/api/admin/works",
                json=self._work_payload(slug, plans=[first_plan] * 13),
                headers=self._headers(csrf),
            )
            self.assertEqual(too_many_plans.status_code, 400)

            payload = self._work_payload(
                slug,
                gallery=[
                    {
                        "url": image["url"],
                        "alt": "智能车在实验室赛道中调试",
                        "caption": "实验室调试现场",
                    }
                ],
                plan=first_plan,
                plans=[first_plan, second_plan],
            )
            created = self.client.post(
                "/api/admin/works",
                json=payload,
                headers=self._headers(csrf),
            )
            self.assertEqual(created.status_code, 201, created.get_json())
            work = created.get_json()["data"]
            self.assertEqual(work["gallery"][0]["url"], image["url"])
            self.assertEqual(work["plan"]["url"], plan_file["url"])
            self.assertEqual(len(work["plans"]), 2)
            self.assertEqual(work["plans"][1]["title"], "项目实施计划")
            self.assertEqual(self.client.get(f"/api/works/{slug}").status_code, 404)

            published = self.client.put(
                f"/api/admin/works/{work['id']}",
                json={**payload, "action": "publish", "version": work["version"]},
                headers=self._headers(csrf),
            )
            self.assertEqual(published.status_code, 200, published.get_json())

            public = self.client.get(f"/api/works/{slug}")
            self.assertEqual(public.status_code, 200, public.get_json())
            public_data = public.get_json()["data"]
            self.assertEqual(public_data["gallery"][0]["caption"], "实验室调试现场")
            self.assertIn("480w", public_data["gallery"][0]["srcset"])
            self.assertEqual(public_data["plan"]["title"], "项目总体计划书")
            self.assertEqual(public_data["plans"][0]["download_url"], plan_file["download_url"])
            self.assertEqual(len(public_data["plans"]), 2)
            self.assertEqual(public_data["plans"][1]["title"], "项目实施计划")
            self.assertEqual(public_data["plans"][1]["download_url"], plan_file_2["download_url"])

            for plan, expected_raw in ((plan_file, pdf_raw), (plan_file_2, pdf_raw_2)):
                download = self.client.get(plan["download_url"])
                self.assertEqual(download.status_code, 200)
                self.assertEqual(download.mimetype, "application/pdf")
                self.assertEqual(download.data, expected_raw)
                self.assertIn("attachment", download.headers["Content-Disposition"].lower())
                download.close()

            protected = self.client.delete(
                f"/api/admin/gallery/{image['id']}",
                headers=self._headers(csrf),
            )
            self.assertEqual(protected.status_code, 409)
            self.assertEqual(protected.get_json()["error"]["code"], "media_in_use")
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM works WHERE slug = %s", (slug,))
                conn.execute(
                    "DELETE FROM media WHERE sha256 = ANY(%s)",
                    ([image_digest, pdf_digest, pdf_digest_2],),
                )

    def test_gallery_limit_hero_switching_and_delete_protection(self) -> None:
        _authenticator, csrf = self._register()
        self.app.config["GALLERY_LIMIT"] = 2
        images = [
            image_bytes("PNG", size=(500, 320), color=(220, 70, 80)),
            image_bytes("PNG", size=(520, 330), color=(40, 170, 150)),
            image_bytes("PNG", size=(540, 340), color=(230, 180, 50)),
        ]
        digests = [hashlib.sha256(raw).hexdigest() for raw in images]
        work_slug = "test-gallery-hero-detail"
        with self.pool.connection() as conn:
            conn.execute("DELETE FROM page_heroes")
            conn.execute("DELETE FROM page_hero_defaults")
            conn.execute("DELETE FROM media")
        try:
            uploaded = []
            for index, raw in enumerate(images[:2]):
                response = self.client.post(
                    "/api/admin/uploads",
                    data={"file": (io.BytesIO(raw), f"gallery-{index}.png")},
                    headers=self._headers(csrf),
                    content_type="multipart/form-data",
                )
                self.assertEqual(response.status_code, 200, response.get_json())
                uploaded.append(response.get_json()["data"])

            duplicate = self.client.post(
                "/api/admin/uploads",
                data={"file": (io.BytesIO(images[0]), "duplicate.png")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
            self.assertEqual(duplicate.status_code, 200, duplicate.get_json())
            self.assertTrue(duplicate.get_json()["data"]["deduplicated"])

            over_limit = self.client.post(
                "/api/admin/uploads",
                data={"file": (io.BytesIO(images[2]), "third.png")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
            self.assertEqual(over_limit.status_code, 409, over_limit.get_json())
            self.assertEqual(
                over_limit.get_json()["error"]["code"],
                "gallery_limit_reached",
            )

            gallery = self.client.get("/api/admin/gallery")
            self.assertEqual(gallery.status_code, 200, gallery.get_json())
            gallery_data = gallery.get_json()["data"]
            self.assertEqual(gallery_data["limit"], 2)
            self.assertEqual(gallery_data["count"], 2)
            self.assertEqual(
                set(gallery_data["heroes"]),
                {"home", "news", "works", "about", "team", "search", "join"},
            )

            first, second = uploaded
            renamed = self.client.patch(
                f"/api/admin/gallery/{first['id']}",
                json={"original_name": "  项目主图  "},
                headers=self._headers(csrf),
            )
            self.assertEqual(renamed.status_code, 200, renamed.get_json())
            self.assertEqual(renamed.get_json()["data"]["original_name"], "项目主图")
            invalid_name = self.client.patch(
                f"/api/admin/gallery/{second['id']}",
                json={"original_name": "../bad/name"},
                headers=self._headers(csrf),
            )
            self.assertEqual(invalid_name.status_code, 400, invalid_name.get_json())
            self.assertEqual(invalid_name.get_json()["error"]["code"], "validation_error")

            selected = self.client.put(
                "/api/admin/heroes/home",
                json={"media_id": first["id"]},
                headers=self._headers(csrf),
            )
            self.assertEqual(selected.status_code, 200, selected.get_json())
            self.assertEqual(selected.get_json()["data"]["hero"]["url"], first["url"])
            self.assertEqual(selected.get_json()["data"]["hero"]["position_x"], 50)
            self.assertEqual(selected.get_json()["data"]["hero"]["position_y"], 45)
            self.assertEqual(selected.get_json()["data"]["hero"]["mask_width"], 68)
            self.assertEqual(selected.get_json()["data"]["hero"]["zoom"], 116)
            self.assertEqual(selected.get_json()["data"]["hero"]["fit_mode"], "cover")
            public_heroes = self.client.get("/api/heroes").get_json()["data"]
            self.assertEqual(public_heroes["home"]["url"], first["url"])
            self.assertEqual(public_heroes["home"]["alt"], "项目主图")
            self.assertIsNone(public_heroes["works"]["media_id"])
            self.assertEqual(public_heroes["works"]["position_x"], 50)
            self.assertEqual(public_heroes["works"]["position_y"], 45)
            self.assertEqual(public_heroes["works"]["mask_width"], 68)
            self.assertEqual(public_heroes["works"]["zoom"], 116)
            self.assertEqual(public_heroes["works"]["fit_mode"], "cover")

            for page_key in ("search", "join"):
                new_page_hero = self.client.put(
                    f"/api/admin/heroes/{page_key}",
                    json={"media_id": second["id"]},
                    headers=self._headers(csrf),
                )
                self.assertEqual(new_page_hero.status_code, 200, new_page_hero.get_json())
                self.assertEqual(new_page_hero.get_json()["data"]["hero"]["url"], second["url"])
                new_page_default = self.client.put(
                    f"/api/admin/heroes/{page_key}/default",
                    json={
                        "position_x": 64,
                        "position_y": 36,
                        "mask_width": 62,
                        "zoom": 108,
                        "fit_mode": "contain",
                    },
                    headers=self._headers(csrf),
                )
                self.assertEqual(
                    new_page_default.status_code,
                    200,
                    new_page_default.get_json(),
                )
                self.assertTrue(new_page_default.get_json()["data"]["defaults"]["is_custom"])
                cleared = self.client.put(
                    f"/api/admin/heroes/{page_key}",
                    json={"media_id": None},
                    headers=self._headers(csrf),
                )
                self.assertEqual(cleared.status_code, 200, cleared.get_json())
                self.assertIsNone(cleared.get_json()["data"]["hero"])

            positioned = self.client.put(
                "/api/admin/heroes/home",
                json={
                    "media_id": first["id"],
                    "position_x": 78,
                    "position_y": 22,
                    "mask_width": 76,
                    "zoom": 140,
                },
                headers=self._headers(csrf),
            )
            self.assertEqual(positioned.status_code, 200, positioned.get_json())
            self.assertEqual(positioned.get_json()["data"]["hero"]["position_x"], 78)
            self.assertEqual(positioned.get_json()["data"]["hero"]["position_y"], 22)
            self.assertEqual(positioned.get_json()["data"]["hero"]["mask_width"], 76)
            self.assertEqual(positioned.get_json()["data"]["hero"]["zoom"], 140)
            self.assertEqual(positioned.get_json()["data"]["hero"]["fit_mode"], "cover")
            public_heroes = self.client.get("/api/heroes").get_json()["data"]
            self.assertEqual(public_heroes["home"]["position_x"], 78)
            self.assertEqual(public_heroes["home"]["position_y"], 22)
            self.assertEqual(public_heroes["home"]["mask_width"], 76)
            self.assertEqual(public_heroes["home"]["zoom"], 140)
            self.assertEqual(public_heroes["home"]["fit_mode"], "cover")

            fitted = self.client.put(
                "/api/admin/heroes/home",
                json={
                    "media_id": first["id"],
                    "position_x": 50,
                    "position_y": 45,
                    "mask_width": 68,
                    "zoom": 100,
                    "fit_mode": "contain",
                },
                headers=self._headers(csrf),
            )
            self.assertEqual(fitted.status_code, 200, fitted.get_json())
            self.assertEqual(fitted.get_json()["data"]["hero"]["zoom"], 100)
            self.assertEqual(fitted.get_json()["data"]["hero"]["fit_mode"], "contain")
            public_heroes = self.client.get("/api/heroes").get_json()["data"]
            self.assertEqual(public_heroes["home"]["zoom"], 100)
            self.assertEqual(public_heroes["home"]["fit_mode"], "contain")

            invalid_position = self.client.put(
                "/api/admin/heroes/home",
                json={"media_id": first["id"], "position_x": 101, "position_y": 22},
                headers=self._headers(csrf),
            )
            self.assertEqual(invalid_position.status_code, 400, invalid_position.get_json())
            self.assertEqual(
                invalid_position.get_json()["error"]["code"],
                "validation_error",
            )
            invalid_mask = self.client.put(
                "/api/admin/heroes/home",
                json={"media_id": first["id"], "mask_width": 96},
                headers=self._headers(csrf),
            )
            self.assertEqual(invalid_mask.status_code, 400, invalid_mask.get_json())
            self.assertEqual(
                invalid_mask.get_json()["error"]["code"],
                "validation_error",
            )
            invalid_zoom = self.client.put(
                "/api/admin/heroes/home",
                json={"media_id": first["id"], "zoom": 221},
                headers=self._headers(csrf),
            )
            self.assertEqual(invalid_zoom.status_code, 400, invalid_zoom.get_json())
            self.assertEqual(
                invalid_zoom.get_json()["error"]["code"],
                "validation_error",
            )
            zoom_too_small = self.client.put(
                "/api/admin/heroes/home",
                json={"media_id": first["id"], "zoom": 99},
                headers=self._headers(csrf),
            )
            self.assertEqual(zoom_too_small.status_code, 400, zoom_too_small.get_json())
            self.assertEqual(
                zoom_too_small.get_json()["error"]["code"],
                "validation_error",
            )
            invalid_fit_mode = self.client.put(
                "/api/admin/heroes/home",
                json={"media_id": first["id"], "fit_mode": "stretch"},
                headers=self._headers(csrf),
            )
            self.assertEqual(invalid_fit_mode.status_code, 400, invalid_fit_mode.get_json())
            self.assertEqual(
                invalid_fit_mode.get_json()["error"]["code"],
                "validation_error",
            )

            protected = self.client.delete(
                f"/api/admin/gallery/{first['id']}",
                headers=self._headers(csrf),
            )
            self.assertEqual(protected.status_code, 409, protected.get_json())
            self.assertEqual(protected.get_json()["error"]["code"], "media_in_use")

            work = self.client.post(
                "/api/admin/works",
                json=self._work_payload(
                    work_slug,
                    status="published",
                    cover_image=first["url"],
                ),
                headers=self._headers(csrf),
            )
            self.assertEqual(work.status_code, 201, work.get_json())
            detail_page = self.client.get(f"/works/{work_slug}")
            self.assertEqual(detail_page.status_code, 200)
            detail_html = detail_page.get_data(as_text=True)
            self.assertIn("work-hero--photo work-hero--initial", detail_html)
            self.assertIn(first["url"], detail_html)
            work_data = work.get_json()["data"]
            deleted_work = self.client.delete(
                f"/api/admin/works/{work_data['id']}",
                json={"version": work_data["version"]},
                headers=self._headers(csrf),
            )
            self.assertEqual(deleted_work.status_code, 200, deleted_work.get_json())

            reset = self.client.put(
                "/api/admin/heroes/home",
                json={"media_id": None},
                headers=self._headers(csrf),
            )
            self.assertEqual(reset.status_code, 200, reset.get_json())
            self.assertIsNone(reset.get_json()["data"]["hero"])
            reset_config = reset.get_json()["data"]["heroes"]["home"]
            self.assertIsNone(reset_config["media_id"])
            self.assertEqual(reset_config["position_x"], 50)
            self.assertEqual(reset_config["position_y"], 45)
            self.assertEqual(reset_config["mask_width"], 68)
            self.assertEqual(reset_config["zoom"], 116)
            self.assertEqual(reset_config["fit_mode"], "cover")

            default_saved = self.client.put(
                "/api/admin/heroes/home",
                json={
                    "media_id": None,
                    "position_x": 32,
                    "position_y": 60,
                    "mask_width": 54,
                    "zoom": 150,
                },
                headers=self._headers(csrf),
            )
            self.assertEqual(default_saved.status_code, 200, default_saved.get_json())
            self.assertIsNone(default_saved.get_json()["data"]["hero"])
            default_config = default_saved.get_json()["data"]["heroes"]["home"]
            self.assertIsNone(default_config["media_id"])
            self.assertEqual(default_config["position_x"], 32)
            self.assertEqual(default_config["position_y"], 60)
            self.assertEqual(default_config["mask_width"], 54)
            self.assertEqual(default_config["zoom"], 150)
            self.assertEqual(default_config["fit_mode"], "cover")
            public_heroes = self.client.get("/api/heroes").get_json()["data"]
            self.assertEqual(public_heroes["home"]["position_x"], 32)
            self.assertEqual(public_heroes["home"]["position_y"], 60)
            self.assertEqual(public_heroes["home"]["mask_width"], 54)
            self.assertEqual(public_heroes["home"]["zoom"], 150)
            self.assertEqual(public_heroes["home"]["fit_mode"], "cover")

            default_kept = self.client.put(
                "/api/admin/heroes/home",
                json={"media_id": None},
                headers=self._headers(csrf),
            )
            self.assertEqual(default_kept.status_code, 200, default_kept.get_json())
            kept_config = default_kept.get_json()["data"]["heroes"]["home"]
            self.assertEqual(kept_config["position_x"], 32)
            self.assertEqual(kept_config["position_y"], 60)
            self.assertEqual(kept_config["mask_width"], 54)
            self.assertEqual(kept_config["zoom"], 150)

            reselected = self.client.put(
                "/api/admin/heroes/home",
                json={"media_id": first["id"]},
                headers=self._headers(csrf),
            )
            self.assertEqual(reselected.status_code, 200, reselected.get_json())
            self.assertEqual(reselected.get_json()["data"]["hero"]["position_x"], 50)
            self.assertEqual(reselected.get_json()["data"]["hero"]["position_y"], 45)
            self.assertEqual(reselected.get_json()["data"]["hero"]["mask_width"], 68)
            self.assertEqual(reselected.get_json()["data"]["hero"]["zoom"], 116)
            self.assertEqual(reselected.get_json()["data"]["hero"]["fit_mode"], "cover")

            custom_default = self.client.put(
                "/api/admin/heroes/home/default",
                json={
                    "position_x": 72,
                    "position_y": 18,
                    "mask_width": 58,
                    "zoom": 100,
                    "fit_mode": "contain",
                },
                headers=self._headers(csrf),
            )
            self.assertEqual(custom_default.status_code, 200, custom_default.get_json())
            self.assertEqual(
                custom_default.get_json()["data"]["defaults"],
                {
                    "position_x": 72,
                    "position_y": 18,
                    "mask_width": 58,
                    "zoom": 100,
                    "fit_mode": "contain",
                    "is_custom": True,
                },
            )
            public_heroes = self.client.get("/api/heroes").get_json()["data"]
            self.assertEqual(public_heroes["home"]["position_x"], 50)
            self.assertEqual(public_heroes["home"]["defaults"]["position_x"], 72)
            self.assertEqual(public_heroes["home"]["defaults"]["position_y"], 18)
            self.assertEqual(public_heroes["home"]["defaults"]["mask_width"], 58)
            self.assertEqual(public_heroes["home"]["defaults"]["zoom"], 100)
            self.assertEqual(public_heroes["home"]["defaults"]["fit_mode"], "contain")
            self.assertTrue(public_heroes["home"]["defaults"]["is_custom"])

            invalid_default = self.client.put(
                "/api/admin/heroes/home/default",
                json={"fit_mode": "stretch"},
                headers=self._headers(csrf),
            )
            self.assertEqual(invalid_default.status_code, 400, invalid_default.get_json())
            self.assertEqual(
                invalid_default.get_json()["error"]["code"],
                "validation_error",
            )
            missing_default = self.client.put(
                "/api/admin/heroes/missing/default",
                json={},
                headers=self._headers(csrf),
            )
            self.assertEqual(missing_default.status_code, 404, missing_default.get_json())

            default_selected = self.client.put(
                "/api/admin/heroes/home",
                json={"media_id": second["id"]},
                headers=self._headers(csrf),
            )
            self.assertEqual(default_selected.status_code, 200, default_selected.get_json())
            default_hero = default_selected.get_json()["data"]["hero"]
            self.assertEqual(default_hero["position_x"], 72)
            self.assertEqual(default_hero["position_y"], 18)
            self.assertEqual(default_hero["mask_width"], 58)
            self.assertEqual(default_hero["zoom"], 100)
            self.assertEqual(default_hero["fit_mode"], "contain")
            self.client.put(
                "/api/admin/heroes/home",
                json={"media_id": None},
                headers=self._headers(csrf),
            )

            with self.pool.connection() as conn:
                conn.execute(
                    "UPDATE media SET created_at = now() - interval '2 days' WHERE id = %s",
                    (second["id"],),
                )
            self.client.put(
                "/api/admin/heroes/works",
                json={"media_id": second["id"]},
                headers=self._headers(csrf),
            )
            with self.app.app_context():
                cleaned = media.cleanup_orphans(grace_hours=24, dry_run=False)
            self.assertFalse(any(name == second["filename"] for name in cleaned["files"]))

            self.client.put(
                "/api/admin/heroes/works",
                json={"media_id": None},
                headers=self._headers(csrf),
            )
            deleted = self.client.delete(
                f"/api/admin/gallery/{first['id']}",
                headers=self._headers(csrf),
            )
            self.assertEqual(deleted.status_code, 200, deleted.get_json())
            self.assertFalse(
                (Path(self.app.instance_path) / "uploads" / first["filename"]).exists()
            )
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM works WHERE slug = %s", (work_slug,))
                conn.execute("DELETE FROM page_heroes")
                conn.execute("DELETE FROM page_hero_defaults")
                conn.execute("DELETE FROM media WHERE sha256 = ANY(%s)", (digests,))
            for result in locals().get("uploaded", []):
                (Path(self.app.instance_path) / "uploads" / result["filename"]).unlink(
                    missing_ok=True
                )

    def test_easter_egg_admin_draft_publish_preview_and_media_usage(self) -> None:
        _authenticator, csrf = self._register()
        original_response = self.client.get("/api/admin/easter-egg")
        self.assertEqual(original_response.status_code, 200, original_response.get_json())
        original_page = original_response.get_json()["data"]["page"]
        original_data = copy.deepcopy(original_page["data"])
        generic_pages = self.client.get("/api/admin/pages").get_json()["data"]
        self.assertNotIn("easter_egg", {item["key"] for item in generic_pages})

        forged_data = copy.deepcopy(original_data)
        forged_data["photos"] = [
            {
                "media_id": None,
                "url": "/uploads/forged-file.webp",
                "caption": "伪造上传图片",
                "alt": "伪造上传图片",
                "note": "",
            }
        ]
        forged = self.client.put(
            "/api/admin/easter-egg",
            json={
                "data": forged_data,
                "version": original_page["version"],
                "action": "draft",
            },
            headers=self._headers(csrf),
        )
        self.assertEqual(forged.status_code, 400, forged.get_json())
        self.assertEqual(forged.get_json()["error"]["code"], "validation_error")

        raw = image_bytes("PNG", size=(480, 320), color=(111, 45, 201))
        uploaded = None
        try:
            upload = self.client.post(
                "/api/admin/uploads",
                data={"file": (io.BytesIO(raw), "easter-secret.png")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
            self.assertEqual(upload.status_code, 200, upload.get_json())
            uploaded = upload.get_json()["data"]

            updated = copy.deepcopy(original_data)
            updated["eyebrow"] = "ADMIN EASTER TEST"
            updated["title"] = "管理台彩蛋"
            updated["photos"] = [
                {
                    "media_id": uploaded["id"],
                    "url": uploaded["url"],
                    "srcset": uploaded.get("srcset", ""),
                    "width": uploaded.get("width"),
                    "height": uploaded.get("height"),
                    "alt": "管理台测试彩蛋照片",
                    "caption": "来自图库的彩蛋照片",
                    "note": "这张照片正在被彩蛋页引用。",
                },
                copy.deepcopy(original_data["photos"][0]),
            ]

            saved_draft = self.client.put(
                "/api/admin/easter-egg",
                json={
                    "data": updated,
                    "version": original_page["version"],
                    "action": "draft",
                },
                headers=self._headers(csrf),
            )
            self.assertEqual(saved_draft.status_code, 200, saved_draft.get_json())
            draft_page = saved_draft.get_json()["data"]
            self.assertTrue(draft_page["has_draft"])
            self.assertEqual(draft_page["draft_data"]["title"], "管理台彩蛋")

            public_before = self.client.get("/api/easter-egg").get_json()["data"]
            self.assertEqual(public_before["title"], original_data["title"])

            preview = self.client.post(
                "/api/admin/preview-token",
                json={"kind": "pages", "key": "easter_egg"},
                headers=self._headers(csrf),
            )
            self.assertEqual(preview.status_code, 200, preview.get_json())
            preview_url = preview.get_json()["data"]["url"]
            self.assertIn("/easter-egg?preview=", preview_url)
            preview_token = parse_qs(urlsplit(preview_url).query)["preview"][0]
            preview_data = self.client.get(f"/api/preview/{quote(preview_token, safe='')}")
            self.assertEqual(preview_data.status_code, 200, preview_data.get_json())
            preview_payload = preview_data.get_json()["data"]
            self.assertEqual(preview_payload["key"], "easter_egg")
            self.assertEqual(preview_payload["data"]["title"], "管理台彩蛋")
            self.assertEqual(
                preview_payload["data"]["photos"][0]["media_id"],
                uploaded["id"],
            )

            published = self.client.put(
                "/api/admin/easter-egg",
                json={
                    "data": updated,
                    "version": draft_page["version"],
                    "action": "publish",
                },
                headers=self._headers(csrf),
            )
            self.assertEqual(published.status_code, 200, published.get_json())
            self.assertFalse(published.get_json()["data"]["has_draft"])

            public_after = self.client.get("/api/easter-egg").get_json()["data"]
            self.assertEqual(public_after["title"], "管理台彩蛋")
            self.assertEqual(public_after["photos"][0]["caption"], "来自图库的彩蛋照片")
            self.assertEqual(public_after["photos"][0]["url"], uploaded["url"])

            gallery = self.client.get("/api/admin/gallery").get_json()["data"]
            gallery_item = next(item for item in gallery["items"] if item["id"] == uploaded["id"])
            self.assertFalse(gallery_item["used_by_content"])
            self.assertIn("easter_egg", gallery_item["used_pages"])
            self.assertTrue(gallery_item["in_use"])

            protected = self.client.delete(
                f"/api/admin/gallery/{uploaded['id']}",
                headers=self._headers(csrf),
            )
            self.assertEqual(protected.status_code, 409, protected.get_json())
            self.assertEqual(protected.get_json()["error"]["code"], "media_in_use")
        finally:
            current_response = self.client.get("/api/admin/easter-egg")
            if current_response.status_code == 200:
                current_page = current_response.get_json()["data"]["page"]
                restore = self.client.put(
                    "/api/admin/easter-egg",
                    json={
                        "data": original_data,
                        "version": current_page["version"],
                        "action": "publish",
                    },
                    headers=self._headers(csrf),
                )
                self.assertEqual(restore.status_code, 200, restore.get_json())
            if uploaded is not None:
                deleted = self.client.delete(
                    f"/api/admin/gallery/{uploaded['id']}",
                    headers=self._headers(csrf),
                )
                if deleted.status_code != 200:
                    with self.pool.connection() as conn:
                        conn.execute("DELETE FROM media WHERE id = %s", (uploaded["id"],))
                (Path(self.app.instance_path) / "uploads" / uploaded["filename"]).unlink(
                    missing_ok=True
                )

    def test_content_save_rejects_deleted_media_reference(self) -> None:
        _authenticator, csrf = self._register()
        raw = image_bytes("PNG", size=(500, 320), color=(90, 120, 200))
        digest = hashlib.sha256(raw).hexdigest()
        work_slug = "test-media-reference-lock"
        stale_slug = "test-media-reference-stale"
        uploaded = None
        created_id = None
        try:
            response = self.client.post(
                "/api/admin/uploads",
                data={"file": (io.BytesIO(raw), "reference-lock.png")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
            self.assertEqual(response.status_code, 200, response.get_json())
            uploaded = response.get_json()["data"]

            draft = self.client.post(
                "/api/admin/works",
                json=self._work_payload(
                    work_slug,
                    status="draft",
                    cover_image=uploaded["variants"]["sm"],
                ),
                headers=self._headers(csrf),
            )
            self.assertEqual(draft.status_code, 201, draft.get_json())
            work_data = draft.get_json()["data"]
            created_id = work_data["id"]

            protected = self.client.delete(
                f"/api/admin/gallery/{uploaded['id']}",
                headers=self._headers(csrf),
            )
            self.assertEqual(protected.status_code, 409, protected.get_json())
            self.assertEqual(protected.get_json()["error"]["code"], "media_in_use")

            deleted_work = self.client.delete(
                f"/api/admin/works/{created_id}",
                json={"version": work_data["version"]},
                headers=self._headers(csrf),
            )
            self.assertEqual(deleted_work.status_code, 200, deleted_work.get_json())
            created_id = None

            deleted_media = self.client.delete(
                f"/api/admin/gallery/{uploaded['id']}",
                headers=self._headers(csrf),
            )
            self.assertEqual(deleted_media.status_code, 200, deleted_media.get_json())

            stale = self.client.post(
                "/api/admin/works",
                json=self._work_payload(
                    stale_slug,
                    status="draft",
                    cover_image=uploaded["url"],
                ),
                headers=self._headers(csrf),
            )
            self.assertEqual(stale.status_code, 409, stale.get_json())
            self.assertEqual(stale.get_json()["error"]["code"], "media_missing")
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM works WHERE slug = ANY(%s)", ([work_slug, stale_slug],))
                conn.execute("DELETE FROM page_heroes")
                conn.execute("DELETE FROM page_hero_defaults")
                conn.execute("DELETE FROM media WHERE sha256 = %s", (digest,))
            if uploaded is not None:
                (Path(self.app.instance_path) / "uploads" / uploaded["filename"]).unlink(
                    missing_ok=True
                )

    def test_upload_strips_metadata_and_generates_responsive_variants(self) -> None:
        _authenticator, csrf = self._register()
        exif = Image.Exif()
        exif[0x013B] = "ITES Private Author"
        jpeg = image_bytes("JPEG", size=(1600, 900), exif=exif)
        digest = hashlib.sha256(jpeg).hexdigest()
        try:
            response = self.client.post(
                "/api/admin/uploads",
                data={"file": (io.BytesIO(jpeg), "private-photo.jpg")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
            self.assertEqual(response.status_code, 200, response.get_json())
            result = response.get_json()["data"]
            self.assertEqual((result["width"], result["height"]), (1600, 900))
            self.assertEqual(set(result["variants"]), {"sm", "md"})
            self.assertIn("1280w", result["srcset"])
            self.assertIn("480w", result["srcset"])
            with Image.open(Path(self.app.instance_path) / "uploads" / result["filename"]) as image:
                self.assertEqual(image.format, "WEBP")
                self.assertNotIn("exif", image.info)
                self.assertEqual(dict(image.getexif()), {})
            with self.pool.connection() as conn:
                row = conn.execute(
                    """
                    SELECT source_mime, source_bytes, original_name, variants
                    FROM media WHERE sha256 = %s
                    """,
                    (digest,),
                ).fetchone()
            self.assertEqual(row["source_mime"], "image/jpeg")
            self.assertEqual(row["source_bytes"], len(jpeg))
            self.assertEqual(row["original_name"], "private-photo.jpg")
            self.assertEqual(set(row["variants"]), {"sm", "md"})
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM media WHERE sha256 = %s", (digest,))

    def test_orphan_media_cleanup_previews_then_deletes(self) -> None:
        _authenticator, csrf = self._register()
        png = image_bytes("PNG", size=(520, 320), color=(220, 90, 40))
        digest = hashlib.sha256(png).hexdigest()
        legacy_name = "legacy-uuid-test.png"
        legacy_bytes = b"legacy-upload"
        legacy_digest = hashlib.sha256(legacy_bytes).hexdigest()
        legacy_path = Path(self.app.instance_path) / "uploads" / legacy_name
        legacy_orphan_name = "legacy-orphan-test.png"
        legacy_orphan_bytes = b"legacy-orphan"
        legacy_orphan_digest = hashlib.sha256(legacy_orphan_bytes).hexdigest()
        legacy_orphan_path = Path(self.app.instance_path) / "uploads" / legacy_orphan_name
        work_slug = "test-http-legacy-media-reference"
        legacy_id = None
        legacy_orphan_id = None
        try:
            legacy_path.write_bytes(legacy_bytes)
            legacy_orphan_path.write_bytes(legacy_orphan_bytes)
            with self.pool.connection() as conn:
                legacy_id = conn.execute(
                    """
                    INSERT INTO media
                        (filename, original_name, mime, bytes, width, height, sha256,
                         variants, source_mime, source_bytes, created_at)
                    VALUES
                        (%s, %s, 'image/png', %s, 1, 1, %s,
                         '{}'::jsonb, 'image/png', %s, now() - interval '2 days')
                    RETURNING id
                    """,
                    (
                        legacy_name,
                        legacy_name,
                        len(legacy_bytes),
                        legacy_digest,
                        len(legacy_bytes),
                    ),
                ).fetchone()["id"]
                legacy_orphan_id = conn.execute(
                    """
                    INSERT INTO media
                        (filename, original_name, mime, bytes, width, height, sha256,
                         variants, source_mime, source_bytes, created_at)
                    VALUES
                        (%s, %s, 'image/png', %s, 1, 1, %s,
                         '{}'::jsonb, 'image/png', %s, now() - interval '2 days')
                    RETURNING id
                    """,
                    (
                        legacy_orphan_name,
                        legacy_orphan_name,
                        len(legacy_orphan_bytes),
                        legacy_orphan_digest,
                        len(legacy_orphan_bytes),
                    ),
                ).fetchone()["id"]
            work = self.client.post(
                "/api/admin/works",
                json=self._work_payload(
                    work_slug,
                    status="published",
                    cover_image=f"/uploads/{legacy_name}",
                ),
                headers=self._headers(csrf),
            )
            self.assertEqual(work.status_code, 201, work.get_json())
            legacy_served = self.client.get(f"/uploads/{legacy_name}")
            self.assertEqual(legacy_served.status_code, 200)
            self.assertEqual(legacy_served.headers["Cache-Control"], "public, max-age=3600")
            legacy_served.close()

            response = self.client.post(
                "/api/admin/uploads",
                data={"file": (io.BytesIO(png), "orphan.png")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
            self.assertEqual(response.status_code, 200, response.get_json())
            result = response.get_json()["data"]
            with self.pool.connection() as conn:
                conn.execute(
                    """
                    UPDATE media SET created_at = now() - interval '2 days'
                    WHERE sha256 = %s
                    """,
                    (digest,),
                )
            with self.app.app_context():
                preview = media.cleanup_orphans(grace_hours=24, dry_run=True)
                self.assertGreaterEqual(preview["removed"], 1)
                self.assertTrue(
                    (Path(self.app.instance_path) / "uploads" / result["filename"]).is_file()
                )
                deleted = media.cleanup_orphans(grace_hours=24, dry_run=False)
                self.assertGreaterEqual(deleted["removed"], 1)
                self.assertEqual(deleted["failed_files"], [])
            self.assertFalse(
                (Path(self.app.instance_path) / "uploads" / result["filename"]).exists()
            )
            with self.pool.connection() as conn:
                legacy_exists = conn.execute(
                    "SELECT count(*) AS n FROM media WHERE id = %s",
                    (legacy_id,),
                ).fetchone()["n"]
                legacy_orphan_exists = conn.execute(
                    "SELECT count(*) AS n FROM media WHERE id = %s",
                    (legacy_orphan_id,),
                ).fetchone()["n"]
            self.assertEqual(legacy_exists, 1)
            self.assertEqual(legacy_orphan_exists, 0)
            self.assertTrue(legacy_path.is_file())
            self.assertFalse(legacy_orphan_path.exists())
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM works WHERE slug = %s", (work_slug,))
                conn.execute("DELETE FROM media WHERE sha256 = %s", (digest,))
                if legacy_id is not None:
                    conn.execute("DELETE FROM media WHERE id = %s", (legacy_id,))
                if legacy_orphan_id is not None:
                    conn.execute("DELETE FROM media WHERE id = %s", (legacy_orphan_id,))
            legacy_path.unlink(missing_ok=True)
            legacy_orphan_path.unlink(missing_ok=True)

    def test_cleanup_keeps_files_when_database_delete_fails(self) -> None:
        _authenticator, csrf = self._register()
        png = image_bytes("PNG", size=(510, 300), color=(10, 90, 210))
        digest = hashlib.sha256(png).hexdigest()
        try:
            response = self.client.post(
                "/api/admin/uploads",
                data={"file": (io.BytesIO(png), "rollback.png")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
            self.assertEqual(response.status_code, 200, response.get_json())
            result = response.get_json()["data"]
            target = Path(self.app.instance_path) / "uploads" / result["filename"]
            with self.pool.connection() as conn:
                conn.execute(
                    "UPDATE media SET created_at = now() - interval '2 days' WHERE sha256 = %s",
                    (digest,),
                )

            class FailingDeleteConnection:
                def __init__(self, real_connection) -> None:
                    self.real = real_connection

                def execute(self, query, params=None, **kwargs):
                    if isinstance(query, str) and query.startswith("DELETE FROM media"):
                        raise RuntimeError("simulated database failure")
                    if params is None:
                        return self.real.execute(query, **kwargs)
                    return self.real.execute(query, params, **kwargs)

                def __getattr__(self, name):
                    return getattr(self.real, name)

            with self.app.app_context():
                proxy = FailingDeleteConnection(media.db.get_db())
                with mock.patch("backend.media.db.get_db", return_value=proxy):
                    with self.assertRaisesRegex(RuntimeError, "simulated database failure"):
                        media.cleanup_orphans(grace_hours=24, dry_run=False)
            self.assertTrue(target.is_file())
            with self.pool.connection() as conn:
                row_count = conn.execute(
                    "SELECT count(*) AS n FROM media WHERE sha256 = %s",
                    (digest,),
                ).fetchone()["n"]
            self.assertEqual(row_count, 1)

            with self.app.app_context():
                cleaned = media.cleanup_orphans(grace_hours=24, dry_run=False)
            self.assertGreaterEqual(cleaned["removed"], 1)
            self.assertFalse(target.exists())
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM media WHERE sha256 = %s", (digest,))

    def test_upload_write_failure_is_reported(self) -> None:
        _authenticator, csrf = self._register()
        png = image_bytes("PNG")
        with mock.patch("pathlib.Path.mkdir", side_effect=PermissionError("read-only")):
            response = self.client.post(
                "/api/admin/uploads",
                data={"file": (io.BytesIO(png), "avatar.png")},
                headers=self._headers(csrf),
                content_type="multipart/form-data",
            )
        self.assertEqual(response.status_code, 500, response.get_json())
        self.assertEqual(response.get_json()["error"]["code"], "upload_failed")

    def test_content_assistant_preprocess_endpoint_validation_and_response(self) -> None:
        _authenticator, csrf = self._register()
        endpoint = "/api/admin/content-assistant/preprocess"

        no_csrf = self.client.post(
            endpoint,
            data={
                "kind": "works",
                "files": (io.BytesIO("项目计划".encode()), "plan.txt"),
            },
            headers=self._headers(),
            content_type="multipart/form-data",
        )
        self.assertEqual(no_csrf.status_code, 403, no_csrf.get_json())
        self.assertEqual(no_csrf.get_json()["error"]["code"], "csrf_failed")

        missing_file = self.client.post(
            endpoint,
            data={"kind": "works"},
            headers=self._headers(csrf),
            content_type="multipart/form-data",
        )
        self.assertEqual(missing_file.status_code, 400, missing_file.get_json())
        self.assertEqual(missing_file.get_json()["error"]["code"], "validation_error")

        unsupported = self.client.post(
            endpoint,
            data={
                "kind": "works",
                "files": (io.BytesIO(b"MZ"), "archive.exe"),
            },
            headers=self._headers(csrf),
            content_type="multipart/form-data",
        )
        self.assertEqual(unsupported.status_code, 400, unsupported.get_json())
        self.assertEqual(unsupported.get_json()["error"]["code"], "unsupported_file")

        fake_payload = {
            "kind": "works",
            "result": {
                "slug": "assistant-smoke-work",
                "title": "预处理测试作品",
                "summary": "由项目计划书整理的摘要。",
                "year": "2026",
                "featured": False,
                "cover": "grid",
                "cover_image": "",
                "gallery": [],
                "plan": {},
                "plans": [],
                "accent": "teal",
                "body": [],
                "meta": [],
                "results": [],
                "tags": ["测试"],
                "sort_order": 0,
            },
            "notes": ["请人工核对年份。"],
            "files": [
                {
                    "name": "plan.txt",
                    "format": "txt",
                    "characters": 4,
                    "included_characters": 4,
                    "truncated": False,
                }
            ],
            "model": "deepseek-v4.1-flash",
        }
        context = self._work_payload("existing-work")
        job_id = None
        attempts = {"count": 0}

        def fake_generate(**kwargs):
            attempts["count"] += 1
            progress = kwargs.get("progress")
            if progress:
                progress("generating", 60, "正在请求 OCGA 生成内容")
                time.sleep(0.05)
            if attempts["count"] == 1:
                raise content_assistant.AssistantError(
                    "assistant_timeout",
                    "模拟 OCGA 服务超时",
                    504,
                )
            return copy.deepcopy(fake_payload)

        extracted_sources = {
            "documents": [
                {
                    "name": "plan.txt",
                    "format": "txt",
                    "characters": 4,
                    "text": "项目计划",
                }
            ],
            "files": fake_payload["files"],
            "was_truncated": False,
        }

        def wait_for_job(expected_statuses: set[str]) -> dict:
            job = None
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline:
                polled = self.client.get(
                    f"/api/admin/content-assistant/jobs/{job_id}",
                    headers=self._headers(),
                )
                self.assertEqual(polled.status_code, 200, polled.get_json())
                job = polled.get_json()["data"]
                if job["status"] in expected_statuses:
                    return job
                time.sleep(0.02)
            self.fail(f"job did not reach {expected_statuses}: {job}")

        with (
            mock.patch(
                "backend.admin_api.content_assistant.extract_content_sources",
                return_value=copy.deepcopy(extracted_sources),
            ) as extract_sources,
            mock.patch(
                "backend.admin_api.content_assistant.generate_content_from_sources",
                side_effect=fake_generate,
            ) as generate,
        ):
            try:
                response = self.client.post(
                    endpoint,
                    data={
                        "kind": "works",
                        "entity_id": "999999",
                        "context": json.dumps(context, ensure_ascii=False),
                        "instructions": "突出创新点。",
                        "files": (io.BytesIO("项目计划".encode()), "plan.txt"),
                    },
                    headers=self._headers(csrf),
                    content_type="multipart/form-data",
                )
                self.assertEqual(response.status_code, 202, response.get_json())
                initial = response.get_json()["data"]
                job_id = initial["job_id"]
                self.assertEqual(initial["status"], "processing")

                failed_job = wait_for_job({"failed"})
                self.assertEqual(failed_job["error"]["code"], "assistant_timeout")
                self.assertTrue(failed_job["can_retry"])

                retry_response = self.client.post(
                    f"/api/admin/content-assistant/jobs/{job_id}/retry",
                    json={},
                    headers=self._headers(csrf),
                )
                self.assertEqual(retry_response.status_code, 202, retry_response.get_json())
                job = wait_for_job({"succeeded", "failed"})
                self.assertEqual(job["status"], "succeeded", job)
            finally:
                if job_id:
                    with self.pool.connection() as conn:
                        conn.execute(
                            "DELETE FROM content_assistant_jobs WHERE id = %s",
                            (job_id,),
                        )

        payload = job["data"]
        self.assertEqual(payload["notes"], ["请人工核对年份。"])
        self.assertTrue(payload["result"]["slug"].startswith("assistant-smoke-work"))
        self.assertEqual(extract_sources.call_count, 1)
        self.assertEqual(generate.call_count, 2)
        kwargs = generate.call_args.kwargs
        self.assertEqual(kwargs["kind"], "works")
        self.assertEqual(kwargs["instructions"], "突出创新点。")
        self.assertEqual(kwargs["context"]["slug"], "existing-work")
        self.assertEqual(kwargs["documents"][0]["name"], "plan.txt")
        self.assertEqual(kwargs["files"][0]["name"], "plan.txt")
