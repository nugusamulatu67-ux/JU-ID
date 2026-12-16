/* Full clearance flow v2: clean student creates + submits (approvals created on submit), officer approves. */
const BASE = "http://localhost:3000";
function parseCookie(sc) { const jar = {}; if (!sc) return jar; for (const line of sc.split(/;\s*/)) { const p = line.split("="); if (p[0]) jar[p[0]] = p.slice(1).join("="); } return jar; }
const mk = (j) => Object.entries(j).map(([k, v]) => `${k}=${v}`).join("; ");
async function login(email, password) { const r = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }); return { cookie: mk(parseCookie(r.headers.get("set-cookie"))), status: r.status, json: await r.json().catch(() => null) }; }
async function api(path, opts = {}, cookie) { const h = { Accept: "application/json", ...(opts.headers || {}) }; if (cookie) h.Cookie = cookie; const r = await fetch(BASE + path, { ...opts, headers: h }); return { status: r.status, json: await r.json().catch(() => null) }; }
const results = [];
const check = (n, ok, x = "") => { results.push(ok); console.log((ok ? "PASS" : "FAIL") + " " + n + (x ? " — " + x : "")); };

const student = await login("abebe.tadesse@stu.ju.edu.et", "JuDemo!38282a95f73c");
check("student login", student.status === 200);
const created = await api("/api/student/clearance/request", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ departureDate: "2027-01-10", returnDate: "2027-01-20", reason: "academic" }) }, student.cookie);
check("create clearance request", created.status === 201 || created.status === 200, "status " + created.status + " " + JSON.stringify(created.json && created.json.error));
const reqId = created.json && created.json.request && created.json.request.id;
const tracking = created.json && created.json.request && created.json.request.trackingNumber;
if (reqId) {
  const sub = await api("/api/student/clearance/request/" + reqId + "/submit", { method: "POST" }, student.cookie);
  check("submit clearance request", sub.status === 200, "status " + sub.status + " " + JSON.stringify(sub.json && sub.json.error));
  // check approvals created
  const detail = await api("/api/admin/clearance/" + reqId, {}, (await login("registrar-admin@ju.edu.et", "JuDemo!ef06ddff4bd8")).cookie);
  const apCount = detail.json && detail.json.request && detail.json.request.approvals ? detail.json.request.approvals.length : 0;
  check("submit created department approvals", apCount >= 4, "approvals=" + apCount);
  // officer approves
  const off = await login("cafeteria.officer@ju.edu.et", "JuDemo!ef06ddff4bd8");
  const pending = await api("/api/officer/clearance/pending", {}, off.cookie);
  const pend = pending.json && pending.json.pendingApprovals ? pending.json.pendingApprovals.find(p => p.clearanceRequestRef === reqId) : null;
  check("officer sees request in pending", !!pend, "found=" + !!pend);
  if (pend) {
    const ap = await api("/api/officer/clearance/approve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: reqId, status: "approved", remarks: "ok" }) }, off.cookie);
    check("officer approves", ap.status === 200, "status " + ap.status + " " + JSON.stringify(ap.json && ap.json.error));
  }
}
console.log("\nSUMMARY:", results.filter(Boolean).length + "/" + results.length + " passed");
process.exit(results.every(Boolean) ? 0 : 1);
