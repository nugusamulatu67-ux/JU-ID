/* JU-SmartID — student view of their registered laptops. Requires student session. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };

  var rowsEl = $("laptops-rows");
  var emptyEl = $("laptops-empty");
  var boxEl = $("laptops-box");
  var alertEl = $("page-alert");

  function showAlert(msg) {
    alertEl.textContent = msg;
    alertEl.hidden = false;
  }

  function statusBadge(status) {
    var label = status.charAt(0).toUpperCase() + status.slice(1);
    var cls = status === "approved" ? "badge done" : status === "pending" ? "badge next" : "badge";
    return '<span class="badge ' + cls + '">' + label + "</span>";
  }

  async function load() {
    try {
      var res = await fetch("/api/student/laptop-registrations", { headers: { Accept: "application/json" } });
      if (res.status === 401 || res.status === 403) {
        window.location.replace("/login.html");
        return;
      }
      if (!res.ok) throw new Error("Failed to load laptops.");
      var data = await res.json();
      if (!data || !data.ok) throw new Error(data && data.error ? data.error.message : "Failed to load laptops.");

      var laptops = data.laptops || [];
      if (!laptops.length) {
        emptyEl.hidden = false;
        return;
      }
      emptyEl.hidden = true;
      boxEl.hidden = false;

      laptops.forEach(function (l) {
        var tr = document.createElement("tr");
        tr.innerHTML =
          "<td><span class='mono'>" + (l.serialNumber || "—") + "</span></td>" +
          "<td>" + (l.brand || "—") + "</td>" +
          "<td>" + (l.model || "—") + "</td>" +
          "<td>" + statusBadge(l.status) + "</td>" +
          "<td>" + (l.createdAt ? l.createdAt.slice(0, 10) : "—") + "</td>";
        rowsEl.appendChild(tr);
      });
    } catch (err) {
      showAlert(err.message || "Failed to load laptops.");
    }
  }

  document.addEventListener("DOMContentLoaded", load);
})();
