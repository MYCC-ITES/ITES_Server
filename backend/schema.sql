-- 已废弃：当前数据库为 PostgreSQL，schema 见 backend/migrations/0001_init.sql。
-- 仅保留用于对照旧 SQLite 留言结构 / flask db import-sqlite。

CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_messages_created_at
    ON messages (created_at DESC);
