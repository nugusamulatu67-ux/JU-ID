/* Phase 6 test: replacement requests + payment receipts against compiled
   handlers and the configured DB. Cleans up every row/file it creates.
   Run from project root: npm run test:requests */
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { getDb } from "../dist/api/_lib/db.js";
import { createSession } from "../dist/api/_lib/session.js";
import requestOtp from "../dist/api/_handlers/identity/request-otp.js";
import verifyOtp from "../dist/api/_handlers/identity/verify-otp.js";
import completeLiveness from "../dist/api/_handlers/identity/complete-liveness.js";
import requestsCollection from "../dist/api/_handlers/requests.js";
import requestDetail from "../dist/api/_handlers/requests/[id].js";
import requestPayment from "../dist/api/_handlers/requests/[id]/payment.js";

const SELAM = "selam.tesfaye@stu.ju.edu.et";
const ABEBE = "abebe.tadesse@stu.ju.edu.et";
const ADMIN = "registrar-admin@ju.edu.et";
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);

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

let createdRequestId = null;
let storedLocalFile = null;

async function cleanup() {
  const reqs = (await db.execute({ sql: "SELECT id FROM replacement_requests WHERE student_ref = ?", args: [selamId] })).rows;
  for (const r of reqs) {
    const pays = (await db.execute({ sql: "SELECT receipt_url FROM payment_records WHERE request_ref = ?", args: [Number(r.id)] })).rows;
    for (const p of pays) {
      const url = String(p.receipt_url);
      if (url.startsWith("/uploads/")) {
        const fp = join(process.cwd(), "uploads", url.slice("/uploads/".length));
        try { if (existsSync(fp)) unlinkSync(fp); } catch { /* ignore */ }
      }
    }
  }
  await db.execute({ sql: "DELETE FROM digital_ids WHERE student_ref = ?", args: [selamId] });
  await db.execute({ sql: "DELETE FROM replacement_requests WHERE student_ref = ?", args: [selamId] });
  await db.execute({ sql: "DELETE FROM identity_verifications WHERE student_ref = ?", args: [selamId] });
  await db.execute({ sql: "DELETE FROM otp_verifications WHERE student_ref = ?", args: [selamId] });
  await db.execute({
    sql: "DELETE FROM notifications WHERE student_ref = ? AND type IN ('otp_sent','identity_verified','request_submitted','status_changed')",
    args: [selamId],
  });
}
await cleanup();

const VALID_BODY = {
  reason: "lost",
  description: "Lost my student ID near the main campus gate on Friday afternoon.",
  contactPhone: "+251911223344",
  contactEmail: SELAM,
};

