from __future__ import annotations

import os
import unittest

from backend import content_repo as repo
from backend import create_app


class ContentRepositoryTestCase(unittest.TestCase):
    def setUp(self) -> None:
        dsn = os.environ.get("TEST_DATABASE_URL", "")
        if not dsn:
            self.skipTest("TEST_DATABASE_URL 未设置")
        self.app = create_app({"TESTING": True, "DATABASE_URL": dsn, "AUTO_MIGRATE": True})
        self.pool = self.app.extensions["ites_db_pool"]
        self.ctx = self.app.app_context()
        self.ctx.push()
        self._cleanup()

    def tearDown(self) -> None:
        # 先结束应用上下文，让请求连接 rollback/归还连接池，再清理数据。
        self.ctx.pop()
        self._cleanup()
        self.pool.close()

    def _cleanup(self) -> None:
        with self.pool.connection() as conn:
            conn.execute("DELETE FROM works WHERE slug LIKE 'test-content-repo-%'")
            conn.execute("DELETE FROM news WHERE slug LIKE 'test-content-repo-%'")
            conn.execute("DELETE FROM team_members WHERE slug LIKE 'test-content-repo-%'")

    def _work_payload(self, slug: str, *, status: str = "published") -> dict:
        return {
            "slug": slug,
            "title": "测试作品",
            "summary": "用于验证内容 CRUD 的测试作品。",
            "year": "2026",
            "featured": False,
            "cover": "grid",
            "accent": "teal",
            "body": [{"heading": "背景", "paragraphs": ["测试内容"]}],
            "meta": [],
            "results": ["测试结果"],
            "tags": ["测试标签"],
            "status": status,
            "sort_order": 99,
        }

    def test_work_crud_and_public_visibility(self) -> None:
        slug = "test-content-repo-work"
        created = repo.create_work(self._work_payload(slug), None)
        self.assertEqual(created["slug"], slug)
        self.assertEqual(created["version"], 1)
        self.assertIn(slug, [item["slug"] for item in repo.works_payload()["items"]])

        updated_payload = self._work_payload(slug)
        updated_payload["title"] = "测试作品（已更新）"
        updated = repo.update_work(created["id"], updated_payload, 1, None)
        self.assertIsNotNone(updated)
        self.assertEqual(updated["version"], 2)
        self.assertEqual(updated["title"], "测试作品（已更新）")

        self.assertIsNone(repo.update_work(created["id"], updated_payload, 1, None))
        self.assertTrue(repo.delete_work(created["id"], 2, None))
        self.assertNotIn(slug, [item["slug"] for item in repo.works_payload()["items"]])
        self.assertIsNone(repo.work_detail(slug))

    def test_news_and_team_crud(self) -> None:
        news_slug = "test-content-repo-news"
        member_slug = "test-content-repo-member"
        news = repo.create_news(
            {
                "slug": news_slug,
                "title": "测试消息",
                "date": "2026-10-30",
                "category": "测试",
                "summary": "测试消息摘要。",
                "featured": False,
                "accent": "pink",
                "image": "",
                "image_alt": "",
                "image_caption": "",
                "body": [],
                "status": "published",
                "sort_order": 99,
            },
            None,
        )
        member = repo.create_team(
            {
                "slug": member_slug,
                "name": "测试成员",
                "role": "测试角色",
                "grade": "2026 级",
                "initials": "CS",
                "accent": "purple",
                "bio": "测试简介",
                "skills": ["测试"],
                "project_slugs": [],
                "status": "published",
                "sort_order": 99,
            },
            None,
        )
        self.assertIn(news_slug, [item["slug"] for item in repo.news_payload()["items"]])
        self.assertIn(member_slug, [item["slug"] for item in repo.team_payload()])
