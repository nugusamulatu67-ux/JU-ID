# JU-SmartID

**Smart digital student ID replacement & QR verification platform for Jimma University.**

> Hackathon demonstration prototype with fictional sample records. Not an officially integrated Jimma University system. No real student data is used.

Students request replacement of a lost, stolen, or damaged physical ID online, verify their identity (email OTP + simulated liveness), upload a payment receipt, track the request, receive notifications, and access a QR-verifiable digital ID. Administrators manage students, payments, requests, and digital IDs from a separate dashboard.

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | HTML5, CSS3, Vanilla JavaScript (responsive, no frameworks) |
| Backend | Node.js + TypeScript, Vercel Serverless Functions, REST API |
| Database | Turso (libSQL) — SQL migrations + seed script |
| Deployment | Vercel (frontend + API) |
| Email | Resend (OTP + status notifications) |
| Receipt storage | Vercel Blob |
| QR | QR generation/scanning library (Phase 8) |
| Liveness demo | Browser face-detection library (Phase 5, simulated only) |

Official Jimma University-inspired identity: Science Blue `#0067B8`, Crete Green `#608034`, Shakespeare Blue `#52A5D6`, Deep Blue `#004A85`, background `#F5F8FC`, text `#172B3A`.

## Project structure

```
public/                 Static frontend (pages, css/, js/)
api/
  index.ts              Sole Vercel function — re-exports the router
  _handlers/            Per-route handlers + router.ts (underscore = not a function)
  _lib/                 Server-only helpers (http, env, db, passwords) — not routes
scripts/                Dev server, migrate/seed/verify, smoke tests
database/migrations/    SQL migrations (0001_init.sql)
PROJECT_PROGRESS.md     Phase-by-phase progress log
```

