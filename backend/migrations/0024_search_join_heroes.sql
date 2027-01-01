-- 为站内搜索页与招新培养页启用页面背景配置。

ALTER TABLE page_heroes
    DROP CONSTRAINT IF EXISTS page_heroes_page_key_check;

ALTER TABLE page_heroes
    ADD CONSTRAINT page_heroes_page_key_check
        CHECK (page_key IN ('home', 'news', 'works', 'about', 'team', 'search', 'join'));

ALTER TABLE page_hero_defaults
    DROP CONSTRAINT IF EXISTS page_hero_defaults_page_key_check;

ALTER TABLE page_hero_defaults
    ADD CONSTRAINT page_hero_defaults_page_key_check
        CHECK (page_key IN ('home', 'news', 'works', 'about', 'team', 'search', 'join'));
