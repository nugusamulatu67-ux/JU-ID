/* Smoke test for GET /api/health against the compiled handler (Phases 1-2). */
import handler from "../dist/api/_handlers/health.js";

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

let failures = 0;
function check(name, cond) {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures += 1;
}

const res1 = mockRes();
await handler({ method: "GET", headers: {} }, res1);
check("GET /api/health -> 200", res1.statusCode === 200);
check("ok === true", res1.body?.ok === true);
check("app is JU-SmartID", res1.body?.app === "JU-SmartID");
check("phase is 17", res1.body?.phase === 17);
check("timestamp present", typeof res1.body?.timestamp === "string");
check("database ping reported", ["connected", "not_configured", "error"].includes(res1.body?.database), String(res1.body?.database));
check("no-store header", res1.headers["cache-control"] === "no-store");

const res2 = mockRes();
handler({ method: "POST", headers: {} }, res2);
check("POST /api/health -> 405", res2.statusCode === 405);
check("Allow header lists GET", String(res2.headers.allow || "").includes("GET"));

if (failures > 0) { console.error(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll health checks passed.");
