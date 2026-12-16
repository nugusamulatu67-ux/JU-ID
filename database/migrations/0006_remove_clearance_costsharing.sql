-- 0006: Remove the Campus Clearance and Digital Cost Sharing features.
--
-- All phase-2 tables are dropped. Department/officer seed rows and any
-- phase-2 data were removed by the corresponding application deletion; this
-- migration only cleans the schema. Core tables (students, administrators,
-- replacement_requests, digital_ids, notifications, etc.) are untouched.

DROP TABLE IF EXISTS cost_sharing_documents;
DROP TABLE IF EXISTS cost_sharing_reviews;
DROP TABLE IF EXISTS cost_sharing_status_history;
DROP TABLE IF EXISTS cost_sharing_forms;
DROP TABLE IF EXISTS cost_sharing_settings;

DROP TABLE IF EXISTS clearance_approvals;
DROP TABLE IF EXISTS clearance_status_history;
DROP TABLE IF EXISTS gate_verifications;
DROP TABLE IF EXISTS clearance_requests;
DROP TABLE IF EXISTS clearance_settings;
DROP TABLE IF EXISTS department_officers;
DROP TABLE IF EXISTS clearance_departments;