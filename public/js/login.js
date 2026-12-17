/* JU-SmartID — general sign-in page logic.
   One login for everyone: the form sends email + password (+ optional role);
   the API identifies the account type and the returned actorType decides
   where the user lands. Security officers land ONLY on the laptop
   registration page — never the administrator dashboard. */
(function () {
  "use strict";
  var form = document.getElementById("login-form");
  var alertBox = document.getElementById("login-alert");
  var submitBtn = document.getElementById("login-submit");
  if (!form || !alertBox || !submitBtn) return;

  function homeFor(actorType, actor) {
    if (actorType === "security_officer") return "/register-laptop.html";
    if (actorType === "admin") return "/admin.html";
    return "/dashboard.html";
  }
  function showError(message) {
    alertBox.textContent = message;
    alertBox.hidden = false;
  }
  function hideError() {
    alertBox.hidden = true;
    alertBox.textContent = "";
  }

  /* Already signed in? Go straight to the matching workspace. */
  fetch("/api/auth/me", { headers: { Accept: "application/json" } })
    .then(function (res) { return res.ok ? res.json() : null; })
    .then(function (data) {
      if (data && data.actor) {
        homeFor(data.actor.actorType, data.actor).then(function (url) {
          window.location.replace(url);
        });
      }
    })
    .catch(function () { /* stay on the login page */ });

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    hideError();
    var email = document.getElementById("email").value.trim();
    var password = document.getElementById("password").value;
    var roleEl = form.querySelector('input[name="role"]:checked');
    var role = roleEl ? roleEl.value : "auto";
    if (!email || !password) { showError("Enter your email and password."); return; }

    submitBtn.disabled = true;
    submitBtn.textContent = "Signing in…";
    try {
      var payload = { email: email, password: password };
      if (role !== "auto") payload.role = role;
      var res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
      });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || data.ok !== true) {
        var msg = data && data.error ? data.error.message : "Sign-in failed. Please try again.";
        throw new Error(msg);
      }
      homeFor(data.actor && data.actor.actorType, data.actor).then(function (url) {
        window.location.href = url;
      });
    } catch (err) {
      showError(err.message || "Sign-in failed. Please try again.");
      submitBtn.disabled = false;
      submitBtn.textContent = "Sign in";
    }
  });
})();
