from __future__ import annotations

import os
import tempfile
import threading
import unittest
from pathlib import Path

from backend import create_app, notifications


class NotificationTestCase(unittest.TestCase):
    def test_contact_notification_builds_safe_reply_email(self) -> None:
        notifier = notifications.ContactNotifier(
            {
                "SMTP_HOST": "smtp.example.test",
                "SMTP_PORT": 587,
                "SMTP_SECURITY": "starttls",
                "SMTP_FROM": "portal@example.test",
                "CONTACT_NOTIFY_TO": "owner@example.test, editor@example.test",
            }
        )
        try:
            email = notifier.build_message(
                {
                    "id": 42,
                    "name": "测试同学",
                    "email": "student@example.test",
                    "subject": "招新\r\nBcc: attacker@example.test",
                    "message": "这是一条用于验证邮件通知的留言。",
                    "created_at": "2026-12-20T10:00:00+00:00",
                }
            )
        finally:
            notifier.close()
        self.assertEqual(email["To"], "owner@example.test, editor@example.test")
        self.assertEqual(email["Reply-To"], "student@example.test")
        self.assertNotIn("\n", email["Subject"])
        self.assertNotIn("\r", email["Subject"])
        self.assertIn("留言编号：42", email.get_content())

    def test_contact_notification_queue_is_bounded(self) -> None:
        gate = threading.Event()
        notifier = notifications.ContactNotifier(
            {
                "SMTP_HOST": "smtp.example.test",
                "SMTP_SECURITY": "none",
                "SMTP_FROM": "portal@example.test",
                "CONTACT_NOTIFY_TO": "owner@example.test",
                "SMTP_MAX_PENDING": 1,
            }
        )
        notifier._deliver = lambda _record: gate.wait(timeout=2)
        record = {
            "id": 1,
            "name": "队列测试",
            "email": "queue@example.test",
            "subject": "队列测试",
            "message": "验证通知线程池具有有界队列。",
        }
        try:
            self.assertTrue(notifier.submit(record))
            self.assertEqual(notifier.pending, 1)
            self.assertFalse(notifier.submit({**record, "id": 2}))
            self.assertEqual(notifier.pending, 1)
        finally:
            gate.set()
            notifier.close(wait=True)
        self.assertEqual(notifier.pending, 0)


