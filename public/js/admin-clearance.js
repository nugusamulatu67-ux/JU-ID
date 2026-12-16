/* JU-SmartID — admin clearance management (Phase 2).
   GET /api/admin/clearance — list requests with filters
   GET /api/admin/clearance/[id] — detail
   POST /api/admin/clearance/[id]/transition — admin override
*/
(function () {
  "use strict";

  function $(id) { return document.getElementById(id); }
  function text(id, value) { $(id).textContent = value == null || value === "" ? "—" : String(value); }

  function showError(id, msg) { var b = $(id); b.textContent = msg; b.hidden = false; }
  function hide(id) { $(id).hidden = true; }

  function statusClass(status) {
    var done = ["fully_approved", "completed", "active"].indexOf(status) >= 0;
    var bad = ["rejected", "expired", "used", "inactive"].indexOf(status) >= 0;
    return "badge " + (done ? "done" : bad ? "" : "next");
  }

  async function api(path, opts) {
    var res = await fetch(path, Object.assign({ headers: { Accept: "application/json" } }, opts || {}));
    var data = await res.json().catch(function () { return null; });
    if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Request failed (" + res.status + ").");
    return data;
  }

  var offset = 0, total = 0, PAGE = 20;
  var detailMode = false;

  function td(value) { var c = document.createElement("td"); c.textContent = value == null || value === "" ? "—" : String(value); return c; }

  function badgeText(status) {
    var s = document.createElement("span");
    s.textContent = String(status).replace(/_/g, " ");
    s.className = statusClass(status);
    return s;
  }

  function showList() {
    $("admin-clearance-body").hidden = false;
    $("list-section").hidden = false;
    $("detail-section").hidden = true;
    detailMode = false;
  }

  function showDetail() {
    $("list-section").hidden = true;
    $("detail-section").hidden = false;
    detailMode = true;
  }

  async function loadStats() {
    var data = await api("/api/admin/clearance");
    text("stat-total", data.stats && data.stats.totalRequests != null ? data.stats.totalRequests : "–");
    text("stat-draft", data.stats && data.stats.draftRequests != null ? data.stats.draftRequests : "–");
    text("stat-submitted", data.stats && data.stats.submittedRequests != null ? data.stats.submittedRequests : "–");
    text("stat-fully-approved", data.stats && data.stats.fullyApprovedRequests != null ? data.stats.fullyApprovedRequests : "–");
    text("stat-rejected", data.stats && data.stats.rejectedRequests != null ? data.stats.rejectedRequests : "–");
    text("stat-used", data.stats && data.stats.usedRequests != null ? data.stats.usedRequests : "–");
    return data;
  }

  async function loadList() {
    var params = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
    var q = $("q").value.trim(), st = $("status").value;
    if (q) params.set("q", q);
    if (st) params.set("status", st);
    var data = await api("/api/admin/clearance?" + params.toString());
    total = data.total;
    var tbody = $("list-rows");
    tbody.textContent = "";
    $("list-empty").hidden = data.requests.length !== 0;
    $("list-box").hidden = data.requests.length === 0;
    $("page-label").textContent = "Page " + (Math.floor(offset / PAGE) + 1) + " of " + Math.max(1, Math.ceil(total / PAGE)) + " (" + total + " total)";
    $("prev-btn").disabled = offset <= 0;
    $("next-btn").disabled = offset + PAGE >= total;

    data.requests.forEach(function (r) {
      var tr = document.createElement("tr");
      tr.appendChild(td(r.trackingNumber));
      var tdStu = document.createElement("td");
      tdStu.textContent = (r.student && r.student.fullName ? r.student.fullName + " (" + r.student.studentId + ")" : "—");
      tr.appendChild(tdStu);
      tr.appendChild(td(r.studentDepartment || null));
      tr.appendChild(badgeText(r.status));
      tr.appendChild(td(r.departureDate || null));
      tr.appendChild(td(r.createdAt || null));
      var tdA = document.createElement("td");
      var a = document.createElement("a");
      a.textContent = "View";
      a.href = "#";
      a.style.color = "var(--ju-science-blue)";
      a.style.textDecoration = "underline";
      a.onclick = function (e) { e.preventDefault(); openDetail(r.id); };
      tdA.appendChild(a);
      tr.appendChild(tdA);
      tbody.appendChild(tr);
    });
  }

  async function openDetail(id) {
    hide("page-alert"); hide("page-success");
    try {
      var data = await api("/api/admin/clearance/" + encodeURIComponent(id));
      var r = data.request;
      text("detail-tracking", r.trackingNumber);
      text("detail-student", (r.student && r.student.fullName) || "—");
      text("detail-student-id", (r.student && r.student.studentId) || "—");
      text("detail-department", (r.student && r.student.department) || "—");
      text("detail-year", (r.student && r.student.academicYear) || "—");
      text("detail-departure", r.departureDate || null);
      text("detail-return", r.returnDate || null);
      text("detail-reason", r.reason || null);
      text("detail-status", r.status);
      text("detail-created", r.createdAt || null);

      var tbody = $("detail-approvals-rows");
      tbody.textContent = "";
      (r.approvals || []).forEach(function (a) {
        var tr = document.createElement("tr");
        tr.appendChild(td(a.departmentDisplayName || null));
        tr.appendChild(badgeText(a.status || "pending"));
        tr.appendChild(td(a.officerName || null));
        tr.appendChild(td(a.remarks || null));
        tr.appendChild(td(a.reviewedAt || null));
        tbody.appendChild(tr);
      });

      showDetail();
    } catch (err) { showError("page-alert", err.message); }
  }

  document.addEventListener("DOMContentLoaded", async function () {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    $("who-name").textContent = actor.fullName;

    try {
      await loadStats();
      await loadList();
    } catch (err) { showError("page-alert", err.message); }

    $("filter-form").addEventListener("submit", function (e) {
      e.preventDefault(); offset = 0;
      loadList().catch(function (err) { showError("page-alert", err.message); });
    });
    $("prev-btn").addEventListener("click", function () { offset = Math.max(0, offset - PAGE); loadList(); });
    $("next-btn").addEventListener("click", function () { offset += PAGE; loadList(); });

    $("back-btn").addEventListener("click", function () { showList(); });

    $("transition-btn").addEventListener("click", async function () {
      var id = null;
      // find id from last opened detail - store in closure via re-fetch not ideal; use data attribute
      hide("page-alert"); hide("page-success");
      var btn = $("transition-btn");
      btn.disabled = true;
      try {
        var toStatus = $("to-status").value;
        var note = $("transition-note").value.trim() || null;
        var adminNote = $("admin-note").value.trim() || null;
        // Re-fetch to get current id (stored globally)
        if (!window.__currentDetailId) throw new Error("No request selected.");
        await api("/api/admin/clearance/" + encodeURIComponent(window.__currentDetailId) + "/transition", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ toStatus: toStatus, note: note, adminNote: adminNote }),
        });
        var ok = $("page-success");
        ok.textContent = "Clearance status transitioned to " + toStatus.replace(/_/g, " ") + ".";
        ok.hidden = false;
        await loadStats();
        await loadList();
        await openDetail(window.__currentDetailId);
      } catch (err) { showError("page-alert", err.message); } finally { btn.disabled = false; }
    });

    // Patch openDetail to store id globally
    var _openDetail = openDetail;
    openDetail = async function (id) {
      window.__currentDetailId = id;
      return _openDetail(id);
    };
  });
})();
