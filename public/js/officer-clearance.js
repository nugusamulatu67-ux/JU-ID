/* JU-SmartID — officer clearance review (Phase 2).
   GET /api/officer/clearance/pending — pending approvals for officer's department
   POST /api/officer/clearance/approve — approve / reject / requires_info
*/
(function () {
  "use strict";

  function $(id) { return document.getElementById(id); }
  function text(id, value) { $(id).textContent = value == null || value === "" ? "—" : String(value); }

  function showError(id, msg) { var b = $(id); b.textContent = msg; b.hidden = false; }
  function hide(id) { $(id).hidden = true; }

  function statusClass(status) {
    var done = ["approved", "completed", "active"].indexOf(status) >= 0;
    var bad = ["rejected", "inactive"].indexOf(status) >= 0;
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
      var data = await api("/api/officer/clearance/pending");
      text("officer-department", data.department ? data.department.displayName : "—");

      var tbody = $("pending-rows");
      tbody.textContent = "";
      var pending = data.pendingApprovals || [];
      $("pending-empty").hidden = pending.length !== 0;

      pending.forEach(function (a) {
        var stu = a.student || {};
        var tr = document.createElement("tr");
        tr.appendChild(td(a.trackingNumber || null));
        tr.appendChild(td(stu.fullName || null));
        tr.appendChild(td(a.departmentDisplayName || null));
        tr.appendChild(td(badgeText(a.status || "pending")));
        tr.appendChild(td(a.departureDate || null));

        var tdA = document.createElement("td");
        var wrap = document.createElement("div");
        wrap.className = "row-actions";
        wrap.style.gap = "0.4rem";

        var remarks = document.createElement("input");
        remarks.type = "text";
        remarks.placeholder = "Remarks (optional)";
        remarks.style.padding = "0.4rem 0.6rem";
        remarks.style.border = "1px solid var(--border)";
        remarks.style.borderRadius = "10px";
        remarks.style.fontSize = "0.85rem";

        var btnApprove = document.createElement("button");
        btnApprove.type = "button";
        btnApprove.textContent = "Approve";
        btnApprove.className = "btn small secondary";
        btnApprove.onclick = makeAction(a, "approved", remarks);

        var btnReject = document.createElement("button");
        btnReject.type = "button";
        btnReject.textContent = "Reject";
        btnReject.className = "btn small danger";
        btnReject.onclick = makeAction(a, "rejected", remarks);

        var btnInfo = document.createElement("button");
        btnInfo.type = "button";
        btnInfo.textContent = "More info";
        btnInfo.className = "btn small";
        btnInfo.onclick = makeAction(a, "requires_info", remarks);

        wrap.appendChild(remarks);
        wrap.appendChild(btnApprove);
        wrap.appendChild(btnReject);
        wrap.appendChild(btnInfo);
        tdA.appendChild(wrap);
        tr.appendChild(tdA);
        tbody.appendChild(tr);
      });

      $("officer-body").hidden = false;
    } catch (err) {
      showError("page-alert", err.message || "Could not load pending approvals.");
    }
  }

  function td(value) { var c = document.createElement("td"); c.textContent = value == null || value === "" ? "—" : String(value); return c; }

  function badgeText(status) {
    var s = document.createElement("span");
    s.textContent = String(status).replace(/_/g, " ");
    s.className = statusClass(status);
    return s;
  }

  function makeAction(approval, status, remarksInput) {
    return async function () {
      var requestId = approval.clearanceRequestRef != null ? approval.clearanceRequestRef : approval.id;
      var remarks = remarksInput.value.trim() || null;
      if (status === "rejected" || status === "requires_info") {
        if (!remarks) { remarksInput.focus(); return; }
      }
      var btn = this;
      btn.disabled = true;
      try {
        await api("/api/officer/clearance/approve", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ requestId: requestId, status: status, remarks: remarks }),
        });
        var ok = $("page-success");
        ok.textContent = "Clearance " + status + " recorded.";
        ok.hidden = false;
        remarksInput.value = "";
        await load();
      } catch (err) { showError("page-alert", err.message); } finally { btn.disabled = false; }
    };
  }

  document.addEventListener("DOMContentLoaded", async function () {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    $("who-name").textContent = actor.fullName;
    load();

    var timer = setInterval(load, 30000);
    window.addEventListener("beforeunload", function () { clearInterval(timer); });
  });
})();
