-- JU-SmartID — 0007_laptop_registration.sql
-- Digital Laptop Registration & Verification module.
-- Laptops are linked to a student's Digital ID. Registrations start as
-- 'pending' and must be approved by an administrator before they pass
-- public verification. Only 'approved' registrations verify publicly.

CREATE TABLE IF NOT EXISTS laptop_registrations (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  student_ref     INTEGER NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  serial_number   TEXT NOT NULL UNIQUE,
  brand           TEXT NOT NULL,
  model           TEXT NOT NULL,
  description     TEXT,
  status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'approved', 'deactivated', 'rejected')),
  registered_by   INTEGER REFERENCES administrators (id) ON DELETE SET NULL,
  approved_at     TEXT,
  approved_by     INTEGER REFERENCES administrators (id) ON DELETE SET NULL,
  deactivated_at  TEXT,
  deactivated_by  INTEGER REFERENCES administrators (id) ON DELETE SET NULL,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_laptop_student ON laptop_registrations (student_ref);
CREATE INDEX IF NOT EXISTS idx_laptop_serial ON laptop_registrations (serial_number);
CREATE INDEX IF NOT EXISTS idx_laptop_status ON laptop_registrations (status);

-- Audit log for public laptop verification attempts (IP hashed, never raw).
CREATE TABLE IF NOT EXISTS laptop_verification_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  laptop_ref  INTEGER REFERENCES laptop_registrations (id) ON DELETE SET NULL,
  serial_number TEXT NOT NULL,
  result      TEXT NOT NULL,
  ip_hash     TEXT NOT NULL,
  user_agent  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_laptop_verify_events_serial ON laptop_verification_events (serial_number);
CREATE INDEX IF NOT EXISTS idx_laptop_verify_events_created ON laptop_verification_events (created_at);
