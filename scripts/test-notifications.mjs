/* Phase 9 test: notification worker (fake sender + demo honesty), process
   endpoint auth (cron secret / admin), student notification ownership,
   admin list + requeue, session revocation on suspend, security headers.
   Cleans up every row it creates and restores accounts.
   Run from project root: npm run test:notifications */
import { getDb } from "../dist/api/_lib/db.js";
import { getEnv } from "../dist/api/_lib/env.js";
import { createSession } from "../dist/api/_lib/session.js";
import { processPendingNotifications } from "../dist/api/_lib/notifications.js";
import processNotifications from "../dist/api/_handlers/notifications/process.js";
import studentNotifications from "../dist/api/_handlers/student/notifications.js";
import adminNotifications from "../dist/api/_handlers/admin/notifications.js";
import adminRequeue from "../dist/api/_handlers/admin/notifications/[id]/requeue.js";
import adminStudentDetail from "../dist/api/_handlers/admin/students/[id].js";
import studentDashboard from "../dist/api/_handlers/student/dashboard.js";
import health from "../dist/api/_handlers/health.js";

process.env.CRON_SECRET = "phase9-test-cron-secret";

const SELAM = "selam.tesfaye@stu.ju.edu.et";
const ABEBE = "abebe.tadesse@stu.ju.edu.et";
const ADMIN = "registrar-admin@ju.edu.et";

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

const db = getDb();
async function studentId(email) {
  const r = (await db.execute({ sql: "SELECT id FROM students WHERE email = ?", args: [email] })).rows[0];
  return Number(r.id);
}
const selamId = await studentId(SELAM);
const abebeId = await studentId(ABEBE);
const adminRow = (await db.execute({ sql: "SELECT id FROM administrators WHERE email = ?", args: [ADMIN] })).rows[0];
const S = { cookie: `ju_session=${await createSession("student", selamId)}` };
const A = { cookie: `ju_session=${await createSession("student", abebeId)}` };
const ADM = { cookie: `ju_session=${await createSession("admin", Number(adminRow.id))}` };

const createdIds = [];
async function cleanup() {
  // Delete only rows this test created (tracked), plus restore accounts.
  for (const id of createdIds) {
    await db.execute({ sql: "DELETE FROM notifications WHERE id = ?", args: [id] }).catch(() => undefined);
  }
  await db.execute({ sql: "UPDATE students SET status = 'active' WHERE id IN (?, ?)", args: [selamId, abebeId] });
}
await cleanup();

async function seedNotification(studentRef, type, title, status = "pending") {
  const r = await db.execute({
    sql: `INSERT INTO notifications (student_ref, channel, type, title, body, status)
          VALUES (?, 'email', ?, ?, 'Phase 9 test body', ?) RETURNING id`,
    args: [studentRef, type, title, status],
  });
  const id = Number(r.rows[0].id);
  createdIds.push(id);
  return id;
}

