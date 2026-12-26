"""Database-backed content reads and admin writes."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any

from psycopg import sql
from psycopg.types.json import Jsonb

from . import content, db, media

HERO_PAGE_KEYS = ("home", "news", "works", "about", "team")
DEFAULT_HERO_MASK_WIDTH = 68
DEFAULT_HERO_ZOOM = 116

# 固定列清单：查询中只通过 psycopg.sql.SQL() 组合，绝不接收用户输入。
WORK_COLUMNS = """
    w.id, w.slug, w.title, w.summary, w.year, w.featured, w.cover, w.cover_image,
    w.gallery, w.plan, w.plans, w.accent, w.body, w.meta, w.results, w.status,
    w.sort_order, w.version,
    w.published_at, w.deleted_at, w.created_at, w.updated_at,
    COALESCE((
        SELECT array_agg(t.name::text ORDER BY t.name)
        FROM work_tags wt
        JOIN tags t ON t.id = wt.tag_id
        WHERE wt.work_id = w.id
    ), '{}') AS tags
"""

NEWS_COLUMNS = """
    n.id, n.slug, n.title, n.date, n.category, n.summary, n.featured, n.accent,
    n.image, n.image_alt, n.image_caption, n.body, n.status, n.sort_order,
    n.version, n.published_at, n.deleted_at, n.created_at, n.updated_at
"""

TEAM_COLUMNS = """
    m.id, m.slug, m.name, m.role, m.grade, m.initials, m.avatar_url, m.accent, m.bio,
    m.skills, m.status, m.sort_order, m.version, m.deleted_at,
    m.created_at, m.updated_at,
    COALESCE((
        SELECT array_agg(w.slug ORDER BY w.sort_order)
        FROM member_projects mp
        JOIN works w ON w.id = mp.work_id
        WHERE mp.member_id = m.id AND w.deleted_at IS NULL
    ), '{}') AS project_slugs
