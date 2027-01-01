"""Application factory for the ITES site and JSON API."""

from __future__ import annotations

import html
import os
import re
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory
from werkzeug.routing import PathConverter, ValidationError

from . import auth, content_assistant, content_repo, db, media, notifications
from .admin_api import admin_bp
from .api import api_bp
from .auth import admin_cli

BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent
DIST_DIR = PROJECT_ROOT / "frontend" / "dist"

# .env 由 `sudo ites restart` 从 /etc/ites/ites.conf 同步；本地开发也可手写。
load_dotenv(PROJECT_ROOT / ".env")

PAGE_FILES = {
    "/": "index.html",
    "/about": "about.html",
    "/achievements": "achievements.html",
    "/works": "works.html",
    "/news": "news.html",
    "/team": "team.html",
    "/contact": "contact.html",
    "/brand": "brand.html",
    "/search": "search.html",
    "/join": "join.html",
    "/easter-egg": "easter-egg.html",
}

DETAIL_ROUTES = [
    ("/works/<slug>", "work.html", content_repo.work_detail, "works"),
    ("/news/<slug>", "news-detail.html", content_repo.news_detail, "news"),
    ("/team/<slug>", "team-detail.html", content_repo.team_detail, "team"),
]
WORK_HERO_VISUAL_RE = re.compile(
    r"<!-- WORK_HERO_VISUAL_BEGIN -->.*?<!-- WORK_HERO_VISUAL_END -->",
    re.DOTALL,
)


class StaticPathConverter(PathConverter):
    """匹配 dist 下的静态文件，但不托管 ``/api`` 路径。

    通配路由会与 ``/api/*`` 重叠，使 Werkzeug 把 GET/HEAD 也计入
    这些接口的 ``Allow`` 头，并把未注册方法的请求变成 404。这里在
    正则层直接排除 ``api`` / ``api/...``，让对应规则完全不参与匹配。
    """

    regex = r"(?!api(?:/|$)).+"

    def to_python(self, value: str) -> str:
        if value == "api" or value.startswith("api/"):
            raise ValidationError()
        return value


