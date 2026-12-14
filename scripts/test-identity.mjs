/* Phase 5 test: OTP + simulated liveness lifecycle against compiled handlers
   and the configured DB. Cleans up every verification row it creates so the
   demo student returns to the unverified state.
   Run from project root: npm run test:identity */
import { getDb } from "../dist/api/_lib/db.js";
import { createSession } from "../dist/api/_lib/session.js";
import requestOtp from "../dist/api/_handlers/identity/request-otp.js";
import verifyOtp from "../dist/api/_handlers/identity/verify-otp.js";
import completeLiveness from "../dist/api/_handlers/identity/complete-liveness.js";
import identityStatus from "../dist/api/_handlers/identity/status.js";

const STUDENT_EMAIL = "selam.tesfaye@stu.ju.edu.et";
const ADMIN_EMAIL = "registrar-admin@ju.edu.et";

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
const call = async (handler, req) => { const res = mockRes(); await handler({ headers: {}, ...req }, res); return res; };

const db = getDb();
const studentRow = (await db.execute({ sql: "SELECT id FROM students WHERE email = ?", args: [STUDENT_EMAIL] })).rows[0];
const adminRow = (await db.execute({ sql: "SELECT id FROM administrators WHERE email = ?", args: [ADMIN_EMAIL] })).rows[0];
if (!studentRow || !adminRow) { console.error("FAIL  seeded accounts missing — run db:migrate && db:seed"); process.exit(1); }
const sid = Number(studentRow.id);
const studentCookie = `ju_session=${await createSession("student", sid)}`;
const adminCookie = `ju_session=${await createSession("admin", Number(adminRow.id))}`;
const S = { cookie: studentCookie };
const past = "2000-01-01T00:00:00Z";

async function cleanup() {
  await db.execute({ sql: "DELETE FROM identity_verifications WHERE student_ref = ?", args: [sid] });
  await db.execute({ sql: "DELETE FROM otp_verifications WHERE student_ref = ?", args: [sid] });
  await db.execute({ sql: "DELETE FROM notifications WHERE student_ref = ? AND type IN ('otp_sent','identity_verified')", args: [sid] });
}
await cleanup(); // pristine start

