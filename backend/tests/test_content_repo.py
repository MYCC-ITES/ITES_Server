from __future__ import annotations

import copy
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
            repo.rebuild_search_index(conn)

    def _work_payload(self, slug: str, *, status: str = "published") -> dict:
        return {
            "slug": slug,
            "title": "测试作品",
            "summary": "用于验证内容 CRUD 的测试作品。",
            "year": "2026",
            "featured": False,
            "cover": "grid",
            "gallery": [],
            "plan": {},
            "plans": [],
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
        repo.create_news(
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
        repo.create_team(
            {
                "slug": member_slug,
                "name": "测试成员",
                "role": "测试角色",
                "grade": "2026 级",
                "initials": "CS",
                "accent": "purple",
                "bio": "测试简介",
                "body": [
                    {
                        "heading": "个人简介",
                        "paragraphs": ["测试富文本正文"],
                        "bullets": [],
                    }
                ],
                "skills": ["测试"],
                "project_slugs": [],
                "status": "published",
                "sort_order": 99,
            },
            None,
        )
        self.assertIn(news_slug, [item["slug"] for item in repo.news_payload()["items"]])
        self.assertIn(member_slug, [item["slug"] for item in repo.team_payload()])
        self.assertEqual(
            repo.team_detail(member_slug)["body"][0]["paragraphs"],
            ["测试富文本正文"],
        )

    def test_page_update_and_public_payload(self) -> None:
        page = repo.admin_page("about")
        if page is None:
            self.skipTest("about 页面未初始化")
        original = copy.deepcopy(page["data"])
        updated = copy.deepcopy(original)
        updated["title"] = "页面编辑测试标题"
        updated["__test_marker"] = "keep-me"
        try:
            saved = repo.update_page("about", updated, page["version"], None)
            self.assertIsNotNone(saved)
            self.assertEqual(saved["data"]["title"], "页面编辑测试标题")
            self.assertEqual(saved["data"]["__test_marker"], "keep-me")
            self.assertEqual(repo.about_payload()["title"], "页面编辑测试标题")
        finally:
            current = repo.admin_page("about")
            if current is not None:
                repo.update_page("about", original, current["version"], None)

    def test_page_draft_is_not_public_until_publish(self) -> None:
        page = repo.admin_page("about")
        if page is None:
            self.skipTest("about 页面未初始化")
        original = copy.deepcopy(page["data"])
        draft = copy.deepcopy(original)
        draft["title"] = "页面草稿测试标题"
        try:
            saved = repo.save_page_draft("about", draft, page["version"], None)
            self.assertIsNotNone(saved)
            self.assertTrue(saved["has_draft"])
            self.assertEqual(saved["updated_at"], page["updated_at"])
            self.assertEqual(repo.about_payload()["title"], original["title"])
            self.assertEqual(repo.preview_page("about")["title"], "页面草稿测试标题")

            discarded = repo.discard_page_draft("about", saved["version"], None)
            self.assertIsNotNone(discarded)
            self.assertFalse(discarded["has_draft"])
            self.assertEqual(discarded["updated_at"], page["updated_at"])
            self.assertEqual(repo.preview_page("about")["title"], original["title"])

            saved_again = repo.save_page_draft("about", draft, discarded["version"], None)
            published = repo.publish_page("about", draft, saved_again["version"], None)
            self.assertIsNotNone(published)
            self.assertFalse(published["has_draft"])
            self.assertNotEqual(published["updated_at"], page["updated_at"])
            self.assertEqual(repo.about_payload()["title"], "页面草稿测试标题")
        finally:
            current = repo.admin_page("about")
            if current is not None:
                repo.update_page("about", original, current["version"], None)

    def test_search_index_tracks_content_mutations(self) -> None:
        marker = "检索同步标记"

        work_payload = self._work_payload("test-content-repo-search-work", status="draft")
        work_payload.update(
            title=f"{marker}初版",
            summary="用于验证搜索索引同步的作品。",
            tags=["同步标签"],
            year="2027",
        )
        work = repo.create_work(work_payload, None)
        self.assertNotIn(
            work_payload["title"],
            [item["title"] for item in repo.search_documents(query=marker)["items"]],
        )

        published = repo.publish_work(work["id"], work_payload, work["version"], None)
        self.assertIsNotNone(published)
        assert published is not None
        work_results = repo.search_documents(
            query=marker,
            kind="works",
            tag="同步标签",
            year="2027",
        )
        self.assertEqual(work_results["total"], 1)
        self.assertEqual(work_results["items"][0]["title"], work_payload["title"])
        self.assertEqual(work_results["items"][0]["url"], "/works/test-content-repo-search-work")

        updated_payload = {
            **work_payload,
            "title": f"{marker}更新版",
            "status": "published",
            "body": [{"heading": "更新", "paragraphs": ["增量同步内容"]}],
        }
        updated = repo.update_work(work["id"], updated_payload, published["version"], None)
        self.assertIsNotNone(updated)
        assert updated is not None
        self.assertEqual(
            repo.search_documents(query="增量同步内容", kind="works")["items"][0]["title"],
            updated_payload["title"],
        )

        archived = repo.archive_work(work["id"], updated["version"], None)
        self.assertIsNotNone(archived)
        assert archived is not None
        self.assertEqual(
            repo.search_documents(query=marker, kind="works")["total"],
            0,
        )
        self.assertTrue(repo.delete_work(work["id"], archived["version"], None))
        self.assertEqual(
            repo.search_documents(query=marker, kind="works")["total"],
            0,
        )

        news_payload = {
            "slug": "test-content-repo-search-news",
            "title": f"{marker}消息",
            "date": "2027-02-08",
            "category": "同步分类",
            "summary": "用于验证消息搜索索引同步。",
            "featured": False,
            "accent": "pink",
            "image": "",
            "image_alt": "",
            "image_caption": "",
            "body": [{"heading": "正文", "paragraphs": ["消息索引刷新内容"]}],
            "status": "published",
            "sort_order": 99,
        }
        news = repo.create_news(news_payload, None)
        news_results = repo.search_documents(
            query=marker,
            kind="news",
            year="2027",
            category="同步分类",
        )
        self.assertEqual(news_results["total"], 1)
        self.assertEqual(news_results["items"][0]["url"], "/news/test-content-repo-search-news")
        archived_news = repo.archive_news(news["id"], news["version"], None)
        self.assertIsNotNone(archived_news)
        self.assertEqual(
            repo.search_documents(query=marker, kind="news")["total"],
            0,
        )

        team_payload = {
            "slug": "test-content-repo-search-member",
            "name": f"{marker}成员",
            "role": "搜索测试",
            "grade": "2027 级",
            "initials": "SS",
            "accent": "teal",
            "bio": "用于验证成员搜索索引同步。",
            "body": [{"heading": "简介", "paragraphs": ["成员索引刷新内容"]}],
            "skills": ["同步标签"],
            "project_slugs": [],
            "status": "published",
            "sort_order": 99,
        }
        member = repo.create_team(team_payload, None)
        member_results = repo.search_documents(
            query=marker,
            kind="team",
            tag="同步标签",
            year="2027",
        )
        self.assertEqual(member_results["total"], 1)
        self.assertEqual(member_results["items"][0]["url"], "/team/test-content-repo-search-member")
        self.assertTrue(repo.delete_team(member["id"], member["version"], None))
        self.assertEqual(
            repo.search_documents(query=marker, kind="team")["total"],
            0,
        )

        page = repo.admin_page("achievements")
        if page is None:
            self.skipTest("achievements 页面未初始化")
        original = copy.deepcopy(page["data"])
        updated_page = copy.deepcopy(original)
        updated_page["items"].append(
            {
                "year": "2027",
                "accent": "pink",
                "title": f"{marker}成绩",
                "award": "测试奖项",
                "detail": "用于验证结构化页面搜索索引同步。",
            }
        )
        try:
            saved = repo.update_page(
                "achievements",
                updated_page,
                page["version"],
                None,
            )
            self.assertIsNotNone(saved)
            achievement_results = repo.search_documents(
                query=marker,
                kind="achievements",
                year="2027",
                category="竞赛成绩",
            )
            self.assertEqual(achievement_results["total"], 1)
            self.assertEqual(
                achievement_results["items"][0]["url"],
                f"/achievements#achievement-{len(updated_page['items'])}",
            )
        finally:
            current = repo.admin_page("achievements")
            if current is not None:
                repo.update_page("achievements", original, current["version"], None)

    def test_search_mutation_updates_only_affected_document(self) -> None:
        first_payload = self._work_payload("test-content-repo-index-one")
        second_payload = self._work_payload("test-content-repo-index-two")
        first = repo.create_work(first_payload, None)
        second = repo.create_work(second_payload, None)

        with self.pool.connection() as conn:
            before = {
                int(row["ref_id"]): str(row["xmin"])
                for row in conn.execute(
                    """
                    SELECT ref_id, xmin
                    FROM search_documents
                    WHERE kind = 'works' AND ref_id IN (%s, %s)
                    """,
                    (first["id"], second["id"]),
                ).fetchall()
            }

        repo.update_work(
            first["id"],
            {**first_payload, "title": "仅更新第一个搜索文档"},
            first["version"],
            None,
        )

        with self.pool.connection() as conn:
            after = {
                int(row["ref_id"]): str(row["xmin"])
                for row in conn.execute(
                    """
                    SELECT ref_id, xmin
                    FROM search_documents
                    WHERE kind = 'works' AND ref_id IN (%s, %s)
                    """,
                    (first["id"], second["id"]),
                ).fetchall()
            }

        self.assertNotEqual(after[first["id"]], before[first["id"]])
        self.assertEqual(after[second["id"]], before[second["id"]])
