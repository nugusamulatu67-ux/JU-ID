/* Comprehensive Phase 2 frontend-flow test (dev server: http://localhost:3000).
   Exercises every Phase 2 page's API surface with real logins:
   - student clearance (create/submit) -> officer approvals (all depts) -> fully_approved
   - security gate verify (authorized, already_used, invalid tracking = 200)
   - admin clearance list (student info + stats) / detail / search / transition
   - student cost sharing (create/PATCH/submit) -> admin list/detail/review approve
   - admin cost-sharing search
   Exit non-zero on any failure. */
const BASE = process.env.BASE || "http://localhost:3000";
const results = [];
const check = (n, ok, x = "") => { results.push(!!ok); console.log((ok ? "PASS" : "FAIL") + "  " + n + (x ? "  — " + x : "")); };

// Self-clean phase-2 data so the run is idempotent — but ONLY against the
// local dev server (dev and prod share the Turso DB; never wipe prod).
if (/localhost|127\.0\.0\.1/.test(BASE)) {
  process.loadEnvFile('.env.local');
  const { createClient } = await import("@libsql/client");
  {
    const db = createClient({ url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN });
    await db.execute({ sql: 'DELETE FROM cost_sharing_reviews' });
    await db.execute({ sql: 'DELETE FROM cost_sharing_documents' });
    await db.execute({ sql: 'DELETE FROM cost_sharing_forms' });
    await db.execute({ sql: 'DELETE FROM cost_sharing_status_history' });
    await db.execute({ sql: 'DELETE FROM gate_verifications' });
    await db.execute({ sql: 'DELETE FROM clearance_approvals' });
    await db.execute({ sql: 'DELETE FROM clearance_status_history' });
    await db.execute({ sql: 'DELETE FROM clearance_requests' });
    await db.close();
  }
}

function parseCookie(sc) { const jar = {}; if (!sc) return jar; for (const line of sc.split(/;\s*/)) { const p = line.split("="); if (p[0]) jar[p[0]] = p.slice(1).join("="); } return jar; }
const mk = (j) => Object.entries(j).map(([k, v]) => `${k}=${v}`).join("; ");
async function login(email, password) {
  const r = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  return { cookie: mk(parseCookie(r.headers.get("set-cookie"))), status: r.status, json: await r.json().catch(() => null) };
}
async function api(path, opts = {}, cookie) {
  const h = { Accept: "application/json", ...(opts.headers || {}) };
  if (cookie) h.Cookie = cookie;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(BASE + path, { ...opts, headers: h, signal: ctl.signal });
    let json = null; try { json = await r.json(); } catch { /* non-json */ }
    return { status: r.status, json };
  } catch (e) { return { status: 0, json: { error: { message: "TIMEOUT/ERROR: " + e.message } } }; }
  finally { clearTimeout(t); }
}
const STUDENT = ["abebe.tadesse@stu.ju.edu.et", "JuDemo!38282a95f73c"];
const ADMIN = ["registrar-admin@ju.edu.et", "JuDemo!ef06ddff4bd8"];
const OFFICERS = {
  cafeteria: ["cafeteria.officer@ju.edu.et", "JuDemo!ef06ddff4bd8"],
  dormitory: ["dormitory.officer@ju.edu.et", "JuDemo!ef06ddff4bd8"],
  library: ["library.officer@ju.edu.et", "JuDemo!ef06ddff4bd8"],
  registrar: ["registrar.officer@ju.edu.et", "JuDemo!ef06ddff4bd8"],
  security: ["security.officer@ju.edu.et", "JuDemo!ef06ddff4bd8"],
};

