const $ = (id) => document.getElementById(id);
const form = $("enter");

const ERRORS = {
  required: "Please fill this in.",
  not_a_number: "Use numbers only, like 800 or 62.5.",
  out_of_range: "This number is too small or too big. Please check it.",
  incomplete: "This day needs a date, a start time and an end time.",
  bad_times: "Check the start, end and break times for this day.",
  overlaps: "These times overlap with another entry.",
  over_a_month: "Enter work times for one month only.",
  whole_number: "Use a whole number, like 1 or 2.",
  fewer_than_worked: "This is less than the number of public holidays you worked.",
  needs_break: "Add the break minutes for this day. Enter 0 if you had no break.",
  photo_bad_file: "We could not open this file. Use a JPG or PNG photo.",
  photo_too_big: "This photo is too big. Try a smaller one.",
  photo_not_pay: "This does not look like a timecard or payslip. Try another photo, or type your numbers below.",
  photo_not_read: "We could not read this photo. Try again in good light, or type your numbers below.",
  photo_busy: "Too many photos are being read right now. Try again later, or type your numbers below.",
  no_connection: "Could not reach PayCheck. Check your internet connection and try again.",
  photo_unavailable: "Photo reading is not working right now. You can still type your numbers below.",
  too_many: "There are too many entries.",
  invalid: "Something here is not right. Please check it.",
};
const DEDUCTIONS = {
  accommodation: "Housing or dormitory",
  amenities: "Food, transport or other services",
  advance: "Repaying a salary advance",
  loan: "Repaying a loan",
  absence: "Days I did not work",
  damage: "Damage or lost items",
  overpayment: "Paid too much before",
  work_pass_costs: "Levy, work pass, insurance, medical or training",
  cpf: "CPF",
  cooperative: "Co-operative society",
  other: "Something else",
};
const DAY_KINDS = { normal: "Normal work day", holiday: "Public holiday", rest: "Rest day" };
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
const link = (href, text) => h("a", { href, target: "_blank", rel: "noopener" }, text);

/* ---------- entry form ---------- */

function updateVisibility() {
  const on = [choice("pay_type"), choice("overtime_mode")];
  for (const el of form.querySelectorAll("[data-show]")) {
    el.hidden = !el.dataset.show.split(" ").some((name) => on.includes(name));
  }
  $("basic-label").textContent = choice("pay_type") === "daily" ? "Basic pay per day" : "Basic pay per month";
  const hasDays = $("shifts").children.length > 0;
  $("fill").hidden = hasDays;
  $("clear-shifts").hidden = !hasDays;
  $("holiday-hint").hidden = !hasDays;
  $("set-break").hidden = !emptyBreaks().length;
}

function removeButton(row, name) {
  return h("button", { type: "button", className: "plain", "aria-label": `Remove this ${name}`,
    onclick: () => { row.remove(); updateVisibility(); } }, "Remove");
}

function addShift({ day = "", start = "", end = "", break_minutes = 0, kind = "normal", unclear = false } = {}) {
  const row = h("li", { className: "shift" });
  const weekday = h("strong");
  const date = h("input", { type: "date", name: "day", value: day });
  const showWeekday = () => {
    weekday.textContent = date.value
      ? new Date(date.value + "T00:00").toLocaleDateString("en-SG", { weekday: "long" }) : "New day";
  };
  const kinds = h("select", { name: "kind" },
    ...Object.entries(DAY_KINDS).map(([value, text]) => h("option", { value }, text)));
  kinds.value = kind;
  date.addEventListener("change", showWeekday);
  showWeekday();
  if (unclear) {
    // Goes away once the person has looked at the row and changed or accepted something in it.
    const note = h("p", { className: "check-me" }, "Hard to read. Please check this day. ",
      h("button", { type: "button", className: "plain", onclick: () => note.remove() }, "It is correct"));
    row.append(note);
    row.addEventListener("change", () => note.remove(), { once: true });
  }
  row.append(
    h("div", { className: "row-head" }, weekday, removeButton(row, "day")),
    h("div", { className: "grid" },
      h("label", {}, "Date ", date),
      h("label", {}, "Start ", h("input", { type: "time", name: "start", value: start })),
      h("label", {}, "End ", h("input", { type: "time", name: "end", value: end })),
      h("label", {}, "Break (minutes) ", h("input", { name: "break", inputMode: "numeric", value: String(break_minutes) }))),
    h("label", {}, "Type of day ", kinds),
    h("p", { className: "error" }));
  $("shifts").append(row);
  return row;
}

