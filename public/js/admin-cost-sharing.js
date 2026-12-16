/* JU-SmartID — admin cost sharing management (Phase 2).
   GET /api/admin/cost-sharing — list forms with filters
   GET /api/admin/cost-sharing/[id] — detail
   POST /api/admin/cost-sharing/[id]/review — approve / reject / request_correction
*/
(function () {
  "use strict";

  function $(id) { return document.getElementById(id); }
  function text(id, value) { $(id).textContent = value == null || value === "" ? "—" : String(value); }

  function showError(id, msg) { var b = $(id); b.textContent = msg; b.hidden = false; }
  function hide(id) { $(id).hidden = true; }

  function statusClass(status) {
    var done = ["approved", "completed", "active"].indexOf(status) >= 0;
    var bad = ["rejected", "inactive"].indexOf(status) >= 0;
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
    $("admin-cs-body").hidden = false;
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
    var data = await api("/api/admin/cost-sharing");
    text("stat-total", data.stats && data.stats.totalForms != null ? data.stats.totalForms : "–");
    text("stat-draft", data.stats && data.stats.draftForms != null ? data.stats.draftForms : "–");
    text("stat-submitted", data.stats && data.stats.submittedForms != null ? data.stats.submittedForms : "–");
    text("stat-under-review", data.stats && data.stats.underReviewForms != null ? data.stats.underReviewForms : "–");
    text("stat-approved", data.stats && data.stats.approvedForms != null ? data.stats.approvedForms : "–");
    text("stat-rejected", data.stats && data.stats.rejectedForms != null ? data.stats.rejectedForms : "–");
    return data;
  }

  async function loadList() {
    var params = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
    var q = $("q").value.trim(), st = $("status").value;
    if (q) params.set("q", q);
    if (st) params.set("status", st);
    var data = await api("/api/admin/cost-sharing?" + params.toString());
    total = data.total;
    var tbody = $("list-rows");
    tbody.textContent = "";
    $("list-empty").hidden = data.forms.length !== 0;
    $("list-box").hidden = data.forms.length === 0;
    $("page-label").textContent = "Page " + (Math.floor(offset / PAGE) + 1) + " of " + Math.max(1, Math.ceil(total / PAGE)) + " (" + total + " total)";
    $("prev-btn").disabled = offset <= 0;
    $("next-btn").disabled = offset + PAGE >= total;

    data.forms.forEach(function (f) {
      var tr = document.createElement("tr");
      tr.appendChild(td(f.trackingNumber));
      var tdStu = document.createElement("td");
      tdStu.textContent = (f.fullName ? f.fullName + " (" + f.studentId + ")" : "—");
      tr.appendChild(tdStu);
      tr.appendChild(td(f.department || null));
      tr.appendChild(badgeText(f.status));
      tr.appendChild(td(f.submittedAt || null));
      var tdA = document.createElement("td");
      var a = document.createElement("a");
      a.textContent = "View";
      a.href = "#";
      a.style.color = "var(--ju-science-blue)";
      a.style.textDecoration = "underline";
      a.onclick = function (e) { e.preventDefault(); openDetail(f.id); };
      tdA.appendChild(a);
      tr.appendChild(tdA);
      tbody.appendChild(tr);
    });
  }

  async function openDetail(id) {
    hide("page-alert"); hide("page-success");
    try {
      var data = await api("/api/admin/cost-sharing/" + encodeURIComponent(id));
      var f = data.form;
      text("detail-tracking", f.trackingNumber);
      text("detail-student", f.fullName || "—");
      text("detail-student-id", f.studentId || "—");
      text("detail-department", f.department || "—");
      text("detail-year", f.academicYear || "—");
      text("detail-email", f.universityEmail || "—");
      text("detail-status", f.status);
      text("detail-created", f.createdAt || null);

      var tbody = $("reviews-rows");
      tbody.textContent = "";
      (data.reviews || []).forEach(function (r) {
        var tr = document.createElement("tr");
        tr.appendChild(td(String(r.action).replace(/_/g, " ")));
        tr.appendChild(td(r.reviewerName || "—"));
        tr.appendChild(td(r.note || null));
        tr.appendChild(td(r.createdAt || null));
        tbody.appendChild(tr);
      });

      // Only allow review on forms that can be transitioned
      var reviewBtn = $("review-btn");
      var reviewAction = $("review-action");
      var reviewNote = $("review-note");
      var canReview = ["submitted", "under_review", "requires_correction"].indexOf(f.status) >= 0;
      reviewBtn.style.display = canReview ? "inline-block" : "none";
      reviewAction.style.display = canReview ? "block" : "none";
      reviewNote.style.display = canReview ? "block" : "none";

      reviewBtn.onclick = async function () {
        hide("page-alert"); hide("page-success");
        reviewBtn.disabled = true;
        try {
          var action = reviewAction.value;
          var note = reviewNote.value.trim();
          if (!note) { reviewNote.focus(); return; }
          await api("/api/admin/cost-sharing/" + encodeURIComponent(window.__currentDetailId) + "/review", {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ action: action, note: note }),
          });
          var ok = $("page-success");
          ok.textContent = "Cost sharing form " + action.replace(/_/g, " ") + ".";
          ok.hidden = false;
          await loadStats();
          await loadList();
          await openDetail(window.__currentDetailId);
        } catch (err) { showError("page-alert", err.message); } finally { reviewBtn.disabled = false; }
      };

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

    $("cs-back-btn").addEventListener("click", function () { showList(); });

    var _openDetail = openDetail;
    openDetail = async function (id) {
      window.__currentDetailId = id;
      return _openDetail(id);
    };
  });
})();
