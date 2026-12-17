/* JU-SmartID — clearance officer portal (requires a clearance_officer session).
   GET /api/officer/clearance/pending   → pending approvals grouped by office
   POST /api/officer/clearance/approve  → approve / reject one clearance */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };

  function showError(box, message) { box.textContent = message; box.hidden = false; }
  function hide(box) { box.hidden = true; box.textContent = ""; }
  function text(id, value) { $(id).textContent = value == null || value === "" ? "—" : String(value); }

  function badgeFor(status) {
    var s = String(status || "").toLowerCase();
    var cls = s === "approved" ? "badge done" : s === "rejected" ? "badge" : "badge next";
    var el = document.createElement("span");
    el.className = cls;
    el.textContent = (status || "—").charAt(0).toUpperCase() + (status || "").slice(1).replace(/_/g, " ");
    return el;
  }

  function renderGroups(groups) {
    var container = $("officer-groups");
    container.textContent = "";
    var any = false;
    groups.forEach(function (g) {
      if (!g.clearanceRequests || !g.clearanceRequests.length) return;
      any = true;
      var section = document.createElement("section");
      section.className = "card";
      section.style.marginBottom = "1rem";
      var h = document.createElement("h2");
      h.textContent = g.displayName + (g.isRequired ? "  <span class=\"badge\" style=\"font-size:0.7rem\">required</span>" : "");
      h.innerHTML = g.displayName + (g.isRequired ? ' <span class="badge" style="font-size:0.7rem;margin-left:0.4rem">required</span>' : "");
      h.style.color = "var(--ju-deep-blue)";
      h.style.marginTop = "0";
      section.appendChild(h);
      var list = document.createElement("div");
      list.style.display = "grid";
      list.style.gap = "0.6rem";
      g.clearanceRequests.forEach(function (r) {
        var card = document.createElement("div");
        card.className = "card";
        card.style.padding = "0.9rem";
        card.style.borderLeft = "4px solid var(--ju-science-blue)";
        var dl = document.createElement("dl");
        dl.style.margin = "0 0 0.6rem";
        dl.style.grid = "none";
        var rows = [
          ["Tracking no.", r.trackingNumber],
          ["Student", r.fullName + " (" + r.studentId + ")"],
          ["Department / Year", r.department + " · " + r.academicYear],
          ["Reason", r.reason],
          ["Departure", r.departureDate || "—"],
          ["Expected return", r.returnDate || "—"],
        ];
        rows.forEach(function (row) {
          var dt = document.createElement("dt"); dt.textContent = row[0]; dt.style.fontSize = "0.85rem";
          var dd = document.createElement("dd"); dd.textContent = row[1]; dd.style.fontSize = "0.9rem";
          dl.appendChild(dt); dl.appendChild(dd);
        });
        var dtStatus = document.createElement("dt"); dtStatus.textContent = "Approval status"; dtStatus.style.fontSize = "0.85rem";
        var ddStatus = document.createElement("dd"); ddStatus.style.fontSize = "0.9rem"; ddStatus.appendChild(badgeFor(r.status));
        dl.appendChild(dtStatus); dl.appendChild(ddStatus);

        var remarksLabel = document.createElement("label");
        remarksLabel.textContent = "Remarks (optional)";
        remarksLabel.style.display = "block";
        remarksLabel.style.fontSize = "0.85rem";
        remarksLabel.style.marginTop = "0.6rem";
        var remarks = document.createElement("textarea");
        remarks.name = "remarks";
        remarks.rows = 2;
        remarks.placeholder = "Optional note…";
        remarks.style.width = "100%";
        remarks.style.font = "inherit";

        var actions = document.createElement("div");
        actions.style.marginTop = "0.7rem";
        actions.style.display = "flex";
        actions.style.gap = "0.5rem";
        var approveBtn = document.createElement("button");
        approveBtn.type = "button";
        approveBtn.className = "btn secondary";
        approveBtn.textContent = "Approve";
        var rejectBtn = document.createElement("button");
        rejectBtn.type = "button";
        rejectBtn.className = "btn";
        rejectBtn.textContent = "Reject";
        actions.appendChild(approveBtn);
        actions.appendChild(rejectBtn);

        var result = document.createElement("p");
        result.style.fontSize = "0.85rem";
        result.style.marginTop = "0.5rem";
        result.hidden = true;

        card.appendChild(dl);
        card.appendChild(remarksLabel);
        card.appendChild(remarks);
        card.appendChild(actions);
        card.appendChild(result);

        function decide(decision) {
          var btn = decision === "approve" ? approveBtn : rejectBtn;
          var old = btn.textContent;
          btn.disabled = true; btn.textContent = "Working…";
          result.hidden = true;
          fetch("/api/officer/clearance/approve", {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({
              clearanceRequestId: r.clearanceRequestId,
              departmentRef: g.departmentRef,
              decision: decision,
              remarks: remarks.value.trim() || null,
            }),
          }).then(function (resp) { return resp.json(); }).then(function (data) {
            if (!data || !data.ok) {
              result.textContent = (data && data.error && data.error.message) || "Request failed.";
              result.style.color = "var(--error)";
              result.hidden = false;
            } else {
              result.textContent = decision + "d." + (data.fullyApproved ? " All required offices approved — clearance is ready." : "");
              result.style.color = "var(--ju-crete-green)";
              result.hidden = false;
              if (data.fullyApproved) {
                $("officer-success").hidden = false;
                $("officer-success").textContent = "Clearance " + r.trackingNumber + " is fully approved and ready.";
              }
            }
          }).catch(function (err) {
            result.textContent = err.message || "Request failed.";
            result.style.color = "var(--error)";
            result.hidden = false;
          }).finally(function () {
            btn.disabled = false; btn.textContent = old;
          });
        }

        approveBtn.addEventListener("click", function () { decide("approve"); });
        rejectBtn.addEventListener("click", function () { decide("reject"); });
        list.appendChild(card);
      });
      section.appendChild(list);
      container.appendChild(section);
    });
    $("officer-empty").hidden = any;
  }

  async function load() {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    $("who-name").textContent = actor.fullName + " (" + actor.role + ")";
    try {
      var res = await fetch("/api/officer/clearance/pending", { headers: { Accept: "application/json" } });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Could not load approvals.");
      renderGroups(data.groups || []);
      $("officer-loading").hidden = true;
      $("officer-body").hidden = false;
    } catch (err) {
      $("officer-loading").hidden = true;
      showError($("officer-alert"), err.message || "Could not load approvals.");
    }
  }

  document.addEventListener("DOMContentLoaded", load);
})();
