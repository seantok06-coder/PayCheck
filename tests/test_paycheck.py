import unittest
from datetime import date, time
from decimal import Decimal as Dec

from paycheck import Deduction, DeductionType as T, PayRecord, PayType, Shift, check_pay, holidays_worked, overtime_hours
from paycheck import DayKind


def pay(basic="800", ot="0", received="0", **kw):
    return check_pay(PayRecord(Dec(basic), Dec(ot), Dec(received), **kw))


def cut(type_, amount, consent=None):
    return Deduction(type_, Dec(amount), consent)


def codes(result):
    return [f.code for f in result.findings]


class Overtime(unittest.TestCase):
    def test_mom_published_example(self):
        # MOM: non-manual worker on $2,600, 2 hours: $13.60 x 1.5 x 2 = $40.80
        r = pay("2600", "2", manual_work=False)
        self.assertEqual(r.overtime_pay, Dec("40.80"))

    def test_demo_case(self):
        r = pay("800", "60", "1051.75")
        self.assertEqual((r.overtime_pay, r.expected_pay, r.difference, r.status),
                         (Dec("377.62"), Dec("1177.62"), Dec("125.87"), "possible_shortfall"))

    def test_daily_rated(self):
        # $40 / 8h = $5; x 1.5 x 10h = $75; plus 26 days x $40 = $1,040
        r = pay("40", "10", pay_type=PayType.DAILY, days_worked=Dec(26), hours_per_day=Dec(8))
        self.assertEqual((r.overtime_pay, r.expected_pay), (Dec(75), Dec(1115)))

    def test_salary_limits_are_inclusive(self):
        for basic, manual, covered in [("4500", True, True), ("4500.01", True, False),
                                       ("2600", False, True), ("2600.01", False, False)]:
            with self.subTest(basic=basic):
                r = pay(basic, "10", manual_work=manual)
                self.assertEqual(r.overtime_pay > 0, covered)
                self.assertEqual("overtime_not_covered" in codes(r), not covered)

    def test_over_72_hours_flagged_but_paid(self):
        self.assertNotIn("over_72_hours", codes(pay(ot="72")))
        r = pay(ot="80")
        self.assertIn("over_72_hours", codes(r))
        self.assertEqual(r.overtime_pay, Dec("503.50"))


class Holidays(unittest.TestCase):
    def test_monthly_gets_one_extra_basic_day(self):
        # 12 x $800 / (52 x 6) = $30.769...
        r = pay(received="830.77", holidays_worked=Dec(1), work_days_per_week=Dec(6))
        self.assertEqual((r.holiday_pay, r.expected_pay, r.status), (Dec("30.77"), Dec("830.77"), "matches"))
        two = pay(holidays_worked=Dec(2), work_days_per_week=Dec(6))
        self.assertEqual(two.holiday_pay, Dec("61.54"))  # rounded only once

    def test_daily_paid_for_holiday_and_extra_if_worked(self):
        kw = dict(pay_type=PayType.DAILY, days_worked=Dec(24), hours_per_day=Dec(8), public_holidays=Dec(2))
        self.assertEqual(pay("40", **kw).holiday_pay, Dec(80))
        self.assertEqual(pay("40", holidays_worked=Dec(1), **kw).holiday_pay, Dec(120))

    def test_above_salary_limit_still_due_but_flagged(self):
        r = pay("5200", holidays_worked=Dec(1), work_days_per_week=Dec(5))
        self.assertEqual((r.holiday_pay, codes(r)), (Dec(240), ["holiday_time_off"]))

    def test_impossible_input(self):
        with self.assertRaises(TypeError):
            pay(holidays_worked=Dec(1))  # work days per week missing
        with self.assertRaises(ValueError):
            pay("40", pay_type=PayType.DAILY, days_worked=Dec(24), hours_per_day=Dec(8), holidays_worked=Dec(1))


