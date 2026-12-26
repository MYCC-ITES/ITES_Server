-- 作品详情图片集与项目计划书附件。
-- 图片继续使用现有媒体库；PDF 作为 media.kind = 'document' 的独立文件保存。

ALTER TABLE media
    ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'image'
        CHECK (kind IN ('image', 'document'));

CREATE INDEX IF NOT EXISTS media_kind_created_idx
    ON media (kind, created_at DESC, id DESC);

ALTER TABLE works
    ADD COLUMN IF NOT EXISTS gallery jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS plan jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE works
    ADD CONSTRAINT works_gallery_array_check
        CHECK (jsonb_typeof(gallery) = 'array') NOT VALID,
    ADD CONSTRAINT works_plan_object_check
        CHECK (jsonb_typeof(plan) = 'object') NOT VALID;

ALTER TABLE works
    VALIDATE CONSTRAINT works_gallery_array_check,
    VALIDATE CONSTRAINT works_plan_object_check;
