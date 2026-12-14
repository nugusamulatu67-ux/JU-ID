/* JU-SmartID — Phase 1: API health check against the real backend. */
(function () {
  "use strict";
  var btn = document.getElementById("check-health");
  var line = document.getElementById("health-line");
  var detail = document.getElementById("health-detail");
  var dot = document.getElementById("health-dot");
  if (!btn || !line || !detail || !dot) return;

  async function check() {
    btn.disabled = true;
    line.textContent = "Checking API…";
    dot.className = "dot";
    try {
      var res = await fetch("/api/health", { headers: { Accept: "application/json" } });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || data.ok !== true) {
        throw new Error("API returned HTTP " + res.status);
      }
      dot.className = "dot ok";
      line.textContent = "API online — JU-SmartID backend is responding.";
      detail.textContent = JSON.stringify(data, null, 2);
    } catch (err) {
      dot.className = "dot err";
      line.textContent = "API unreachable. Start the dev server (npm run dev) or deploy to Vercel, then retry.";
      detail.textContent = String(err && err.message ? err.message : err);
    } finally {
      btn.disabled = false;
    }
  }

  btn.addEventListener("click", check);
  check();
})();
