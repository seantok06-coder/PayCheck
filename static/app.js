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
}

function removeButton(row, name) {
  return h("button", { type: "button", className: "plain", "aria-label": `Remove this ${name}`,
    onclick: () => { row.remove(); updateVisibility(); } }, "Remove");
}

function addShift({ day = "", start = "", end = "", break_minutes = 0, rest_day_or_holiday = false } = {}) {
  const row = h("li", { className: "shift" });
  const weekday = h("strong");
  const date = h("input", { type: "date", name: "day", value: day });
  const showWeekday = () => {
    weekday.textContent = date.value
      ? new Date(date.value + "T00:00").toLocaleDateString("en-SG", { weekday: "long" }) : "New day";
  };
  date.addEventListener("change", showWeekday);
  showWeekday();
  row.append(
    h("div", { className: "row-head" }, weekday, removeButton(row, "day")),
    h("div", { className: "grid" },
      h("label", {}, "Date ", date),
      h("label", {}, "Start ", h("input", { type: "time", name: "start", value: start })),
      h("label", {}, "End ", h("input", { type: "time", name: "end", value: end })),
      h("label", {}, "Break (minutes) ", h("input", { name: "break", inputMode: "numeric", value: String(break_minutes) }))),
    h("label", { className: "check" },
      h("input", { type: "checkbox", name: "special", checked: rest_day_or_holiday }), " Rest day or public holiday"),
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
    addShift({ day: `${month}-${String(d).padStart(2, "0")}`, start: $("fill-start").value,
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
    shifts: [...$("shifts").children].map((row) => ({
      day: field(row, "day").value, start: field(row, "start").value, end: field(row, "end").value,
      break_minutes: field(row, "break").value, rest_day_or_holiday: field(row, "special").checked })),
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
      row.querySelector(list === "shifts" ? "[name=start]" : "[name=amount]").setAttribute("aria-invalid", "true");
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
  if (entered.allowances) rows.push(["Allowances and other pay", typedMoney(entered.allowances)]);
  for (const d of entered.deductions) rows.push([`Taken: ${DEDUCTIONS[d.type]}`, typedMoney(d.amount)]);
  if (entered.final_salary) rows.push(["Last salary from this employer", "Yes"]);
  rows.push(["Money you received", typedMoney(entered.amount_received)]);
  $("summary").replaceChildren(...rows.map(([name, value]) => h("div", {}, h("dt", {}, name), h("dd", {}, value))));
  $("yes").onclick = () => { showResult(entered, checked); show("result"); };
  show("confirm");
}

function showResult(entered, { result: r, overtime_hours }) {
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
    $("form-error").textContent = "Could not check your pay. Check your internet connection and try again.";
    $("form-error").scrollIntoView({ block: "center" });
  } finally {
    button.disabled = false;
  }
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