class ApiTestCase(unittest.TestCase):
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
                "ADMIN_BASE_URL": "https://admin-panel.example.test",
                "INSTANCE_PATH": self._instance_dir.name,
            }
        )
        self.client = self.app.test_client()
        self.pool = self.app.extensions["ites_db_pool"]
        with self.pool.connection() as conn:
            conn.execute("TRUNCATE messages RESTART IDENTITY CASCADE")
            conn.execute("TRUNCATE rate_limits")
            conn.execute("TRUNCATE webauthn_ceremonies")
            conn.execute("TRUNCATE page_heroes")

    def tearDown(self) -> None:
        pool = getattr(self, "pool", None)
        if pool is not None:
            pool.close()

    def test_health(self) -> None:
        response = self.client.get("/api/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["data"]["status"], "ok")

    def test_site_metadata(self) -> None:
        data = self.client.get("/api/site").get_json()["data"]
        self.assertEqual(data["name"], "信息技术探索者社")
        self.assertFalse(data["mock"])
        self.assertEqual(data["founded"], "2023-09")
        self.assertEqual(data["qq_group"], "959471303")
        self.assertEqual(data["domain"], "www.mycc-ites.top")

    def test_site_exposes_admin_endpoint_for_hidden_entry(self) -> None:
        response = self.client.get("/api/site")
        self.assertEqual(
            response.get_json()["data"]["admin_url"],
            "https://admin-panel.example.test",
        )

    def test_page_hero_settings_endpoint_has_all_core_slots(self) -> None:
        response = self.client.get("/api/heroes")
        self.assertEqual(response.status_code, 200)
        data = response.get_json()["data"]
        self.assertEqual(set(data), {"home", "news", "works", "about", "team"})
        for value in data.values():
            self.assertIsNone(value["media_id"])
            self.assertEqual(value["position_x"], 50)
            self.assertEqual(value["position_y"], 45)
            self.assertEqual(value["mask_width"], 68)
            self.assertEqual(value["zoom"], 116)

    def test_team_payload_includes_avatar_url(self) -> None:
        data = self.client.get("/api/team").get_json()["data"]
        self.assertTrue(data)
        self.assertTrue(all("avatar_url" in member for member in data))

    def test_options_allow_matches_registered_methods(self) -> None:
        response = self.client.options("/api/contact")
        self.assertEqual(response.status_code, 200)
        allowed = {item.strip() for item in response.headers["Allow"].split(",")}
        self.assertEqual(allowed, {"POST", "OPTIONS"})

        # 未注册的方法必须返回 405，而不是被静态通配路由吞成 404。
        response = self.client.get("/api/contact")
        self.assertEqual(response.status_code, 405)
        self.assertEqual(response.get_json()["error"]["code"], "method_not_allowed")

    def test_encoded_path_separator_rejected(self) -> None:
        response = self.client.get(
            "/api/admin/session",
            environ_overrides={"RAW_URI": "/api/admin%2fsession"},
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.get_json()["error"]["code"], "invalid_path")

    def test_html_404_is_not_cached(self) -> None:
        response = self.client.get("/no-such-page")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.headers["Cache-Control"], "no-store")

    def test_admin_console_csp_allows_blob_image_preview(self) -> None:
        response = self.client.get("/console.html")
        self.assertEqual(response.status_code, 200)
        self.assertIn(
            "img-src 'self' data: blob:",
            response.headers["Content-Security-Policy"],
        )

    def test_uploads_route_uses_configured_instance_path(self) -> None:
        self.assertEqual(Path(self.app.instance_path), Path(self._instance_dir.name))
        target = Path(self.app.instance_path) / "uploads" / "route-test.png"
        target.write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 8)
        response = self.client.get("/uploads/route-test.png")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.mimetype, "image/png")
        self.assertEqual(response.headers["Cache-Control"], "public, max-age=3600")

    def test_works_list_and_detail(self) -> None:
        payload = self.client.get("/api/works").get_json()["data"]
        self.assertGreaterEqual(len(payload["items"]), 5)
        self.assertIn("边缘AI", payload["tags"])

        response = self.client.get("/api/works/ai-laser-engraver")
        self.assertEqual(response.status_code, 200)
        data = response.get_json()["data"]
        self.assertEqual(data["slug"], "ai-laser-engraver")
        self.assertIn("body", data)
        self.assertIn("related", data)
        self.assertIn("cover_image", data)
        self.assertIn("gallery", data)
        self.assertIn("plan", data)
        self.assertIn("plans", data)
        self.assertIn("cover_image", payload["items"][0])

    def test_work_detail_404(self) -> None:
        response = self.client.get("/api/works/does-not-exist")
        self.assertEqual(response.status_code, 404)
        self.assertFalse(response.get_json()["ok"])

    def test_news_and_team(self) -> None:
        news = self.client.get("/api/news").get_json()["data"]
        self.assertGreaterEqual(len(news["items"]), 5)
        self.assertIn("招新", news["categories"])

        news_detail = self.client.get("/api/news/2026-welcome")
        self.assertEqual(news_detail.status_code, 200)
        self.assertIn("body", news_detail.get_json()["data"])

        team = self.client.get("/api/team").get_json()["data"]
        self.assertGreaterEqual(len(team), 6)

        team_detail = self.client.get("/api/team/yu-yiru")
        self.assertEqual(team_detail.status_code, 200)
        self.assertIn("projects", team_detail.get_json()["data"])

    def test_all_list_items_have_detail_pages(self) -> None:
        works = self.client.get("/api/works").get_json()["data"]["items"]
        for item in works:
            response = self.client.get(f"/api/works/{item['slug']}")
            self.assertEqual(response.status_code, 200, item["slug"])

        news = self.client.get("/api/news").get_json()["data"]["items"]
        for item in news:
            response = self.client.get(f"/api/news/{item['slug']}")
            self.assertEqual(response.status_code, 200, item["slug"])

        team = self.client.get("/api/team").get_json()["data"]
        for member in team:
            response = self.client.get(f"/api/team/{member['slug']}")
            self.assertEqual(response.status_code, 200, member["slug"])

    def test_api_404(self) -> None:
        response = self.client.get("/api/not-a-route")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.get_json()["error"]["code"], "not_found")

    def test_contact_validation(self) -> None:
        response = self.client.post(
            "/api/contact",
            json={"name": "", "email": "bad", "subject": "", "message": "短"},
        )
        self.assertEqual(response.status_code, 400)
        fields = response.get_json()["error"]["fields"]
        self.assertIn("name", fields)
        self.assertIn("email", fields)
        self.assertIn("subject", fields)
        self.assertIn("message", fields)

    def test_contact_requires_json(self) -> None:
        response = self.client.post(
            "/api/contact",
            data="name=test",
            content_type="application/x-www-form-urlencoded",
        )
        self.assertEqual(response.status_code, 415)

    def test_contact_success_persists(self) -> None:
        payload = {
            "name": "测试同学",
            "email": "test@example.com",
            "subject": "想加入社团",
            "message": "你好，我是一名大一学生，想了解训练营的安排。",
        }
        response = self.client.post("/api/contact", json=payload)
        self.assertEqual(response.status_code, 201)
        message_id = response.get_json()["data"]["id"]
        self.assertIsInstance(message_id, int)

        with self.pool.connection() as conn:
            row = conn.execute(
                "SELECT name, email, subject, message FROM messages WHERE id = %s",
                (message_id,),
            ).fetchone()
        self.assertEqual(row["name"], "测试同学")
        self.assertEqual(row["email"], "test@example.com")

    def test_contact_success_submits_notification(self) -> None:
        class RecordingNotifier:
            def __init__(self) -> None:
                self.records: list[dict] = []

            def submit(self, record: dict) -> bool:
                self.records.append(record)
                return True

        notifier = RecordingNotifier()
        self.app.extensions["ites_contact_notifier"] = notifier
        payload = {
            "name": "通知测试",
            "email": "notify@example.com",
            "subject": "需要邮件提醒",
            "message": "这是一条应该触发站点邮件通知的留言。",
        }
        response = self.client.post("/api/contact", json=payload)
        self.assertEqual(response.status_code, 201, response.get_json())
        self.assertEqual(len(notifier.records), 1)
        self.assertEqual(notifier.records[0]["subject"], payload["subject"])
        self.assertEqual(notifier.records[0]["email"], payload["email"])

        honeypot = self.client.post(
            "/api/contact",
            json={**payload, "website": "https://spam.example"},
        )
        self.assertEqual(honeypot.status_code, 201)
        self.assertEqual(len(notifier.records), 1)

    def test_contact_honeypot_does_not_persist(self) -> None:
        response = self.client.post(
            "/api/contact",
            json={
                "website": "spam",
                "name": "bot",
                "email": "bot@example.com",
                "subject": "spam",
                "message": "this is a spam message",
            },
        )
        self.assertEqual(response.status_code, 201)
        with self.pool.connection() as conn:
            count = conn.execute("SELECT COUNT(*) AS n FROM messages").fetchone()["n"]
        self.assertEqual(count, 0)

    def test_contact_rate_limit(self) -> None:
        payload = {
            "name": "测试同学",
            "email": "test@example.com",
            "subject": "测试限流",
            "message": "这是一条用于测试限流的合法留言内容。",
        }
        for _ in range(5):
            response = self.client.post("/api/contact", json=payload)
            self.assertEqual(response.status_code, 201)
        response = self.client.post("/api/contact", json=payload)
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.get_json()["error"]["code"], "rate_limited")
        retry_after = int(response.headers["Retry-After"])
        self.assertGreaterEqual(retry_after, 1)
        self.assertLessEqual(retry_after, 60)

    def test_contact_rejects_non_string_fields(self) -> None:
        base = {
            "name": "测试同学",
            "email": "test@example.com",
            "subject": "测试",
            "message": "这是一条长度足够的留言内容。",
        }
        for key, bad_value in (
            ("name", {"a": 1}),
            ("email", ["a@b.c"]),
            ("message", {"text": "你好"}),
        ):
            payload = dict(base)
            payload[key] = bad_value
            response = self.client.post("/api/contact", json=payload)
            self.assertEqual(response.status_code, 400, key)
            self.assertIn(key, response.get_json()["error"]["fields"], key)

    def test_preview_rate_limit(self) -> None:
        for _ in range(20):
            response = self.client.get("/api/preview/not-a-token")
            self.assertEqual(response.status_code, 403)
        response = self.client.get("/api/preview/not-a-token")
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.get_json()["error"]["code"], "rate_limited")
        self.assertGreaterEqual(int(response.headers["Retry-After"]), 1)

    def test_contact_failed_attempts_consume_quota(self) -> None:
        honeypot = {
            "website": "spam",
            "name": "bot",
            "email": "bot@example.com",
            "subject": "spam",
            "message": "this is a spam message",
        }
        for _ in range(5):
            response = self.client.post("/api/contact", json=honeypot)
            self.assertEqual(response.status_code, 201)
        response = self.client.post("/api/contact", json=honeypot)
        self.assertEqual(response.status_code, 429)

        invalid = {
            "name": "测试同学",
            "email": "bad",
            "subject": "测试",
            "message": "这是一条长度足够的留言内容。",
        }
        response = self.client.post("/api/contact", json=invalid)
        self.assertEqual(response.status_code, 429)

    def test_contact_null_name_is_rejected(self) -> None:
        response = self.client.post(
            "/api/contact",
            json={
                "name": None,
                "email": "test@example.com",
                "subject": "测试",
                "message": "这是一条长度足够的留言内容。",
            },
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("name", response.get_json()["error"]["fields"])


if __name__ == "__main__":
    unittest.main()