On Vercel, `public/` is served statically and `vercel.json` rewrites every `/api/*` request to the single function in `api/index.ts`, which dispatches via `api/_handlers/router.ts` (required by the Hobby plan's 12-function limit; locally `scripts/dev-server.ts` routes directly to the same handlers).

## Getting started (Phase 1)

Prerequisites: Node.js ≥ 20.

```bash
npm install
npm run dev          # http://localhost:3000  (UI + /api/health)
```

Verify without a browser:

```bash
npm run typecheck    # TypeScript, no emit
npm run test:health  # builds, then smoke-tests GET /api/health handler
```

Or serve it the Vercel way with the Vercel CLI (`npx vercel dev`).

## Database (Phase 2)

Turso (libSQL) via `@libsql/client`, always with prepared statements. With no
`TURSO_DATABASE_URL` set, a local file database (`database/local.db`) is used
for development — zero accounts needed. Set `TURSO_DATABASE_URL` +
`TURSO_AUTH_TOKEN` to target a remote Turso database instead; the same
commands work unchanged.

```bash
npm run db:migrate   # apply database/migrations/*.sql (tracked in _migrations)
npm run db:seed      # 12 fictional students + 1 demo admin (idempotent)
npm run db:verify    # counts, FK integrity, constraint tests, password check
```

First seed generates demo passwords into the gitignored
`DEMO_CREDENTIALS.local.md` (never committed). Schema: `students`,
`administrators`, `authentication_sessions`, `otp_verifications`,
`identity_verifications`, `replacement_requests`, `payment_records`,
`request_status_history`, `digital_ids`, `notifications` — with FKs, CHECK
status constraints, indexes, and partial unique indexes (one active OTP /
replacement request / digital ID per student). See
`database/migrations/0001_init.sql`.

## Authentication (Phase 3)

- One general sign-in page: `/login.html` (`/admin-login.html` now redirects
  there). The form sends only email + password; the system identifies the
  account type from the credentials (students, then administrators) and
  routes to the right workspace. An explicit `role` is still accepted by
  the API for compatibility.
- `POST /api/auth/login` verifies scrypt hashes, creates a DB-backed session
  (`authentication_sessions`, hashed tokens only), and sets an HttpOnly
  `ju_session` cookie (7-day expiry). `POST /api/auth/logout` revokes it
  immediately; `GET /api/auth/me` returns the current actor or 401.
- Backend guards `requireStudent` / `requireAdmin` (`api/_lib/auth.ts`)
  enforce roles on the server for every protected route.
- Demo logins: see `DEMO_CREDENTIALS.local.md` (local only) and
  `npm run db:verify` for student IDs/emails. Tests: `npm run test:auth`.

## Student dashboard (Phase 4)

- `GET /api/student/dashboard` (student session required): profile, latest
  identity-verification state, request counters, pending payments, active
  digital ID (including QR payload + PNG so the card renders right on the
  dashboard), pending notifications — all from the database.
- `GET/PATCH /api/student/profile`: view profile; update only
  `profilePhotoUrl` (https). The student's name is registrar-registered and
  locked — sending `fullName` is rejected (400). All other
  registrar-controlled fields stay locked.
- Page: `/dashboard.html`. Tests: `npm run test:dashboard`.

## Identity verification (Phase 5)

- Page: `/verify.html` (student session required). Steps:
  1. `POST /api/identity/request-otp` — 6-digit code, SHA-256 hash stored,
     10-minute expiry, one active code at a time. Sent via Resend when
     `RESEND_API_KEY` is set; otherwise the code is shown in-app (labelled
     demo code) so the flow remains usable without email configured.
  2. `POST /api/identity/verify-otp` — attempt-limited (5), single-use.
  3. Liveness check in-browser (MediaPipe FaceLandmarker blink detection;
     manual blink-confirmation fallback when camera/CDN unavailable).
     Video never leaves the device.
  4. `POST /api/identity/complete-liveness` marks the verification
     `verified` for 24 hours — and each verification authorizes exactly
     ONE replacement request (consumed via `identity_verification_ref`),
     so every new request requires a fresh verification.
     `GET /api/identity/status` reports `isVerified` under the same rule.
- Tests: `npm run test:identity`.

## Replacement requests & payments (Phase 6)

- Pages: `/request.html` (submit; requires a fresh, unconsumed Phase 5 verification) and
  `/track.html` (list; `/track.html?id=<id>` for detail, history, payment).
- APIs (student session required, owner-only): `GET/POST /api/requests`,
  `GET /api/requests/:id`, `POST /api/requests/:id/payment`. One active
  request per student is enforced in the API and by a DB partial unique
  index; tracking numbers look like `JUSID-2026-XXXXXX`; fee is 250 ETB.
- Receipts: JPEG/PNG/PDF ≤ 3 MB, type + magic-byte validated, photos
  compressed in-browser. Stored in Vercel Blob when
  `VERCEL_BLOB_READ_WRITE_TOKEN` is set, otherwise in local `uploads/`
  (dev only, labelled `local-demo`). Upload ≠ payment confirmation —
  administrators approve in Phase 7.
- Tests: `npm run test:requests`.

## Admin dashboard & review workflow (Phase 7)

- Page: `/admin.html` (admin session required) — live statistics computed from
  the database (total students/requests, pending requests, pending payment
  verifications, approved-in-progress, completed, rejected), searchable
  student accounts, and a filterable/paginated request list.
- Review page: `/admin-request.html?id=<id>` — request + student + identity
  summary, every payment receipt (link + preview), payment approve/reject
  decisions, and the status workflow control.
- APIs (admin session required): `GET /api/admin/dashboard`,
  `GET /api/admin/students` (search/filter/pagination, never password hashes),
  `PATCH /api/admin/students/:id` (`active|suspended|inactive` — suspended
  students cannot log in), `GET /api/admin/requests`,
  `GET /api/admin/requests/:id`,
  `POST /api/admin/requests/:id/payment-review`
  (approve → `payment_confirmed`; reject requires a note → back to
  `awaiting_payment` for a corrected re-upload), and
  `POST /api/admin/requests/:id/transition`
  (`payment_confirmed → processing → ready_for_collection → completed`, or
  reject with a note). Every transition is transactional and appends status
  history + a queued notification.
- Tests: `npm run test:admin`.

## Digital ID & QR verification (Phase 8)

- Completing a replacement (admin transition to `completed`) automatically
  issues the student's digital ID in the same transaction; the previous
  active ID becomes `replaced`. IDs look like `JU-ID-2026-000001` and are
  valid for 4 years.
- Student card: `/digital-id.html` (`GET /api/student/digital-id`, student
  session required) — branded card with a server-generated QR code. The QR
  encodes `<APP_URL>/verify-id.html?id=<publicId>&t=<token>`. Tokens are
  HMAC-derived server-side; the database stores only SHA-256(token), so a DB
  leak cannot mint valid QR codes. Rotating `SESSION_SECRET` invalidates
  outstanding codes.
- Public verification: `/verify-id.html` (+ `GET /api/verify/:publicId?t=…`,
  no sign-in) checks the code against the live database and reports
  `valid` (name, student ID, department, year — never email/phone) or a
  reason: `not_found`, `invalid_token`, `deactivated`, `expired`,
  `replaced`, or `student_inactive`. The page also offers manual entry and
  optional camera scanning (jsQR); opening the QR link directly always works.
- Admin controls: `POST /api/admin/requests/:id/issue-digital-id` (idempotent
  issue/retry for completed requests) and
  `POST /api/admin/digital-ids/:id/deactivate` (immediate invalidation +
  student notification), both on the request review page.
- Tests: `npm run test:digital-id`.

## Notifications, E2E & security (Phase 9)

- Delivery worker: `processPendingNotifications` (`api/_lib/notifications.ts`)
  sends queued `notifications` rows via Resend, marks them `sent`/`failed`,
  and never fakes delivery — without `RESEND_API_KEY` it reports demo mode
  and leaves rows pending. Triggered daily by Vercel Cron on the Hobby plan
  (`GET /api/notifications/process`, Bearer `CRON_SECRET`; raise to every
  15 minutes on Pro) or manually by
  admins (`POST`, admin session or cron secret; “Process pending now” on the
  admin dashboard). Demo OTP audit rows are skipped (the OTP email itself is
  sent synchronously in Phase 5).
- Students: `/notifications.html` + `GET /api/student/notifications` (own
  history with delivery status). Admins: delivery-ops list
  (`GET /api/admin/notifications`) with pending/failed counters and
  `POST /api/admin/notifications/:id/requeue` for failed rows.
- Security hardening: suspending/inactivating an account now deletes its
  sessions immediately (verified by test) — reactivation requires a fresh
  login. Security headers (`nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy`, `Cache-Control: no-store`) are set on every API
  response and by `vercel.json`.
- Tests: `npm run test:notifications` (worker/auth/revocation) and
  `npm run test:e2e` (full journey with real logins).

## Official branding, polish & per-request verification (Phase 11)

- The Jimma University logo (`public/img/ju-logo.jpg` — the uploaded
  `ju-logo.jfif` copied byte-for-byte and given the `.jpg` extension its
  JPEG content needs for correct MIME serving) is shown in the
  header of every page and on the digital ID card (with a text-mark
  fallback if the image is unavailable). Site copy presents JU-SmartID as
  the official student ID service; development/demo wording was removed
  from all public pages.
- UI polish keeps the JU palette: sticky gradient header with animated nav
  underline, decorative radial-gradient background, gradient hero and
  digital ID card with sheen animation, card hover lift, section-title
  accent bars, and staggered fade-up entrances (disabled under
  `prefers-reduced-motion`).
- Identity verification is per-request: one verification authorizes
  exactly one replacement request; a fresh OTP + liveness check is
  required for every new request.
- Students cannot edit their registered name (API rejects `fullName`;
  dashboard shows it read-only).

## University-wide branding, student IDs, filters & bulk ID management (Phase 12)

- **Jimma University only** — all “Jimma Institute of Technology (JiT)”
  wording removed from pages, emails, and health output; the brand is
  `JU-SmartID — Jimma University` everywhere.
- **Student ID format** `RU<serial>/<YY>`: `RU` intake prefix, the
  student's serial number among students enrolled that year, and the
  enrollment year in the Ethiopian calendar (e.g. `RU1729/16` = enrolled
  2016 EC). Applied in the seed, the live database, lists, profiles,
  admin search, the digital ID card, and public verification.
- **Home page**: System status section removed; one **Sign in** entry
  point (general login identifies students vs administrators).
- **Digital ID card** (`/digital-id.html`, and now shown directly on the
  student dashboard): 16:9 landscape JU design (Phase 13) — navy header
  with emblem + motto ribbon and gold curves, faded clock-tower campus
  backdrop, photo left, Name/Program/ID No center, QR right, navy footer
  with green active pill, JU-ID/Issued/Expires metadata, and
  www.ju.edu.et.
- **Admin filters**: students, replacement requests, and digital IDs can
  all be filtered by **department and academic year** (plus search/status).
- **Bulk deactivation**: `GET /api/admin/digital-ids` (filterable list) and
  `POST /api/admin/digital-ids/deactivate` `{ ids:[…] }` deactivate many
  active IDs at once, notify each student, and report skipped IDs.

## Production deployment (Phase 10)

**Live demo:** https://ju-smartid.vercel.app (Vercel project `ju-smartid`,
Turso database + Vercel Blob store `ju-smartid-receipts-7303`).

