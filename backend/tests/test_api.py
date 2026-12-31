from __future__ import annotations

import copy
import os
import tempfile
import unittest
import uuid
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit

from psycopg.types.json import Jsonb

from backend import auth, create_app, notifications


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

    def test_contact_notification_retry_backoff_is_bounded(self) -> None:
        notifier = notifications.ContactNotifier(
            {
                "SMTP_HOST": "smtp.example.test",
                "SMTP_SECURITY": "none",
                "SMTP_FROM": "portal@example.test",
                "CONTACT_NOTIFY_TO": "owner@example.test",
                "SMTP_RETRY_BASE_SECONDS": 30,
                "SMTP_RETRY_MAX_SECONDS": 120,
            }
        )
        self.assertEqual(notifier.retry_delay(1), 30)
        self.assertEqual(notifier.retry_delay(2), 60)
        self.assertEqual(notifier.retry_delay(3), 120)
        self.assertEqual(notifier.retry_delay(6), 120)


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
                "PUBLIC_BASE_URL": "https://www.mycc-ites.top",
                "INSTANCE_PATH": self._instance_dir.name,
                "SESSION_COOKIE_SECURE": False,
                "ADMIN_COOKIE_NAME": "admin_session",
            }
        )
        self.client = self.app.test_client()
        self.pool = self.app.extensions["ites_db_pool"]
        with self.pool.connection() as conn:
            conn.execute("TRUNCATE messages RESTART IDENTITY CASCADE")
            conn.execute("TRUNCATE rate_limits")
            conn.execute("TRUNCATE webauthn_ceremonies")
            conn.execute("TRUNCATE page_heroes")
            conn.execute("TRUNCATE page_hero_defaults")
            conn.execute(
                "TRUNCATE recruitment_application_events, recruitment_applications RESTART IDENTITY"
            )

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

    def test_sitemap_is_generated_from_published_content(self) -> None:
        with self.pool.connection() as conn:
            conn.execute("DELETE FROM works WHERE slug LIKE 'test-sitemap-%'")
            conn.execute("DELETE FROM news WHERE slug LIKE 'test-sitemap-%'")
            conn.execute("DELETE FROM team_members WHERE slug LIKE 'test-sitemap-%'")
            conn.execute(
                """
                INSERT INTO works (slug, title, summary, year, status, published_at)
                VALUES
                    ('test-sitemap-work', 'Sitemap 作品', '公开作品', '2026', 'published', now()),
                    ('test-sitemap-draft', '草稿作品', '草稿', '2026', 'draft', NULL),
                    ('test-sitemap-archived', '归档作品', '归档', '2026', 'archived', now())
                """
            )
            conn.execute(
                """
                INSERT INTO news (slug, title, date, category, summary, status, published_at)
                VALUES
                    ('test-sitemap-news', 'Sitemap 消息', '2026-12-28', '动态', '公开消息', 'published', now()),
                    ('test-sitemap-news-draft', '草稿消息', '2026-12-28', '动态', '草稿', 'draft', NULL)
                """
            )
            conn.execute(
                """
                INSERT INTO team_members (slug, name, role, grade, initials, status)
                VALUES
                    ('test-sitemap-member', 'Sitemap 成员', '开发', '2026 级', 'SM', 'published'),
                    ('test-sitemap-member-draft', '草稿成员', '开发', '2026 级', 'DM', 'draft')
                """
            )
        try:
            response = self.client.get("/sitemap.xml")
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.mimetype, "application/xml")
            self.assertEqual(response.headers["Cache-Control"], "public, max-age=300")

            root = ET.fromstring(response.data)
            namespace = {"sitemap": "http://www.sitemaps.org/schemas/sitemap/0.9"}
            entries = {
                node.findtext("sitemap:loc", namespaces=namespace): node.findtext(
                    "sitemap:lastmod", namespaces=namespace
                )
                for node in root.findall("sitemap:url", namespace)
            }
            base = "https://www.mycc-ites.top"
            self.assertIn(f"{base}/", entries)
            self.assertIn(f"{base}/works", entries)
            self.assertIn(f"{base}/news", entries)
            self.assertIn(f"{base}/team", entries)
            self.assertIn(f"{base}/brand", entries)
            self.assertIn(f"{base}/search", entries)
            self.assertIn(f"{base}/join", entries)
            self.assertIn(f"{base}/works/test-sitemap-work", entries)
            self.assertIn(f"{base}/news/test-sitemap-news", entries)
            self.assertIn(f"{base}/team/test-sitemap-member", entries)
            self.assertRegex(entries[f"{base}/works/test-sitemap-work"], r"^\d{4}-\d{2}-\d{2}$")
            self.assertNotIn(f"{base}/works/test-sitemap-draft", entries)
            self.assertNotIn(f"{base}/works/test-sitemap-archived", entries)
            self.assertNotIn(f"{base}/news/test-sitemap-news-draft", entries)
            self.assertNotIn(f"{base}/team/test-sitemap-member-draft", entries)
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM works WHERE slug LIKE 'test-sitemap-%'")
                conn.execute("DELETE FROM news WHERE slug LIKE 'test-sitemap-%'")
                conn.execute("DELETE FROM team_members WHERE slug LIKE 'test-sitemap-%'")

    def test_page_hero_settings_endpoint_has_all_core_slots(self) -> None:
        response = self.client.get("/api/heroes")
        self.assertEqual(response.status_code, 200)
        data = response.get_json()["data"]
        self.assertEqual(
            set(data),
            {"home", "news", "works", "about", "team", "search", "join"},
        )
        for value in data.values():
            self.assertIsNone(value["media_id"])
            self.assertEqual(value["position_x"], 50)
            self.assertEqual(value["position_y"], 45)
            self.assertEqual(value["mask_width"], 68)
            self.assertEqual(value["zoom"], 116)
            self.assertEqual(value["fit_mode"], "cover")
            self.assertEqual(
                value["defaults"],
                {
                    "position_x": 50,
                    "position_y": 45,
                    "mask_width": 68,
                    "zoom": 116,
                    "fit_mode": "cover",
                    "is_custom": False,
                },
            )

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

    def test_easter_egg_page_and_hidden_entry(self) -> None:
        config = self.client.get("/api/easter-egg")
        self.assertEqual(config.status_code, 200)
        data = config.get_json()["data"]
        self.assertEqual(data["title"], "你发现了")
        self.assertEqual(data["title_highlight"], "隐藏彩蛋")
        self.assertGreaterEqual(len(data["photos"]), 3)
        self.assertTrue(
            all(photo["url"].startswith(("/media/", "/uploads/")) for photo in data["photos"])
        )

        response = self.client.get("/easter-egg")
        self.assertEqual(response.status_code, 200)
        html = response.get_data(as_text=True)
        self.assertIn("data-easter-page", html)
        self.assertIn('content="noindex, nofollow, noarchive"', html)

        home = self.client.get("/").get_data(as_text=True)
        self.assertIn("data-easter-entry", home)
        self.assertIn('data-easter-href="/easter-egg"', home)

        sitemap = self.client.get("/sitemap.xml").get_data(as_text=True)
        self.assertNotIn("/easter-egg", sitemap)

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
        self.assertIn("body", team_detail.get_json()["data"])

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
            notification = conn.execute(
                """
                SELECT status
                FROM contact_notification_outbox
                WHERE message_id = %s
                """,
                (message_id,),
            ).fetchone()
        self.assertEqual(row["name"], "测试同学")
        self.assertEqual(row["email"], "test@example.com")
        self.assertEqual(notification["status"], "disabled")

    def test_contact_success_submits_notification(self) -> None:
        class RecordingNotifier:
            enabled = True
            max_attempts = 6

            def __init__(self) -> None:
                self.records: list[dict] = []
                self.wakes = 0

            def enqueue(self, conn, record: dict) -> dict:
                self.records.append(record)
                row = conn.execute(
                    """
                    INSERT INTO contact_notification_outbox (
                        message_id, status, max_attempts, next_attempt_at
                    )
                    VALUES (%s, 'pending', %s, now())
                    RETURNING id, status
                    """,
                    (record["id"], self.max_attempts),
                ).fetchone()
                return dict(row)

            def wake(self) -> None:
                self.wakes += 1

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
        self.assertEqual(notifier.wakes, 1)
        self.assertEqual(notifier.records[0]["subject"], payload["subject"])
        self.assertEqual(notifier.records[0]["email"], payload["email"])
        with self.pool.connection() as conn:
            outbox = conn.execute(
                """
                SELECT status
                FROM contact_notification_outbox
                WHERE message_id = %s
                """,
                (response.get_json()["data"]["id"],),
            ).fetchone()
        self.assertEqual(outbox["status"], "pending")

        honeypot = self.client.post(
            "/api/contact",
            json={**payload, "website": "https://spam.example"},
        )
        self.assertEqual(honeypot.status_code, 201)
        self.assertEqual(len(notifier.records), 1)
        self.assertEqual(notifier.wakes, 1)

    def test_contact_notification_outbox_delivers_and_marks_sent(self) -> None:
        notifier = notifications.ContactNotifier(
            {
                "SMTP_HOST": "smtp.example.test",
                "SMTP_SECURITY": "none",
                "SMTP_FROM": "portal@example.test",
                "CONTACT_NOTIFY_TO": "owner@example.test",
                "DATABASE_URL": self.dsn,
            }
        )
        delivered = []
        notifier._send_email = delivered.append
        self.app.extensions["ites_contact_notifier"] = notifier
        response = self.client.post(
            "/api/contact",
            json={
                "name": "通知投递",
                "email": "deliver@example.com",
                "subject": "验证 outbox 投递",
                "message": "这条留言应通过持久化 outbox 发送邮件通知。",
            },
        )
        self.assertEqual(response.status_code, 201, response.get_json())
        message_id = response.get_json()["data"]["id"]
        self.assertEqual(notifier.process_due(), 1)
        self.assertEqual(len(delivered), 1)
        self.assertIn("验证 outbox 投递", delivered[0]["Subject"])
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT status, attempts, sent_at, last_error
                FROM contact_notification_outbox
                WHERE message_id = %s
                """,
                (message_id,),
            ).fetchone()
        self.assertEqual(row["status"], "sent")
        self.assertEqual(row["attempts"], 1)
        self.assertIsNotNone(row["sent_at"])
        self.assertEqual(row["last_error"], "")

    def test_contact_notification_outbox_retries_then_fails(self) -> None:
        notifier = notifications.ContactNotifier(
            {
                "SMTP_HOST": "smtp.example.test",
                "SMTP_SECURITY": "none",
                "SMTP_FROM": "portal@example.test",
                "CONTACT_NOTIFY_TO": "owner@example.test",
                "SMTP_MAX_ATTEMPTS": 2,
                "SMTP_RETRY_BASE_SECONDS": 30,
                "SMTP_RETRY_MAX_SECONDS": 60,
                "DATABASE_URL": self.dsn,
            }
        )

        def fail_delivery(_email):
            raise RuntimeError("smtp temporarily unavailable")

        notifier._send_email = fail_delivery
        self.app.extensions["ites_contact_notifier"] = notifier
        response = self.client.post(
            "/api/contact",
            json={
                "name": "重试测试",
                "email": "retry@example.com",
                "subject": "验证失败重试",
                "message": "这条留言用于验证 SMTP 失败后的重试与最终失败状态。",
            },
        )
        self.assertEqual(response.status_code, 201, response.get_json())
        message_id = response.get_json()["data"]["id"]
        self.assertEqual(notifier.process_due(), 1)
        with self.pool.connection() as conn:
            first = conn.execute(
                """
                SELECT status, attempts, last_error
                FROM contact_notification_outbox
                WHERE message_id = %s
                """,
                (message_id,),
            ).fetchone()
            conn.execute(
                """
                UPDATE contact_notification_outbox
                SET next_attempt_at = now() - interval '1 second'
                WHERE message_id = %s
                """,
                (message_id,),
            )
        self.assertEqual(first["status"], "retry")
        self.assertEqual(first["attempts"], 1)
        self.assertIn("smtp temporarily unavailable", first["last_error"])
        self.assertEqual(notifier.process_due(), 1)
        with self.pool.connection() as conn:
            second = conn.execute(
                """
                SELECT status, attempts, last_error
                FROM contact_notification_outbox
                WHERE message_id = %s
                """,
                (message_id,),
            ).fetchone()
        self.assertEqual(second["status"], "failed")
        self.assertEqual(second["attempts"], 2)
        self.assertIn("smtp temporarily unavailable", second["last_error"])

    def test_contact_notification_outbox_recovers_stale_sending(self) -> None:
        notifier = notifications.ContactNotifier(
            {
                "SMTP_HOST": "smtp.example.test",
                "SMTP_SECURITY": "none",
                "SMTP_FROM": "portal@example.test",
                "CONTACT_NOTIFY_TO": "owner@example.test",
                "DATABASE_URL": self.dsn,
            }
        )
        delivered = []
        notifier._send_email = delivered.append
        response = self.client.post(
            "/api/contact",
            json={
                "name": "恢复测试",
                "email": "recover@example.com",
                "subject": "验证中断恢复",
                "message": "这条留言用于验证发送进程中断后的自动恢复。",
            },
        )
        self.assertEqual(response.status_code, 201, response.get_json())
        message_id = response.get_json()["data"]["id"]
        with self.pool.connection() as conn:
            conn.execute(
                """
                UPDATE contact_notification_outbox
                SET status = 'sending', attempts = 1, locked_at = now() - interval '1 day'
                WHERE message_id = %s
                """,
                (message_id,),
            )
        self.assertEqual(notifier.process_due(), 1)
        self.assertEqual(len(delivered), 1)
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT status, attempts, locked_at
                FROM contact_notification_outbox
                WHERE message_id = %s
                """,
                (message_id,),
            ).fetchone()
        self.assertEqual(row["status"], "sent")
        self.assertEqual(row["attempts"], 2)
        self.assertIsNone(row["locked_at"])

    def test_contact_notification_superseded_claim_cannot_overwrite_retry(self) -> None:
        response = self.client.post(
            "/api/contact",
            json={
                "name": "并发重试测试",
                "email": "retry-race@example.com",
                "subject": "验证过期领取保护",
                "message": "这条留言用于验证旧发送任务不能覆盖新的重试领取。",
            },
        )
        self.assertEqual(response.status_code, 201, response.get_json())
        message_id = response.get_json()["data"]["id"]
        notifier = notifications.ContactNotifier(
            {
                "SMTP_HOST": "smtp.example.test",
                "SMTP_SECURITY": "none",
                "SMTP_FROM": "portal@example.test",
                "CONTACT_NOTIFY_TO": "owner@example.test",
                "DATABASE_URL": self.dsn,
            }
        )
        self.assertGreaterEqual(notifier.stale_seconds, 300)

        with self.pool.connection() as conn:
            conn.execute(
                """
                UPDATE contact_notification_outbox
                SET status = 'pending', next_attempt_at = now()
                WHERE message_id = %s
                """,
                (message_id,),
            )
            first_claim = notifier._claim_next(conn)
            conn.commit()
            self.assertIsNotNone(first_claim)
            self.assertEqual(first_claim["attempts"], 1)

            conn.execute(
                """
                UPDATE contact_notification_outbox
                SET locked_at = now() - interval '1 hour'
                WHERE id = %s
                """,
                (first_claim["id"],),
            )
            notifier._recover_stale(conn)
            conn.commit()
            recovered = conn.execute(
                """
                SELECT status, attempts
                FROM contact_notification_outbox
                WHERE id = %s
                """,
                (first_claim["id"],),
            ).fetchone()
            self.assertEqual(recovered["status"], "retry")
            self.assertEqual(recovered["attempts"], 1)

            second_claim = notifier._claim_next(conn)
            conn.commit()
            self.assertIsNotNone(second_claim)
            self.assertEqual(second_claim["attempts"], 2)
            before_late_failure = conn.execute(
                """
                SELECT last_error
                FROM contact_notification_outbox
                WHERE id = %s
                """,
                (second_claim["id"],),
            ).fetchone()["last_error"]

            notifier._mark_failure(
                conn,
                first_claim,
                RuntimeError("late old delivery failure"),
            )
            conn.commit()
            row = conn.execute(
                """
                SELECT status, attempts, last_error
                FROM contact_notification_outbox
                WHERE id = %s
                """,
                (second_claim["id"],),
            ).fetchone()

        self.assertEqual(row["status"], "sending")
        self.assertEqual(row["attempts"], 2)
        self.assertEqual(row["last_error"], before_late_failure)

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

    def test_search_returns_unified_results_and_filters(self) -> None:
        response = self.client.get("/api/search?q=智能&page_size=50")
        self.assertEqual(response.status_code, 200, response.get_json())
        data = response.get_json()["data"]
        self.assertEqual(data["query"], "智能")
        self.assertGreater(data["total"], 0)
        self.assertTrue(
            {"works", "news", "team", "achievements"} <= {item["kind"] for item in data["items"]}
        )
        facet_kinds = {entry["value"] for entry in data["facets"]["kinds"]}
        self.assertEqual(facet_kinds, {"works", "news", "team", "achievements"})
        self.assertTrue(all(item["url"].startswith("/") for item in data["items"]))

        filtered = self.client.get(
            "/api/search",
            query_string={
                "q": "嵌入式",
                "type": "news",
                "year": "2025",
                "category": "竞赛",
            },
        ).get_json()["data"]
        self.assertTrue(filtered["items"])
        self.assertTrue(all(item["kind"] == "news" for item in filtered["items"]))
        self.assertTrue(all(item["year"] == "2025" for item in filtered["items"]))
        self.assertTrue(all(item["category"] == "竞赛" for item in filtered["items"]))
        self.assertIn(
            "/news/2025-embedded-selection",
            {item["url"] for item in filtered["items"]},
        )

        tagged = self.client.get(
            "/api/search",
            query_string={"type": "works", "tag": "边缘AI", "year": "2025"},
        ).get_json()["data"]
        self.assertTrue(tagged["items"])
        self.assertTrue(all(item["kind"] == "works" for item in tagged["items"]))
        self.assertTrue(all("边缘AI" in item["tags"] for item in tagged["items"]))
        self.assertIn("/works/ai-laser-engraver", {item["url"] for item in tagged["items"]})

        team = self.client.get(
            "/api/search",
            query_string={"type": "team", "tag": "嵌入式开发", "year": "2023"},
        ).get_json()["data"]
        self.assertTrue(team["items"])
        self.assertIn("/team/yu-yiru", {item["url"] for item in team["items"]})

        achievements = self.client.get(
            "/api/search",
            query_string={
                "q": "蓝桥杯",
                "type": "achievements",
                "year": "2025",
                "category": "竞赛成绩",
            },
        ).get_json()["data"]
        self.assertTrue(achievements["items"])
        self.assertTrue(
            all(
                item["url"].startswith("/achievements#achievement-")
                for item in achievements["items"]
            )
        )

        invalid = self.client.get("/api/search?type=unknown")
        self.assertEqual(invalid.status_code, 400)
        self.assertEqual(invalid.get_json()["error"]["code"], "validation_error")

        works_only = self.client.get(
            "/api/search",
            query_string={"type": "works", "page_size": 1},
        ).get_json()["data"]
        self.assertEqual(
            {item["value"] for item in works_only["facets"]["kinds"]},
            {"works", "news", "team", "achievements"},
        )

    def _recruitment_payload(self) -> dict:
        return {
            "name": "测试报名人",
            "student_id": "20260001",
            "email": "Applicant@Example.com",
            "phone": "13800000000",
            "grade": "2026 级",
            "major": "物联网工程",
            "direction": "embedded",
            "skills": "C 语言、基础焊接",
            "motivation": "希望系统学习嵌入式开发并参与真实项目。",
        }

    def test_recruitment_public_info_application_and_progress(self) -> None:
        info = self.client.get("/api/recruitment")
        self.assertEqual(info.status_code, 200)
        data = info.get_json()["data"]
        self.assertTrue(data["title"])
        self.assertTrue(data["application"]["open"])
        self.assertTrue(data["directions"])
        self.assertTrue(data["process"])
        self.assertTrue(data["schedule"])
        self.assertTrue(data["faq"])

        invalid = self.client.post(
            "/api/recruitment/applications",
            json={"name": "", "email": "bad", "motivation": "太短"},
        )
        self.assertEqual(invalid.status_code, 400)
        fields = invalid.get_json()["error"]["fields"]
        for field in ("name", "email", "grade", "major", "direction", "motivation"):
            self.assertIn(field, fields)

        payload = self._recruitment_payload()
        created = self.client.post("/api/recruitment/applications", json=payload)
        self.assertEqual(created.status_code, 201, created.get_json())
        application = created.get_json()["data"]
        self.assertRegex(application["application_no"], r"^ITES-\d{4}-[A-F0-9]{12}$")
        self.assertEqual(application["status"], "submitted")

        with self.pool.connection() as conn:
            events = conn.execute(
                """
                SELECT status, note
                FROM recruitment_application_events
                WHERE application_id = (
                    SELECT id FROM recruitment_applications WHERE application_no = %s
                )
                ORDER BY id
                """,
                (application["application_no"],),
            ).fetchall()
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["status"], "submitted")

        progress = self.client.post(
            "/api/recruitment/progress",
            json={
                "application_no": application["application_no"].lower(),
                "email": "applicant@example.com",
            },
        )
        self.assertEqual(progress.status_code, 200, progress.get_json())
        result = progress.get_json()["data"]
        self.assertEqual(result["name"], payload["name"])
        self.assertEqual(result["status"], "submitted")
        self.assertEqual(len(result["events"]), 1)
        self.assertNotIn("actor", result["events"][0])

        wrong_email = self.client.post(
            "/api/recruitment/progress",
            json={
                "application_no": application["application_no"],
                "email": "other@example.com",
            },
        )
        self.assertEqual(wrong_email.status_code, 404)
        self.assertEqual(wrong_email.get_json()["error"]["code"], "not_found")

    def test_recruitment_honeypot_closed_state_and_rate_limit(self) -> None:
        payload = self._recruitment_payload()
        honeypot = self.client.post(
            "/api/recruitment/applications",
            json={**payload, "website": "https://spam.example"},
        )
        self.assertEqual(honeypot.status_code, 201)
        self.assertIsNone(honeypot.get_json()["data"]["application_no"])

        with self.pool.connection() as conn:
            conn.execute(
                """
                UPDATE pages
                SET data = jsonb_set(data, '{application,open}', 'false'::jsonb)
                WHERE key = 'recruitment'
                """
            )
        try:
            closed = self.client.post("/api/recruitment/applications", json=payload)
            self.assertEqual(closed.status_code, 409)
            self.assertEqual(closed.get_json()["error"]["code"], "applications_closed")
        finally:
            with self.pool.connection() as conn:
                conn.execute(
                    """
                    UPDATE pages
                    SET data = jsonb_set(data, '{application,open}', 'true'::jsonb)
                    WHERE key = 'recruitment'
                    """
                )

        for _ in range(3):
            accepted = self.client.post(
                "/api/recruitment/applications",
                json={**payload, "website": "spam"},
            )
            self.assertEqual(accepted.status_code, 201)
        limited = self.client.post(
            "/api/recruitment/applications",
            json={**payload, "website": "spam"},
        )
        self.assertEqual(limited.status_code, 429)
        self.assertEqual(limited.get_json()["error"]["code"], "rate_limited")

    def test_recruitment_rejects_submission_without_configured_directions(self) -> None:
        with self.pool.connection() as conn:
            original_directions = conn.execute(
                "SELECT data->'directions' AS directions FROM pages WHERE key = 'recruitment'"
            ).fetchone()["directions"]
            conn.execute(
                """
                UPDATE pages
                SET data = jsonb_set(data, '{directions}', '[]'::jsonb)
                WHERE key = 'recruitment'
                """
            )
        try:
            response = self.client.post(
                "/api/recruitment/applications",
                json=self._recruitment_payload(),
            )
            self.assertEqual(response.status_code, 400)
            self.assertIn("direction", response.get_json()["error"]["fields"])
        finally:
            with self.pool.connection() as conn:
                conn.execute(
                    """
                    UPDATE pages
                    SET data = jsonb_set(data, '{directions}', %s)
                    WHERE key = 'recruitment'
                    """,
                    (Jsonb(original_directions),),
                )

    def test_recruitment_admin_workflow_and_preview(self) -> None:
        payload = self._recruitment_payload()
        created = self.client.post("/api/recruitment/applications", json=payload)
        self.assertEqual(created.status_code, 201, created.get_json())
        application_no = created.get_json()["data"]["application_no"]
        with self.pool.connection() as conn:
            application_id = int(
                conn.execute(
                    "SELECT id FROM recruitment_applications WHERE application_no = %s",
                    (application_no,),
                ).fetchone()["id"]
            )

        admin_id = uuid.uuid4()
        handle = f"recruit-{admin_id.hex[:12]}"
        token = f"session-{uuid.uuid4().hex}"
        csrf = f"csrf-{uuid.uuid4().hex}"
        with self.pool.connection() as conn:
            conn.execute(
                """
                INSERT INTO admins (id, handle, display_name, role)
                VALUES (%s, %s, 'Recruitment Tester', 'owner')
                """,
                (admin_id, handle),
            )
            conn.execute(
                """
                INSERT INTO admin_sessions (
                    admin_id, token_hash, csrf_token, idle_expires_at, absolute_expires_at
                )
                VALUES (
                    %s, %s, %s, now() + interval '10 minutes', now() + interval '1 hour'
                )
                """,
                (admin_id, auth.hash_token(token), csrf),
            )
        self.client.set_cookie("admin_session", token)
        try:
            listing = self.client.get(
                "/api/admin/recruitment/applications",
                query_string={"status": "submitted", "q": application_no},
            )
            self.assertEqual(listing.status_code, 200, listing.get_json())
            list_data = listing.get_json()["data"]
            self.assertEqual(list_data["total"], 1)
            self.assertEqual(list_data["items"][0]["application_no"], application_no)

            detail = self.client.get(f"/api/admin/recruitment/applications/{application_id}")
            self.assertEqual(detail.status_code, 200)
            self.assertEqual(detail.get_json()["data"]["events"][0]["status"], "submitted")

            updated = self.client.patch(
                f"/api/admin/recruitment/applications/{application_id}",
                json={"status": "reviewing", "note": "材料已收齐，进入初审。"},
                headers={"X-CSRF-Token": csrf},
            )
            self.assertEqual(updated.status_code, 200, updated.get_json())
            updated_data = updated.get_json()["data"]
            self.assertEqual(updated_data["status"], "reviewing")
            self.assertEqual(updated_data["status_note"], "材料已收齐，进入初审。")
            self.assertEqual(
                [event["status"] for event in updated_data["events"]],
                ["submitted", "reviewing"],
            )
            self.assertIsNone(updated_data["events"][0]["actor"])
            self.assertEqual(updated_data["events"][1]["actor"], handle)

            progress = self.client.post(
                "/api/recruitment/progress",
                json={
                    "application_no": application_no,
                    "email": payload["email"],
                },
            ).get_json()["data"]
            self.assertEqual(progress["status"], "reviewing")
            self.assertEqual(progress["status_note"], "材料已收齐，进入初审。")
            self.assertEqual(len(progress["events"]), 2)
            self.assertTrue(all("actor" not in event for event in progress["events"]))

            page = self.client.get("/api/admin/pages/recruitment")
            self.assertEqual(page.status_code, 200, page.get_json())
            original_page = page.get_json()["data"]
            draft_data = copy.deepcopy(original_page["data"])
            draft_data["title"] = f"{draft_data['title']}（草稿预览测试）"
            saved_draft = self.client.put(
                "/api/admin/pages/recruitment",
                json={
                    "data": draft_data,
                    "version": original_page["version"],
                    "action": "draft",
                },
                headers={"X-CSRF-Token": csrf},
            )
            self.assertEqual(saved_draft.status_code, 200, saved_draft.get_json())
            saved_page = saved_draft.get_json()["data"]
            self.assertTrue(saved_page["has_draft"])
            try:
                preview = self.client.post(
                    "/api/admin/preview-token",
                    json={"kind": "pages", "key": "recruitment"},
                    headers={"X-CSRF-Token": csrf},
                )
                self.assertEqual(preview.status_code, 200, preview.get_json())
                preview_url = preview.get_json()["data"]["url"]
                self.assertIn("/join?preview=", preview_url)
                preview_token = parse_qs(urlsplit(preview_url).query)["preview"][0]
                preview_data = self.client.get(f"/api/preview/{quote(preview_token, safe='')}")
                self.assertEqual(preview_data.status_code, 200)
                preview_payload = preview_data.get_json()["data"]
                self.assertEqual(preview_payload["key"], "recruitment")
                self.assertEqual(preview_payload["data"]["title"], draft_data["title"])

                public_info = self.client.get("/api/recruitment").get_json()["data"]
                self.assertEqual(public_info["title"], original_page["data"]["title"])
            finally:
                current = self.client.get("/api/admin/pages/recruitment").get_json()["data"]
                if current["has_draft"]:
                    discarded = self.client.delete(
                        "/api/admin/pages/recruitment/draft",
                        json={"version": current["version"]},
                        headers={"X-CSRF-Token": csrf},
                    )
                    self.assertEqual(discarded.status_code, 200, discarded.get_json())
        finally:
            with self.pool.connection() as conn:
                conn.execute("DELETE FROM admins WHERE id = %s", (admin_id,))


if __name__ == "__main__":
    unittest.main()
