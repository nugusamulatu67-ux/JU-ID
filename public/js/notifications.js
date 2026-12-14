/* JU-SmartID — student notification history (Phase 9). */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var PAGE = 10;
  var offset = 0, total = 0;

  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function statusBadge(status) {
    var cls = status === "sent" ? "badge done" : status === "failed" ? "badge" : "badge next";
    return el("span", status, cls);
  }

  async function load() {
    var res = await fetch("/api/student/notifications?limit=" + PAGE + "&offset=" + offset, { headers: { Accept: "application/json" } });
    var data = await res.json().catch(function () { return null; });
    if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Could not load your notifications.");
    total = data.total;
    $("loading").hidden = true;
    $("list-view").hidden = false;
    $("pending-line").textContent = data.pendingCount > 0
      ? data.pendingCount + " notification(s) queued for email delivery."
      : "No notifications are waiting for email delivery.";
    if (data.notifications.length === 0) { $("list-empty").hidden = false; }
    var box = $("list-box");
    box.textContent = "";
    data.notifications.forEach(function (n) {
      var card = el("article", null, "card");
      card.style.marginBottom = "0.75rem";
      var head = el("p");
      head.appendChild(el("strong", n.title));
      head.appendChild(document.createTextNode("  "));
      head.appendChild(statusBadge(n.status));
      card.appendChild(head);
      if (n.body) card.appendChild(el("p", n.body));
      var meta = el("p", n.type.replace(/_/g, " ") + " · " + n.createdAt + (n.sentAt ? " · delivered " + n.sentAt : ""), "mono");
      card.appendChild(meta);
      if (n.relatedRequestRef) {
        var a = el("a", "View request");
        a.href = "/track.html?id=" + n.relatedRequestRef;
        card.appendChild(a);
      }
      box.appendChild(card);
    });
    var page = Math.floor(offset / PAGE) + 1;
    var pages = Math.max(1, Math.ceil(total / PAGE));
    $("page-label").textContent = "Page " + page + " of " + pages + " (" + total + " total)";
    $("prev-btn").disabled = offset <= 0;
    $("next-btn").disabled = offset + PAGE >= total;
  }

  document.addEventListener("DOMContentLoaded", async function () {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    $("who-name").textContent = actor.fullName;
    try { await load(); } catch (err) {
      $("loading").hidden = true;
      var b = $("page-alert"); b.textContent = err.message; b.hidden = false;
    }
    $("prev-btn").addEventListener("click", function () { offset = Math.max(0, offset - PAGE); load(); });
    $("next-btn").addEventListener("click", function () { offset += PAGE; load(); });
  });
})();
