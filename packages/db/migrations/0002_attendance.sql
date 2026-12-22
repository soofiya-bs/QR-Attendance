-- Phase 2: classes, students, devices, attendance.

ALTER TABLE tenants
  ADD COLUMN window_minutes     int NOT NULL DEFAULT 5,
  ADD COLUMN max_window_minutes int NOT NULL DEFAULT 15,
  ADD COLUMN rotate_seconds     int NOT NULL DEFAULT 15 CHECK (rotate_seconds BETWEEN 5 AND 60),
  ADD CHECK (window_minutes BETWEEN 1 AND max_window_minutes),
  ADD CHECK (max_window_minutes <= 60);

CREATE TABLE courses (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  branch_id   uuid NOT NULL,
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  department  text,
  archived_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, id, branch_id)
);
CREATE UNIQUE INDEX courses_name_uq ON courses (tenant_id, branch_id, lower(name)) WHERE archived_at IS NULL;

CREATE TABLE batches (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  branch_id   uuid NOT NULL,
  course_id   uuid NOT NULL,
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  archived_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  -- branch_id is repeated here for access checks; this key keeps it equal to the course's branch.
  FOREIGN KEY (tenant_id, course_id, branch_id) REFERENCES courses (tenant_id, id, branch_id),
  UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX batches_name_uq ON batches (tenant_id, course_id, lower(name)) WHERE archived_at IS NULL;

CREATE TABLE batch_trainers (
  tenant_id uuid NOT NULL REFERENCES tenants (id),
  batch_id  uuid NOT NULL,
  user_id   uuid NOT NULL,
  PRIMARY KEY (tenant_id, batch_id, user_id),
  FOREIGN KEY (tenant_id, batch_id) REFERENCES batches (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX batch_trainers_user_ix ON batch_trainers (tenant_id, user_id);

-- Students sign in separately from staff, so a student login can never act as a staff login.
CREATE TABLE students (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id             uuid NOT NULL REFERENCES tenants (id),
  branch_id             uuid NOT NULL,
  roll_no               text NOT NULL CHECK (roll_no = upper(roll_no) AND length(roll_no) BETWEEN 1 AND 40),
  name                  text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  email                 text,
  phone                 text,
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  password_hash         text,
  activation_hash       text,
  activation_expires_at timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, roll_no)
);

CREATE TABLE enrolments (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  student_id uuid NOT NULL,
  batch_id   uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at   timestamptz,
  FOREIGN KEY (tenant_id, student_id) REFERENCES students (tenant_id, id),
  FOREIGN KEY (tenant_id, batch_id) REFERENCES batches (tenant_id, id)
);
CREATE UNIQUE INDEX enrolments_active_uq ON enrolments (tenant_id, batch_id, student_id) WHERE ended_at IS NULL;
CREATE INDEX enrolments_student_ix ON enrolments (tenant_id, student_id) WHERE ended_at IS NULL;

CREATE TABLE device_bindings (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  student_id    uuid NOT NULL,
  key_x         text NOT NULL,
  key_y         text NOT NULL,
  thumbprint    text NOT NULL,
  user_agent    text,
  bound_at      timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz,
  revoked_by    uuid,
  revoke_reason text,
  FOREIGN KEY (tenant_id, student_id) REFERENCES students (tenant_id, id),
  CHECK (revoked_at IS NULL OR length(revoke_reason) > 0)
);
CREATE UNIQUE INDEX device_one_per_student_uq ON device_bindings (tenant_id, student_id) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX device_one_student_uq ON device_bindings (tenant_id, thumbprint) WHERE revoked_at IS NULL;

CREATE TABLE student_sessions (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  student_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  FOREIGN KEY (tenant_id, student_id) REFERENCES students (tenant_id, id)
);
CREATE INDEX student_sessions_student_ix ON student_sessions (tenant_id, student_id);
CREATE INDEX student_sessions_expiry_ix ON student_sessions (expires_at);

CREATE TABLE attendance_sessions (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  batch_id       uuid NOT NULL,
  subject        text,
  started_by     uuid NOT NULL,
  started_at     timestamptz NOT NULL,
  ends_at        timestamptz NOT NULL,
  rotate_seconds int NOT NULL,
  closed_at      timestamptz,
  closed_by      uuid,           -- null when it closed by itself
  FOREIGN KEY (tenant_id, batch_id) REFERENCES batches (tenant_id, id),
  FOREIGN KEY (tenant_id, started_by) REFERENCES users (tenant_id, id),
  UNIQUE (tenant_id, id),
  CHECK (ends_at > started_at),
  CHECK (closed_at IS NULL OR closed_at <= ends_at)
);
CREATE UNIQUE INDEX one_open_session_per_batch_uq ON attendance_sessions (tenant_id, batch_id) WHERE closed_at IS NULL;
CREATE INDEX attendance_sessions_recent_ix ON attendance_sessions (tenant_id, started_at DESC);
CREATE INDEX attendance_sessions_due_ix ON attendance_sessions (ends_at) WHERE closed_at IS NULL;

-- Who was expected, copied when the session starts. Later batch changes cannot alter past registers.
CREATE TABLE session_roster (
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  session_id uuid NOT NULL,
  student_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, session_id, student_id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES attendance_sessions (tenant_id, id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES students (tenant_id, id)
);
CREATE INDEX session_roster_student_ix ON session_roster (tenant_id, student_id);

-- On the roster with no record once the session has closed means absent.
CREATE TABLE attendance_records (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  session_id uuid NOT NULL,
  student_id uuid NOT NULL,
  status     text NOT NULL CHECK (status IN ('present', 'absent', 'excused')),
  method     text NOT NULL CHECK (method IN ('qr', 'manual')),
  marked_at  timestamptz NOT NULL,
  marked_by  uuid,
  reason     text,
  device     text,
  ip         text,
  FOREIGN KEY (tenant_id, session_id, student_id) REFERENCES session_roster (tenant_id, session_id, student_id),
  UNIQUE (tenant_id, session_id, student_id),
  CHECK (method = 'qr' OR (marked_by IS NOT NULL AND length(reason) > 0)),
  CHECK (method = 'manual' OR (status = 'present' AND device IS NOT NULL))
);
-- One phone can mark one student per session, even if an admin moved the phone to someone else meanwhile.
CREATE UNIQUE INDEX one_mark_per_device_uq ON attendance_records (tenant_id, session_id, device) WHERE device IS NOT NULL;

CREATE TABLE attendance_changes (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  session_id  uuid NOT NULL,
  student_id  uuid NOT NULL,
  from_status text,
  to_status   text NOT NULL,
  reason      text NOT NULL,
  changed_by  uuid,               -- null when the student's own scan replaced "excused"
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, session_id, student_id) REFERENCES session_roster (tenant_id, session_id, student_id)
);
CREATE INDEX attendance_changes_ix ON attendance_changes (tenant_id, session_id, student_id);

CREATE TABLE scan_attempts (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  session_id uuid,
  student_id uuid NOT NULL,
  reason     text NOT NULL CHECK (reason IN ('late', 'expired', 'invalid', 'device', 'batch', 'geo', 'overruled')),
  ip         text,
  user_agent text,
  device     text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, session_id) REFERENCES attendance_sessions (tenant_id, id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES students (tenant_id, id)
);
CREATE INDEX scan_attempts_recent_ix ON scan_attempts (tenant_id, id DESC);
CREATE INDEX scan_attempts_session_ix ON scan_attempts (tenant_id, session_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['courses','batches','batch_trainers','students','enrolments','device_bindings','student_sessions',
                           'attendance_sessions','session_roster','attendance_records','attendance_changes','scan_attempts'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I TO att_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())', t);
    EXECUTE format('GRANT SELECT, INSERT ON %I TO att_app', t);
  END LOOP;
END $$;

-- session_roster, attendance_changes and scan_attempts stay append-only.
GRANT UPDATE ON courses, batches, students, enrolments, device_bindings, attendance_sessions, attendance_records TO att_app;
GRANT DELETE ON batch_trainers, student_sessions TO att_app;

CREATE POLICY worker_close ON attendance_sessions TO att_worker USING (true) WITH CHECK (true);
CREATE POLICY worker_student_sessions ON student_sessions TO att_worker USING (true);
CREATE POLICY worker_audit ON audit_log FOR INSERT TO att_worker WITH CHECK (true);
GRANT SELECT (id, tenant_id, ends_at, closed_at), UPDATE (closed_at) ON attendance_sessions TO att_worker;
GRANT SELECT, DELETE ON student_sessions TO att_worker;
GRANT INSERT ON audit_log TO att_worker;
