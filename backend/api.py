"""JSON API for the ITES site."""

from __future__ import annotations

import re

from flask import Blueprint, current_app, jsonify, request

from . import auth, ratelimit, recruitment
from . import content_repo as repo
from .db import get_db

api_bp = Blueprint("api", __name__)

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

# 联系表单的限流桶存放在 PostgreSQL，多个 gunicorn worker 共享同一份计数。
RATE_LIMIT = 5
RATE_WINDOW_SECONDS = 60

# 预览令牌同样匿名可访问，限制无效令牌的尝试次数。
PREVIEW_RATE_LIMIT = 20
PREVIEW_RATE_WINDOW_SECONDS = 60
SEARCH_RATE_LIMIT = 120
SEARCH_RATE_WINDOW_SECONDS = 60
RECRUITMENT_APPLY_LIMIT = 5
RECRUITMENT_APPLY_WINDOW_SECONDS = 600
RECRUITMENT_QUERY_LIMIT = 20
RECRUITMENT_QUERY_WINDOW_SECONDS = 60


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


def rate_limited_response(retry_after: int, message: str = "提交过于频繁，请稍后再试"):
    response = fail("rate_limited", message, 429)
    response[0].headers["Retry-After"] = str(max(1, int(retry_after)))
    return response


def _text_field(payload: dict, key: str) -> tuple[str, bool]:
    """取字符串字段：``None`` 视为未填写，其它非字符串类型视为格式错误。"""
    value = payload.get(key)
    if value is None:
        return "", True
    if not isinstance(value, str):
        return "", False
    return value.strip(), True


def _rate_limited(client_ip: str) -> int:
    return ratelimit.consume(f"contact:{client_ip}", RATE_LIMIT, RATE_WINDOW_SECONDS)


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


@api_bp.get("/heroes")
def heroes():
    return ok(repo.hero_payloads())


@api_bp.get("/search")
def search():
    retry_after = ratelimit.consume(
        f"search:{_client_ip()}", SEARCH_RATE_LIMIT, SEARCH_RATE_WINDOW_SECONDS
    )
    if retry_after:
        return rate_limited_response(retry_after, "搜索过于频繁，请稍后再试")
    kind = request.args.get("type", "").strip()
    if kind and kind not in repo.SEARCH_KINDS:
        return fail("validation_error", "搜索类型无效", 400)
    try:
        page = max(1, int(request.args.get("page", "1")))
    except ValueError:
        page = 1
    try:
        page_size = int(request.args.get("page_size", "20"))
    except ValueError:
        page_size = 20
    return ok(
        repo.search_documents(
            query=request.args.get("q", ""),
            kind=kind,
            tag=request.args.get("tag", ""),
            year=request.args.get("year", ""),
            category=request.args.get("category", ""),
            page=page,
            page_size=page_size,
        )
    )


@api_bp.get("/preview/<token>")
def preview(token: str):
    retry_after = ratelimit.consume(
        f"preview:{_client_ip()}", PREVIEW_RATE_LIMIT, PREVIEW_RATE_WINDOW_SECONDS
    )
    if retry_after:
        return rate_limited_response(retry_after, "请求过于频繁，请稍后再试")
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


@api_bp.get("/recruitment")
def recruitment_info():
    return ok(recruitment.recruitment_payload())


@api_bp.get("/easter-egg")
def easter_egg_info():
    return ok(repo.easter_egg_payload())


@api_bp.post("/recruitment/applications")
def recruitment_apply():
    if not request.is_json:
        return fail("invalid_content_type", "请使用 application/json 提交", 415)
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return fail("invalid_json", "请求体必须是 JSON 对象", 400)
    retry_after = ratelimit.consume(
        f"recruitment-apply:{_client_ip()}",
        RECRUITMENT_APPLY_LIMIT,
        RECRUITMENT_APPLY_WINDOW_SECONDS,
    )
    if retry_after:
        return rate_limited_response(retry_after, "报名提交过于频繁，请稍后再试")
    if payload.get("website"):
        return ok({"application_no": None, "status": "submitted"}, 201)

    fields = {}
    values = {}
    limits = {
        "name": (50, True, "姓名"),
        "student_id": (30, False, "学号"),
        "email": (254, True, "邮箱"),
        "phone": (30, False, "手机号"),
        "grade": (50, True, "年级"),
        "major": (80, True, "专业"),
        "direction": (80, True, "方向"),
        "skills": (500, False, "技能基础"),
        "motivation": (2000, True, "报名说明"),
    }
    for key, (max_len, required, label) in limits.items():
        value, ok_value = _text_field(payload, key)
        if not ok_value:
            fields[key] = f"{label}格式不正确"
            continue
        if required and not value:
            fields[key] = f"请填写{label}"
        elif len(value) > max_len:
            fields[key] = f"{label}不能超过 {max_len} 个字符"
        values[key] = value
    email = values.get("email", "")
    if email and not EMAIL_RE.match(email):
        fields["email"] = "请输入有效的邮箱地址"
    if len(values.get("motivation", "")) < 10:
        fields["motivation"] = "报名说明至少 10 个字符"

    info = recruitment.recruitment_payload()
    if not info["application"]["open"]:
        return fail("applications_closed", "当前招新报名暂未开放", 409)
    directions = info.get("directions") if isinstance(info.get("directions"), list) else []
    allowed_directions = {
        str(item.get("key") or item.get("title") or "").strip()
        for item in directions
        if isinstance(item, dict) and str(item.get("key") or item.get("title") or "").strip()
    }
    selected_direction = values.get("direction", "")
    if not allowed_directions:
        fields["direction"] = "当前未配置有效的培养方向"
    elif selected_direction and selected_direction not in allowed_directions:
        fields["direction"] = "请选择有效的培养方向"
    if fields:
        return fail("validation_error", "请检查报名表内容", 400, fields)

    conn = get_db()
    created = recruitment.create_application(
        {
            "name": values["name"],
            "student_id": values.get("student_id", ""),
            "email": values["email"],
            "phone": values.get("phone", ""),
            "grade": values["grade"],
            "major": values["major"],
            "direction": selected_direction,
            "skills": values.get("skills", ""),
            "motivation": values["motivation"],
        }
    )
    conn.commit()
    return ok(created, 201)


