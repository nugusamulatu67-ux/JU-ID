/* Phase 9 E2E test: the complete JU-SmartID journey through compiled
   handlers with REAL logins — student OTP+liveness -> replacement request
   -> receipt upload -> admin payment approval -> processing -> completion
   (digital ID auto-issued) -> student card -> public QR verification ->
   notification history + worker dry-run. Cleans up everything it creates.
   Run from project root: npm run test:e2e */
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { getDb } from "../dist/api/_lib/db.js";
import login from "../dist/api/_handlers/auth/login.js";
import logout from "../dist/api/_handlers/auth/logout.js";
import requestOtp from "../dist/api/_handlers/identity/request-otp.js";
import verifyOtp from "../dist/api/_handlers/identity/verify-otp.js";
import completeLiveness from "../dist/api/_handlers/identity/complete-liveness.js";
import requestsCollection from "../dist/api/_handlers/requests.js";
import requestPayment from "../dist/api/_handlers/requests/[id]/payment.js";
import studentDashboard from "../dist/api/_handlers/student/dashboard.js";
import studentDigitalId from "../dist/api/_handlers/student/digital-id.js";
import studentNotificationsList from "../dist/api/_handlers/student/notifications.js";
import processNotifications from "../dist/api/_handlers/notifications/process.js";
import adminRequestDetail from "../dist/api/_handlers/admin/requests/[id].js";
import adminPaymentReview from "../dist/api/_handlers/admin/requests/[id]/payment-review.js";
import adminTransition from "../dist/api/_handlers/admin/requests/[id]/transition.js";
import verifyDigitalId from "../dist/api/_handlers/verify/[publicId].js";
import apiRouter from "../dist/api/index.js";

const SELAM = "selam.tesfaye@stu.ju.edu.et";
const ADMIN = "registrar-admin@ju.edu.et";
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

const cfgPath = new URL("../database/seed.config.local.json", import.meta.url);
if (!existsSync(cfgPath)) { console.error("FAIL  seed.config.local.json missing — run `npm run db:seed` first."); process.exit(1); }
const pw = JSON.parse(readFileSync(cfgPath, "utf-8"));

