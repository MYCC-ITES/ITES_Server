-- 草稿更新不应改写页面“公开更新”时间：
-- 只有 pages.data 真正变化时才刷新 updated_at。
CREATE OR REPLACE FUNCTION ites_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_TABLE_NAME = 'pages' THEN
        IF NEW.data IS DISTINCT FROM OLD.data THEN
            NEW.updated_at = now();
        END IF;
    ELSE
        NEW.updated_at = now();
    END IF;
    RETURN NEW;
END
$$;
