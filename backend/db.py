"""PostgreSQL helpers, schema migrations and seed data."""

from __future__ import annotations

import atexit
import hashlib
import logging
import sqlite3
import time
from datetime import date, datetime, timezone
from datetime import time as dt_time
from pathlib import Path
from typing import Any

import click
import psycopg
from flask import current_app, g
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

from . import content

MIGRATIONS_DIR = Path(__file__).resolve().parent / "migrations"
MIGRATION_LOCK_KEY = 0x49544553  # 'ITES'

logger = logging.getLogger(__name__)


class DatabaseError(RuntimeError):
    """Raised when the database is not configured or cannot be prepared."""


def _dsn(app=None) -> str:
    app = app or current_app
    dsn = app.config.get("DATABASE_URL", "")
    if not dsn:
        raise DatabaseError(
            "DATABASE_URL 未配置。请在 /etc/ites/ites.conf 设置 ITES_DATABASE_URL，"
            "然后执行 sudo ites restart（ites 会同步到项目 .env）。"
        )
    return dsn


def _connect(dsn: str, *, autocommit: bool = False) -> psycopg.Connection:
    return psycopg.connect(
        dsn,
        autocommit=autocommit,
        row_factory=dict_row,
        options="-c TimeZone=UTC",
    )


def _discover_migrations() -> list[tuple[str, Path, str]]:
    if not MIGRATIONS_DIR.is_dir():
        raise DatabaseError(f"迁移目录不存在：{MIGRATIONS_DIR}")
    migrations: list[tuple[str, Path, str]] = []
    for path in sorted(MIGRATIONS_DIR.glob("*.sql")):
        version = path.name.split("_", 1)[0]
        if len(version) != 4 or not version.isdigit():
            raise DatabaseError(f"迁移文件名必须以 4 位编号开头：{path.name}")
        checksum = hashlib.sha256(path.read_bytes()).hexdigest()
        migrations.append((version, path, checksum))
    if not migrations:
        raise DatabaseError(f"迁移目录中没有 .sql 文件：{MIGRATIONS_DIR}")
    versions = [version for version, _, _ in migrations]
    if len(versions) != len(set(versions)):
        raise DatabaseError("迁移编号重复，请检查 backend/migrations/")
    return migrations


