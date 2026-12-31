"""Recruitment content, applications and progress timeline."""

from __future__ import annotations

import secrets
import uuid
from datetime import date, datetime
from typing import Any

from psycopg import sql

from . import content, db

APPLICATION_STATUSES = (
    "submitted",
    "reviewing",
    "interview",
    "admitted",
    "waitlisted",
    "rejected",
    "withdrawn",
)


def _iso(value: Any) -> Any:
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    return value


def recruitment_payload() -> dict[str, Any]:
    row = db.get_db().execute("SELECT data FROM pages WHERE key = 'recruitment'").fetchone()
    data = row["data"] if row and isinstance(row["data"], dict) else content.RECRUITMENT
    application = data.get("application")
    if not isinstance(application, dict):
        application = {}
    return {
        **data,
        "application": {
            **application,
            "open": bool(application.get("open", True)),
        },
    }


def _application_no() -> str:
    return f"ITES-{date.today().year}-{secrets.token_hex(3).upper()}"


def create_application(data: dict[str, Any]) -> dict[str, Any]:
    conn = db.get_db()
    with conn.transaction():
        row = None
        for _ in range(5):
            row = conn.execute(
                """
                INSERT INTO recruitment_applications (
                    application_no, name, student_id, email, phone, grade, major,
                    direction, skills, motivation
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (application_no) DO NOTHING
                RETURNING id, application_no, status, created_at
                """,
                (
                    _application_no(),
                    data["name"],
                    data.get("student_id", ""),
                    data["email"],
                    data.get("phone", ""),
                    data["grade"],
                    data["major"],
                    data["direction"],
                    data.get("skills", ""),
                    data["motivation"],
                ),
            ).fetchone()
            if row is not None:
                break
        if row is None:
            raise RuntimeError("无法生成唯一报名编号")
        conn.execute(
            """
            INSERT INTO recruitment_application_events (
                application_id, status, note
            )
            VALUES (%s, 'submitted', '报名表已提交，等待初步审核。')
            """,
            (row["id"],),
        )
    return {
        "application_no": row["application_no"],
        "status": row["status"],
        "created_at": _iso(row["created_at"]),
    }


def _public_application(row) -> dict[str, Any]:
    return {
        "application_no": row["application_no"],
        "name": row["name"],
        "direction": row["direction"],
        "status": row["status"],
        "status_note": row["status_note"],
        "created_at": _iso(row["created_at"]),
        "updated_at": _iso(row["updated_at"]),
    }


def _events(
    conn,
    application_id: int,
    *,
    include_actor: bool = False,
) -> list[dict[str, Any]]:
    if include_actor:
        rows = conn.execute(
            """
            SELECT e.id, e.status, e.note, e.created_at, a.handle AS actor
            FROM recruitment_application_events e
            LEFT JOIN admins a ON a.id = e.actor_admin_id
            WHERE e.application_id = %s
            ORDER BY e.created_at, e.id
            """,
            (application_id,),
        ).fetchall()
    else:
        rows = conn.execute(
            """
            SELECT id, status, note, created_at
            FROM recruitment_application_events
            WHERE application_id = %s
            ORDER BY created_at, id
            """,
            (application_id,),
        ).fetchall()
    events: list[dict[str, Any]] = []
    for row in rows:
        event = {
            "id": int(row["id"]),
            "status": row["status"],
            "note": row["note"],
            "created_at": _iso(row["created_at"]),
        }
        if include_actor:
            event["actor"] = row["actor"]
        events.append(event)
    return events


def query_application_progress(application_no: str, email: str) -> dict[str, Any] | None:
    conn = db.get_db()
    row = conn.execute(
        """
        SELECT id, application_no, name, direction, status, status_note,
               created_at, updated_at
        FROM recruitment_applications
        WHERE application_no = %s AND lower(email) = lower(%s)
        """,
        (application_no.strip().upper(), email.strip()),
    ).fetchone()
    if row is None:
        return None
    return {**_public_application(row), "events": _events(conn, int(row["id"]))}


