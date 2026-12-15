/* JU-SmartID — public digital-ID verification (Phase 8). No session required.
   QR codes encode /verify-id.html?id=<publicId>&t=<token>; this page calls
   GET /api/verify/<publicId>?t=<token> and renders the live result. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(window.location.search);

  var REASONS = {
    valid: "This digital ID is active in the JU-SmartID system.",
    not_found: "No digital ID with this public number exists. The card may be fake or mistyped.",
    invalid_token: "The security token does not match this public ID. Do not accept this card at face value.",
    deactivated: "This digital ID was deactivated by an administrator and no longer verifies.",
    expired: "This digital ID has expired and no longer verifies.",
    replaced: "This digital ID was replaced by a newer card. Ask the student to present the current ID.",
    student_inactive: "The student's account is not currently active, so this ID does not verify.",
    rate_limited: "Too many verification attempts from this network. Please wait about a minute and try again — genuine cards are already registered and will still verify then."
  };

  function el(tag, text) {
    var n = document.createElement(tag);
    if (text != null) n.textContent = text;
    return n;
  }

  function initialsOf(name) {
    var parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "?";
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  }

  function render(data) {
    var box = $("result-box");
    var fields = $("result-fields");
    var photoWrap = $("result-photo-wrap");
    var photo = $("result-photo");
    var initials = $("result-initials");
    fields.textContent = "";
    box.hidden = false;
    if (data && data.valid) {
      box.className = "card verify-result valid";
      $("result-icon").textContent = "✓";
      $("result-title").textContent = "Valid digital ID";
      $("result-text").textContent = REASONS.valid;
      var s = data.student || {};
      // Show the registered student photo (or initials) so the verifier can
      // confirm the person presenting the card. Only sent for valid IDs.
      photoWrap.hidden = false;
      initials.textContent = initialsOf(s.fullName);
      if (s.profilePhotoUrl) {
        photo.onerror = function () { photo.hidden = true; initials.hidden = false; };
        photo.src = s.profilePhotoUrl;
        photo.hidden = false;
        initials.hidden = true;
      } else {
        photo.hidden = true;
        photo.removeAttribute("src");
        initials.hidden = false;
      }
      var rows = [
        ["Name", s.fullName || "—"],
        ["Student ID", s.studentId || "—"],
        ["Department", s.department || "—"],
        ["Academic year", s.academicYear || "—"],
        ["Public ID", data.publicId],
        ["Status", data.status || "active"],
        ["Issued", data.issuedAt || "—"],
        ["Expires", data.expiresAt || "—"]
      ];
      rows.forEach(function (r) {
        fields.appendChild(el("dt", r[0]));
        fields.appendChild(el("dd", r[1]));
      });
    } else {
      box.className = "card verify-result invalid";
      photoWrap.hidden = true;
      photo.hidden = true;
      photo.removeAttribute("src");
      $("result-icon").textContent = "✕";
      $("result-title").textContent = "This ID does not verify";
      $("result-text").textContent = (data && REASONS[data.reason]) || "The code could not be verified.";
      fields.appendChild(el("dt", "Public ID"));
      fields.appendChild(el("dd", (data && data.publicId) || "—"));
    }
    box.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function verify(publicId, token) {
    var url = "/api/verify/" + encodeURIComponent(publicId) + "?t=" + encodeURIComponent(token || "");
    var res = await fetch(url, { headers: { Accept: "application/json" } });
    var data = await res.json().catch(function () { return null; });
    if (res.status === 400) {
      render({ valid: false, reason: "not_found", publicId: publicId });
      return;
    }
    if (res.status === 429) {
      render({ valid: false, reason: "rate_limited", publicId: publicId });
      return;
    }
    if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Verification request failed.");
    render(data);
  }

  /* --- Camera scanning (optional, graceful fallback) --- */
  var stream = null, raf = null;
  function stopScan() {
    if (raf) cancelAnimationFrame(raf); raf = null;
    if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    $("scan-box").hidden = true;
    $("scan-btn").textContent = "Start camera scan";
    $("scan-btn").disabled = false;
  }

  async function startScan() {
    var status = $("scan-status");
    if (!window.isSecureContext) {
      status.textContent = "Camera scanning needs a secure page (https or http://localhost). Opening the QR link directly works without a camera.";
      return;
    }
    if (typeof window.jsQR !== "function") {
      status.textContent = "The QR scanner library could not be loaded (offline?). Opening the QR link directly works without a camera.";
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    } catch (err) {
      status.textContent = "Camera unavailable (" + (err && err.name ? err.name : "error") + "). Opening the QR link directly works without a camera.";
      return;
    }
    var video = $("scan-video");
    video.srcObject = stream;
    $("scan-box").hidden = false;
    $("scan-btn").textContent = "Stop scan";
    $("scan-btn").disabled = true;
    await video.play().catch(function () { /* frame loop below tolerates a paused video */ });
    var canvas = document.createElement("canvas");
    var ctx = canvas.getContext("2d", { willReadFrequently: true });
    status.textContent = "Point your camera at the student's QR code…";

    function tick() {
      raf = requestAnimationFrame(tick);
      if (!stream || video.readyState !== video.HAVE_ENOUGH_DATA) return;
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      if (!canvas.width || !canvas.height) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      var img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      var code = window.jsQR(img.data, img.width, img.height);
      if (code && code.data) {
        stopScan();
        status.textContent = "QR code detected — verifying…";
        try {
          var scanned = new URL(code.data);
          var id = scanned.searchParams.get("id");
          var t = scanned.searchParams.get("t");
          if (id && t) { $("m-public-id").value = id; $("m-token").value = t; verify(id, t).catch(function (e) { status.textContent = e.message; }); }
          else { status.textContent = "Scanned code is not a JU-SmartID verification link."; }
        } catch {
          status.textContent = "Scanned code is not a JU-SmartID verification link.";
        }
      }
    }
    tick();
  }

  document.addEventListener("DOMContentLoaded", function () {
    var id = params.get("id") || "";
    var t = params.get("t") || "";
    if (id) $("m-public-id").value = id;
    if (t) $("m-token").value = t;
    if (id && t) {
      verify(id, t).catch(function (err) {
        $("result-box").hidden = false;
        $("result-box").className = "card verify-result invalid";
        $("result-title").textContent = "Verification unavailable";
        $("result-text").textContent = err.message;
      });
    }

    $("manual-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = $("manual-submit");
      btn.disabled = true;
      verify($("m-public-id").value.trim(), $("m-token").value.trim())
        .catch(function (err) {
          $("result-box").hidden = false;
          $("result-box").className = "card verify-result invalid";
          $("result-icon").textContent = "✕";
          $("result-title").textContent = "Verification unavailable";
          $("result-text").textContent = err.message;
        })
        .finally(function () { btn.disabled = false; });
    });

    $("scan-btn").addEventListener("click", function () {
      if (stream) stopScan(); else startScan();
    });
  });
})();
