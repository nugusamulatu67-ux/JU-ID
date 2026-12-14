/* Phase 4 test: student dashboard + profile APIs against compiled handlers
   and the configured DB. Mints real sessions via the session lib.
   Run from project root: npm run test:dashboard */
import { getDb } from "../dist/api/_lib/db.js";
import { createSession } from "../dist/api/_lib/session.js";
import dashboard from "../dist/api/_handlers/student/dashboard.js";
import profile from "../dist/api/_handlers/student/profile.js";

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
const studentRow = (await db.execute({ sql: "SELECT id, full_name FROM students WHERE email = ?", args: [STUDENT_EMAIL] })).rows[0];
const adminRow = (await db.execute({ sql: "SELECT id FROM administrators WHERE email = ?", args: [ADMIN_EMAIL] })).rows[0];
if (!studentRow || !adminRow) { console.error("FAIL  seeded accounts missing — run db:migrate && db:seed"); process.exit(1); }
const originalName = String(studentRow.full_name);
const studentCookie = `ju_session=${await createSession("student", Number(studentRow.id))}`;
const adminCookie = `ju_session=${await createSession("admin", Number(adminRow.id))}`;

// 1. Unauthenticated -> 401 on both routes
let res = await call(dashboard, { method: "GET", headers: {} });
check("dashboard without session -> 401", res.statusCode === 401);
res = await call(profile, { method: "GET", headers: {} });
check("profile without session -> 401", res.statusCode === 401);

// 2. Admin session on student routes -> 403 (RBAC)
res = await call(dashboard, { method: "GET", headers: { cookie: adminCookie } });
check("admin session on student dashboard -> 403", res.statusCode === 403 && res.body?.error?.code === "FORBIDDEN");
res = await call(profile, { method: "PATCH", headers: { cookie: adminCookie }, body: { fullName: "Hacked Name" } });
check("admin session on student profile PATCH -> 403", res.statusCode === 403);

// 3. Student dashboard aggregates (real DB values)
res = await call(dashboard, { method: "GET", headers: { cookie: studentCookie } });
check("student dashboard -> 200", res.statusCode === 200 && res.body?.ok === true, `HTTP ${res.statusCode}`);
check("profile matches seed", res.body?.profile?.email === STUDENT_EMAIL && res.body?.profile?.studentId === "JIT/2022/011");
check("request counters numeric", typeof res.body?.requests?.total === "number" && typeof res.body?.requests?.active === "number");
check("identityVerification key present (null or object)", res.body?.identityVerification === null || typeof res.body?.identityVerification === "object");
check("activeDigitalId key present", "activeDigitalId" in res.body);
check("paymentsPending numeric", typeof res.body?.paymentsPending === "number");

// 4. Profile GET
res = await call(profile, { method: "GET", headers: { cookie: studentCookie } });
check("GET profile -> 200 with department", res.statusCode === 200 && res.body?.profile?.department === "Software Engineering");

// 5. PATCH validation + allowlist
res = await call(profile, { method: "PATCH", headers: { cookie: studentCookie }, body: { profilePhotoUrl: "http://insecure.example/x.png" } });
check("non-https photo URL -> 400", res.statusCode === 400);
res = await call(profile, { method: "PATCH", headers: { cookie: studentCookie }, body: { email: "attacker@example.com" } });
check("registrar-controlled field (email) -> 400 nothing-to-update", res.statusCode === 400);
res = await call(profile, { method: "PATCH", headers: { cookie: studentCookie }, body: { fullName: "S" } });
check("too-short fullName -> 400", res.statusCode === 400);
res = await call(profile, { method: "DELETE", headers: { cookie: studentCookie } });
check("DELETE profile -> 405", res.statusCode === 405);

// 6. Valid PATCH round-trip, then restore the seeded name
try {
  res = await call(profile, { method: "PATCH", headers: { cookie: studentCookie }, body: { fullName: "Selam Tesfaye M. (Demo Edit)" } });
  check("valid PATCH fullName -> 200 updated", res.statusCode === 200 && res.body?.profile?.fullName.includes("(Demo Edit)"));
  res = await call(profile, { method: "GET", headers: { cookie: studentCookie } });
  check("GET profile reflects edit (DB-backed)", res.body?.profile?.fullName.includes("(Demo Edit)"));
} finally {
  await call(profile, { method: "PATCH", headers: { cookie: studentCookie }, body: { fullName: originalName } });
}
res = await call(profile, { method: "GET", headers: { cookie: studentCookie } });
check("seeded name restored after test", res.body?.profile?.fullName === originalName);

if (failures > 0) { console.error(`\n${failures} dashboard check(s) failed.`); process.exit(1); }
console.log("\nAll Phase 4 dashboard checks passed.");
