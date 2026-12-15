/* Phase 8 test: digital-ID issuance on completion, student card/QR payload,
   public verification (valid/tampered/unknown/deactivated/replaced/expired/
   suspended), idempotent re-issue, and RBAC — against compiled handlers + the
   configured DB. Cleans up every row/file it creates.
   Run from project root: npm run test:digital-id */
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { getDb } from "../dist/api/_lib/db.js";
import { createSession } from "../dist/api/_lib/session.js";
import requestOtp from "../dist/api/_handlers/identity/request-otp.js";
import verifyOtp from "../dist/api/_handlers/identity/verify-otp.js";
import completeLiveness from "../dist/api/_handlers/identity/complete-liveness.js";
import requestsCollection from "../dist/api/_handlers/requests.js";
import requestPayment from "../dist/api/_handlers/requests/[id]/payment.js";
import studentDashboard from "../dist/api/_handlers/student/dashboard.js";
import studentDigitalId from "../dist/api/_handlers/student/digital-id.js";
import profilePhoto from "../dist/api/_handlers/student/profile-photo.js";
import adminDashboard from "../dist/api/_handlers/admin/dashboard.js";
import adminStudentDetail from "../dist/api/_handlers/admin/students/[id].js";
import adminRequestDetail from "../dist/api/_handlers/admin/requests/[id].js";
import adminPaymentReview from "../dist/api/_handlers/admin/requests/[id]/payment-review.js";
import adminTransition from "../dist/api/_handlers/admin/requests/[id]/transition.js";
import adminIssueDigitalId from "../dist/api/_handlers/admin/requests/[id]/issue-digital-id.js";
import adminDeactivateDigitalId from "../dist/api/_handlers/admin/digital-ids/[id]/deactivate.js";
import adminDigitalIds from "../dist/api/_handlers/admin/digital-ids.js";
import adminBulkDeactivateDigitalIds from "../dist/api/_handlers/admin/digital-ids/bulk-deactivate.js";
import verifyDigitalId from "../dist/api/_handlers/verify/[publicId].js";

const SELAM = "selam.tesfaye@stu.ju.edu.et";
const ABEBE = "abebe.tadesse@stu.ju.edu.et";
const ADMIN = "registrar-admin@ju.edu.et";
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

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
  await db.execute({ sql: "UPDATE students SET status = 'active' WHERE id IN (?, ?)", args: [selamId, abebeId] });
  await db.execute({ sql: "UPDATE students SET profile_photo_url = NULL WHERE id = ?", args: [selamId] });
}
await cleanup();

