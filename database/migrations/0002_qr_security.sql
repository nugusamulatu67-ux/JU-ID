-- JU-SmartID — 0002_qr_security.sql (Phase 16)
-- QR verification hardening: per-card verification counters + full audit log.
-- Every public verification attempt is recorded in id_verification_events
-- (result, hashed IP, user-agent) so misuse of a copied QR code is visible
-- to registrars; successful verifications also bump the card's counters.

ALTER TABLE digital_ids ADD COLUMN verification_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE digital_ids ADD COLUMN last_verified_at TEXT;

CREATE TABLE IF NOT EXISTS id_verification_events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  digital_id_ref INTEGER REFERENCES digital_ids (id) ON DELETE SET NULL,
  public_id     TEXT NOT NULL,
  result        TEXT NOT NULL CHECK (result IN (
                  'valid', 'invalid_token', 'not_found', 'deactivated',
                  'expired', 'replaced', 'student_inactive')),
  ip_hash       TEXT,
  user_agent    TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_idverify_card ON id_verification_events (digital_id_ref, created_at);
CREATE INDEX IF NOT EXISTS idx_idverify_created ON id_verification_events (created_at);
