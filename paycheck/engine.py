"""Work out what a worker should have been paid and compare it with what they got.

Results are estimates to help someone ask questions, not a legal finding.
"""
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal
from enum import Enum

from . import rules

ZERO = Decimal(0)


class PayType(Enum):
    MONTHLY = "monthly"
    DAILY = "daily"


class DeductionType(Enum):
    ABSENCE = "absence"
    ACCOMMODATION = "accommodation"
    AMENITIES = "amenities"
    ADVANCE = "advance"
    LOAN = "loan"
    OVERPAYMENT = "overpayment"
    DAMAGE = "damage"
    CPF = "cpf"
    COOPERATIVE = "cooperative"
    WORK_PASS_COSTS = "work_pass_costs"  # levy, pass renewal, bond, insurance, training, medical...
    OTHER = "other"


D = DeductionType
# Not counted towards the 50% cap.
OUTSIDE_TOTAL_CAP = {D.ABSENCE, D.ADVANCE, D.LOAN, D.OVERPAYMENT, D.COOPERATIVE}
# Each group shares one 25% cap.
CATEGORY_CAPS = [
    ("accommodation and amenities", {D.ACCOMMODATION, D.AMENITIES}),
    ("salary advances", {D.ADVANCE}),
    ("loans", {D.LOAN}),
    ("damage or loss", {D.DAMAGE}),
]
NEEDS_CONSENT = {D.OTHER, D.COOPERATIVE}


@dataclass(frozen=True)
class Deduction:
    type: DeductionType
    amount: Decimal
    written_consent: bool | None = None  # None = not known


@dataclass(frozen=True)
class PayRecord:
    """One month of pay. Money must be Decimal, never float."""
    basic_rate: Decimal  # per month, or per day for daily-rated workers
    overtime_hours: Decimal
    amount_received: Decimal
    pay_type: PayType = PayType.MONTHLY
    days_worked: Decimal | None = None  # daily-rated only
    hours_per_day: Decimal | None = None  # daily-rated only
    manual_work: bool = True
    migrant_worker: bool = True
    final_salary: bool = False
    # Holidays on normal work days only. Leave out any swapped for another day off.
    holidays_worked: Decimal = ZERO
    public_holidays: Decimal = ZERO  # daily-rated only: all paid holidays, worked or not
    work_days_per_week: Decimal | None = None  # monthly-rated, needed if holidays_worked > 0
    allowances: Decimal = ZERO
    deductions: tuple[Deduction, ...] = ()


@dataclass(frozen=True)
class Finding:
    code: str  # stable key, so the app can translate the message
    message: str
    source: str


@dataclass(frozen=True)
class Result:
    status: str  # "possible_shortfall", "matches" or "received_more"
    basic_pay: Decimal
    hourly_rate: Decimal  # rounded for display; the sums use the exact rate
    overtime_rate: Decimal
    overtime_pay: Decimal
    holiday_day_rate: Decimal
    holiday_pay: Decimal
    gross_pay: Decimal
    accepted_deductions: Decimal
    questioned_deductions: Decimal
    expected_pay: Decimal
    amount_received: Decimal
    difference: Decimal  # expected minus received
    findings: tuple[Finding, ...] = field(default=())


