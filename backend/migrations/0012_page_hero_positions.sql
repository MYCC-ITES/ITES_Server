-- 页面主视觉焦点位置：百分比坐标，0-100。
-- 前台映射为 CSS object-position，默认水平居中、垂直 45%。

ALTER TABLE page_heroes
    ADD COLUMN IF NOT EXISTS position_x smallint NOT NULL DEFAULT 50
        CHECK (position_x BETWEEN 0 AND 100),
    ADD COLUMN IF NOT EXISTS position_y smallint NOT NULL DEFAULT 45
        CHECK (position_y BETWEEN 0 AND 100);
