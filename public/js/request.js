/* JU-SmartID — replacement request form (Phase 6). */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var verified = false;

  function showError(id, message) { var b = $(id); b.textContent = message; b.hidden = false; }
  function hide(id) { $(id).hidden = true; }

  async function init() {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    $("f-student-id").value = actor.studentId;
    $("f-email").value = actor.email;
    try {
      var res = await fetch("/api/identity/status", { headers: { Accept: "application/json" } });
      var data = await res.json().catch(function () { return null; });
      verified = Boolean(data && data.isVerified);
    } catch (err) { verified = false; }
    if (verified) {
      $("identity-status").textContent = "Identity verified — you can submit a replacement request.";
    } else {
      $("identity-status").textContent = "Not verified yet. Complete the email OTP + liveness check first — a fresh verification is required for every replacement request.";
      $("identity-cta").hidden = false;
      $("submit-btn").disabled = true;
      $("submit-btn").textContent = "Verify identity first";
    }
    // Show existing active request, if any, so duplicates are obvious.
    try {
      var listRes = await fetch("/api/requests", { headers: { Accept: "application/json" } });
      var list = await listRes.json();
      if (list.ok) {
        var active = list.requests.find(function (r) { return r.status !== "completed" && r.status !== "rejected"; });
        if (active) {
          $("identity-status").textContent += " You already have an active request (" + active.trackingNumber + ", " + active.status + ").";
          $("submit-btn").disabled = true;
          $("submit-btn").textContent = "Active request exists";
        }
      }
    } catch (err) { /* list is advisory; the server still enforces uniqueness */ }
  }

  document.addEventListener("DOMContentLoaded", function () {
    init();
    $("request-form").addEventListener("submit", async function (event) {
      event.preventDefault();
      hide("form-alert");
      var btn = $("submit-btn");
      btn.disabled = true; btn.textContent = "Submitting…";
      try {
        var res = await fetch("/api/requests", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            reason: $("f-reason").value,
            description: $("f-description").value.trim(),
            contactPhone: $("f-phone").value.trim(),
            contactEmail: $("f-email").value.trim(),
          }),
        });
        var data = await res.json().catch(function () { return null; });
        if (!res.ok || !data || !data.ok) {
          throw new Error(data && data.error ? data.error.message : "Could not submit the request.");
        }
        $("success-tracking").textContent = data.request.trackingNumber;
        $("success-track-link").href = "/track.html?id=" + data.request.id;
        $("success-box").hidden = false;
        $("request-form").hidden = true;
      } catch (err) {
        showError("form-alert", err.message);
        btn.disabled = false; btn.textContent = "Submit replacement request";
      }
    });
  });
})();