function addDeduction({ type = "accommodation", amount = "", written_consent = null } = {}) {
  const row = h("li");
  const select = h("select", { name: "type" },
    ...Object.entries(DEDUCTIONS).map(([value, text]) => h("option", { value }, text)));
  select.value = type;
  const consent = h("select", { name: "consent" },
    h("option", { value: "unknown" }, "Not sure"), h("option", { value: "yes" }, "Yes"), h("option", { value: "no" }, "No"));
  consent.value = written_consent === null ? "unknown" : written_consent ? "yes" : "no";
  const ask = h("label", {}, "Did you agree to this in writing? ", consent);
  const showAsk = () => { ask.hidden = !ASK_CONSENT.includes(select.value); };
  select.addEventListener("change", showAsk);
  showAsk();
  row.append(
    h("div", { className: "row-head" }, h("strong", {}, "Deduction"), removeButton(row, "deduction")),
    h("label", {}, "What was it for? ", select),
    h("label", {}, "Amount ", h("div", { className: "money" },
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
  const field = (row, name) => row.querySelector(`[name=${name}]`);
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
      day: field(row, "day").value, start: field(row, "start").value, end: field(row, "end").value,
      break_minutes: field(row, "break").value, kind: field(row, "kind").value })),
    deductions: [...$("deductions").children].map((row) => ({
      type: field(row, "type").value, amount: field(row, "amount").value,
      written_consent: CONSENT[field(row, "consent").value] ?? null })),
  };
}

function clearErrors() {
  for (const el of form.querySelectorAll(".error")) el.textContent = "";
  for (const el of form.querySelectorAll("[aria-invalid]")) el.removeAttribute("aria-invalid");
}

function showErrors(errors) {
  for (const [name, code] of Object.entries(errors)) {
    const text = ERRORS[code] ?? ERRORS.invalid;
    const [list, index] = name.split(".");
    if (index !== undefined) {
      const row = $(list).children[index];
      row.querySelector(".error").textContent = text;
      row.querySelector(list === "shifts" ? `[name=${code === "needs_break" ? "break" : "start"}]` : "[name=amount]").setAttribute("aria-invalid", "true");
    } else if ($(name + "-error")) {
      $(name + "-error").textContent = text;
    } else if ($(name)) {
      const input = $(name);
      const holder = input.closest(".field");
      const message = holder.querySelector(".error") ?? holder.appendChild(h("p", { className: "error", id: `e-${name}` }));
      message.textContent = text;
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", message.id);
    } else {
      $("form-error").textContent = text;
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
  const note = h("p", { className: "check-me" }, unclear ? "Hard to read. Please check." : "From your photo. Please check.");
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
      addDeduction(d).append(h("p", { className: "check-me" }, reading.unclear_fields.includes("deductions")
        ? "Hard to read. Please check." : "From your photo. Please check."));
    }
  }
  updateVisibility();
}

function describe(reading) {
  const parts = [];
  if (reading.days.length) parts.push(`${reading.days.length} ${reading.days.length === 1 ? "day" : "days"} of work times`);
  const amounts = ["basic_rate", "days_worked", "allowances", "amount_received", "overtime_hours"]
    .filter((name) => reading[name] !== null).length + reading.deductions.length;
  if (amounts) parts.push(`${amounts} pay ${amounts === 1 ? "detail" : "details"}`);
  if (!parts.length) return "We could not find any numbers in this photo. Try another one, or type them below.";
  return `We found ${parts.join(" and ")}. The AI can make mistakes, so check everything below and fill in the rest.`;
}

