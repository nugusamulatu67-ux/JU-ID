/* JU-SmartID — high-resolution digital ID card download (Phase 17).
   Redraws the JU card design on a 3x canvas (2940x1653) directly from the
   student's live card data — same header, fields, QR and footer as the
   on-screen card — then exports PNG (lossless) or JPEG (smaller file).
   Nothing is rendered server-side and no screenshot is taken, so the
   downloaded copy stays perfectly sharp at any size. */
(function () {
  "use strict";

  var W = 980;
  var H = 551;
  var SCALE = 3;
  var NAVY = "#014083";
  var NAVY_DARK = "#012a5c";
  var GOLD = "#f2b705";
  var SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
  var SERIF = 'Georgia, "Times New Roman", serif';

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function loadImage(src, cors) {
    return new Promise(function (resolve) {
      if (!src) { resolve(null); return; }
      var img = new Image();
      if (cors) img.crossOrigin = "anonymous";
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = src;
    });
  }

  function drawCover(ctx, img, x, y, w, h) {
    var scale = Math.max(w / img.width, h / img.height);
    var dw = img.width * scale;
    var dh = img.height * scale;
    ctx.drawImage(img, x - (dw - w) / 2, y - (dh - h) / 2, dw, dh);
  }

  function wrapText(ctx, text, maxWidth) {
    var words = String(text || "—").split(/\s+/).filter(Boolean);
    if (!words.length) return ["—"];
    var lines = [];
    var current = words[0];
    for (var i = 1; i < words.length; i += 1) {
      var trial = current + " " + words[i];
      if (ctx.measureText(trial).width <= maxWidth) { current = trial; }
      else { lines.push(current); current = words[i]; }
    }
    lines.push(current);
    return lines;
  }

  function initialsOf(name) {
    var parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "?";
    return (parts[0].charAt(0) + (parts.length > 1 ? parts[parts.length - 1].charAt(0) : "")).toUpperCase();
  }

  function setLetterSpacing(ctx, value) {
    try { ctx.letterSpacing = value; } catch (err) { /* older browsers */ }
  }

  /** Draw text following the upper arc of a circle (left -> right over the top). */
  function drawArcText(ctx, text, cx, cy, radius, fontSize) {
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${fontSize}px Georgia,"Times New Roman",serif`;
    ctx.fillStyle = "#292033";
    var n = text.length;
    if (n === 0) { ctx.restore(); return; }
    var charW = fontSize * 0.55;
    var sweep = (charW * n) / radius;
    var step = sweep / n;
    for (var i = 0; i < n; i += 1) {
      var a = Math.PI - (i + 0.5) * step;
      if (a < 0) break;
      var x = cx + Math.cos(a) * radius;
      var y = cy + Math.sin(a) * radius;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a - Math.PI / 2);
      ctx.fillText(text[i], 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * card: { fullName, studentId, department, academicYear, profilePhotoUrl,
   *         publicId, status, issuedAt, expiresAt, qrDataUrl }
   * format: "png" | "jpg"
   */
  async function downloadDigitalIdCard(card, format) {
    if (!card || !card.qrDataUrl) throw new Error("The QR code is not available for download yet. Please reload the page.");
    var mime = format === "jpg" ? "image/jpeg" : "image/png";
    var ext = format === "jpg" ? "jpg" : "png";

    var logoImg = await loadImage("/img/ju-logo.jpg", true);
    // Student photos are external https URLs; most hosts send no CORS
    // headers, so browsers refuse to draw them on canvas (the download
    // would silently fall back to initials). Load the photo through the
    // same-origin session-checked proxy (/api/student/profile-photo),
    // which re-serves the student's own registered photo.
    var photoSrc = null;
    if (card.profilePhotoUrl) {
      photoSrc = String(card.profilePhotoUrl).charAt(0) === "/" ? String(card.profilePhotoUrl) : "/api/student/profile-photo";
    }
    var photoImg = photoSrc ? await loadImage(photoSrc, true) : null;
    var qrImg = await loadImage(card.qrDataUrl, false);
    if (!qrImg) throw new Error("The QR code image could not be loaded for download. Please reload the page.");

    var canvas = document.createElement("canvas");
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    var ctx = canvas.getContext("2d");
    ctx.scale(SCALE, SCALE);

    // Card outline clip (rounded corners). Saved so the outer border can
    // be stroked against the full canvas at the end.
    ctx.save();
    rr(ctx, 0, 0, W, H, 18);
    ctx.clip();

    var headerH = 132;
    var footerH = 80;
    var footerY = H - footerH;
    var mainH = footerY - headerH;

    /* ---------- Header ---------- */
    var headerGrad = ctx.createLinearGradient(0, 0, W, 0);
    headerGrad.addColorStop(0, NAVY_DARK);
    headerGrad.addColorStop(0.55, NAVY);
    headerGrad.addColorStop(1, "#0160b4");
    ctx.fillStyle = headerGrad;
    ctx.fillRect(0, 0, W, headerH);

    // Royal-blue curve (CSS ::before) and gold curve (::after), top right.
    var blueGlow = ctx.createRadialGradient(W - 90, -20, 10, W - 90, -20, 190);
    blueGlow.addColorStop(0, "#2b7cd3");
    blueGlow.addColorStop(0.78, NAVY);
    ctx.fillStyle = blueGlow;
    ctx.beginPath(); ctx.ellipse(W - 70, -40, 170, 115, 0, 0, Math.PI * 2); ctx.fill();

    var goldGrad = ctx.createLinearGradient(W - 260, -60, W - 20, 90);
    goldGrad.addColorStop(0, "#f7c948");
    goldGrad.addColorStop(1, "#d9a400");
    ctx.fillStyle = goldGrad;
    ctx.beginPath(); ctx.ellipse(W - 140, -25, 125, 78, 0, 0, Math.PI * 2); ctx.fill();

    // Emblem + motto ribbon (brand column).
    var colX = 28;
    var colW = 118;
    var colCenter = colX + colW / 2;
    if (logoImg) {
      ctx.save();
      rr(ctx, colCenter - 31, 16, 62, 62, 12);
      ctx.clip();
      ctx.fillStyle = "#fff";
      ctx.fillRect(colCenter - 31, 16, 62, 62);
      drawCover(ctx, logoImg, colCenter - 31, 16, 62, 62);
      ctx.restore();
    }
    ctx.font = `700 8px ${SANS}`;
    var motto = "We are in the Community";
    var mottoW = ctx.measureText(motto).width + 16;
    rr(ctx, colCenter - mottoW / 2, 84, mottoW, 15, 3);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.fillStyle = NAVY;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(motto, colCenter, 92);

    // White divider + university name.
    var dividerX = colX + colW + 18;
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.fillRect(dividerX, 14, 2, headerH - 28);

    var uniX = dividerX + 18;
    ctx.textAlign = "left";
    ctx.shadowColor = "rgba(0,0,0,0.3)";
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#fff";
    try { ctx.shadowBlur = 6; ctx.shadowOffsetY = 2; } catch (err) { /* ignore */ }
    ctx.font = `700 32px ${SERIF}`;
    setLetterSpacing(ctx, "3.8px");
    ctx.fillText("JIMMA UNIVERSITY", uniX, 70);
    ctx.font = `600 13.5px ${SANS}`;
    setLetterSpacing(ctx, "1.1px");
    ctx.fillText("DIGITAL STUDENT IDENTIFICATION CARD", uniX + 2, 98);
    setLetterSpacing(ctx, "0px");
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    /* ---------- Main body ---------- */
    var mainGrad = ctx.createLinearGradient(0, headerH, W, footerY);
    mainGrad.addColorStop(0, "#d9eaf9");
    mainGrad.addColorStop(0.45, "#eef5fd");
    mainGrad.addColorStop(1, "#d3e6f7");
    ctx.fillStyle = mainGrad;
    ctx.fillRect(0, headerH, W, mainH);
    ctx.fillStyle = GOLD;
    ctx.fillRect(0, headerH, W, 3);

    // Soft corner glows behind the content (blue top-right, gold bottom-left).
    var glowBlue = ctx.createRadialGradient(W - 10, headerH + 10, 5, W - 10, headerH + 10, 170);
    glowBlue.addColorStop(0, "rgba(2,96,180,0.3)");
    glowBlue.addColorStop(1, "rgba(2,96,180,0)");
    ctx.fillStyle = glowBlue;
    ctx.fillRect(W - 200, headerH, 200, 180);
    var glowGold = ctx.createRadialGradient(10, footerY - 10, 5, 10, footerY - 10, 190);
    glowGold.addColorStop(0, "rgba(242,183,5,0.35)");
    glowGold.addColorStop(1, "rgba(242,183,5,0)");
    ctx.fillStyle = glowGold;
    ctx.fillRect(0, footerY - 170, 220, 170);

    // Photo / initials.
    var photoX = 28;
    var photoY = headerH + Math.round((mainH - 148) / 2);
    ctx.save();
    ctx.shadowColor = "rgba(1,64,131,0.3)";
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
    rr(ctx, photoX, photoY, 118, 148, 10);
    ctx.fillStyle = "#dbe9f6";
    ctx.fill();
    ctx.restore();
    ctx.save();
    rr(ctx, photoX, photoY, 118, 148, 10);
    ctx.clip();
    if (photoImg) {
      drawCover(ctx, photoImg, photoX, photoY, 118, 148);
    } else {
      var initGrad = ctx.createLinearGradient(photoX, photoY, photoX + 118, photoY + 148);
      initGrad.addColorStop(0, "#0067B8");
      initGrad.addColorStop(1, NAVY_DARK);
      ctx.fillStyle = initGrad;
      ctx.fillRect(photoX, photoY, 118, 148);
      ctx.fillStyle = "#fff";
      ctx.font = `800 34px ${SANS}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(initialsOf(card.fullName), photoX + 59, photoY + 76);
    }
    ctx.restore();
    rr(ctx, photoX, photoY, 118, 148, 10);
    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Gold-to-navy divider next to the photo.
    var div2X = photoX + 118 + 26;
    var divGrad = ctx.createLinearGradient(0, headerH + 24, 0, footerY - 24);
    divGrad.addColorStop(0, GOLD);
    divGrad.addColorStop(1, NAVY);
    ctx.strokeStyle = divGrad;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(div2X, headerH + 24);
    ctx.lineTo(div2X, footerY - 24);
    ctx.stroke();

    // Fields: Name / Program / ID No.
    var fieldsX = div2X + 24;
    var fieldsW = 460;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";

    var fields = [
      { label: "NAME:", value: card.fullName, sub: null },
      { label: "PROGRAM:", value: card.department, sub: card.academicYear || null },
      { label: "ID NO:", value: card.studentId, sub: null },
    ];

    ctx.font = `800 21.6px ${SANS}`;
    var blocks = fields.map(function (f) {
      var lines = wrapText(ctx, f.value, fieldsW);
      var height = 18 + 6 + lines.length * 27 + (f.sub ? 19 : 0) + 16;
      return { field: f, lines: lines, height: height };
    });
    var totalH = blocks.reduce(function (sum, b) { return sum + b.height; }, 0);
    var fieldY = headerH + Math.round((mainH - totalH) / 2);

    blocks.forEach(function (block, idx) {
      var f = block.field;
      ctx.font = `800 15px ${SANS}`;
      ctx.fillStyle = NAVY;
      setLetterSpacing(ctx, "0.8px");
      ctx.fillText(f.label, fieldsX, fieldY + 15);
      setLetterSpacing(ctx, "0px");

      ctx.font = `800 21.6px ${SANS}`;
      ctx.fillStyle = "#0a2a52";
      var valueY = fieldY + 24 + 22;
      block.lines.forEach(function (line) {
        ctx.fillText(line, fieldsX, valueY);
        valueY += 27;
      });

      if (f.sub) {
        ctx.font = `600 13.6px ${SANS}`;
        ctx.fillStyle = "#33587a";
        ctx.fillText(f.sub, fieldsX, valueY + 2);
      }

      if (idx < blocks.length - 1) {
        ctx.strokeStyle = "#9fc3e8";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(fieldsX, fieldY + block.height - 1);
        ctx.lineTo(fieldsX + fieldsW, fieldY + block.height - 1);
        ctx.stroke();
      }
      fieldY += block.height;
    });

    // Registrar seal between student details and QR code.
    var sealW = 92;
    var sealH = 92;
    var sealX = W - 28 - 158 - 18 - sealW;
    var sealY = headerH + Math.round((mainH - sealH) / 2);
    var sealCx = sealX + sealW / 2;
    var sealCy = sealY + sealH / 2;
    // Outer circle.
    ctx.beginPath();
    ctx.arc(sealCx, sealCy, 46, 0, Math.PI * 2);
    ctx.strokeStyle = "#292033";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Inner circle.
    ctx.beginPath();
    ctx.arc(sealCx, sealCy, 30, 0, Math.PI * 2);
    ctx.strokeStyle = "#292033";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Curved "Jimma University" along top arc.
    drawArcText(ctx, "Jimma University", sealCx, sealCy - 12, 32, 8.2);
    // Centered "Office of the Registrar".
    ctx.font = `700 9px Georgia,"Times New Roman",serif`;
    ctx.fillStyle = "#292033";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Office of the", sealCx, sealCy - 4);
    ctx.font = `700 10px Georgia,"Times New Roman",serif`;
    ctx.fillText("Registrar", sealCx, sealCy + 6);

    // QR box.
    var qrBoxW = 158;
    var qrBoxH = 178;
    var qrBoxX = W - 28 - qrBoxW;
    var qrBoxY = headerH + Math.round((mainH - qrBoxH) / 2);
    ctx.save();
    ctx.shadowColor = "rgba(1,64,131,0.18)";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    rr(ctx, qrBoxX, qrBoxY, qrBoxW, qrBoxH, 12);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.restore();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrImg, qrBoxX + 8, qrBoxY + 8, 142, 142);
    ctx.imageSmoothingEnabled = true;
    rr(ctx, qrBoxX, qrBoxY, qrBoxW, qrBoxH, 12);
    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.font = `600 11.5px ${SANS}`;
    ctx.fillStyle = "#33587a";
    ctx.textAlign = "center";
    ctx.fillText("Scan to verify", qrBoxX + qrBoxW / 2, qrBoxY + 8 + 142 + 20);
    ctx.textAlign = "left";

    /* ---------- Footer ---------- */
    var footGrad = ctx.createLinearGradient(0, 0, W, 0);
    footGrad.addColorStop(0, NAVY_DARK);
    footGrad.addColorStop(1, NAVY);
    ctx.fillStyle = footGrad;
    ctx.fillRect(0, footerY, W, footerH);

    var isActive = String(card.status || "active") === "active";
    ctx.font = `800 15px ${SANS}`;
    var statusText = String(card.status || "active");
    var pillW = 10 + 20 + 7 + ctx.measureText(statusText).width + 13;
    var pillX = 28;
    var pillY = footerY + 12;
    rr(ctx, pillX, pillY, pillW, 30, 15);
    ctx.fillStyle = isActive ? "#2e9e4f" : "#7a8794";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(pillX + 20, pillY + 15, 10, 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.fillStyle = isActive ? "#1e7d3c" : "#7a8794";
    ctx.font = `900 13px ${SANS}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("✓", pillX + 20, pillY + 16);
    ctx.fillStyle = "#fff";
    ctx.font = `800 15px ${SANS}`;
    ctx.textAlign = "left";
    ctx.fillText(statusText, pillX + 37, pillY + 16);
    ctx.textBaseline = "alphabetic";

    // Metadata: JU-ID / Issued / Expires separated by thin white dividers.
    var metaX = pillX + pillW + 18;
    var metaY = footerY + 32;
    var items = [
      { label: "JU-ID:", value: String(card.publicId || "—").replace(/^JU-ID-/, ""), mono: true },
      { label: "Issued:", value: card.issuedAt || "—", mono: false },
      { label: "Expires:", value: card.expiresAt || "—", mono: false },
    ];
    items.forEach(function (item, idx) {
      ctx.font = `800 14px ${SANS}`;
      var labelW = ctx.measureText(item.label).width;
      ctx.fillStyle = "#fff";
      ctx.fillText(item.label, metaX, metaY);
      metaX += labelW + 4;
      ctx.font = item.mono ? `600 14px monospace` : `400 14px ${SANS}`;
      var valueW = ctx.measureText(item.value).width;
      ctx.fillText(item.value, metaX, metaY);
      metaX += valueW;
      if (idx < items.length - 1) {
        metaX += 14;
        ctx.strokeStyle = "rgba(255,255,255,0.65)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(metaX, metaY - 11);
        ctx.lineTo(metaX, metaY + 5);
        ctx.stroke();
        metaX += 15;
      }
    });

    // Website row: blue rules, globe icon, www.ju.edu.et.
    var siteY = footerY + 60;
    ctx.font = `700 14px ${SANS}`;
    var siteText = "www.ju.edu.et";
    var siteTextW = ctx.measureText(siteText).width;
    var groupW = 16 + 10 + siteTextW;
    var groupX = Math.round((W - groupW) / 2);
    ctx.strokeStyle = "#2b7cd3";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(28, siteY);
    ctx.lineTo(groupX - 10, siteY);
    ctx.moveTo(groupX + groupW + 10, siteY);
    ctx.lineTo(W - 28, siteY);
    ctx.stroke();

    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(groupX + 8, siteY, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(groupX + 8, siteY, 3.4, 8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(groupX, siteY);
    ctx.lineTo(groupX + 16, siteY);
    ctx.stroke();

    ctx.fillStyle = "#fff";
    ctx.fillText(siteText, groupX + 26, siteY + 5);

    // Demonstration label.
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.font = `700 11px ${SANS}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("DEMO — NOT VALID", W / 2, footerY + 72);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";

    // Outer border (drawn last, over the clipped edges).
    ctx.restore();
    rr(ctx, 1.5, 1.5, W - 3, H - 3, 18);
    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 3;
    ctx.stroke();

    var blob = await new Promise(function (resolve) {
      canvas.toBlob(resolve, mime, format === "jpg" ? 0.92 : undefined);
    });
    if (!blob) throw new Error("The download could not be generated. Please try again.");

    var safeId = String(card.publicId || "digital-id").replace(/[^A-Za-z0-9-]/g, "");
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = `JU-SmartID-${safeId}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  window.JUSmartIDCardDownload = downloadDigitalIdCard;
})();
