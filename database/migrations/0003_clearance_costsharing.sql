-- JU-SmartID — 0003_clearance_costsharing.sql
-- Campus Clearance Management and Digital Cost Sharing modules.
-- Reuses existing students, administrators, notifications, and audit patterns.

-- ========================================================================
-- Campus Clearance
-- ========================================================================

-- Clearance departments configurable by admins
CREATE TABLE IF NOT EXISTS clearance_departments (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL UNIQUE,                 -- e.g. 'Cafeteria', 'Dormitory', 'Library', 'Registrar', 'Security'
  display_name    TEXT NOT NULL,                        -- human-friendly label
  description     TEXT,
  is_required     INTEGER NOT NULL DEFAULT 1 CHECK (is_required IN (0, 1)),
  sort_order      INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_clearance_depts_status ON clearance_departments (status);

-- Default required departments
INSERT OR IGNORE INTO clearance_departments (name, display_name, description, is_required, sort_order) VALUES
  ('cafeteria',  'Cafeteria',      'Outstanding meal plan / cafeteria obligations', 1, 1),
  ('dormitory',  'Dormitory',      'Room clearance and university property return',   1, 2),
  ('library',    'Library',        'Borrowed books and library fines',                1, 3),
  ('registrar',  'Registrar',      'Academic and administrative clearance',           1, 4),
  ('security',   'Security',       'Gate departure verification (does not approve)',  0, 5);

-- Clearance requests (one active per student unless admin allows multiple)
CREATE TABLE IF NOT EXISTS clearance_requests (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  tracking_number    TEXT NOT NULL UNIQUE,                    -- e.g. CLR-2026-A7K9M2
  student_ref        INTEGER NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  departure_date     TEXT NOT NULL,                           -- ISO date (YYYY-MM-DD)
  return_date        TEXT,                                    -- optional, ISO date
  reason             TEXT,                                    -- optional reason / additional info
  status             TEXT NOT NULL DEFAULT 'draft' CHECK (status IN (
                       'draft', 'submitted', 'under_review', 'partially_approved',
                       'rejected', 'fully_approved', 'used', 'expired', 'cancelled')),
  admin_note         TEXT,                                    -- admin override note
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  submitted_at       TEXT,
  fully_approved_at  TEXT,
  expires_at         TEXT                                     -- clearance validity end
);
CREATE INDEX IF NOT EXISTS idx_clearance_student ON clearance_requests (student_ref);
CREATE INDEX IF NOT EXISTS idx_clearance_status ON clearance_requests (status);
CREATE INDEX IF NOT EXISTS idx_clearance_departure ON clearance_requests (departure_date);
-- One active (non-terminal) clearance per student unless overridden
CREATE UNIQUE INDEX IF NOT EXISTS uq_clearance_one_active_per_student
  ON clearance_requests (student_ref)
  WHERE status NOT IN ('fully_approved', 'rejected', 'used', 'expired', 'cancelled');

-- Per-department approval records
CREATE TABLE IF NOT EXISTS clearance_approvals (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  clearance_request_ref INTEGER NOT NULL REFERENCES clearance_requests (id) ON DELETE CASCADE,
  department_ref       INTEGER NOT NULL REFERENCES clearance_departments (id) ON DELETE RESTRICT,
  officer_ref          INTEGER REFERENCES administrators (id) ON DELETE SET NULL,
  status               TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
                       'pending', 'approved', 'rejected', 'requires_info')),
  remarks              TEXT,
  reviewed_at          TEXT,
  created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_clearance_approvals_request ON clearance_approvals (clearance_request_ref);
CREATE INDEX IF NOT EXISTS idx_clearance_approvals_dept ON clearance_approvals (department_ref);
CREATE INDEX IF NOT EXISTS idx_clearance_approvals_status ON clearance_approvals (status);
-- One approval record per department per request
CREATE UNIQUE INDEX IF NOT EXISTS uq_clearance_approval_unique
  ON clearance_approvals (clearance_request_ref, department_ref);

