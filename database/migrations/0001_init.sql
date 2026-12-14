-- JU-SmartID — 0001_init.sql
-- Initial schema for Turso (libSQL/SQLite dialect).
-- Applies to both local file databases (dev) and remote Turso databases.
-- Timestamps are UTC ISO-8601 TEXT ('YYYY-MM-DDTHH:MM:SSZ') for consistent ordering.
-- Foreign keys require: PRAGMA foreign_keys = ON (per connection; migrate/seed enable it).

-- ---------------------------------------------------------------------------
-- students: fictional demonstration records only (see scripts/seed.ts)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS students (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id        TEXT NOT NULL UNIQUE,               -- institutional number, e.g. JIT/2021/034
  full_name         TEXT NOT NULL,
  email             TEXT NOT NULL UNIQUE,
  department        TEXT NOT NULL,
  academic_year     TEXT NOT NULL,                      -- e.g. 'Year 3'
  profile_photo_url TEXT,
  password_hash     TEXT NOT NULL,                      -- scrypt hash, never plaintext (Phase 3)
  status            TEXT NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active', 'suspended', 'inactive')),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_students_status ON students (status);
CREATE INDEX IF NOT EXISTS idx_students_department ON students (department);

-- ---------------------------------------------------------------------------
-- administrators: separate identity table from students (role separation)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS administrators (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'admin'
                  CHECK (role IN ('admin', 'super_admin')),
  status        TEXT NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active', 'inactive')),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- ---------------------------------------------------------------------------
-- authentication_sessions: server-side sessions (Phase 3).
-- Only a SHA-256 hash of the session token is stored — never the raw token/cookie value.
-- Exactly one of student_ref / admin_ref is set, matching actor_type.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS authentication_sessions (
  id          TEXT PRIMARY KEY,                          -- SHA-256 hex of the session token
  actor_type  TEXT NOT NULL CHECK (actor_type IN ('student', 'admin')),
  student_ref INTEGER REFERENCES students (id) ON DELETE CASCADE,
  admin_ref   INTEGER REFERENCES administrators (id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL,
  last_seen_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  CHECK (
    (actor_type = 'student' AND student_ref IS NOT NULL AND admin_ref IS NULL) OR
    (actor_type = 'admin'   AND admin_ref   IS NOT NULL AND student_ref IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_sessions_student ON authentication_sessions (student_ref);
CREATE INDEX IF NOT EXISTS idx_sessions_admin   ON authentication_sessions (admin_ref);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON authentication_sessions (expires_at);

-- ---------------------------------------------------------------------------
-- otp_verifications: hashed, expiring, attempt-limited, single-use (Phase 5)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS otp_verifications (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  student_ref INTEGER NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  email       TEXT NOT NULL,                             -- registered email the code was sent to
  otp_hash    TEXT NOT NULL,                             -- SHA-256 of the code, never the code itself
  purpose     TEXT NOT NULL DEFAULT 'identity_verification'
                CHECK (purpose IN ('identity_verification')),
  attempts    INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  consumed_at TEXT,                                      -- set on success or when attempts exhausted
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_otp_student ON otp_verifications (student_ref);
CREATE INDEX IF NOT EXISTS idx_otp_expires ON otp_verifications (expires_at);
-- At most one unconsumed OTP per student at a time.
CREATE UNIQUE INDEX IF NOT EXISTS uq_otp_one_active_per_student
  ON otp_verifications (student_ref) WHERE consumed_at IS NULL;

-- ---------------------------------------------------------------------------
-- identity_verifications: outcome of OTP + simulated liveness (Phase 5).
-- A row is only 'verified' after BOTH checks pass; verified rows gate Phase 6.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS identity_verifications (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  student_ref INTEGER NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  otp_ref     INTEGER REFERENCES otp_verifications (id) ON DELETE SET NULL,
  status      TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'verified', 'failed')),
  liveness_passed INTEGER NOT NULL DEFAULT 0 CHECK (liveness_passed IN (0, 1)),
  verified_at TEXT,
  expires_at  TEXT,                                      -- verification validity window end
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_idv_student ON identity_verifications (student_ref);
CREATE INDEX IF NOT EXISTS idx_idv_student_status ON identity_verifications (student_ref, status);

-- ---------------------------------------------------------------------------
-- replacement_requests: one active (non-terminal) request per student.
-- Terminal states: completed, rejected. Partial unique index enforces the rule in DB.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS replacement_requests (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  tracking_number TEXT NOT NULL UNIQUE,                  -- e.g. JUSID-2026-8F3K2Q
  student_ref INTEGER NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  reason      TEXT NOT NULL CHECK (reason IN ('lost', 'stolen', 'damaged')),
  description TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  identity_verification_ref INTEGER REFERENCES identity_verifications (id) ON DELETE SET NULL,
  status      TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN (
                'submitted', 'identity_verification', 'awaiting_payment',
                'payment_under_review', 'payment_confirmed', 'processing',
                'ready_for_collection', 'completed', 'rejected')),
  fee_amount_etb REAL NOT NULL DEFAULT 250 CHECK (fee_amount_etb > 0),
  admin_note  TEXT,                                      -- rejection reason / admin explanation
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_requests_student ON replacement_requests (student_ref);
CREATE INDEX IF NOT EXISTS idx_requests_status  ON replacement_requests (status);
CREATE INDEX IF NOT EXISTS idx_requests_created ON replacement_requests (created_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_requests_one_active_per_student
  ON replacement_requests (student_ref)
  WHERE status NOT IN ('completed', 'rejected');

-- ---------------------------------------------------------------------------
-- payment_records: uploaded receipt is NOT proof of payment — admin approval decides.
-- Receipt files live in Vercel Blob (Phase 6); only metadata/URL is stored here.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_records (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  request_ref INTEGER NOT NULL REFERENCES replacement_requests (id) ON DELETE CASCADE,
  student_ref INTEGER NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  amount_etb  REAL NOT NULL CHECK (amount_etb > 0),
  receipt_url TEXT NOT NULL,                             -- Vercel Blob URL
  receipt_filename TEXT,
  receipt_content_type TEXT CHECK (receipt_content_type IN ('image/jpeg', 'image/png', 'application/pdf')),
  receipt_size_bytes INTEGER CHECK (receipt_size_bytes IS NULL OR (receipt_size_bytes > 0 AND receipt_size_bytes <= 5242880)),
  status      TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by INTEGER REFERENCES administrators (id) ON DELETE SET NULL,
  review_note TEXT,                                      -- required in-app when rejected (Phase 7)
  reviewed_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_payments_request ON payment_records (request_ref);
CREATE INDEX IF NOT EXISTS idx_payments_student ON payment_records (student_ref);
CREATE INDEX IF NOT EXISTS idx_payments_status  ON payment_records (status);

-- ---------------------------------------------------------------------------
-- request_status_history: append-only audit trail of every status change.
-- changed_by_ref is polymorphic (student or admin id) so it has no single FK;
-- changed_by_type says which table it refers to.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS request_status_history (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  request_ref    INTEGER NOT NULL REFERENCES replacement_requests (id) ON DELETE CASCADE,
  from_status    TEXT CHECK (from_status IS NULL OR from_status IN (
                   'submitted', 'identity_verification', 'awaiting_payment',
                   'payment_under_review', 'payment_confirmed', 'processing',
                   'ready_for_collection', 'completed', 'rejected')),
  to_status      TEXT NOT NULL CHECK (to_status IN (
                   'submitted', 'identity_verification', 'awaiting_payment',
                   'payment_under_review', 'payment_confirmed', 'processing',
                   'ready_for_collection', 'completed', 'rejected')),
  changed_by_type TEXT NOT NULL DEFAULT 'system'
                   CHECK (changed_by_type IN ('system', 'student', 'admin')),
  changed_by_ref INTEGER,
  note           TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_history_request ON request_status_history (request_ref, created_at);

-- ---------------------------------------------------------------------------
-- digital_ids: issued card + QR verification (Phase 8).
-- The QR carries a random secret token ONCE (at issuance); the DB stores only its
-- SHA-256 hash (verification_token_hash), so a DB leak cannot mint valid QR codes.
-- Deactivating (status != 'active') immediately invalidates QR verification.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS digital_ids (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  student_ref INTEGER NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  request_ref INTEGER REFERENCES replacement_requests (id) ON DELETE SET NULL,
  public_id   TEXT NOT NULL UNIQUE,                      -- human-readable serial printed on card, e.g. JU-ID-2026-000123
  verification_token_hash TEXT NOT NULL UNIQUE,          -- SHA-256 hex of the QR secret token
  status      TEXT NOT NULL DEFAULT 'active'
                CHECK (status IN ('active', 'deactivated', 'expired', 'replaced')),
  issued_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  expires_at  TEXT,
  deactivated_at TEXT,
  deactivated_by INTEGER REFERENCES administrators (id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_digital_student ON digital_ids (student_ref);
-- Exactly one active digital ID per student.
CREATE UNIQUE INDEX IF NOT EXISTS uq_digital_one_active_per_student
  ON digital_ids (student_ref) WHERE status = 'active';

-- ---------------------------------------------------------------------------
-- notifications: email/in-app notification log (Phases 5, 9).
-- student_ref is the recipient for student mail; admin_ref for admin-targeted rows.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  student_ref INTEGER REFERENCES students (id) ON DELETE CASCADE,
  admin_ref   INTEGER REFERENCES administrators (id) ON DELETE CASCADE,
  channel     TEXT NOT NULL DEFAULT 'email' CHECK (channel IN ('email', 'in_app')),
  type        TEXT NOT NULL CHECK (type IN (
                'otp_sent', 'identity_verified', 'request_submitted', 'status_changed',
                'payment_reviewed', 'id_ready', 'custom')),
  title       TEXT NOT NULL,
  body        TEXT,
  related_request_ref INTEGER REFERENCES replacement_requests (id) ON DELETE SET NULL,
  status      TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'sent', 'failed')),
  sent_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  CHECK (student_ref IS NOT NULL OR admin_ref IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_notifications_student ON notifications (student_ref, status);
CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications (created_at);
