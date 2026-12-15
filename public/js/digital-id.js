/* JU-SmartID — student digital ID card (Phase 8). */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };

  function initials(name) {
    return String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2)
      .map(function (w) { return w.charAt(0).toUpperCase(); }).join("") || "?";
  }

  var INACTIVE_TEXT = {
    deactivated: "An administrator deactivated this ID, so its QR code no longer verifies. If you believe this is an error, contact the registrar.",
    replaced: "This ID was replaced by a newer digital ID. Please use the current card above — older QR codes no longer verify.",
    expired: "This ID has expired and its QR code no longer verifies. Submit a replacement request to receive a new digital ID."
  };

  var currentCard = null;

  document.addEventListener("DOMContentLoaded", async function () {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    $("who-name").textContent = actor.fullName;

    var sealImg = $("did-seal-img");
    if (sealImg && typeof window.JUSmartIDSeal !== "undefined") {
      sealImg.src = window.JUSmartIDSeal.dataUri();
    }

    var dlBtn = $("dl-btn");
    if (dlBtn) {
      dlBtn.addEventListener("click", async function () {
        if (!currentCard) return;
        dlBtn.disabled = true;
        var oldLabel = dlBtn.textContent;
        dlBtn.textContent = "Preparing download…";
        try {
          if (typeof window.JUSmartIDCardDownload !== "function") throw new Error("The download feature could not be loaded. Please reload the page.");
          await window.JUSmartIDCardDownload({
            fullName: currentCard.profile.fullName,
            studentId: currentCard.profile.studentId,
            department: currentCard.profile.department,
            academicYear: currentCard.profile.academicYear,
            profilePhotoUrl: currentCard.profile.profilePhotoUrl,
            publicId: currentCard.digitalId.publicId,
            status: currentCard.digitalId.status,
            issuedAt: currentCard.digitalId.issuedAt,
            expiresAt: currentCard.digitalId.expiresAt,
            qrDataUrl: currentCard.digitalId.qrDataUrl,
          }, $("dl-format").value);
        } catch (err) {
          var b = $("page-alert");
          b.textContent = err.message;
          b.hidden = false;
        } finally {
          dlBtn.disabled = false;
          dlBtn.textContent = oldLabel;
        }
      });
    }
    try {
      var res = await fetch("/api/student/digital-id", { headers: { Accept: "application/json" } });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Could not load your digital ID.");
      $("loading").hidden = true;

      if (!data.digitalId) { $("empty-view").hidden = false; return; }

      var p = data.profile || actor;
      var d = data.digitalId;

      if (!data.active) {
        $("inactive-view").hidden = false;
        $("inactive-status").textContent = d.status.replace(/_/g, " ");
        $("inactive-text").textContent = INACTIVE_TEXT[d.status] || "This QR code no longer verifies.";
        return;
      }

      $("card-view").hidden = false;
      currentCard = { profile: p, digitalId: d };
      $("c-name").textContent = p.fullName;
      $("c-student-id").textContent = p.studentId;
      $("c-department").textContent = p.department;
      $("c-year").textContent = p.academicYear;
      $("c-status").textContent = d.status;
      $("c-pill").classList.toggle("inactive", d.status !== "active");
      $("c-public-id").textContent = String(d.publicId).replace(/^JU-ID-/, "");
      $("c-public-id").title = d.publicId;
      $("c-issued").textContent = d.issuedAt;
      $("c-expires").textContent = d.expiresAt || "—";
      $("c-initials").textContent = initials(p.fullName);

      var img = $("c-photo");
      if (p.profilePhotoUrl) {
        img.src = p.profilePhotoUrl;
        img.hidden = false;
        $("c-initials").hidden = true;
      }

      var qr = $("c-qr");
      if (d.qrDataUrl) { qr.src = d.qrDataUrl; qr.hidden = false; }
      else { $("qr-caption").textContent = "QR image unavailable — use the verification link below."; $("qr-box").hidden = false; }

      var link = $("c-verify-link");
      if (d.qrPayload) { link.href = d.qrPayload; link.textContent = d.qrPayload; }
      else { link.textContent = "—"; }
    } catch (err) {
      $("loading").hidden = true;
      var b = $("page-alert");
      b.textContent = err.message;
      b.hidden = false;
    }
  });
})();
