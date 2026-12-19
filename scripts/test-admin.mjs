/* Phase 7 test: admin dashboard stats, student management, request search,
   payment review and status transitions against compiled handlers + the
   configured DB. Cleans up every row/file it creates and restores accounts.
   Run from project root: npm run test:admin */
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { getDb } from "../dist/api/_lib/db.js";
import { createSession } from "../dist/api/_lib/session.js";
import login from "../dist/api/_handlers/auth/login.js";
import requestOtp from "../dist/api/_handlers/identity/request-otp.js";
import verifyOtp from "../dist/api/_handlers/identity/verify-otp.js";
import completeLiveness from "../dist/api/_handlers/identity/complete-liveness.js";
import requestsCollection from "../dist/api/_handlers/requests.js";
import requestPayment from "../dist/api/_handlers/requests/[id]/payment.js";
import adminDashboard from "../dist/api/_handlers/admin/dashboard.js";
import adminStudents from "../dist/api/_handlers/admin/students.js";
import adminStudentDetail from "../dist/api/_handlers/admin/students/[id].js";
import adminRequests from "../dist/api/_handlers/admin/requests.js";
import adminRequestDetail from "../dist/api/_handlers/admin/requests/[id].js";
import adminPaymentReview from "../dist/api/_handlers/admin/requests/[id]/payment-review.js";
import adminTransition from "../dist/api/_handlers/admin/requests/[id]/transition.js";
import adminDigitalIds from "../dist/api/_handlers/admin/digital-ids.js";
import adminDigitalIdAppearance from "../dist/api/_handlers/admin/digital-ids/[id]/appearance.js";
import adminDigitalIdDelete from "../dist/api/_handlers/admin/digital-ids/[id].js";
import studentDigitalId from "../dist/api/_handlers/student/digital-id.js";

const SELAM = "selam.tesfaye@stu.ju.edu.et";
const ABEBE = "abebe.tadesse@stu.ju.edu.et";
const ADMIN = "registrar-admin@ju.edu.et";
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

const cfgPath = new URL("../database/seed.config.local.json", import.meta.url);
const pw = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, "utf-8")) : {};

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
  await db.execute({
    sql: "DELETE FROM notifications WHERE student_ref = ? AND type IN ('otp_sent','identity_verified','request_submitted','status_changed','payment_reviewed','id_ready')",
    args: [selamId],
  });
  // Always restore the account this test suspends.
  await db.execute({ sql: "UPDATE students SET status = 'active' WHERE id = ?", args: [abebeId] });
}
await cleanup();

const VALID_BODY = {
  reason: "lost",
  description: "Lost my student ID near the main campus gate on Friday afternoon.",
  contactPhone: "+251911223344",
  contactEmail: SELAM,
};

/** Run the full OTP + liveness flow (each request needs a fresh verification). */
async function verifyIdentity(headers) {
  const otpRes = await call(requestOtp, { method: "POST", headers });
  await call(verifyOtp, { method: "POST", headers, body: { code: otpRes.body.demoOtp } });
  return call(completeLiveness, { method: "POST", headers, body: { faceDetected: true, blinks: 2, simulated: true } });
}

