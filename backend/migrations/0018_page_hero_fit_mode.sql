-- 页面主视觉适配方式：cover 铺满裁切，contain 完整显示整张图片。
-- 同时把缩放下限调整为 100%，使 100% 对应无额外放大的适配状态。

ALTER TABLE page_heroes
    ADD COLUMN IF NOT EXISTS fit_mode text NOT NULL DEFAULT 'cover'
        CHECK (fit_mode IN ('cover', 'contain'));

ALTER TABLE page_heroes
    DROP CONSTRAINT IF EXISTS page_heroes_zoom_check,
    ADD CONSTRAINT page_heroes_zoom_range_check
        CHECK (zoom BETWEEN 100 AND 220);