- Production env vars mirror `.env.local`: `TURSO_DATABASE_URL`,
  `TURSO_AUTH_TOKEN`, `SESSION_SECRET`, `CRON_SECRET`,
  `VERCEL_BLOB_READ_WRITE_TOKEN` (mirrored from the store-provisioned
  `BLOB_READ_WRITE_TOKEN`), and `APP_URL=https://ju-smartid.vercel.app`
  (drives QR verification links). `GET /api/health` reports which
  integrations are configured (booleans only).
- Resend is intentionally **not** configured for the demo: OTP codes are
  returned labelled as demo codes and notifications stay queued (visible
  in-app). Set a real `RESEND_API_KEY` + verified `RESEND_FROM_EMAIL` to
  switch to real email — no code change needed, and demo codes stop being
  returned the moment a key is present.
- Redeploy with `npx vercel deploy --prod` from the repo root (or push if
  Git auto-deploy is connected to the project).
- Demo walkthrough: see the Phase 10 section of `PROJECT_PROGRESS.md`.

### Troubleshooting: "localhost won't load" / dev server won't start (Windows)

1. **Run from the project folder.** The server only starts inside `JU-ID` (where `package.json` is). From PowerShell:
   ```powershell
   cd C:\Users\Lenovo\Desktop\JU-ID
   npm install   # first time only
   npm run dev
   ```
   Running `npm run dev` from `Desktop` instead fails with "ENOENT … package.json" — that is the most common cause.