try {
  // Gate: unverified student cannot create (abebe has no verification)
  let res = await call(requestsCollection, { method: "POST", headers: A, body: VALID_BODY });
  check("unverified student create -> 403 IDENTITY_NOT_VERIFIED", res.statusCode === 403 && res.body?.error?.code === "IDENTITY_NOT_VERIFIED", `HTTP ${res.statusCode}`);

  // Verify selam through the real Phase 5 flow
  res = await call(requestOtp, { method: "POST", headers: S });
  const code = res.body.demoOtp;
  check("setup OTP issued (demo mode)", /^\d{6}$/.test(code || ""));
  res = await call(verifyOtp, { method: "POST", headers: S, body: { code } });
  check("setup OTP verified", res.statusCode === 200);
  res = await call(completeLiveness, { method: "POST", headers: S, body: { faceDetected: true, blinks: 2, simulated: true } });
  check("setup liveness completed", res.statusCode === 200 && res.body?.verification?.status === "verified");

  // Validation + RBAC
  res = await call(requestsCollection, { method: "POST", headers: S, body: { ...VALID_BODY, reason: "broken" } });
  check("invalid reason -> 400", res.statusCode === 400);
  res = await call(requestsCollection, { method: "POST", headers: S, body: { ...VALID_BODY, description: "short" } });
  check("short description -> 400", res.statusCode === 400);
  res = await call(requestsCollection, { method: "POST", headers: ADM, body: VALID_BODY });
  check("admin session create -> 403", res.statusCode === 403);
  res = await call(requestsCollection, { method: "POST", headers: {}, body: VALID_BODY });
  check("no session create -> 401", res.statusCode === 401);

  // Create
  res = await call(requestsCollection, { method: "POST", headers: S, body: VALID_BODY });
  check("create request -> 201", res.statusCode === 201, `HTTP ${res.statusCode} ${JSON.stringify(res.body)}`);
  check("tracking number format", /^JUSID-\d{4}-[A-Z0-9]{6}$/.test(res.body?.request?.trackingNumber || ""), res.body?.request?.trackingNumber);
  check("starts awaiting_payment with fee 250", res.body?.request?.status === "awaiting_payment" && res.body?.request?.feeAmountEtb === 250);
  createdRequestId = res.body.request.id;

  // Duplicate active
  res = await call(requestsCollection, { method: "POST", headers: S, body: VALID_BODY });
  check("duplicate active -> 409 DUPLICATE_ACTIVE_REQUEST", res.statusCode === 409 && res.body?.error?.code === "DUPLICATE_ACTIVE_REQUEST");

  // List + detail
  res = await call(requestsCollection, { method: "GET", headers: S });
  check("list contains the request", res.statusCode === 200 && res.body.requests.some((r) => r.id === createdRequestId) && res.body.requests[0].paymentStatus === null);
  res = await call(requestDetail, { method: "GET", headers: S, query: { id: String(createdRequestId) } });
  check("detail -> request + 2 history entries", res.statusCode === 200 && res.body.history.length === 2 && res.body.history[1].toStatus === "awaiting_payment");
  res = await call(requestDetail, { method: "GET", headers: A, query: { id: String(createdRequestId) } });
  check("other student detail -> 404 (ownership)", res.statusCode === 404);
  res = await call(requestDetail, { method: "GET", headers: S, query: { id: "999999" } });
  check("missing request -> 404", res.statusCode === 404);

  // Payment validation
  const pay = (body) => call(requestPayment, { method: "POST", headers: S, query: { id: String(createdRequestId) }, body });
  res = await pay({ filename: "receipt.txt", contentType: "text/plain", dataBase64: PNG_1PX });
  check("text receipt -> 400", res.statusCode === 400);
  res = await pay({ filename: "receipt.png", contentType: "image/jpeg", dataBase64: PNG_1PX });
  check("extension/type mismatch -> 400", res.statusCode === 400);
  res = await pay({ filename: "receipt.png", contentType: "image/png", dataBase64: JPEG_BYTES.toString("base64") });
  check("magic-byte mismatch -> 400", res.statusCode === 400);
  res = await call(requestPayment, { method: "POST", headers: A, query: { id: String(createdRequestId) }, body: { filename: "r.png", contentType: "image/png", dataBase64: PNG_1PX } });
  check("other student payment -> 404", res.statusCode === 404);

  // Valid upload
  res = await pay({ filename: "bank-receipt.png", contentType: "image/png", dataBase64: PNG_1PX });
  check("valid PNG receipt -> 201 pending", res.statusCode === 201 && res.body?.payment?.status === "pending", `HTTP ${res.statusCode} ${JSON.stringify(res.body)}`);
  check("amount equals fee (250)", res.body?.payment?.amountEtb === 250);
  check("storage labelled local-demo (no Blob token in test env)", res.body?.payment?.storage === "local-demo" || res.body?.payment?.storage === "vercel-blob");
  if (res.body?.payment?.receiptUrl?.startsWith("/uploads/")) storedLocalFile = res.body.payment.receiptUrl;

  // Second upload while under review -> 409
  res = await pay({ filename: "bank-receipt2.png", contentType: "image/png", dataBase64: PNG_1PX });
  check("second upload under review -> 409", res.statusCode === 409);

  // Detail reflects payment + status transition
  res = await call(requestDetail, { method: "GET", headers: S, query: { id: String(createdRequestId) } });
  check("detail: status payment_under_review", res.body?.request?.status === "payment_under_review");
  check("detail: payment listed pending", res.body?.payments?.length === 1 && res.body.payments[0].status === "pending");
  check("detail: history has 3 entries", res.body?.history?.length === 3 && res.body.history[2].toStatus === "payment_under_review");

  // Per-request verification: the verification that authorized request #1 is
  // consumed, so a new request needs a FRESH verification (403 until then).
  await db.execute({ sql: "UPDATE replacement_requests SET status = 'rejected' WHERE id = ?", args: [createdRequestId] });
  res = await call(requestsCollection, { method: "POST", headers: S, body: VALID_BODY });
  check("consumed verification reuse -> 403 IDENTITY_NOT_VERIFIED", res.statusCode === 403 && res.body?.error?.code === "IDENTITY_NOT_VERIFIED", `HTTP ${res.statusCode}`);
  res = await call(requestOtp, { method: "POST", headers: S });
  const code2 = res.body.demoOtp;
  res = await call(verifyOtp, { method: "POST", headers: S, body: { code: code2 } });
  check("re-verify OTP ok", res.statusCode === 200);
  res = await call(completeLiveness, { method: "POST", headers: S, body: { faceDetected: true, blinks: 2, simulated: true } });
  check("re-verify liveness ok", res.statusCode === 200);
  res = await call(requestsCollection, { method: "POST", headers: S, body: VALID_BODY });
  check("create after fresh verification -> 201", res.statusCode === 201, `HTTP ${res.statusCode} ${JSON.stringify(res.body)}`);
} finally {
  await cleanup();
}

// Post-cleanup sanity: no requests, no verification for selam
const afterReq = await call(requestsCollection, { method: "GET", headers: S });
check("cleanup: student requests empty", afterReq.statusCode === 200 && afterReq.body.requests.length === 0);
check("cleanup: local receipt file removed", !storedLocalFile || !existsSync(join(process.cwd(), "uploads", storedLocalFile.slice("/uploads/".length))));

if (failures > 0) { console.error(`\n${failures} Phase 6 check(s) failed.`); process.exit(1); }
console.log("\nAll Phase 6 checks passed.");
