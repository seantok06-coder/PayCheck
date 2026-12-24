"""Turn what someone typed (or, later, what a photo reader found) into a PayRecord.

Errors are {field name: code}; the page turns codes into words, so they can be translated.
"""
from datetime import date, datetime, time, timedelta
from decimal import Decimal, InvalidOperation

from .engine import Deduction, DeductionType, PayRecord, PayType
from .timecard import Shift, overtime_hours

MAX_SHIFTS = 62
MAX_DEDUCTIONS = 20
MAX_MONEY = Decimal(1_000_000)


class FormError(Exception):
    def __init__(self, errors: dict[str, str]):
        super().__init__(errors)
        self.errors = errors


def _rows(data: dict, name: str, limit: int, errors: dict) -> list[dict]:
    rows = data.get(name) or []
    if not isinstance(rows, list) or not all(isinstance(r, dict) for r in rows):
        errors[name] = "invalid"
        return []
    if len(rows) > limit:
        errors[name] = "too_many"
        return []
    return rows


def _number(value, field: str, errors: dict, *, low=Decimal(0), high=MAX_MONEY,
            above_zero=False, optional=False) -> Decimal:
    text = str("" if value is None else value).replace(",", "").replace("$", "").strip()
    if not text:
        if not optional:
            errors[field] = "required"
        return Decimal(0)
    try:
        number = Decimal(text)
    except InvalidOperation:
        errors[field] = "not_a_number"
        return Decimal(0)
    if not number.is_finite():
        errors[field] = "not_a_number"
    elif number < low or number > high or (above_zero and number == 0):
        errors[field] = "out_of_range"
    else:
        return number
    return Decimal(0)


def _shifts(rows: list[dict], errors: dict) -> list[Shift]:
    shifts: list[tuple[int, Shift]] = []
    for i, row in enumerate(rows):
        field = f"shifts.{i}"
        start, end = row.get("start"), row.get("end")
        if not start and not end:
            continue  # a day off
        if not start or not end or not row.get("day"):
            errors[field] = "incomplete"
            continue
        try:
            shift = Shift(date.fromisoformat(row["day"]), time.fromisoformat(start),
                          time.fromisoformat(end), int(row.get("break_minutes") or 0),
                          row.get("rest_day_or_holiday") is True)
            shift.hours  # raises if the times make no sense
        except (ValueError, TypeError):
            errors[field] = "bad_times"
            continue
        shifts.append((i, shift))

    shifts.sort(key=lambda pair: (pair[1].day, pair[1].start))
    previous_end = None
    for i, s in shifts:
        begin, finish = datetime.combine(s.day, s.start), datetime.combine(s.day, s.end)
        if finish < begin:
            finish += timedelta(days=1)
        if previous_end and begin < previous_end:
            errors[f"shifts.{i}"] = "overlaps"
        previous_end = max(previous_end or finish, finish)
    if shifts and (shifts[-1][1].day - shifts[0][1].day).days > 30:
        errors["shifts"] = "over_a_month"
    if not shifts and not any(k.startswith("shifts") for k in errors):
        errors["shifts"] = "required"
    return [s for _, s in shifts]


def read_form(data) -> PayRecord:
    """Raise FormError listing every problem at once."""
    if not isinstance(data, dict):
        raise FormError({"form": "invalid"})
    errors: dict[str, str] = {}

    daily = data.get("pay_type") == "daily"
    timecard = data.get("overtime_mode") == "timecard"
    basic = _number(data.get("basic_rate"), "basic_rate", errors, above_zero=True)
    received = _number(data.get("amount_received"), "amount_received", errors)
    allowances = _number(data.get("allowances"), "allowances", errors, optional=True)
    days = hours_per_day = None
    if daily:
        days = _number(data.get("days_worked"), "days_worked", errors, high=Decimal(31), above_zero=True)
    if daily or timecard:
        hours_per_day = _number(data.get("hours_per_day"), "hours_per_day", errors,
                                high=Decimal(12), above_zero=True)

    if timecard:
        shifts = _shifts(_rows(data, "shifts", MAX_SHIFTS, errors), errors)
        overtime = Decimal(0) if errors else overtime_hours(shifts, hours_per_day)
    else:
        overtime = _number(data.get("overtime_hours"), "overtime_hours", errors, high=Decimal(400))

    deductions = []
    for i, row in enumerate(_rows(data, "deductions", MAX_DEDUCTIONS, errors)):
        try:
            kind = DeductionType(row.get("type"))
        except ValueError:
            errors[f"deductions.{i}"] = "invalid"
            continue
        amount = _number(row.get("amount"), f"deductions.{i}", errors, above_zero=True)
        consent = row.get("written_consent")
        deductions.append(Deduction(kind, amount, consent if isinstance(consent, bool) else None))

    if errors:
        raise FormError(errors)
    return PayRecord(
        basic_rate=basic, overtime_hours=overtime, amount_received=received,
        pay_type=PayType.DAILY if daily else PayType.MONTHLY, days_worked=days,
        hours_per_day=hours_per_day if daily else None,
        manual_work=data.get("manual_work") is not False,
        migrant_worker=data.get("migrant_worker") is not False,
        final_salary=data.get("final_salary") is True,
        allowances=allowances, deductions=tuple(deductions))
