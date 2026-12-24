"""Count overtime hours from daily start and end times."""
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from enum import Enum

from .rules import WEEKLY_HOURS


class DayKind(Enum):
    NORMAL = "normal"
    REST = "rest"
    HOLIDAY = "holiday"  # use NORMAL if another day off was agreed instead


@dataclass(frozen=True)
class Shift:
    day: date
    start: time
    end: time  # at or before `start` means the shift ended the next day
    break_minutes: int = 0
    kind: DayKind = DayKind.NORMAL

    @property
    def hours(self) -> Decimal:
        if self.start == self.end:
            raise ValueError(f"{self.day}: start and end times are the same")
        start, end = datetime.combine(self.day, self.start), datetime.combine(self.day, self.end)
        if end < start:
            end += timedelta(days=1)
        minutes = int((end - start).total_seconds()) // 60 - self.break_minutes
        if self.break_minutes < 0 or minutes <= 0:
            raise ValueError(f"{self.day}: break time does not fit inside the shift")
        return Decimal(minutes) / 60


def overtime_hours(shifts: list[Shift], normal_hours_per_day: Decimal = Decimal(8)) -> Decimal:
    """Hours beyond the normal day, or beyond 44 in a Monday-Sunday week, whichever is more.

    On rest days and public holidays only the hours beyond a normal day are overtime;
    holiday pay for the day itself is worked out in engine.py, and rest-day pay is not covered yet.
    Weeks cut off at the start or end of `shifts` are judged on the days given.
    Rotating-shift contracts that average 44 hours over several weeks are not supported.
    """
    if normal_hours_per_day <= 0:
        raise ValueError("normal_hours_per_day must be more than 0")
    days: dict[date, Decimal] = defaultdict(Decimal)
    special = {s.day for s in shifts if s.kind is not DayKind.NORMAL}
    for s in shifts:
        days[s.day] += s.hours

    total = Decimal(0)
    weeks: dict[date, list[Decimal]] = defaultdict(list)
    for day, hours in days.items():
        if day in special:
            total += max(hours - normal_hours_per_day, Decimal(0))
        else:
            weeks[day - timedelta(days=day.weekday())].append(hours)
    for week in weeks.values():
        by_day = sum((max(h - normal_hours_per_day, Decimal(0)) for h in week), Decimal(0))
        total += max(by_day, sum(week) - WEEKLY_HOURS)
    return total


def holidays_worked(shifts: list[Shift]) -> int:
    return len({s.day for s in shifts if s.kind is DayKind.HOLIDAY})