def _admin_application_row(row) -> dict[str, Any]:
    return {
        "id": int(row["id"]),
        "application_no": row["application_no"],
        "name": row["name"],
        "student_id": row["student_id"],
        "email": row["email"],
        "phone": row["phone"],
        "grade": row["grade"],
        "major": row["major"],
        "direction": row["direction"],
        "skills": row["skills"],
        "motivation": row["motivation"],
        "status": row["status"],
        "status_note": row["status_note"],
        "created_at": _iso(row["created_at"]),
        "updated_at": _iso(row["updated_at"]),
    }


def admin_applications(
    *,
    status: str = "",
    query: str = "",
    page: int = 1,
    page_size: int = 20,
) -> dict[str, Any]:
    conn = db.get_db()
    page = max(1, int(page or 1))
    page_size = min(100, max(1, int(page_size or 20)))
    query = str(query or "").strip()[:100]
    status = str(status or "").strip()
    clauses = [sql.SQL("TRUE")]
    params: list[Any] = []
    if status:
        clauses.append(sql.SQL("status = %s"))
        params.append(status)
    if query:
        pattern = f"%{query}%"
        clauses.append(
            sql.SQL(
                "(application_no ILIKE %s OR name ILIKE %s OR email ILIKE %s "
                "OR student_id ILIKE %s OR major ILIKE %s OR direction ILIKE %s)"
            )
        )
        params.extend([pattern] * 6)
    where_sql = sql.SQL(" AND ").join(clauses)
    count_query = sql.SQL("SELECT count(*) AS n FROM recruitment_applications WHERE {}").format(
        where_sql
    )
    total = int(conn.execute(count_query, params).fetchone()["n"])
    pages = max(1, (total + page_size - 1) // page_size)
    page = min(page, pages)
    rows_query = sql.SQL(
        """
        SELECT id, application_no, name, student_id, email, phone, grade, major,
               direction, skills, motivation, status, status_note, created_at, updated_at
        FROM recruitment_applications
        WHERE {}
        ORDER BY id DESC
        LIMIT %s OFFSET %s
        """
    ).format(where_sql)
    rows = conn.execute(
        rows_query,
        (*params, page_size, (page - 1) * page_size),
    ).fetchall()
    status_rows = conn.execute(
        """
        SELECT status, count(*) AS n
        FROM recruitment_applications
        GROUP BY status
        """
    ).fetchall()
    return {
        "items": [_admin_application_row(row) for row in rows],
        "total": total,
        "page": page,
        "pages": pages,
        "page_size": page_size,
        "status": status,
        "query": query,
        "status_counts": {row["status"]: int(row["n"]) for row in status_rows},
    }


def admin_application(application_id: int) -> dict[str, Any] | None:
    conn = db.get_db()
    row = conn.execute(
        """
        SELECT id, application_no, name, student_id, email, phone, grade, major,
               direction, skills, motivation, status, status_note, created_at, updated_at
        FROM recruitment_applications
        WHERE id = %s
        """,
        (application_id,),
    ).fetchone()
    if row is None:
        return None
    return {
        **_admin_application_row(row),
        "events": _events(conn, application_id, include_actor=True),
    }


def update_application_status(
    application_id: int,
    status: str,
    note: str,
    actor_id: uuid.UUID | None,
) -> dict[str, Any] | None:
    conn = db.get_db()
    with conn.transaction():
        row = conn.execute(
            """
            UPDATE recruitment_applications
            SET status = %s, status_note = %s
            WHERE id = %s
            RETURNING id
            """,
            (status, note, application_id),
        ).fetchone()
        if row is None:
            return None
        conn.execute(
            """
            INSERT INTO recruitment_application_events (
                application_id, status, note, actor_admin_id
            )
            VALUES (%s, %s, %s, %s)
            """,
            (application_id, status, note, actor_id),
        )
    return admin_application(application_id)