try {
  // ---------- Student clearance: create + submit ----------
  const st = await login(...STUDENT);
  check("student login", st.status === 200 && st.cookie, "status " + st.status);
  const created = await api("/api/student/clearance/request", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ departureDate: "2027-03-01", returnDate: "2027-03-10", reason: "academic" }) }, st.cookie);
  check("student create clearance (201)", created.status === 201, "status " + created.status + " " + (created.json && created.json.error && created.json.error.message));
  const reqId = created.json && created.json.request && created.json.request.id;
  const tracking = created.json && created.json.request && created.json.request.trackingNumber;
  check("create returned tracking number", !!tracking, String(tracking));

  if (reqId) {
    const sub = await api("/api/student/clearance/request/" + reqId + "/submit", { method: "POST" }, st.cookie);
    check("student submit clearance (200)", sub.status === 200, "status " + sub.status + " " + (sub.json && sub.json.error && sub.json.error.message));
    const approvalsAfterSubmit = sub.json && sub.json.request && sub.json.request.approvals ? sub.json.request.approvals.length : 0;
    check("submit created 4 department approvals", approvalsAfterSubmit === 4, "approvals=" + approvalsAfterSubmit);

    // ---------- Officer approvals: each department ----------
    const deptOrder = ["cafeteria", "dormitory", "library", "registrar"];
    let overall = "submitted";
    for (const dept of deptOrder) {
      const off = await login(...OFFICERS[dept]);
      check(dept + " officer login", off.status === 200 && off.cookie, "status " + off.status);
      const pend = await api("/api/officer/clearance/pending", {}, off.cookie);
      const found = pend.json && pend.json.pendingApprovals ? pend.json.pendingApprovals.find((p) => p.clearanceRequestRef === reqId) : null;
      check(dept + " officer sees request in pending", !!found, "found=" + !!found);
      if (found) {
        const ap = await api("/api/officer/clearance/approve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: reqId, status: "approved", remarks: "ok " + dept }) }, off.cookie);
        check(dept + " officer approves (200)", ap.status === 200, "status " + ap.status + " " + (ap.json && ap.json.error && ap.json.error.message));
        if (ap.json && ap.json.request) overall = ap.json.request.status;
      }
    }
    check("clearance fully approved after all depts", overall === "fully_approved", "status=" + overall);

    // ---------- Security gate: authorized / already_used / invalid ----------
    const sec = await login(...OFFICERS.security);
    check("security officer login", sec.status === 200 && sec.cookie, "status " + sec.status);
    const v1 = await api("/api/security/clearance/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trackingNumber: tracking, gateLocation: "Main gate" }) }, sec.cookie);
    check("gate verify authorized (200, authorized)", v1.status === 200 && v1.json && v1.json.verification && v1.json.verification.authorized === true, JSON.stringify(v1.json && v1.json.verification && v1.json.verification.result));
    const v2 = await api("/api/security/clearance/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trackingNumber: tracking, gateLocation: "Main gate" }) }, sec.cookie);
    check("gate verify already_used (not authorized)", v2.status === 200 && v2.json && v1.json && v2.json.verification && v2.json.verification.authorized === false, String(v2.json && v2.json.verification && v2.json.verification.result));
    const v3 = await api("/api/security/clearance/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trackingNumber: "CLR-2026-XXXXXX" }) }, sec.cookie);
    check("gate verify invalid tracking returns 200 INVALID CLEARANCE (not 404/error)", v3.status === 200 && v3.json && v3.json.verification && /INVALID/i.test(v3.json.verification.result), "status " + v3.status + " result=" + (v3.json && v3.json.verification && v3.json.verification.result));

    // ---------- Admin clearance: list (student info + stats) / detail / search / transition ----------
    const adm = await login(...ADMIN);
    check("admin login", adm.status === 200 && adm.cookie, "status " + adm.status);
    const list = await api("/api/admin/clearance?limit=50", {}, adm.cookie);
    const stats = list.json && list.json.stats;
    check("admin clearance list 200", list.status === 200, "status " + list.status);
    check("admin clearance stats.total is a number", stats && typeof stats.total === "number", "total=" + (stats && stats.total));
    check("admin clearance stats.draft is a number (was dash bug)", stats && typeof stats.draft === "number", "draft=" + (stats && stats.draft));
    const firstRow = list.json && list.json.requests && list.json.requests[0];
    check("admin clearance list row includes student.fullName (was dash bug)", firstRow && firstRow.student && firstRow.student.fullName, firstRow && firstRow.student && firstRow.student.fullName);
    check("admin clearance list row includes student.department", firstRow && firstRow.student && firstRow.student.department, firstRow && firstRow.student && firstRow.student.department);
    if (tracking) {
      const searched = await api("/api/admin/clearance?q=" + encodeURIComponent(tracking) + "&limit=50", {}, adm.cookie);
      const hit = searched.json && searched.json.requests && searched.json.requests.find((r) => r.id === reqId);
      check("admin clearance search by tracking (q) finds request", !!hit, "found=" + !!hit);
    }
    const detail = await api("/api/admin/clearance/" + reqId, {}, adm.cookie);
    check("admin clearance detail 200 with approvals", detail.status === 200 && detail.json && detail.json.request && detail.json.request.approvals && detail.json.request.approvals.length === 4, "status " + detail.status);
    check("admin clearance detail student present", detail.json && detail.json.request && detail.json.request.student && detail.json.request.student.fullName, detail.json && detail.json.request && detail.json.request.student && detail.json.request.student.fullName);

    // Admin transition: create a second request B, submit, then admin transition to under_review
    const createdB = await api("/api/student/clearance/request", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ departureDate: "2027-04-01", returnDate: "2027-04-05", reason: "personal" }) }, st.cookie);
    const bId = createdB.json && createdB.json.request && createdB.json.request.id;
    if (bId) {
      await api("/api/student/clearance/request/" + bId + "/submit", { method: "POST" }, st.cookie);
      const trans = await api("/api/admin/clearance/" + bId + "/transition", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ toStatus: "under_review", note: "starting review" }) }, adm.cookie);
      check("admin clearance transition to under_review (200)", trans.status === 200, "status " + trans.status + " " + (trans.json && trans.json.error && trans.json.error.message));
      check("admin transition set status under_review", trans.json && trans.json.request && trans.json.request.status === "under_review", trans.json && trans.json.request && trans.json.request.status);
    }

    // ---------- Student cost sharing: create/PATCH/submit ----------
    const csCreate = await api("/api/student/cost-sharing/form", { method: "POST" }, st.cookie);
    check("student create cost-sharing form (201)", csCreate.status === 201, "status " + csCreate.status + " " + (csCreate.json && csCreate.json.error && csCreate.json.error.message));
    const formId = csCreate.json && csCreate.json.form && csCreate.json.form.id;
    const csTracking = csCreate.json && csCreate.json.form && csCreate.json.form.trackingNumber;
    check("cost-sharing form created with tracking", !!csTracking, String(csTracking));
    if (formId) {
      const payload = {
        dateOfBirth: "2003-05-05", gender: "male", nationality: "Ethiopian", maritalStatus: "single",
        phoneNumber: "+251911234567", homeAddress: "Jimma",
        fatherName: "Abebe father", fatherOccupation: "Teacher", fatherPhone: "+251911000001", fatherEmail: "father@mail.et",
        motherName: "Abebe mother", motherOccupation: "Merchant", motherPhone: "+251911000002", motherEmail: "mother@mail.et",
        guardianName: "", guardianRelationship: "", guardianPhone: "", guardianEmail: "",
        familyAddress: "Jimma", familySize: 4, dependentsCount: 1,
        familyIncomeRange: "500_1500", otherIncomeSources: "", assetsOwned: "",
        programType: "regular", tuitionCategory: "government_sponsored", contributionAmount: 1500,
        paymentMethod: "bank_transfer", paymentReference: "REF123",
        declarationConfirmed: true,
      };
      const patch = await api("/api/student/cost-sharing/form/" + formId, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }, st.cookie);
      check("student PATCH cost-sharing sections (200)", patch.status === 200, "status " + patch.status + " " + (patch.json && patch.json.error && patch.json.error.message));
      const csSubmit = await api("/api/student/cost-sharing/form/" + formId + "/submit", { method: "POST" }, st.cookie);
      check("student submit cost-sharing form (200, submitted)", csSubmit.status === 200 && csSubmit.json && csSubmit.json.form && csSubmit.json.form.status === "submitted", "status " + csSubmit.status + " " + (csSubmit.json && csSubmit.json.form && csSubmit.json.form.status));

      // ---------- Admin cost sharing: list/stats/detail/review/search ----------
      const csList = await api("/api/admin/cost-sharing?limit=50", {}, adm.cookie);
      const csStats = csList.json && csList.json.stats;
      check("admin cost-sharing list 200", csList.status === 200, "status " + csList.status);
      check("admin cost-sharing stats.total is number (was dash bug)", csStats && typeof csStats.total === "number", "total=" + (csStats && csStats.total));
      check("admin cost-sharing stats.submitted is number (was dash bug)", csStats && typeof csStats.submitted === "number", "submitted=" + (csStats && csStats.submitted));
      const csRow = csList.json && csList.json.forms && csList.json.forms.find((f) => f.id === formId);
      check("admin cost-sharing list row includes fullName/studentId/department", csRow && csRow.fullName && csRow.studentId && csRow.department, csRow && (csRow.fullName + " / " + csRow.studentId + " / " + csRow.department));
      if (csTracking) {
        const csSearch = await api("/api/admin/cost-sharing?q=" + encodeURIComponent(csTracking) + "&limit=50", {}, adm.cookie);
        check("admin cost-sharing search by tracking (q) finds form", !!(csSearch.json && csSearch.json.forms && csSearch.json.forms.find((f) => f.id === formId)));
      }
      const csDetail = await api("/api/admin/cost-sharing/" + formId, {}, adm.cookie);
      check("admin cost-sharing detail 200 with reviews", csDetail.status === 200 && csDetail.json && csDetail.json.form && Array.isArray(csDetail.json.reviews), "status " + csDetail.status);
      const csReview = await api("/api/admin/cost-sharing/" + formId + "/review", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "approve", note: "Looks complete" }) }, adm.cookie);
      check("admin review approve submitted form (200, approved) [was submitted-gate bug]", csReview.status === 200 && csReview.json && csReview.json.form && csReview.json.form.status === "approved", "status " + csReview.status + " " + (csReview.json && csReview.json.form && csReview.json.form.status) + " " + (csReview.json && csReview.json.error && csReview.json.error.message));
    }
  }
} catch (e) {
  check("unexpected exception", false, e.message);
}

console.log("\nSUMMARY: " + results.filter(Boolean).length + "/" + results.length + " passed");
process.exit(results.every(Boolean) ? 0 : 1);