/* JU-SmartID — authenticated-page guard + logout (Phase 3).
   Pages declare the required role via <main data-required-role="student|admin">.
   This is a UX redirect only; real enforcement is the backend RBAC guards. */
(function () {
  "use strict";
  var main = document.querySelector("[data-required-role]");
  if (!main) return;
  var required = main.getAttribute("data-required-role");
  var loginPage = required === "admin" ? "/admin-login.html" : "/login.html";

  async function loadActor() {
    try {
      var res = await fetch("/api/auth/me", { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error("unauthenticated");
      var data = await res.json();
      if (!data.actor || data.actor.actorType !== required) throw new Error("wrong_role");
      return data.actor;
    } catch {
      window.location.replace(loginPage);
      return null;
    }
  }

  async function logout() {
    try {
      await fetch("/api/auth/logout", { method: "POST", headers: { Accept: "application/json" } });
    } catch {
      /* cookie is cleared server-side on success; redirect either way */
    }
    window.location.href = loginPage;
  }

  window.JUSmartIDAuth = { loadActor: loadActor, logout: logout, loginPage: loginPage, required: required };

  document.addEventListener("DOMContentLoaded", function () {
    var btn = document.getElementById("logout-btn");
    if (btn) btn.addEventListener("click", logout);
  });
})();
