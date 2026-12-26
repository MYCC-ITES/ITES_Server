-- 页面主视觉设置：从图库 media 中选择一张图片作为页面背景。
-- 没有记录时，前端使用内置默认图片与几何插画兜底。

CREATE TABLE IF NOT EXISTS page_heroes (
    page_key   text PRIMARY KEY
        CHECK (page_key IN ('home', 'news', 'works', 'about', 'team')),
    media_id   bigint NOT NULL REFERENCES media(id) ON DELETE RESTRICT,
    updated_by uuid REFERENCES admins(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS page_heroes_media_idx ON page_heroes (media_id);
