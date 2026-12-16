# JU-SmartID — Project Progress

Project: **JU-SmartID** for Jimma University (Jimma Institute of Technology) — hackathon demonstration prototype, fictional sample data only.
Stack: HTML/CSS/Vanilla JS frontend · Node.js + TypeScript Vercel Serverless API · Turso (libSQL) · Resend · Vercel Blob.

Brand tokens (in `public/css/main.css`): Science Blue `#0067B8`, Crete Green `#608034`, Shakespeare Blue `#52A5D6`, Deep Blue `#004A85`, Background `#F5F8FC`, Text `#172B3A`.

---

## PHASE 1 — Project initialization and architecture

**Objective:** Empty workspace → runnable, Vercel-compatible skeleton with Jimma University branding, a TypeScript API proof-of-life (`GET /api/health`), local dev server, and docs. No database, auth, or feature pages yet (Phases 2–3).

**Dependencies:** Node.js ≥ 20 (verified: Node v24.20.0, npm 11.19.0). No external service accounts needed this phase.

**Files created:**
- `package.json` — name `ju-smartid`, scripts `dev` / `build` / `typecheck` / `test:health`; devDeps: typescript, @types/node, @vercel/node, tsx. Runtime service SDKs (Turso, Resend, Blob, QR, face detection) are added in the phase that first uses them.
- `tsconfig.json` — strict TS for `api/**` + `scripts/**`, ES2022/ESNext.
- `vercel.json` — framework-less Vercel config: `npm run build`, security headers, `Cache-Control: no-store` on `/api/*`.
- `.gitignore`, `.env.example` — secrets excluded; all required env vars listed with placeholders.
- `public/index.html` — landing page (problem/solution, journey, live API status panel, roadmap). No dead buttons: only in-page anchors + the working health check.
- `public/css/main.css` — JU brand variables, responsive layout, accessible focus states, reduced-motion support.
- `public/js/app.js` — fetches real `GET /api/health`, renders status + JSON (with error state).
- `public/favicon.svg` — JU mark.
- `api/health.ts` — `GET /api/health` → `{ok, app, phase, timestamp, env:{…configured booleans…}}`; 405 with `Allow` for other methods.
- `api/_lib/http.ts` — server-only helpers: security headers, JSON responses, 405, error envelope.
- `api/_lib/env.ts` — server-only typed env accessors (never imported by frontend).
- `scripts/dev-server.ts` — local server: static `public/` + `/api/health` (tsx). Vercel serves the same without it.
- `scripts/test-health.mjs` — smoke test of compiled handler (200 shape, headers, 405).
- `database/migrations/README.md` — placeholder; SQL migrations land in Phase 2.
- `README.md` — setup, structure, env-var table.

**Manual action required from you:** None for Phase 1. Accounts for Turso / Resend / Vercel Blob are created in Phase 10 guidance (DB itself in Phase 2 needs a Turso database — instructions will be given then; until then the app runs without credentials and `/api/health` reports them as unconfigured).

**Verification (all passed):**
- `npm install` — 117 packages installed (Node v24.20.0 / npm 11.19.0). Note: `npm audit` reports 9 transitive advisories in dev-only tooling (glob via @vercel/node/tsx chain); no runtime code ships them to users — revisit before Phase 10 if `npm audit fix` is clean.
- `npm run typecheck` — clean (strict, no errors).
- `npm run test:health` — 8/8 PASS: GET → 200 `{ok:true, app:"JU-SmartID", phase:1, timestamp}`, `Cache-Control: no-store`; POST → 405 with `Allow: GET`.
- `npm run dev` + HTTP checks — `/` 200, `/css/main.css` 200, `/js/app.js` 200, `/favicon.svg` 200, `POST /api/health` 405. Health JSON correctly reports all integrations unconfigured (no credentials set yet).

