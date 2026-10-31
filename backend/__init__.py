"""Application factory for the ITES site and JSON API."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory

from . import auth, content_repo, db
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
}

DETAIL_ROUTES = [
    ("/works/<slug>", "work.html", content_repo.work_detail, "works"),
    ("/news/<slug>", "news-detail.html", content_repo.news_detail, "news"),
    ("/team/<slug>", "team-detail.html", content_repo.team_detail, "team"),
]


def create_app(test_config: dict | None = None) -> Flask:
    app = Flask(__name__, instance_relative_config=True, static_folder=None)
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
    app.config.from_mapping(
        SECRET_KEY=os.environ.get("SECRET_KEY", "dev-secret-change-me"),
        DATABASE_URL=os.environ.get("DATABASE_URL", ""),
        AUTO_MIGRATE=auto_migrate,
        MAX_CONTENT_LENGTH=2 * 1024 * 1024,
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
    )
    if test_config:
        app.config.update(test_config)

    # 上传目录将来放 instance/uploads；数据库由 PostgreSQL 托管。
    Path(app.instance_path).mkdir(parents=True, exist_ok=True)

    db.init_app(app)
    app.cli.add_command(admin_cli)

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
                return send_page(f)
            if validate(slug) is None:
                return send_page("404.html", 404)
            return send_page(f)

        app.add_url_rule(route, endpoint=f"detail_{endpoint}", view_func=view)

    @app.get("/api")
    def api_root():
        return _api_not_found()

    @app.get("/assets/<path:filename>")
    def assets(filename: str):
        return send_from_directory(str(DIST_DIR / "assets"), filename)

    @app.get("/robots.txt")
    def robots():
        return send_from_directory(str(DIST_DIR), "robots.txt")

    @app.get("/sitemap.xml")
    def sitemap():
        return send_from_directory(str(DIST_DIR), "sitemap.xml")

    @app.get("/<path:filename>")
    def static_files(filename: str):
        if filename == "api" or filename.startswith("api/"):
            return _api_not_found()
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

    @app.after_request
    def security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; "
            "connect-src 'self' https://cloudflareinsights.com; base-uri 'self'; form-action 'self'; "
            "frame-ancestors 'self'",
        )
        if request.path.startswith("/api/"):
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
