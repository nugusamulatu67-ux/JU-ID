-- JU-SmartID — 0008_security_officer_role.sql
-- Adds 'security_officer' role to administrators for dedicated laptop
-- registration officers. Security officers sign in with their own
-- credentials and access ONLY the laptop registration page — never the
-- administrator dashboard.

PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS administrators_new (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'admin'
                  CHECK (role IN ('admin', 'super_admin', 'security_officer')),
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
