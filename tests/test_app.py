import unittest

from app import app

BASE = {"pay_type": "monthly", "basic_rate": "800", "overtime_mode": "total",
        "overtime_hours": "60", "amount_received": "1,051.75"}


def row(day, start="08:00", end="17:00", brk=60, kind="normal"):
    return {"day": f"2026-12-{day:02}", "start": start, "end": end, "break_minutes": brk,
            "kind": kind}


class Api(unittest.TestCase):
    def post(self, status=200, **changes):
        response = app.test_client().post("/api/check", json={**BASE, **changes})
        self.assertEqual(response.status_code, status, response.json)
        return response.json

    def errors(self, **changes):
        return self.post(400, **changes)["errors"]

    def test_page_loads(self):
        with app.test_client().get("/") as response:
            self.assertEqual(response.status_code, 200)

    def test_demo_case(self):
        r = self.post()["result"]
        self.assertEqual((r["status"], r["difference"]), ("possible_shortfall", "125.87"))

    def test_timecard(self):
        shifts = [row(d) for d in range(7, 13)] + [row(13, "", "")]  # six 8-hour days, one off
        r = self.post(overtime_mode="timecard", hours_per_day="8", shifts=shifts)
        self.assertEqual(r["overtime_hours"], "4.00")

    def test_daily_rated(self):
        r = self.post(pay_type="daily", basic_rate="40", days_worked="26", hours_per_day="8",
                      overtime_hours="10", amount_received="1115")
        self.assertEqual(r["result"]["status"], "matches")

    def test_holiday_typed_and_from_timecard(self):
        typed = self.post(holidays_worked="1", work_days_per_week="6")
        shifts = [row(24), row(25, kind="holiday")]
        counted = self.post(overtime_mode="timecard", hours_per_day="8", work_days_per_week="6", shifts=shifts)
        for r in (typed, counted):
            self.assertEqual((r["holidays_worked"], r["result"]["holiday_pay"]), ("1", "30.77"))
        # A holiday left empty was not worked.
        off = self.post(overtime_mode="timecard", hours_per_day="8", work_days_per_week="6",
                        shifts=[row(24), row(25, "", "", kind="holiday")])
        self.assertEqual(off["holidays_worked"], "0")

    def test_holiday_errors(self):
        self.assertEqual(self.errors(holidays_worked="1.5", work_days_per_week="6"), {"holidays_worked": "whole_number"})
        self.assertEqual(self.errors(holidays_worked="1", work_days_per_week="7"), {"work_days_per_week": "out_of_range"})
        self.assertEqual(self.errors(pay_type="daily", days_worked="24", hours_per_day="8", holidays_worked="1"),
                         {"public_holidays": "fewer_than_worked"})

    def test_deduction_reaches_engine(self):
        r = self.post(deductions=[{"type": "work_pass_costs", "amount": "50"}])
        self.assertEqual(r["result"]["findings"][0]["code"], "work_pass_costs")

    def test_all_errors_reported_together(self):
        self.assertEqual(self.errors(basic_rate="", overtime_hours="abc", amount_received="-1"),
                         {"basic_rate": "required", "overtime_hours": "not_a_number",
                          "amount_received": "out_of_range"})

    def test_odd_numbers(self):
        for value in ("NaN", "Infinity", "1e999", "0"):
            with self.subTest(value=value):
                self.assertIn("basic_rate", self.errors(basic_rate=value))

    def test_timecard_errors(self):
        for shifts, expected in [
            ([], {"shifts": "required"}),
            ([row(7, end="")], {"shifts.0": "incomplete"}),
            ([row(7, brk="")], {"shifts.0": "needs_break"}),
            ([row(7, end="08:00")], {"shifts.0": "bad_times"}),
            ([row(7), row(7, "16:00", "20:00", 0)], {"shifts.1": "overlaps"}),
            ([{**row(1), "day": "2026-11-01"}, row(7)], {"shifts": "over_a_month"}),
            ("x", {"shifts": "invalid"}),
        ]:
            with self.subTest(expected=expected):
                self.assertEqual(self.errors(overtime_mode="timecard", hours_per_day="8", shifts=shifts),
                                 expected)

    def test_junk_body(self):
        for body in (b"", b"[]", b"{"):
            r = app.test_client().post("/api/check", data=body, content_type="application/json")
            self.assertEqual(r.status_code, 400)


if __name__ == "__main__":
    unittest.main()
