-- 作品项目计划书由单个对象升级为多文件列表。
-- 旧 plan 字段继续保存首份文件，兼容旧接口；plans 保存完整有序列表。

ALTER TABLE works
    ADD COLUMN IF NOT EXISTS plans jsonb NOT NULL DEFAULT '[]'::jsonb;

UPDATE works
SET plans = jsonb_build_array(plan)
WHERE plans = '[]'::jsonb
  AND jsonb_typeof(plan) = 'object'
  AND plan <> '{}'::jsonb;

UPDATE works
SET draft_data = jsonb_set(draft_data, '{plans}', jsonb_build_array(draft_data -> 'plan'), true)
WHERE draft_data IS NOT NULL
  AND NOT (draft_data ? 'plans')
  AND jsonb_typeof(draft_data -> 'plan') = 'object'
  AND (draft_data -> 'plan') <> '{}'::jsonb;

ALTER TABLE works
    ADD CONSTRAINT works_plans_array_check
        CHECK (jsonb_typeof(plans) = 'array') NOT VALID;

ALTER TABLE works
    VALIDATE CONSTRAINT works_plans_array_check;
