# Database migrations

SQL migration files for the Turso (libSQL) database, applied in filename order
by `npm run db:migrate` (`scripts/migrate.ts`), which records applied files in
a `_migrations` table and skips ones already applied.

- `0001_init.sql` — initial schema: students, administrators,
  authentication_sessions, otp_verifications, identity_verifications,
  replacement_requests, payment_records, request_status_history,
  digital_ids, notifications. Primary/foreign keys, CHECK status constraints,
  indexes, and partial unique indexes (one active OTP per student, one active
  replacement request per student, one active digital ID per student).

Run against the local dev database or a remote Turso database (same commands;
target is selected by `TURSO_DATABASE_URL`):

```bash
npm run db:migrate
npm run db:seed
npm run db:verify
```
