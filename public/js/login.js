/* JU-SmartID — login page logic (Phase 3). One script, two portals:
   the page's <main data-role="student|admin"> decides the API role. */
(function () {
  "use strict";
  var main = document.querySelector("[data-role]");
  if (!main) return;
  var role = main.getAttribute("data-role");
  var form = document.getElementById("login-form");
  var alertBox = document.getElementById("login-alert");
  var submitBtn = document.getElementById("login-submit");
  if (!form || !alertBox || !submitBtn) return;

  var home = role === "admin" ? "/admin.html" : "/dashboard.html";

  function showError(message) {
    alertBox.textContent = message;
    alertBox.hidden = false;
  }
  function hideError() {
    alertBox.hidden = true;
    alertBox.textContent = "";
  }

  /* Already signed in with the matching role? Go straight to the dashboard. */
  fetch("/api/auth/me", { headers: { Accept: "application/json" } })
    .then(function (res) { return res.ok ? res.json() : null; })
    .then(function (data) {
      if (data && data.actor && data.actor.actorType === role) window.location.replace(home);
    })
    .catch(function () { /* stay on the login page */ });

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    hideError();
    var email = document.getElementById("email").value.trim();
    var password = document.getElementById("password").value;
    if (!email || !password) { showError("Enter your email and password."); return; }

    submitBtn.disabled = true;
    submitBtn.textContent = "Signing in…";
    try {
      var res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ role: role, email: email, password: password }),
      });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || data.ok !== true) {
        var msg = data && data.error ? data.error.message : "Sign-in failed. Please try again.";
        throw new Error(msg);
      }
      window.location.href = home;
    } catch (err) {
      showError(err.message || "Sign-in failed. Please try again.");
      submitBtn.disabled = false;
      submitBtn.textContent = "Sign in";
    }
  });
})();