try {
  // --- RBAC on admin endpoints -------------------------------------------
  let res = await call(adminDashboard, { method: "GET", headers: S });
  check("student session -> admin dashboard 403", res.statusCode === 403);
  res = await call(adminDashboard, { method: "GET", headers: {} });
  check("no session -> admin dashboard 401", res.statusCode === 401);
  res = await call(adminRequests, { method: "GET", headers: A });
  check("student session -> admin requests 403", res.statusCode === 403);

  // --- Setup: verify Selam, baseline stats -------------------------------
  res = await call(requestOtp, { method: "POST", headers: S });
  const code = res.body.demoOtp;
  check("setup OTP issued (demo mode)", /^\d{6}$/.test(code || ""));
  await call(verifyOtp, { method: "POST", headers: S, body: { code } });
  res = await call(completeLiveness, { method: "POST", headers: S, body: { faceDetected: true, blinks: 2, simulated: true } });
  check("setup liveness completed", res.statusCode === 200 && res.body?.verification?.status === "verified");

  res = await call(adminDashboard, { method: "GET", headers: ADM });
  check("admin stats -> 200 with all counters", res.statusCode === 200 && res.body?.stats?.totalStudents >= 12 && typeof res.body.stats.pendingPaymentVerifications === "number", JSON.stringify(res.body?.stats));
  const base = res.body.stats;

  // --- Students: search/filter, no password hash leakage ------------------
  res = await call(adminStudents, { method: "GET", headers: ADM, query: { q: "Selam" } });
  check("student search q=Selam finds Selam", res.statusCode === 200 && res.body.students.length === 1 && res.body.students[0].email === SELAM);
  check("student list never exposes password hash", !JSON.stringify(res.body).includes("passwordHash") && !JSON.stringify(res.body).includes("password_hash") && !JSON.stringify(res.body).includes("scrypt$"));
  check("departments list returned for filters", Array.isArray(res.body.departments) && res.body.departments.length >= 1);
  const selamDept = res.body.students[0].department;
  res = await call(adminStudents, { method: "GET", headers: ADM, query: { department: selamDept, limit: "100" } });
  check("department filter includes Selam", res.statusCode === 200 && res.body.students.some((s) => s.email === SELAM));
  res = await call(adminStudents, { method: "GET", headers: ADM, query: { year: "Year 4", limit: "100" } });
  check("year filter includes Selam + returns years list", res.statusCode === 200 && res.body.students.some((s) => s.email === SELAM) && res.body.students.every((s) => s.academicYear === "Year 4") && Array.isArray(res.body.years) && res.body.years.includes("Year 4"));
  res = await call(adminStudents, { method: "GET", headers: ADM, query: { department: selamDept, year: "Year 2", limit: "100" } });
  check("department+year combined filter excludes Selam (Year 4)", res.statusCode === 200 && !res.body.students.some((s) => s.email === SELAM));
  res = await call(adminStudents, { method: "GET", headers: ADM, query: { q: "no-such-person-zzz" } });
  check("search with no match -> empty", res.statusCode === 200 && res.body.total === 0);

  // --- Student suspend/restore + login effect ----------------------------
  res = await call(adminStudentDetail, { method: "PATCH", headers: ADM, query: { id: String(abebeId) }, body: { status: "bogus" } });
  check("invalid student status -> 400", res.statusCode === 400);
  res = await call(adminStudentDetail, { method: "PATCH", headers: ADM, query: { id: "999999" }, body: { status: "suspended" } });
  check("patch missing student -> 404", res.statusCode === 404);
  res = await call(adminStudentDetail, { method: "PATCH", headers: S, query: { id: String(abebeId) }, body: { status: "suspended" } });
  check("student cannot patch students -> 403", res.statusCode === 403);

  res = await call(adminStudentDetail, { method: "PATCH", headers: ADM, query: { id: String(abebeId) }, body: { status: "suspended" } });
  check("suspend Abebe -> 200 suspended", res.statusCode === 200 && res.body?.profile?.status === "suspended");
  if (pw.student) {
    res = await call(login, { method: "POST", body: { role: "student", email: ABEBE, password: pw.student } });
    check("suspended student login -> 403 ACCOUNT_INACTIVE", res.statusCode === 403 && res.body?.error?.code === "ACCOUNT_INACTIVE", `HTTP ${res.statusCode}`);
  } else {
    check("suspended student login (skipped: no seed config)", true);
  }
  res = await call(adminStudentDetail, { method: "PATCH", headers: ADM, query: { id: String(abebeId) }, body: { status: "active" } });
  check("reactivate Abebe -> 200 active", res.statusCode === 200 && res.body?.profile?.status === "active");

  // --- Create request + upload receipt (student side) ---------------------
  res = await call(requestsCollection, { method: "POST", headers: S, body: VALID_BODY });
  check("create request -> 201", res.statusCode === 201, `HTTP ${res.statusCode}`);
  const requestId = res.body.request.id;
  const tracking = res.body.request.trackingNumber;

  res = await call(adminDashboard, { method: "GET", headers: ADM });
  check("stats: totalRequests +1, pendingRequests +1 after create", res.body.stats.totalRequests === base.totalRequests + 1 && res.body.stats.pendingRequests === base.pendingRequests + 1);

  // Invalid direct transitions from awaiting_payment
  const transition = (body) => call(adminTransition, { method: "POST", headers: ADM, query: { id: String(requestId) }, body });
  res = await transition({ toStatus: "processing" });
  check("awaiting_payment -> processing 400 INVALID_TRANSITION", res.statusCode === 400 && res.body?.error?.code === "INVALID_TRANSITION");
  res = await transition({ toStatus: "bogus" });
  check("unknown toStatus -> 400", res.statusCode === 400);
  res = await transition({ toStatus: "rejected" });
  check("reject without note -> 400", res.statusCode === 400);

  res = await call(requestPayment, { method: "POST", headers: S, query: { id: String(requestId) }, body: { filename: "bank-receipt.png", contentType: "image/png", dataBase64: PNG_1PX } });
  check("upload receipt -> 201 pending", res.statusCode === 201 && res.body?.payment?.status === "pending");
  const paymentId = res.body.payment.id;
  if (res.body.payment.receiptUrl?.startsWith("/uploads/")) localFiles.push(res.body.payment.receiptUrl.slice("/uploads/".length));

  res = await call(adminDashboard, { method: "GET", headers: ADM });
  check("stats: pendingPaymentVerifications +1 after upload", res.body.stats.pendingPaymentVerifications === base.pendingPaymentVerifications + 1);

  // Direct transition while payment_under_review is not allowed
  res = await transition({ toStatus: "processing" });
  check("payment_under_review -> processing via transition 400", res.statusCode === 400);

  // --- Admin request list + detail ---------------------------------------
  res = await call(adminRequests, { method: "GET", headers: ADM, query: { status: "payment_under_review" } });
  check("admin list filter status=payment_under_review", res.statusCode === 200 && res.body.requests.some((r) => r.id === requestId && r.paymentStatus === "pending"));
  res = await call(adminRequests, { method: "GET", headers: ADM, query: { q: tracking } });
  check("admin list search by tracking number", res.statusCode === 200 && res.body.requests.length === 1 && res.body.requests[0].id === requestId);
  res = await call(adminRequests, { method: "GET", headers: ADM, query: { q: "RU1729/16" } });
  check("admin list search by student ID", res.statusCode === 200 && res.body.requests.some((r) => r.id === requestId));
  res = await call(adminRequests, { method: "GET", headers: ADM, query: { department: "Software Engineering", year: "Year 4" } });
  check("admin list department+year filter includes request", res.statusCode === 200 && res.body.requests.some((r) => r.id === requestId) && Array.isArray(res.body.departments) && Array.isArray(res.body.years));
  res = await call(adminRequests, { method: "GET", headers: ADM, query: { department: "Software Engineering", year: "Year 2" } });
  check("admin list department+year mismatch excludes request", res.statusCode === 200 && !res.body.requests.some((r) => r.id === requestId));

  res = await call(adminRequestDetail, { method: "GET", headers: ADM, query: { id: String(requestId) } });
  check("admin detail -> student + identity + pending payment + history", res.statusCode === 200 && res.body.student?.email === SELAM && res.body.identityVerification?.status === "verified" && res.body.payments.length === 1 && res.body.payments[0].status === "pending" && res.body.history.length >= 3, JSON.stringify(res.body?.request));
  res = await call(adminRequestDetail, { method: "GET", headers: S, query: { id: String(requestId) } });
  check("student session -> admin detail 403", res.statusCode === 403);
  res = await call(adminRequestDetail, { method: "GET", headers: ADM, query: { id: "999999" } });
  check("admin detail missing -> 404", res.statusCode === 404);

  // --- Payment review: reject (no note, then with note), re-upload, approve
  const review = (body) => call(adminPaymentReview, { method: "POST", headers: ADM, query: { id: String(requestId) }, body });
  res = await review({ paymentId, decision: "reject" });
  check("reject payment without note -> 400", res.statusCode === 400);
  res = await review({ paymentId, decision: "maybe" });
  check("invalid decision -> 400", res.statusCode === 400);
  res = await review({ paymentId: 999999, decision: "approve" });
  check("missing payment -> 404", res.statusCode === 404);
  res = await call(adminPaymentReview, { method: "POST", headers: S, query: { id: String(requestId) }, body: { paymentId, decision: "approve" } });
  check("student cannot review payment -> 403", res.statusCode === 403);

  res = await review({ paymentId, decision: "reject", note: "Receipt image is too blurry to read the amount." });
  check("reject payment with note -> awaiting_payment", res.statusCode === 200 && res.body?.requestStatus === "awaiting_payment" && res.body?.payment?.status === "rejected", JSON.stringify(res.body));

  res = await call(adminDashboard, { method: "GET", headers: ADM });
  check("stats: pendingPaymentVerifications back to baseline after reject", res.body.stats.pendingPaymentVerifications === base.pendingPaymentVerifications);

  res = await call(requestPayment, { method: "POST", headers: S, query: { id: String(requestId) }, body: { filename: "bank-receipt-fixed.png", contentType: "image/png", dataBase64: PNG_1PX } });
  check("re-upload corrected receipt -> 201 pending", res.statusCode === 201 && res.body?.payment?.status === "pending");
  const payment2Id = res.body.payment.id;
  if (res.body.payment.receiptUrl?.startsWith("/uploads/")) localFiles.push(res.body.payment.receiptUrl.slice("/uploads/".length));

  res = await review({ paymentId, decision: "approve" });
  check("re-review of already-rejected payment (wrong state) -> 409", res.statusCode === 409);
  res = await review({ paymentId: payment2Id, decision: "approve", note: "Verified against bank statement." });
  check("approve payment -> payment_confirmed", res.statusCode === 200 && res.body?.requestStatus === "payment_confirmed" && res.body?.payment?.status === "approved", JSON.stringify(res.body));
  res = await review({ paymentId: payment2Id, decision: "approve" });
  check("double review -> 409", res.statusCode === 409);

  // Notifications queued for the student (email delivery is Phase 9)
  const notif = (await db.execute({
    sql: "SELECT COUNT(*) AS c FROM notifications WHERE student_ref = ? AND type = 'payment_reviewed'",
    args: [selamId],
  })).rows[0];
  check("payment_reviewed notifications queued", Number(notif.c) >= 2, `count=${notif.c}`);

  // --- Forward workflow transitions ---------------------------------------
  res = await transition({ toStatus: "completed" });
  check("payment_confirmed -> completed (skip) 400", res.statusCode === 400);
  res = await transition({ toStatus: "processing" });
  check("payment_confirmed -> processing 200", res.statusCode === 200 && res.body?.toStatus === "processing");
  res = await transition({ toStatus: "completed" });
  check("processing -> completed (skip) 400", res.statusCode === 400);
  res = await transition({ toStatus: "ready_for_collection" });
  check("processing -> ready_for_collection 200", res.statusCode === 200 && res.body?.toStatus === "ready_for_collection");
  res = await transition({ toStatus: "completed" });
  check("ready_for_collection -> completed 200", res.statusCode === 200 && res.body?.toStatus === "completed");
  res = await transition({ toStatus: "processing" });
  check("completed is terminal -> 400", res.statusCode === 400);

  res = await call(adminDashboard, { method: "GET", headers: ADM });
  check("stats: completedReplacements = baseline + 1", res.body.stats.completedReplacements === base.completedReplacements + 1);

  // --- Digital ID appearance + delete (registrar control over the card) ---
  const didRow = (await db.execute({
    sql: "SELECT id, public_id, appearance_enabled FROM digital_ids WHERE student_ref = ? AND status = 'active' ORDER BY id DESC LIMIT 1",
    args: [selamId],
  })).rows[0];
  check("completed request issued an active digital ID", !!didRow);
  if (didRow) {
    const didId = Number(didRow.id);

    res = await call(adminDigitalIdAppearance, { method: "POST", headers: S, query: { id: String(didId) }, body: { enabled: false } });
    check("student cannot change appearance -> 403", res.statusCode === 403);
    res = await call(adminDigitalIdAppearance, { method: "POST", headers: {}, query: { id: String(didId) }, body: { enabled: false } });
    check("no session -> appearance 401", res.statusCode === 401);
    res = await call(adminDigitalIdAppearance, { method: "POST", headers: ADM, query: { id: "999999" }, body: { enabled: false } });
    check("appearance missing digital ID -> 404", res.statusCode === 404);
    res = await call(adminDigitalIdAppearance, { method: "POST", headers: ADM, query: { id: String(didId) } });
    check("appearance missing enabled body -> 400", res.statusCode === 400);
    res = await call(adminDigitalIdAppearance, { method: "POST", headers: ADM, query: { id: String(didId) }, body: { enabled: false } });
    check("admin hides digital ID -> 200 appearanceEnabled 0", res.statusCode === 200 && res.body?.digitalId?.appearanceEnabled === 0, JSON.stringify(res.body));

    res = await call(studentDigitalId, { method: "GET", headers: S });
    check("student card hidden when appearance disabled -> digitalId null", res.statusCode === 200 && res.body?.digitalId === null && res.body?.active === false, JSON.stringify(res.body));

    res = await call(adminDigitalIds, { method: "GET", headers: ADM, query: { q: didRow.public_id } });
    check("admin list reports appearanceEnabled 0", res.statusCode === 200 && res.body.digitalIds.some((d) => d.id === didId && d.appearanceEnabled === 0));

    res = await call(adminDigitalIdAppearance, { method: "POST", headers: ADM, query: { id: String(didId) }, body: { enabled: true } });
    check("admin shows digital ID again -> 200 appearanceEnabled 1", res.statusCode === 200 && res.body?.digitalId?.appearanceEnabled === 1);

    res = await call(adminDigitalIdDelete, { method: "DELETE", headers: S, query: { id: String(didId) } });
    check("student cannot delete -> 403", res.statusCode === 403);
    res = await call(adminDigitalIdDelete, { method: "DELETE", headers: {}, query: { id: String(didId) } });
    check("no session -> delete 401", res.statusCode === 401);
    res = await call(adminDigitalIdDelete, { method: "DELETE", headers: ADM, query: { id: "999999" } });
    check("delete missing -> 404", res.statusCode === 404);
    res = await call(adminDigitalIdDelete, { method: "DELETE", headers: ADM, query: { id: String(didId) } });
    check("admin deletes digital ID -> 200", res.statusCode === 200 && res.body?.digitalId?.publicId === didRow.public_id);
    res = await call(studentDigitalId, { method: "GET", headers: S });
    check("student card gone after delete -> digitalId null", res.statusCode === 200 && res.body?.digitalId === null);
    const gone = (await db.execute({ sql: "SELECT COUNT(*) AS c FROM digital_ids WHERE id = ?", args: [didId] })).rows[0];
    check("digital ID row removed from DB", Number(gone.c) === 0);
  }

  // --- New request allowed after completion; reject path -------------------
  // The verification that authorized request #1 is consumed: creating another
  // request without re-verifying must fail, then succeed after a fresh check.
  res = await call(requestsCollection, { method: "POST", headers: S, body: VALID_BODY });
  check("create without fresh verification -> 403 IDENTITY_NOT_VERIFIED", res.statusCode === 403 && res.body?.error?.code === "IDENTITY_NOT_VERIFIED");
  res = await verifyIdentity(S);
  check("re-verification for second request -> 200", res.statusCode === 200);
  res = await call(requestsCollection, { method: "POST", headers: S, body: VALID_BODY });
  check("new request after completion -> 201", res.statusCode === 201, `HTTP ${res.statusCode} ${JSON.stringify(res.body?.error || "")}`);
  const request2Id = res.body.request.id;
  res = await transition2(request2Id, { toStatus: "bogus" });
  async function transition2(id, body) { return call(adminTransition, { method: "POST", headers: ADM, query: { id: String(id) }, body }); }
  check("second request: invalid toStatus 400", res.statusCode === 400);
  res = await transition2(request2Id, { toStatus: "rejected", note: "Duplicate of an earlier completed replacement." });
  check("awaiting_payment -> rejected with note 200", res.statusCode === 200 && res.body?.toStatus === "rejected");
  res = await call(adminRequestDetail, { method: "GET", headers: ADM, query: { id: String(request2Id) } });
  check("rejected request stores admin_note", res.body?.request?.adminNote?.includes("Duplicate"));
  res = await transition2(request2Id, { toStatus: "awaiting_payment" });
  check("rejected is terminal -> 400", res.statusCode === 400);

  res = await verifyIdentity(S);
  check("re-verification for third request -> 200", res.statusCode === 200);
  res = await call(requestsCollection, { method: "POST", headers: S, body: VALID_BODY });
  check("new request after rejection -> 201", res.statusCode === 201);
} finally {
  await cleanup();
  for (const f of localFiles) {
    try { const fp = join(process.cwd(), "uploads", f); if (existsSync(fp)) unlinkSync(fp); } catch { /* ignore */ }
  }
}

const afterReq = await call(requestsCollection, { method: "GET", headers: S });
check("cleanup: student requests empty", afterReq.statusCode === 200 && afterReq.body.requests.length === 0);
check("cleanup: local receipt files removed", localFiles.every((f) => !existsSync(join(process.cwd(), "uploads", f))));
const abebeRow = (await db.execute({ sql: "SELECT status FROM students WHERE id = ?", args: [abebeId] })).rows[0];
check("cleanup: Abebe restored to active", String(abebeRow.status) === "active");

if (failures > 0) { console.error(`\n${failures} Phase 7 check(s) failed.`); process.exit(1); }
console.log("\nAll Phase 7 checks passed.");
