-- 媒体处理管线：记录响应式变体与原始上传信息。
-- 文件统一重新编码为 WebP，原始内容只用于去重和元数据审计。

ALTER TABLE media
    ADD COLUMN IF NOT EXISTS variants jsonb NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS source_mime text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS source_bytes bigint NOT NULL DEFAULT 0
        CHECK (source_bytes >= 0);

CREATE INDEX IF NOT EXISTS media_created_idx ON media (created_at DESC);
