# JU-SmartID

<p align="center">
  <img src="public/img/ju-logo.jpg" alt="Jimma University emblem" width="110">
</p>

<p align="center"><strong>Smart Digital Student ID Replacement &amp; QR Verification Platform</strong></p>

<p align="center">
  <a href="https://ju-smartid.vercel.app"><strong>🌐 Live Application — ju-smartid.vercel.app</strong></a>
</p>

<p align="center">
  <img alt="Node.js ≥ 20" src="https://img.shields.io/badge/Node.js-%3E%3D20-339933">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.7-3178C6">
  <img alt="Database: Turso (libSQL)" src="https://img.shields.io/badge/Database-Turso%20(libSQL)-0ea5e9">
  <img alt="Deployed on Vercel" src="https://img.shields.io/badge/Deployed%20on-Vercel-000000">
</p>

---

**JU-SmartID** is a web platform for Jimma University that replaces the paper-based student ID replacement process with a secure, fully online workflow. Students verify their identity, submit a replacement request with a payment receipt, and track it end-to-end — while registrars review payments, process requests, and issue QR-verifiable digital ID cards.

> **Note:** JU-SmartID is a demonstration prototype built with sample records. It is not connected to live Jimma University registrar systems and uses no real student data.

## Table of Contents

- [Features](#features)
- [How It Works](#how-it-works)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Quick Start](#quick-start)
- [Environment Variables](#environment-variables)
- [API Overview](#api-overview)
- [Testing](#testing)
- [Deployment](#deployment)
- [Security](#security)

## Features

### For Students

- **Unified sign-in** — one login page automatically routes students and administrators to their respective workspaces.
- **Student dashboard** — profile overview, request counters, pending actions, notifications, and the active digital ID card displayed right on the dashboard.
- **Strong identity verification** — email OTP followed by an in-browser liveness check (blink detection; video never leaves the device). Each successful verification authorizes exactly one replacement request.
- **Replacement requests** — online submission for lost, stolen, or damaged IDs, with a server-fixed fee of **250 ETB** and in-browser receipt compression (JPEG/PNG/PDF, validated by type and magic bytes).
- **Live tracking** — every request has a tracking number (e.g. `JUSID-2026-XXXXXX`), a full status history timeline, and step-by-step status badges.
- **QR-verifiable digital ID** — a 16:9 Jimma University digital ID card (photo, name, program, ID number, QR code) issued automatically on completion, valid for 4 years, and downloadable in high resolution (PNG or JPEG, rendered at 3× screen size with the full card design preserved — including the profile photo and a circular Jimma University Office of the Registrar seal between the student details and QR code) from both the dashboard and the digital ID page. Cards carry a "DEMO — NOT VALID" demonstration label.
- **Notifications** — in-app history of every status change and payment decision.

### For Administrators (Registrar)

- **Live dashboard** — total students, requests, pending reviews, pending payments, and completions, all computed from the database.
- **Student management** — searchable/filterable student list (department, academic year, status); suspend, inactivate, or reactivate accounts (suspension takes effect immediately).
- **Request review** — full request detail with identity-verification summary, payment receipt previews, and a controlled status workflow: `payment_confirmed → processing → ready_for_collection → completed`.
- **Payment review** — approve or reject receipts with a note; rejected payments return to the student for a corrected re-upload.
- **Digital ID management** — filterable ID registry (department, year, status, search), single and **bulk deactivation** (up to 100 IDs at once) with automatic student notification.
- **Notification operations** — delivery counters, failed-message requeue, and on-demand processing.

### Public Verification

Anyone can verify a digital ID without an account — from the **“Verify a digital ID”** entry point on the [homepage](https://ju-smartid.vercel.app) or directly at [/verify-id.html](https://ju-smartid.vercel.app/verify-id.html) — by scanning the card’s QR code with a phone camera or entering the card number and token manually. The public page checks the code against the live database and, for a valid card, shows the student’s **registered photo** plus minimal, privacy-safe data (name, student ID, department, year, status) so a human verifier can confirm the presenter — never email or phone numbers, and never a photo for invalid codes. Invalid, expired, replaced, or deactivated codes are reported with a clear reason.

## How It Works

1. **Sign in** with university credentials (students are identified automatically).
2. **Verify identity** — a 6-digit email OTP plus a browser liveness check.
3. **Submit a replacement request** — reason, and payment receipt upload (250 ETB to the Commercial Bank of Ethiopia, Jimma University Student ID Replacement Account).
4. **Registrar review** — the payment receipt is reviewed and approved or returned with a note.
5. **Processing** — the registrar advances the request through processing to ready-for-collection.
6. **Digital ID issued** — on completion, a QR-verifiable digital ID card (`JU-ID-YYYY-NNNNNN`) is generated automatically and appears on the student dashboard.

Student IDs follow Jimma University's format **`RU<serial>/<YY>`** — e.g. `RU1729/16` (serial 1729, enrolled 2016 Ethiopian Calendar).

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, CSS3, vanilla JavaScript — responsive, no framework |
| Backend | Node.js ≥ 20, TypeScript, Vercel Serverless Functions, REST API |
| Database | [Turso](https://turso.tech) (libSQL) with prepared statements |
| File storage | Vercel Blob (production) / local `uploads/` (development) |
| Email | [Resend](https://resend.com) — OTP codes and status notifications |
| QR codes | Server-generated QR (HMAC-derived tokens) + in-browser scanning (jsQR) |
| Liveness | MediaPipe FaceLandmarker (in-browser only) |
| Deployment | Vercel — frontend + API, daily cron for notifications |

## Project Structure

```
public/                  Static frontend (pages, css/, js/, img/)
api/
  index.ts               Single Vercel function — re-exports the router
  _handlers/             Per-route API handlers + router.ts
  _lib/                  Server-only helpers (db, auth, email, digital-id…)
database/migrations/     SQL schema migrations
scripts/                 Dev server, migrate/seed/verify, test suites
PROJECT_PROGRESS.md      Development history and phase log
```

On Vercel, `public/` is served statically and `vercel.json` rewrites every `/api/*` request to the single function in `api/index.ts`, which dispatches through `api/_handlers/router.ts` (keeps the deployment within the Vercel Hobby 12-function limit). Locally, `scripts/dev-server.ts` routes to the exact same handlers.

## Quick Start

**Prerequisites:** Node.js ≥ 20 and npm.

```bash
git clone https://github.com/nugusamulatu67-ux/JU-ID.git
cd JU-ID
npm install
```

Configure environment variables (see table below):

```bash
cp .env.example .env.local   # then fill in your values
```

Initialize the database and start the development server:

```bash
npm run db:migrate   # apply SQL migrations
npm run db:seed      # seed sample students + administrator (idempotent)
npm run dev          # http://localhost:3000  (UI + /api/health)
```

> **Windows tip:** run the commands from inside the `JU-ID` folder (where `package.json` lives), keep the terminal open while using the site, or double-click `start-dev.cmd`. If port 3000 is taken, use another port: `$env:PORT = 3001; npm run dev`.

Without a Turso account, the app runs against a local file database (`database/local.db`) — zero setup needed. Set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` to target a remote Turso database instead; all commands work unchanged.

Seeded demo credentials are written to the gitignored `DEMO_CREDENTIALS.local.md` on first seed and are never committed.

## Environment Variables

Copy `.env.example` to `.env.local` for local development, or set the same variables in **Vercel → Project Settings → Environment Variables**. Never commit secret values.

| Variable | Required | Purpose |
|---|---|---|
| `TURSO_DATABASE_URL` | Optional* | Turso/libSQL database URL |
| `TURSO_AUTH_TOKEN` | With URL | Database auth token (server only) |
| `SESSION_SECRET` | Recommended | Session + QR token signing secret (≥ 32 characters) |
| `RESEND_API_KEY` | Optional | Enables real email delivery for OTPs and notifications |
| `RESEND_FROM_EMAIL` | Optional | Verified sender identity for Resend |
| `VERCEL_BLOB_READ_WRITE_TOKEN` | Optional | Payment receipt storage in Vercel Blob |
| `CRON_SECRET` | Recommended | Bearer secret for the notification cron endpoint |
| `APP_URL` | Production | Public base URL used in QR verification links |
| `NODE_ENV` | — | `development` or `production` |

\* Without Turso variables, a local file database is used automatically. Without Resend, OTP codes are shown in-app (labelled demo codes) and notifications remain queued — the moment a real `RESEND_API_KEY` is set, real email is used and demo codes stop being returned. `GET /api/health` reports which integrations are configured (booleans only, never values).

## API Overview

All protected endpoints require a session cookie; authorization is enforced server-side on every route.

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/me` |
| Student | `GET /api/student/dashboard` · `GET/PATCH /api/student/profile` · `GET /api/student/digital-id` · `GET /api/student/notifications` |
| Identity | `POST /api/identity/request-otp` · `POST /api/identity/verify-otp` · `POST /api/identity/complete-liveness` · `GET /api/identity/status` |
| Requests | `GET/POST /api/requests` · `GET /api/requests/:id` · `POST /api/requests/:id/payment` |
| Admin | `GET /api/admin/dashboard` · `GET /api/admin/students` · `PATCH /api/admin/students/:id` · `GET /api/admin/requests` · `GET /api/admin/requests/:id` · `POST /api/admin/requests/:id/payment-review` · `POST /api/admin/requests/:id/transition` |
| Digital IDs | `POST /api/admin/requests/:id/issue-digital-id` · `POST /api/admin/digital-ids/:id/deactivate` · `GET /api/admin/digital-ids` · `POST /api/admin/digital-ids/deactivate` |
| Public | `GET /api/verify/:publicId?t=…` · `GET /api/health` |
| System | `GET/POST /api/notifications/process` (cron secret) · `GET /api/admin/notifications` |

## Testing

Each subsystem has an automated smoke/regression suite that builds the project and exercises the real handlers:

```bash
npm run typecheck         # TypeScript, no emit
npm run test:health       # health endpoint
npm run test:auth         # authentication & sessions
npm run test:dashboard    # student dashboard & profile
npm run test:identity     # OTP + liveness verification
npm run test:requests     # replacement requests & payments
npm run test:admin        # admin review workflow
npm run test:digital-id   # digital ID issuance & QR verification
npm run test:notifications# notification worker & session revocation
npm run test:e2e          # full student → admin journey
npm run db:verify         # database counts, integrity, constraints
```

## Deployment

The production deployment runs on Vercel (frontend + serverless API), with Turso for data and a Vercel Blob store for payment receipts:

- **Live application:** [https://ju-smartid.vercel.app](https://ju-smartid.vercel.app)
- Production environment variables mirror `.env.local`; `APP_URL=https://ju-smartid.vercel.app` drives QR verification links.
- Vercel Cron invokes `GET /api/notifications/process` daily on the Hobby plan (raise to every 15 minutes on a paid plan).
- Redeploy with `npx vercel deploy --prod` from the repo root, or push to `main` if Git auto-deploy is connected.

## Security

- **Passwords** are hashed with scrypt; only hashes are stored.
- **Sessions** are database-backed with hashed tokens and HttpOnly cookies; logout and account suspension revoke sessions immediately.
- **Role-based access control** is enforced in the backend (`requireStudent` / `requireAdmin`) on every protected route.
- **QR tokens (v2)** are derived with a domain-separated HMAC key (`SESSION_SECRET` → derived signing key) and bound to the card’s immutable fields (public ID + student + issue date) — 192 bits of HMAC output, so a token cannot be forged, guessed, or transplanted to another card. The database stores only SHA-256(token); verification recomputes the token and compares both it and the stored hash in constant time, and production fails closed if `SESSION_SECRET` is unset. Rotating the secret invalidates outstanding codes; `npm run db:rotate-qr-tokens` re-derives stored hashes after an algorithm change.
- **Anti-copy measures:** a valid result displays the registered student photo for human comparison; every verification attempt is audit-logged (`id_verification_events`, hashed IPs) with per-card counters visible in the admin registry; token guessing is rate-limited (429 after repeated failures); and a registrar can deactivate a compromised card instantly, after which its QR code no longer verifies. (An exact copy of a genuine QR inherently verifies while the card is active — the photo check, audit trail, and instant deactivation are the practical safeguards.)
- **SQL injection protection** via prepared statements everywhere.
- **Upload validation** by MIME type and magic bytes (≤ 3 MB), with in-browser compression.
- **Security headers** (`nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Cache-Control: no-store`) on every API response.
- **Rate-conscious OTP flow** — single active code, 10-minute expiry, 5-attempt limit, single-use.
- Secrets live only in environment variables — never in the repository.

---

<p align="center">
  <strong>JU-SmartID</strong> — Jimma University · Registrar &amp; Student Services<br>
  <a href="https://ju-smartid.vercel.app">ju-smartid.vercel.app</a> · <a href="https://www.ju.edu.et">www.ju.edu.et</a>
</p>