let failures = 0;
function check(name, cond, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!cond) failures += 1;
}
function mockRes() {
  return {
    statusCode: 200, headers: {}, body: undefined,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const call = async (handler, req) => { const res = mockRes(); await handler({ headers: {}, query: {}, ...req }, res); return res; };
const cookieOf = (res) => String(res.headers["set-cookie"] || "").split(";")[0];

const db = getDb();
const selamRow = (await db.execute({ sql: "SELECT id FROM students WHERE email = ?", args: [SELAM] })).rows[0];
const selamId = Number(selamRow.id);

const localFiles = [];
async function cleanup() {
  const reqs = (await db.execute({ sql: "SELECT id FROM replacement_requests WHERE student_ref = ?", args: [selamId] })).rows;
  for (const r of reqs) {
    const pays = (await db.execute({ sql: "SELECT receipt_url FROM payment_records WHERE request_ref = ?", args: [Number(r.id)] })).rows;
    for (const p of pays) {
      const url = String(p.receipt_url);
      if (url.startsWith("/uploads/")) localFiles.push(url.slice("/uploads/".length));
    }
  }
  await db.execute({ sql: "DELETE FROM digital_ids WHERE student_ref = ?", args: [selamId] });
  await db.execute({ sql: "DELETE FROM replacement_requests WHERE student_ref = ?", args: [selamId] });
  await db.execute({ sql: "DELETE FROM identity_verifications WHERE student_ref = ?", args: [selamId] });
  await db.execute({ sql: "DELETE FROM otp_verifications WHERE student_ref = ?", args: [selamId] });
  await db.execute({ sql: "DELETE FROM notifications WHERE student_ref = ?", args: [selamId] });
  await db.execute({ sql: "UPDATE students SET status = 'active' WHERE id = ?", args: [selamId] });
}
await cleanup();

let studentCookie = null;
let adminCookie = null;

try {
  // 1. Real logins (both portals)
  let res = await call(login, { method: "POST", body: { role: "student", email: SELAM, password: pw.student } });
  check("E2E student login -> 200 + HttpOnly cookie", res.statusCode === 200 && String(res.headers["set-cookie"] || "").includes("HttpOnly"));
  studentCookie = cookieOf(res);
  const S = { cookie: studentCookie };

  res = await call(login, { method: "POST", body: { role: "admin", email: ADMIN, password: pw.admin } });
  check("E2E admin login -> 200", res.statusCode === 200);
  adminCookie = cookieOf(res);
  const ADM = { cookie: adminCookie };

  // 2. Identity verification (OTP demo code + simulated liveness)
  res = await call(requestOtp, { method: "POST", headers: S });
  const code = res.body.demoOtp;
  check("E2E OTP issued (demo mode)", /^\d{6}$/.test(code || ""));
  await call(verifyOtp, { method: "POST", headers: S, body: { code } });
  res = await call(completeLiveness, { method: "POST", headers: S, body: { faceDetected: true, blinks: 2, simulated: true } });
  check("E2E liveness verified", res.statusCode === 200 && res.body?.verification?.status === "verified");

  // 3. Replacement request + receipt
  res = await call(requestsCollection, {
    method: "POST", headers: S,
    body: {
      reason: "stolen",
      description: "My student ID was stolen from my bag at the main campus library entrance.",
      contactPhone: "+251911223344",
      contactEmail: SELAM,
    },
  });
  check("E2E request created -> 201 awaiting_payment", res.statusCode === 201 && res.body?.request?.status === "awaiting_payment");
  const requestId = res.body.request.id;

  res = await call(requestPayment, { method: "POST", headers: S, query: { id: String(requestId) }, body: { filename: "bank-receipt.png", contentType: "image/png", dataBase64: PNG_1PX } });
  check("E2E receipt uploaded -> pending review", res.statusCode === 201 && res.body?.payment?.status === "pending");
  const paymentId = res.body.payment.id;
  if (res.body.payment.receiptUrl?.startsWith("/uploads/")) localFiles.push(res.body.payment.receiptUrl.slice("/uploads/".length));

  // 4. Admin review + workflow to completion
  res = await call(adminRequestDetail, { method: "GET", headers: ADM, query: { id: String(requestId) } });
  check("E2E admin sees receipt under review", res.statusCode === 200 && res.body?.payments?.[0]?.status === "pending");
  res = await call(adminPaymentReview, { method: "POST", headers: ADM, query: { id: String(requestId) }, body: { paymentId, decision: "approve", note: "E2E verified." } });
  check("E2E payment approved", res.statusCode === 200 && res.body?.requestStatus === "payment_confirmed");
  const transition = (toStatus) => call(adminTransition, { method: "POST", headers: ADM, query: { id: String(requestId) }, body: { toStatus } });
  await transition("processing");
  await transition("ready_for_collection");
  res = await transition("completed");
  check("E2E completion issues digital ID", res.statusCode === 200 && /^JU-ID-\d{4}-\d{6}$/.test(res.body?.digitalId?.publicId || ""));
  const publicId = res.body.digitalId.publicId;

  // 5. Student card + public verification (logged out)
  res = await call(studentDigitalId, { method: "GET", headers: S });
  check("E2E student card active with QR", res.body?.active === true && res.body?.digitalId?.publicId === publicId && String(res.body?.digitalId?.qrDataUrl || "").startsWith("data:image/png"));
  const token = new URL(res.body.digitalId.qrPayload).searchParams.get("t");
  res = await call(verifyDigitalId, { method: "GET", query: { publicId, t: token } });
  check("E2E public QR verification valid (no session)", res.body?.valid === true && res.body?.student?.studentId === "JIT/2022/011");

  // 6. Dashboard + notification history reflect the journey
  res = await call(studentDashboard, { method: "GET", headers: S });
  check("E2E dashboard shows completed request + digital ID", res.body?.activeDigitalId?.publicId === publicId && res.body?.requests?.total >= 1);
  res = await call(studentNotificationsList, { method: "GET", headers: S, query: { limit: "100" } });
  const types = new Set(res.body.notifications.map((n) => n.type));
  check("E2E notifications cover the journey", types.has("request_submitted") && types.has("payment_reviewed") && types.has("id_ready") && types.has("status_changed"), [...types].join(","));

  // 7. Worker run via admin session (demo-honest: never fake-delivers)
  res = await call(processNotifications, { method: "POST", headers: ADM, body: { limit: 50 } });
  check("E2E worker endpoint via admin session -> 200", res.statusCode === 200 && res.body?.ok === true, JSON.stringify(res.body));
  if (res.body?.demoMode) {
    check("E2E demo worker leaves rows queued (honest)", res.body.sent === 0);
  }

  // 8. Logout revokes the student session
  res = await call(logout, { method: "POST", headers: S });
  check("E2E student logout -> 200", res.statusCode === 200);
  res = await call(studentDashboard, { method: "GET", headers: S });
  check("E2E session revoked after logout -> 401", res.statusCode === 401);

  // 9. Catch-all router dispatch (Phase 10 Hobby-plan consolidation)
  const viaRouter = async (method, url, extra = {}) => {
    const r = mockRes();
    await apiRouter({ headers: {}, query: {}, url, method, ...extra }, r);
    return r;
  };
  res = await viaRouter("GET", "http://local/api/health");
  check("router: GET /api/health -> 200 phase 10", res.statusCode === 200 && res.body?.phase === 10);
  res = await viaRouter("GET", "http://local/api/nope");
  check("router: unknown route -> 404", res.statusCode === 404);
  res = await viaRouter("GET", "http://local/api/verify/JU-ID-2026-999999?t=x");
  check("router: public verify param injection -> not_found", res.statusCode === 200 && res.body?.valid === false && res.body?.reason === "not_found");
  res = await viaRouter("GET", "http://local/api/student/notifications?limit=5");
  check("router: protected route without session -> 401", res.statusCode === 401);
  res = await viaRouter("GET", "http://local/api/admin/requests/123");
  check("router: [id] param injection -> 401 unauth treated as id route", res.statusCode === 401);
  res = await viaRouter("GET", "http://local/api/index?path=verify/JU-ID-2026-999999&t=x");
  check("router: rewrite ?path= dispatch -> public verify not_found", res.statusCode === 200 && res.body?.valid === false && res.body?.reason === "not_found");
} finally {
  await cleanup();
  for (const f of localFiles) {
    try { const fp = join(process.cwd(), "uploads", f); if (existsSync(fp)) unlinkSync(fp); } catch { /* ignore */ }
  }
}

const afterIds = (await db.execute({ sql: "SELECT COUNT(*) AS c FROM digital_ids WHERE student_ref = ?", args: [selamId] })).rows[0];
check("E2E cleanup: no digital IDs left", Number(afterIds.c) === 0);
const afterNotifs = (await db.execute({ sql: "SELECT COUNT(*) AS c FROM notifications WHERE student_ref = ?", args: [selamId] })).rows[0];
check("E2E cleanup: no notifications left for Selam", Number(afterNotifs.c) === 0);

if (failures > 0) { console.error(`\n${failures} Phase 9 E2E check(s) failed.`); process.exit(1); }
console.log("\nAll Phase 9 E2E checks passed.");
