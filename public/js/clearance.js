/* JU-SmartID — student exit clearance (requires a student session).
   GET /api/student/clearance  → latest clearance + approvals (+ QR when ready)
   POST /api/student/clearance → submit a new clearance request */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var formSection = $("clearance-form-section");
  var statusBody = $("cf-status-body");
  var readySection = $("clearance-ready-section");
  var qrImg = $("cf-qr");

  function showError(box, message) { box.textContent = message; box.hidden = false; }
  function hide(box) { box.hidden = true; box.textContent = ""; }
  function text(id, value) { $(id).textContent = value == null || value === "" ? "—" : String(value); }

  function badgeFor(status) {
    var s = String(status || "").toLowerCase();
    var cls = s === "approved" ? "badge done" : s === "rejected" ? "badge" : "badge next";
    if (s === "rejected") cls = "badge";
    var el = document.createElement("span");
    el.className = cls;
    el.textContent = (status || "—").charAt(0).toUpperCase() + (status || "").slice(1).replace(/_/g, " ");
    return el;
  }

  function renderProfile(profile) {
    text("cf-name", profile.fullName);
    text("cf-student-id", profile.studentId);
    text("cf-department", profile.department);
    text("cf-year", profile.academicYear);
  }

  function renderClearance(clearance) {
    if (!clearance) {
      text("cf-tracking", "—");
      text("cf-status", "No clearance yet");
      text("cf-departure-show", "—");
      text("cf-return-show", "—");
      text("cf-created", "—");
      $("cf-approvals-rows").textContent = "";
      $("cf-approvals-table").hidden = true;
      $("cf-ready-note").textContent = "";
      readySection.hidden = true;
      formSection.hidden = false;
      return;
    }

    formSection.hidden = true;
    text("cf-tracking", clearance.trackingNumber);
    text("cf-status", clearance.status.charAt(0).toUpperCase() + clearance.status.slice(1).replace(/_/g, " "));
    text("cf-departure-show", clearance.departureDate);
    text("cf-return-show", clearance.returnDate);
    text("cf-created", clearance.createdAt);

    var rows = $("cf-approvals-rows");
    rows.textContent = "";
    var table = $("cf-approvals-table");
    if (clearance.approvals && clearance.approvals.length) {
      clearance.approvals.forEach(function (a) {
        var tr = document.createElement("tr");
        var office = document.createElement("td"); office.textContent = a.displayName;
        var statusCell = document.createElement("td"); statusCell.appendChild(badgeFor(a.status));
        var by = document.createElement("td"); by.textContent = a.officerName || "—";
        var remarks = document.createElement("td"); remarks.textContent = a.remarks || "—";
        var at = document.createElement("td"); at.textContent = a.reviewedAt || "—";
        tr.appendChild(office); tr.appendChild(statusCell); tr.appendChild(by); tr.appendChild(remarks); tr.appendChild(at);
        rows.appendChild(tr);
      });
      table.hidden = false;
    } else {
      table.hidden = true;
    }

    var allApproved = clearance.approvals && clearance.approvals.length > 0 &&
      clearance.approvals.every(function (a) { return a.status === "approved"; });
    var note = $("cf-ready-note");
    if (clearance.status === "fully_approved") {
      note.innerHTML = '<span class="badge done">All required offices have approved. Your clearance is ready.</span>';
      if (window.clearanceQrDataUrl) {
        qrImg.src = window.clearanceQrDataUrl;
        qrImg.hidden = false;
        text("cf-qr-public-id", clearance.qrPublicId || "—");
        var urlLink = $("cf-verify-url");
        urlLink.textContent = window.clearanceQrPayload || "/verify-clearance.html";
        urlLink.href = window.clearanceQrPayload || "/verify-clearance.html";
        readySection.hidden = false;
      }
    } else if (allApproved) {
      note.textContent = "All offices have approved — your clearance is ready.";
      readySection.hidden = false;
    } else {
      note.textContent = clearance.status === "rejected"
        ? "Your clearance was rejected. Contact the registrar's office."
        : "Waiting for office approvals. You will be notified when each office reviews your request.";
      readySection.hidden = true;
    }
  }

  async function load() {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    try {
      var profRes = await fetch("/api/student/profile", { headers: { Accept: "application/json" } });
      if (profRes.ok) {
        var prof = await profRes.json();
        if (prof.ok) renderProfile(prof.profile || prof);
      }
      var res = await fetch("/api/student/clearance", { headers: { Accept: "application/json" } });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Could not load your clearance.");
      window.clearanceQrDataUrl = data.qrDataUrl || null;
      window.clearanceQrPayload = data.qrPayload || null;
      renderClearance(data.clearance || null);
      $("cf-loading").hidden = true;
      statusBody.hidden = false;
    } catch (err) {
      $("cf-loading").hidden = true;
      showError($("cf-status-alert"), err.message || "Could not load your clearance.");
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    load();
    $("clearance-form").addEventListener("submit", async function (event) {
      event.preventDefault();
      var btn = $("cf-submit");
      var alertBox = $("clearance-alert");
      var successBox = $("clearance-success");
      hide(alertBox); hide(successBox);
      btn.disabled = true; btn.textContent = "Submitting…";
      try {
        var res = await fetch("/api/student/clearance", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            reason: $("cf-reason").value.trim(),
            departureDate: $("cf-departure").value,
            returnDate: $("cf-return").value || null,
          }),
        });
        var data = await res.json().catch(function () { return null; });
        if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Could not submit the clearance.");
        successBox.hidden = false;
        successBox.textContent = "Clearance request submitted (" + data.clearance.trackingNumber + "). It is now with the offices for approval.";
        $("clearance-form").reset();
        load();
      } catch (err) {
        showError(alertBox, err.message || "Could not submit the clearance.");
      } finally {
        btn.disabled = false; btn.textContent = "Submit Clearance Request";
      }
    });
  });
})();
