"""SQLite helpers for the contact form."""

from __future__ import annotations

import sqlite3

import click
from flask import current_app, g


def get_db() -> sqlite3.Connection:
    if "db" not in g:
        connection = sqlite3.connect(
            current_app.config["DATABASE"],
            detect_types=sqlite3.PARSE_DECLTYPES,
        )
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA busy_timeout=5000")
        g.db = connection
    return g.db


def close_db(exception: BaseException | None = None) -> None:
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db() -> None:
    db = get_db()
    with current_app.open_resource("schema.sql") as schema_file:
        db.executescript(schema_file.read().decode("utf-8"))
    db.commit()


@click.command("init-db")
def init_db_command() -> None:
    """Create the messages table if it does not exist."""
    init_db()
    click.echo("Initialized the database.")


@click.command("list-messages")
def list_messages_command() -> None:
    """Print recent contact messages (without the message body)."""
    rows = get_db().execute(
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
            f"{row['id']:>4}  {row['created_at']:<19}  "
            f"{row['name']:<12}  {row['email']:<28}  {row['subject']}"
        )


def init_app(app) -> None:
    app.teardown_appcontext(close_db)
    app.cli.add_command(init_db_command)
    app.cli.add_command(list_messages_command)
