-- 招新与培养：结构化页面内容加入 pages，报名记录与进度事件单独保存。

ALTER TABLE pages
    DROP CONSTRAINT IF EXISTS pages_key_check;

ALTER TABLE pages
    ADD CONSTRAINT pages_key_check
        CHECK (key IN ('site', 'home', 'about', 'achievements', 'recruitment'));

CREATE TABLE IF NOT EXISTS recruitment_applications (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    application_no text NOT NULL UNIQUE,
    name           text NOT NULL,
    student_id     text NOT NULL DEFAULT '',
    email          text NOT NULL,
    phone          text NOT NULL DEFAULT '',
    grade          text NOT NULL,
    major          text NOT NULL,
    direction      text NOT NULL,
    skills         text NOT NULL DEFAULT '',
    motivation     text NOT NULL,
    status         text NOT NULL DEFAULT 'submitted'
        CHECK (
            status IN (
                'submitted', 'reviewing', 'interview', 'admitted',
                'waitlisted', 'rejected', 'withdrawn'
            )
        ),
    status_note    text NOT NULL DEFAULT '',
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS recruitment_applications_status_idx
    ON recruitment_applications (status, created_at DESC);

CREATE INDEX IF NOT EXISTS recruitment_applications_email_idx
    ON recruitment_applications (lower(email));

CREATE TABLE IF NOT EXISTS recruitment_application_events (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    application_id  bigint NOT NULL
        REFERENCES recruitment_applications(id) ON DELETE CASCADE,
    status          text NOT NULL
        CHECK (
            status IN (
                'submitted', 'reviewing', 'interview', 'admitted',
                'waitlisted', 'rejected', 'withdrawn'
            )
        ),
    note            text NOT NULL DEFAULT '',
    actor_admin_id  uuid REFERENCES admins(id) ON DELETE SET NULL,
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS recruitment_application_events_application_idx
    ON recruitment_application_events (application_id, created_at, id);

CREATE TRIGGER recruitment_applications_set_updated_at
BEFORE UPDATE ON recruitment_applications
FOR EACH ROW EXECUTE FUNCTION ites_set_updated_at();
