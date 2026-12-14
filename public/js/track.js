/* JU-SmartID — request tracking + payment receipt upload (Phase 6).
   Modes: /track.html (list) and /track.html?id=<id> (detail + payment). */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(window.location.search);
  var requestId = params.get("id");

  function showError(id, message) { var b = $(id); b.textContent = message; b.hidden = false; }
  function hide(id) { $(id).hidden = true; }
  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function statusBadge(status) {
    var done = status === "completed" || status === "payment_confirmed" || status === "approved";
    var bad = status === "rejected";
    return el("span", status.replace(/_/g, " "), "badge " + (done ? "done" : bad ? "" : "next"));
  }

  async function loadList() {
    var res = await fetch("/api/requests", { headers: { Accept: "application/json" } });
    var data = await res.json().catch(function () { return null; });
    if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Could not load your requests.");
    $("loading").hidden = true;
    $("list-view").hidden = false;
    if (data.requests.length === 0) { $("list-empty").hidden = false; return; }
    $("list-box").hidden = false;
    var tbody = $("list-rows");
    data.requests.forEach(function (r) {
      var tr = el("tr");
      tr.appendChild(el("td", r.trackingNumber, "mono"));
      tr.appendChild(el("td", r.reason));
      var tdStatus = el("td"); tdStatus.appendChild(statusBadge(r.status)); tr.appendChild(tdStatus);
      tr.appendChild(el("td", r.paymentStatus || "—"));
      var tdLink = el("td");
      var a = el("a", "View");
      a.href = "/track.html?id=" + r.id;
      tdLink.appendChild(a); tr.appendChild(tdLink);
      tbody.appendChild(tr);
    });
  }

  function renderPayments(payments) {
    var box = $("payments-list");
    box.textContent = "";
    if (payments.length === 0) {
      box.appendChild(el("p", "No receipt uploaded yet.", null));
    } else {
      payments.forEach(function (p) {
        var row = el("p");
        row.appendChild(el("strong", "Receipt uploaded " + p.createdAt + " — "));
        row.appendChild(statusBadge(p.status));
        row.appendChild(document.createTextNode(" · " + p.amountEtb + " ETB"));
        if (p.reviewNote) row.appendChild(document.createTextNode(" · “" + p.reviewNote + "”"));
        box.appendChild(row);
      });
    }
    var latest = payments[0];
    var canUpload = !latest || latest.status === "rejected";
    $("payment-form").hidden = !canUpload;
    if (latest && latest.status === "pending") {
      var note = el("p", "A receipt is under administrator review. Uploading is not proof of payment — wait for the review result.");
      box.appendChild(note);
    }
  }

  async function loadDetail() {
    var res = await fetch("/api/requests/" + encodeURIComponent(requestId), { headers: { Accept: "application/json" } });
    var data = await res.json().catch(function () { return null; });
    if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Could not load this request.");
    $("loading").hidden = true;
    $("detail-view").hidden = false;
    var r = data.request;
    $("detail-title").firstChild.textContent = "Request ";
    $("d-tracking").textContent = r.trackingNumber;
    var badge = statusBadge(r.status);
    badge.id = "d-status";
    $("d-status").replaceWith(badge);
    $("d-reason").textContent = r.reason;
    $("d-description").textContent = r.description;
    $("d-contact").textContent = r.contactPhone + " · " + r.contactEmail;
    $("d-fee").textContent = r.feeAmountEtb + " ETB";
    $("d-created").textContent = r.createdAt;
    $("d-admin-note").textContent = r.adminNote || "—";
    renderPayments(data.payments);
    var ol = $("history-list");
    data.history.forEach(function (h) {
      var li = el("li");
      li.textContent = h.toStatus.replace(/_/g, " ") + " — " + h.createdAt + " (" + h.changedByType + ")" + (h.note ? ": " + h.note : "");
      ol.appendChild(li);
    });
  }

  /* Compress oversized photos in-browser so uploads fit serverless limits. */
  async function prepareFile(file) {
    var isImage = file.type === "image/jpeg" || file.type === "image/png";
    if (!isImage) return { file: file, blob: file, contentType: file.type };
    if (file.size <= 2.5 * 1024 * 1024) return { file: file, blob: file, contentType: file.type };
    var bitmap = await createImageBitmap(file);
    var maxDim = 1600;
    var scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    var canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, "image/jpeg", 0.85); });
    if (!blob) return { file: file, blob: file, contentType: file.type };
    return { file: file, blob: blob, contentType: "image/jpeg", compressed: true };
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var result = String(reader.result);
        resolve(result.slice(result.indexOf(",") + 1));
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  document.addEventListener("DOMContentLoaded", async function () {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    try {
      if (requestId) await loadDetail(); else await loadList();
    } catch (err) {
      $("loading").hidden = true;
      showError("page-alert", err.message);
    }

    var form = $("payment-form");
    if (form) {
      $("f-receipt").addEventListener("change", function () {
        var f = this.files && this.files[0];
        $("receipt-note").textContent = f
          ? f.name + " (" + Math.round(f.size / 1024) + " KB) — large photos are compressed automatically before upload."
          : "";
      });
      form.addEventListener("submit", async function (event) {
        event.preventDefault();
        hide("payment-alert");
        var input = $("f-receipt");
        var file = input.files && input.files[0];
        if (!file) { showError("payment-alert", "Choose a receipt file first."); return; }
        if (file.size > 8 * 1024 * 1024) { showError("payment-alert", "Receipt is too large (max 8 MB before compression)."); return; }
        var btn = $("payment-submit");
        btn.disabled = true; btn.textContent = "Uploading…";
        try {
          var prepared = await prepareFile(file);
          var base64 = await blobToBase64(prepared.blob);
          var outName = prepared.compressed ? file.name.replace(/\.[^.]+$/, "") + ".jpg" : file.name;
          var res = await fetch("/api/requests/" + encodeURIComponent(requestId) + "/payment", {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ filename: outName, contentType: prepared.contentType, dataBase64: base64 }),
          });
          var data = await res.json().catch(function () { return null; });
          if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Upload failed.");
          window.location.reload();
        } catch (err) {
          showError("payment-alert", err.message);
          btn.disabled = false; btn.textContent = "Upload receipt";
        }
      });
    }
  });
})();
