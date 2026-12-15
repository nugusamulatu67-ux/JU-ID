/* JU-SmartID — Jimma University Office of the Registrar seal (demo).
   Single shared source so the on-screen card and the downloaded PNG/JPG
   render identically: two concentric circles, curved "Jimma University"
   along the top arc, centred "Office of the Registrar" inside, all in
   blue (#014083). No Ethiopian-script inscription is added because the
   exact wording is unavailable (nothing is invented). */
(function () {
  "use strict";
  var COLOR = "#014083";

  function esc(t) {
    return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function sealSvg() {
    return [
      '<svg width="100" height="100" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Jimma University Office of the Registrar seal (demo)">',
      '  <defs><path id="sealArc" d="M 12,50 A 38,38 0 0,1 88,50"/></defs>',
      '  <circle cx="50" cy="50" r="48" fill="none" stroke="' + esc(COLOR) + '" stroke-width="1.6"/>',
      '  <circle cx="50" cy="50" r="32" fill="none" stroke="' + esc(COLOR) + '" stroke-width="1.6"/>',
      '  <text fill="' + esc(COLOR) + '" font-family="Georgia,\'Times New Roman\',serif" font-weight="700" font-size="7.6" letter-spacing="0.6">',
      '    <textPath href="#sealArc" startOffset="16%" text-anchor="middle">Jimma University</textPath>',
      '  </text>',
      '  <text x="50" y="45" text-anchor="middle" fill="' + esc(COLOR) + '" font-family="Georgia,\'Times New Roman\',serif" font-weight="700" font-size="8.6">Office of the</text>',
      '  <text x="50" y="56" text-anchor="middle" fill="' + esc(COLOR) + '" font-family="Georgia,\'Times New Roman\',serif" font-weight="700" font-size="9.6">Registrar</text>',
      "</svg>"
    ].join("\n");
  }

  function sealDataUri() {
    return "data:image/svg+xml;utf8," + encodeURIComponent(sealSvg());
  }

  window.JUSmartIDSeal = { svg: sealSvg, dataUri: sealDataUri };
})();
