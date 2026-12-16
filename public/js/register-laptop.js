/* JU-SmartID — gate security laptop registration. Requires admin session. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };

  var ownerLookup = $("owner-student-id");
  var serialInput = $("serial-number");
  var brandInput = $("brand");
  var modelInput = $("model");
  var descInput = $("description");
  var submitBtn = $("reg-submit");
  var alertEl = $("page-alert");
  var successEl = $("page-success");

  function showAlert(msg) {
    alertEl.textContent = msg;
    alertEl.hidden = false;
    successEl.hidden = true;
  }
  function showSuccess(msg) {
    successEl.textContent = msg;
    successEl.hidden = false;
    alertEl.hidden = true;
  }
  function clearMessages() {
    alertEl.hidden = true;
    successEl.hidden = true;
  }

  async function register() {
    clearMessages();
    submitBtn.disabled = true;
    submitBtn.textContent = "Registering…";

    var payload = {
      studentId: ownerLookup.value.trim(),
      serialNumber: serialInput.value.trim(),
      brand: brandInput.value.trim(),
      model: modelInput.value.trim(),
      description: descInput.value.trim(),
    };

    try {
      var res = await fetch("/api/admin/laptop-registration", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      var data = await res.json().catch(function () { return null; });

      if (res.status === 401 || res.status === 403) {
        window.location.replace("/login.html");
        return;
      }
      if (!res.ok || !data || !data.ok) {
        showAlert(data && data.error ? data.error.message : "Registration failed.");
        return;
      }
      showSuccess("Laptop registered successfully — status: pending. An administrator must approve it before it verifies publicly.");
      serialInput.value = "";
      brandInput.value = "";
      modelInput.value = "";
      descInput.value = "";
    } catch (err) {
      showAlert(err.message || "Registration failed.");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Register laptop";
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    submitBtn.addEventListener("click", register);
  });
})();
