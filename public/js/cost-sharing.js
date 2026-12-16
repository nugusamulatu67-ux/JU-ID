/* JU-SmartID — student cost sharing (Phase 2).
   GET /api/student/cost-sharing — active form, history
   POST /api/student/cost-sharing/form — create draft
   GET/PATCH /api/student/cost-sharing/form/[id] — detail + update
   POST /api/student/cost-sharing/form/[id]/submit — submit for review
*/
(function () {
  "use strict";

  function $(id) { return document.getElementById(id); }
  function text(id, value) { $(id).textContent = value == null || value === "" ? "—" : String(value); }

  function showError(id, msg) { var b = $(id); b.textContent = msg; b.hidden = false; }
  function hide(id) { $(id).hidden = true; }

  function statusClass(status) {
    var done = ["approved", "completed", "active"].indexOf(status) >= 0;
    var bad = ["rejected", "inactive"].indexOf(status) >= 0;
    return "badge " + (done ? "done" : bad ? "" : "next");
  }

  async function api(path, opts) {
    var res = await fetch(path, Object.assign({ headers: { Accept: "application/json" } }, opts || {}));
    var data = await res.json().catch(function () { return null; });
    if (!res.ok || !data || !data.ok) throw new Error(data && data.error ? data.error.message : "Request failed (" + res.status + ").");
    return data;
  }

  var formId = null;
  var currentForm = null;

  function field(label, name, type, value, placeholder, required) {
    var wrap = document.createElement("div");
    wrap.className = "field";
    var lab = document.createElement("label");
    lab.textContent = label;
    if (required) lab.innerHTML = label + ' <span style="color:var(--error)">*</span>';
    wrap.appendChild(lab);
    var el;
    if (type === "select") {
      el = document.createElement("select");
      el.name = name;
      (placeholder || []).forEach(function (o) {
        var opt = document.createElement("option");
        opt.value = o.value;
        opt.textContent = o.label;
        if (o.selected) opt.selected = true;
        el.appendChild(opt);
      });
    } else if (type === "checkbox") {
      el = document.createElement("input");
      el.type = "checkbox";
      el.name = name;
      el.value = "1";
      if (value) el.checked = true;
      wrap.style.display = "flex";
      wrap.style.alignItems = "center";
      wrap.style.gap = "0.5rem";
      var box = document.createElement("div");
      box.style.display = "flex"; box.style.alignItems = "center"; box.style.gap = "0.5rem";
      box.appendChild(el);
      var lab2 = document.createElement("label");
      lab2.textContent = label;
      lab2.style.margin = "0";
      lab2.style.fontWeight = "700";
      lab2.style.color = "var(--ju-deep-blue)";
      box.appendChild(lab2);
      wrap.innerHTML = "";
      wrap.appendChild(box);
      return wrap;
    } else {
      el = document.createElement("input");
      el.type = type;
      el.name = name;
      el.value = value || "";
      if (placeholder) el.placeholder = placeholder;
    }
    el.required = !!required;
    wrap.appendChild(el);
    return wrap;
  }

  function loadEditSections(form) {
    var container = $("cs-edit-sections");
    container.textContent = "";

    // Section B
    var secB = document.createElement("fieldset");
    secB.innerHTML = "<legend style=\"color:var(--ju-deep-blue);font-weight:800\">Section B — Personal details</legend>";
    secB.appendChild(field("Date of birth", "dateOfBirth", "date", form.dateOfBirth, null, false));
    secB.appendChild(field("Gender", "gender", "select", form.gender, [
      { value: "", label: "Select" },
      { value: "male", label: "Male" },
      { value: "female", label: "Female" },
      { value: "other", label: "Other" }
    ], false));
    secB.appendChild(field("Nationality", "nationality", "text", form.nationality, "Ethiopian", false));
    secB.appendChild(field("Marital status", "maritalStatus", "select", form.maritalStatus, [
      { value: "", label: "Select" },
      { value: "single", label: "Single" },
      { value: "married", label: "Married" },
      { value: "divorced", label: "Divorced" },
      { value: "widowed", label: "Widowed" }
    ], false));
    secB.appendChild(field("Phone number", "phoneNumber", "tel", form.phoneNumber, "+251 9…", false));
    secB.appendChild(field("Home address", "homeAddress", "text", form.homeAddress, "P.O. Box…, Jimma", false));
    container.appendChild(secB);

    // Section C
    var secC = document.createElement("fieldset");
    secC.innerHTML = "<legend style=\"color:var(--ju-deep-blue);font-weight:800\">Section C — Parents / guardian</legend>";
    secC.appendChild(field("Father full name", "fatherName", "text", form.fatherName, null, false));
    secC.appendChild(field("Father occupation", "fatherOccupation", "text", form.fatherOccupation, null, false));
    secC.appendChild(field("Father phone", "fatherPhone", "tel", form.fatherPhone, null, false));
    secC.appendChild(field("Father email", "fatherEmail", "email", form.fatherEmail, null, false));
    secC.appendChild(field("Mother full name", "motherName", "text", form.motherName, null, false));
    secC.appendChild(field("Mother occupation", "motherOccupation", "text", form.motherOccupation, null, false));
    secC.appendChild(field("Mother phone", "motherPhone", "tel", form.motherPhone, null, false));
    secC.appendChild(field("Mother email", "motherEmail", "email", form.motherEmail, null, false));
    secC.appendChild(field("Guardian full name", "guardianName", "text", form.guardianName, null, false));
    secC.appendChild(field("Guardian relationship", "guardianRelationship", "text", form.guardianRelationship, null, false));
    secC.appendChild(field("Guardian phone", "guardianPhone", "tel", form.guardianPhone, null, false));
    secC.appendChild(field("Guardian email", "guardianEmail", "email", form.guardianEmail, null, false));
    secC.appendChild(field("Family address", "familyAddress", "text", form.familyAddress, null, false));
    secC.appendChild(field("Family size", "familySize", "number", form.familySize, null, false));
    secC.appendChild(field("Dependents count", "dependentsCount", "number", form.dependentsCount, null, false));
    container.appendChild(secC);

    // Section D
    var secD = document.createElement("fieldset");
    secD.innerHTML = "<legend style=\"color:var(--ju-deep-blue);font-weight:800\">Section D — Income &amp; assets</legend>";
    secD.appendChild(field("Family income range", "familyIncomeRange", "select", form.familyIncomeRange, [
      { value: "", label: "Select" },
      { value: "below_500", label: "Below 500 ETB/month" },
      { value: "500_1500", label: "500–1,500 ETB/month" },
      { value: "1500_3000", label: "1,500–3,000 ETB/month" },
      { value: "above_3000", label: "Above 3,000 ETB/month" }
    ], false));
    secD.appendChild(field("Other income sources", "otherIncomeSources", "text", form.otherIncomeSources, null, false));
    secD.appendChild(field("Assets owned", "assetsOwned", "text", form.assetsOwned, null, false));
    container.appendChild(secD);

    // Section E
    var secE = document.createElement("fieldset");
    secE.innerHTML = "<legend style=\"color:var(--ju-deep-blue);font-weight:800\">Section E — Program &amp; contribution</legend>";
    secE.appendChild(field("Program type", "programType", "select", form.programType, [
      { value: "", label: "Select" },
      { value: "regular", label: "Regular" },
      { value: "extension", label: "Extension" },
      { value: "weekend", label: "Weekend" },
      { value: "summer", label: "Summer" }
    ], false));
    secE.appendChild(field("Tuition category", "tuitionCategory", "select", form.tuitionCategory, [
      { value: "", label: "Select" },
      { value: "government_sponsored", label: "Government sponsored" },
      { value: "private", label: "Private" }
    ], false));
    secE.appendChild(field("Contribution amount (ETB)", "contributionAmount", "number", form.contributionAmount, null, false));
    secE.appendChild(field("Payment method", "paymentMethod", "select", form.paymentMethod, [
      { value: "", label: "Select" },
      { value: "cash", label: "Cash" },
      { value: "bank_transfer", label: "Bank transfer" },
      { value: "mobile_banking", label: "Mobile banking" }
    ], false));
    secE.appendChild(field("Payment reference", "paymentReference", "text", form.paymentReference, null, false));
    container.appendChild(secE);

    // Section G - declaration
    var secG = document.createElement("fieldset");
    secG.innerHTML = "<legend style=\"color:var(--ju-deep-blue);font-weight:800\">Section G — Declaration</legend>";
    var declWrap = document.createElement("div");
    declWrap.className = "field";
    declWrap.style.display = "flex";
    declWrap.style.alignItems = "center";
    declWrap.style.gap = "0.5rem";
    var cb = document.createElement("input");
    cb.type = "checkbox";
    cb.name = "declarationConfirmed";
    cb.value = "1";
    cb.checked = Boolean(form.declarationConfirmed);
    var cblab = document.createElement("label");
    cblab.textContent = "I declare that the information provided is true and accurate to the best of my knowledge.";
    cblab.style.margin = "0";
    cblab.style.fontWeight = "700";
    cblab.style.color = "var(--ju-deep-blue)";
    declWrap.appendChild(cb);
    declWrap.appendChild(cblab);
    secG.appendChild(declWrap);
    container.appendChild(secG);

    // Collect all inputs into a map for serialization
    window.__csInputs = {};
    container.querySelectorAll("input, select").forEach(function (el) {
      window.__csInputs[el.name] = el;
    });
  }

  function gatherInputs() {
    var out = {};
    for (var name in window.__csInputs) {
      var el = window.__csInputs[name];
      if (el.type === "checkbox") {
        out[name] = el.checked;
      } else if (el.type === "number") {
        out[name] = el.value === "" ? null : Number(el.value);
      } else {
        out[name] = el.value === "" ? null : el.value;
      }
    }
    return out;
  }

  async function load() {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    try {
      var data = await api("/api/student/cost-sharing");
      var active = data.activeForm;
      var history = data.history || [];

      var activeSection = $("active-form-section");
      var createSection = $("create-section");
      var editSection = $("edit-section");
      var historySection = $("history-section");

      if (active) {
        formId = active.id;
        currentForm = active;
        activeSection.hidden = false;
        createSection.hidden = true;
        editSection.hidden = true;
        text("cs-tracking", active.trackingNumber);
        text("cs-full-name", active.fullName);
        text("cs-student-id", active.studentId);
        text("cs-department", active.department);
        text("cs-academic-year", active.academicYear);
        text("cs-status", active.status);
        text("cs-submitted-at", active.submittedAt || null);
        var badgeEl = $("cs-status-badge");
        badgeEl.textContent = String(active.status).replace(/_/g, " ");
        badgeEl.className = statusClass(active.status);

        var editBtn = $("cs-edit-btn");
        var submitBtn = $("cs-submit-btn");
        var canEdit = active.status === "draft" || active.status === "requires_correction";
        editBtn.style.display = canEdit ? "inline-block" : "none";
        submitBtn.style.display = (canEdit && active.status !== "submitted") ? "inline-block" : "none";

        editBtn.onclick = function () {
          activeSection.hidden = true;
          editSection.hidden = false;
          loadEditSections(active);
        };
        submitBtn.onclick = async function () {
          hide("page-alert"); hide("page-success");
          submitBtn.disabled = true;
          try {
            await api("/api/student/cost-sharing/form/" + encodeURIComponent(active.id) + "/submit", { method: "POST" });
            var ok = $("page-success"); ok.textContent = "Cost sharing form submitted for review."; ok.hidden = false;
            await load();
          } catch (err) { showError("page-alert", err.message); } finally { submitBtn.disabled = false; }
        };
      } else {
        formId = null;
        currentForm = null;
        activeSection.hidden = true;
        createSection.hidden = false;
        editSection.hidden = true;
      }

      historySection.hidden = history.length === 0;
      var hbody = $("history-rows");
      hbody.textContent = "";
      history.forEach(function (h) {
        var tr = document.createElement("tr");
        tr.appendChild(td(h.trackingNumber || null));
        tr.appendChild(td(badgeText(h.status || null)));
        tr.appendChild(td(h.submittedAt || null));
        tr.appendChild(td(h.reviewedAt || null));
        hbody.appendChild(tr);
      });

      $("cs-body").hidden = false;
    } catch (err) {
      showError("page-alert", err.message || "Could not load cost sharing form.");
    }
  }

  function td(value) { var c = document.createElement("td"); c.textContent = value == null || value === "" ? "—" : String(value); return c; }

  function badgeText(status) {
    var s = document.createElement("span");
    s.textContent = String(status).replace(/_/g, " ");
    s.className = statusClass(status);
    return s;
  }

  document.addEventListener("DOMContentLoaded", async function () {
    var actor = await window.JUSmartIDAuth.loadActor();
    if (!actor) return;
    $("who-name").textContent = actor.fullName;
    load();

    $("cs-create-btn").addEventListener("click", async function () {
      hide("page-alert"); hide("page-success");
      var btn = $("cs-create-btn");
      btn.disabled = true;
      try {
        await api("/api/student/cost-sharing/form", { method: "POST" });
        var ok = $("page-success"); ok.textContent = "Draft cost sharing form created."; ok.hidden = false;
        await load();
      } catch (err) { showError("page-alert", err.message); } finally { btn.disabled = false; }
    });

    $("cs-edit-cancel").addEventListener("click", function () {
      editSection.hidden = true;
      activeSection.hidden = false;
      load();
    });

    $("cs-edit-save").addEventListener("click", async function () {
      hide("page-alert"); hide("page-success");
      var btn = $("cs-edit-save");
      btn.disabled = true;
      try {
        var payload = gatherInputs();
        await api("/api/student/cost-sharing/form/" + encodeURIComponent(formId), {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(payload),
        });
        var ok = $("page-success"); ok.textContent = "Form saved."; ok.hidden = false;
        await load();
      } catch (err) { showError("page-alert", err.message); } finally { btn.disabled = false; }
    });
  });
})();
