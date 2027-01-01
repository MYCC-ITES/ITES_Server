-- 统一搜索索引元数据：用于站内检索、筛选分面与结果跳转。

ALTER TABLE search_documents
    ADD COLUMN IF NOT EXISTS subtitle text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS url text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS year text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS search_documents_kind_idx
    ON search_documents (kind);

CREATE INDEX IF NOT EXISTS search_documents_year_idx
    ON search_documents (year)
    WHERE year <> '';

CREATE INDEX IF NOT EXISTS search_documents_category_idx
    ON search_documents (category)
    WHERE category <> '';

CREATE INDEX IF NOT EXISTS search_documents_tags_idx
    ON search_documents USING gin (tags);
