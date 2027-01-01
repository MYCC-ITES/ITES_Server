-- 联系留言邮件通知的持久化 outbox。
-- 留言与待发通知同事务写入，发送失败按退避策略重试；进程重启后仍可继续发送。

CREATE TABLE IF NOT EXISTS contact_notification_outbox (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    message_id      bigint NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
    status          text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'sending', 'retry', 'sent', 'failed', 'disabled')),
    attempts        smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts    smallint NOT NULL DEFAULT 6 CHECK (max_attempts BETWEEN 1 AND 20),
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    locked_at       timestamptz,
    sent_at         timestamptz,
    last_error      text NOT NULL DEFAULT '',
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contact_notification_outbox_due_idx
    ON contact_notification_outbox (next_attempt_at, id)
    WHERE status IN ('pending', 'retry');

CREATE INDEX IF NOT EXISTS contact_notification_outbox_sending_idx
    ON contact_notification_outbox (locked_at)
    WHERE status = 'sending';
