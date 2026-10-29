-- ITES 初始 schema（PostgreSQL）
-- 编号迁移只追加不修改；已应用文件的 checksum 由 backend/db.py 校验。

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE OR REPLACE FUNCTION ites_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END
$$;

-- ---------- 管理员与通行密钥 ----------

CREATE TABLE admins (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    handle        citext NOT NULL UNIQUE CHECK (handle ~ '^[a-z0-9][a-z0-9-]{1,31}$'),
    display_name  text NOT NULL,
    role          text NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
    status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
    created_at    timestamptz NOT NULL DEFAULT now(),
    last_login_at timestamptz
);

CREATE TABLE admin_credentials (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id         uuid NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    credential_id    bytea NOT NULL UNIQUE,
    public_key       bytea NOT NULL,
    sign_count       bigint NOT NULL DEFAULT 0,
    transports       text[] NOT NULL DEFAULT '{}',
    aaguid           uuid,
    backup_eligible  boolean NOT NULL DEFAULT false,
    backup_state     boolean NOT NULL DEFAULT false,
    label            text NOT NULL DEFAULT '',
    created_at       timestamptz NOT NULL DEFAULT now(),
    last_used_at     timestamptz
);

CREATE INDEX admin_credentials_admin_idx ON admin_credentials (admin_id);