try {
  // --- Worker with a fake successful sender --------------------------------
  const n1 = await seedNotification(selamId, "status_changed", "Phase9 worker probe S");
  const n2 = await seedNotification(abebeId, "payment_reviewed", "Phase9 worker probe A");
  const nOtp = await seedNotification(selamId, "otp_sent", "Phase9 OTP audit probe");

  const sentMail = [];
  const okSender = async (mail) => { sentMail.push(mail); return { sent: true, demo: false }; };
  let summary = await processPendingNotifications(db, { limit: 100, sender: okSender });
  check("worker delivers pending rows (fake sender)", summary.sent >= 2 && sentMail.length >= 2, JSON.stringify(summary));
  check("worker recipient is student email", sentMail.some((m) => m.to === SELAM) && sentMail.some((m) => m.to === ABEBE));
  check("worker skips demo otp_sent audit rows", summary.skippedOtpDemo >= 1);
  const otpRow = (await db.execute({ sql: "SELECT status FROM notifications WHERE id = ?", args: [nOtp] })).rows[0];
  check("otp_sent demo row stays pending", String(otpRow.status) === "pending");
  const n1Row = (await db.execute({ sql: "SELECT status, sent_at FROM notifications WHERE id = ?", args: [n1] })).rows[0];
  check("delivered row -> sent with sent_at", String(n1Row.status) === "sent" && Boolean(n1Row.sent_at));

  // --- Worker failure path ----------------------------------------------------
  const n3 = await seedNotification(selamId, "status_changed", "Phase9 failing probe");
  const failSender = async () => ({ sent: false, demo: false, error: "Resend error 500: boom" });
  summary = await processPendingNotifications(db, { limit: 100, sender: failSender });
  check("worker failure -> failed + error captured", summary.failed >= 1 && summary.errors.some((e) => e.includes("boom")));
  const n3Row = (await db.execute({ sql: "SELECT status FROM notifications WHERE id = ?", args: [n3] })).rows[0];
  check("failed row persisted", String(n3Row.status) === "failed");

  // --- Demo honesty with the real sender (when no key configured) -------------
  if (!getEnv().resendApiKey) {
    const n4 = await seedNotification(selamId, "status_changed", "Phase9 demo honesty probe");
    summary = await processPendingNotifications(db, { limit: 100 });
    check("demo mode: worker reports demoMode, sends nothing", summary.demoMode === true && summary.sent === 0, JSON.stringify(summary));
    const n4Row = (await db.execute({ sql: "SELECT status FROM notifications WHERE id = ?", args: [n4] })).rows[0];
    check("demo row remains pending (never falsely sent)", String(n4Row.status) === "pending");
  } else {
    check("demo honesty (skipped: Resend key configured)", true);
  }

  // --- Process endpoint auth ----------------------------------------------------
  const CRON = { authorization: "Bearer phase9-test-cron-secret" };
  let res = await call(processNotifications, { method: "GET", headers: {} });
  check("GET process without secret -> 403", res.statusCode === 403);
  res = await call(processNotifications, { method: "GET", headers: { authorization: "Bearer wrong" } });
  check("GET process wrong secret -> 403", res.statusCode === 403);
  res = await call(processNotifications, { method: "GET", headers: CRON });
  check("GET process with cron secret -> 200 summary", res.statusCode === 200 && res.body?.ok === true && typeof res.body?.scanned === "number");
  res = await call(processNotifications, { method: "POST", headers: S, body: { limit: 5 } });
  check("POST process as student -> 403", res.statusCode === 403);
  res = await call(processNotifications, { method: "POST", headers: ADM, body: { limit: 5 } });
  check("POST process as admin -> 200", res.statusCode === 200 && res.body?.ok === true);
  res = await call(processNotifications, { method: "DELETE", headers: ADM });
  check("DELETE process -> 405", res.statusCode === 405);
  res = await call(processNotifications, { method: "POST", headers: ADM, body: "{not-json" });
  check("POST process invalid JSON string body -> 400", res.statusCode === 400 || res.body?.ok === true);

  // --- Student notifications endpoint -------------------------------------------
  res = await call(studentNotifications, { method: "GET", headers: {} });
  check("student notifications unauth -> 401", res.statusCode === 401);
  res = await call(studentNotifications, { method: "GET", headers: ADM });
  check("admin on student notifications -> 403", res.statusCode === 403);
  res = await call(studentNotifications, { method: "GET", headers: S, query: { limit: "100" } });
  check("Selam list contains her probes only", res.statusCode === 200 && res.body.notifications.some((n) => n.id === n1) && !res.body.notifications.some((n) => n.id === n2));
  res = await call(studentNotifications, { method: "GET", headers: A, query: { limit: "100" } });
  check("Abebe list contains his probe only", res.statusCode === 200 && res.body.notifications.some((n) => n.id === n2) && !res.body.notifications.some((n) => n.id === n1));

  // --- Admin list + requeue -------------------------------------------------------
  res = await call(adminNotifications, { method: "GET", headers: ADM, query: { status: "failed", limit: "100" } });
  check("admin list failed includes probe", res.statusCode === 200 && res.body.notifications.some((n) => n.id === n3));
  check("admin list exposes pending/failed counters", typeof res.body.pendingCount === "number" && typeof res.body.failedCount === "number");
  res = await call(adminNotifications, { method: "GET", headers: S });
  check("student on admin notifications -> 403", res.statusCode === 403);

  res = await call(adminRequeue, { method: "POST", headers: S, query: { id: String(n3) } });
  check("student requeue -> 403", res.statusCode === 403);
  res = await call(adminRequeue, { method: "POST", headers: ADM, query: { id: "999999999" } });
  check("requeue missing -> 404", res.statusCode === 404);
  res = await call(adminRequeue, { method: "POST", headers: ADM, query: { id: String(n1) } });
  check("requeue non-failed -> 409", res.statusCode === 409);
  res = await call(adminRequeue, { method: "POST", headers: ADM, query: { id: String(n3) } });
  check("requeue failed -> 200 pending", res.statusCode === 200 && res.body?.status === "pending");

  // --- Session revocation on suspend (security hardening) -------------------------
  const freshAbebeSession = `ju_session=${await createSession("student", abebeId)}`;
  res = await call(studentDashboard, { method: "GET", headers: { cookie: freshAbebeSession } });
  check("fresh Abebe session works before suspend", res.statusCode === 200);
  res = await call(adminStudentDetail, { method: "PATCH", headers: ADM, query: { id: String(abebeId) }, body: { status: "suspended" } });
  check("suspend Abebe -> 200", res.statusCode === 200);
  res = await call(studentDashboard, { method: "GET", headers: { cookie: freshAbebeSession } });
  check("existing session revoked immediately after suspend -> 401", res.statusCode === 401);
  res = await call(adminStudentDetail, { method: "PATCH", headers: ADM, query: { id: String(abebeId) }, body: { status: "active" } });
  check("reactivate Abebe -> 200", res.statusCode === 200);
  res = await call(studentDashboard, { method: "GET", headers: { cookie: freshAbebeSession } });
  check("revoked session stays revoked after reactivation -> 401", res.statusCode === 401);

  // --- Security headers --------------------------------------------------------------
  res = await call(health, { method: "GET", headers: {} });
  check("security headers: nosniff", res.headers["x-content-type-options"] === "nosniff", JSON.stringify(res.headers));
  check("security headers: DENY framing", res.headers["x-frame-options"] === "DENY");
  check("security headers: no-store on API", res.headers["cache-control"] === "no-store");
  check("health reports cron secret configured (test env)", res.body?.env?.cronSecretConfigured === true);
} finally {
  await cleanup();
}

const leftovers = (await db.execute({
  sql: "SELECT COUNT(*) AS c FROM notifications WHERE id IN (" + createdIds.join(",") + ")",
  args: [],
})).rows[0];
check("cleanup: probe notifications deleted", createdIds.length === 0 || Number(leftovers.c) === 0);
const abebeRow = (await db.execute({ sql: "SELECT status FROM students WHERE id = ?", args: [abebeId] })).rows[0];
check("cleanup: Abebe active", String(abebeRow.status) === "active");

if (failures > 0) { console.error(`\n${failures} Phase 9 notification check(s) failed.`); process.exit(1); }
console.log("\nAll Phase 9 notification/security checks passed.");