"""

WORK_ADMIN_COLUMNS = WORK_COLUMNS + ", w.draft_data, w.draft_updated_at"
NEWS_ADMIN_COLUMNS = NEWS_COLUMNS + ", n.draft_data, n.draft_updated_at"
TEAM_ADMIN_COLUMNS = TEAM_COLUMNS + ", m.draft_data, m.draft_updated_at"


def _select_sql(columns: str, tail: str) -> sql.Composed:
    """组合固定列清单与静态查询尾部，不接受任何用户输入。"""
    return sql.Composed([sql.SQL("SELECT "), sql.SQL(columns), sql.SQL(tail)])


def _iso(value: Any) -> Any:
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    return value


def _work_row(row) -> dict[str, Any]:
    legacy_plan = row["plan"] if isinstance(row["plan"], dict) else {}
    plans = (
        [entry for entry in row["plans"] if isinstance(entry, dict)]
        if isinstance(row["plans"], list)
        else []
    )
    if not plans and legacy_plan:
        plans = [legacy_plan]
    return {
        "id": row["id"],
        "slug": row["slug"],
        "title": row["title"],
        "summary": row["summary"],
        "tags": list(row["tags"] or []),
        "year": row["year"],
        "featured": bool(row["featured"]),
        "cover": row["cover"],
        "cover_image": row["cover_image"] or "",
        "gallery": row["gallery"] if isinstance(row["gallery"], list) else [],
        "plan": plans[0] if plans else legacy_plan,
        "plans": plans,
        "accent": row["accent"],
        "body": row["body"],
        "meta": row["meta"],
        "results": row["results"],
        "status": row["status"],
        "sort_order": row["sort_order"],
        "version": row["version"],
        "published_at": _iso(row["published_at"]),
        "deleted_at": _iso(row["deleted_at"]),
        "created_at": _iso(row["created_at"]),
        "updated_at": _iso(row["updated_at"]),
    }


def _news_row(row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "slug": row["slug"],
        "title": row["title"],
        "date": _iso(row["date"]),
        "category": row["category"],
        "summary": row["summary"],
        "featured": bool(row["featured"]),
        "accent": row["accent"],
        "image": row["image"] or "",
        "image_alt": row["image_alt"] or "",
        "image_caption": row["image_caption"] or "",
        "body": row["body"],
        "status": row["status"],
        "sort_order": row["sort_order"],
        "version": row["version"],
        "published_at": _iso(row["published_at"]),
        "deleted_at": _iso(row["deleted_at"]),
        "created_at": _iso(row["created_at"]),
        "updated_at": _iso(row["updated_at"]),
    }


def _team_row(row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "slug": row["slug"],
        "name": row["name"],
        "role": row["role"],
        "grade": row["grade"],
        "initials": row["initials"],
        "avatar_url": row["avatar_url"] or "",
        "accent": row["accent"],
        "bio": row["bio"],
        "skills": list(row["skills"] or []),
        "project_slugs": list(row["project_slugs"] or []),
        "status": row["status"],
        "sort_order": row["sort_order"],
        "version": row["version"],
        "deleted_at": _iso(row["deleted_at"]),
        "created_at": _iso(row["created_at"]),
        "updated_at": _iso(row["updated_at"]),
    }


def _with_draft(base: dict[str, Any], row) -> dict[str, Any]:
    """Overlay an unpublished working copy while keeping the public status."""
    draft = row.get("draft_data")
    if isinstance(draft, dict):
        result = {**base, **draft}
    else:
        result = dict(base)
    result["status"] = base["status"]
    result["has_draft"] = draft is not None
    result["draft_data"] = draft
    result["draft_updated_at"] = _iso(row.get("draft_updated_at"))
    return result


def _work_admin_row(row) -> dict[str, Any]:
    return _with_draft(_work_row(row), row)


def _news_admin_row(row) -> dict[str, Any]:
    return _with_draft(_news_row(row), row)


def _team_admin_row(row) -> dict[str, Any]:
    return _with_draft(_team_row(row), row)


def _attach_srcsets(
    items: list[dict[str, Any]],
    url_field: str,
    srcset_field: str,
) -> list[dict[str, Any]]:
    mapping = media.srcset_map(db.get_db(), [item.get(url_field) for item in items])
    for item in items:
        item[srcset_field] = mapping.get(item.get(url_field), "")
    return items


def _srcset_for(url: str) -> str:
    if not url:
        return ""
    return media.srcset_map(db.get_db(), [url]).get(url, "")


def _gallery_with_srcsets(gallery: Any) -> list[dict[str, Any]]:
    if not isinstance(gallery, list):
        return []
    items: list[dict[str, Any]] = []
    for entry in gallery:
        if not isinstance(entry, dict):
            continue
        url = str(entry.get("url") or "").strip()
        if not url:
            continue
        items.append(
            {
                "url": url,
                "alt": str(entry.get("alt") or "").strip(),
                "caption": str(entry.get("caption") or "").strip(),
                "srcset": "",
            }
        )
    mapping = media.srcset_map(db.get_db(), [item["url"] for item in items])
    for item in items:
        item["srcset"] = mapping.get(item["url"], "")
    return items


def _public_plan(plan: Any) -> dict[str, Any]:
    if not isinstance(plan, dict):
        return {}
    url = str(plan.get("url") or "").strip()
    filename = str(plan.get("filename") or "").strip()
    if not url or not filename:
        return {}
    return {
        "title": str(plan.get("title") or "项目计划书").strip(),
        "description": str(plan.get("description") or "").strip(),
        "url": url,
        "filename": filename,
        "original_name": str(plan.get("original_name") or filename).strip(),
        "mime": "application/pdf",
        "bytes": max(0, int(plan.get("bytes") or 0)),
        "download_url": f"/api/work-files/{filename}",
    }


def _public_plans(plans: Any) -> list[dict[str, Any]]:
    if not isinstance(plans, list):
        return []
    result = [_public_plan(entry) for entry in plans]
    return [entry for entry in result if entry]


def work_summary(work: dict[str, Any]) -> dict[str, Any]:
    return {
        "slug": work["slug"],
        "title": work["title"],
        "summary": work["summary"],
        "tags": work["tags"],
        "year": work["year"],
        "cover": work["cover"],
        "cover_image": work.get("cover_image", ""),
        "cover_image_srcset": work.get("cover_image_srcset", ""),
        "accent": work["accent"],
        "featured": work.get("featured", False),
    }


def news_summary(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "slug": item["slug"],
        "title": item["title"],
        "date": item["date"],
        "category": item["category"],
        "summary": item["summary"],
        "accent": item["accent"],
        "featured": item.get("featured", False),
        "image": item.get("image", ""),
        "image_srcset": item.get("image_srcset", ""),
    }


def team_summary(member: dict[str, Any]) -> dict[str, Any]:
    return {
        "slug": member["slug"],
        "name": member["name"],
        "role": member["role"],
        "grade": member["grade"],
        "initials": member["initials"],
        "avatar_url": member.get("avatar_url", ""),
        "avatar_srcset": member.get("avatar_srcset", ""),
        "accent": member["accent"],
        "skills": member["skills"][:3],
    }


def _page(key: str) -> dict[str, Any] | None:
    row = db.get_db().execute("SELECT data FROM pages WHERE key = %s", (key,)).fetchone()
    return row["data"] if row else None


def site_payload() -> dict[str, Any]:
    return {**content.site_payload(), **(_page("site") or {})}


def about_payload() -> dict[str, Any]:
    return _page("about") or content.ABOUT


def achievements_payload() -> dict[str, Any]:
    return _page("achievements") or content.ACHIEVEMENTS


def _published_works() -> list[dict[str, Any]]:
    rows = (
        db.get_db()
        .execute(
            _select_sql(
                WORK_COLUMNS,
                """
        FROM works w
        WHERE w.status = 'published' AND w.deleted_at IS NULL
        ORDER BY w.sort_order, w.id
        """,
            )
        )
        .fetchall()
    )
    return _attach_srcsets(
        [_work_row(row) for row in rows],
        "cover_image",
        "cover_image_srcset",
    )


def works_payload(tag: str | None = None) -> dict[str, Any]:
    works = _published_works()
    if tag:
        works = [work for work in works if tag in work["tags"]]
    all_tags = sorted({name for work in _published_works() for name in work["tags"]})
    return {"items": [work_summary(work) for work in works], "tags": all_tags}


def work_detail(slug: str) -> dict[str, Any] | None:
    works = _published_works()
    current = next((work for work in works if work["slug"] == slug), None)
    if current is None:
        return None
    scored = []
    for other in works:
        if other["slug"] == slug:
            continue
        score = len(set(other["tags"]) & set(current["tags"]))
        scored.append((score, other))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    related = [work_summary(other) for _, other in scored[:2]]
    plans = _public_plans(current.get("plans", []))
    return {
        "slug": current["slug"],
        "title": current["title"],
        "summary": current["summary"],
        "tags": current["tags"],
        "year": current["year"],
        "featured": current["featured"],
        "cover": current["cover"],
        "cover_image": current.get("cover_image", ""),
        "cover_image_srcset": current.get("cover_image_srcset", ""),
        "gallery": _gallery_with_srcsets(current.get("gallery", [])),
        "plan": plans[0] if plans else {},
        "plans": plans,
        "accent": current["accent"],
        "meta": current["meta"],
        "body": current["body"],
        "results": current["results"],
        "related": related,
    }


def _published_news() -> list[dict[str, Any]]:
    rows = (
        db.get_db()
        .execute(
            _select_sql(
                NEWS_COLUMNS,
                """
        FROM news n
        WHERE n.status = 'published' AND n.deleted_at IS NULL
        ORDER BY n.sort_order, n.date DESC, n.id
        """,
            )
        )
        .fetchall()
    )
    return _attach_srcsets(
        [_news_row(row) for row in rows],
        "image",
        "image_srcset",
    )


def news_payload(category: str | None = None) -> dict[str, Any]:
    items = _published_news()
    if category:
        items = [item for item in items if item["category"] == category]
    categories = sorted({item["category"] for item in _published_news()})
    return {"items": [news_summary(item) for item in items], "categories": categories}


def news_detail(slug: str) -> dict[str, Any] | None:
    items = _published_news()
    current = next((item for item in items if item["slug"] == slug), None)
    if current is None:
        return None
    related = [
        news_summary(other)
        for other in items
        if other["slug"] != slug and other["category"] == current["category"]
    ]
    if len(related) < 2:
        related += [
            news_summary(other)
            for other in items
            if other["slug"] != slug and other["category"] != current["category"]
        ]
    return {
        "slug": current["slug"],
        "title": current["title"],
        "date": current["date"],
        "category": current["category"],
        "summary": current["summary"],
        "featured": current["featured"],
        "accent": current["accent"],
        "image": current["image"],
        "image_srcset": current.get("image_srcset", ""),
        "image_alt": current["image_alt"],
        "image_caption": current["image_caption"],
        "body": current["body"],
        "related": related[:2],
    }


def _published_team() -> list[dict[str, Any]]:
    rows = (
        db.get_db()
        .execute(
            _select_sql(
                TEAM_COLUMNS,
                """
        FROM team_members m
        WHERE m.status = 'published' AND m.deleted_at IS NULL
        ORDER BY
            CASE
                WHEN m.role LIKE '指导教师%' THEN 0
                WHEN m.role LIKE '社团负责人%' THEN 1
                WHEN m.role LIKE '历届负责人%' THEN 2
                WHEN m.role LIKE '核心成员%' THEN 3
                ELSE 4
            END,
            m.sort_order,
            m.id
        """,
            )
        )
        .fetchall()
    )
    return _attach_srcsets(
        [_team_row(row) for row in rows],
        "avatar_url",
        "avatar_srcset",
    )


def team_payload() -> list[dict[str, Any]]:
    return [team_summary(member) for member in _published_team()]


def _team_detail_from(item: dict[str, Any], works: dict[str, dict[str, Any]]) -> dict[str, Any]:
    projects = [work_summary(works[name]) for name in item["project_slugs"] if name in works]
    return {
        "slug": item["slug"],
        "name": item["name"],
        "role": item["role"],
        "grade": item["grade"],
        "initials": item["initials"],
        "avatar_url": item.get("avatar_url", ""),
        "avatar_srcset": item.get("avatar_srcset") or _srcset_for(item.get("avatar_url", "")),
        "accent": item["accent"],
        "bio": item["bio"],
        "skills": item["skills"],
        "projects": projects,
    }


def team_detail(slug: str) -> dict[str, Any] | None:
    members = _published_team()
    current = next((member for member in members if member["slug"] == slug), None)
    if current is None:
        return None
    works = {work["slug"]: work for work in _published_works()}
    return _team_detail_from(current, works)


def _work_detail_from(item: dict[str, Any]) -> dict[str, Any]:
    works = _published_works()
    scored = []
    for other in works:
        if other["slug"] == item["slug"]:
            continue
        score = len(set(other["tags"]) & set(item["tags"]))
        scored.append((score, other))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    plans = _public_plans(item.get("plans", []))
    return {
        "slug": item["slug"],
        "title": item["title"],
        "summary": item["summary"],
        "tags": item["tags"],
        "year": item["year"],
        "featured": item["featured"],
        "cover": item["cover"],
        "cover_image": item.get("cover_image", ""),
        "cover_image_srcset": item.get("cover_image_srcset")
        or _srcset_for(item.get("cover_image", "")),
        "gallery": _gallery_with_srcsets(item.get("gallery", [])),
        "plan": plans[0] if plans else {},
        "plans": plans,
        "accent": item["accent"],
        "meta": item["meta"],
        "body": item["body"],
        "results": item["results"],
        "related": [work_summary(other) for _, other in scored[:2]],
    }


def _news_detail_from(item: dict[str, Any]) -> dict[str, Any]:
    items = _published_news()
    related = [
        news_summary(other)
        for other in items
        if other["slug"] != item["slug"] and other["category"] == item["category"]
    ]
    if len(related) < 2:
        related += [
            news_summary(other)
            for other in items
            if other["slug"] != item["slug"] and other["category"] != item["category"]
        ]
    return {
        "slug": item["slug"],
        "title": item["title"],
        "date": item["date"],
        "category": item["category"],
        "summary": item["summary"],
        "featured": item["featured"],
        "accent": item["accent"],
        "image": item["image"],
        "image_srcset": item.get("image_srcset") or _srcset_for(item["image"]),
        "image_alt": item["image_alt"],
        "image_caption": item["image_caption"],
        "body": item["body"],
        "related": related[:2],
    }


def preview_payload(kind: str, content_id: int) -> dict[str, Any] | None:
    """Return a draft/published item for a signed admin preview link."""
    if kind == "works":
        item = admin_work(content_id)
        if item is None or item["deleted_at"]:
            return None
        return _work_detail_from(item)
    if kind == "news":
        item = admin_news_item(content_id)
        if item is None or item["deleted_at"]:
            return None
        return _news_detail_from(item)
    if kind == "team":
        item = admin_team_member(content_id)
        if item is None or item["deleted_at"]:
            return None
        works = {work["slug"]: work for work in _published_works()}
        return _team_detail_from(item, works)
    return None


def home_payload() -> dict[str, Any]:
    home = _page("home") or {}
    works = _published_works()
    news = _published_news()
    team = _published_team()
    achievements = _page("achievements") or content.ACHIEVEMENTS
    return {
        "hero": home.get("hero", content.HERO),
        "chips": home.get("chips", content.INFO_CHIPS),
        "features": home.get("features", content.FEATURES),
        "works": [work_summary(work) for work in works if work["featured"]][:3],
        "news": [news_summary(item) for item in news[:3]],
        "team": [team_summary(member) for member in team[:4]],
        "achievements": achievements.get("stats", []),
        "cta": home.get("cta", content.ABOUT["cta"]),
    }


# ---------- admin reads/writes ----------


def _work_by_id(conn, work_id: int) -> dict[str, Any] | None:
    row = conn.execute(
        _select_sql(WORK_ADMIN_COLUMNS, " FROM works w WHERE w.id = %s"),
        (work_id,),
    ).fetchone()
    return _work_admin_row(row) if row else None


def admin_works() -> list[dict[str, Any]]:
    rows = (
        db.get_db()
        .execute(
            _select_sql(
                WORK_ADMIN_COLUMNS,
                """
        FROM works w
        WHERE w.deleted_at IS NULL
        ORDER BY w.sort_order, w.id
        """,
            )
        )
        .fetchall()
    )
    return [_work_admin_row(row) for row in rows]


def admin_work(work_id: int) -> dict[str, Any] | None:
    row = (
        db.get_db()
        .execute(
            _select_sql(
                WORK_ADMIN_COLUMNS,
                " FROM works w WHERE w.id = %s AND w.deleted_at IS NULL",
            ),
            (work_id,),
        )
        .fetchone()
    )
    return _work_admin_row(row) if row else None


def _set_work_tags(conn, work_id: int, tags: list[str]) -> None:
    conn.execute("DELETE FROM work_tags WHERE work_id = %s", (work_id,))
    for name in tags:
        if not str(name).strip():
            continue
        conn.execute(
            "INSERT INTO tags (name) VALUES (%s) ON CONFLICT (name) DO NOTHING",
            (str(name).strip()[:40],),
        )
        tag = conn.execute(
            "SELECT id FROM tags WHERE name = %s", (str(name).strip()[:40],)
        ).fetchone()
        if tag:
            conn.execute(
                "INSERT INTO work_tags (work_id, tag_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                (work_id, tag["id"]),
            )


def _work_draft_data(payload: dict[str, Any]) -> dict[str, Any]:
    plans = payload.get("plans", [])
    if not isinstance(plans, list):
        plans = []
    return {
        "slug": payload["slug"],
        "title": payload["title"],
        "summary": payload["summary"],
        "year": payload["year"],
        "featured": bool(payload.get("featured", False)),
        "cover": payload.get("cover", "grid"),
        "cover_image": payload.get("cover_image", ""),
        "gallery": payload.get("gallery", []),
        "plan": plans[0] if plans else payload.get("plan", {}),
        "plans": plans,
        "accent": payload.get("accent", "pink"),
        "body": payload.get("body", []),
        "meta": payload.get("meta", []),
        "results": payload.get("results", []),
        "tags": payload.get("tags", []),
        "sort_order": int(payload.get("sort_order", 0)),
    }


def _revision(conn, entity: str, entity_id: str, data: dict, action: str, actor_id) -> None:
    conn.execute(
        """
        INSERT INTO content_revisions (entity, entity_id, data, action, actor_admin_id)
        VALUES (%s, %s, %s, %s, %s)
        """,
        (entity, entity_id, Jsonb(data), action, actor_id),
    )


def _bump_content_version(conn) -> None:
    conn.execute(
        "UPDATE content_version SET version = version + 1, updated_at = now() WHERE id = 1"
    )


def create_work(payload: dict[str, Any], actor_id: uuid.UUID | None) -> dict[str, Any]:
    conn = db.get_db()
    with conn.transaction():
        media.lock_media_references(conn, payload)
        row = conn.execute(
            """
            INSERT INTO works
                (slug, title, summary, year, featured, cover, cover_image, gallery, plan, plans,
                 accent, body, meta, results, status, sort_order, published_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                    CASE WHEN %s = 'published' THEN now() END)
            RETURNING id
            """,
            (
                payload["slug"],
                payload["title"],
                payload["summary"],
                payload["year"],
                bool(payload.get("featured", False)),
                payload.get("cover", "grid"),
                payload.get("cover_image", ""),
                Jsonb(payload.get("gallery", [])),
                Jsonb(payload.get("plan", {})),
                Jsonb(payload.get("plans", [])),
                payload.get("accent", "pink"),
                Jsonb(payload.get("body", [])),
                Jsonb(payload.get("meta", [])),
                Jsonb(payload.get("results", [])),
                payload.get("status", "draft"),
                int(payload.get("sort_order", 0)),
                payload.get("status", "draft"),
            ),
        ).fetchone()
        work_id = int(row["id"])
        _set_work_tags(conn, work_id, payload.get("tags", []))
        result = _work_by_id(conn, work_id)
        _revision(conn, "work", str(work_id), result, "create", actor_id)
        _bump_content_version(conn)
    return result


def update_work(
    work_id: int, payload: dict[str, Any], expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        media.lock_media_references(conn, payload)
        row = conn.execute(
            """
            UPDATE works SET
                slug = %s, title = %s, summary = %s, year = %s, featured = %s,
                cover = %s, cover_image = %s, gallery = %s, plan = %s, plans = %s,
                accent = %s, body = %s, meta = %s, results = %s,
                status = %s, sort_order = %s,
                published_at = CASE WHEN %s = 'published' THEN COALESCE(published_at, now()) ELSE published_at END,
                draft_data = NULL, draft_updated_at = NULL,
                version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (
                payload["slug"],
                payload["title"],
                payload["summary"],
                payload["year"],
                bool(payload.get("featured", False)),
                payload.get("cover", "grid"),
                payload.get("cover_image", ""),
                Jsonb(payload.get("gallery", [])),
                Jsonb(payload.get("plan", {})),
                Jsonb(payload.get("plans", [])),
                payload.get("accent", "pink"),
                Jsonb(payload.get("body", [])),
                Jsonb(payload.get("meta", [])),
                Jsonb(payload.get("results", [])),
                payload.get("status", "draft"),
                int(payload.get("sort_order", 0)),
                payload.get("status", "draft"),
                work_id,
                expected_version,
            ),
        ).fetchone()
        if row is None:
            return None
        _set_work_tags(conn, work_id, payload.get("tags", []))
        result = _work_by_id(conn, work_id)
        _revision(conn, "work", str(work_id), result, "update", actor_id)
        _bump_content_version(conn)
    return result