const VALID_BODY = {
  reason: "damaged",
  description: "My student ID card cracked and the QR code area is unreadable.",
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
  // --- RBAC + public endpoint pre-checks -----------------------------------
  let res = await call(studentDigitalId, { method: "GET", headers: {} });
  check("student digital-id without session -> 401", res.statusCode === 401);
  res = await call(studentDigitalId, { method: "GET", headers: ADM });
  check("admin session on student digital-id -> 403", res.statusCode === 403);
  res = await call(profilePhoto, { method: "GET", headers: {} });
  check("photo proxy without session -> 401", res.statusCode === 401);
  res = await call(profilePhoto, { method: "GET", headers: ADM });
  check("admin session on student photo proxy -> 403", res.statusCode === 403);
  res = await call(verifyDigitalId, { method: "GET", query: { publicId: "JU-ID-2026-999999", t: "whatever-token" } });
  check("public verify (no session) unknown id -> 200 not_found", res.statusCode === 200 && res.body?.valid === false && res.body?.reason === "not_found");
  res = await call(verifyDigitalId, { method: "GET", query: { publicId: "not-an-id", t: "x" } });
  check("malformed public id -> 400", res.statusCode === 400);
  res = await call(studentDigitalId, { method: "GET", headers: A });
  check("Abebe has no digital ID yet -> null", res.statusCode === 200 && res.body?.digitalId === null && res.body?.active === false);

  // --- Setup: verify Selam, drive a request to completion -------------------
  res = await call(requestOtp, { method: "POST", headers: S });
  const code = res.body.demoOtp;
  check("setup OTP issued (demo mode)", /^\d{6}$/.test(code || ""));
  await call(verifyOtp, { method: "POST", headers: S, body: { code } });
  res = await call(completeLiveness, { method: "POST", headers: S, body: { faceDetected: true, blinks: 2, simulated: true } });
  check("setup liveness completed", res.statusCode === 200 && res.body?.verification?.status === "verified");

  res = await call(adminDashboard, { method: "GET", headers: ADM });
  const baseActiveIds = res.body.stats.activeDigitalIds;

  res = await call(requestsCollection, { method: "POST", headers: S, body: VALID_BODY });
  check("create request -> 201", res.statusCode === 201);
  const requestId = res.body.request.id;

  res = await call(requestPayment, { method: "POST", headers: S, query: { id: String(requestId) }, body: { filename: "bank-receipt.png", contentType: "image/png", dataBase64: PNG_1PX } });
  check("upload receipt -> 201 pending", res.statusCode === 201);
  const paymentId = res.body.payment.id;
  if (res.body.payment.receiptUrl?.startsWith("/uploads/")) localFiles.push(res.body.payment.receiptUrl.slice("/uploads/".length));

  res = await call(adminPaymentReview, { method: "POST", headers: ADM, query: { id: String(requestId) }, body: { paymentId, decision: "approve" } });
  check("approve payment -> payment_confirmed", res.statusCode === 200 && res.body?.requestStatus === "payment_confirmed");
  const transition = (toStatus) => call(adminTransition, { method: "POST", headers: ADM, query: { id: String(requestId) }, body: { toStatus } });
  await transition("processing");
  await transition("ready_for_collection");
  res = await transition("completed");
  check("completion auto-issues digital ID", res.statusCode === 200 && res.body?.digitalId?.status === "active" && /^JU-ID-\d{4}-\d{6}$/.test(res.body?.digitalId?.publicId || ""), JSON.stringify(res.body?.digitalId));
  const publicId1 = res.body.digitalId.publicId;
  const digitalIdRowId = res.body.digitalId.id;

  res = await call(adminDashboard, { method: "GET", headers: ADM });
  check("stats: activeDigitalIds +1 after completion", res.body.stats.activeDigitalIds === baseActiveIds + 1);

  // Issue endpoint: idempotent on the completed request; 409 on active one;
  // second request for the 409 check.
  res = await call(adminIssueDigitalId, { method: "POST", headers: ADM, query: { id: String(requestId) } });
  check("re-issue completed -> 200 alreadyIssued same ID", res.statusCode === 200 && res.body?.alreadyIssued === true && res.body?.digitalId?.publicId === publicId1);
  res = await call(adminIssueDigitalId, { method: "POST", headers: S, query: { id: String(requestId) } });
  check("student cannot issue -> 403", res.statusCode === 403);
  res = await verifyIdentity(S);
  check("re-verification for second request -> 200", res.statusCode === 200);
  res = await call(requestsCollection, { method: "POST", headers: S, body: VALID_BODY });
  const request2Id = res.body.request.id;
  check("second request created (for 409 check)", res.statusCode === 201);
  res = await call(adminIssueDigitalId, { method: "POST", headers: ADM, query: { id: String(request2Id) } });
  check("issue for non-completed request -> 409", res.statusCode === 409 && res.body?.error?.code === "REQUEST_NOT_COMPLETED");
  res = await call(adminIssueDigitalId, { method: "POST", headers: ADM, query: { id: "999999" } });
  check("issue for missing request -> 404", res.statusCode === 404);

  // --- Student card endpoint -------------------------------------------------
  const hashRow = (await db.execute({ sql: "SELECT verification_token_hash FROM digital_ids WHERE id = ?", args: [digitalIdRowId] })).rows[0];
  res = await call(studentDigitalId, { method: "GET", headers: S });
  check("student digital-id -> active card", res.statusCode === 200 && res.body?.active === true && res.body?.digitalId?.publicId === publicId1);
  check("QR payload is verify URL with id + 32-char token", typeof res.body?.digitalId?.qrPayload === "string" && res.body.digitalId.qrPayload.includes(`/verify-id.html?id=${publicId1}&t=`) && /[?&]t=[A-Za-z0-9_-]{32}$/.test(res.body.digitalId.qrPayload), res.body?.digitalId?.qrPayload);
  check("QR PNG data URL generated server-side", String(res.body?.digitalId?.qrDataUrl || "").startsWith("data:image/png;base64,"));
  check("token hash never exposed to student", !JSON.stringify(res.body).includes(String(hashRow.verification_token_hash)));
  const token1 = new URL(res.body.digitalId.qrPayload).searchParams.get("t");
  const token2 = token1.slice(0, -1) + (token1.endsWith("A") ? "B" : "A");
  await db.execute({ sql: "UPDATE students SET profile_photo_url = ? WHERE id = ?", args: ["https://example.com/selam-photo.jpg", selamId] });

  res = await call(studentDashboard, { method: "GET", headers: S });
  check("student dashboard shows activeDigitalId", res.body?.activeDigitalId?.publicId === publicId1);
  check("dashboard digital ID carries QR payload + PNG (card on dashboard)", typeof res.body?.activeDigitalId?.qrPayload === "string" && res.body.activeDigitalId.qrPayload.includes(`/verify-id.html?id=${publicId1}&t=`) && String(res.body?.activeDigitalId?.qrDataUrl || "").startsWith("data:image/png;base64,"));

  res = await call(adminRequestDetail, { method: "GET", headers: ADM, query: { id: String(requestId) } });
  check("admin detail includes linked digitalId", res.body?.digitalId?.publicId === publicId1 && res.body?.digitalId?.status === "active");

  // --- Public verification outcomes ------------------------------------------
  const verify = (id2, t) => call(verifyDigitalId, { method: "GET", query: { publicId: id2, t } });
  res = await verify(publicId1, token1);
  check("verify valid token -> valid + card fields + photo", res.statusCode === 200 && res.body?.valid === true && res.body?.student?.studentId === "RU1729/16" && res.body?.student?.department && res.body?.student?.profilePhotoUrl === "https://example.com/selam-photo.jpg", JSON.stringify(res.body?.student));
  check("verify response leaks no email/phone/hash", !JSON.stringify(res.body).includes(SELAM) && !JSON.stringify(res.body).includes(String(hashRow.verification_token_hash)) && !JSON.stringify(res.body).includes("911223344"));
  const verRow = (await db.execute({ sql: "SELECT verification_count, last_verified_at FROM digital_ids WHERE id = ?", args: [digitalIdRowId] })).rows[0];
  check("successful verify bumps counters", Number(verRow.verification_count) >= 1 && !!verRow.last_verified_at, JSON.stringify(verRow));
  const evRow = (await db.execute({ sql: "SELECT COUNT(*) AS c FROM id_verification_events WHERE digital_id_ref = ? AND result = 'valid'", args: [digitalIdRowId] })).rows[0];
  check("successful verify audit-logged", Number(evRow.c) >= 1, `count=${evRow.c}`);
  res = await verify(publicId1, token2);
  check("tampered token -> invalid_token", res.body?.valid === false && res.body?.reason === "invalid_token");
  check("invalid token response never includes photo", !JSON.stringify(res.body).includes("selam-photo.jpg"));
  res = await call(profilePhoto, { method: "GET", headers: S });
  check("photo proxy with non-image/unreachable upstream -> 502", res.statusCode === 502, `status=${res.statusCode}`);
  res = await verify(publicId1, "");
  check("missing token -> invalid_token", res.body?.valid === false && res.body?.reason === "invalid_token");
  res = await verify("JU-ID-2026-999999", token1);
  check("unknown public id -> not_found", res.body?.valid === false && res.body?.reason === "not_found");

  // --- Deactivation ------------------------------------------------------------
  res = await call(adminDeactivateDigitalId, { method: "POST", headers: S, query: { id: String(digitalIdRowId) } });
  check("student cannot deactivate -> 403", res.statusCode === 403);
  res = await call(adminDeactivateDigitalId, { method: "POST", headers: ADM, query: { id: "999999" } });
  check("deactivate missing -> 404", res.statusCode === 404);
  res = await call(adminDeactivateDigitalId, { method: "POST", headers: ADM, query: { id: String(digitalIdRowId) } });
  check("admin deactivates -> 200 deactivated", res.statusCode === 200 && res.body?.digitalId?.status === "deactivated");
  res = await verify(publicId1, token1);
  check("deactivated ID verify -> deactivated", res.body?.valid === false && res.body?.reason === "deactivated");
  res = await call(studentDigitalId, { method: "GET", headers: S });
  check("student card after deactivation -> inactive, no QR", res.body?.active === false && res.body?.digitalId?.status === "deactivated" && res.body?.digitalId?.qrPayload === null);
  res = await call(adminDeactivateDigitalId, { method: "POST", headers: ADM, query: { id: String(digitalIdRowId) } });
  check("double deactivate -> 409", res.statusCode === 409);

  // --- Re-issue: old becomes replaced, new verifies ---------------------------
  res = await call(adminIssueDigitalId, { method: "POST", headers: ADM, query: { id: String(requestId) } });
  check("re-issue after deactivation -> 201 new ID", res.statusCode === 201 && res.body?.digitalId?.publicId !== publicId1 && res.body?.alreadyIssued === false, JSON.stringify(res.body?.digitalId));
  const publicId2 = res.body.digitalId.publicId;
  const tokenNew = new URL(res.body.qrPayload).searchParams.get("t");
  res = await verify(publicId1, token1);
  check("old deactivated ID still reports deactivated", res.body?.valid === false && res.body?.reason === "deactivated");
  res = await verify(publicId2, tokenNew);
  check("new ID verifies valid", res.body?.valid === true && res.body?.reason === "valid");
  res = await call(studentDigitalId, { method: "GET", headers: S });
  check("student card now shows new active ID", res.body?.active === true && res.body?.digitalId?.publicId === publicId2);

  // Complete request2 to trigger auto-issue replacing publicId2.
  res = await call(requestPayment, { method: "POST", headers: S, query: { id: String(request2Id) }, body: { filename: "bank-receipt.png", contentType: "image/png", dataBase64: PNG_1PX } });
  const payment2Id = res.body.payment.id;
  if (res.body.payment.receiptUrl?.startsWith("/uploads/")) localFiles.push(res.body.payment.receiptUrl.slice("/uploads/".length));
  await call(adminPaymentReview, { method: "POST", headers: ADM, query: { id: String(request2Id) }, body: { paymentId: payment2Id, decision: "approve" } });
  const transition2 = (toStatus) => call(adminTransition, { method: "POST", headers: ADM, query: { id: String(request2Id) }, body: { toStatus } });
  await transition2("processing");
  await transition2("ready_for_collection");
  res = await transition2("completed");
  const publicId3 = res.body?.digitalId?.publicId;
  check("second completion auto-issues third ID", res.statusCode === 200 && publicId3 && publicId3 !== publicId2);
  res = await verify(publicId2, tokenNew);
  check("superseded ID verify -> replaced", res.body?.valid === false && res.body?.reason === "replaced", JSON.stringify(res.body));

  // --- Expiry + suspended-student outcomes (on the current active ID) --------
  res = await call(studentDigitalId, { method: "GET", headers: S });
  const token3 = new URL(res.body.digitalId.qrPayload).searchParams.get("t");
  const digitalId3Row = res.body.digitalId.id;
  await db.execute({ sql: "UPDATE digital_ids SET expires_at = '2000-01-01T00:00:00Z' WHERE id = ?", args: [digitalId3Row] });
  res = await verify(publicId3, token3);
  check("past expiry verify -> expired", res.body?.valid === false && res.body?.reason === "expired");
  res = await call(studentDigitalId, { method: "GET", headers: S });
  check("student card reports expired + inactive", res.body?.active === false && res.body?.digitalId?.status === "expired");
  await db.execute({ sql: "UPDATE digital_ids SET expires_at = '2999-01-01T00:00:00Z' WHERE id = ?", args: [digitalId3Row] });

  res = await call(adminStudentDetail, { method: "PATCH", headers: ADM, query: { id: String(selamId) }, body: { status: "suspended" } });
  check("suspend Selam -> 200", res.statusCode === 200);
  res = await verify(publicId3, token3);
  check("suspended student verify -> student_inactive", res.body?.valid === false && res.body?.reason === "student_inactive");
  res = await call(adminStudentDetail, { method: "PATCH", headers: ADM, query: { id: String(selamId) }, body: { status: "active" } });
  check("reactivate Selam -> 200", res.statusCode === 200);
  res = await verify(publicId3, token3);
  check("reactivated student verify -> valid again", res.body?.valid === true);

  // --- Admin digital-ID list + bulk deactivation ------------------------------
  res = await call(adminDigitalIds, { method: "GET", headers: ADM, query: { status: "active", department: "Software Engineering", year: "Year 4" } });
  check("admin digital-ids list w/ dept+year filters contains active ID", res.statusCode === 200 && res.body?.digitalIds?.some((d) => d.publicId === publicId3 && d.student.studentId === "RU1729/16") && Array.isArray(res.body.departments) && Array.isArray(res.body.years), JSON.stringify(res.body?.digitalIds?.map((d) => d.publicId)));
  res = await call(adminDigitalIds, { method: "GET", headers: S });
  check("student on admin digital-ids list -> 403", res.statusCode === 403);
  res = await call(adminBulkDeactivateDigitalIds, { method: "POST", headers: S, body: { ids: [digitalId3Row] } });
  check("student bulk deactivate -> 403", res.statusCode === 403);
  res = await call(adminBulkDeactivateDigitalIds, { method: "POST", headers: ADM, body: { ids: [] } });
  check("bulk deactivate empty ids -> 400", res.statusCode === 400);
  res = await call(adminBulkDeactivateDigitalIds, { method: "POST", headers: ADM, body: { ids: [digitalId3Row, 999999] } });
  check("bulk deactivate -> 1 deactivated + 1 skipped", res.statusCode === 200 && res.body?.deactivatedCount === 1 && res.body?.skippedCount === 1 && res.body?.deactivated?.[0]?.publicId === publicId3, JSON.stringify(res.body));
  res = await verify(publicId3, token3);
  check("bulk-deactivated ID verify -> deactivated", res.body?.valid === false && res.body?.reason === "deactivated");

  // Rate limiting: repeated tampered attempts for one card -> 429.
  const badToken3 = token3.slice(0, -1) + (token3.endsWith("A") ? "B" : "A");
  let rateLimited = false;
  for (let i = 0; i < 14 && !rateLimited; i += 1) {
    const attempt = await verify(publicId3, badToken3);
    if (attempt.statusCode === 429) rateLimited = true;
  }
  check("repeated tampered verifies -> 429 rate limited", rateLimited);

  const notif = (await db.execute({
    sql: "SELECT COUNT(*) AS c FROM notifications WHERE student_ref = ? AND type = 'id_ready'",
    args: [selamId],
  })).rows[0];
  check("id_ready notifications queued", Number(notif.c) >= 3, `count=${notif.c}`);
} finally {
  await cleanup();
  for (const f of localFiles) {
    try { const fp = join(process.cwd(), "uploads", f); if (existsSync(fp)) unlinkSync(fp); } catch { /* ignore */ }
  }
}

const afterIds = (await db.execute({ sql: "SELECT COUNT(*) AS c FROM digital_ids WHERE student_ref = ?", args: [selamId] })).rows[0];
check("cleanup: no digital IDs left for Selam", Number(afterIds.c) === 0);
const afterReq = await call(requestsCollection, { method: "GET", headers: S });
check("cleanup: student requests empty", afterReq.statusCode === 200 && afterReq.body.requests.length === 0);
const proxyRes = await call(profilePhoto, { method: "GET", headers: S });
check("photo proxy with no registered photo -> 404", proxyRes.statusCode === 404);
check("cleanup: local receipt files removed", localFiles.every((f) => !existsSync(join(process.cwd(), "uploads", f))));
const selamRow = (await db.execute({ sql: "SELECT status FROM students WHERE id = ?", args: [selamId] })).rows[0];
check("cleanup: Selam restored to active", String(selamRow.status) === "active");

if (failures > 0) { console.error(`\n${failures} Phase 8 check(s) failed.`); process.exit(1); }
console.log("\nAll Phase 8 checks passed.");
