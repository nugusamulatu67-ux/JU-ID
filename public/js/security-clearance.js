/* JU-SmartID — security gate clearance verification (Phase 2).
   POST /api/security/clearance/verify — verify clearance tracking number at gate
*/
(function () {
  "use strict";

  function $(id) { return document.getElementById(id); }
  function text(id, value) { $(id).textContent = value == null || value === "" ? "—" : String(value); }

  function showError(id, msg) { var b = $(id); b.textContent = msg; b.hidden = false; }
  function hide(id) { $(id).hidden = true; }

  async function api(path, opts) {
    var res = await fetch(path, Object.assign({ headers: { Accept: "application/json" } }, opts || {}));
    var data = await res.json().catch(function () { return null; });
    if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Request failed (" + res.status + ").");
    return data;
  }

  var resultBox = $("verify-result-box");
  var resultIcon = $("result-icon");
  var resultText = $("result-text");
  var resultMessage = $("result-message");
  var resultDetails = $("result-details");

  function showResult(authorized, message, tracking, student, gate) {
    resultBox.hidden = false;
    resultBox.className = "verify-result " + (authorized ? "valid" : "invalid");
    resultIcon.textContent = authorized ? "✓" : "✗";
    resultText.textContent = authorized ? "AUTHORIZED TO DEPART" : "NOT AUTHORIZED";
    resultMessage.textContent = message;
    resultDetails.style.display = (tracking || student) ? "block" : "none";
    text("result-tracking", tracking || null);
    if (student) {
      text("result-student", student.fullName || null);
      text("result-student-id", student.studentId || null);
      text("result-department", student.department || null);
      text("result-departure", student.departureDate || null);
      text("result-return", student.returnDate || null);
    }
    text("result-officer", gate && gate.officer ? gate.officer : null);
    text("result-at", gate && gate.timestamp ? gate.timestamp : null);
    $("verify-again").onclick = function () {
      resultBox.hidden = true;
      resultDetails.style.display = "none";
      $("tracking-number").value = "";
      $("tracking-number").focus();
    };
  }

  document.addEventListener("DOMContentLoaded", async function () {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    $("who-name").textContent = actor.fullName;
    $("gate-body").hidden = false;

    $("verify-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      hide("page-alert"); hide("page-success");
      resultBox.hidden = true;
      resultDetails.style.display = "none";
      var btn = e.target.querySelector("button[type=submit]");
      btn.disabled = true;
      try {
        var data = await api("/api/security/clearance/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            trackingNumber: $("tracking-number").value.trim(),
            gateLocation: $("gate-location").value.trim() || null,
            notes: $("gate-notes").value.trim() || null,
          }),
        });
        var v = data.verification;
        var authorized = !!v.authorized;
        showResult(authorized, v.message || "", v.trackingNumber || null, v.student || null, v.gateVerification || null);
        if (authorized) {
          var ok = $("page-success");
          ok.textContent = "Clearance verified — student authorized to depart.";
          ok.hidden = false;
        }
      } catch (err) {
        showError("page-alert", err.message || "Verification failed.");
      } finally {
        btn.disabled = false;
      }
    });
  });
})();
