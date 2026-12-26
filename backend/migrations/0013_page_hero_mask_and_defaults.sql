-- 页面主视觉渐隐范围：占整个 Hero 宽度的百分比，25-95，默认 68。
-- 同时允许 page_heroes 在未选择图库图片时保存默认背景的位置与渐隐配置。

ALTER TABLE page_heroes
    ALTER COLUMN media_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS mask_width smallint NOT NULL DEFAULT 68
        CHECK (mask_width BETWEEN 25 AND 95);
