-- 作品、消息和成员使用独立的编辑草稿。
-- 线上字段保留最后一次发布状态；保存草稿只写 draft_data，发布时才覆盖线上字段。

ALTER TABLE works
    ADD COLUMN IF NOT EXISTS draft_data jsonb,
    ADD COLUMN IF NOT EXISTS draft_updated_at timestamptz;

ALTER TABLE news
    ADD COLUMN IF NOT EXISTS draft_data jsonb,
    ADD COLUMN IF NOT EXISTS draft_updated_at timestamptz;

ALTER TABLE team_members
    ADD COLUMN IF NOT EXISTS draft_data jsonb,
    ADD COLUMN IF NOT EXISTS draft_updated_at timestamptz;

CREATE INDEX IF NOT EXISTS works_draft_idx
    ON works (draft_updated_at)
    WHERE draft_data IS NOT NULL;

CREATE INDEX IF NOT EXISTS news_draft_idx
    ON news (draft_updated_at)
    WHERE draft_data IS NOT NULL;

CREATE INDEX IF NOT EXISTS team_draft_idx
    ON team_members (draft_updated_at)
    WHERE draft_data IS NOT NULL;

-- version / draft_data / draft_updated_at 的变更不应冒充线上内容更新时间。
CREATE OR REPLACE FUNCTION ites_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF (
        to_jsonb(NEW)
        - ARRAY['draft_data', 'draft_updated_at', 'version', 'updated_at']
    ) IS DISTINCT FROM (
        to_jsonb(OLD)
        - ARRAY['draft_data', 'draft_updated_at', 'version', 'updated_at']
    ) THEN
        NEW.updated_at = now();
    END IF;
    RETURN NEW;
END
$$;