2. **Keep the terminal open.** The site only loads while `npm run dev` is running in a terminal window. Closing it (or it stopping) makes the browser show "localhost refused to connect". On Windows you can instead double-click **`start-dev.cmd`** in the project folder.
3. **Port 3000 already in use:** the server prints a clear message. Either open http://localhost:3000 (a server is already running) or use another port:
   ```powershell
   $env:PORT = 3001; npm run dev
   ```
4. **`localhost` blank but server running:** try http://127.0.0.1:3000, and check http://localhost:3000/api/health returns JSON with `"ok": true`.

## Environment variables

Copy `.env.example` to `.env.local` and fill values locally; on Vercel set them in **Settings → Environment Variables**. Never commit secrets.

| Variable | Used from | Purpose |
|---|---|---|
| `TURSO_DATABASE_URL` | Phase 2 | Turso database URL |
| `TURSO_AUTH_TOKEN` | Phase 2 | Database auth token (server only) |
| `RESEND_API_KEY` | Phase 5 | Email OTP / notifications |
| `RESEND_FROM_EMAIL` | Phase 5 | Verified sender |
| `VERCEL_BLOB_READ_WRITE_TOKEN` | Phase 6 | Payment receipt storage |
| `SESSION_SECRET` | Phase 3 | Session signing secret (≥32 chars) |
| `CRON_SECRET` | Phase 9 | Vercel Cron bearer secret for `/api/notifications/process` |
| `APP_URL` | Phase 3+ | Public base URL (QR verification links) |

The production deployment is documented in **Phase 10** — see `PROJECT_PROGRESS.md`. `/api/health` reports which integrations are configured (booleans only, never values).

## Build order

Phase 1 Foundation → 2 Database → 3 Auth → 4 Student dashboard → 5 OTP + liveness → 6 Requests & payments → 7 Admin dashboard → 8 Digital ID & QR → 9 Notifications & full testing → 10 Vercel deployment. Details and status: `PROJECT_PROGRESS.md`.