**Status:** ✅ Complete — pushed to GitHub before Phase 2.
- Git: standalone repo inside `JU-ID/` (the parent `Desktop` folder is a separate git repo and was NOT pushed). `origin` = https://github.com/nugusamulatu67-ux/JU-ID.git, branch `main`, initial commit `b3b030c` "Phase 1: JU-SmartID foundation for Jimma University" (19 files; `node_modules/` and `.env` excluded by `.gitignore`).
- Dev-server fix (localhost): server verified working from the `JU-ID` folder (`npm run dev` → http://localhost:3000 → 200). Hardened `scripts/dev-server.ts` with a friendly port-in-use message, added double-click `start-dev.cmd`, and documented troubleshooting in `README.md` (run from the JU-ID folder, keep terminal open, `127.0.0.1` fallback, `$env:PORT` override).

---

## PHASE 2 — Database design, SQL migrations, and sample records

**Objective:** Normalized Turso schema with constraints/indexes, ordered SQL migration, reusable migrate/seed/verify scripts, and server-side DB client — fully testable locally (libSQL file DB) with zero external accounts; remote Turso uses the identical commands via env vars.

**Dependencies:** `@libsql/client` (only new runtime dep). Password hashing uses Node `crypto.scrypt` (no new dep) so Phase 3 login can verify seeded accounts.

**Files created/modified:**
- `database/migrations/0001_init.sql` — 10 tables: `students`, `administrators`, `authentication_sessions` (token-hash PK, exactly-one-actor CHECK), `otp_verifications` (hashed/expiring/attempt-limited + partial unique one-active), `identity_verifications`, `replacement_requests` (9-status CHECK + partial unique one-active), `payment_records` (receipt metadata, type/size CHECKs), `request_status_history`, `digital_ids` (QR secret stored as SHA-256 hash + partial unique one-active), `notifications`. FKs with CASCADE/SET NULL, UTC ISO timestamps, indexes on status/FK/created columns.
- `database/migrations/README.md` — updated with run commands.
- `api/_lib/db.ts` — cached libSQL client; remote via `TURSO_DATABASE_URL`, else local `file:database/local.db` (dev only, refused in production); `pingDb()`, `enableForeignKeys()`.
- `api/_lib/passwords.ts` — `hashPassword`/`verifyPassword` (scrypt, timing-safe compare, parameters embedded in stored format).
- `scripts/migrate.ts` — applies `*.sql` in order via `executeMultiple` (libSQL Transaction.execute misreports DDL success — noted in code), tracks `_migrations`, idempotent.
- `scripts/seed.ts` — 12 fictional JiT students (Software Eng ×2, CS ×2, Electrical ×2, Civil ×2, Mechanical, Chemical, Biomedical, Architecture) + 1 demo admin; upsert-by-email idempotent; demo passwords generated first run into gitignored `database/seed.config.local.json` + `DEMO_CREDENTIALS.local.md` (never committed).
- `scripts/verify-db.ts` — counts, seeded account list (no secrets), `foreign_key_check`, scrypt verify against seeded hash, 6 rolled-back negative tests (duplicate email, bad status CHECK, session FK, second active request/OTP/digital ID).
- `api/health.ts` — additive: async DB ping → `database: connected|not_configured|error`, `env.databaseTarget`; version 0.2.0/phase 2. `scripts/test-health.mjs` updated (9 checks).
- `package.json` — `db:migrate`, `db:seed`, `db:verify` scripts; `.gitignore` — local DB + seed config; `README.md` — Phase 2 database section; landing roadmap updated.

**Verification (all passed):** `npm run typecheck` clean · `db:migrate` applied `0001_init.sql` (11 tables incl. `_migrations`) · `db:seed` → 12 students, 1 admin · `db:verify` → all PASS (FK clean, scrypt verified, 6/6 negative constraint tests) · re-run migrate+seed idempotent (skip + counts stable) · `test:health` 9/9 PASS.

**Remote Turso applied (2026-12-14, user-provided demo database):** credentials stored ONLY in gitignored `.env.local` (`git check-ignore` verified; never committed/printed) with a locally generated `SESSION_SECRET`. `api/_lib/env.ts` now loads `.env.local` once via `process.loadEnvFile` (platform env on Vercel unaffected). Ran against remote: `db:migrate` applied `0001_init.sql`, `db:seed` → 12 students + 1 admin, `db:verify` → all PASS remotely. Dev-server health now reports `databaseTarget: "remote"`, `databaseConfigured: true`, `sessionSecretConfigured: true`, `database: "connected"`. Local `database/local.db` remains as offline fallback only when env vars are absent. Recommendation: rotate the Turso token after the demonstration (it was shared in chat), and set the same values as Vercel env vars at Phase 10 deploy.

**Status:** ✅ Complete — awaiting review before Phase 3.

---

## PHASE 3 — Authentication and role management

**Objective:** Working student + admin authentication with separate portals, server-side DB sessions (HttpOnly cookies), backend RBAC, and login/dashboard-shell pages — against the remote Turso DB seeded in Phase 2.

**Dependencies:** Phase 2 schema (`authentication_sessions`, scrypt hashes in `api/_lib/passwords.ts`, `SESSION_SECRET` in `.env.local`). No new packages.

**Files created/modified:**
- `api/_lib/session.ts` — opaque 32-byte tokens; DB stores only HMAC-SHA256(token, SESSION_SECRET) (plain SHA-256 fallback in dev without secret); 7-day expiry; `createSession`/`destroySession`/`getActor`; `ju_session` cookie: HttpOnly, SameSite=Lax, Path=/, Secure in production/https; expired sessions purged on read.
- `api/_lib/auth.ts` — credential verification (constant-path dummy-hash verify for unknown emails), per-process failed-attempt limiter (5 → 15 min lockout, demo-grade backstop), `requireAuth`/`requireStudent`/`requireAdmin` guards returning 401/403 envelopes — enforcement is server-side on every protected route.
- `api/auth/login.ts` — `POST {role,email,password}`; role-isolated (student creds only via student portal, admin only via admin portal); validation (role/email/password), 401/403/429 mapping; sets cookie, returns public profile only (no hashes).
- `api/auth/logout.ts` — deletes session row (immediate revocation) + clears cookie; idempotent. `api/auth/me.ts` — `GET` current actor or 401.
- `public/login.html`, `public/admin-login.html` — separate portals sharing `public/js/login.js` (role from `data-role`; already-signed-in users redirect to their dashboard; server error messages surfaced via `role="alert"`).
- `public/dashboard.html` (student shell: real `/api/auth/me` profile + sign-out; full dashboard Phase 4), `public/admin.html` (admin shell; full dashboard Phase 7) — guarded by `public/js/auth.js` UX redirect (backend remains the authority).
- `public/css/main.css` — auth card/form/alert/profile styles. `public/index.html` — header Student/Admin login links, Phase 3 badge/roadmap.
- `scripts/dev-server.ts` — generalized route table (`/api/health`, `/api/auth/*`) with JSON body parsing mirroring Vercel; unknown `/api/*` → JSON 404.
- `scripts/test-auth.mjs` + `test:auth` script — 17 checks. `api/health.ts` version 0.3.0/phase 3.

**Verification (all passed):** typecheck clean · `test:auth` 17/17 against remote Turso (wrong password 401/no cookie, validation 400, method 405, student login+HttpOnly cookie+profile without hash leak, `/me` 200/401, cross-role portals both rejected, admin login/me, logout revokes session immediately) · `test:health` regression 9/9 · live HTTP flow via dev server: login page/admin page/dashboard 200, `POST /api/auth/login` 200 → `GET /me` returns Selam Tesfaye (JIT/2022/011) → logout 200 → `/me` 401. (Note: an initial `curl -d` 400 was PowerShell 5.1 quote-mangling of the JSON body, not an app bug — confirmed via `Invoke-WebRequest`.)

**Manual action required from you:** None. Try it: open http://localhost:3000 → “Student login”, use a seeded student email from `npm run db:verify` with the password in `DEMO_CREDENTIALS.local.md`; admin portal is at “Admin login” with the registrar-admin account.

**Status:** ✅ Complete — awaiting review before Phase 4.

---

## PHASE 4 — Student dashboard and profile

**Objective:** Real student dashboard (not a shell): profile display/edit and DB-backed overview counters (identity verification, requests, payments, digital ID, notifications) behind `requireStudent`.

**Dependencies:** Phase 3 sessions/RBAC + Phase 2 tables. No new packages.

**Files created/modified:**
- `api/_lib/student.ts` — shared `getStudentProfile` read-model.
- `api/student/dashboard.ts` — `GET /api/student/dashboard`: profile + latest `identity_verifications` row (or null) + request total/active counts + pending payments + active digital ID summary (public fields only) + pending notifications. All values queried from Turso in parallel; empty states are honest nulls/zeros until Phases 5–8 write records.
- `api/student/profile.ts` — `GET` full profile; `PATCH` allow-listed edits only (`fullName` 2–100 chars, `profilePhotoUrl` https-only or clear). Registrar-controlled fields (student ID, email, department, academic year, status) are rejected; unsupported methods 405.
- `public/dashboard.html` — rewritten: greeting, overview stat cards, profile card (photo/details), edit form with success/error alerts, next-steps list with phase badges (informational, no dead buttons). `public/js/dashboard.js` — loads via `/api/student/dashboard`, renders, submits PATCH then re-renders.
- `scripts/dev-server.ts` — routes `/api/student/profile|dashboard` added (PATCH body parsing already supported).
- `scripts/test-dashboard.mjs` + `test:dashboard` script — 18 checks. Health bumped to 0.4.0/phase 4; landing hero/roadmap updated.

**Verification (all passed):** typecheck clean (one `unknown[]` args typing error found + fixed) · `test:dashboard` 18/18 against remote Turso: no-session 401 ×2, admin-session RBAC 403 ×2, dashboard aggregates match seed, PATCH validation (non-https photo 400, registrar-field 400, short name 400, DELETE 405), valid PATCH round-trip persisted then seeded name restored · regressions `test:health` 9/9 and `test:auth` 17/17 · live HTTP: dashboard page 200, login 200, dashboard API returns Selam Tesfaye Mekonnen / Software Engineering with total=0, identity=null, digitalId=null; no-cookie → 401.

**Manual action required from you:** None. Open http://localhost:3000 → Student login → dashboard shows your profile and live counters; try editing your full name/photo URL (registrar fields stay locked).

**Status:** ✅ Complete — awaiting review before Phase 5.

---

## PHASE 5 — OTP and simulated liveness verification

**Objective:** Complete the verification sequence: OTP request (hashed, expiring, attempt-limited, single-use) → OTP verify → simulated camera liveness → `verified` status valid 24h. Email via Resend when configured; clearly-labelled demo fallback otherwise.

**Dependencies:** Phase 3 student sessions; `identity_verifications`/`otp_verifications`/`notifications` tables. Optional `RESEND_API_KEY` (not yet configured — demo mode active). No new npm packages: Resend via HTTP API, liveness via MediaPipe Tasks Vision CDN (browser-only).

**Files created/modified:**
- `api/_lib/otp.ts` — CSPRNG 6-digit codes, SHA-256 storage, timing-safe compare, TTL 10 min / max 5 attempts constants.
- `api/_lib/email.ts` — Resend HTTP API sender (no SDK); returns `{sent, demo}` — `demo:true` only when no API key is set.
- `api/_lib/identity.ts` — latest/pending verification summaries shared by routes.
- `api/identity/request-otp.ts` — voids prior active codes (one-active rule), stores hash only, emails via Resend, logs `notifications` row (`otp_sent`; sent/pending/failed). Plaintext code returned ONLY when `demoMode && NODE_ENV !== 'production'`. Real-email failure voids the code → 502.
- `api/identity/verify-otp.ts` — format check; expired → consumed + `OTP_EXPIRED`; wrong code increments attempts (`attemptsRemaining`), 5th → consumed + 429 `OTP_LOCKED`; correct → consumed (single-use) + pending `identity_verifications` row.
- `api/identity/complete-liveness.ts` — requires pending row + evidence `{faceDetected, blinks≥1, simulated?}`; marks `verified`, `liveness_passed=1`, expiry +24h; logs `identity_verified` notification. Explicitly documented/ labelled simulated demo — not real identity proofing.
- `api/identity/status.ts` — latest + pending + `isVerified` (window-aware), resumable after refresh.
- `public/verify.html` + `public/js/verify.js` — stepper UI: OTP request (DEMO banner with code when email unconfigured), code entry with attempts feedback, camera box. Liveness: `getUserMedia` + MediaPipe FaceLandmarker (CDN, CPU delegate) EAR blink counting (prompt: blink twice); 15s load timeout / camera denial → labelled simulated fallback (self-confirmed blinks, recorded `simulated:true`). Video never leaves the device. Already-verified and pending states resume correctly. Dashboard “Start identity verification” now links here.
- `scripts/dev-server.ts` — 4 identity routes added. `scripts/test-identity.mjs` + `test:identity` — 26 checks. Health 0.5.0/phase 5; landing updated.

**Verification (all passed):** typecheck clean · `test:identity` 26/26 against remote Turso (RBAC 401/403, hash-only storage asserted, wrong-code attemptsRemaining=4, liveness-before-OTP rejected, single-use enforced, liveness evidence validation, verified+24h, expiry via DB-forced past timestamp, lockout at 5th attempt, cleanup restores unverified state) · regressions health 9/9, auth 17/17, dashboard 18/18 · live HTTP: verify page 200, status unverified, request-otp demoMode with code, wrong code 401 (HTTP-check artifacts then cleaned from DB).

**Known limits / manual action (optional, for real email):** create a Resend account (resend.com → API key; verify a sending domain or use `onboarding@resend.dev` for testing), set `RESEND_API_KEY` + `RESEND_FROM_EMAIL` in `.env.local` (and Vercel at Phase 10) — demo mode switches off automatically. Camera liveness requires a secure context (localhost or https) and CDN access for MediaPipe; otherwise the simulated fallback applies by design.

**Post-Phase-5 fix — camera did not open (user-reported, fixed before Phase 6):** diagnosis showed server/`verify.js` serving correctly (HTTP 200, syntax clean); the failure mode is browser-side `getUserMedia` rejection (most commonly a previously denied Chrome camera permission — Chrome then rejects instantly with no new prompt — or a non-secure LAN address). The old generic error sat below the fallback panel, so it looked like the button did nothing. Fix in `verify.html`/`verify.js`: prominent `#cam-status` live region above the video box; explicit secure-context pre-check; per-error remedies (`NotAllowedError` → address-bar/site-settings + `chrome://settings/content/camera`; `NotFoundError` → no device; `NotReadableError` → device busy) with a “Try camera again” retry); preview `play()` failures handled separately; detector-load failure keeps the live preview and enables the simulated fallback; fallback auto-scrolls into view on camera failure. Backend unchanged.

