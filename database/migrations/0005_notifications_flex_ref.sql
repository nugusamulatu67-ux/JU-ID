-- 0005: Drop the over-narrow FK on notifications.related_request_ref.
--
-- related_request_ref is polymorphic: it may point at replacement_requests
-- (phase 1) OR clearance_requests / cost_sharing_forms (phase 2). The original
-- FK -> replacement_requests(id) made phase-2 inserts fail with
-- SQLITE_CONSTRAINT: FOREIGN KEY constraint failed. SQLite cannot ALTER away a
-- FK, so the table is recreated in place: new table (no related_request_ref FK,
-- still the expanded type list from 0004) -> copy -> drop old -> rename.

CREATE TABLE notifications_new (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  student_ref INTEGER REFERENCES students (id) ON DELETE CASCADE,
  admin_ref   INTEGER REFERENCES administrators (id) ON DELETE CASCADE,
  channel     TEXT NOT NULL DEFAULT 'email' CHECK (channel IN ('email', 'in_app')),
  type        TEXT NOT NULL CHECK (type IN (
                'otp_sent', 'identity_verified', 'request_submitted', 'status_changed',
                'payment_reviewed', 'id_ready', 'custom',
                'clearance_submitted', 'clearance_dept_approved', 'clearance_dept_rejected',
                'clearance_requires_info', 'clearance_fully_approved', 'clearance_ready',
                'clearance_departure_recorded', 'clearance_expired', 'clearance_status_changed',
                'costsharing_submitted', 'costsharing_under_review',
                'costsharing_requires_correction', 'costsharing_approved',
                'costsharing_rejected', 'costsharing_resubmitted')),
  title       TEXT NOT NULL,
  body        TEXT,
  related_request_ref INTEGER,
  status      TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'sent', 'failed')),
  sent_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  CHECK (student_ref IS NOT NULL OR admin_ref IS NOT NULL)
);

INSERT INTO notifications_new
  (id, student_ref, admin_ref, channel, type, title, body,
   related_request_ref, status, sent_at, created_at)
SELECT id, student_ref, admin_ref, channel, type, title, body,
       related_request_ref, status, sent_at, created_at
FROM notifications;

DROP TABLE notifications;
ALTER TABLE notifications_new RENAME TO notifications;

CREATE INDEX IF NOT EXISTS idx_notifications_student ON notifications (student_ref, status);
CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications (created_at);