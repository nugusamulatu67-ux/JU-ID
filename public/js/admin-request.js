/* JU-SmartID — admin request review: payment decision + status workflow (Phase 7). */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var requestId = new URLSearchParams(window.location.search).get("id");

  /* Mirror of ALLOWED_TRANSITIONS in api/_lib/admin.ts (UX only; server enforces). */
  var ALLOWED = {
    submitted: ["awaiting_payment", "rejected"],
    identity_verification: ["awaiting_payment", "rejected"],
    awaiting_payment: ["rejected"],
    payment_under_review: [],
    payment_confirmed: ["processing"],
    processing: ["ready_for_collection"],
    ready_for_collection: ["completed"],
    completed: [],
    rejected: []
  };

  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function badge(status) {
    var done = ["completed", "payment_confirmed", "approved"].indexOf(status) >= 0;
    var bad = ["rejected"].indexOf(status) >= 0;
    return el("span", String(status).replace(/_/g, " "), "badge " + (done ? "done" : bad ? "" : "next"));
  }
  function showError(msg) { var b = $("page-alert"); b.textContent = msg; b.hidden = false; }
  function hide(id) { $(id).hidden = true; }
  function success(msg) { var b = $("page-success"); b.textContent = msg; b.hidden = false; }
  async function api(path, opts) {
    var res = await fetch(path, Object.assign({ headers: { Accept: "application/json" } }, opts || {}));
    var data = await res.json().catch(function () { return null; });
    if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Request failed (" + res.status + ").");
    return data;
  }

  var currentRequest = null;
  var pendingPayment = null;

  async function load() {
    if (!requestId) throw new Error("Missing request id in the URL.");
    var data = await api("/api/admin/requests/" + encodeURIComponent(requestId));
    currentRequest = data.request;
    var r = data.request;
    $("loading").hidden = true;
    $("detail-view").hidden = false;
    $("d-tracking").textContent = r.trackingNumber;

    var statusTd = $("d-status");
    statusTd.textContent = "";
    statusTd.appendChild(badge(r.status));
    $("d-reason").textContent = r.reason;
    $("d-description").textContent = r.description;
    $("d-contact").textContent = r.contactPhone + " · " + r.contactEmail;
    $("d-fee").textContent = r.feeAmountEtb + " ETB";
    $("d-created").textContent = r.createdAt;
    $("d-admin-note").textContent = r.adminNote || "—";

    var s = data.student;
    $("d-student").textContent = s
      ? s.fullName + " · " + s.studentId + " · " + s.department + " · " + s.email + " · account: " + s.status
      : "—";
    var iv = data.identityVerification;
    $("d-identity").textContent = iv
      ? iv.status + " (liveness " + (iv.livenessPassed ? "passed" : "not passed") +
        (iv.verifiedAt ? ", verified " + iv.verifiedAt : "") +
        (iv.expiresAt ? ", expires " + iv.expiresAt : "") + ")"
      : "No verification on file";

    /* Payments */
    var box = $("payments-list");
    box.textContent = "";
    pendingPayment = null;
    if (!data.payments || data.payments.length === 0) {
      box.appendChild(el("p", "No receipt uploaded yet.", null));
    } else {
      data.payments.forEach(function (p) {
        var row = el("div", null, "action-box");
        var head = el("p");
        head.appendChild(el("strong", "Receipt · " + p.amountEtb + " ETB · "));
        head.appendChild(badge(p.status));
        head.appendChild(document.createTextNode(" · uploaded " + p.createdAt));
        row.appendChild(head);
        if (p.receiptFilename || p.receiptContentType) {
          row.appendChild(el("p", (p.receiptFilename || "") + (p.receiptContentType ? " (" + p.receiptContentType + ")" : ""), "mono"));
        }
        if (p.reviewNote) row.appendChild(el("p", "Review note: “" + p.reviewNote + "” (by admin #" + p.reviewedBy + (p.reviewedAt ? ", " + p.reviewedAt : "") + ")"));
        var link = el("a", "Open receipt");
        link.href = p.receiptUrl;
        link.target = "_blank";
        link.rel = "noopener";
        row.appendChild(link);
        if (p.receiptContentType && p.receiptContentType.indexOf("image/") === 0) {
          var img = el("img", null, "receipt-thumb");
          img.src = p.receiptUrl;
          img.alt = "Payment receipt preview";
          img.loading = "lazy";
          row.appendChild(document.createElement("br"));
          row.appendChild(img);
        }
        box.appendChild(row);
        if (p.status === "pending") pendingPayment = p;
      });
    }
    $("payment-review-box").hidden = !(pendingPayment && r.status === "payment_under_review");

    /* Transition select */
    var sel = $("to-status");
    sel.textContent = "";
    var allowed = ALLOWED[r.status] || [];
    if (allowed.length === 0) {
      var o = el("option", "No direct transitions available");
      o.value = "";
      sel.appendChild(o);
      $("transition-btn").disabled = true;
      $("transition-hint").textContent = r.status === "payment_under_review"
        ? "Resolve the pending payment review above first — approval moves the request to “payment confirmed”."
        : "This request is in a terminal state (" + r.status.replace(/_/g, " ") + ").";
    } else {
      allowed.forEach(function (to) {
        var o = el("option", to.replace(/_/g, " "));
        o.value = to;
        sel.appendChild(o);
      });
      $("transition-btn").disabled = false;
      $("transition-hint").textContent = "Allowed next steps from “" + r.status.replace(/_/g, " ") + "” (enforced by the server).";
    }

    var ol = $("history-list");
    ol.textContent = "";
    (data.history || []).forEach(function (h) {
      var li = el("li", h.toStatus.replace(/_/g, " ") + " — " + h.createdAt + " (" + h.changedByType + ")" + (h.note ? ": " + h.note : ""));
      ol.appendChild(li);
    });
  }

  async function reviewPayment(decision) {
    hide("page-alert");
    if (!pendingPayment) { showError("No pending payment to review."); return; }
    var note = $("review-note").value.trim();
    if (decision === "reject" && note.length < 3) { showError("Rejection requires an explanation note for the student."); return; }
    var btn = decision === "approve" ? $("approve-btn") : $("reject-payment-btn");
    btn.disabled = true;
    try {
      await api("/api/admin/requests/" + encodeURIComponent(requestId) + "/payment-review", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ paymentId: pendingPayment.id, decision: decision, note: note || undefined }),
      });
      success(decision === "approve" ? "Payment approved. Request is now “payment confirmed”." : "Payment rejected. The student can upload a corrected receipt.");
      await load();
    } catch (err) {
      showError(err.message);
    } finally {
      btn.disabled = false;
    }
  }

  document.addEventListener("DOMContentLoaded", async function () {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    $("who-name").textContent = actor.fullName;
    try { await load(); } catch (err) { $("loading").hidden = true; showError(err.message); }

    $("approve-btn").addEventListener("click", function () { reviewPayment("approve"); });
    $("reject-payment-btn").addEventListener("click", function () { reviewPayment("reject"); });

    $("transition-btn").addEventListener("click", async function () {
      hide("page-alert");
      var to = $("to-status").value;
      var note = $("transition-note").value.trim();
      if (!to) { showError("Choose a target status first."); return; }
      if (to === "rejected" && note.length < 3) { showError("Rejecting a request requires an explanation note."); return; }
      var btn = $("transition-btn");
      btn.disabled = true;
      try {
        await api("/api/admin/requests/" + encodeURIComponent(requestId) + "/transition", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ toStatus: to, note: note || undefined }),
        });
        success("Request moved to “" + to.replace(/_/g, " ") + "”.");
        await load();
      } catch (err) {
        showError(err.message);
        btn.disabled = false;
      }
    });
  });
})();