async function readPhoto() {
  const file = $("photo").files[0];
  if (!file) return;
  $("photo").value = ""; // so the same photo can be chosen again
  $("photo-error").textContent = "";
  $("photo-status").textContent = "Reading your photo. This can take up to a minute.";
  $("photo").disabled = true;
  let status = "";
  try {
    const data = new FormData();
    data.append("photo", file);
    const response = await fetch("/api/photo", { method: "POST", body: data });
    const body = await response.json();
    if (body.error) {
      $("photo-error").textContent = ERRORS[body.error] ?? ERRORS.photo_not_read;
    } else {
      clearErrors();
      fillFromPhoto(body.reading);
      status = describe(body.reading);
    }
  } catch {
    $("photo-error").textContent = ERRORS.no_connection;
  } finally {
    $("photo-status").textContent = status;
    $("photo").disabled = false;
  }
}

/* ---------- confirm and result ---------- */

function show(id) {
  for (const view of ["enter", "confirm", "result"]) $(view).hidden = view !== id;
  $(id).querySelector("h1").focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function showConfirm(entered, checked) {
  const daily = entered.pay_type === "daily";
  const rows = [
    ["Work", entered.manual_work ? "Mostly manual" : "Not mostly manual"],
    ["Migrant worker on a work pass", entered.migrant_worker ? "Yes" : "No"],
    [daily ? "Basic pay per day" : "Basic pay per month", typedMoney(entered.basic_rate)],
  ];
  if (daily) rows.push(["Days worked", entered.days_worked]);
  if (daily || entered.overtime_mode === "timecard") rows.push(["Normal hours per day", entered.hours_per_day]);
  if (entered.overtime_mode === "timecard") {
    rows.push(["Days with work times", String(entered.shifts.filter((s) => s.start).length)]);
  }
  rows.push(["Overtime hours", String(Number(checked.overtime_hours))]);
  if (daily) rows.push(["Public holidays this month", entered.public_holidays || "0"]);
  rows.push(["Public holidays you worked", checked.holidays_worked]);
  if (!daily && Number(checked.holidays_worked) > 0) rows.push(["Normal work days per week", entered.work_days_per_week]);
  if (entered.allowances) rows.push(["Allowances and other pay", typedMoney(entered.allowances)]);
  for (const d of entered.deductions) rows.push([`Taken: ${DEDUCTIONS[d.type]}`, typedMoney(d.amount)]);
  if (entered.final_salary) rows.push(["Last salary from this employer", "Yes"]);
  rows.push(["Money you received", typedMoney(entered.amount_received)]);
  $("summary").replaceChildren(...rows.map(([name, value]) => h("div", {}, h("dt", {}, name), h("dd", {}, value))));
  const unclear = entered.overtime_mode === "timecard" ? $("shifts").querySelectorAll(".check-me").length : 0;
  $("unclear-warning").hidden = !unclear;
  $("unclear-warning").textContent = `${unclear} ${unclear === 1 ? "day was" : "days were"} hard to read and you have not checked ${unclear === 1 ? "it" : "them"} yet. Go back to check.`;
  $("yes").onclick = () => { showResult(entered, checked); show("result"); };
  show("confirm");
}

function showResult(entered, { result: r, overtime_hours, holidays_worked }) {
  const gap = money(Math.abs(Number(r.difference)));
  const short = r.status === "possible_shortfall";
  $("result").dataset.status = r.status;
  $("headline").textContent = short ? `Possible shortfall: ${gap}`
    : r.status === "matches" ? "Your pay matches our estimate" : `You received ${gap} more than our estimate`;
  $("meaning").textContent = short
    ? "You received less than our estimate. There may be a reason, such as a deduction you were not told about."
    : r.status === "matches" ? "We did not find a difference in the numbers you entered."
    : "Your pay may include something you did not enter, such as rest-day pay or an allowance.";

  const daily = entered.pay_type === "daily";
  const hours = Number(overtime_hours);
  const line = (name, value, working, total) => h("tr", total ? { className: "total" } : {},
    h("th", { scope: "row" }, name, ...(working ? [h("small", {}, working)] : [])), h("td", {}, value));
  const rows = [line("Basic pay", money(r.basic_pay),
    daily ? `${typedMoney(entered.basic_rate)} × ${entered.days_worked} days` : "")];
  if (hours > 0 && Number(r.overtime_rate) > 0) {
    let hourly = daily ? `${typedMoney(entered.basic_rate)} ÷ ${entered.hours_per_day} hours`
      : `12 × ${typedMoney(entered.basic_rate)} ÷ (52 × 44)`;
    hourly += ` = ${money(r.hourly_rate)} an hour`;
    if (!entered.manual_work && Number(r.hourly_rate) === 13.6) hourly = "Hourly rate limited to $13.60";
    rows.push(line("Overtime", money(r.overtime_pay), `${hourly}. Then × 1.5 × ${hours} hours`));
  } else if (hours > 0) {
    rows.push(line("Overtime", money(0), "Not counted. See below."));
  }
  if (Number(r.holiday_pay) > 0) {
    const worked = Number(holidays_worked);
    const days = (n) => `${n} ${n === 1 ? "day" : "days"}`;
    const extra = `${days(worked)} extra for working`;
    rows.push(line("Public holiday pay", money(r.holiday_pay), daily
      ? `${money(r.holiday_day_rate)} × (${days(Number(entered.public_holidays))} of holiday${worked ? ` + ${extra}` : ""})`
      : `12 × ${typedMoney(entered.basic_rate)} ÷ (52 × ${entered.work_days_per_week}) = ${money(r.holiday_day_rate)} a day. Then × ${extra}`));
  }
  if (entered.allowances) rows.push(line("Allowances and other pay", typedMoney(entered.allowances)));
  if (Number(r.accepted_deductions) > 0) {
    rows.push(line("Deductions", "−" + money(r.accepted_deductions),
      Number(r.questioned_deductions) > 0 ? `Leaves out ${money(r.questioned_deductions)} that may not be allowed` : ""));
  } else if (Number(r.questioned_deductions) > 0) {
    rows.push(line("Deductions", money(0), `Leaves out ${money(r.questioned_deductions)} that may not be allowed`));
  }
  rows.push(line("Estimated pay", money(r.expected_pay), "", true), line("You received", money(r.amount_received)));
  $("slip").replaceChildren(h("table", {}, h("caption", {}, "How we worked it out"), h("tbody", {}, ...rows)),
    h("p", { className: "hint" }, "Rates are shown rounded. The total uses exact rates."));

  $("findings").replaceChildren(...(r.findings.length ? [h("h2", {}, "Things to check"),
    h("ul", {}, ...r.findings.map((f) => h("li", {}, f.message + " ", link(f.source, "See the official rule"))))] : []));

  const next = [];
  if (short) next.push("Ask your employer to explain the difference. Ask for an itemised payslip if you did not get one.");
  next.push("Keep your work times, payslips, bank records and contract.");
  if (short || r.findings.length) {
    next.push(h("span", {}, "To make a salary claim, go to ", link("https://www.tal.sg/tadm/eservices/employees-file-employment-claim", "TADM"),
      ". Claim within 1 year of the first unpaid salary, or within 6 months of leaving the job. ",
      link("https://www.tal.sg/tadm/mediation-guide-3", "Check the time limits")));
  }
  $("next").replaceChildren(...next.map((item) => h("li", {}, item)));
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
    $("form-error").textContent = ERRORS.no_connection;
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

const now = new Date();
now.setDate(0); // last month: the pay most people are checking
$("fill-month").value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
updateVisibility();
