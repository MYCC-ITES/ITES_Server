"""Application factory for the ITES site and JSON API."""

from __future__ import annotations

import os
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory

from . import content, db
from .api import api_bp

BASE_DIR = Path(__file__).resolve().parent
DIST_DIR = BASE_DIR.parent / "frontend" / "dist"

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
    ("/works/<slug>", "work.html", content.get_work, "works"),
    ("/news/<slug>", "news-detail.html", content.get_news, "news"),
    ("/team/<slug>", "team-detail.html", content.get_team, "team"),
]


def create_app(test_config: dict | None = None) -> Flask:
    app = Flask(__name__, instance_relative_config=True, static_folder=None)
    app.json.ensure_ascii = False

    database_env = os.environ.get("DATABASE_PATH")
    if database_env:
        database_path = Path(database_env).expanduser()
        if not database_path.is_absolute():
            database_path = BASE_DIR.parent / database_path
    else:
        database_path = Path(app.instance_path) / "messages.db"

    app.config.from_mapping(
        SECRET_KEY=os.environ.get("SECRET_KEY", "dev-secret-change-me"),
        DATABASE=str(database_path),
        MAX_CONTENT_LENGTH=32 * 1024,
    )
    if test_config:
        app.config.update(test_config)

    Path(app.instance_path).mkdir(parents=True, exist_ok=True)
    Path(app.config["DATABASE"]).parent.mkdir(parents=True, exist_ok=True)

    db.init_app(app)
    with app.app_context():
        db.init_db()

    app.register_blueprint(api_bp, url_prefix="/api")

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

        def view(slug: str, f=filename, validate=validator):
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

    @app.get("/favicon.svg")
    def favicon():
        return send_from_directory(str(DIST_DIR), "favicon.svg")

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
            "default-src 'self'; script-src 'self'; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; "
            "connect-src 'self'; base-uri 'self'; form-action 'self'; "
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
