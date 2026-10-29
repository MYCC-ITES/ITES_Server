-- 页面草稿：公开数据继续存放在 data，编辑中的版本放在 draft_data。
-- 保存草稿只更新 draft_data；发布时才把 draft_data 写回 data。
ALTER TABLE pages
    ADD COLUMN IF NOT EXISTS draft_data jsonb,
    ADD COLUMN IF NOT EXISTS draft_updated_at timestamptz;

CREATE INDEX IF NOT EXISTS pages_draft_idx
    ON pages (key)
    WHERE draft_data IS NOT NULL;
