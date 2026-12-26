const $ = (id) => document.getElementById(id);
const form = $("enter");

const DEDUCTIONS = ["accommodation", "amenities", "advance", "loan", "absence", "damage", "overpayment",
  "work_pass_costs", "cpf", "cooperative", "other"];
const DAY_KINDS = ["normal", "holiday", "rest"];
// From https://www.mom.gov.sg/employment-practices/public-holidays, for people whose rest day is
// Sunday: a holiday on a Sunday moves to the Monday. Add 2028 when it is published.
const HOLIDAYS = new Set(["2026-01-01", "2026-02-17", "2026-02-18", "2026-03-21", "2026-04-03", "2026-05-01",
  "2026-05-27", "2026-06-01", "2026-08-10", "2026-11-09", "2026-12-25",
  "2027-01-01", "2027-02-06", "2027-02-08", "2027-03-10", "2027-03-26", "2027-05-01",
  "2027-05-17", "2027-05-20", "2027-08-09", "2027-10-28", "2027-12-25"]);
const ASK_CONSENT = ["other", "cooperative"];
const CONSENT = { yes: true, no: false };

/** Build an element. Text always goes in as text, never as HTML. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key in el) el[key] = value;
    else el.setAttribute(key, value);
  }
  el.append(...children);
  return el;
}
const money = (text) => "$" + Number(text).toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const typedMoney = (text) => money(text.replace(/[$,\s]/g, "") || 0); // as the server reads it
const choice = (name) => form.elements[name].value;

/* ---------- languages ---------- */

const LANGUAGES = ["en", "bn", "ta"];
const words = Object.fromEntries(await Promise.all(LANGUAGES.map(
  async (code) => [code, await (await fetch(`/static/lang/${code}.json`)).json()])));
let language = "en";

