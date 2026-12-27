-- OCGA 内容预处理任务：上传后立即返回任务 ID，管理台轮询真实进度，
-- 避免长时间同步请求在代理或浏览器连接层超时。

CREATE TABLE content_assistant_jobs (
    id            uuid PRIMARY KEY,
    admin_id      uuid NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    kind          text NOT NULL CHECK (kind IN ('works', 'news', 'team', 'pages')),
    page_key      text,
    entity_id     text NOT NULL DEFAULT '',
    status        text NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued', 'processing', 'succeeded', 'failed')),
    stage         text NOT NULL DEFAULT 'queued',
    progress      smallint NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
    message       text NOT NULL DEFAULT '',
    result        jsonb,
    error_code    text,
    error_message text,
    error_status  integer,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    expires_at    timestamptz NOT NULL DEFAULT now() + interval '2 hours'
);

CREATE INDEX content_assistant_jobs_admin_created_idx
    ON content_assistant_jobs (admin_id, created_at DESC);

CREATE INDEX content_assistant_jobs_status_updated_idx
    ON content_assistant_jobs (status, updated_at);

CREATE INDEX content_assistant_jobs_expires_idx
    ON content_assistant_jobs (expires_at);
