-- 团队成员头像图片地址（为空时前端回退到首字母色块）
ALTER TABLE team_members
    ADD COLUMN IF NOT EXISTS avatar_url text NOT NULL DEFAULT '';
