"""JSON API for the ITES site."""

from __future__ import annotations

import re
from collections import defaultdict, deque
from time import monotonic

from flask import Blueprint, current_app, jsonify, request

from . import auth
from . import content_repo as repo
from .db import get_db

api_bp = Blueprint("api", __name__)

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

# A small in-process limit is enough for a low-traffic club site. If the API
# runs behind multiple workers, use a shared store (PostgreSQL/Redis) instead.
RATE_LIMIT = 5
RATE_WINDOW_SECONDS = 60
RATE_BUCKET_LIMIT = 10000
_rate_buckets: dict[str, deque[float]] = defaultdict(deque)


def _client_ip() -> str:
    # Nginx 会用 $remote_addr 覆盖 X-Real-IP；不信任客户端自带的 XFF 首段。
    value = request.headers.get("X-Real-IP", "").strip()
    value = value or (request.remote_addr or "unknown")
    return value[:64]


def ok(data, status: int = 200):
    return jsonify(ok=True, data=data), status


def fail(code: str, message: str, status: int = 400, fields: dict | None = None):
    error = {"code": code, "message": message}
    if fields:
        error["fields"] = fields
    return jsonify(ok=False, error=error), status


def _rate_limited(key: str) -> bool:
    now = monotonic()
    bucket = _rate_buckets[key]
    while bucket and now - bucket[0] > RATE_WINDOW_SECONDS:
        bucket.popleft()
    if len(bucket) >= RATE_LIMIT:
        return True
    bucket.append(now)
    if len(_rate_buckets) > RATE_BUCKET_LIMIT:
        for old_key in list(_rate_buckets):
            old_bucket = _rate_buckets[old_key]
            while old_bucket and now - old_bucket[0] > RATE_WINDOW_SECONDS:
                old_bucket.popleft()
            if not old_bucket:
                _rate_buckets.pop(old_key, None)
    return False


@api_bp.get("/health")
def health():
    try:
        get_db().execute("SELECT 1").fetchone()
    except Exception:
        current_app.logger.exception("health check database probe failed")
        return fail("database_unavailable", "数据库不可用", 503)
    return ok({"status": "ok"})


@api_bp.get("/site")
def site():
    data = repo.site_payload()
    admin_url = str(current_app.config.get("ADMIN_BASE_URL", "")).rstrip("/")
    if admin_url:
        data["admin_url"] = admin_url
    return ok(data)


@api_bp.get("/preview/<token>")
def preview(token: str):
    try:
        payload = auth.read_preview_token(token)
    except auth.AuthError as exc:
        return fail(exc.code, exc.message, exc.status)
    if payload["kind"] == "pages":
        data = repo.preview_page(payload["key"])
        if data is None:
            return fail("not_found", "页面不存在", 404)
        response = ok({"kind": "pages", "key": payload["key"], "data": data})
        response[0].headers["Cache-Control"] = "no-store"
        return response
    data = repo.preview_payload(payload["kind"], payload["id"])
    if data is None:
        return fail("not_found", "内容不存在", 404)
    response = ok(data)
    response[0].headers["Cache-Control"] = "no-store"
    return response


@api_bp.get("/home")
def home():
    return ok(repo.home_payload())


@api_bp.get("/about")
def about():
    return ok(repo.about_payload())


@api_bp.get("/achievements")
def achievements():
    return ok(repo.achievements_payload())


@api_bp.get("/works")
def works():
    tag = request.args.get("tag", "").strip() or None
    return ok(repo.works_payload(tag))


@api_bp.get("/works/<slug>")
def work_detail(slug: str):
    data = repo.work_detail(slug)
    if data is None:
        return fail("not_found", "作品不存在", 404)
    return ok(data)


@api_bp.get("/news")
def news():
    category = request.args.get("category", "").strip() or None
    return ok(repo.news_payload(category))


@api_bp.get("/news/<slug>")
def news_detail(slug: str):
    data = repo.news_detail(slug)
    if data is None:
        return fail("not_found", "消息不存在", 404)
    return ok(data)


@api_bp.get("/team")
def team():
    return ok(repo.team_payload())


@api_bp.get("/team/<slug>")
def team_detail(slug: str):
    data = repo.team_detail(slug)
    if data is None:
        return fail("not_found", "成员不存在", 404)
    return ok(data)


@api_bp.post("/contact")
def contact():
    if not request.is_json:
        return fail("invalid_content_type", "请使用 application/json 提交", 415)

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return fail("invalid_json", "请求体必须是 JSON 对象", 400)

    # Hidden field: real users never fill this in.
    if str(payload.get("website", "")).strip():
        return ok({"id": None}, 201)

    name = str(payload.get("name", "")).strip()
    email = str(payload.get("email", "")).strip()
    subject = str(payload.get("subject", "")).strip()
    message = str(payload.get("message", "")).strip()

    fields: dict[str, str] = {}
    if not name:
        fields["name"] = "请填写姓名"
    elif len(name) > 50:
        fields["name"] = "姓名不能超过 50 个字符"

    if not email:
        fields["email"] = "请填写邮箱"
    elif len(email) > 254 or not EMAIL_RE.match(email):
        fields["email"] = "请输入有效的邮箱地址"

    if not subject:
        fields["subject"] = "请填写主题"
    elif len(subject) > 100:
        fields["subject"] = "主题不能超过 100 个字符"

    if not message:
        fields["message"] = "请填写留言内容"
    elif len(message) < 10:
        fields["message"] = "留言至少 10 个字符"
    elif len(message) > 2000:
        fields["message"] = "留言不能超过 2000 个字符"

    if fields:
        return fail("validation_error", "请检查表单内容", 400, fields)

    client_ip = _client_ip()
    if _rate_limited(client_ip):
        return fail("rate_limited", "提交过于频繁，请稍后再试", 429)

    db = get_db()
    row = db.execute(
        """
        INSERT INTO messages (name, email, subject, message)
        VALUES (%s, %s, %s, %s)
        RETURNING id
        """,
        (name, email, subject, message),
    ).fetchone()
    db.commit()
    return ok({"id": row["id"]}, 201)