**Status:** ✅ Complete — awaiting review before Phase 6.

---

## PHASE 6 — Replacement requests and payment receipt upload

**Objective:** Verified students submit lost/stolen/damaged requests (unique tracking numbers, one active per student), see the 250 ETB fee + demo payment instructions, upload receipts, and track status/history + payment state. Receipt upload is never proof of payment — admin approval is Phase 7.

**Dependencies:** Phase 5 valid-verification gate; `@vercel/blob` (production storage); local-demo storage fallback when no Blob token (dev only).

**Files created/modified:**
- `api/_lib/requests.ts` — fee constant (250 ETB), status/reason enums, unambiguous tracking-number generator (`JUSID-<year>-<6>`), valid-verification and active-request helpers.
- `api/_lib/storage.ts` — `storeReceipt`: Vercel Blob `put()` when `VERCEL_BLOB_READ_WRITE_TOKEN` set (random stored names under `receipts/req-<id>/`); else gitignored `uploads/receipts/` with `storage:"local-demo"` label; production-without-token refuses.
- `api/requests.ts` — `GET` own list (latest payment status subquery); `POST` validate reason/description(10–1000)/phone/email → 403 `IDENTITY_NOT_VERIFIED` unless a verified, unexpired Phase 5 verification exists → 409 on active duplicate (also DB partial-unique backstop) → transactional create: `submitted` history (student) → `awaiting_payment` (system) + `request_submitted` notification.
- `api/requests/[id].ts` — owner-only detail (404 cross-student): request, full history, payments.
- `api/requests/[id]/payment.ts` — owner-only; must be `awaiting_payment` with no pending payment (409s otherwise); validates declared type (JPEG/PNG/PDF), extension match, ≤3 MB decoded (under the 5 MB DB cap / serverless payload limits), and magic bytes; stores receipt; transactional `payment_under_review` transition + history + notification. Amount is server-set to the request fee.
- `public/request.html` + `js/request.js` — identity-status gate banner, prefilled student ID/email, reason/description/contact form, active-request notice, success panel linking to tracking.
- `public/track.html` + `js/track.js` — list mode (table → detail) and detail mode (status, fee/instructions with fictional demo account clearly marked, receipt upload with in-browser photo compression to ≤1600px JPEG, payments list with pending/rejected states, status-history timeline).
- `scripts/dev-server.ts` — `/api/requests` collection, dynamic `[id]` + `[id]/payment` pattern routes (query id injection mirroring Vercel), `/uploads/` static serving for local-demo receipts.
- `scripts/test-requests.mjs` + `test:requests` — 29 checks. Health 0.6.0/phase 6; dashboard + landing links updated; `.gitignore` adds `uploads/`.

**Verification (all passed):** typecheck clean (two relative-import errors in new routes found + fixed) · `test:requests` 29/29 against remote Turso: unverified gate 403, real Phase 5 verification setup, validation 400s, admin/no-session 403/401, create 201 (`JUSID-2026-…`, awaiting_payment, 250 ETB), duplicate 409, ownership 404s, receipt type/extension/magic mismatches 400, valid PNG stored `local-demo` pending at exactly 250 ETB, second-upload 409, detail/history transitions, cleanup removes rows + local file · regressions health 9/9, auth 17/17, dashboard 18/18, identity 26/26 · live HTTP: request/track pages 200, list API empty fee=250, unverified create gated 403, uploads route wired.

**Manual action required from you (optional, for real Blob storage):** in Vercel project → Storage → Blob create a store; set `VERCEL_BLOB_READ_WRITE_TOKEN` in `.env.local` — uploads then go to Vercel Blob automatically (label `vercel-blob`). Until then local-demo storage works on this machine only.

**Status:** ✅ Complete — awaiting review before Phase 7.

---

## PHASE 7 — Admin dashboard and request/payment review workflow

**Objective:** Administrators manage the full replacement lifecycle from a separate dashboard: live DB statistics, searchable student accounts (suspend/reactivate), searchable/filterable requests, receipt-by-receipt payment review, and a strict forward status workflow — every write transactional with history + queued student notification.

**Dependencies:** Phase 3 admin sessions/RBAC (`requireAdmin` on every route below), Phase 6 requests/payments/receipt storage. No new packages.

**Files created/modified:**
- `api/_lib/admin.ts` — `ALLOWED_TRANSITIONS` table + transactional `transitionRequest()` (status UPDATE + history row + `notifications` row in one write transaction; re-reads status inside the tx so stale/invalid moves are rejected atomically). Forward path `payment_confirmed → processing → ready_for_collection → completed`; rejection (note required, stored as `admin_note`) from pre-payment states; `payment_under_review` has no direct transitions (resolve payment first); terminal states accept none.
- `api/admin/dashboard.ts` — `GET /api/admin/dashboard`: seven live `COUNT(*)` stats (students, requests, pending = active non-terminal, pending payment verifications from `payment_records.status='pending'`, approved-in-progress, completed, rejected). Nothing hardcoded.
- `api/admin/students.ts` — `GET` searchable/filterable/paginated (`q` name/email/student ID, `department`, `status`, `limit`≤100/`offset`) list; password hashes are never selected; returns distinct departments for the filter dropdown.
- `api/admin/students/[id].ts` — `PATCH {status: active|suspended|inactive}`; suspended/inactive students get `403 ACCOUNT_INACTIVE` at login (Phase 3 `authenticate()`). Existing sessions are not retroactively revoked (Phase 9 hardening candidate, documented in code).
- `api/admin/requests.ts` — `GET` filterable list (status enum, reason, `q` across tracking/name/student ID/email) joined with student + latest payment status, paginated.
- `api/admin/requests/[id].ts` — `GET` full review payload: request, owning student profile, identity-verification summary, all payments (receipt URLs/metadata/review outcome), full status history.
- `api/admin/requests/[id]/payment-review.ts` — `POST {paymentId, decision, note?}` transactional: approve → payment `approved` + request `payment_confirmed`; reject (note ≥3 chars required) → payment `rejected` + request back to `awaiting_payment` with `admin_note`=note so the student can upload a corrected receipt. Only `pending` payments on `payment_under_review` requests are reviewable (409 otherwise); queues `payment_reviewed` notification (email delivery Phase 9).
- `api/admin/requests/[id]/transition.ts` — `POST {toStatus, note?}` via `transitionRequest()`; rejection requires a note; invalid moves → `400 INVALID_TRANSITION` with allowed next steps.
- `public/admin.html` (rewritten from Phase 3 shell) + `public/js/admin.js` — six live stat cards (+ rejected count), request table with search/status/reason filters and 10-per-page pagination linking to review, student table with search/department/status filters and Suspend/Deactivate/Reactivate actions (live feedback, no dead buttons).
- `public/admin-request.html` + `public/js/admin-request.js` — review page: request/student/identity summary, every receipt with link + image preview, approve/reject payment panel (only for a pending payment under review; rejection note enforced client + server), status-workflow control populated from the same transition table (server remains authoritative), full history timeline.
- `public/css/main.css` — admin stat grid, filter rows, table wrap, pager, small/danger buttons, receipt thumbnails.
- `scripts/dev-server.ts` — Phase 7 routes (static + dynamic patterns incl. `payment-review`/`transition`), query-string params now merged into `req.query` for list filters, image/PDF content types so local-demo receipts preview correctly.
- `scripts/test-admin.mjs` + `test:admin` script — 54 checks. Health 0.7.0/phase 7 (`test-health` updated).

**Verification (all passed):** typecheck clean · `test:admin` 54/54 against remote Turso: RBAC (student 403 / anonymous 401 on admin routes), live stat deltas across create → upload → reject → re-upload → approve → complete, student search/department filter with hash-leak assertion, suspend → login `403 ACCOUNT_INACTIVE` → reactivate, invalid/valid transitions incl. skip-step and terminal-state rejections, payment review 400/404/409 matrix, reject-with-note returning to `awaiting_payment` + corrected re-upload, approval to `payment_confirmed`, new request allowed after completion and after rejection, `payment_reviewed` notifications queued, cleanup verified (rows + receipt files gone, Abebe restored active) · regressions health 9/9, auth 17/17, dashboard 18/18, identity 26/26, requests 29/29 · live HTTP via restarted dev server: `/admin.html`, `/admin-request.html`, both JS files 200; unauthenticated admin APIs 401; real admin login → dashboard stats + 12 students + 8 departments + requests list all 200.

