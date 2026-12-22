-- Phase 1: tenants, people, sign-in, audit.
-- Roles att_app and att_worker are created by migrate.ts (their passwords come from the environment).
-- att_app never owns tables and has no BYPASSRLS, so every query it runs is filtered by the policies below.

CREATE FUNCTION app_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

CREATE TABLE tenants (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  slug          text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$'),
  name          text NOT NULL CHECK (length(name) BETWEEN 2 AND 120),
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'suspended')),
  timezone      text NOT NULL DEFAULT 'Asia/Kolkata',
  trial_ends_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE branches (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  code        text,
  address     text,
  archived_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX branches_name_uq ON branches (tenant_id, lower(name)) WHERE archived_at IS NULL;

CREATE TABLE users (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id         uuid NOT NULL REFERENCES tenants (id),
  email             text NOT NULL CHECK (email = lower(email)),
  name              text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  password_hash     text,
  status            text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'disabled')),
  email_verified_at timestamptz,
  last_login_at     timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, email)
);

-- Foreign keys carry tenant_id, so a row can never point at another tenant's data.
CREATE TABLE role_assignments (
  id        uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id uuid NOT NULL REFERENCES tenants (id),
  user_id   uuid NOT NULL,
  role      text NOT NULL CHECK (role IN ('owner', 'admin', 'branch_admin', 'trainer', 'student')),
  branch_id uuid,
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id),
  CHECK (role <> 'branch_admin' OR branch_id IS NOT NULL),
  CHECK (role NOT IN ('owner', 'admin') OR branch_id IS NULL),
  UNIQUE NULLS NOT DISTINCT (tenant_id, user_id, role, branch_id)
);

CREATE TABLE auth_sessions (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  user_id      uuid NOT NULL,
  token_hash   text NOT NULL UNIQUE,
  ip           text,
  user_agent   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX auth_sessions_user_ix ON auth_sessions (tenant_id, user_id);
CREATE INDEX auth_sessions_expiry_ix ON auth_sessions (expires_at);

CREATE TABLE auth_tokens (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  user_id    uuid NOT NULL,
  purpose    text NOT NULL CHECK (purpose IN ('verify_email', 'reset_password', 'invite')),
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX auth_tokens_user_ix ON auth_tokens (tenant_id, user_id, purpose);

-- Written in the same transaction as the change that needs an email, then sent by the worker.
CREATE TABLE email_outbox (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  to_email        text NOT NULL,
  template        text NOT NULL,
  payload         jsonb NOT NULL,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts        int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  sent_at         timestamptz
);
CREATE INDEX email_outbox_due_ix ON email_outbox (next_attempt_at) WHERE status = 'pending';

-- Holds IDs rather than names, so removing a person's details leaves the trail intact.
CREATE TABLE audit_log (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  actor_user_id uuid,
  action        text NOT NULL,
  target_type   text,
  target_id     uuid,
  metadata      jsonb NOT NULL DEFAULT '{}',
  ip            text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_tenant_ix ON audit_log (tenant_id, id DESC);

-- ---------- Row-Level Security ----------
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenants TO att_app
  USING (id = app_tenant_id()) WITH CHECK (id = app_tenant_id());

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['branches','users','role_assignments','auth_sessions','auth_tokens','email_outbox','audit_log'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I TO att_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
  END LOOP;
END $$;

-- The worker serves all tenants but can only touch the tables it needs.
CREATE POLICY worker_outbox ON email_outbox TO att_worker USING (true) WITH CHECK (true);
CREATE POLICY worker_sessions ON auth_sessions TO att_worker USING (true);
CREATE POLICY worker_tokens ON auth_tokens TO att_worker USING (true);

GRANT SELECT, INSERT, UPDATE ON tenants, branches, users, auth_sessions, auth_tokens TO att_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON role_assignments TO att_app;
GRANT DELETE ON auth_sessions TO att_app;
GRANT INSERT ON email_outbox TO att_app;          -- cannot read queued links back
GRANT SELECT, INSERT ON audit_log TO att_app;     -- append-only
GRANT SELECT, UPDATE ON email_outbox TO att_worker;
GRANT SELECT, DELETE ON auth_sessions, auth_tokens TO att_worker;

-- The only cross-tenant lookup the app can make: subdomain -> public details.
CREATE FUNCTION resolve_tenant(p_slug text)
  RETURNS TABLE (id uuid, slug text, name text, status text, timezone text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$ SELECT t.id, t.slug, t.name, t.status, t.timezone FROM tenants t WHERE t.slug = p_slug $$;
REVOKE ALL ON FUNCTION resolve_tenant(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_tenant(text) TO att_app;