@api_bp.post("/recruitment/progress")
def recruitment_progress():
    if not request.is_json:
        return fail("invalid_content_type", "请使用 application/json 提交", 415)
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return fail("invalid_json", "请求体必须是 JSON 对象", 400)
    retry_after = ratelimit.consume(
        f"recruitment-query:{_client_ip()}",
        RECRUITMENT_QUERY_LIMIT,
        RECRUITMENT_QUERY_WINDOW_SECONDS,
    )
    if retry_after:
        return rate_limited_response(retry_after, "进度查询过于频繁，请稍后再试")
    application_no, no_ok = _text_field(payload, "application_no")
    email, email_ok = _text_field(payload, "email")
    fields = {}
    if not no_ok or not application_no:
        fields["application_no"] = "请填写报名编号"
    elif len(application_no) > 40:
        fields["application_no"] = "报名编号格式不正确"
    if not email_ok or not email or not EMAIL_RE.match(email):
        fields["email"] = "请输入报名时使用的邮箱"
    if fields:
        return fail("validation_error", "请检查查询信息", 400, fields)
    result = recruitment.query_application_progress(application_no, email)
    if result is None:
        return fail("not_found", "未找到匹配的报名记录，请检查报名编号与邮箱", 404)
    return ok(result)


@api_bp.post("/contact")
def contact():
    if not request.is_json:
        return fail("invalid_content_type", "请使用 application/json 提交", 415)

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return fail("invalid_json", "请求体必须是 JSON 对象", 400)

    # 先按 IP 计数，再处理蜜罐和字段校验，避免失败请求绕过限流。
    client_ip = _client_ip()
    retry_after = _rate_limited(client_ip)
    if retry_after:
        return rate_limited_response(retry_after)

    # Hidden field: real users never fill this in.
    if payload.get("website"):
        return ok({"id": None}, 201)

    name, name_ok = _text_field(payload, "name")
    email, email_ok = _text_field(payload, "email")
    subject, subject_ok = _text_field(payload, "subject")
    message, message_ok = _text_field(payload, "message")

    fields: dict[str, str] = {}
    if not name_ok:
        fields["name"] = "姓名格式不正确"
    elif not name:
        fields["name"] = "请填写姓名"
    elif len(name) > 50:
        fields["name"] = "姓名不能超过 50 个字符"

    if not email_ok:
        fields["email"] = "邮箱格式不正确"
    elif not email:
        fields["email"] = "请填写邮箱"
    elif len(email) > 254 or not EMAIL_RE.match(email):
        fields["email"] = "请输入有效的邮箱地址"

    if not subject_ok:
        fields["subject"] = "主题格式不正确"
    elif not subject:
        fields["subject"] = "请填写主题"
    elif len(subject) > 100:
        fields["subject"] = "主题不能超过 100 个字符"

    if not message_ok:
        fields["message"] = "留言格式不正确"
    elif not message:
        fields["message"] = "请填写留言内容"
    elif len(message) < 10:
        fields["message"] = "留言至少 10 个字符"
    elif len(message) > 2000:
        fields["message"] = "留言不能超过 2000 个字符"

    if fields:
        return fail("validation_error", "请检查表单内容", 400, fields)

    db = get_db()
    row = db.execute(
        """
        INSERT INTO messages (name, email, subject, message)
        VALUES (%s, %s, %s, %s)
        RETURNING id, created_at
        """,
        (name, email, subject, message),
    ).fetchone()
    notifier = current_app.extensions.get("ites_contact_notifier")
    if notifier is not None:
        record = {
            "id": row["id"],
            "name": name,
            "email": email,
            "subject": subject,
            "message": message,
            "created_at": row["created_at"].isoformat(),
        }
        try:
            with db.transaction():
                notifier.enqueue(db, record)
        except Exception:
            current_app.logger.exception(
                "failed to enqueue contact notification for message id=%s",
                row["id"],
            )
    db.commit()
    if notifier is not None:
        notifier.wake()
    return ok({"id": row["id"]}, 201)
