/* JU-SmartID — admin dashboard: live stats, request list, student management (Phase 7). */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var PAGE = 10;
  var reqOffset = 0, stuOffset = 0, didOffset = 0, lapOffset = 0;
  var reqTotal = 0, stuTotal = 0, didTotal = 0, lapTotal = 0;
  var SECTIONS = ["students", "requests", "digital-ids", "laptops", "notifications"];
  var sectionLoaded = { students: false, requests: false, "digital-ids": false, laptops: false, notifications: false };

  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function badge(status) {
    var done = ["completed", "payment_confirmed", "approved", "active", "sent"].indexOf(status) >= 0;
    var bad = ["rejected", "suspended", "inactive", "deactivated", "expired"].indexOf(status) >= 0;
    return el("span", String(status).replace(/_/g, " "), "badge " + (done ? "done" : bad ? "" : "next"));
  }
  function showError(id, msg) { var b = $(id); b.textContent = msg; b.hidden = false; }
  function hide(id) { $(id).hidden = true; }
  function show(id) { $(id).hidden = false; }

  function setView(section) {
    document.querySelectorAll("#admin-body section[data-section]").forEach(function (p) { p.hidden = true; });
    if (section === "all") {
      document.querySelectorAll("#admin-body section[data-section]").forEach(function (p) { p.hidden = false; });
    } else if (section !== "none") {
      var panel = document.querySelector("#admin-body section[data-section=\"" + section + "\"]");
      if (panel) panel.hidden = false;
    }
    document.querySelectorAll("#view-controls button").forEach(function (b) {
      b.className = "btn " + (b.dataset.section === section ? "" : "secondary ") + "small";
    });
    var hint = $("view-hint");
    if (hint) hint.textContent = section === "none"
      ? "All sections hidden — tap a button above to show one."
      : section === "all"
        ? "All sections visible."
        : "Showing only this section — tap “All sections” to see everything.";
    if (section === "all" || section === "none" || !section) return;
    if (!sectionLoaded[section]) {
      sectionLoaded[section] = true;
      var load = {
        students: loadStudents,
        requests: loadRequests,
        "digital-ids": loadDigitalIds,
        laptops: loadLaptops,
        notifications: loadNotifications,
      }[section];
      if (load) load().catch(function (err) { showError("page-alert", err.message); });
    }
  }
  function pageLabel(offset, total) {
    var page = Math.floor(offset / PAGE) + 1;
    var pages = Math.max(1, Math.ceil(total / PAGE));
    return "Page " + page + " of " + pages + " (" + total + " total)";
  }
  function populateSelect(id, values, allLabel) {
    var sel = $(id);
    if (!sel) return;
    var current = sel.value;
    sel.textContent = "";
    var all = el("option", allLabel); all.value = ""; sel.appendChild(all);
    (values || []).forEach(function (v) {
      var o = el("option", v); o.value = v; sel.appendChild(o);
    });
    sel.value = current;
  }
  async function api(path, opts) {
    var res = await fetch(path, Object.assign({ headers: { Accept: "application/json" } }, opts || {}));
    var data = await res.json().catch(function () { return null; });
    if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Request failed (" + res.status + ").");
    return data;
  }

  async function loadStats() {
    var data = await api("/api/admin/dashboard");
    var s = data.stats;
    $("stat-total-students").textContent = s.totalStudents;
    $("stat-total-requests").textContent = s.totalRequests;
    $("stat-pending-requests").textContent = s.pendingRequests;
    $("stat-pending-payments").textContent = s.pendingPaymentVerifications;
    $("stat-approved").textContent = s.approvedRequests;
    $("stat-completed").textContent = s.completedReplacements;
    $("stat-rejected").textContent = s.rejectedRequests;
    if ($("stat-digital-ids")) $("stat-digital-ids").textContent = s.activeDigitalIds != null ? s.activeDigitalIds : "–";
    if ($("stat-digital-total")) $("stat-digital-total").textContent = s.totalDigitalIds != null ? s.totalDigitalIds : "–";
  }

  async function loadRequests() {
    var params = new URLSearchParams({ limit: String(PAGE), offset: String(reqOffset) });
    var q = $("req-q").value.trim(), st = $("req-status").value, rs = $("req-reason").value;
    var dep = $("req-department") ? $("req-department").value : "";
    var yr = $("req-year") ? $("req-year").value : "";
    if (q) params.set("q", q);
    if (st) params.set("status", st);
    if (rs) params.set("reason", rs);
    if (dep) params.set("department", dep);
    if (yr) params.set("year", yr);
    var data = await api("/api/admin/requests?" + params.toString());
    populateSelect("req-department", data.departments, "All departments");
    populateSelect("req-year", data.years, "All years");
    reqTotal = data.total;
    var tbody = $("requests-rows");
    tbody.textContent = "";
    $("requests-box").hidden = data.requests.length === 0;
    $("requests-empty").hidden = data.requests.length !== 0;
    $("req-page-label").textContent = pageLabel(reqOffset, reqTotal);
    $("req-prev").disabled = reqOffset <= 0;
    $("req-next").disabled = reqOffset + PAGE >= reqTotal;
    data.requests.forEach(function (r) {
      var tr = el("tr");
      tr.appendChild(el("td", r.trackingNumber, "mono"));
      var tdStu = el("td"); tdStu.textContent = r.student.fullName + " (" + r.student.studentId + ")";
      tr.appendChild(tdStu);
      tr.appendChild(el("td", r.reason));
      var tdSt = el("td"); tdSt.appendChild(badge(r.status)); tr.appendChild(tdSt);
      tr.appendChild(el("td", r.paymentStatus ? r.paymentStatus.replace(/_/g, " ") : "—"));
      tr.appendChild(el("td", r.createdAt));
      var tdA = el("td");
      var a = el("a", "Review");
      a.href = "/admin-request.html?id=" + r.id;
      tdA.appendChild(a); tr.appendChild(tdA);
      tbody.appendChild(tr);
    });
  }

  async function loadStudents() {
    var params = new URLSearchParams({ limit: String(PAGE), offset: String(stuOffset) });
    var q = $("stu-q").value.trim(), dep = $("stu-department").value, st = $("stu-status").value;
    var yr = $("stu-year") ? $("stu-year").value : "";
    if (q) params.set("q", q);
    if (dep) params.set("department", dep);
    if (yr) params.set("year", yr);
    if (st) params.set("status", st);
    var data = await api("/api/admin/students?" + params.toString());
    stuTotal = data.total;

    populateSelect("stu-department", data.departments, "All departments");
    populateSelect("stu-year", data.years, "All years");

    var tbody = $("students-rows");
    tbody.textContent = "";
    $("students-box").hidden = data.students.length === 0;
    $("students-empty").hidden = data.students.length !== 0;
    $("stu-page-label").textContent = pageLabel(stuOffset, stuTotal);
    $("stu-prev").disabled = stuOffset <= 0;
    $("stu-next").disabled = stuOffset + PAGE >= stuTotal;

    data.students.forEach(function (s) {
      var tr = el("tr");
      tr.appendChild(el("td", s.studentId, "mono"));
      tr.appendChild(el("td", s.fullName));
      tr.appendChild(el("td", s.email));
      tr.appendChild(el("td", s.department));
      tr.appendChild(el("td", s.academicYear));
      var tdSt = el("td"); tdSt.appendChild(badge(s.status)); tr.appendChild(tdSt);
      var tdA = el("td");
      var wrap = el("div", null, "row-actions");
      if (s.status === "active") {
        wrap.appendChild(actionBtn("Suspend", async function () { await setStatus(s.id, "suspended"); }));
        wrap.appendChild(actionBtn("Deactivate", async function () { await setStatus(s.id, "inactive"); }));
      } else {
        wrap.appendChild(actionBtn("Reactivate", async function () { await setStatus(s.id, "active"); }));
      }
      tdA.appendChild(wrap); tr.appendChild(tdA);
      tbody.appendChild(tr);
    });
  }

  function actionBtn(label, fn) {
    var b = el("button", label, "btn small secondary");
    b.type = "button";
    b.addEventListener("click", async function () {
      b.disabled = true;
      try { await fn(); } catch (e) { showError("stu-alert", e.message); }
      b.disabled = false;
    });
    return b;
  }

  async function setStatus(id, status) {
    hide("stu-alert");
    await api("/api/admin/students/" + encodeURIComponent(id), {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ status: status }),
    });
    var ok = $("page-success");
    ok.textContent = "Student account set to " + status + ".";
    ok.hidden = false;
    await loadStudents();
    await loadStats();
  }

  function didSelectedIds() {
    var ids = [];
    var boxes = document.querySelectorAll("#did-rows input.did-check:checked");
    for (var i = 0; i < boxes.length; i++) ids.push(Number(boxes[i].value));
    return ids;
  }
  function didUpdateCount() {
    var n = didSelectedIds().length;
    $("did-selected-count").textContent = n + " selected";
    $("did-bulk-btn").disabled = n === 0;
  }

  async function loadDigitalIds() {
    if (!$("did-rows")) return;
    var params = new URLSearchParams({ limit: String(PAGE), offset: String(didOffset) });
    var q = $("did-q").value.trim(), st = $("did-status").value;
    var dep = $("did-department").value, yr = $("did-year").value;
    if (q) params.set("q", q);
    if (st) params.set("status", st);
    if (dep) params.set("department", dep);
    if (yr) params.set("year", yr);
    var data = await api("/api/admin/digital-ids?" + params.toString());
    didTotal = data.total;
    populateSelect("did-department", data.departments, "All departments");
    populateSelect("did-year", data.years, "All years");

    var tbody = $("did-rows");
    tbody.textContent = "";
    $("did-box").hidden = data.digitalIds.length === 0;
    $("did-empty").hidden = data.digitalIds.length !== 0;
    $("did-page-label").textContent = pageLabel(didOffset, didTotal);
    $("did-prev").disabled = didOffset <= 0;
    $("did-next").disabled = didOffset + PAGE >= didTotal;
    $("did-select-all").checked = false;

    data.digitalIds.forEach(function (d) {
      var tr = el("tr");
      var tdCheck = el("td");
      var cb = el("input");
      cb.type = "checkbox"; cb.className = "did-check"; cb.value = String(d.id);
      cb.setAttribute("aria-label", "Select digital ID " + d.publicId);
      if (d.status !== "active") cb.disabled = true;
      cb.addEventListener("change", didUpdateCount);
      tdCheck.appendChild(cb); tr.appendChild(tdCheck);
      tr.appendChild(el("td", d.publicId, "mono"));
      var tdStu = el("td");
      tdStu.textContent = d.student.fullName + " (" + d.student.studentId + ")";
      tr.appendChild(tdStu);
      tr.appendChild(el("td", d.student.department));
      tr.appendChild(el("td", d.student.academicYear));
      var tdSt = el("td"); tdSt.appendChild(badge(d.status)); tr.appendChild(tdSt);
      var tdAp = el("td"); tdAp.appendChild(el("span", d.appearanceEnabled ? "Shown" : "Hidden", "badge " + (d.appearanceEnabled ? "done" : "next"))); tr.appendChild(tdAp);
      tr.appendChild(el("td", d.issuedAt));
      tr.appendChild(el("td", d.expiresAt || "—"));
      var tdVer = el("td", String(d.verificationCount || 0) + (d.lastVerifiedAt ? " · last " + d.lastVerifiedAt : ""));
      tdVer.title = "Successful public verifications of this card";
      tr.appendChild(tdVer);
      var tdAc = el("td");
      var wrap = el("div", null, "row-actions");
      wrap.appendChild(el("button", d.appearanceEnabled ? "Hide" : "Show", "btn secondary small"));
      wrap.lastChild.addEventListener("click", async function () {
        var btn = this;
        btn.disabled = true;
        hide("did-alert");
        try {
          var data = await api("/api/admin/digital-ids/" + d.id + "/appearance", {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ enabled: !d.appearanceEnabled }),
          });
          var ok = $("page-success");
          ok.textContent = "Digital ID " + data.digitalId.publicId + " is now " + (data.digitalId.appearanceEnabled ? "shown" : "hidden") + " to its student.";
          ok.hidden = false;
          await loadDigitalIds();
          await loadStats();
        } catch (err) {
          showError("did-alert", err.message);
        } finally {
          btn.disabled = false;
        }
      });
      wrap.appendChild(el("button", "Delete", "btn danger small"));
      wrap.lastChild.addEventListener("click", async function () {
        if (!window.confirm("Delete digital ID " + d.publicId + "? This cannot be undone and the student will be notified.")) return;
        var btn = this;
        btn.disabled = true;
        hide("did-alert");
        try {
          await api("/api/admin/digital-ids/" + d.id, { method: "DELETE", headers: { Accept: "application/json" } });
          var ok = $("page-success");
          ok.textContent = "Digital ID " + d.publicId + " deleted.";
          ok.hidden = false;
          await loadDigitalIds();
          await loadStats();
          didUpdateCount();
        } catch (err) {
          showError("did-alert", err.message);
        } finally {
          btn.disabled = false;
        }
      });
      tdAc.appendChild(wrap); tr.appendChild(tdAc);
      tbody.appendChild(tr);
    });
    didUpdateCount();
  }

  async function loadLaptops() {
    if (!$("lap-rows")) return;
    var params = new URLSearchParams({ limit: String(PAGE), offset: String(lapOffset) });
    var q = $("lap-q").value.trim(), st = $("lap-status").value;
    if (q) params.set("q", q);
    if (st) params.set("status", st);
    var data = await api("/api/admin/laptop-registrations?" + params.toString());
    lapTotal = data.total;

    var tbody = $("lap-rows");
    tbody.textContent = "";
    $("lap-box").hidden = data.laptops.length === 0;
    $("lap-empty").hidden = data.laptops.length !== 0;
    $("lap-page-label").textContent = pageLabel(lapOffset, lapTotal);
    $("lap-prev").disabled = lapOffset <= 0;
    $("lap-next").disabled = lapOffset + PAGE >= lapTotal;

    data.laptops.forEach(function (l) {
      var tr = el("tr");
      tr.appendChild(el("td", l.serialNumber, "mono"));
      tr.appendChild(el("td", l.brand));
      tr.appendChild(el("td", l.model));
      var tdOwner = el("td");
      tdOwner.textContent = l.student.fullName + " (" + l.student.studentId + ")";
      tr.appendChild(tdOwner);
      tr.appendChild(el("td", l.student.department));
      var tdSt = el("td"); tdSt.appendChild(badge(l.status)); tr.appendChild(tdSt);
      tr.appendChild(el("td", l.createdAt ? l.createdAt.slice(0, 10) : "—"));
      var tdA = el("td");
      var wrap = el("div", null, "row-actions");
      if (l.status === "approved") {
        wrap.appendChild(actionBtn("Deactivate", async function () {
          if (!window.confirm("Deactivate laptop " + l.serialNumber + "? It will no longer pass public verification.")) return;
          await api("/api/admin/laptop-registrations/" + encodeURIComponent(l.id) + "/deactivate", { method: "POST" });
          await loadLaptops();
          await loadStats();
        }));
      } else {
        wrap.appendChild(el("span", "—"));
      }
      tdA.appendChild(wrap); tr.appendChild(tdA);
      tbody.appendChild(tr);
    });
  }

  async function loadNotifications() {
    if (!$("notif-rows")) return;
    var data = await api("/api/admin/notifications?limit=20");
    $("notif-pending").textContent = data.pendingCount;
    $("notif-failed").textContent = data.failedCount;
    var tbody = $("notif-rows");
    tbody.textContent = "";
    $("notif-box").hidden = data.notifications.length === 0;
    $("notif-empty").hidden = data.notifications.length !== 0;
    data.notifications.forEach(function (n) {
      var tr = el("tr");
      tr.appendChild(el("td", n.recipientName ? n.recipientName + " (" + n.recipientEmail + ")" : (n.recipientEmail || "—")));
      tr.appendChild(el("td", n.title));
      tr.appendChild(el("td", n.type.replace(/_/g, " ")));
      var tdSt = el("td"); tdSt.appendChild(badge(n.status === "sent" ? "sent" : n.status)); tr.appendChild(tdSt);
      tr.appendChild(el("td", n.createdAt));
      var tdA = el("td");
      if (n.status === "failed") {
        var b = actionBtn("Requeue", async function () {
          hide("notif-alert");
          await api("/api/admin/notifications/" + encodeURIComponent(n.id) + "/requeue", { method: "POST" });
          await loadNotifications();
        });
        tdA.appendChild(b);
      } else {
        tdA.appendChild(el("span", "—"));
      }
      tr.appendChild(tdA);
      tbody.appendChild(tr);
    });
  }

  document.addEventListener("DOMContentLoaded", async function () {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    $("who-name").textContent = actor.fullName;
    try {
      await loadStats();
      $("admin-loading").hidden = true;
      $("admin-body").hidden = false;
      setView("none");
    } catch (err) {
      $("admin-loading").hidden = true;
      showError("page-alert", err.message);
    }

    document.querySelectorAll("#view-controls button").forEach(function (b) {
      b.addEventListener("click", function () { setView(this.dataset.section); });
    });

    $("req-filter-form").addEventListener("submit", function (e) {
      e.preventDefault(); reqOffset = 0;
      loadRequests().catch(function (err) { showError("page-alert", err.message); });
    });
    $("stu-filter-form").addEventListener("submit", function (e) {
      e.preventDefault(); stuOffset = 0;
      loadStudents().catch(function (err) { showError("page-alert", err.message); });
    });
    $("req-prev").addEventListener("click", function () { reqOffset = Math.max(0, reqOffset - PAGE); loadRequests(); });
    $("req-next").addEventListener("click", function () { reqOffset += PAGE; loadRequests(); });
    $("stu-prev").addEventListener("click", function () { stuOffset = Math.max(0, stuOffset - PAGE); loadStudents(); });
    $("stu-next").addEventListener("click", function () { stuOffset += PAGE; loadStudents(); });
    if ($("did-filter-form")) {
      $("did-filter-form").addEventListener("submit", function (e) {
        e.preventDefault(); didOffset = 0;
        loadDigitalIds().catch(function (err) { showError("did-alert", err.message); });
      });
      $("did-prev").addEventListener("click", function () { didOffset = Math.max(0, didOffset - PAGE); loadDigitalIds(); });
      $("did-next").addEventListener("click", function () { didOffset += PAGE; loadDigitalIds(); });
      $("did-select-all").addEventListener("change", function () {
        var on = this.checked;
        var boxes = document.querySelectorAll("#did-rows input.did-check:not(:disabled)");
        for (var i = 0; i < boxes.length; i++) boxes[i].checked = on;
        didUpdateCount();
      });
      $("did-bulk-btn").addEventListener("click", async function () {
        var ids = didSelectedIds();
        if (ids.length === 0) return;
        if (!window.confirm("Deactivate " + ids.length + " digital ID(s)? Their QR codes stop verifying immediately and the students are notified.")) return;
        var btn = this;
        btn.disabled = true;
        hide("did-alert");
        try {
          var data = await api("/api/admin/digital-ids/deactivate", {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ ids: ids }),
          });
          var ok = $("page-success");
          ok.textContent = "Deactivated " + data.deactivatedCount + " digital ID(s)." + (data.skippedCount ? " " + data.skippedCount + " skipped (not found or no longer active)." : "");
          ok.hidden = false;
          await loadDigitalIds();
          await loadStats();
        } catch (err) {
          showError("did-alert", err.message);
        } finally {
          btn.disabled = false;
          didUpdateCount();
        }
      });
    }
    if ($("lap-filter-form")) {
      $("lap-filter-form").addEventListener("submit", function (e) {
        e.preventDefault(); lapOffset = 0;
        loadLaptops().catch(function (err) { showError("lap-alert", err.message); });
      });
      $("lap-prev").addEventListener("click", function () { lapOffset = Math.max(0, lapOffset - PAGE); loadLaptops(); });
      $("lap-next").addEventListener("click", function () { lapOffset += PAGE; loadLaptops(); });
    }
    if ($("notif-refresh-btn")) {
      $("notif-refresh-btn").addEventListener("click", function () {
        loadNotifications().catch(function (err) { showError("notif-alert", err.message); });
      });
    }
    if ($("process-notif-btn")) {
      $("process-notif-btn").addEventListener("click", async function () {
        var btn = $("process-notif-btn");
        btn.disabled = true;
        hide("notif-alert");
        try {
          var data = await api("/api/notifications/process", {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ limit: 50 }),
          });
          var ok = $("page-success");
          ok.textContent = data.demoMode
            ? "Email delivery is not configured, so queued notifications remain pending until a provider key is set."
            : "Processed " + data.scanned + " notification(s): " + data.sent + " sent, " + data.failed + " failed.";
          ok.hidden = false;
          await loadNotifications();
        } catch (err) {
          showError("notif-alert", err.message);
        } finally {
          btn.disabled = false;
        }
      });
    }
  });
})();