class Deductions(unittest.TestCase):
    def test_work_pass_costs_never_allowed(self):
        r = pay("1000", received="900", deductions=(cut(T.WORK_PASS_COSTS, "100"),))
        self.assertEqual((r.difference, codes(r)), (Dec(100), ["work_pass_costs"]))

    def test_25_percent_cap(self):
        at = pay("1000", received="750", deductions=(cut(T.ACCOMMODATION, "250"),))
        self.assertEqual((at.status, codes(at)), ("matches", []))
        over = pay("1000", received="700", deductions=(cut(T.ACCOMMODATION, "200"), cut(T.AMENITIES, "100")))
        self.assertEqual((over.difference, codes(over)), (Dec(50), ["over_25_percent"]))

    def test_50_percent_cap_and_final_salary(self):
        ded = (cut(T.OTHER, "600", True),)
        r = pay("1000", received="400", deductions=ded)
        self.assertEqual((r.difference, codes(r)), (Dec(100), ["over_50_percent"]))
        self.assertEqual(pay("1000", received="400", deductions=ded, final_salary=True).status, "matches")

    def test_excess_not_counted_twice(self):
        # Accommodation trimmed 400 -> 250, then 250 + 300 = 550 is 50 over the 50% cap.
        r = pay("1000", received="300", deductions=(cut(T.ACCOMMODATION, "400"), cut(T.OTHER, "300", True)))
        self.assertEqual(r.questioned_deductions, Dec(200))

    def test_absence_and_loans_outside_50_percent_cap(self):
        r = pay("1000", received="200", deductions=(cut(T.ABSENCE, "550"), cut(T.LOAN, "250")))
        self.assertEqual((r.status, codes(r)), ("matches", []))

    def test_consent(self):
        no = pay("1000", received="950", deductions=(cut(T.OTHER, "50", False),))
        self.assertEqual(no.difference, Dec(50))
        unknown = pay("1000", received="950", deductions=(cut(T.OTHER, "50"),))
        self.assertEqual((unknown.status, codes(unknown)), ("matches", ["check_consent"]))


class Comparison(unittest.TestCase):
    def test_rounding_tolerance(self):
        for received, status in [("799", "matches"), ("798.99", "possible_shortfall"),
                                 ("801", "matches"), ("801.01", "received_more")]:
            with self.subTest(received=received):
                self.assertEqual(pay(received=received).status, status)

    def test_bad_input_rejected(self):
        for kw in ({"basic": "-1"}, {"basic": "0"}, {"ot": "NaN"}, {"received": "-5"}):
            with self.subTest(kw=kw), self.assertRaises(ValueError):
                pay(**kw)
        with self.assertRaises(TypeError):
            check_pay(PayRecord(800.0, Dec(0), Dec(0)))
        with self.assertRaises(TypeError):
            pay(pay_type=PayType.DAILY)


class Timecard(unittest.TestCase):
    def shift(self, day, start=8, end=17, brk=60, kind=DayKind.NORMAL):  # 7 Dec 2026 is a Monday
        return Shift(date(2026, 12, day), time(start), time(end), brk, kind)

    def test_beyond_normal_day(self):
        self.assertEqual(overtime_hours([self.shift(7, end=20), self.shift(8)]), 3)

    def test_overnight(self):
        self.assertEqual(overtime_hours([self.shift(7, start=20, end=7)]), 2)

    def test_split_shifts_added_together(self):
        self.assertEqual(overtime_hours([self.shift(7, 8, 12, 0), self.shift(7, 13, 19, 0)]), 2)

    def test_beyond_44_hour_week(self):
        self.assertEqual(overtime_hours([self.shift(d) for d in range(7, 13)]), 4)

    def test_daily_and_weekly_not_double_counted(self):
        # Six 10-hour days: 12 over by day, 16 over by week.
        self.assertEqual(overtime_hours([self.shift(d, end=19) for d in range(7, 13)]), 16)

    def test_weeks_counted_separately(self):
        days = [10, 11, 12, 14, 15, 16]  # Thu-Sat then Mon-Wed: 24 hours each week
        self.assertEqual(overtime_hours([self.shift(d) for d in days]), 0)

    def test_rest_day_and_holiday_only_count_excess(self):
        week = [self.shift(d) for d in range(7, 12)]  # 40 hours
        for kind in (DayKind.REST, DayKind.HOLIDAY):
            with self.subTest(kind=kind):
                self.assertEqual(overtime_hours(week + [self.shift(12, end=19, kind=kind)]), 2)

    def test_holidays_worked_counts_days_not_shifts(self):
        H = DayKind.HOLIDAY
        shifts = [self.shift(7, 8, 12, 0, H), self.shift(7, 13, 17, 0, H), self.shift(8, kind=DayKind.REST)]
        self.assertEqual(holidays_worked(shifts), 1)

    def test_impossible_shift(self):
        for s in (self.shift(7, 8, 8), self.shift(7, 8, 9, 60)):
            with self.assertRaises(ValueError):
                overtime_hours([s])


if __name__ == "__main__":
    unittest.main()
