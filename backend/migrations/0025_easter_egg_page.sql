-- 管理台可编辑的彩蛋页内容与照片配置。

ALTER TABLE pages
    DROP CONSTRAINT IF EXISTS pages_key_check;

ALTER TABLE pages
    ADD CONSTRAINT pages_key_check
        CHECK (
            key IN (
                'site', 'home', 'about', 'achievements',
                'recruitment', 'easter_egg'
            )
        );
