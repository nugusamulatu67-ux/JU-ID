-- JU-SmartID — 0009_clearance.sql
-- Campus Exit Clearance (end-of-academic-year student departure).
--
-- A student submits an exit clearance with a few fields (reason, departure /
-- return dates); everything else (name, student ID, department, year) comes
-- from the system. Required offices each record a pending approval; a
-- clearance officer approves/rejects per office from a dedicated officer
-- page (separate from the administrator dashboard). Once every required
-- office approves, the clearance is fully approved and receives a scannable
-- QR code verified on a public page. Administrators can never open the
-- officer page and officers can never open the administrator page (enforced
-- server-side by role).

PRAGMA foreign_keys = OFF;

-- ---------------------------------------------------------------------------
-- administrators: add the clearance_officer role (preserve existing rows)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS administrators_new (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'admin'
                  CHECK (role IN ('admin', 'super_admin', 'security_officer', 'clearance_officer')),
  status        TEXT NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active', 'inactive')),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

INSERT INTO administrators_new (id, full_name, email, password_hash, role, status, created_at, updated_at)
SELECT id, full_name, email, password_hash, role, status, created_at, updated_at FROM administrators;

DROP TABLE administrators;
ALTER TABLE administrators_new RENAME TO administrators;

PRAGMA foreign_keys = ON;

-- ===========================================================================
-- Clearance departments (the approving offices)
-- ===========================================================================

CREATE TABLE IF NOT EXISTS clearance_departments (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL UNIQUE,                 -- e.g. 'department-office', 'library', 'dormitory', 'registrar', 'security', 'food-service'
  display_name    TEXT NOT NULL,                        -- human-friendly label shown on forms
  sort_order      INTEGER NOT NULL DEFAULT 0,
  is_required     INTEGER NOT NULL DEFAULT 1 CHECK (is_required IN (0, 1)),
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_clearance_depts_status ON clearance_departments (status);
CREATE INDEX IF NOT EXISTS idx_clearance_depts_name ON clearance_departments (name);

INSERT OR IGNORE INTO clearance_departments (name, display_name, sort_order, is_required) VALUES
  ('department-office', 'Department Office',   1, 1),
  ('library',           'Library',             2, 1),
  ('dormitory',         'Dormitory / Residence',3, 1),
  ('registrar',         'Registrar',           4, 1),
  ('security',          'Campus Security',     5, 1),
  ('food-service',      'Food Service',        6, 1);

-- ===========================================================================
-- Clearance requests (one active per student)
-- ===========================================================================

CREATE TABLE IF NOT EXISTS clearance_requests (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  tracking_number    TEXT NOT NULL UNIQUE,                    -- CLR-2026-A7K9M2
  qr_public_id       TEXT NOT NULL UNIQUE,                    -- CLR-ID-2026-A7K9M2 (printed on the ready clearance)
  qr_token_hash      TEXT NOT NULL UNIQUE,                    -- SHA-256 of the random QR verification token
  student_ref        INTEGER NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  -- System-provided snapshot (read-only for the student)
  full_name          TEXT NOT NULL,
  student_id         TEXT NOT NULL,
  department         TEXT NOT NULL,
  academic_year      TEXT NOT NULL,
  -- Student-filled fields
  reason             TEXT NOT NULL,
  departure_date     TEXT NOT NULL,                           -- ISO date (YYYY-MM-DD)
  return_date        TEXT,                                    -- optional ISO date
  status             TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN (
                       'submitted', 'partially_approved', 'fully_approved', 'rejected', 'used', 'expired', 'cancelled')),
  fully_approved_at  TEXT,
  expires_at         TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_clearance_student ON clearance_requests (student_ref);
CREATE INDEX IF NOT EXISTS idx_clearance_status ON clearance_requests (status);
CREATE INDEX IF NOT EXISTS idx_clearance_tracking ON clearance_requests (tracking_number);
-- One non-terminal clearance per student.
CREATE UNIQUE INDEX IF NOT EXISTS uq_clearance_one_active_per_student
  ON clearance_requests (student_ref)
  WHERE status NOT IN ('fully_approved', 'rejected', 'used', 'expired', 'cancelled');

-- ===========================================================================
-- Per-department approval records
-- ===========================================================================

CREATE TABLE IF NOT EXISTS clearance_approvals (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  clearance_request_ref INTEGER NOT NULL REFERENCES clearance_requests (id) ON DELETE CASCADE,
  department_ref       INTEGER NOT NULL REFERENCES clearance_departments (id) ON DELETE RESTRICT,
  officer_ref          INTEGER REFERENCES administrators (id) ON DELETE SET NULL,
  status               TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  remarks              TEXT,
  reviewed_at          TEXT,
  created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_clearance_approvals_request ON clearance_approvals (clearance_request_ref);
CREATE INDEX IF NOT EXISTS idx_clearance_approvals_dept ON clearance_approvals (department_ref);
CREATE INDEX IF NOT EXISTS idx_clearance_approvals_status ON clearance_approvals (status);
-- One approval record per department per request.
CREATE UNIQUE INDEX IF NOT EXISTS uq_clearance_approval_unique
  ON clearance_approvals (clearance_request_ref, department_ref);

-- ===========================================================================
-- Clearance status history (audit trail)
-- ===========================================================================

CREATE TABLE IF NOT EXISTS clearance_status_history (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  clearance_request_ref INTEGER NOT NULL REFERENCES clearance_requests (id) ON DELETE CASCADE,
  from_status       TEXT CHECK (from_status IS NULL OR from_status IN (
                       'submitted', 'partially_approved', 'fully_approved', 'rejected', 'used', 'expired', 'cancelled')),
  to_status         TEXT NOT NULL CHECK (to_status IN (
                       'submitted', 'partially_approved', 'fully_approved', 'rejected', 'used', 'expired', 'cancelled')),
  changed_by_type   TEXT NOT NULL DEFAULT 'system' CHECK (changed_by_type IN ('system', 'student', 'officer')),
  changed_by_ref    INTEGER,
  note              TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_clearance_history_request ON clearance_status_history (clearance_request_ref, created_at);

-- ===========================================================================
-- Clearance verification audit (public QR scans)
-- ===========================================================================

CREATE TABLE IF NOT EXISTS clearance_verification_events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  clearance_ref INTEGER REFERENCES clearance_requests (id) ON DELETE SET NULL,
  public_id     TEXT NOT NULL,
  result        TEXT NOT NULL CHECK (result IN ('valid', 'invalid_token', 'not_found', 'expired', 'used', 'not_approved')),
  ip_hash       TEXT,
  user_agent    TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_clearance_verify_events_ref ON clearance_verification_events (clearance_ref, created_at);
CREATE INDEX IF NOT EXISTS idx_clearance_verify_events_created ON clearance_verification_events (created_at);