def migrate(conn: psycopg.Connection) -> list[str]:
    """Apply pending migrations under a PostgreSQL advisory lock."""
    applied_versions: list[str] = []
    conn.execute("SET statement_timeout = '60s'")
    conn.execute("SELECT pg_advisory_lock(%s)", (MIGRATION_LOCK_KEY,))
    try:
        conn.execute("SET statement_timeout = 0")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version      text PRIMARY KEY,
                name         text NOT NULL,
                checksum     text NOT NULL,
                applied_at   timestamptz NOT NULL DEFAULT now(),
                execution_ms integer NOT NULL
            )
            """
        )
        rows = conn.execute("SELECT version, checksum FROM schema_migrations").fetchall()
        applied = {row["version"]: row["checksum"] for row in rows}

        for version, path, checksum in _discover_migrations():
            if version in applied:
                if applied[version] != checksum:
                    raise DatabaseError(
                        f"已应用的迁移被修改：{path.name}；"
                        "请恢复文件或追加新的迁移，不要改历史迁移。"
                    )
                continue

            sql = path.read_text(encoding="utf-8")
            started = time.monotonic()
            with conn.transaction():
                conn.execute(sql)
                conn.execute(
                    """
                    INSERT INTO schema_migrations
                        (version, name, checksum, execution_ms)
                    VALUES (%s, %s, %s, %s)
                    """,
                    (version, path.name, checksum, int((time.monotonic() - started) * 1000)),
                )
            applied_versions.append(path.name)
            logger.info("applied migration %s", path.name)
    finally:
        try:
            conn.execute("SELECT pg_advisory_unlock(%s)", (MIGRATION_LOCK_KEY,))
        except Exception:  # pragma: no cover - best effort unlock
            logger.exception("failed to release migration advisory lock")
    return applied_versions


def _json(value: Any) -> Jsonb:
    return Jsonb(value)


def _seed_pages(conn: psycopg.Connection) -> None:
    pages = {
        "site": content.site_payload(),
        "home": {
            "hero": content.HERO,
            "chips": content.INFO_CHIPS,
            "features": content.FEATURES,
            "cta": content.ABOUT["cta"],
        },
        "about": content.ABOUT,
        "achievements": content.ACHIEVEMENTS,
        "recruitment": content.RECRUITMENT,
        "easter_egg": content.EASTER_EGG,
    }
    for key, data in pages.items():
        conn.execute(
            """
            INSERT INTO pages (key, data)
            VALUES (%s, %s)
            ON CONFLICT (key) DO NOTHING
            """,
            (key, _json(data)),
        )


def _work_id(conn: psycopg.Connection, slug: str) -> int | None:
    row = conn.execute(
        "SELECT id FROM works WHERE slug = %s AND deleted_at IS NULL", (slug,)
    ).fetchone()
    return int(row["id"]) if row else None


def _seed_works(conn: psycopg.Connection) -> None:
    for index, work in enumerate(content.WORKS):
        plans = work.get("plans")
        if not isinstance(plans, list):
            plans = [work["plan"]] if isinstance(work.get("plan"), dict) and work["plan"] else []
        row = conn.execute(
            """
            INSERT INTO works (
                slug, title, summary, year, featured, cover, gallery, plan, plans, accent,
                body, meta, results, status, sort_order, published_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'published', %s, now())
            ON CONFLICT (slug) WHERE deleted_at IS NULL DO NOTHING
            RETURNING id
            """,
            (
                work["slug"],
                work["title"],
                work["summary"],
                work["year"],
                bool(work.get("featured", False)),
                work.get("cover", "grid"),
                _json(work.get("gallery", [])),
                _json(work.get("plan", {})),
                _json(plans),
                work.get("accent", "pink"),
                _json(work.get("body", [])),
                _json(work.get("meta", [])),
                _json(work.get("results", [])),
                index,
            ),
        ).fetchone()
        if row is None:
            continue
        work_id = int(row["id"])
        for tag in work.get("tags", []):
            conn.execute(
                "INSERT INTO tags (name) VALUES (%s) ON CONFLICT (name) DO NOTHING",
                (tag,),
            )
            tag_row = conn.execute("SELECT id FROM tags WHERE name = %s", (tag,)).fetchone()
            if tag_row:
                conn.execute(
                    """
                    INSERT INTO work_tags (work_id, tag_id)
                    VALUES (%s, %s)
                    ON CONFLICT DO NOTHING
                    """,
                    (work_id, tag_row["id"]),
                )


def _seed_news(conn: psycopg.Connection) -> None:
    for index, item in enumerate(content.NEWS):
        try:
            published_at = datetime.combine(
                date.fromisoformat(item["date"]), dt_time.min, tzinfo=timezone.utc
            )
        except (KeyError, ValueError):
            published_at = datetime.now(timezone.utc)
        conn.execute(
            """
            INSERT INTO news (
                slug, title, date, category, summary, featured, accent,
                image, image_alt, image_caption, body,
                status, sort_order, published_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                    'published', %s, %s)
            ON CONFLICT (slug) WHERE deleted_at IS NULL DO NOTHING
            """,
            (
                item["slug"],
                item["title"],
                item["date"],
                item["category"],
                item["summary"],
                bool(item.get("featured", False)),
                item.get("accent", "pink"),
                item.get("image"),
                item.get("image_alt"),
                item.get("image_caption"),
                _json(item.get("body", [])),
                index,
                published_at,
            ),
        )


def _seed_team(conn: psycopg.Connection) -> None:
    for index, member in enumerate(content.TEAM):
        bio = member.get("bio", "")
        body = member.get("body") or (
            [{"heading": "", "paragraphs": [bio], "bullets": []}] if bio else []
        )
        row = conn.execute(
            """
            INSERT INTO team_members (
                slug, name, role, grade, initials, accent, bio, body, skills,
                status, sort_order
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'published', %s)
            ON CONFLICT (slug) WHERE deleted_at IS NULL DO NOTHING
            RETURNING id
            """,
            (
                member["slug"],
                member["name"],
                member["role"],
                member["grade"],
                member["initials"],
                member.get("accent", "pink"),
                bio,
                _json(body),
                _json(member.get("skills", [])),
                index,
            ),
        ).fetchone()
        if row is None:
            continue
        member_id = int(row["id"])
        for project_slug in member.get("project_slugs", []):
            work_id = _work_id(conn, project_slug)
            if work_id is not None:
                conn.execute(
                    """
                    INSERT INTO member_projects (member_id, work_id)
                    VALUES (%s, %s)
                    ON CONFLICT DO NOTHING
                    """,
                    (member_id, work_id),
                )


def seed_content(conn: psycopg.Connection) -> None:
    """Insert the initial content from content.py, never overwriting edits."""
    with conn.transaction():
        _seed_pages(conn)
        _seed_works(conn)
        _seed_news(conn)
        _seed_team(conn)
        conn.execute(
            "INSERT INTO content_version (id, version) VALUES (1, 1) ON CONFLICT (id) DO NOTHING"
        )
    from . import content_repo

    content_repo.rebuild_search_index(conn)


def bootstrap(app) -> list[str]:
    """Run migrations and seed data at application startup."""
    dsn = _dsn(app)
    try:
        with _connect(dsn, autocommit=True) as conn:
            applied = migrate(conn)
            seed_content(conn)
            return applied
    except psycopg.OperationalError as exc:
        raise DatabaseError(f"无法连接 PostgreSQL：{exc}") from exc


def init_app(app) -> None:
    dsn = _dsn(app)
    if app.config.get("AUTO_MIGRATE", True):
        applied = bootstrap(app)
        if applied:
            app.logger.info("applied migrations: %s", ", ".join(applied))

    try:
        pool = ConnectionPool(
            dsn,
            min_size=1,
            max_size=5,
            open=False,
            kwargs={"row_factory": dict_row, "options": "-c TimeZone=UTC"},
        )
        pool.open(wait=True, timeout=15)
    except Exception as exc:  # pragma: no cover - startup failure path
        raise DatabaseError(f"无法建立 PostgreSQL 连接池：{exc}") from exc

    app.extensions["ites_db_pool"] = pool

    def close_pool_at_exit() -> None:
        try:
            pool.close()
        except Exception:  # pragma: no cover - best effort during shutdown
            pass

    atexit.register(close_pool_at_exit)
    app.teardown_appcontext(close_db)
    app.cli.add_command(init_db_command)
    app.cli.add_command(import_sqlite_command)
    app.cli.add_command(seed_command)
    app.cli.add_command(list_messages_command)
    app.cli.add_command(prune_messages_command)


def get_db() -> psycopg.Connection:
    if "db" not in g:
        pool: ConnectionPool = current_app.extensions["ites_db_pool"]
        g.db = pool.getconn()
    return g.db


def close_db(exception: BaseException | None = None) -> None:
    db = g.pop("db", None)
    if db is None:
        return
    pool: ConnectionPool | None = current_app.extensions.get("ites_db_pool")
    try:
        # End any open transaction; handlers commit explicitly.
        db.rollback()
    finally:
        if pool is not None:
            pool.putconn(db)


@click.command("init-db")
def init_db_command() -> None:
    """Apply migrations and seed the initial content."""
    with _connect(_dsn(), autocommit=True) as conn:
        applied = migrate(conn)
        seed_content(conn)
    click.echo(f"Initialized PostgreSQL schema. Applied: {', '.join(applied) or 'none'}")


@click.command("seed")
def seed_command() -> None:
    """Insert any missing seed content from content.py."""
    with _connect(_dsn(), autocommit=True) as conn:
        seed_content(conn)
    click.echo("Seed content ensured.")


@click.command("import-sqlite")
@click.argument("path", default="instance/messages.db")
def import_sqlite_command(path: str) -> None:
    """Import old SQLite contact messages (idempotent via legacy_id)."""
    source = Path(path)
    if not source.is_absolute():
        source = Path(current_app.root_path).parent / source
    if not source.is_file():
        raise click.ClickException(f"SQLite 文件不存在：{source}")

    with sqlite3.connect(source) as sqlite_db:
        rows = sqlite_db.execute(
            "SELECT id, name, email, subject, message, created_at FROM messages ORDER BY id"
        ).fetchall()

    imported = 0
    with _connect(_dsn(), autocommit=True) as conn:
        for row in rows:
            cursor = conn.execute(
                """
                INSERT INTO messages (legacy_id, name, email, subject, message, created_at)
                VALUES (%s, %s, %s, %s, %s, %s)
                ON CONFLICT (legacy_id) DO NOTHING
                """,
                (row[0], row[1], row[2], row[3], row[4], row[5]),
            )
            imported += cursor.rowcount
    click.echo(f"Imported {imported} message(s) from {source}")


@click.command("list-messages")
def list_messages_command() -> None:
    """Print recent contact messages (without the message body)."""
    with _connect(_dsn(), autocommit=True) as conn:
        rows = conn.execute(
            """
            SELECT id, name, email, subject, created_at
            FROM messages
            ORDER BY id DESC
            LIMIT 50
            """
        ).fetchall()
    if not rows:
        click.echo("No messages yet.")
        return
    click.echo(f"{'ID':>4}  {'CREATED AT':<19}  {'NAME':<12}  {'EMAIL':<28}  SUBJECT")
    for row in rows:
        click.echo(
            f"{row['id']:>4}  {str(row['created_at'])[:19]:<19}  "
            f"{row['name']:<12}  {row['email']:<28}  {row['subject']}"
        )


@click.command("prune-messages")
@click.option(
    "--days",
    type=click.IntRange(min=1),
    default=365,
    show_default=True,
    help="仅处理归档时间早于该天数的留言。",
)
@click.option("--delete", "delete_rows", is_flag=True, help="实际删除；默认仅预演。")
def prune_messages_command(days: int, delete_rows: bool) -> None:
    """Preview or permanently delete old archived contact messages."""
    with _connect(_dsn(), autocommit=True) as conn:
        if delete_rows:
            rows = conn.execute(
                """
                DELETE FROM messages
                WHERE archived_at IS NOT NULL
                  AND archived_at < now() - make_interval(days => %s)
                RETURNING id
                """,
                (days,),
            ).fetchall()
            count = len(rows)
            verb = "Deleted"
        else:
            count = conn.execute(
                """
                SELECT count(*) AS n
                FROM messages
                WHERE archived_at IS NOT NULL
                  AND archived_at < now() - make_interval(days => %s)
                """,
                (days,),
            ).fetchone()["n"]
            verb = "Matched"
    click.echo(f"{verb} {count} archived message(s) older than {days} day(s).")