/** Words for `key`. A value can itself need translating: {key, vars}, or {weekday: "2026-11-02"}. */
function t(key, vars = {}) {
  return (words[language][key] ?? words.en[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => {
    const value = vars[name];
    if (value?.key) return t(value.key, value.vars);
    if (value?.weekday) return new Date(value.weekday + "T00:00").toLocaleDateString(language, { weekday: "long" });
    return String(value);
  });
}

/** Set an element's words and remember them, so they change with the language. No key clears it. */
function setText(el, key, vars) {
  delete el.dataset.i18n;
  delete el.dataset.vars;
  if (key) el.dataset.i18n = key;
  if (vars) el.dataset.vars = JSON.stringify(vars);
  el.textContent = key ? t(key, vars) : "";
  return el;
}
const tx = (tag, key, vars, props) => setText(h(tag, props), key, vars);
const link = (href, key) => tx("a", key, null, { href, target: "_blank", rel: "noopener" });
const errorKey = (code) => (words.en["err_" + code] ? "err_" + code : "err_invalid");

function setLanguage(code) {
  language = code;
  document.documentElement.lang = code;
  for (const el of document.querySelectorAll("[data-i18n]")) {
    el.textContent = t(el.dataset.i18n, JSON.parse(el.dataset.vars ?? "{}"));
  }
  for (const el of document.querySelectorAll("[data-i18n-label]")) el.setAttribute("aria-label", t(el.dataset.i18nLabel));
  for (const button of $("languages").children) button.setAttribute("aria-pressed", String(button.value === code));
  $("draft-note").hidden = code === "en";
}

function savedLanguage() {
  let saved = null;
  try { saved = localStorage.getItem("language"); } catch { /* storage is turned off */ }
  return [saved, ...navigator.languages.map((l) => l.split("-")[0])].find((l) => LANGUAGES.includes(l)) ?? "en";
}

/* ---------- entry form ---------- */

function updateVisibility() {
  const on = [choice("pay_type"), choice("overtime_mode")];
  for (const el of form.querySelectorAll("[data-show]")) {
    el.hidden = !el.dataset.show.split(" ").some((name) => on.includes(name));
  }
  setText($("basic-label"), choice("pay_type") === "daily" ? "basic_day" : "basic_month");
  const hasDays = $("shifts").children.length > 0;
  $("fill").hidden = hasDays;
  $("clear-shifts").hidden = !hasDays;
  $("holiday-hint").hidden = !hasDays;
  $("set-break").hidden = !emptyBreaks().length;
}

function removeButton(row, label) {
  const button = tx("button", "remove", null, { type: "button", className: "plain",
    onclick: () => { row.remove(); updateVisibility(); } });
  button.dataset.i18nLabel = label;
  button.setAttribute("aria-label", t(label));
  return button;
}

const field = (key, input, props) => h("label", props, tx("span", key), " ", input);
const options = (list, prefix) => list.map((value) => tx("option", prefix + value, null, { value }));

function addShift({ day = "", start = "", end = "", break_minutes = 0, kind = "normal", unclear = false } = {}) {
  const row = h("li", { className: "shift" });
  const weekday = h("strong");
  const date = h("input", { type: "date", name: "day", value: day });
  const showWeekday = () => {
    if (date.value) setText(weekday, "weekday", { day: { weekday: date.value } });
    else setText(weekday, "new_day");
  };
  const kinds = h("select", { name: "kind" }, ...options(DAY_KINDS, "kind_"));
  kinds.value = kind;
  date.addEventListener("change", showWeekday);
  showWeekday();
  if (unclear) {
    // Goes away once the person has looked at the row and changed or accepted something in it.
    const note = h("p", { className: "check-me" }, tx("span", "check_unclear"), " ",
      tx("button", "it_is_correct", null, { type: "button", className: "plain", onclick: () => note.remove() }));
    row.append(note);
    row.addEventListener("change", () => note.remove(), { once: true });
  }
  row.append(
    h("div", { className: "row-head" }, weekday, removeButton(row, "remove_day")),
    h("div", { className: "grid" },
      field("date", date),
      field("start", h("input", { type: "time", name: "start", value: start })),
      field("end", h("input", { type: "time", name: "end", value: end })),
      field("break_minutes", h("input", { name: "break", inputMode: "numeric", value: String(break_minutes) }))),
    field("day_type", kinds),
    h("p", { className: "error" }));
  $("shifts").append(row);
  return row;
}

function addDeduction({ type = "accommodation", amount = "", written_consent = null } = {}) {
  const row = h("li");
  const select = h("select", { name: "type" }, ...options(DEDUCTIONS, "ded_"));
  select.value = type;
  const consent = h("select", { name: "consent" }, tx("option", "not_sure", null, { value: "unknown" }),
    tx("option", "yes", null, { value: "yes" }), tx("option", "no", null, { value: "no" }));
  consent.value = written_consent === null ? "unknown" : written_consent ? "yes" : "no";
  const ask = field("ded_consent", consent);
  const showAsk = () => { ask.hidden = !ASK_CONSENT.includes(select.value); };
  select.addEventListener("change", showAsk);
  showAsk();
  row.append(
    h("div", { className: "row-head" }, tx("strong", "deduction"), removeButton(row, "remove_deduction")),
    field("ded_for", select),
    field("amount", h("div", { className: "money" },
      h("input", { name: "amount", inputMode: "decimal", autocomplete: "off", value: String(amount) }))),
    ask, h("p", { className: "error" }));
  $("deductions").append(row);
  return row;
}

function fillMonth() {
  const month = $("fill-month").value;
  if (!month) return $("fill-month").focus();
  const [year, number] = month.split("-").map(Number);
  const days = new Date(year, number, 0).getDate();
  for (let d = 1; d <= days; d++) {
    if (new Date(year, number - 1, d).getDay() === 0) continue;
    const day = `${month}-${String(d).padStart(2, "0")}`;
    if (HOLIDAYS.has(day)) addShift({ day, kind: "holiday" });
    else addShift({ day, start: $("fill-start").value,
      end: $("fill-end").value, break_minutes: $("fill-break").value });
  }
  updateVisibility();
}

function readForm() {
  const box = (row, name) => row.querySelector(`[name=${name}]`);
  return {
    pay_type: choice("pay_type"),
    manual_work: choice("manual_work") === "yes",
    migrant_worker: form.elements.migrant_worker.checked,
    final_salary: form.elements.final_salary.checked,
    basic_rate: $("basic_rate").value,
    days_worked: $("days_worked").value,
    allowances: $("allowances").value,
    amount_received: $("amount_received").value,
    overtime_mode: choice("overtime_mode"),
    overtime_hours: $("overtime_hours").value,
    hours_per_day: $("hours_per_day").value,
    public_holidays: $("public_holidays").value,
    holidays_worked: $("holidays_worked").value,
    work_days_per_week: $("work_days_per_week").value,
    shifts: [...$("shifts").children].map((row) => ({
      day: box(row, "day").value, start: box(row, "start").value, end: box(row, "end").value,
      break_minutes: box(row, "break").value, kind: box(row, "kind").value })),
    deductions: [...$("deductions").children].map((row) => ({
      type: box(row, "type").value, amount: box(row, "amount").value,
      written_consent: CONSENT[box(row, "consent").value] ?? null })),
  };
}

function clearErrors() {
  for (const el of form.querySelectorAll(".error")) setText(el);
  for (const el of form.querySelectorAll("[aria-invalid]")) el.removeAttribute("aria-invalid");
}

function showErrors(errors) {
  for (const [name, code] of Object.entries(errors)) {
    const words = errorKey(code);
    const [list, index] = name.split(".");
    if (index !== undefined) {
      const row = $(list).children[index];
      setText(row.querySelector(".error"), words);
      row.querySelector(list === "shifts" ? `[name=${code === "needs_break" ? "break" : "start"}]` : "[name=amount]").setAttribute("aria-invalid", "true");
    } else if ($(name + "-error")) {
      setText($(name + "-error"), words);
    } else if ($(name)) {
      const input = $(name);
      const holder = input.closest(".field");
      const message = holder.querySelector(".error") ?? holder.appendChild(h("p", { className: "error", id: `e-${name}` }));
      setText(message, words);
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", message.id);
    } else {
      setText($("form-error"), words);
    }
  }
  const first = form.querySelector("[aria-invalid]");
  if (first) first.focus();
  else [...form.querySelectorAll(".error")].find((el) => el.textContent)?.scrollIntoView({ block: "center" });
}

/* ---------- photo ---------- */

/** Break boxes left empty on days that have work times. */
const emptyBreaks = () => [...$("shifts").children]
  .filter((row) => row.querySelector("[name=start]").value && !row.querySelector("[name=break]").value.trim())
  .map((row) => row.querySelector("[name=break]"));

function markFromPhoto(input, unclear) {
  const holder = input.closest(".field");
  holder.querySelector(".check-me")?.remove();
  const note = tx("p", unclear ? "check_unclear" : "check_photo", null, { className: "check-me" });
  holder.append(note);
  input.addEventListener("input", () => note.remove(), { once: true });
}

/** Put what the photo reader found into the form. Anything it did not find is left alone. */
function fillFromPhoto(reading) {
  if (reading.pay_type) form.elements.pay_type.value = reading.pay_type;
  for (const name of ["basic_rate", "days_worked", "allowances", "amount_received", "overtime_hours"]) {
    if (reading[name] === null) continue;
    $(name).value = reading[name];
    markFromPhoto($(name), reading.unclear_fields.includes(name));
  }
  if (reading.days.length) {
    form.elements.overtime_mode.value = "timecard";
    const found = new Set(reading.days.map((d) => d.day));
    for (const row of [...$("shifts").children]) { // a new photo replaces the days it shows
      if (found.has(row.querySelector("[name=day]").value)) row.remove();
    }
    for (const d of reading.days) {
      addShift({ day: d.day ?? "", start: d.start ?? "", end: d.end ?? "", break_minutes: d.break_minutes ?? "",
        kind: d.kind === "normal" && HOLIDAYS.has(d.day) ? "holiday" : d.kind, unclear: d.unclear });
    }
  } else if (reading.overtime_hours !== null && !$("shifts").children.length) {
    form.elements.overtime_mode.value = "total";
  }
  if (reading.deductions.length) {
    $("deductions").replaceChildren();
    for (const d of reading.deductions) {
      addDeduction(d).append(tx("p", reading.unclear_fields.includes("deductions") ? "check_unclear" : "check_photo",
        null, { className: "check-me" }));
    }
  }
  updateVisibility();
}

function describe(reading) {
  const amounts = ["basic_rate", "days_worked", "allowances", "amount_received", "overtime_hours"]
    .filter((name) => reading[name] !== null).length + reading.deductions.length;
  const found = [];
  if (reading.days.length) found.push(tx("span", "found_days", { n: reading.days.length }), " ");
  if (amounts) found.push(tx("span", "found_amounts", { n: amounts }), " ");
  return found.length ? [...found, tx("span", "found_check")] : [tx("span", "found_nothing")];
}

async function readPhoto() {
  const file = $("photo").files[0];
  if (!file) return;
  $("photo").value = ""; // so the same photo can be chosen again
  setText($("photo-error"));
  $("photo-status").replaceChildren(tx("span", "photo_reading"));
  $("photo").disabled = true;
  let status = [];
  try {
    const data = new FormData();
    data.append("photo", file);
    const response = await fetch("/api/photo", { method: "POST", body: data });
    const body = await response.json();
    if (body.error) {
      setText($("photo-error"), errorKey(body.error));
    } else {
      clearErrors();
      fillFromPhoto(body.reading);
      status = describe(body.reading);
    }
  } catch {
    setText($("photo-error"), "err_no_connection");
  } finally {
    $("photo-status").replaceChildren(...status);
    $("photo").disabled = false;
  }
}

/* ---------- confirm and result ---------- */

function show(id) {
  for (const view of ["enter", "confirm", "result"]) $(view).hidden = view !== id;
  $(id).querySelector("h1").focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

/** Values are plain text (numbers), or a key to translate. */
const valueCell = (tag, value) => (value?.key ? tx(tag, value.key) : h(tag, {}, value));

function showConfirm(entered, checked) {
  const daily = entered.pay_type === "daily";
  const yesNo = (value) => ({ key: value ? "yes" : "no" });
  const rows = [
    ["row_work", { key: entered.manual_work ? "work_manual" : "work_other" }],
    ["row_migrant", yesNo(entered.migrant_worker)],
    [daily ? "basic_day" : "basic_month", typedMoney(entered.basic_rate)],
  ];
  if (daily) rows.push(["row_days", entered.days_worked]);
  if (daily || entered.overtime_mode === "timecard") rows.push(["row_normal", entered.hours_per_day]);
  if (entered.overtime_mode === "timecard") {
    rows.push(["row_times", String(entered.shifts.filter((s) => s.start).length)]);
  }
  rows.push(["row_ot", String(Number(checked.overtime_hours))]);
  if (daily) rows.push(["ph_month", entered.public_holidays || "0"]);
  rows.push(["ph_worked", checked.holidays_worked]);
  if (!daily && Number(checked.holidays_worked) > 0) rows.push(["week_days", entered.work_days_per_week]);
  if (entered.allowances) rows.push(["row_allowances", typedMoney(entered.allowances)]);
  for (const d of entered.deductions) rows.push(["row_taken", typedMoney(d.amount), { what: { key: "ded_" + d.type } }]);
  if (entered.final_salary) rows.push(["row_final", yesNo(true)]);
  rows.push(["row_received", typedMoney(entered.amount_received)]);
  $("summary").replaceChildren(...rows.map(([key, value, vars]) => h("div", {}, tx("dt", key, vars), valueCell("dd", value))));
  const unclear = entered.overtime_mode === "timecard" ? $("shifts").querySelectorAll(".check-me").length : 0;
  $("unclear-warning").hidden = !unclear;
  setText($("unclear-warning"), "confirm_unclear", { n: unclear });
  $("yes").onclick = () => { showResult(entered, checked); show("result"); };
  show("confirm");
}

function showResult(entered, { result: r, overtime_hours, holidays_worked }) {
  const short = r.status === "possible_shortfall";
  const outcome = { possible_shortfall: "res_short", matches: "res_match", received_more: "res_more" }[r.status];
  $("result").dataset.status = r.status;
  setText($("headline"), outcome, { gap: money(Math.abs(Number(r.difference))) });
  setText($("meaning"), outcome + "_text");

  const daily = entered.pay_type === "daily";
  const hours = Number(overtime_hours);
  const rate = typedMoney(entered.basic_rate);
  const hourly = money(r.hourly_rate);
  const line = (key, value, working, vars, total) => h("tr", total ? { className: "total" } : {},
    h("th", { scope: "row" }, tx("span", key), ...(working ? [tx("small", working, vars)] : [])), h("td", {}, value));

  const rows = [daily ? line("line_basic", money(r.basic_pay), "work_days", { rate, n: entered.days_worked })
    : line("line_basic", money(r.basic_pay))];
  if (hours > 0 && Number(r.overtime_rate) > 0) {
    let hour = daily ? { key: "work_hour_day", vars: { rate, h: entered.hours_per_day, hourly } }
      : { key: "work_hour_month", vars: { rate, hourly } };
    if (!entered.manual_work && Number(r.hourly_rate) === 13.6) hour = { key: "work_hour_cap", vars: { hourly } };
    rows.push(line("line_ot", money(r.overtime_pay), "work_ot", { hour, n: hours }));
  } else if (hours > 0) {
    rows.push(line("line_ot", money(0), "work_ot_none"));
  }
  if (Number(r.holiday_pay) > 0) {
    const day = money(r.holiday_day_rate);
    rows.push(daily
      ? line("line_ph", money(r.holiday_pay), "work_ph_day", { rate: day, p: entered.public_holidays, w: holidays_worked })
      : line("line_ph", money(r.holiday_pay), "work_ph_month", { rate, d: entered.work_days_per_week, day, w: holidays_worked }));
  }
  if (entered.allowances) rows.push(line("row_allowances", typedMoney(entered.allowances)));
  const questioned = Number(r.questioned_deductions) > 0;
  if (questioned || Number(r.accepted_deductions) > 0) {
    rows.push(line("line_ded", (Number(r.accepted_deductions) > 0 ? "−" : "") + money(r.accepted_deductions),
      questioned ? "work_ded" : "", { amount: money(r.questioned_deductions) }));
  }
  rows.push(line("line_expected", money(r.expected_pay), "", null, true), line("line_received", money(r.amount_received)));
  $("slip").replaceChildren(h("table", {}, tx("caption", "how"), h("tbody", {}, ...rows)),
    tx("p", "rounded", null, { className: "hint" }));

  const finding = (f) => h("li", {}, tx("span", "find_" + f.code, {
    amount: f.amount === null ? "" : money(f.amount),
    hours: f.hours === null ? "" : String(Number(f.hours)),
    what: f.what === null ? "" : { key: (f.code === "over_25_percent" ? "group_" : "ded_") + f.what },
  }), " ", link(f.source, "official_rule"));
  $("findings").replaceChildren(...(r.findings.length
    ? [tx("h2", "things"), h("ul", {}, ...r.findings.map(finding))] : []));

  const next = [];
  if (short) next.push(tx("li", "next_ask"));
  next.push(tx("li", "next_keep"));
  if (short || r.findings.length) {
    next.push(h("li", {}, tx("span", "next_claim"), h("div", { className: "links" },
      link("https://www.tal.sg/tadm/eservices/employees-file-employment-claim", "link_claim"),
      link("https://www.tal.sg/tadm/mediation-guide-3", "link_limits"))));
  }
  $("next").replaceChildren(...next);
}

/* ---------- wiring ---------- */

form.addEventListener("change", (e) => { if (e.target.type === "radio") updateVisibility(); });
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = form.querySelector(".main");
  clearErrors();
  button.disabled = true;
  try {
    const entered = readForm();
    const response = await fetch("/api/check", { method: "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(entered) });
    const body = await response.json();
    if (body.errors) showErrors(body.errors);
    else showConfirm(entered, body);
  } catch {
    setText($("form-error"), "err_no_connection");
    $("form-error").scrollIntoView({ block: "center" });
  } finally {
    button.disabled = false;
  }
});
$("photo").addEventListener("change", readPhoto);
$("break-go").addEventListener("click", () => {
  if (!$("break-all").value.trim()) return $("break-all").focus();
  for (const input of emptyBreaks()) input.value = $("break-all").value;
  updateVisibility();
});
$("fill-go").addEventListener("click", fillMonth);
$("add-shift").addEventListener("click", () => {
  const row = addShift();
  updateVisibility();
  row.querySelector("input").focus();
});
$("clear-shifts").addEventListener("click", () => { $("shifts").replaceChildren(); updateVisibility(); });
$("add-deduction").addEventListener("click", () => addDeduction().querySelector("select").focus());
for (const button of document.querySelectorAll(".edit")) button.addEventListener("click", () => show("enter"));

$("languages").addEventListener("click", (e) => {
  if (!e.target.value) return;
  setLanguage(e.target.value);
  try { localStorage.setItem("language", e.target.value); } catch { /* storage is turned off */ }
});

const now = new Date();
now.setDate(0); // last month: the pay most people are checking
$("fill-month").value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
updateVisibility();
setLanguage(savedLanguage());
form.querySelector(".main").disabled = false; // off until now, so nothing is sent before the page is ready