def save_work_draft(
    work_id: int, payload: dict[str, Any], expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        media.lock_media_references(conn, payload)
        row = conn.execute(
            """
            UPDATE works SET
                draft_data = %s,
                draft_updated_at = now(),
                version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (Jsonb(_work_draft_data(payload)), work_id, expected_version),
        ).fetchone()
        if row is None:
            return None
        result = _work_by_id(conn, work_id)
        _revision(conn, "work", str(work_id), result, "draft", actor_id)
    return result


def discard_work_draft(
    work_id: int, expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        row = conn.execute(
            """
            UPDATE works SET
                draft_data = NULL,
                draft_updated_at = NULL,
                version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (work_id, expected_version),
        ).fetchone()
        if row is None:
            return None
        result = _work_by_id(conn, work_id)
        _revision(conn, "work", str(work_id), result, "discard_draft", actor_id)
    return result


def publish_work(
    work_id: int, payload: dict[str, Any], expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        media.lock_media_references(conn, payload)
        row = conn.execute(
            """
            UPDATE works SET
                slug = %s, title = %s, summary = %s, year = %s, featured = %s,
                cover = %s, cover_image = %s, gallery = %s, plan = %s, plans = %s,
                accent = %s, body = %s, meta = %s, results = %s,
                status = 'published', sort_order = %s,
                published_at = COALESCE(published_at, now()),
                draft_data = NULL, draft_updated_at = NULL,
                version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (
                payload["slug"],
                payload["title"],
                payload["summary"],
                payload["year"],
                bool(payload.get("featured", False)),
                payload.get("cover", "grid"),
                payload.get("cover_image", ""),
                Jsonb(payload.get("gallery", [])),
                Jsonb(payload.get("plan", {})),
                Jsonb(payload.get("plans", [])),
                payload.get("accent", "pink"),
                Jsonb(payload.get("body", [])),
                Jsonb(payload.get("meta", [])),
                Jsonb(payload.get("results", [])),
                int(payload.get("sort_order", 0)),
                work_id,
                expected_version,
            ),
        ).fetchone()
        if row is None:
            return None
        _set_work_tags(conn, work_id, payload.get("tags", []))
        result = _work_by_id(conn, work_id)
        _revision(conn, "work", str(work_id), result, "publish", actor_id)
        _bump_content_version(conn)
    return result


def archive_work(
    work_id: int, expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        row = conn.execute(
            """
            UPDATE works SET status = 'archived', version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (work_id, expected_version),
        ).fetchone()
        if row is None:
            return None
        result = _work_by_id(conn, work_id)
        _revision(conn, "work", str(work_id), result, "archive", actor_id)
        _bump_content_version(conn)
    return result


def delete_work(work_id: int, expected_version: int, actor_id: uuid.UUID | None) -> bool:
    conn = db.get_db()
    with conn.transaction():
        row = conn.execute(
            """
            UPDATE works SET deleted_at = now(), status = 'archived', version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (work_id, expected_version),
        ).fetchone()
        if row is None:
            return False
        result = _work_by_id(conn, work_id)
        _revision(conn, "work", str(work_id), result, "delete", actor_id)
        _bump_content_version(conn)
    return True


def _news_by_id(conn, news_id: int) -> dict[str, Any] | None:
    row = conn.execute(
        _select_sql(NEWS_ADMIN_COLUMNS, " FROM news n WHERE n.id = %s"),
        (news_id,),
    ).fetchone()
    return _news_admin_row(row) if row else None


def admin_news() -> list[dict[str, Any]]:
    rows = (
        db.get_db()
        .execute(
            _select_sql(
                NEWS_ADMIN_COLUMNS,
                " FROM news n WHERE n.deleted_at IS NULL ORDER BY n.sort_order, n.date DESC",
            )
        )
        .fetchall()
    )
    return [_news_admin_row(row) for row in rows]


def admin_news_item(news_id: int) -> dict[str, Any] | None:
    row = (
        db.get_db()
        .execute(
            _select_sql(
                NEWS_ADMIN_COLUMNS,
                " FROM news n WHERE n.id = %s AND n.deleted_at IS NULL",
            ),
            (news_id,),
        )
        .fetchone()
    )
    return _news_admin_row(row) if row else None


def _news_draft_data(payload: dict[str, Any]) -> dict[str, Any]:
    return {
        "slug": payload["slug"],
        "title": payload["title"],
        "date": payload["date"],
        "category": payload["category"],
        "summary": payload["summary"],
        "featured": bool(payload.get("featured", False)),
        "accent": payload.get("accent", "pink"),
        "image": payload.get("image") or "",
        "image_alt": payload.get("image_alt") or "",
        "image_caption": payload.get("image_caption") or "",
        "body": payload.get("body", []),
        "sort_order": int(payload.get("sort_order", 0)),
    }


def create_news(payload: dict[str, Any], actor_id: uuid.UUID | None) -> dict[str, Any]:
    conn = db.get_db()
    with conn.transaction():
        media.lock_media_references(conn, payload)
        row = conn.execute(
            """
            INSERT INTO news
                (slug, title, date, category, summary, featured, accent,
                 image, image_alt, image_caption, body, status, sort_order, published_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                    CASE WHEN %s = 'published' THEN now() END)
            RETURNING id
            """,
            (
                payload["slug"],
                payload["title"],
                payload["date"],
                payload["category"],
                payload["summary"],
                bool(payload.get("featured", False)),
                payload.get("accent", "pink"),
                payload.get("image") or None,
                payload.get("image_alt") or None,
                payload.get("image_caption") or None,
                Jsonb(payload.get("body", [])),
                payload.get("status", "draft"),
                int(payload.get("sort_order", 0)),
                payload.get("status", "draft"),
            ),
        ).fetchone()
        news_id = int(row["id"])
        result = _news_by_id(conn, news_id)
        _revision(conn, "news", str(news_id), result, "create", actor_id)
        _bump_content_version(conn)
    return result


def update_news(
    news_id: int, payload: dict[str, Any], expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        media.lock_media_references(conn, payload)
        row = conn.execute(
            """
            UPDATE news SET
                slug = %s, title = %s, date = %s, category = %s, summary = %s,
                featured = %s, accent = %s, image = %s, image_alt = %s,
                image_caption = %s, body = %s, status = %s, sort_order = %s,
                published_at = CASE WHEN %s = 'published' THEN COALESCE(published_at, now()) ELSE published_at END,
                draft_data = NULL, draft_updated_at = NULL,
                version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (
                payload["slug"],
                payload["title"],
                payload["date"],
                payload["category"],
                payload["summary"],
                bool(payload.get("featured", False)),
                payload.get("accent", "pink"),
                payload.get("image") or None,
                payload.get("image_alt") or None,
                payload.get("image_caption") or None,
                Jsonb(payload.get("body", [])),
                payload.get("status", "draft"),
                int(payload.get("sort_order", 0)),
                payload.get("status", "draft"),
                news_id,
                expected_version,
            ),
        ).fetchone()
        if row is None:
            return None
        result = _news_by_id(conn, news_id)
        _revision(conn, "news", str(news_id), result, "update", actor_id)
        _bump_content_version(conn)
    return result


def save_news_draft(
    news_id: int, payload: dict[str, Any], expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        media.lock_media_references(conn, payload)
        row = conn.execute(
            """
            UPDATE news SET
                draft_data = %s,
                draft_updated_at = now(),
                version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (Jsonb(_news_draft_data(payload)), news_id, expected_version),
        ).fetchone()
        if row is None:
            return None
        result = _news_by_id(conn, news_id)
        _revision(conn, "news", str(news_id), result, "draft", actor_id)
    return result


def discard_news_draft(
    news_id: int, expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        row = conn.execute(
            """
            UPDATE news SET
                draft_data = NULL,
                draft_updated_at = NULL,
                version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (news_id, expected_version),
        ).fetchone()
        if row is None:
            return None
        result = _news_by_id(conn, news_id)
        _revision(conn, "news", str(news_id), result, "discard_draft", actor_id)
    return result


def publish_news(
    news_id: int, payload: dict[str, Any], expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        media.lock_media_references(conn, payload)
        row = conn.execute(
            """
            UPDATE news SET
                slug = %s, title = %s, date = %s, category = %s, summary = %s,
                featured = %s, accent = %s, image = %s, image_alt = %s,
                image_caption = %s, body = %s, status = 'published', sort_order = %s,
                published_at = COALESCE(published_at, now()),
                draft_data = NULL, draft_updated_at = NULL,
                version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (
                payload["slug"],
                payload["title"],
                payload["date"],
                payload["category"],
                payload["summary"],
                bool(payload.get("featured", False)),
                payload.get("accent", "pink"),
                payload.get("image") or None,
                payload.get("image_alt") or None,
                payload.get("image_caption") or None,
                Jsonb(payload.get("body", [])),
                int(payload.get("sort_order", 0)),
                news_id,
                expected_version,
            ),
        ).fetchone()
        if row is None:
            return None
        result = _news_by_id(conn, news_id)
        _revision(conn, "news", str(news_id), result, "publish", actor_id)
        _bump_content_version(conn)
    return result


def archive_news(
    news_id: int, expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        row = conn.execute(
            """
            UPDATE news SET status = 'archived', version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (news_id, expected_version),
        ).fetchone()
        if row is None:
            return None
        result = _news_by_id(conn, news_id)
        _revision(conn, "news", str(news_id), result, "archive", actor_id)
        _bump_content_version(conn)
    return result


def delete_news(news_id: int, expected_version: int, actor_id: uuid.UUID | None) -> bool:
    conn = db.get_db()
    with conn.transaction():
        row = conn.execute(
            """
            UPDATE news SET deleted_at = now(), status = 'archived', version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (news_id, expected_version),
        ).fetchone()
        if row is None:
            return False
        result = _news_by_id(conn, news_id)
        _revision(conn, "news", str(news_id), result, "delete", actor_id)
        _bump_content_version(conn)
    return True


def _team_by_id(conn, member_id: int) -> dict[str, Any] | None:
    row = conn.execute(
        _select_sql(TEAM_ADMIN_COLUMNS, " FROM team_members m WHERE m.id = %s"),
        (member_id,),
    ).fetchone()
    return _team_admin_row(row) if row else None


def admin_team() -> list[dict[str, Any]]:
    rows = (
        db.get_db()
        .execute(
            _select_sql(
                TEAM_ADMIN_COLUMNS,
                " FROM team_members m WHERE m.deleted_at IS NULL ORDER BY m.sort_order, m.id",
            )
        )
        .fetchall()
    )
    return [_team_admin_row(row) for row in rows]


def admin_team_member(member_id: int) -> dict[str, Any] | None:
    row = (
        db.get_db()
        .execute(
            _select_sql(
                TEAM_ADMIN_COLUMNS,
                " FROM team_members m WHERE m.id = %s AND m.deleted_at IS NULL",
            ),
            (member_id,),
        )
        .fetchone()
    )
    return _team_admin_row(row) if row else None


def _set_member_projects(conn, member_id: int, slugs: list[str]) -> None:
    conn.execute("DELETE FROM member_projects WHERE member_id = %s", (member_id,))
    if not slugs:
        return
    conn.execute(
        """
        INSERT INTO member_projects (member_id, work_id)
        SELECT %s, id FROM works WHERE slug = ANY(%s) AND deleted_at IS NULL
        ON CONFLICT DO NOTHING
        """,
        (member_id, slugs),
    )


def _team_draft_data(payload: dict[str, Any]) -> dict[str, Any]:
    return {
        "slug": payload["slug"],
        "name": payload["name"],
        "role": payload["role"],
        "grade": payload["grade"],
        "initials": payload["initials"],
        "avatar_url": payload.get("avatar_url", ""),
        "accent": payload.get("accent", "pink"),
        "bio": payload.get("bio", ""),
        "skills": payload.get("skills", []),
        "project_slugs": payload.get("project_slugs", []),
        "sort_order": int(payload.get("sort_order", 0)),
    }


def create_team(payload: dict[str, Any], actor_id: uuid.UUID | None) -> dict[str, Any]:
    conn = db.get_db()
    with conn.transaction():
        media.lock_media_references(conn, payload)
        row = conn.execute(
            """
            INSERT INTO team_members
                (slug, name, role, grade, initials, avatar_url, accent, bio, skills, status, sort_order)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
            """,
            (
                payload["slug"],
                payload["name"],
                payload["role"],
                payload["grade"],
                payload["initials"],
                payload.get("avatar_url", ""),
                payload.get("accent", "pink"),
                payload.get("bio", ""),
                Jsonb(payload.get("skills", [])),
                payload.get("status", "draft"),
                int(payload.get("sort_order", 0)),
            ),
        ).fetchone()
        member_id = int(row["id"])
        _set_member_projects(conn, member_id, payload.get("project_slugs", []))
        result = _team_by_id(conn, member_id)
        _revision(conn, "team_member", str(member_id), result, "create", actor_id)
        _bump_content_version(conn)
    return result


def update_team(
    member_id: int, payload: dict[str, Any], expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        media.lock_media_references(conn, payload)
        row = conn.execute(
            """
            UPDATE team_members SET
                slug = %s, name = %s, role = %s, grade = %s, initials = %s,
                avatar_url = %s,
                accent = %s, bio = %s, skills = %s, status = %s, sort_order = %s,
                draft_data = NULL, draft_updated_at = NULL,
                version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (
                payload["slug"],
                payload["name"],
                payload["role"],
                payload["grade"],
                payload["initials"],
                payload.get("avatar_url", ""),
                payload.get("accent", "pink"),
                payload.get("bio", ""),
                Jsonb(payload.get("skills", [])),
                payload.get("status", "draft"),
                int(payload.get("sort_order", 0)),
                member_id,
                expected_version,
            ),
        ).fetchone()
        if row is None:
            return None
        _set_member_projects(conn, member_id, payload.get("project_slugs", []))
        result = _team_by_id(conn, member_id)
        _revision(conn, "team_member", str(member_id), result, "update", actor_id)
        _bump_content_version(conn)
    return result


def save_team_draft(
    member_id: int, payload: dict[str, Any], expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        media.lock_media_references(conn, payload)
        row = conn.execute(
            """
            UPDATE team_members SET
                draft_data = %s,
                draft_updated_at = now(),
                version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (Jsonb(_team_draft_data(payload)), member_id, expected_version),
        ).fetchone()
        if row is None:
            return None
        result = _team_by_id(conn, member_id)
        _revision(conn, "team_member", str(member_id), result, "draft", actor_id)
    return result


def discard_team_draft(
    member_id: int, expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        row = conn.execute(
            """
            UPDATE team_members SET
                draft_data = NULL,
                draft_updated_at = NULL,
                version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (member_id, expected_version),
        ).fetchone()
        if row is None:
            return None
        result = _team_by_id(conn, member_id)
        _revision(conn, "team_member", str(member_id), result, "discard_draft", actor_id)
    return result


def publish_team(
    member_id: int, payload: dict[str, Any], expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        media.lock_media_references(conn, payload)
        row = conn.execute(
            """
            UPDATE team_members SET
                slug = %s, name = %s, role = %s, grade = %s, initials = %s,
                avatar_url = %s, accent = %s, bio = %s, skills = %s,
                status = 'published', sort_order = %s,
                draft_data = NULL, draft_updated_at = NULL,
                version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (
                payload["slug"],
                payload["name"],
                payload["role"],
                payload["grade"],
                payload["initials"],
                payload.get("avatar_url", ""),
                payload.get("accent", "pink"),
                payload.get("bio", ""),
                Jsonb(payload.get("skills", [])),
                int(payload.get("sort_order", 0)),
                member_id,
                expected_version,
            ),
        ).fetchone()
        if row is None:
            return None
        _set_member_projects(conn, member_id, payload.get("project_slugs", []))
        result = _team_by_id(conn, member_id)
        _revision(conn, "team_member", str(member_id), result, "publish", actor_id)
        _bump_content_version(conn)
    return result


def archive_team(
    member_id: int, expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        row = conn.execute(
            """
            UPDATE team_members SET status = 'archived', version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (member_id, expected_version),
        ).fetchone()
        if row is None:
            return None
        result = _team_by_id(conn, member_id)
        _revision(conn, "team_member", str(member_id), result, "archive", actor_id)
        _bump_content_version(conn)
    return result


def delete_team(member_id: int, expected_version: int, actor_id: uuid.UUID | None) -> bool:
    conn = db.get_db()
    with conn.transaction():
        row = conn.execute(
            """
            UPDATE team_members SET deleted_at = now(), status = 'archived', version = version + 1
            WHERE id = %s AND version = %s AND deleted_at IS NULL
            RETURNING id
            """,
            (member_id, expected_version),
        ).fetchone()
        if row is None:
            return False
        result = _team_by_id(conn, member_id)
        _revision(conn, "team_member", str(member_id), result, "delete", actor_id)
        _bump_content_version(conn)
    return True


def _page_row(row) -> dict[str, Any]:
    return {
        "key": row["key"],
        "data": row["data"],
        "draft_data": row["draft_data"],
        "has_draft": row["draft_data"] is not None,
        "version": row["version"],
        "updated_at": _iso(row["updated_at"]),
        "draft_updated_at": _iso(row["draft_updated_at"]),
    }


def admin_pages() -> list[dict[str, Any]]:
    rows = (
        db.get_db()
        .execute(
            """
        SELECT key, data, draft_data, version, updated_at, draft_updated_at
        FROM pages
        ORDER BY key
        """
        )
        .fetchall()
    )
    return [_page_row(row) for row in rows]


def admin_page(key: str) -> dict[str, Any] | None:
    row = (
        db.get_db()
        .execute(
            """
        SELECT key, data, draft_data, version, updated_at, draft_updated_at
        FROM pages
        WHERE key = %s
        """,
            (key,),
        )
        .fetchone()
    )
    return _page_row(row) if row else None


def preview_page(key: str) -> dict[str, Any] | None:
    row = (
        db.get_db().execute("SELECT data, draft_data FROM pages WHERE key = %s", (key,)).fetchone()
    )
    if row is None:
        return None
    data = row["draft_data"] if row["draft_data"] is not None else row["data"]
    if key == "home":
        # 首页页面数据只保存 Hero/信息条/特性/CTA，作品、消息、团队仍需聚合。
        return {**home_payload(), **data}
    return data


def update_page(
    key: str, data: dict[str, Any], expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    """Publish page data directly (legacy/admin convenience path)."""
    conn = db.get_db()
    with conn.transaction():
        media.lock_media_references(conn, data)
        row = conn.execute(
            """
            UPDATE pages SET
                data = %s, draft_data = NULL, draft_updated_at = NULL,
                version = version + 1, updated_at = now()
            WHERE key = %s AND version = %s
            RETURNING key, data, draft_data, version, updated_at, draft_updated_at
            """,
            (Jsonb(data), key, expected_version),
        ).fetchone()
        if row is None:
            return None
        _revision(conn, "page", key, row["data"], "update", actor_id)
        _bump_content_version(conn)
    return _page_row(row)


def save_page_draft(
    key: str, data: dict[str, Any], expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        media.lock_media_references(conn, data)
        row = conn.execute(
            """
            UPDATE pages SET
                draft_data = %s, draft_updated_at = now(), version = version + 1
            WHERE key = %s AND version = %s
            RETURNING key, data, draft_data, version, updated_at, draft_updated_at
            """,
            (Jsonb(data), key, expected_version),
        ).fetchone()
        if row is None:
            return None
        _revision(conn, "page", key, row["draft_data"], "draft", actor_id)
    return _page_row(row)


def publish_page(
    key: str, data: dict[str, Any], expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        media.lock_media_references(conn, data)
        row = conn.execute(
            """
            UPDATE pages SET
                data = %s, draft_data = NULL, draft_updated_at = NULL,
                version = version + 1, updated_at = now()
            WHERE key = %s AND version = %s
            RETURNING key, data, draft_data, version, updated_at, draft_updated_at
            """,
            (Jsonb(data), key, expected_version),
        ).fetchone()
        if row is None:
            return None
        _revision(conn, "page", key, row["data"], "publish", actor_id)
        _bump_content_version(conn)
    return _page_row(row)


def discard_page_draft(
    key: str, expected_version: int, actor_id: uuid.UUID | None
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        row = conn.execute(
            """
            UPDATE pages SET
                draft_data = NULL, draft_updated_at = NULL, version = version + 1
            WHERE key = %s AND version = %s
            RETURNING key, data, draft_data, version, updated_at, draft_updated_at
            """,
            (key, expected_version),
        ).fetchone()
        if row is None:
            return None
        _revision(conn, "page", key, row["data"], "discard_draft", actor_id)
    return _page_row(row)


# ---------- gallery and page heroes ----------


def hero_payloads() -> dict[str, dict[str, Any]]:
    rows = (
        db.get_db()
        .execute(
            """
            SELECT h.page_key, h.media_id, h.position_x, h.position_y, h.mask_width, h.zoom,
                   m.id, m.filename, m.original_name, m.mime, m.bytes, m.width, m.height,
                   m.sha256, m.source_mime, m.source_bytes, m.variants, m.kind, m.created_at
            FROM page_heroes h
            LEFT JOIN media m ON m.id = h.media_id AND m.kind = 'image'
            """
        )
        .fetchall()
    )
    result: dict[str, dict[str, Any]] = {
        key: {
            "media_id": None,
            "position_x": 50,
            "position_y": 45,
            "mask_width": DEFAULT_HERO_MASK_WIDTH,
            "zoom": DEFAULT_HERO_ZOOM,
        }
        for key in HERO_PAGE_KEYS
    }
    for row in rows:
        config = result[row["page_key"]]
        config.update(
            {
                "position_x": int(row["position_x"]),
                "position_y": int(row["position_y"]),
                "mask_width": int(row["mask_width"]),
                "zoom": int(row["zoom"]),
            }
        )
        if row["media_id"] is not None and row["filename"]:
            payload = media.media_payload(row)
            payload["alt"] = row["original_name"] or "页面背景图"
            payload["position_x"] = int(row["position_x"])
            payload["position_y"] = int(row["position_y"])
            payload["mask_width"] = int(row["mask_width"])
            payload["zoom"] = int(row["zoom"])
            result[row["page_key"]] = payload
    return result


def admin_gallery_payload(limit: int) -> dict[str, Any]:
    conn = db.get_db()
    rows = conn.execute(
        """
        SELECT m.id, m.filename, m.original_name, m.mime, m.bytes, m.width, m.height,
               m.sha256, m.source_mime, m.source_bytes, m.variants, m.kind, m.created_at
        FROM media m
        WHERE m.kind = 'image'
        ORDER BY m.created_at DESC, m.id DESC
        """
    ).fetchall()
    content_refs = media.content_referenced_media(conn)
    usage_rows = conn.execute(
        """
        SELECT page_key, media_id
        FROM page_heroes
        WHERE media_id IS NOT NULL
        ORDER BY page_key
        """
    ).fetchall()
    usage: dict[int, list[str]] = {}
    for row in usage_rows:
        usage.setdefault(int(row["media_id"]), []).append(str(row["page_key"]))

    items: list[dict[str, Any]] = []
    for row in rows:
        item = media.media_payload(row)
        filenames = media.media_filenames(row)
        used_pages = usage.get(int(row["id"]), [])
        used_by_content = any(filename in content_refs for filename in filenames)
        item.update(
            {
                "created_at": _iso(row["created_at"]),
                "used_by_content": used_by_content,
                "used_pages": used_pages,
                "in_use": used_by_content or bool(used_pages),
            }
        )
        item.pop("deduplicated", None)
        items.append(item)
    return {
        "items": items,
        "heroes": hero_payloads(),
        "limit": limit,
        "count": len(items),
    }
