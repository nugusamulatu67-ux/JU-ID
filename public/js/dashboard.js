/* JU-SmartID — student dashboard (Phase 4).
   Data comes from GET /api/student/dashboard; edits go to PATCH /api/student/profile.
   Both require the student session cookie set at login. */
(function () {
  "use strict";

  function $(id) { return document.getElementById(id); }
  function text(id, value) { $(id).textContent = value == null || value === "" ? "—" : String(value); }

  function showError(box, message) { box.textContent = message; box.hidden = false; }
  function hide(box) { box.hidden = true; box.textContent = ""; }

  function render(data) {
    var p = data.profile;
    $("who-name").textContent = p.fullName;
    text("greet-name", p.fullName.split(" ")[0]);
    text("p-name", p.fullName);
    text("p-student-id", p.studentId);
    text("p-email", p.email);
    text("p-department", p.department);
    text("p-year", p.academicYear);
    text("p-status", p.status);

    var img = $("p-photo");
    if (p.profilePhotoUrl) { img.src = p.profilePhotoUrl; img.hidden = false; } else { img.hidden = true; }

    $("f-fullname").value = p.fullName;
    $("f-photo").value = p.profilePhotoUrl || "";

    text("stat-requests-total", data.requests.total);
    text("stat-requests-active", data.requests.active + " active");
    if (data.requests.total === 0) text("stat-requests-active", "No requests yet");

    if (!data.identityVerification) {
      text("stat-identity", "Not verified yet");
      text("stat-identity-note", "Complete Phase 5 verification before submitting a request.");
    } else {
      var iv = data.identityVerification;
      text("stat-identity", iv.status === "verified" ? "Verified" : iv.status);
      text("stat-identity-note", iv.verifiedAt ? "Verified at " + iv.verifiedAt : "Last attempt " + iv.createdAt);
    }

    if (!data.activeDigitalId) {
      text("stat-digital", "No active digital ID");
      text("stat-digital-note", "Issued automatically when a replacement completes.");
    } else {
      text("stat-digital", data.activeDigitalId.publicId);
      text("stat-digital-note", "Status: " + data.activeDigitalId.status);
    }

    text("stat-payments", data.paymentsPending + " payment(s) under review");
    text("stat-notifications", data.notificationsPending + " pending notification(s)");

    $("dash-loading").hidden = true;
    $("dash-body").hidden = false;
  }

  async function load() {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    try {
      var res = await fetch("/api/student/dashboard", { headers: { Accept: "application/json" } });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Could not load the dashboard.");
      render(data);
    } catch (err) {
      $("dash-loading").hidden = true;
      showError($("dash-alert"), err.message || "Could not load the dashboard.");
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    load();
    $("edit-form").addEventListener("submit", async function (event) {
      event.preventDefault();
      hide($("edit-alert")); hide($("edit-success"));
      var btn = $("edit-submit");
      btn.disabled = true; btn.textContent = "Saving…";
      try {
        var res = await fetch("/api/student/profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            fullName: $("f-fullname").value.trim(),
            profilePhotoUrl: $("f-photo").value.trim() || null,
          }),
        });
        var data = await res.json().catch(function () { return null; });
        if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Could not save your profile.");
        $("edit-success").hidden = false;
        var dashRes = await fetch("/api/student/dashboard", { headers: { Accept: "application/json" } });
        var dash = await dashRes.json();
        if (dash.ok) render(dash);
      } catch (err) {
        showError($("edit-alert"), err.message || "Could not save your profile.");
      } finally {
        btn.disabled = false; btn.textContent = "Save changes";
      }
    });
  });
})();
