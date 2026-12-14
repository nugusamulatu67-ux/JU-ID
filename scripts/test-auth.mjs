/* Phase 3 auth smoke test against compiled handlers + the configured DB.
   Demo passwords come from the gitignored database/seed.config.local.json
   (created by `npm run db:seed`). Run from the project root: npm run test:auth */
import { existsSync, readFileSync } from "node:fs";
import login from "../dist/api/_handlers/auth/login.js";
import logout from "../dist/api/_handlers/auth/logout.js";
import me from "../dist/api/_handlers/auth/me.js";

const cfgPath = new URL("../database/seed.config.local.json", import.meta.url);
if (!existsSync(cfgPath)) {
  console.error("FAIL  seed.config.local.json missing — run `npm run db:seed` first.");
  process.exit(1);
}
const pw = JSON.parse(readFileSync(cfgPath, "utf-8"));
const STUDENT_EMAIL = "selam.tesfaye@stu.ju.edu.et";
const ADMIN_EMAIL = "registrar-admin@ju.edu.et";

let failures = 0;
function check(name, cond, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!cond) failures += 1;
}

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const call = async (handler, req) => { const res = mockRes(); await handler({ headers: {}, ...req }, res); return res; };
const cookieOf = (res) => String(res.headers["set-cookie"] || "").split(";")[0];

// 1. Wrong password -> 401, no cookie
let res = await call(login, { method: "POST", body: { role: "student", email: STUDENT_EMAIL, password: "WrongPass!234" } });
check("wrong password -> 401", res.statusCode === 401 && res.body?.error?.code === "INVALID_CREDENTIALS");
check("wrong password sets no session cookie", !res.headers["set-cookie"]);

// 2. Validation: bad email -> 400; GET login -> 405
res = await call(login, { method: "POST", body: { role: "student", email: "not-an-email", password: "whatever123" } });
check("invalid email -> 400", res.statusCode === 400);
res = await call(login, { method: "GET", body: {} });
check("GET /login -> 405", res.statusCode === 405);

// 3. Student login -> 200 + HttpOnly cookie + public profile (no hash leaked)
res = await call(login, { method: "POST", body: { role: "student", email: STUDENT_EMAIL, password: pw.student } });
check("student login -> 200", res.statusCode === 200 && res.body?.ok === true, `HTTP ${res.statusCode}`);
check("student actorType", res.body?.actor?.actorType === "student");
check("studentId present", res.body?.actor?.studentId === "RU1729/16");
check("password hash not exposed", res.body?.actor && !("passwordHash" in res.body.actor) && !("password_hash" in res.body.actor));
const cookieHeader = String(res.headers["set-cookie"] || "");
check("HttpOnly cookie set", cookieHeader.startsWith("ju_session=") && /HttpOnly/i.test(cookieHeader) && /SameSite=Lax/i.test(cookieHeader));
const studentCookie = cookieOf(res);

// 4. /me with student cookie -> 200; without -> 401
res = await call(me, { method: "GET", headers: { cookie: studentCookie } });
check("GET /me with student session -> 200 student", res.statusCode === 200 && res.body?.actor?.actorType === "student");
res = await call(me, { method: "GET", headers: {} });
check("GET /me without session -> 401", res.statusCode === 401);

// 5. Cross-role: student credentials at admin portal -> 401; admin creds at student portal -> 401
res = await call(login, { method: "POST", body: { role: "admin", email: STUDENT_EMAIL, password: pw.student } });
check("student creds rejected at admin portal -> 401", res.statusCode === 401);
res = await call(login, { method: "POST", body: { role: "student", email: ADMIN_EMAIL, password: pw.admin } });
check("admin creds rejected at student portal -> 401", res.statusCode === 401);

// 6. Admin login -> 200 admin; /me -> admin
res = await call(login, { method: "POST", body: { role: "admin", email: ADMIN_EMAIL, password: pw.admin } });
check("admin login -> 200", res.statusCode === 200 && res.body?.actor?.actorType === "admin");
const adminCookie = cookieOf(res);
res = await call(me, { method: "GET", headers: { cookie: adminCookie } });
check("GET /me with admin session -> 200 admin", res.statusCode === 200 && res.body?.actor?.actorType === "admin" && res.body?.actor?.role === "admin");

// 6b. Unified general login (no role sent): type identified from credentials
res = await call(login, { method: "POST", body: { email: STUDENT_EMAIL, password: pw.student } });
check("unified login student creds -> 200 student", res.statusCode === 200 && res.body?.actor?.actorType === "student");
res = await call(login, { method: "POST", body: { email: ADMIN_EMAIL, password: pw.admin } });
check("unified login admin creds -> 200 admin", res.statusCode === 200 && res.body?.actor?.actorType === "admin");
res = await call(login, { method: "POST", body: { email: STUDENT_EMAIL, password: "WrongPass!234" } });
check("unified login wrong password -> 401", res.statusCode === 401 && res.body?.error?.code === "INVALID_CREDENTIALS");
res = await call(login, { method: "POST", body: { role: "bogus", email: STUDENT_EMAIL, password: pw.student } });
check("invalid explicit role -> 400", res.statusCode === 400);

// 7. Logout revokes the session immediately
res = await call(logout, { method: "POST", headers: { cookie: adminCookie } });
check("admin logout -> 200 + cleared cookie", res.statusCode === 200 && /Max-Age=0/.test(String(res.headers["set-cookie"] || "")));
res = await call(me, { method: "GET", headers: { cookie: adminCookie } });
check("/me after logout -> 401 (session revoked)", res.statusCode === 401);

if (failures > 0) { console.error(`\n${failures} auth check(s) failed.`); process.exit(1); }
console.log("\nAll Phase 3 auth checks passed.");
