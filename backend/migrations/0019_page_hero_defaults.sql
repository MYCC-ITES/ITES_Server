-- 按页面保存管理台设定的默认抬头构图。
-- 当前背景选择仍保存在 page_heroes；本表只保存“设为默认”的构图参数。

CREATE TABLE IF NOT EXISTS page_hero_defaults (
    page_key      text PRIMARY KEY
        CHECK (page_key IN ('home', 'news', 'works', 'about', 'team')),
    position_x    smallint NOT NULL DEFAULT 50
        CHECK (position_x BETWEEN 0 AND 100),
    position_y    smallint NOT NULL DEFAULT 45
        CHECK (position_y BETWEEN 0 AND 100),
    mask_width    smallint NOT NULL DEFAULT 68
        CHECK (mask_width BETWEEN 25 AND 95),
    zoom          smallint NOT NULL DEFAULT 116
        CHECK (zoom BETWEEN 100 AND 220),
    fit_mode      text NOT NULL DEFAULT 'cover'
        CHECK (fit_mode IN ('cover', 'contain')),
    updated_by    uuid REFERENCES admins(id) ON DELETE SET NULL,
    updated_at    timestamptz NOT NULL DEFAULT now()
);