CREATE TABLE admin_invites (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id    uuid NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    token_hash  bytea NOT NULL UNIQUE,
    purpose     text NOT NULL DEFAULT 'bind' CHECK (purpose IN ('bind', 'rebind')),
    created_by  uuid REFERENCES admins(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz,
    revoked_at  timestamptz,
    ip          inet,
    user_agent  text
);

CREATE INDEX admin_invites_admin_idx ON admin_invites (admin_id);
CREATE INDEX admin_invites_expires_idx ON admin_invites (expires_at);

CREATE TABLE admin_sessions (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id            uuid NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    token_hash          bytea NOT NULL UNIQUE,
    csrf_token          text NOT NULL,
    ip                  inet,
    user_agent          text,
    created_at          timestamptz NOT NULL DEFAULT now(),
    last_seen_at        timestamptz NOT NULL DEFAULT now(),
    last_verified_at    timestamptz,
    idle_expires_at     timestamptz NOT NULL,
    absolute_expires_at timestamptz NOT NULL,
    revoked_at          timestamptz
);

CREATE INDEX admin_sessions_admin_idx ON admin_sessions (admin_id);
CREATE INDEX admin_sessions_expires_idx ON admin_sessions (idle_expires_at);

CREATE TABLE webauthn_ceremonies (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind        text NOT NULL CHECK (kind IN ('register', 'login', 'step_up')),
    challenge   bytea NOT NULL,
    admin_id    uuid REFERENCES admins(id) ON DELETE CASCADE,
    invite_id   uuid REFERENCES admin_invites(id) ON DELETE CASCADE,
    ip          inet,
    user_agent  text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz
);

CREATE INDEX webauthn_ceremonies_expires_idx ON webauthn_ceremonies (expires_at);

CREATE TABLE admin_audit (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_admin_id uuid REFERENCES admins(id) ON DELETE SET NULL,
    action         text NOT NULL,
    entity         text,
    entity_id      text,
    detail         jsonb NOT NULL DEFAULT '{}'::jsonb,
    ip             inet,
    user_agent     text,
    created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX admin_audit_created_idx ON admin_audit (created_at DESC);

-- ---------- 联系留言 ----------

CREATE TABLE messages (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    legacy_id   bigint UNIQUE,
    name        text NOT NULL,
    email       text NOT NULL,
    subject     text NOT NULL,
    message     text NOT NULL,
    read_at     timestamptz,
    archived_at timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX messages_created_idx ON messages (created_at DESC);
CREATE INDEX messages_unread_idx ON messages (created_at DESC) WHERE read_at IS NULL AND archived_at IS NULL;

-- ---------- 内容 ----------

CREATE TABLE tags (
    id   integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name citext NOT NULL UNIQUE
);

CREATE TABLE works (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug         text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]*$'),
    title        text NOT NULL,
    summary      text NOT NULL,
    year         text NOT NULL,
    featured     boolean NOT NULL DEFAULT false,
    cover        text NOT NULL DEFAULT 'grid',
    accent       text NOT NULL DEFAULT 'pink',
    body         jsonb NOT NULL DEFAULT '[]'::jsonb,
    meta         jsonb NOT NULL DEFAULT '[]'::jsonb,
    results      jsonb NOT NULL DEFAULT '[]'::jsonb,
    status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
    sort_order   integer NOT NULL DEFAULT 0,
    version      integer NOT NULL DEFAULT 1,
    published_at timestamptz,
    deleted_at   timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX works_public_idx ON works (status, published_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX works_sort_idx ON works (sort_order) WHERE deleted_at IS NULL;

CREATE TABLE work_tags (
    work_id bigint NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    tag_id  integer NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (work_id, tag_id)
);

CREATE INDEX work_tags_tag_idx ON work_tags (tag_id);

CREATE TABLE news (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug          text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]*$'),
    title         text NOT NULL,
    date          date NOT NULL,
    category      text NOT NULL,
    summary       text NOT NULL,
    featured      boolean NOT NULL DEFAULT false,
    accent        text NOT NULL DEFAULT 'pink',
    image         text,
    image_alt     text,
    image_caption text,
    body          jsonb NOT NULL DEFAULT '[]'::jsonb,
    status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
    sort_order    integer NOT NULL DEFAULT 0,
    version       integer NOT NULL DEFAULT 1,
    published_at  timestamptz,
    deleted_at    timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX news_public_idx ON news (status, date DESC) WHERE deleted_at IS NULL;
CREATE INDEX news_sort_idx ON news (sort_order) WHERE deleted_at IS NULL;

CREATE TABLE team_members (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug       text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]*$'),
    name       text NOT NULL,
    role       text NOT NULL,
    grade      text NOT NULL,
    initials   text NOT NULL,
    accent     text NOT NULL DEFAULT 'pink',
    bio        text NOT NULL DEFAULT '',
    skills     jsonb NOT NULL DEFAULT '[]'::jsonb,
    status     text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
    sort_order integer NOT NULL DEFAULT 0,
    version    integer NOT NULL DEFAULT 1,
    deleted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX team_public_idx ON team_members (status, sort_order) WHERE deleted_at IS NULL;

CREATE TABLE member_projects (
    member_id bigint NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
    work_id   bigint NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    PRIMARY KEY (member_id, work_id)
);

CREATE INDEX member_projects_work_idx ON member_projects (work_id);

CREATE TABLE pages (
    key        text PRIMARY KEY CHECK (key IN ('site', 'home', 'about', 'achievements')),
    data       jsonb NOT NULL,
    version    integer NOT NULL DEFAULT 1,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE media (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    filename      text NOT NULL UNIQUE,
    original_name text NOT NULL,
    mime          text NOT NULL,
    bytes         bigint NOT NULL CHECK (bytes >= 0),
    width         integer,
    height        integer,
    sha256        text NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX media_sha256_idx ON media (sha256);

CREATE TABLE content_revisions (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entity         text NOT NULL,
    entity_id      text NOT NULL,
    data           jsonb NOT NULL,
    action         text NOT NULL,
    actor_admin_id uuid REFERENCES admins(id) ON DELETE SET NULL,
    created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX content_revisions_entity_idx ON content_revisions (entity, entity_id, created_at DESC);

CREATE TABLE search_documents (
    kind       text NOT NULL,
    ref_id     bigint NOT NULL,
    title      text NOT NULL DEFAULT '',
    summary    text NOT NULL DEFAULT '',
    body_text  text NOT NULL DEFAULT '',
    search_text text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (kind, ref_id)
);

CREATE INDEX search_documents_trgm_idx ON search_documents USING gin (search_text gin_trgm_ops);

CREATE TABLE content_version (
    id         smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    version    bigint NOT NULL DEFAULT 1,
    updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO content_version (id, version) VALUES (1, 1) ON CONFLICT (id) DO NOTHING;

CREATE TRIGGER works_set_updated_at
BEFORE UPDATE ON works
FOR EACH ROW EXECUTE FUNCTION ites_set_updated_at();

CREATE TRIGGER news_set_updated_at
BEFORE UPDATE ON news
FOR EACH ROW EXECUTE FUNCTION ites_set_updated_at();

CREATE TRIGGER team_members_set_updated_at
BEFORE UPDATE ON team_members
FOR EACH ROW EXECUTE FUNCTION ites_set_updated_at();

CREATE TRIGGER pages_set_updated_at
BEFORE UPDATE ON pages
FOR EACH ROW EXECUTE FUNCTION ites_set_updated_at();
