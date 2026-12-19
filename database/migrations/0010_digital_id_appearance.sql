-- JU-SmartID — 0010_digital_id_appearance.sql
-- Registrar control over whether an issued digital ID appears to its owner.
-- appearance_enabled = 1 (default): the card shows on the student's dashboard
--   and digital ID page. 0: hidden from the student (record kept, QR still
--   verifies publicly) until a registrar shows it again.
-- appearance_changed_at / appearance_changed_by audit the registrar action.
-- A registrar can also hard-delete a digital ID record entirely (DELETE).

ALTER TABLE digital_ids ADD COLUMN appearance_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE digital_ids ADD COLUMN appearance_changed_at TEXT;
ALTER TABLE digital_ids ADD COLUMN appearance_changed_by INTEGER REFERENCES administrators (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_digital_appearance ON digital_ids (appearance_enabled);
