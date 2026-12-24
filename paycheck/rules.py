"""Singapore pay rules used by the calculator, read from official pages on 25 Dec 2026.

Change a number here only after checking its source page again.
"""
from decimal import Decimal

HOURS_PAGE = "https://www.mom.gov.sg/employment-practices/hours-of-work-overtime-and-rest-days"
HOLIDAYS_PAGE = "https://www.mom.gov.sg/employment-practices/public-holidays-entitlement-and-pay"
DAILY_RATE_PAGE = "https://www.mom.gov.sg/employment-practices/salary/monthly-and-daily-salary"
DEDUCTIONS_PAGE = "https://www.mom.gov.sg/employment-practices/salary/salary-deductions"

# Overtime (HOURS_PAGE)
OVERTIME_MULTIPLIER = Decimal("1.5")
WEEKLY_HOURS = Decimal(44)
MANUAL_WORKER_SALARY_LIMIT = Decimal(4500)  # "workman" in the Employment Act
OTHER_WORKER_SALARY_LIMIT = Decimal(2600)
OTHER_WORKER_HOURLY_CAP = Decimal("13.60")
MONTHLY_OVERTIME_LIMIT = Decimal(72)

# Deductions (DEDUCTIONS_PAGE)
TOTAL_DEDUCTION_CAP = Decimal("0.50")
CATEGORY_DEDUCTION_CAP = Decimal("0.25")

# Our own choice, not a legal rule: employers round hourly rates differently,
# so differences up to this many dollars are treated as a match.
ROUNDING_TOLERANCE = Decimal("1.00")