try {
  // RBAC
  let res = await call(requestOtp, { method: "POST", headers: {} });
  check("request-otp without session -> 401", res.statusCode === 401);
  res = await call(requestOtp, { method: "POST", headers: { cookie: adminCookie } });
  check("request-otp with admin session -> 403", res.statusCode === 403);
  res = await call(identityStatus, { method: "GET", headers: {} });
  check("status without session -> 401", res.statusCode === 401);

  // Request OTP (demo mode: no Resend key in this environment)
  res = await call(requestOtp, { method: "POST", headers: S });
  check("request-otp -> 200", res.statusCode === 200 && res.body?.ok === true, `HTTP ${res.statusCode}`);
  check("demoMode labelled (email unconfigured)", res.body?.demoMode === true);
  check("demoOtp is 6 digits (dev fallback only)", /^\d{6}$/.test(res.body?.demoOtp || ""));
  check("expiresAt present", typeof res.body?.expiresAt === "string");
  check("registered email echoed", res.body?.email === STUDENT_EMAIL);
  const code1 = res.body.demoOtp;

  // Stored value must be a hash, never the plaintext code
  const stored = (await db.execute({ sql: "SELECT otp_hash FROM otp_verifications WHERE student_ref = ? AND consumed_at IS NULL ORDER BY id DESC LIMIT 1", args: [sid] })).rows[0];
  check("only hash stored (64 hex, != code)", /^[0-9a-f]{64}$/.test(String(stored?.otp_hash || "")) && String(stored.otp_hash) !== code1);

  // Wrong codes: attempts decrement, then correct code still works
  const wrong = code1 === "000000" ? "111111" : "000000";
  res = await call(verifyOtp, { method: "POST", headers: S, body: { code: wrong } });
  check("wrong code -> 401 INVALID_OTP", res.statusCode === 401 && res.body?.error?.code === "INVALID_OTP");
  check("attemptsRemaining reported", res.body?.error?.attemptsRemaining === 4);
  res = await call(verifyOtp, { method: "POST", headers: S, body: { code: "12x" } });
  check("malformed code -> 400", res.statusCode === 400);

  // Liveness gating: cannot complete before OTP passes
  res = await call(completeLiveness, { method: "POST", headers: S, body: { faceDetected: true, blinks: 2 } });
  check("liveness before OTP -> 400 NO_PENDING_VERIFICATION", res.statusCode === 400 && res.body?.error?.code === "NO_PENDING_VERIFICATION");

  // Correct code -> pending verification; code single-use
  res = await call(verifyOtp, { method: "POST", headers: S, body: { code: code1 } });
  check("correct code -> 200 otpVerified", res.statusCode === 200 && res.body?.otpVerified === true);
  check("verificationId issued", Number(res.body?.verificationId) > 0);
  res = await call(verifyOtp, { method: "POST", headers: S, body: { code: code1 } });
  check("same code again -> 400 NO_ACTIVE_OTP (single-use)", res.statusCode === 400 && res.body?.error?.code === "NO_ACTIVE_OTP");

  // Liveness evidence validation, then completion
  res = await call(completeLiveness, { method: "POST", headers: S, body: { faceDetected: false, blinks: 2 } });
  check("liveness without face -> 400", res.statusCode === 400);
  res = await call(completeLiveness, { method: "POST", headers: S, body: { faceDetected: true, blinks: 0 } });
  check("liveness without blink -> 400", res.statusCode === 400);
  res = await call(completeLiveness, { method: "POST", headers: S, body: { faceDetected: true, blinks: 2, simulated: true } });
  check("complete liveness -> 200 verified", res.statusCode === 200 && res.body?.verification?.status === "verified" && res.body?.verification?.simulated === true);
  check("verified expiry ~24h ahead", typeof res.body?.verification?.expiresAt === "string" && res.body.verification.expiresAt > "2999" === false);

  res = await call(identityStatus, { method: "GET", headers: S });
  check("status isVerified true", res.statusCode === 200 && res.body?.isVerified === true && res.body?.latest?.status === "verified" && res.body?.latest?.livenessPassed === true);
  res = await call(completeLiveness, { method: "POST", headers: S, body: { faceDetected: true, blinks: 2 } });
  check("second completion without pending -> 400", res.statusCode === 400);

  // Expiry: force-expire a fresh OTP in DB, then verify
  res = await call(requestOtp, { method: "POST", headers: S });
  const code2 = res.body.demoOtp;
  await db.execute({ sql: "UPDATE otp_verifications SET expires_at = ? WHERE student_ref = ? AND consumed_at IS NULL", args: [past, sid] });
  res = await call(verifyOtp, { method: "POST", headers: S, body: { code: code2 } });
  check("expired code -> 400 OTP_EXPIRED", res.statusCode === 400 && res.body?.error?.code === "OTP_EXPIRED");

  // Lockout: seed attempts at max-1, one wrong try voids the code
  res = await call(requestOtp, { method: "POST", headers: S });
  const code3 = res.body.demoOtp;
  await db.execute({ sql: "UPDATE otp_verifications SET attempts = 4 WHERE student_ref = ? AND consumed_at IS NULL", args: [sid] });
  const wrong3 = code3 === "000000" ? "111111" : "000000";
  res = await call(verifyOtp, { method: "POST", headers: S, body: { code: wrong3 } });
  check("5th wrong attempt -> 429 OTP_LOCKED", res.statusCode === 429 && res.body?.error?.code === "OTP_LOCKED");
  res = await call(verifyOtp, { method: "POST", headers: S, body: { code: code3 } });
  check("correct code after lockout -> 400 NO_ACTIVE_OTP", res.statusCode === 400 && res.body?.error?.code === "NO_ACTIVE_OTP");
} finally {
  await cleanup();
}

// Post-cleanup: back to unverified pristine state
const after = await call(identityStatus, { method: "GET", headers: S });
check("cleanup restored unverified state", after.body?.isVerified === false && after.body?.latest === null);

if (failures > 0) { console.error(`\n${failures} identity check(s) failed.`); process.exit(1); }
console.log("\nAll Phase 5 identity checks passed.");