**Manual action required from you:** None. Try it: log in at Admin login → dashboard shows live counters; open a request's Review page to see receipts and drive the workflow. Digital-ID issuance on completion arrives in Phase 8 (completion currently ends at `completed` with history/notification only).

**Status:** ✅ Complete — awaiting review before Phase 8.

---

## PHASE 8 — Digital ID card, QR generation, and public verification

**Objective:** Completing a replacement automatically issues a QR-verifiable digital ID; students see their card + QR; anyone can verify a card on a public no-login page against the live database; administrators can re-issue or deactivate IDs with immediate effect.

**Dependencies:** Phase 2 `digital_ids` table (hash-only token storage, one-active partial unique index); Phase 7 completion transition. New npm dep: `qrcode` (+ `@types/qrcode`) for server-side QR PNG generation.

**Token design (important):** the QR payload is `<APP_URL>/verify-id.html?id=<publicId>&t=<token>` (a separate page from the Phase 5 identity-verification `/verify.html`). The token is derived deterministically — `base64url(HMAC-SHA256(SESSION_SECRET, "digital-id:"+publicId))[0..32]` — so the server can re-render the owner's QR on every load, while the DB stores only `SHA-256(token)`. A DB leak alone cannot mint valid QR codes (still needs the server key); verification compares hashes with `timingSafeEqual`. Rotating `SESSION_SECRET` invalidates outstanding QR codes (documented demo trade-off). Public IDs are sequential `JU-ID-<year>-<6 digits>`; validity is 4 years from issuance.

**Files created/modified:**
- `api/_lib/digital-id.ts` — token derivation/hashing, verify-URL builder, sequential public-ID allocation, transactional `issueDigitalId` (previous active → `replaced`), idempotent `issueDigitalIdForRequest` (queues `id_ready` notification), `deactivateDigitalId` (queues student notification), active/latest/by-request/by-public-ID lookups, expiry helper, leak-safe summary serializer.
- `api/_lib/admin.ts` — completion now issues the digital ID **inside the same transaction** as the status change/history; the student notification becomes `id_ready` naming the new public ID; transition result carries `digitalId`.
- `api/student/digital-id.ts` — `GET` owner card: profile + active ID (or latest inactive with honest status) + QR payload + server-generated QR PNG data URL. Token hash never serialized.
- `api/admin/requests/[id]/issue-digital-id.ts` — `POST` idempotent manual issuance for completed requests (200 `alreadyIssued` if an active ID is already linked; 409 `REQUEST_NOT_COMPLETED` otherwise; 201 on fresh issue).
- `api/admin/digital-ids/[id]/deactivate.ts` — `POST` immediate deactivation (404 missing / 409 not-active), student notified.
- `api/verify/[publicId].ts` — **public** `GET ?t=<token>`: always well-formed 200 `{valid, reason}` with reasons `valid|not_found|invalid_token|deactivated|expired|replaced|student_inactive`; valid responses show only name/student ID/department/year/public ID/dates — never email, phone, or hashes; malformed public IDs → 400.
- `api/admin/requests/[id].ts` — review payload now includes the linked `digitalId` (+ QR payload). `api/admin/dashboard.ts` — stats gain `activeDigitalIds`/`totalDigitalIds`.
- `public/digital-id.html` + `js/digital-id.js` — branded card (photo/initials, details, status, dates), QR image, public verification link; honest empty and deactivated/replaced/expired states with next-step links.
- `public/verify-id.html` + `js/verify-id.js` — public verifier (distinct from the Phase 5 `/verify.html` identity page): auto-checks `?id=&t=` from a scanned QR, manual public-ID/token form, and optional camera scanning (jsQR CDN + `getUserMedia`, secure-context/library failures degrade to a clear message — scanning the QR link directly always works).
- `public/dashboard.html|js`, `public/admin.html|js/admin.js`, `public/admin-request.html|js/admin-request.js`, `public/index.html` — dashboard "Open my digital ID" link + live public ID; admin stats card for active digital IDs; review page Digital ID section (issue/re-issue/deactivate with confirm); landing Phase 8 badge/roadmap.
- `public/css/main.css` — ID card, QR box, verify-result and scan-box styles.
- `scripts/dev-server.ts` — Phase 8 routes incl. `/api/verify/<publicId>` pattern. `scripts/test-admin.mjs`/`test-requests.mjs` cleanups now also delete `digital_ids` (auto-issue side effect). `scripts/test-digital-id.mjs` + `test:digital-id` — 50 checks. Health 0.8.0/phase 8.

**Verification (all passed):** typecheck clean · `test:digital-id` 50/50 against remote Turso: RBAC (student 401/403s, admin-on-student-endpoint 403), public verify reachable unauthenticated, completion auto-issues `JU-ID-2026-000001` (4-year expiry), stats delta, QR payload format (verify URL + 32-char token) + PNG data URL, token-hash leak assertions (student + public responses), valid/tampered/missing-token/unknown/malformed verification outcomes, idempotent re-issue vs 409 on incomplete, deactivation → `deactivated` everywhere + double-deactivate 409, re-issue → old stays deactivated/new valid, second completion supersedes → `replaced`, forced expiry → `expired`, suspended student → `student_inactive` then valid after reactivation, `id_ready` notifications ≥3, full cleanup verified · regressions health 9/9, auth 17/17, dashboard 18/18, identity 26/26, requests 29/29, admin 54/54 · live HTTP: digital-id/verify-id pages + JS 200, public verify `not_found` correct, student login → digital-id API honest null after test cleanup. (Pre-commit catch: the public verifier initially reused the Phase 5 `/verify.html` filename — caught by secret-scan/status review before committing; the identity page was restored byte-identical from git, the public verifier moved to `/verify-id.html`, QR payloads updated, and `test:digital-id` + `test:identity` re-run green. Both pages verified live-distinct.)

**Manual action required from you:** None. Try the demo end-to-end: student login → verify identity → request replacement → upload receipt → admin approves payment → processing → ready → completed → student opens "My digital ID" → scan/open the verification link (public page, works logged-out/in-private-window). Demo tip: after issuance, suspend the student in Admin → Students and re-check the link — it must report the account inactive.

**Status:** ✅ Complete — awaiting review before Phase 9.

---

## PHASE 9 — Email notifications, end-to-end testing, and security hardening

**Objective:** Deliver the notifications every earlier phase queued (Resend + scheduled worker), give students/admins visibility and control over delivery, prove the whole product with real-login E2E, and close the known Phase 7 security gap (suspension did not revoke live sessions).

**Dependencies:** Phase 5 `sendEmail` (Resend HTTP, no SDK); queued `notifications` rows from Phases 5–8; Phase 3 sessions. New env var `CRON_SECRET` (documented in `.env.example`; set it in Vercel at Phase 10).

**Files created/modified:**
- `api/_lib/notifications.ts` — `processPendingNotifications(db,{limit,sender})`: claims rows with a conditional UPDATE (no double-send under overlapping runs), resolves recipient from `students`/`administrators`, sends via Resend, flips rows to `sent` (+`sent_at`) or terminal `failed`. Honest demo mode: without `RESEND_API_KEY` it stops, leaves rows `pending`, reports `demoMode:true` — delivery is never faked. Demo `otp_sent` audit rows are skipped (OTP route sends synchronously; its pending rows are demo-only records). Sender is injectable for tests.
- `api/notifications/process.ts` — `GET` for Vercel Cron (Bearer `CRON_SECRET`; open only in non-production when no secret is set) and `POST` for admin session or cron secret; `{limit}` clamped 1–100. `vercel.json` gains a `*/15 * * * *` cron for this path.
- `api/student/notifications.ts` + `public/notifications.html`/`js/notifications.js` — student's own history (newest first, paginated, delivery-status badges, links to related requests); dashboard links to it. Viewing never mutates delivery state (no read-flag in schema).
- `api/admin/notifications.ts` + `api/admin/notifications/[id]/requeue.ts` — admin delivery-ops list (pending/failed counters, recipient, status filter) and failed→pending requeue (404/409 matrix). Admin dashboard gains an Email notifications section with “Process pending now”, refresh, and per-row Requeue.
- `api/_lib/session.ts` — **security hardening:** `getActor` now deletes the session and returns null when a student is suspended/inactivated or an admin inactivated. Suspension is immediate; reactivation does not revive the old session (fresh login required). Stale Phase 7 comment in `api/admin/students/[id].ts` updated.
- `api/_lib/env.ts` (`CRON_SECRET`), `api/health.ts` (0.9.0/phase 9 + `cronSecretConfigured`), `.env.example`, `scripts/dev-server.ts` (new routes), landing/dashboard/admin frontend wiring, `scripts/test-health.mjs` updated.
- `scripts/test-notifications.mjs` (38 checks) + `scripts/test-e2e.mjs` (19 checks) + `test:notifications`/`test:e2e` scripts.