def create_app(test_config: dict | None = None) -> Flask:
    instance_path = ""
    if test_config:
        instance_path = str(test_config.get("INSTANCE_PATH", "") or "").strip()
    instance_path = instance_path or os.environ.get("ITES_INSTANCE_PATH", "").strip()
    if instance_path:
        if not os.path.isabs(instance_path):
            raise RuntimeError(f"ITES_INSTANCE_PATH 必须是绝对路径（当前: {instance_path}）")
        instance_path = str(Path(instance_path).expanduser())
    app = Flask(
        __name__,
        instance_relative_config=True,
        instance_path=instance_path or None,
        static_folder=None,
    )
    app.json.ensure_ascii = False

    auto_migrate = str(os.environ.get("AUTO_MIGRATE", "1")).strip().lower() not in {
        "0",
        "false",
        "no",
        "off",
    }
    secure_cookie = str(os.environ.get("SESSION_COOKIE_SECURE", "1")).strip().lower() not in {
        "0",
        "false",
        "no",
        "off",
    }
    origins = [
        item.strip().rstrip("/")
        for item in os.environ.get("WEBAUTHN_ORIGINS", "").split(",")
        if item.strip()
    ]
    admin_base_url = os.environ.get("ADMIN_BASE_URL", "").strip().rstrip("/")
    if not admin_base_url and origins:
        admin_base_url = origins[0]
    public_base_url = os.environ.get("PUBLIC_BASE_URL", "").strip().rstrip("/")
    gallery_limit = max(1, int(os.environ.get("GALLERY_LIMIT", "100") or 100))
    assistant_config = content_assistant.AssistantConfig.from_mapping(os.environ)
    app.config.from_mapping(
        SECRET_KEY=os.environ.get("SECRET_KEY", "dev-secret-change-me"),
        DATABASE_URL=os.environ.get("DATABASE_URL", ""),
        AUTO_MIGRATE=auto_migrate,
        # 原始图片 2MB、计划书 PDF 10MB 上限由 media.py 校验；预处理助手允许
        # 一次上传多个参考文件，因此为它保留更大的 multipart 请求上限。
        MAX_CONTENT_LENGTH=max(
            media.MAX_DOCUMENT_BYTES + 128 * 1024,
            assistant_config.max_total_bytes + 1024 * 1024,
        ),
        WEBAUTHN_RP_ID=os.environ.get("WEBAUTHN_RP_ID", "mycc-ites.top"),
        WEBAUTHN_RP_NAME=os.environ.get("WEBAUTHN_RP_NAME", "ITES 管理台"),
        WEBAUTHN_ORIGINS=origins,
        ADMIN_BASE_URL=admin_base_url,
        PUBLIC_BASE_URL=public_base_url,
        SESSION_IDLE_MINUTES=int(os.environ.get("SESSION_IDLE_MINUTES", "30")),
        SESSION_ABSOLUTE_HOURS=int(os.environ.get("SESSION_ABSOLUTE_HOURS", "12")),
        SESSION_COOKIE_SECURE=secure_cookie,
        ADMIN_COOKIE_NAME=os.environ.get("ADMIN_COOKIE_NAME", "")
        or ("__Host-admin_session" if secure_cookie else "admin_session"),
        SMTP_HOST=os.environ.get("SMTP_HOST", ""),
        SMTP_PORT=int(os.environ.get("SMTP_PORT", "0") or 0),
        SMTP_SECURITY=os.environ.get("SMTP_SECURITY", "starttls"),
        SMTP_USERNAME=os.environ.get("SMTP_USERNAME", ""),
        SMTP_PASSWORD=os.environ.get("SMTP_PASSWORD", ""),
        SMTP_FROM=os.environ.get("SMTP_FROM", ""),
        SMTP_TIMEOUT=int(os.environ.get("SMTP_TIMEOUT", "10") or 10),
        SMTP_MAX_ATTEMPTS=int(os.environ.get("SMTP_MAX_ATTEMPTS", "6") or 6),
        SMTP_RETRY_BASE_SECONDS=int(os.environ.get("SMTP_RETRY_BASE_SECONDS", "30") or 30),
        SMTP_RETRY_MAX_SECONDS=int(os.environ.get("SMTP_RETRY_MAX_SECONDS", "3600") or 3600),
        SMTP_POLL_SECONDS=int(os.environ.get("SMTP_POLL_SECONDS", "15") or 15),
        SMTP_BATCH_SIZE=int(os.environ.get("SMTP_BATCH_SIZE", "20") or 20),
        CONTACT_NOTIFY_TO=os.environ.get("CONTACT_NOTIFY_TO", ""),
        GALLERY_LIMIT=gallery_limit,
        OCGA_API_BASE=assistant_config.api_base,
        OCGA_API_KEY=assistant_config.api_key,
        OCGA_MODEL=assistant_config.model,
        OCGA_TIMEOUT_SECONDS=assistant_config.timeout_seconds,
        OCGA_MAX_TOKENS=assistant_config.max_tokens,
        OCGA_MAX_INPUT_CHARS=assistant_config.max_input_chars,
        ASSISTANT_MAX_FILES=assistant_config.max_files,
        ASSISTANT_MAX_FILE_BYTES=assistant_config.max_file_bytes,
        ASSISTANT_MAX_TOTAL_BYTES=assistant_config.max_total_bytes,
    )
    if test_config:
        app.config.update(test_config)

    # 上传文件与运行时数据目录；生产环境通过 ITES_INSTANCE_PATH 指向可写目录。
    instance_dir = Path(app.instance_path)
    uploads_dir = instance_dir / "uploads"
    try:
        instance_dir.mkdir(parents=True, exist_ok=True)
        uploads_dir.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise RuntimeError(
            f"无法创建 ITES 实例目录 {instance_dir}（{exc}）；"
            "请把 ITES_INSTANCE_PATH 指向服务用户可写的目录"
        ) from exc
    if not os.access(uploads_dir, os.W_OK):
        raise RuntimeError(
            f"ITES 上传目录不可写: {uploads_dir}；请修正目录权限或设置 ITES_INSTANCE_PATH"
        )
    app.logger.info("instance path: %s", instance_dir)

    db.init_app(app)
    notifications.init_app(app)
    app.cli.add_command(admin_cli)
    media.register_cli(app)

    app.url_map.converters["staticpath"] = StaticPathConverter

    app.register_blueprint(api_bp, url_prefix="/api")
    app.register_blueprint(admin_bp)

    def send_page(filename: str, status: int = 200):
        if not (DIST_DIR / filename).is_file():
            return (
                "Frontend is not built yet. Run `npm run build` in frontend/.",
                503,
                {"Content-Type": "text/plain; charset=utf-8"},
            )
        return send_from_directory(str(DIST_DIR), filename), status

    def send_work_page(detail: dict, status: int = 200):
        path = DIST_DIR / "work.html"
        if not path.is_file():
            return send_page("work.html", status)
        text = path.read_text(encoding="utf-8")
        cover_image = str(detail.get("cover_image") or "").strip()
        if cover_image.startswith(("/uploads/", "/media/")):
            srcset = str(detail.get("cover_image_srcset") or "").strip()
            alt = f"{detail.get('title', '作品')}项目展示图"
            srcset_attr = (
                f' srcset="{html.escape(srcset, quote=True)}"'
                ' sizes="(max-width: 960px) 100vw, 68vw"'
                if srcset
                else ""
            )
            visual = (
                '<div class="work-hero-visual work-hero-visual--photo">'
                f'<img class="work-hero-image" src="{html.escape(cover_image, quote=True)}"'
                f'{srcset_attr} alt="{html.escape(alt, quote=True)}"'
                ' decoding="async" fetchpriority="high" />'
                "</div>"
            )
            text = text.replace(
                "work-hero--art work-hero--initial",
                "work-hero--photo work-hero--initial",
                1,
            )
            text = WORK_HERO_VISUAL_RE.sub(lambda _match: visual, text, count=1)
        return app.make_response((text, status, {"Content-Type": "text/html; charset=utf-8"}))

    for route, filename in PAGE_FILES.items():
        endpoint = "page_" + filename.removesuffix(".html").replace("-", "_")
        app.add_url_rule(
            route,
            endpoint=endpoint,
            view_func=lambda f=filename: send_page(f),
        )

    for route, filename, validator, endpoint in DETAIL_ROUTES:

        def view(slug: str, f=filename, validate=validator, kind=endpoint):
            preview_token = request.args.get("preview", "").strip()
            if preview_token:
                try:
                    preview = auth.read_preview_token(preview_token)
                except auth.AuthError:
                    return send_page("404.html", 404)
                if preview.get("kind") != kind:
                    return send_page("404.html", 404)
                data = content_repo.preview_payload(kind, preview.get("id"))
                if data is None or data.get("slug") != slug:
                    return send_page("404.html", 404)
                if kind == "works":
                    return send_work_page(data)
                return send_page(f)
            detail = validate(slug)
            if detail is None:
                return send_page("404.html", 404)
            if kind == "works":
                return send_work_page(detail)
            return send_page(f)

        app.add_url_rule(route, endpoint=f"detail_{endpoint}", view_func=view)

    @app.get("/api")
    def api_root():
        return _api_not_found()

    @app.get("/assets/<path:filename>")
    def assets(filename: str):
        return send_from_directory(str(DIST_DIR / "assets"), filename)

    @app.get("/uploads/<path:filename>")
    def uploads(filename: str):
        immutable = media.is_content_addressed(filename)
        max_age = 31536000 if immutable else 3600
        response = send_from_directory(
            str(Path(app.instance_path) / "uploads"), filename, max_age=max_age
        )
        response.headers["Cache-Control"] = (
            "public, max-age=31536000, immutable" if immutable else "public, max-age=3600"
        )
        return response

    @app.get("/api/work-files/<filename>")
    def work_file_download(filename: str):
        if not re.fullmatch(r"[0-9a-f]{64}\.pdf", filename):
            return _api_not_found()
        row = (
            db.get_db()
            .execute(
                """
                SELECT original_name
                FROM media
                WHERE filename = %s AND kind = 'document'
                """,
                (filename,),
            )
            .fetchone()
        )
        if row is None:
            return _api_not_found()
        return send_from_directory(
            str(uploads_dir),
            filename,
            as_attachment=True,
            download_name=row["original_name"] or filename,
            max_age=0,
        )

    @app.get("/robots.txt")
    def robots():
        return send_from_directory(str(DIST_DIR), "robots.txt")

    @app.get("/sitemap.xml")
    def sitemap():
        base_url = str(app.config.get("PUBLIC_BASE_URL", "") or "").strip().rstrip("/")
        if not base_url:
            base_url = str(content_repo.site_payload().get("base_url") or "").strip().rstrip("/")
        if not base_url:
            base_url = "https://www.mycc-ites.top"
        lines = [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ]
        for entry in content_repo.sitemap_entries():
            path = str(entry["path"] or "/")
            location = f"{base_url}/" if path == "/" else f"{base_url}{path}"
            lastmod = str(entry.get("lastmod") or "")
            lastmod_xml = f"<lastmod>{html.escape(lastmod)}</lastmod>" if lastmod else ""
            lines.append(
                f"  <url><loc>{html.escape(location, quote=True)}</loc>{lastmod_xml}</url>"
            )
        lines.append("</urlset>")
        response = app.response_class(
            "\n".join(lines) + "\n",
            status=200,
            mimetype="application/xml",
        )
        response.headers["Cache-Control"] = "public, max-age=300"
        return response

    @app.get("/<staticpath:filename>")
    def static_files(filename: str):
        candidate = DIST_DIR / filename
        if candidate.is_file():
            return send_from_directory(str(DIST_DIR), filename)
        return send_page("404.html", 404)

    @app.errorhandler(404)
    def not_found(error):
        if _is_api_path():
            return _api_not_found()
        return send_page("404.html", 404)

    @app.errorhandler(405)
    def method_not_allowed(error):
        if _is_api_path():
            return (
                jsonify(
                    ok=False,
                    error={"code": "method_not_allowed", "message": "请求方法不允许"},
                ),
                405,
            )
        return send_page("404.html", 404)

    @app.errorhandler(413)
    def payload_too_large(error):
        if _is_api_path():
            return (
                jsonify(
                    ok=False,
                    error={"code": "payload_too_large", "message": "请求体过大"},
                ),
                413,
            )
        return send_page("404.html", 413)

    @app.before_request
    def reject_encoded_path_separators():
        # 部分 WSGI 服务器会把 %2f 解码进 PATH_INFO；为保证路由、日志与
        # 限流看到的是同一路径，含编码分隔符的请求一律拒绝。
        raw = request.environ.get("RAW_URI") or request.environ.get("REQUEST_URI") or ""
        path = raw.split("?", 1)[0].lower()
        if "%2f" in path or "%5c" in path:
            if _is_api_path():
                return (
                    jsonify(
                        ok=False,
                        error={"code": "invalid_path", "message": "请求路径包含非法字符"},
                    ),
                    400,
                )
            return (
                "请求路径包含非法字符",
                400,
                {"Content-Type": "text/plain; charset=utf-8"},
            )
        return None

    @app.after_request
    def security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; "
            "worker-src 'self'; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; "
            "connect-src 'self' https://cloudflareinsights.com; base-uri 'self'; form-action 'self'; "
            "frame-ancestors 'self'",
        )
        if response.status_code == 404:
            # 错误页不缓存，避免 CDN / 浏览器长期保留失效路径。
            response.headers["Cache-Control"] = "no-store"
        elif request.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        elif request.path.startswith("/assets/"):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        elif response.mimetype == "text/html":
            response.headers["Cache-Control"] = "no-cache"
        return response

    return app


def _is_api_path() -> bool:
    return request.path == "/api" or request.path.startswith("/api/")


def _api_not_found():
    return (
        jsonify(ok=False, error={"code": "not_found", "message": "接口不存在"}),
        404,
    )