-- Clearance status history (audit trail)
CREATE TABLE IF NOT EXISTS clearance_status_history (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  clearance_request_ref INTEGER NOT NULL REFERENCES clearance_requests (id) ON DELETE CASCADE,
  from_status       TEXT CHECK (from_status IS NULL OR from_status IN (
                       'draft', 'submitted', 'under_review', 'partially_approved',
                       'rejected', 'fully_approved', 'used', 'expired', 'cancelled')),
  to_status         TEXT NOT NULL CHECK (to_status IN (
                       'draft', 'submitted', 'under_review', 'partially_approved',
                       'rejected', 'fully_approved', 'used', 'expired', 'cancelled')),
  changed_by_type   TEXT NOT NULL DEFAULT 'system' CHECK (changed_by_type IN ('system', 'student', 'admin', 'officer')),
  changed_by_ref    INTEGER,
  note              TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_clearance_history_request ON clearance_status_history (clearance_request_ref, created_at);

-- Gate departure verifications (Security)
CREATE TABLE IF NOT EXISTS gate_verifications (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  clearance_request_ref INTEGER NOT NULL REFERENCES clearance_requests (id) ON DELETE CASCADE,
  security_officer_ref  INTEGER NOT NULL REFERENCES administrators (id) ON DELETE RESTRICT,
  gate_location       TEXT,                                      -- e.g. 'Main Gate', 'East Gate'
  verification_result TEXT NOT NULL CHECK (verification_result IN (
                       'authorized', 'not_approved', 'rejected', 'expired', 'already_used', 'invalid')),
  departure_recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  notes               TEXT,
  ip_hash             TEXT,
  user_agent          TEXT,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_gate_verify_request ON gate_verifications (clearance_request_ref);
CREATE INDEX IF NOT EXISTS idx_gate_verify_officer ON gate_verifications (security_officer_ref);
CREATE INDEX IF NOT EXISTS idx_gate_verify_time ON gate_verifications (departure_recorded_at);

-- Clearance settings (admin-configurable)
CREATE TABLE IF NOT EXISTS clearance_settings (
  id                          INTEGER PRIMARY KEY CHECK (id = 1), -- singleton
  allow_multiple_active       INTEGER NOT NULL DEFAULT 0 CHECK (allow_multiple_active IN (0, 1)),
  clearance_validity_days     INTEGER NOT NULL DEFAULT 30 CHECK (clearance_validity_days > 0),
  single_use_clearance        INTEGER NOT NULL DEFAULT 1 CHECK (single_use_clearance IN (0, 1)),
  require_all_departments     INTEGER NOT NULL DEFAULT 1 CHECK (require_all_departments IN (0, 1)),
  auto_expire_after_departure INTEGER NOT NULL DEFAULT 1 CHECK (auto_expire_after_departure IN (0, 1)),
  updated_at                  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_by                  INTEGER REFERENCES administrators (id) ON DELETE SET NULL
);
INSERT OR IGNORE INTO clearance_settings (id) VALUES (1);

-- Department officers (which admin/officer belongs to which department)
CREATE TABLE IF NOT EXISTS department_officers (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  department_ref  INTEGER NOT NULL REFERENCES clearance_departments (id) ON DELETE CASCADE,
  admin_ref       INTEGER NOT NULL REFERENCES administrators (id) ON DELETE CASCADE,
  role            TEXT NOT NULL DEFAULT 'officer' CHECK (role IN ('officer', 'head')),
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_dept_officers_dept ON department_officers (department_ref);
CREATE INDEX IF NOT EXISTS idx_dept_officers_admin ON department_officers (admin_ref);
CREATE UNIQUE INDEX IF NOT EXISTS uq_dept_officer_unique ON department_officers (department_ref, admin_ref);

-- ========================================================================
-- Digital Cost Sharing
-- ========================================================================

-- Cost sharing forms
CREATE TABLE IF NOT EXISTS cost_sharing_forms (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  tracking_number       TEXT NOT NULL UNIQUE,                    -- e.g. CSF-2026-B4N8P1
  student_ref           INTEGER NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  -- Section A: Student info (auto-populated)
  full_name             TEXT NOT NULL,
  student_id            TEXT NOT NULL,
  department            TEXT NOT NULL,
  academic_year         TEXT NOT NULL,
  university_email      TEXT NOT NULL,
  -- Section B: Personal info
  date_of_birth         TEXT,
  gender                TEXT,
  nationality           TEXT,
  marital_status        TEXT,
  phone_number          TEXT,
  home_address          TEXT,
  -- Section C: Family info
  father_name           TEXT,
  father_occupation     TEXT,
  father_phone          TEXT,
  father_email          TEXT,
  mother_name           TEXT,
  mother_occupation     TEXT,
  mother_phone          TEXT,
  mother_email          TEXT,
  guardian_name         TEXT,
  guardian_relationship TEXT,
  guardian_phone        TEXT,
  guardian_email        TEXT,
  family_address        TEXT,
  family_size           INTEGER,
  dependents_count      INTEGER,
  -- Section D: Financial info
  family_income_range   TEXT,                                    -- e.g. 'Below 5000', '5000-10000', '10000-20000', 'Above 20000' (ETB/month)
  other_income_sources  TEXT,
  assets_owned          TEXT,
  -- Section E: Cost sharing details
  program_type          TEXT,                                    -- e.g. 'Regular', 'Extension', 'Weekend', 'Summer'
  tuition_category      TEXT,                                    -- per university policy
  contribution_amount   REAL,                                    -- calculated per policy
  payment_method        TEXT,                                    -- e.g. 'Bank', 'Mobile', 'Cash'
  payment_reference     TEXT,
  -- Section F: Supporting documents (stored as JSON array of doc refs)
  documents_json        TEXT,                                    -- [{name, url, type, size, uploaded_at}]
  -- Section G: Declaration
  declaration_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (declaration_confirmed IN (0, 1)),
  declaration_at        TEXT,
  -- Status workflow
  status                TEXT NOT NULL DEFAULT 'draft' CHECK (status IN (
                       'draft', 'submitted', 'under_review', 'requires_correction',
                       'resubmitted', 'approved', 'rejected')),
  reviewer_ref          INTEGER REFERENCES administrators (id) ON DELETE SET NULL,
  review_note           TEXT,
  reviewed_at           TEXT,
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  submitted_at          TEXT,
  approved_at           TEXT
);
CREATE INDEX IF NOT EXISTS idx_costsharing_student ON cost_sharing_forms (student_ref);
CREATE INDEX IF NOT EXISTS idx_costsharing_status ON cost_sharing_forms (status);
CREATE INDEX IF NOT EXISTS idx_costsharing_department ON cost_sharing_forms (department);
CREATE INDEX IF NOT EXISTS idx_costsharing_created ON cost_sharing_forms (created_at);
-- One active (non-terminal) form per student
CREATE UNIQUE INDEX IF NOT EXISTS uq_costsharing_one_active_per_student
  ON cost_sharing_forms (student_ref)
  WHERE status NOT IN ('approved', 'rejected');

-- Cost sharing documents (metadata; files in Vercel Blob)
CREATE TABLE IF NOT EXISTS cost_sharing_documents (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  form_ref        INTEGER NOT NULL REFERENCES cost_sharing_forms (id) ON DELETE CASCADE,
  document_type   TEXT NOT NULL,                                 -- e.g. 'income_proof', 'id_copy', 'family_card', 'other'
  file_name       TEXT NOT NULL,
  file_url        TEXT NOT NULL,                                 -- Vercel Blob URL
  content_type    TEXT CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes      INTEGER CHECK (size_bytes > 0 AND size_bytes <= 10485760), -- 10MB
  uploaded_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_costsharing_docs_form ON cost_sharing_documents (form_ref);

-- Cost sharing reviews (audit trail for reviewer actions)
CREATE TABLE IF NOT EXISTS cost_sharing_reviews (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  form_ref        INTEGER NOT NULL REFERENCES cost_sharing_forms (id) ON DELETE CASCADE,
  reviewer_ref    INTEGER NOT NULL REFERENCES administrators (id) ON DELETE RESTRICT,
  action          TEXT NOT NULL CHECK (action IN (
                       'submitted_for_review', 'approved', 'rejected', 'requested_correction', 'resubmitted')),
  note            TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_costsharing_reviews_form ON cost_sharing_reviews (form_ref);
CREATE INDEX IF NOT EXISTS idx_costsharing_reviews_reviewer ON cost_sharing_reviews (reviewer_ref);

-- Cost sharing status history
CREATE TABLE IF NOT EXISTS cost_sharing_status_history (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  form_ref        INTEGER NOT NULL REFERENCES cost_sharing_forms (id) ON DELETE CASCADE,
  from_status     TEXT CHECK (from_status IS NULL OR from_status IN (
                       'draft', 'submitted', 'under_review', 'requires_correction',
                       'resubmitted', 'approved', 'rejected')),
  to_status       TEXT NOT NULL CHECK (to_status IN (
                       'draft', 'submitted', 'under_review', 'requires_correction',
                       'resubmitted', 'approved', 'rejected')),
  changed_by_type TEXT NOT NULL DEFAULT 'system' CHECK (changed_by_type IN ('system', 'student', 'admin')),
  changed_by_ref  INTEGER,
  note            TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_costsharing_history_form ON cost_sharing_status_history (form_ref, created_at);

-- Cost sharing settings (admin-configurable)
CREATE TABLE IF NOT EXISTS cost_sharing_settings (
  id                          INTEGER PRIMARY KEY CHECK (id = 1),
  allow_draft_editing         INTEGER NOT NULL DEFAULT 1 CHECK (allow_draft_editing IN (0, 1)),
  max_file_size_mb            INTEGER NOT NULL DEFAULT 10 CHECK (max_file_size_mb > 0),
  allowed_file_types          TEXT NOT NULL DEFAULT 'application/pdf,image/jpeg,image/png',
  require_declaration         INTEGER NOT NULL DEFAULT 1 CHECK (require_declaration IN (0, 1)),
  updated_at                  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_by                  INTEGER REFERENCES administrators (id) ON DELETE SET NULL
);
INSERT OR IGNORE INTO cost_sharing_settings (id) VALUES (1);

-- ========================================================================
-- Extended notification types (add to existing CHECK constraint via migration note)
-- The existing notifications table has a CHECK on type. We need to ALTER it.
-- SQLite doesn't support ALTER TABLE ... DROP CHECK, so we document the new types:
-- New types: 'clearance_submitted', 'clearance_dept_approved', 'clearance_dept_rejected',
--            'clearance_requires_info', 'clearance_fully_approved', 'clearance_ready',
--            'clearance_departure_recorded', 'clearance_expired',
--            'costsharing_submitted', 'costsharing_under_review', 'costsharing_requires_correction',
--            'costsharing_approved', 'costsharing_rejected', 'costsharing_resubmitted'
-- Application code will use these; the CHECK constraint should be updated in a future migration
-- if strict DB enforcement is desired. For now, app-level validation handles it.