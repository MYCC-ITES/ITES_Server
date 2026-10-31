-- 软删除内容允许复用 slug；联系表单使用跨 worker 的共享限流桶。

ALTER TABLE works DROP CONSTRAINT IF EXISTS works_slug_key;
CREATE UNIQUE INDEX IF NOT EXISTS works_slug_active_idx
    ON works (slug) WHERE deleted_at IS NULL;

ALTER TABLE news DROP CONSTRAINT IF EXISTS news_slug_key;
CREATE UNIQUE INDEX IF NOT EXISTS news_slug_active_idx
    ON news (slug) WHERE deleted_at IS NULL;

ALTER TABLE team_members DROP CONSTRAINT IF EXISTS team_members_slug_key;
CREATE UNIQUE INDEX IF NOT EXISTS team_members_slug_active_idx
    ON team_members (slug) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS contact_rate_limits (
    ip           text PRIMARY KEY,
    window_start timestamptz NOT NULL DEFAULT now(),
    count        integer NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS contact_rate_limits_window_idx
    ON contact_rate_limits (window_start);
