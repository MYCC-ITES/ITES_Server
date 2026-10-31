-- 统一限流表：联系表单、管理端匿名端点与预览令牌共享同一份跨 worker 计数。

CREATE TABLE IF NOT EXISTS rate_limits (
    bucket       text PRIMARY KEY,
    window_start timestamptz NOT NULL DEFAULT now(),
    count        integer NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS rate_limits_window_idx ON rate_limits (window_start);

DROP TABLE IF EXISTS contact_rate_limits;
