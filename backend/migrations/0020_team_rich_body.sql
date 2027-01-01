-- 团队成员新增独立富文本正文；bio 继续作为卡片与 SEO 摘要。
-- 将已有简介回填为正文，避免升级后旧成员详情和编辑器出现空白。

ALTER TABLE team_members
    ADD COLUMN IF NOT EXISTS body jsonb NOT NULL DEFAULT '[]'::jsonb;

UPDATE team_members
SET body = jsonb_build_array(
    jsonb_build_object(
        'heading', '',
        'paragraphs', jsonb_build_array(bio),
        'bullets', '[]'::jsonb
    )
)
WHERE btrim(bio) <> ''
  AND body = '[]'::jsonb;
