-- 页面主视觉缩放：百分比，105-220，默认 116。
-- 放大倍数越高，图片可拖动的范围越大；默认值保持原有构图效果。

ALTER TABLE page_heroes
    ADD COLUMN IF NOT EXISTS zoom smallint NOT NULL DEFAULT 116
        CHECK (zoom BETWEEN 105 AND 220);
