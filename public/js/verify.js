/* JU-SmartID — identity verification page (Phase 5).
   Step 1: email OTP (or clearly-labelled DEMO code when email is unconfigured).
   Step 2: SIMULATED liveness — MediaPipe FaceLandmarker blink detection in the
   browser when available, otherwise a labelled simulated fallback. Video never
   leaves the device; only evidence counts are posted to the server. */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var BLINKS_REQUIRED = 2;

  var state = {
    stream: null,
    landmarker: null,
    rafId: null,
    lastVideoTime: -1,
    eyesClosedFrames: 0,
    eyesClosed: false,
    realBlinks: 0,
    faceSeen: false,
    simulatedBlinks: 0,
    usingFallback: false,
    running: false,
  };

  function showError(id, message) { var b = $(id); b.textContent = message; b.hidden = false; }
  function hide(id) { $(id).hidden = true; }
  function setPrompt(msg) { $("liveness-prompt").textContent = msg; }
  function setProgress() {
    var n = state.usingFallback ? state.simulatedBlinks : state.realBlinks;
    $("liveness-progress").textContent = "Blinks detected: " + n + " / " + BLINKS_REQUIRED;
    if (n >= BLINKS_REQUIRED) $("complete-liveness-btn").disabled = false;
  }

  function unlockLiveness() {
    $("step-otp").classList.add("done");
    $("step-liveness").hidden = false;
  }

  function showDone(detail) {
    stopCamera();
    $("step-otp").hidden = true;
    $("step-liveness").hidden = true;
    $("done-detail").textContent = detail;
    $("step-done").hidden = false;
  }

  async function api(path, options) {
    var res = await fetch(path, Object.assign({ headers: { Accept: "application/json" } }, options || {}));
    var data = await res.json().catch(function () { return null; });
    return { res: res, data: data };
  }

  /* ---------------- Step 1: OTP ---------------- */
  $("request-otp-btn").addEventListener("click", async function () {
    hide("page-alert");
    var btn = $("request-otp-btn");
    btn.disabled = true; btn.textContent = "Sending…";
    try {
      var out = await api("/api/identity/request-otp", { method: "POST" });
      if (!out.res.ok || !out.data || !out.data.ok) {
        throw new Error(out.data && out.data.error ? out.data.error.message : "Could not send a code. Try again.");
      }
      if (out.data.demoOtp) {
        $("demo-otp-value").textContent = out.data.demoOtp;
        $("demo-otp-box").hidden = false;
      } else {
        $("demo-otp-box").hidden = true;
      }
      var note = $("otp-sent-note");
      note.hidden = false;
      note.textContent = "Code sent to " + out.data.email + " (expires " + out.data.expiresAt + " UTC).";
      $("otp-form").hidden = false;
      $("otp-code").focus();
    } catch (err) {
      showError("page-alert", err.message);
    } finally {
      btn.disabled = false; btn.textContent = "Send a new code";
    }
  });

  $("otp-form").addEventListener("submit", async function (event) {
    event.preventDefault();
    hide("otp-alert");
    var code = $("otp-code").value.trim();
    var btn = $("otp-submit");
    btn.disabled = true; btn.textContent = "Verifying…";
    try {
      var out = await api("/api/identity/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ code: code }),
      });
      if (!out.res.ok || !out.data || !out.data.ok) {
        var msg = out.data && out.data.error ? out.data.error.message : "Incorrect code.";
        if (out.data && out.data.error && typeof out.data.error.attemptsRemaining === "number") {
          msg += " Attempts remaining: " + out.data.error.attemptsRemaining + ".";
        }
        throw new Error(msg);
      }
      unlockLiveness();
      $("otp-form").hidden = true;
      setPrompt("Code accepted. Start the camera check, centre your face, then blink twice.");
      $("start-cam-btn").focus();
    } catch (err) {
      showError("otp-alert", err.message);
    } finally {
      btn.disabled = false; btn.textContent = "Verify code";
    }
  });

  /* ---------------- Step 2: simulated liveness ---------------- */
  var LEFT_EYE = [33, 160, 158, 133, 153, 144];
  var RIGHT_EYE = [362, 385, 387, 263, 373, 380];
  function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
  function eyeAspectRatio(lm, idx) {
    return (dist(lm[idx[1]], lm[idx[5]]) + dist(lm[idx[2]], lm[idx[4]])) / (2 * dist(lm[idx[0]], lm[idx[3]]));
  }

  function setCamStatus(message, isError) {
    var box = $("cam-status");
    if (!box) return;
    box.textContent = message;
    box.className = "alert " + (isError ? "error" : "info");
    box.hidden = false;
  }

  /* Map getUserMedia failures to the exact remedy for that failure mode. */
  function describeCameraError(err) {
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return "Camera is blocked by the browser because this page is not a secure context. " +
        "Open JU-SmartID via http://localhost:3000 (or an https:// address) — browsers refuse camera access on plain-HTTP network addresses. " +
        "The simulated fallback below still works.";
    }
    var name = err && err.name ? err.name : "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      return "Camera permission was denied. Chrome remembers this choice, so no new prompt will appear until you allow it: " +
        "click the camera/tune icon at the left of the address bar → Site settings → Camera → Allow (or visit chrome://settings/content/camera), " +
        "then press “Try camera again”. The simulated fallback below works meanwhile.";
    }
    if (name === "NotFoundError" || name === "OverconstrainedError" || name === "DevicesNotFoundError") {
      return "No camera was found on this device. Connect/enable a webcam, then press “Try camera again” — or use the simulated fallback below.";
    }
    if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
      return "The camera could not be started because it is busy or blocked (another app may be using it). Close other camera apps/tabs, then press “Try camera again” — or use the simulated fallback below.";
    }
    return "Camera could not be started (" + (name || "unknown error") + (err && err.message ? ": " + err.message : "") + "). " +
      "Check browser camera permission in the address bar, then press “Try camera again” — or use the simulated fallback below.";
  }

  function enableFallback(reason, scrollToFallback) {
    if (state.usingFallback) {
      if (scrollToFallback) $("sim-fallback").scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    state.usingFallback = true;
    $("sim-fallback").hidden = false;
    if (reason) setPrompt("Simulated fallback enabled (" + reason + "). Perform the blink action and confirm each blink with the button below.");
    setProgress();
    if (scrollToFallback) $("sim-fallback").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function loadLandmarker() {
    var vision = await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs");
    var fileset = await vision.FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
    );
    return vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
        delegate: "CPU",
      },
      runningMode: "VIDEO",
      numFaces: 1,
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: false,
    });
  }

  function detectionLoop(video) {
    if (!state.running || !state.landmarker) return;
    if (video.readyState >= 2 && video.currentTime !== state.lastVideoTime) {
      state.lastVideoTime = video.currentTime;
      try {
        var result = state.landmarker.detectForVideo(video, performance.now());
        var lm = result && result.faceLandmarks && result.faceLandmarks[0];
        if (!lm) {
          state.faceSeen = false;
          if (!state.usingFallback) setPrompt("No face detected — centre your face in the frame.");
        } else {
          state.faceSeen = true;
          var ear = (eyeAspectRatio(lm, LEFT_EYE) + eyeAspectRatio(lm, RIGHT_EYE)) / 2;
          if (ear < 0.17) {
            state.eyesClosed = true;
            state.eyesClosedFrames += 1;
          } else if (state.eyesClosed) {
            if (state.eyesClosedFrames >= 1 && state.eyesClosedFrames <= 25) {
              state.realBlinks += 1;
              setProgress();
              if (state.realBlinks >= BLINKS_REQUIRED) setPrompt("Liveness action complete — you can finish verification.");
              else setPrompt("Blink detected. One more blink please.");
            }
            state.eyesClosed = false;
            state.eyesClosedFrames = 0;
          }
          if (!state.usingFallback && state.realBlinks === 0) setPrompt("Face detected — blink twice for the check.");
        }
      } catch (err) {
        /* transient detection errors are ignored; loop continues */
      }
    }
    state.rafId = requestAnimationFrame(function () { detectionLoop(video); });
  }

  function stopCamera() {
    state.running = false;
    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.rafId = null;
    if (state.stream) { state.stream.getTracks().forEach(function (t) { t.stop(); }); state.stream = null; }
    if (state.landmarker && state.landmarker.close) { try { state.landmarker.close(); } catch (e) { /* ignore */ } }
    state.landmarker = null;
    var video = $("cam-video");
    video.srcObject = null;
    $("cam-placeholder").hidden = false;
    $("stop-cam-btn").hidden = true;
    var startBtn = $("start-cam-btn");
    startBtn.disabled = false;
    startBtn.textContent = "Start camera check";
    setCamStatus("Camera stopped.", false);
  }

  $("start-cam-btn").addEventListener("click", async function () {
    hide("liveness-alert");
    var btn = $("start-cam-btn");
    btn.disabled = true; btn.textContent = "Requesting camera…";
    // Diagnostics first: secure-context / API availability gets its own remedy.
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      var ctxErr = new Error("insecure context or mediaDevices unavailable");
      ctxErr.name = "SecurityError";
      setCamStatus(describeCameraError(ctxErr), true);
      enableFallback("camera unavailable in this browser/context", true);
      btn.disabled = false; btn.textContent = "Try camera again";
      return;
    }
    setCamStatus("Requesting camera permission — allow access when your browser asks…", false);
    if (state.stream) { state.stream.getTracks().forEach(function (t) { t.stop(); }); state.stream = null; }
    try {
      state.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
    } catch (err) {
      // Permission denied / no device / device busy: precise remedy + retry + fallback.
      setCamStatus(describeCameraError(err), true);
      enableFallback("camera access denied/unavailable", true);
      btn.disabled = false; btn.textContent = "Try camera again";
      return;
    }
    try {
      var video = $("cam-video");
      video.muted = true;
      video.playsInline = true;
      video.srcObject = state.stream;
      await video.play();
    } catch (playErr) {
      setCamStatus("Camera stream was received but the preview could not play in this browser. The simulated fallback below is enabled.", true);
      enableFallback("camera preview failed", true);
      btn.disabled = false; btn.textContent = "Try camera again";
      return;
    }
    $("cam-placeholder").hidden = true;
    $("stop-cam-btn").hidden = false;
    btn.textContent = "Restart camera";
    btn.disabled = false;
    state.running = true;
    setCamStatus("Camera is on. Loading face detection…", false);
    setPrompt("Loading face detection…");
    try {
      state.landmarker = await Promise.race([
        loadLandmarker(),
        new Promise(function (_, reject) { setTimeout(function () { reject(new Error("detector load timed out")); }, 15000); }),
      ]);
      setCamStatus("Camera + face detection ready — centre your face, then blink twice.", false);
      setPrompt("Face detection ready — centre your face, then blink twice.");
      detectionLoop(video);
    } catch (err2) {
      // Camera preview stays visible; only the detector is replaced by the fallback.
      setCamStatus("Camera is on, but automatic face detection could not load (network/CDN). Your camera preview is live above — use the simulated fallback buttons to blink-confirm.", true);
      enableFallback("detector unavailable", false);
    }
  });

  $("stop-cam-btn").addEventListener("click", stopCamera);

  $("sim-blink-btn").addEventListener("click", function () {
    state.simulatedBlinks += 1;
    this.textContent = "I blinked (" + state.simulatedBlinks + ")";
    if (state.simulatedBlinks >= BLINKS_REQUIRED) {
      setPrompt("Simulated action confirmed — you can finish verification.");
    }
    setProgress();
  });

  $("complete-liveness-btn").addEventListener("click", async function () {
    hide("liveness-alert");
    var btn = $("complete-liveness-btn");
    btn.disabled = true; btn.textContent = "Recording verification…";
    var evidence = state.usingFallback
      ? { faceDetected: true, blinks: state.simulatedBlinks, simulated: true }
      : { faceDetected: state.faceSeen, blinks: state.realBlinks, simulated: false };
    try {
      var out = await api("/api/identity/complete-liveness", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(evidence),
      });
      if (!out.res.ok || !out.data || !out.data.ok) {
        throw new Error(out.data && out.data.error ? out.data.error.message : "Could not complete verification.");
      }
      var v = out.data.verification;
      showDone(
        "Verified at " + v.verifiedAt + " UTC, valid until " + v.expiresAt + " UTC." +
        (v.simulated ? " Recorded via the simulated fallback (demonstration)." : " Recorded via in-browser simulated liveness detection (demonstration).")
      );
    } catch (err) {
      showError("liveness-alert", err.message);
      btn.disabled = false; btn.textContent = "Complete verification";
    }
  });

  /* ---------------- Resume / already verified ---------------- */
  (async function init() {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    try {
      var out = await api("/api/identity/status");
      if (!out.data || !out.data.ok) return;
      if (out.data.isVerified && out.data.latest) {
        showDone("Already verified until " + out.data.latest.expiresAt + " UTC. Verification is valid for 24 hours from completion.");
      } else if (out.data.pending) {
        unlockLiveness();
        setPrompt("Code already accepted — resume with the camera check below.");
      }
    } catch (err) {
      /* non-fatal: the manual flow remains available */
    }
  })();
})();
