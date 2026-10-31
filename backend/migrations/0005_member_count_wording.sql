-- 统一“核心成员”口径：12 位标注为历届累计，当前展示人数由团队页动态计算。
-- 只替换与旧默认文案完全一致的值，避免覆盖管理员自定义内容。

UPDATE pages
SET data = jsonb_set(
    data,
    '{chips}',
    (
        SELECT jsonb_agg(
            CASE
                WHEN item->>'label' = '规模'
                 AND item->>'value' = '85 名成员 · 12 位核心'
                THEN jsonb_set(item, '{value}', '"85 名成员 · 历届核心 12 位"'::jsonb)
                ELSE item
            END
        )
        FROM jsonb_array_elements(data->'chips') AS item
    )
)
WHERE key = 'home'
  AND data->'chips' @> '[{"label":"规模","value":"85 名成员 · 12 位核心"}]'::jsonb;

UPDATE pages
SET data = jsonb_set(
    data,
    '{stats}',
    (
        SELECT jsonb_agg(
            CASE
                WHEN item->>'value' = '12'
                 AND item->>'label' = '核心成员'
                THEN jsonb_set(item, '{label}', '"历届核心成员"'::jsonb)
                ELSE item
            END
        )
        FROM jsonb_array_elements(data->'stats') AS item
    )
)
WHERE key = 'about'
  AND data->'stats' @> '[{"value":"12","label":"核心成员"}]'::jsonb;