def cents(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _validate(r: PayRecord) -> None:
    amounts = {"basic_rate": r.basic_rate, "overtime_hours": r.overtime_hours,
               "amount_received": r.amount_received, "allowances": r.allowances,
               "holidays_worked": r.holidays_worked, "public_holidays": r.public_holidays}
    amounts |= {f"deduction ({d.type.value})": d.amount for d in r.deductions}
    if r.pay_type is PayType.DAILY:
        amounts |= {"days_worked": r.days_worked, "hours_per_day": r.hours_per_day}
    elif r.holidays_worked:
        amounts["work_days_per_week"] = r.work_days_per_week
    for name, value in amounts.items():
        if not isinstance(value, Decimal):
            raise TypeError(f"{name} must be a Decimal")
        if not value.is_finite() or value < 0:
            raise ValueError(f"{name} must be 0 or more")
    if r.basic_rate == 0:
        raise ValueError("basic_rate must be more than 0")
    if r.pay_type is PayType.DAILY and not 0 < r.hours_per_day <= 24:
        raise ValueError("hours_per_day must be between 0 and 24")
    if r.pay_type is PayType.DAILY and r.holidays_worked > r.public_holidays:
        raise ValueError("holidays_worked cannot be more than public_holidays")
    if r.pay_type is PayType.MONTHLY and r.holidays_worked and not 0 < r.work_days_per_week <= 7:
        raise ValueError("work_days_per_week must be between 0 and 7")


def _check_deductions(r: PayRecord, gross: Decimal, findings: list[Finding]) -> Decimal:
    """Return the total that looks questionable, adding a finding for each reason."""
    def flag(code: str, message: str) -> None:
        findings.append(Finding(code, message, rules.DEDUCTIONS_PAGE))

    accepted: dict[DeductionType, Decimal] = {}
    questioned = ZERO
    for d in r.deductions:
        if d.amount == 0:
            continue
        if d.type is D.WORK_PASS_COSTS and r.migrant_worker:
            questioned += d.amount
            flag("work_pass_costs", f"${cents(d.amount)} was deducted for costs such as levy, pass "
                 "renewal or insurance. Employers may not deduct these from migrant workers.")
            continue
        if d.type in NEEDS_CONSENT and d.written_consent is False:
            questioned += d.amount
            flag("no_consent", f"${cents(d.amount)} ({d.type.value}) was deducted without written consent.")
            continue
        if d.type in NEEDS_CONSENT and d.written_consent is None:
            flag("check_consent", f"Check whether you agreed in writing to the ${cents(d.amount)} "
                 f"deduction ({d.type.value}).")
        accepted[d.type] = accepted.get(d.type, ZERO) + d.amount

    over_category = {}  # excess per group, so the 50% check does not count it twice
    for name, types in CATEGORY_CAPS:
        total = sum((accepted.get(t, ZERO) for t in types), ZERO)
        excess = total - gross * rules.CATEGORY_DEDUCTION_CAP
        if excess > 0:
            over_category[name] = (excess, types)
            questioned += excess
            flag("over_25_percent", f"Deductions for {name} are ${cents(excess)} above the 25% limit.")

    if not r.final_salary:  # the 50% cap may be exceeded when a contract ends
        capped = sum((v for t, v in accepted.items() if t not in OUTSIDE_TOTAL_CAP), ZERO)
        capped -= sum((x for x, types in over_category.values() if not types & OUTSIDE_TOTAL_CAP), ZERO)
        excess = capped - gross * rules.TOTAL_DEDUCTION_CAP
        if excess > 0:
            questioned += excess
            flag("over_50_percent", f"Total deductions are ${cents(excess)} above the 50% limit.")
    return questioned


def _holiday_pay(r: PayRecord) -> tuple[Decimal, Decimal]:
    """Return one day's basic pay and the total holiday pay due on top of basic pay.

    Working a holiday earns an extra day's basic pay. The holiday itself is already inside a
    monthly salary, but a daily-rated worker is owed a day's pay for it, worked or not. That day
    is due at the gross rate; we use the basic rate, so it may be low if there are allowances.
    """
    if r.pay_type is PayType.DAILY:
        return r.basic_rate, r.basic_rate * (r.public_holidays + r.holidays_worked)
    if not r.holidays_worked:
        return ZERO, ZERO
    day_rate = 12 * r.basic_rate / (52 * r.work_days_per_week)
    return day_rate, day_rate * r.holidays_worked


def check_pay(r: PayRecord) -> Result:
    _validate(r)
    findings: list[Finding] = []

    if r.pay_type is PayType.MONTHLY:
        basic_pay = r.basic_rate
        hourly = 12 * r.basic_rate / (52 * rules.WEEKLY_HOURS)
    else:
        basic_pay = r.basic_rate * r.days_worked
        hourly = r.basic_rate / r.hours_per_day

    # For daily-rated workers the month's basic pay stands in for the monthly salary.
    limit = rules.MANUAL_WORKER_SALARY_LIMIT if r.manual_work else rules.OTHER_WORKER_SALARY_LIMIT
    covered = basic_pay <= limit
    if not r.manual_work:
        hourly = min(hourly, rules.OTHER_WORKER_HOURLY_CAP)
    overtime_rate = hourly * rules.OVERTIME_MULTIPLIER if covered else ZERO
    overtime_pay = overtime_rate * r.overtime_hours

    if not covered and r.overtime_hours > 0:
        findings.append(Finding("overtime_not_covered", f"Basic pay is above ${limit}, so the legal "
                                "overtime rate may not apply. Check your contract.", rules.HOURS_PAGE))
    if r.overtime_hours > rules.MONTHLY_OVERTIME_LIMIT:
        findings.append(Finding("over_72_hours", f"{r.overtime_hours.normalize():f} overtime hours is above "
                                "the usual 72-hour monthly limit. It should still be paid.",
                                rules.HOURS_PAGE))

    holiday_day_rate, holiday_pay = _holiday_pay(r)
    if not covered and r.holidays_worked > 0:
        findings.append(Finding("holiday_time_off", f"Basic pay is above ${limit}, so your employer may "
                                "give time off for holiday work instead of extra pay.", rules.HOLIDAYS_PAGE))

    gross = basic_pay + overtime_pay + holiday_pay + r.allowances
    questioned = _check_deductions(r, gross, findings)
    accepted = sum((d.amount for d in r.deductions), ZERO) - questioned
    expected = cents(gross - accepted)
    difference = expected - r.amount_received

    if difference > rules.ROUNDING_TOLERANCE:
        status = "possible_shortfall"
    elif difference < -rules.ROUNDING_TOLERANCE:
        status = "received_more"
    else:
        status = "matches"
    return Result(status, cents(basic_pay), cents(hourly), cents(overtime_rate), cents(overtime_pay),
                  cents(holiday_day_rate), cents(holiday_pay), cents(gross), cents(accepted), cents(questioned), expected, r.amount_received,
                  difference, tuple(findings))
