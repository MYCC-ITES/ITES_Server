-- 作品封面图片（为空时前端回退到几何封面）
ALTER TABLE works
    ADD COLUMN IF NOT EXISTS cover_image text NOT NULL DEFAULT '';
