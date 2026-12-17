/* JU-SmartID — public laptop verification. No session required.
   Enter a serial number (or scan a QR code encoding it) to check laptop
   ownership. Only approved & active registrations verify publicly. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };

  var REASONS = {
    valid: "This laptop is registered and approved in the JU-SmartID system.",
    not_found: "No laptop with this serial number is registered.",
    pending: "This laptop is registered but not yet approved by an administrator.",
    deactivated: "This laptop registration was deactivated and no longer verifies.",
    rejected: "This laptop registration was rejected.",
    student_inactive: "The owner's account is not currently active, so this laptop does not verify.",
    rate_limited: "Too many verification attempts from this network. Please wait about a minute and try again.",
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
    var initials = $("result-initials");
    fields.textContent = "";
    box.hidden = false;

    if (data && data.valid) {
      box.className = "card verify-result valid";
      $("result-icon").textContent = "✓";
      $("result-title").textContent = "Laptop verified";
      $("result-text").textContent = REASONS.valid;
      photoWrap.hidden = false;

      var owner = data.laptop && data.laptop.owner;
      var initialsText = owner && owner.fullName ? initialsOf(owner.fullName) : "?";
      var initialsEl = $("result-initials");
      var photoImg = $("result-photo-img");

      if (owner && owner.profilePhotoUrl) {
        initialsEl.hidden = true;
        photoImg.hidden = false;
        photoImg.src = owner.profilePhotoUrl;
        photoImg.onerror = function () {
          photoImg.hidden = true;
          initialsEl.hidden = false;
          initialsEl.textContent = initialsText;
        };
      } else {
        photoImg.hidden = true;
        initialsEl.hidden = false;
        initialsEl.textContent = initialsText;
      }

      var rows = [
        ["Serial number", data.serial || "—"],
        ["Brand", (data.laptop && data.laptop.brand) || "—"],
        ["Model", (data.laptop && data.laptop.model) || "—"],
        ["Status", (data.laptop && data.laptop.status) || "approved"],
        ["Owner name", (data.laptop && data.laptop.owner && data.laptop.owner.fullName) || "—"],
        ["Owner student ID", (data.laptop && data.laptop.owner && data.laptop.owner.studentId) || "—"],
        ["Department", (data.laptop && data.laptop.owner && data.laptop.owner.department) || "—"],
        ["Academic year", (data.laptop && data.laptop.owner && data.laptop.owner.academicYear) || "—"],
      ];
      rows.forEach(function (r) {
        fields.appendChild(el("dt", r[0]));
        fields.appendChild(el("dd", r[1]));
      });
    } else {
      box.className = "card verify-result invalid";
      photoWrap.hidden = true;
      $("result-icon").textContent = "✕";
      $("result-title").textContent = "This laptop does not verify";
      $("result-text").textContent = (data && REASONS[data.reason]) || "The serial could not be verified.";
      fields.appendChild(el("dt", "Serial number"));
      fields.appendChild(el("dd", (data && data.serial) || "—"));
    }
    box.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function verify(serial) {
    var url = "/api/verify-laptop?serial=" + encodeURIComponent(serial);
    var res = await fetch(url, { headers: { Accept: "application/json" } });
    var data = await res.json().catch(function () { return null; });
    if (res.status === 400) {
      render({ valid: false, reason: "not_found", serial: serial });
      return;
    }
    if (res.status === 429) {
      render({ valid: false, reason: "rate_limited", serial: serial });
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
      status.textContent = "Camera scanning needs a secure page (https or http://localhost). Entering the serial directly works without a camera.";
      return;
    }
    if (typeof window.jsQR !== "function") {
      status.textContent = "The QR scanner library could not be loaded (offline?). Entering the serial directly works without a camera.";
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    } catch (err) {
      status.textContent = "Camera unavailable (" + (err && err.name ? err.name : "error") + "). Entering the serial directly works without a camera.";
      return;
    }
    var video = $("scan-video");
    video.srcObject = stream;
    $("scan-box").hidden = false;
    $("scan-btn").textContent = "Stop scan";
    $("scan-btn").disabled = true;
    await video.play().catch(function () { });
    var canvas = document.createElement("canvas");
    var ctx = canvas.getContext("2d", { willReadFrequently: true });
    status.textContent = "Point your camera at the serial number QR code…";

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
          var serial = scanned.searchParams.get("serial") || scanned.searchParams.get("q") || code.data.trim();
          if (serial) { $("m-serial").value = serial; verify(serial).catch(function (e) { status.textContent = e.message; }); }
          else { status.textContent = "Scanned code does not contain a serial number."; }
        } catch {
          var serial = code.data.trim();
          if (serial) { $("m-serial").value = serial; verify(serial).catch(function (e) { status.textContent = e.message; }); }
          else { status.textContent = "Scanned code does not contain a serial number."; }
        }
      }
    }
    tick();
  }

  document.addEventListener("DOMContentLoaded", function () {
    $("manual-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = $("manual-submit");
      btn.disabled = true;
      verify($("m-serial").value.trim())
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
