/* JU-SmartID — student clearance (Phase 2).
   GET /api/student/clearance — active request, history, required departments
   POST /api/student/clearance/request — create draft
   POST /api/student/clearance/request/[id]/submit — submit for review
*/
(function () {
  "use strict";

  function $(id) { return document.getElementById(id); }
  function text(id, value) { $(id).textContent = value == null || value === "" ? "—" : String(value); }

  function showError(id, msg) { var b = $(id); b.textContent = msg; b.hidden = false; }
  function hide(id) { $(id).hidden = true; }

  function td(value) { var c = document.createElement("td"); c.textContent = value == null || value === "" ? "—" : String(value); return c; }

  function statusClass(status) {
    var done = ["fully_approved", "approved", "completed", "active"].indexOf(status) >= 0;
    var bad = ["rejected", "expired", "used", "inactive"].indexOf(status) >= 0;
    return "badge " + (done ? "done" : bad ? "" : "next");
  }

  async function api(path, opts) {
    var res = await fetch(path, Object.assign({ headers: { Accept: "application/json" } }, opts || {}));
    var data = await res.json().catch(function () { return null; });
    if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Request failed (" + res.status + ").");
    return data;
  }

  async function load() {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    try {
      var data = await api("/api/student/clearance");
      var active = data.activeRequest;
      var history = data.history || [];
      var depts = data.requiredDepartments || [];

      var activeSection = $("active-section");
      var createSection = $("create-section");
      var deptsSection = $("departments-section");
      var historySection = $("history-section");

      if (active) {
        activeSection.hidden = false;
        createSection.hidden = true;
        text("active-tracking", active.trackingNumber);
        text("active-departure", active.departureDate);
        text("active-return", active.returnDate || null);
        text("active-reason", active.reason || null);
        text("active-created", active.createdAt);
        text("active-status", active.status);

        var badgeEl = $("active-status-badge");
        badgeEl.textContent = String(active.status).replace(/_/g, " ");
        badgeEl.className = statusClass(active.status);

        var tbody = $("approvals-rows");
        tbody.textContent = "";
        (active.approvals || []).forEach(function (a) {
          var tr = document.createElement("tr");
          tr.appendChild(td(a.departmentDisplayName));
          var stCell = document.createElement("td");
          stCell.appendChild(document.createTextNode(String(a.status).replace(/_/g, " ")));
          stCell.firstChild && (stCell.firstChild.className = statusClass(a.status));
          tr.appendChild(stCell);
          tr.appendChild(td(a.officerName || null));
          tr.appendChild(td(a.remarks || null));
          tr.appendChild(td(a.reviewedAt || null));
          tbody.appendChild(tr);
        });

        var submitBtn = $("submit-request-btn");
        submitBtn.style.display = active.status === "draft" ? "inline-block" : "none";
        submitBtn.onclick = async function () {
          hide("page-alert"); hide("page-success");
          submitBtn.disabled = true;
          try {
            await api("/api/student/clearance/request/" + encodeURIComponent(active.id) + "/submit", { method: "POST" });
            var ok = $("page-success"); ok.textContent = "Clearance request submitted for department review."; ok.hidden = false;
            await load();
          } catch (err) { showError("page-alert", err.message); } finally { submitBtn.disabled = false; }
        };
      } else {
        activeSection.hidden = true;
        createSection.hidden = false;
      }

      deptsSection.hidden = depts.length === 0;
      var grid = $("departments-grid");
      grid.textContent = "";
      depts.forEach(function (d) {
        var card = document.createElement("article");
        card.className = "card";
        card.innerHTML = "<h3 style=\"margin-top:0;color:var(--ju-deep-blue)\">" + (d.displayName || d.name) + "</h3><p style=\"color:var(--text-muted);font-size:0.9rem;margin:0.3rem 0 0\">" + (d.description || "") + "</p>";
        grid.appendChild(card);
      });

      historySection.hidden = history.length === 0;
      var hbody = $("history-rows");
      hbody.textContent = "";
      history.forEach(function (h) {
        var tr = document.createElement("tr");
        tr.appendChild(td(h.trackingNumber || null));
        tr.appendChild(td(h.departureDate || null));
        tr.appendChild(td(badgeText(h.status || null)));
        tr.appendChild(td(h.createdAt || null));
        hbody.appendChild(tr);
      });

      $("clearance-body").hidden = false;
    } catch (err) {
      showError("page-alert", err.message || "Could not load clearance.");
    }
  }

  function badgeText(status) {
    var s = document.createElement("span");
    s.textContent = String(status).replace(/_/g, " ");
    s.className = statusClass(status);
    return s;
  }

  document.addEventListener("DOMContentLoaded", async function () {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    $("who-name").textContent = actor.fullName;
    load();

    $("create-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      hide("page-alert"); hide("page-success");
      var btn = e.target.querySelector("button[type=submit]");
      btn.disabled = true;
      try {
        var dep = $("departure-date").value;
        var ret = $("return-date").value;
        var reason = $("reason").value;
        if (!dep) throw new Error("Departure date is required.");
        await api("/api/student/clearance/request", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ departureDate: dep, returnDate: ret || null, reason: reason || null }),
        });
        var ok = $("page-success"); ok.textContent = "Clearance request created as a draft."; ok.hidden = false;
        $("create-form").reset();
        await load();
      } catch (err) { showError("page-alert", err.message); } finally { btn.disabled = false; }
    });
  });
})();