**Verification (all passed):** typecheck clean · `test:notifications` 38/38: worker success path with injected sender (correct recipients, `sent_at`), failure → `failed` + captured error, demo honesty (real sender, no key → `demoMode`, zero sent, rows stay pending), cron-secret matrix (no/wrong secret 403, correct 200, student POST 403, admin POST 200, DELETE 405, bad JSON 400), student list ownership both directions, admin list counters/filter, requeue 200/404/409/403, **session revocation** (live session 200 → suspend → 401 → reactivate → still 401), security headers (`nosniff`, `DENY`, `no-store`) · `test:e2e` 19/19 with **real logins**: OTP→liveness→request→receipt→admin approve→processing→ready→completed→digital ID→public QR verify (logged out)→dashboard/notifications reflect journey→worker run→logout revokes session; full cleanup verified · regressions health 9/9, auth 17/17, dashboard 18/18, identity 26/26, requests 29/29, admin 54/54, digital-id 50/50 · live HTTP: notifications page/JS 200; dev worker run honest (`demoMode` semantics, OTP audit rows skipped: scanned 7 all skipped, 0 sent); admin list counters correct.

**Manual action required from you:** None for the demo (demo-mode queueing is intentional and labelled). Optional upgrade: set a real `RESEND_API_KEY` (+ verified `RESEND_FROM_EMAIL`) and `CRON_SECRET` in Phase 10 — queued emails then deliver for real every 15 minutes; no code change needed.

**Status:** ✅ Complete — awaiting review before Phase 10 (Vercel deployment).

---

## PHASE 10 — Vercel deployment & demonstration prep

**Objective:** Ship the complete system to production at `https://ju-smartid.vercel.app` backed by the existing Turso database and Vercel Blob, verify the full journey over live HTTPS, and leave a clean demo-ready state. Performed via Vercel CLI under the user's account (already logged in); all secret values were transferred from the gitignored `.env.local` / Blob-store provisioning without being printed or committed. Resend intentionally not configured (demo-mode OTP/queue, per user decision).

**Production configuration (Vercel project `ju-smartid`):**
- Env (Production): `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` (force-set from known-good local values), `SESSION_SECRET` (same value as local, so session/digital-ID derivation is consistent), `CRON_SECRET` (freshly generated), `VERCEL_BLOB_READ_WRITE_TOKEN` (mirrored from the store-provisioned `BLOB_READ_WRITE_TOKEN` — the app reads the `VERCEL_` name), `APP_URL=https://ju-smartid.vercel.app`. An earlier manual Resend key + lowercase duplicate vars were removed so demo mode is deterministic. Verified live via `/api/health`: `databaseTarget=remote`, `databaseConfigured/emailConfigured/blobConfigured/sessionSecretConfigured/cronSecretConfigured = true/false/true/true/true`.
- Blob: store `ju-smartid-receipts-7303` (public) created via CLI and connected; receipt uploads verified end-to-end (`storage:"vercel-blob"`).
- Cron: Hobby plan allows only daily cron → schedule `0 0 * * *` (daily midnight UTC) for `/api/notifications/process`; admins can also process on demand. Raise frequency on Pro.

**Hobby-plan function cap — single-function architecture:** the plan allows 12 serverless functions per deployment; JU-SmartID has 28 routes. All handlers moved to `api/_handlers/**` (underscore = not a function), with `api/_handlers/router.ts` dispatching by path and `api/index.ts` as the sole function. `vercel.json` rewrites `/api/:path*` → `/api/index?path=:path*`. (A `[...route]` catch-all was tried first; Vercel matched only single-segment paths on this layout — caught in live probing and replaced by the rewrite pattern before commit.) Dev server and tests were repointed to `_handlers` (tests import `dist/api/_handlers/...`; E2E gained router-dispatch checks incl. the `?path=` rewrite style).

**Demo-mode OTP in production (explicit decision):** with no Resend key, `request-otp` now returns the labelled demo code whenever email is unconfigured (previously non-production only) — otherwise live identity verification could never complete. Safe boundary retained: the moment a real `RESEND_API_KEY` is set, no code is ever returned. Must be revisited before any real-student use.

**Files:** `api/_handlers/**` (28 handlers, import depths adjusted), `api/_handlers/router.ts`, `api/index.ts`, `vercel.json` (rewrite + daily cron), `api/identity/request-otp.ts` + `api/_lib/email.ts` (demo-OTP rule/comments), `api/_handlers/health.ts` (1.0.0/phase 10), `scripts/dev-server.ts` + all `scripts/test-*.mjs` (import paths), `public/index.html` (live badge), docs.

**Verification (all passed):** typecheck clean · full local regressions post-consolidation (health 9/9, auth 17/17, dashboard 18/18, identity 26/26, requests 29/29, admin 54/54, digital-id 50/50, notifications 38/38, E2E 24/24 incl. 6 router checks) · live production: health 1.0.0/phase 10 all env booleans correct; 8 pages 200; routing probes (multi-segment 401s from handlers, not platform 404s); **full HTTP journey**: student login → demo OTP returned on prod → liveness → request `JUSID-2026-TPQZNG` → receipt uploaded to Blob (`vercel-blob` storage; first attempt exposed a newline-corrupted token from stdin piping — fixed by setting via `--value`) → admin approve → processing → ready → completed → digital ID `JU-ID-2026-000001` → student card QR payload on `ju-smartid.vercel.app` → public verify `valid:true` logged-out → admin stats reflect completion. Live smoke data + rows cleaned afterwards (one 1×1 test PNG remains orphaned in the demo Blob store — harmless).

**Demo script (5 minutes):** 1) Open the landing page → Student login with the demo credentials in `DEMO_CREDENTIALS.local.md` (Selam). 2) Verify identity (demo code shown on screen). 3) Submit a replacement request + upload any PNG receipt. 4) Admin login → dashboard stats move → open the request → approve payment → processing → ready → completed. 5) Student → My Digital ID → QR card; open/scan the verification link (logged out / private window) → green valid result. 6) Admin → Students → suspend Selam → re-check the link → account-inactive; reactivate.

**Status:** ✅ Complete — **JU-SmartID is live and demo-ready.** Post-demo housekeeping: rotate the Turso token (shared in chat during development) and `SESSION_SECRET`/`CRON_SECRET` if this deployment is kept public; consider a Pro plan + Resend domain for real email at 15-minute cron cadence.

---

## PHASE 11 — Official-look polish, logo, per-request verification & bug fixes

**Objective:** Address judge/user feedback after the Phase 10 deployment: (1) use the uploaded Jimma University logo site-wide and on the digital ID, (2) remove demo/hackathon/roadmap wording from all public pages so the site reads as the official system, (3) students must not edit their registered name, (4) modern UI/animation polish within the JU palette, (5) identity verification required for EVERY replacement request, (6) fix the `Cannot set properties of null (setting 'id')` crash on the submitted-request review page that hid the receipt upload.

**Logo:** the attached image could not be read directly by the model, but `ju-logo.jfif` was found in the user's Downloads folder and copied to `public/img/` (binary copy, content untouched); committed as `ju-logo.jpg` (same JPEG bytes) because Vercel serves `.jfif` as `application/octet-stream`, which our `nosniff` header could block. Every page header now renders it (`<img class="brand-logo">` over the JU text-mark fallback, removed on error), and the digital ID card shows it above the university name. Favicon remains the SVG mark.

**Bug #6 root cause:** `public/js/track.js` did `$("d-status").replaceWith(statusBadge(...))` then `$("d-status").id = "d-status"` — after replacement the id lookup returned `null` and threw, aborting `loadDetail()` before `renderPayments()`, so the payment form never unhid. Fixed by setting the id on the new badge before replacing.

**Per-request verification (#5):** `getValidIdentityVerification` (`api/_lib/requests.ts`) now also returns `null` when the latest verification is already referenced by a replacement request (`identity_verification_ref`) — one verification authorizes exactly one request. `GET /api/identity/status` uses the same rule for `isVerified`, so the request page re-prompts after each submission. POST ordering was swapped so an existing active request still surfaces `409 DUPLICATE_ACTIVE_REQUEST` first. Tests updated: Phase 6 gains consumed→403 / re-verify→201 checks; Phase 7 and Phase 8 suites re-verify before subsequent requests; Phase 9/11 note the admin create-without-reverify 403 check in the admin suite.

**Name lock (#3):** `PATCH /api/student/profile` rejects any `fullName` (400, registrar message) and only accepts `profilePhotoUrl`; dashboard form drops the name field and shows the registered name read-only with a registrar-correction note. Phase 4 test updated to assert rejection + unchanged DB name.

**Official wording (#2):** removed from all public pages — hackathon/demo/fictional disclaimers, footers (now “Registrar & Student Services”), the landing-page build-roadmap table and nav link, phase badges, “simulated liveness” labels (now “liveness check” / “manual confirmation”), demo payment-account wording, and the internal `DEMO_CREDENTIALS.local.md` reference on the login page. Internal identifiers (`demoOtp`, `simulated` evidence flag, CSS class) remain in code only — the OTP code box is still functionally required when email is unconfigured and now reads “Your one-time code”.

**UI polish (#4, JU colors unchanged):** sticky header with green underline + shadow, animated nav underlines, decorative multi-radial body background, gradient hero with orb decorations, gradient buttons with hover lift, card hover lift/shadow, section-title gradient accent bars, table row hover, staggered `fade-up` entrances, digital-ID card sheen sweep + glow orbs + logo plate, pop-in verification icon. All motion disabled under `prefers-reduced-motion`.

**Files:** `public/img/ju-logo.jpg` (new; uploaded jfif content), all 12 `public/*.html`, `public/css/main.css`, `public/js/{track,dashboard,request,verify,admin,app}.js`, `api/_lib/requests.ts`, `api/_handlers/identity/status.ts`, `api/_handlers/student/profile.ts`, `api/_handlers/requests.ts`, `api/_handlers/health.ts` (1.1.0/phase 11), tests (`test-dashboard`, `test-requests`, `test-admin`, `test-digital-id`, `test-health`), `README.md`, this log.

**Status:** ✅ Complete — full regressions pass (health, auth, dashboard, identity, requests incl. new consumed-verification checks, admin, digital-id, notifications, E2E), typecheck clean, secret scan clean, deployed to production and pushed.

---

## PHASE 12 — University-wide branding, EC student IDs, unified login, filters, bulk deactivation & dashboard card

**Objective:** User feedback round: (1) filter by department + year, (2) deactivate multiple digital IDs at once, (3) student IDs in `RU<serial>/<EC enrollment year>` format everywhere, (4) reformat the digital ID like the provided reference image in `public/img/`, (5) show the digital ID on the student dashboard, (6) remove System status from home, (7) one general login identifying user type from email+password, (8) remove “Jimma Institute of Technology” — JU only.

**Image limitation (item 4):** the model cannot view images, so `Jimma University Digital ID Card.png` (1672×941) could not be inspected visually. Its palette was sampled programmatically (dominant `#014083` deep blue + white) and the card rebuilt as a light physical-ID design matching that palette: deep-blue gradient band with JU logo + “JIMMA UNIVERSITY / Digital Student Identification Card”, green rule, photo/initials panel, labelled field grid (name, student ID, department, academic year, card number, issued→expires), QR panel, registrar footer strip. The 1.7 MB reference PNG is gitignored (local reference only, not deployed). **Follow-up:** user to describe any layout/text specifics of the reference to fine-tune.

**Student ID format (item 3):** `RU` + serial among that year's enrolments + `/` + 2-digit Ethiopian-calendar enrollment year (current EC year 2019 → Year 5 `/15`, Year 4 `/16`, Year 3 `/17`, Year 2 `/18`). Seed data regenerated with explicit IDs (Selam `RU1729/16`, …), live Turso reseeded via the idempotent upsert (also drops “(Demo)” from the admin display name), and every test expectation updated. IDs flow from the DB, so profile, admin lists/search, card, and public verification all show the new format.

**Unified login (item 7):** `POST /api/auth/login` accepts omitted `role` (tries students, then administrators; correct-password-on-inactive still surfaces 403; explicit role still honored). `/login.html` is the single general sign-in (no role tabs/links); `/admin-login.html` is now a redirect stub; the auth guard always redirects to `/login.html`; home nav has one “Sign in”. Post-login routing uses the returned `actorType`. Tests gained unified-login student/admin/wrong-password/invalid-role checks.

**Filters (item 1):** `year` filter added to `GET /api/admin/students` (with `years` list); `department`+`year` added to `GET /api/admin/requests` (with both lists + `academicYear` in the student summary). UI selects added and populated on both admin tables; tests assert inclusive/exclusive dept+year filtering.

**Bulk deactivation (item 2):** new `GET /api/admin/digital-ids` (q/status/department/year filters, joined student, effective expired status) and `POST /api/admin/digital-ids/deactivate {ids[]}` (≤100, per-ID transaction via the shared lib, students notified, skipped reported). Admin page gained a Digital IDs section with row checkboxes, select-all, deactivation confirm, and result reporting. Phase 8 tests gained list/bulk/RBAC/empty-batch checks (1 deactivated + 1 skipped, verify → deactivated).

**Dashboard card (item 5):** `GET /api/student/dashboard` now returns the active ID with `qrPayload`/`qrDataUrl` (expired actives excluded); the dashboard renders the full v2 card inline when one exists.

**Home (item 6):** System status section, nav link, and `public/js/app.js` removed (health endpoint retained for ops/tests).

**JiT removal (item 8):** footers, brand subs, metas, hero eyebrow, card title, health `institution`, and email/notification signatures now say Jimma University only (historical phase entries in this log retain the old wording as history).

**Files:** new `api/_handlers/admin/digital-ids.ts`, `api/_handlers/admin/digital-ids/bulk-deactivate.ts`; modified login/dashboard/admin handlers, router, dev-server, auth lib untouched; `public/{index,login,digital-id,dashboard,admin,admin-login}.html`, `public/js/{login,auth,admin,dashboard,digital-id}.js`, `public/css/main.css`, `public/js/app.js` (deleted); seed + tests (auth/dashboard/admin/digital-id/health/e2e); health 1.2.0/phase 12; `.gitignore` (reference PNG).

**Status:** ✅ Complete — all 9 suites pass (incl. new unified-login, filter, bulk, dashboard-QR checks), typecheck clean, secret scan clean, deployed and pushed.

---

## PHASE 13 — Digital ID card reformatted to the JU reference design

**Objective:** Rebuild the digital ID card from the detailed reference description provided by the user (the model still cannot view the PNG itself): landscape 16:9 card, navy header with emblem/motto/gold curves, faded clock-tower campus backdrop, photo left, Name/Program/ID No center, QR right, navy footer with green active pill + JU-ID/Issued/Expires metadata + www.ju.edu.et.

**Implementation (CSS class `id-card-v2` retained, restyled; same component on `/digital-id.html` and the dashboard):**
- Header (24%): navy gradient, JU emblem in white plate with “We are in the Community” motto ribbon beneath, white vertical divider, serif uppercase **JIMMA UNIVERSITY**, gold+royal-blue curve decorations (CSS pseudo-elements) upper-right.
- Main: white/light-blue with an inline-SVG faded campus clock-tower silhouette backdrop (no external asset), portrait photo/initials in a 3px navy border at left, navy vertical divider, three stacked fields — **Name:**, **Program:** (department value + academic year as a small sub-line), **ID No:** — blue bold labels, black bold values; QR in a white rounded navy-bordered container at right.
- Footer: navy strip — green pill with white ✓ circle + status word, metadata row (`JU-ID:` + number without prefix, `Issued:`, `Expires:` separated by thin white dividers), then a centered globe icon + **www.ju.edu.et** flanked by blue rule lines.
- Responsive: `aspect-ratio: 16/9` on wide screens; stacks below 680px.
- JS updated for the new footer fields (`c-issued/c-expires`, pill inactive state, JU-ID prefix stripped for display with full ID in `title`); API unchanged.

**Files:** `public/css/main.css`, `public/digital-id.html`, `public/dashboard.html`, `public/js/digital-id.js`, `public/js/dashboard.js`, health 1.3.0/phase 13 (+ health/e2e expectations), docs.

**Status:** ✅ Complete — regressions pass, deployed and pushed.

---

## PHASE 14 — Clean card body (campus backdrop removed) + professional README

**Objective:** User feedback: the faded campus/clock-tower background behind the digital ID distracts from the content — remove it and restructure the card body cleanly; also rewrite the GitHub README as a professional product document (not a phase log) with the live site link.

**Implementation:**
- Removed the inline-SVG campus silhouette (`.idc-bg`) from both `public/digital-id.html` and the dashboard card in `public/dashboard.html`; deleted the `.idc-bg` CSS rule.
- Restructured `.idc-main` to a clean solid white body: larger padding/gap, fields vertically centered with hairline dividers between Name/Program/ID No, subtle shadow under the QR container. Header/footer unchanged.
- Rewrote `README.md` professionally: live-site link + badges up top, features (student/admin/public verification), how-it-works, tech stack, project structure, quick start, env vars, API overview, testing, deployment, security — no phase-by-phase history. Removed stale JiT/hackathon wording from `package.json` description.
- Health bumped to 1.4.0 / phase 14 (+ health/e2e test expectations).

**Files:** `public/css/main.css`, `public/digital-id.html`, `public/dashboard.html`, `README.md`, `package.json`, health + docs.

**Status:** ✅ Complete — regressions pass, deployed and pushed.

---

## PHASE 15 — Tinted ID card body + brighter header text

**Objective:** User feedback on Phase 14: the solid-white center looked empty, and the header subtitle read grey. Tint the body in the header/footer navy family with gold accents while keeping all information high-contrast.

**Implementation (CSS only, `public/css/main.css`):**
- `.idc-main`: soft navy-blue gradient (`#d9eaf9 → #eef5fd → #d3e6f7`) matching the header/footer, a 3px gold top border echoing the header's gold curve, and two faint radial corner glows (royal blue top-right, gold bottom-left) behind the content — no image, nothing behind the text itself.
- Field labels deepened to navy `#014083` uppercase; values dark navy `#0a2a52`; year sub-line `#33587a`; hairline dividers strengthened to `#9fc3e8`; divider next to the photo is now a gold→navy gradient; photo/initials and QR got soft navy shadows.
- Header: subtitle changed from pale grey-blue `#bcd8f2` to bright white semibold with a subtle text shadow (university name also gains a soft shadow) so both lines read crisply on navy.

**Files:** `public/css/main.css`, health 1.5.0/phase 15 (+ health/e2e expectations), docs.

**Status:** ✅ Complete — regressions pass, deployed and pushed.

---

## PHASE 16 — Public verification entry, photo on result, QR token v2 hardening

**Objective:** User requests: (1) public verification link on the homepage working without sign-in; (2) student photo shown when a valid ID is scanned; (3) stronger anti-forgery for the QR token so codes cannot be regenerated/manipulated, plus additional safeguards.

**Implementation:**
- **Homepage** (`public/index.html`): “Verify an ID” nav link, hero “Verify a digital ID” button, and a dedicated public-verification section — all linking to `/verify-id.html`, which needs no session.
- **Photo on valid result:** `GET /api/verify/:publicId` now returns `student.profilePhotoUrl` **only for fully valid cards** (never on invalid/deactivated/etc.). `/verify-id.html` renders the photo (or initials fallback) above the result fields with a “confirm the presenter matches this photo” caption.
- **QR token v2** (`api/_lib/digital-id.ts`): domain-separated derived signing key; token = 192-bit HMAC over `publicId|studentRef|issuedAt` (immutable card fields — transplant/tamper-proof; expiry remains a live DB check so registrar date changes still behave). Constant-time comparison of both recomputed token and stored hash; production fails closed without `SESSION_SECRET`. Existing cards migrated via `scripts/rotate-qr-tokens.ts` (`npm run db:rotate-qr-tokens`, run against production: 1 card).
- **Rate limiting + audit** (migration `0002_qr_security.sql`): `id_verification_events` logs every attempt (result, hashed IP, UA); `digital_ids.verification_count/last_verified_at` surface in the admin Digital IDs registry; >10 failed attempts/min per IP+card (and >60/min per IP) → 429, rendered politely by the verify page.
- Tests updated (photo only-when-valid, counters, audit row, 429 loop); health 1.6.0/phase 16.
- **Honest limitation documented:** an exact copy of a genuine QR verifies while active (inherent to static QR). Safeguards: photo human-check, audit visibility, rate limiting, instant deactivation.

**Files:** `public/index.html`, `public/verify-id.html`, `public/js/verify-id.js`, `public/css/main.css`, `public/admin.html`, `public/js/admin.js`, `api/_lib/digital-id.ts`, `api/_handlers/verify/[publicId].ts`, `api/_handlers/admin/digital-ids.ts`, `database/migrations/0002_qr_security.sql`, `scripts/rotate-qr-tokens.ts`, `package.json`, tests, health, docs.

**Status:** ✅ Complete — regressions pass, deployed and pushed.

---

## PHASE 17 — High-resolution digital ID download (PNG/JPEG)

**Objective:** User request: students should be able to download their digital ID from the digital ID section, in a chosen format, with the card structure and quality perfectly preserved (not a screenshot).

**Implementation:**
- New shared renderer `public/js/id-card-download.js`: redraws the exact v3 card (navy/gold header with emblem + motto, tinted body with photo/initials, Name/Program/ID No fields, QR box, navy footer with status pill + JU-ID/Issued/Expires + www.ju.edu.et) on a 3× canvas (2940×1653) from the live card data, then exports via `canvas.toBlob`. PNG = lossless/best quality; JPEG = 0.92 quality/smaller. Student photos that cannot be CORS-loaded fall back to initials; QR is drawn unscaled-smoothed for crisp scanning.
- **UI:** format selector + “Download digital ID” button added to `/digital-id.html` (download section under the card) and to the dashboard card section (`dc-dl-*` controls). Page scripts pass the already-loaded profile + digital-ID data to the shared renderer; errors surface in the existing alert boxes.
- Health bumped to 1.7.0/phase 17 (+ health/e2e expectations).

**Files:** `public/js/id-card-download.js` (new), `public/js/digital-id.js`, `public/js/dashboard.js`, `public/digital-id.html`, `public/dashboard.html`, `public/css/main.css`, health + docs.

**Status:** ✅ Complete — regressions pass, deployed and pushed.

---

## PHASE 18 — Profile photo embedded in downloads via same-origin proxy

**Objective:** User report: the downloaded ID is perfect but the student's photo image is missing from it (initials shown instead).

**Root cause:** Profile photos are external `https://` URLs. Drawing a cross-origin image onto `<canvas>` requires CORS permission headers from the photo host; most hosts send none, so the browser blocks it and the Phase 17 renderer fell back to initials. (The JU logo is same-origin, so it always embedded.)

**Fix:**
- New `GET /api/student/profile-photo` (`api/_handlers/student/profile-photo.ts`, student session required): fetches the student's **own stored** `profile_photo_url` server-side and re-serves the bytes same-origin. Guards: stored URL only (never from the query string — no open proxy/SSRF), https only, private/loopback/link-local and `.local`/`.internal` hosts blocked (re-checked after redirects), 8s timeout, image content-types only, 5 MB cap, private caching.
- Renderer (`public/js/id-card-download.js`) now loads external photos through the proxy, so the photo embeds in PNG/JPEG downloads regardless of the photo host's CORS policy.
- Router + dev-server routes added; tests cover 401/403/404/502 proxy paths; health 1.8.0/phase 18.

**Status:** ✅ Complete — regressions pass, deployed and pushed.

---

## PHASE 19 — Registrar seal + demo label on the digital ID card

**Objective:** User request: add a circular Jimma University Office of the Registrar seal between the student details and the QR code on the digital ID card, plus a demonstration label.

**Implementation:**
- New circular seal (dark purple-black #292033 per spec): two concentric circular outlines, curved "Jimma University" along the top arc of the outer band, centered "Office of the Registrar" inside the inner circle. No Ethiopian-script inscriptions (exact wording unavailable, so none invented). Placed between the student fields and the QR code on both `/digital-id.html` and the dashboard card. Small, circular, not stretched, does not overlap photo/details/QR.
- Added "DEMO — NOT VALID" demonstration label on the card footer.
- Seal also drawn in the high-resolution PNG/JPEG download renderer (`public/js/id-card-download.js`) using canvas arc text, so downloaded cards match the screen.
- Health 1.9.0/phase 19 (+ health/e2e expectations).

**Files:** `public/css/main.css`, `public/digital-id.html`, `public/dashboard.html`, `public/js/id-card-download.js`, health + docs.

**Status:** ✅ Complete — regressions pass, deployed and pushed.

---

## PHASE 20 — Clearance submit 500 fix (backend)

**Objective:** Fix the clearance submit 500 exposed by the Phase 2 end-to-end flow (`scripts/test-clearance-flow.mjs`) and harden the shared queries that caused it.

**Root causes (two, both blocking submit):**
1. `getApprovalsForRequest` selected `a.${APPROVAL_COLUMNS}` alongside joined `clearance_departments`/`administrators`; the interpolated `status` collided with an unqualified column → `SQLITE_ERROR: ambiguous column name: status` → 500. Same latent bug in `getPendingApprovalsForOfficer`.
2. `notifications.related_request_ref` had a hard FK to `replacement_requests(id)`, but clearance/cost-sharing notifications reference clearance/cost-sharing IDs → `SQLITE_CONSTRAINT: FOREIGN KEY constraint failed` on the first officer notification.

**Fix:**
- `api/_lib/clearance.ts` — both queries now use fully qualified explicit columns (`a.status`, etc.); added the `ClearanceApprovalWithStudent` interface (nested `student` context + `trackingNumber`/`departureDate`/`returnDate`/`reason`) that `getPendingApprovalsForOfficer` returns and `public/js/officer-clearance.js` consumes.
- New migration `0005_notifications_flex_ref.sql` — recreates `notifications` dropping the over-narrow `related_request_ref → replacement_requests` FK (now a plain polymorphic integer), keeping the expanded type list from `0004`. Applied to remote Turso.

**Verification:** typecheck clean (removed throwaway `scripts/debug-*.ts` scratch that broke `tsc`); `scripts/test-clearance-flow.mjs` 6/6 (login, create 201, submit 200, 4 approvals created, officer sees in pending, officer approve 200) · full `test:e2e` 19/19 still green · production smoke: create 201 → submit 200 → 4 approvals → officer pending → approve 200 · deployed (`e67ea6c`) and test data cleaned.

**Files:** `api/_lib/clearance.ts`, `public/js/officer-clearance.js`, `database/migrations/0004_notifications_types.sql`, `database/migrations/0005_notifications_flex_ref.sql`, `scripts/test-clearance-flow.mjs`.

**Status:** ✅ Complete — clearance submit/approve path working locally and in production.

---

## PHASE 21 — Phase 2 frontend pages + bug fixes

**Objective:** Verify/finish the six Phase 2 frontend pages (student clearance, officer clearance, admin clearance, student cost-sharing, admin cost-sharing, security gate) and fix the bugs the thorough testing exposed.

**Bugs found & fixed (via `scripts/test-phase2-pages.mjs`, 44/44):**
1. `getReviewsForForm` selected `r.${REVIEW_COLUMNS}` where `created_at` collided with `administrators.created_at` → admin cost-sharing detail 500 (`ambiguous column name: created_at`). Rewritten with fully qualified/aliased columns.
2. `submitCostSharingForm` inserted a `submitted_for_review` review with `reviewer_ref = studentRef`, but `cost_sharing_reviews.reviewer_ref` FKs to `administrators(id)` → submit 500. Removed the invalid insert (the submission is already in `cost_sharing_status_history`).
3. Admin cost-sharing review couldn't act on a freshly `submitted` form (state machine needs `submitted → under_review` first). Review handler now starts the review before applying the decision.
4. Admin clearance list returned bare `ClearanceRequest[]` (no `student`) → list showed "—" for student/department. `getClearanceRequestsForAdmin` now LEFT JOINs students and exposes a `student` object; also added `q` search (tracking/name/ID) to both admin lists (handlers + libs) so the search boxes work.
5. Admin pages' stat cards read wrong keys (`totalRequests` vs `total`, `totalForms` vs `total`) → all dashes. JS now maps the real API keys.
6. Security gate returned HTTP 404 for an invalid tracking number, but the page treats non-2xx as an error → generic error instead of the INVALID CLEARANCE result. Also the handler attempted to persist a `gate_verifications` row with `clearance_request_ref = 0` (NOT NULL FK) → 500. Now returns 200 with the invalid result and does not persist an orphan audit row.

**Verification:** `scripts/test-phase2-pages.mjs` **44/44** (student clearance create/submit → 4 dept approvals → all officers approve → fully_approved → security authorized/already_used/invalid-200; admin clearance list w/ student+stats+search+detail+transition; student cost-sharing create/PATCH/submit → admin list/stats/search/detail/review-approve) · static check (JS syntax, ID wiring, pages 200 + JS/CSS/auth) all pass · full `test:e2e` 24/24 green · typecheck + build clean · dev and prod smoke clean · test data cleaned.

**Files:** `api/_lib/cost-sharing.ts`, `api/_lib/clearance.ts`, `api/_handlers/admin/cost-sharing-review.ts`, `api/_handlers/admin/clearance.ts`, `api/_handlers/admin/cost-sharing.ts`, `api/_handlers/security/clearance-verify.ts`, `api/_handlers/health.ts` (v1.10.0/phase 20), `public/js/admin-clearance.js`, `public/js/admin-cost-sharing.js`, `scripts/test-phase2-pages.mjs`.

**Status:** ✅ Complete — all six Phase 2 pages functional and verified; deployed.

---

## PHASE 22 — Remove Campus Clearance and Digital Cost Sharing

**Objective:** User request: completely remove the clearance and cost-sharing features added in Phases 20-21 from the system — API, frontend, seed data, navigation, and database schema.

**Removal:**
- Deleted 22 handler/lib modules: 10 admin, 2 officer, 1 security, and 9 student handlers, plus `api/_lib/clearance.ts` and `api/_lib/cost-sharing.ts`.
- Deleted 12 frontend files: six pages (`admin-clearance.html`, `admin-cost-sharing.html`, `clearance.html`, `cost-sharing.html`, `officer-clearance.html`, `security-clearance.html`) and their six JS bundles.
- Deleted the phase-2 e2e scripts (`test-clearance-flow.mjs`, `test-phase2-pages.mjs`); updated the core router health assertion in `test-e2e.mjs` (phase 19 → 22).
- Stripped all route registrations and imports from `api/_handlers/router.ts` (31 routes remain) and `scripts/dev-server.ts`.
- Removed the officer redirect in `public/js/login.js` (admins now always land on `/admin.html`) and the clearance/cost-sharing nav links and dashboard guide items from `admin.html`/`dashboard.html`.
- Removed `DEPARTMENT_OFFICERS` and the `department_officers` upsert from `scripts/seed.ts`; the registrar admin is retained.
- Added `database/migrations/0006_remove_clearance_costsharing.sql`, dropping all phase-2 tables (`clearance_*`, `gate_verifications`, `department_officers`, `cost_sharing_*`), and applied it to remote Turso. Core tables untouched.
- Remote data cleanup: deleted the 5 demo officer administrator accounts (and their 46 sessions) plus 75 phase-2 notifications; only `registrar-admin@ju.edu.et` remains. 12 students, replacement requests, and digital IDs untouched.

**Verification:** typecheck + build clean · core `test:e2e` 25/25 green (incl. router health phase 22) · removed API routes and pages return 404 on the dev server · phase-2 tables absent from the Turso table list · health 1.11.0/phase 22 · production deployed (`dpl_2aL8cEwJyRuwJidPdYcSowK8mas9`): prod health 1.11.0/phase 22 and all removed routes/pages 404.

**Files:** deletions across `api/_handlers/{admin,officer,security,student}`, `api/_lib`, `public` (pages + `js/`), `scripts` (dev-server, seed, test scripts), `api/_handlers/router.ts`, `api/_handlers/health.ts`, new `database/migrations/0006_remove_clearance_costsharing.sql`, `PROJECT_PROGRESS.md`.

**Status:** ✅ Complete — deployed and production-verified.

---

## Upcoming phases (not started)

| Phase | Scope | Status |
|---|---|---|
| 2 | Turso schema, SQL migrations, seed (10+ fictional students, 1 admin) | ✅ Complete |
| 3 | Authentication, HttpOnly sessions, RBAC (student/admin) | ✅ Complete |
| 4 | Student dashboard & profile | ✅ Complete |
| 5 | Email OTP (hashed, expiring, attempt-limited) + simulated liveness | ✅ Complete |
| 6 | Replacement requests + payment receipt upload (Vercel Blob) | ✅ Complete |
| 7 | Admin dashboard, payment/request approval workflow | ✅ Complete |
| 8 | Digital ID card + QR generation & public verification | ✅ Complete |
| 9 | Email notifications, end-to-end testing, security checks | ✅ Complete |
| 10 | Vercel deployment walkthrough & demo prep | ✅ Complete — live at ju-smartid.vercel.app |
| 11 | JU logo, official wording, UI polish, per-request verification, name lock, track-page bug fix | ✅ Complete |
| 12 | JU-only branding, RU<serial>/<EC year> student IDs, unified login, dept/year filters, bulk ID deactivation, dashboard card, EC card redesign | ✅ Complete |
| 13 | Digital ID card reformatted to JU reference design (16:9 navy/gold, campus backdrop, footer metadata) | ✅ Complete |
| 14 | Campus backdrop removed from ID card (clean white body) + professional README with live link | ✅ Complete |
| 15 | Tinted navy-blue ID card body with gold accents + bright white header subtitle | ✅ Complete |
| 16 | Homepage public-verification entry, student photo on valid result, QR token v2 + rate limiting + audit log | ✅ Complete |
| 17 | High-resolution digital ID download (PNG/JPEG) on digital ID page + dashboard | ✅ Complete |
| 18 | Profile photo embedded in downloads via same-origin photo proxy (CORS fix) | ✅ Complete |
| 19 | Registrar seal + DEMO — NOT VALID label on digital ID card | ✅ Complete |
| 20 | Fix clearance submit 500 (qualified approval columns + flexible notification FK) + clearance e2e | ✅ Complete |
| 21 | Verify/finish 6 Phase 2 pages + fix reviews ambiguous column, cost-sharing submit FK, review start-gate, admin list/stats/search, security invalid-tracking 500 | ✅ Complete |
| 22 | Completely remove clearance and cost-sharing features (handlers/libs, pages/JS, routes, seed officers, nav links, phase-2 tables via 0006, demo accounts/notifications) | ✅ Complete |
