"""The demo case: $800 basic, 60 overtime hours paid at the normal rate instead of 1.5x."""
from decimal import Decimal

from paycheck import PayRecord, check_pay

r = check_pay(PayRecord(basic_rate=Decimal(800), overtime_hours=Decimal(60),
                        amount_received=Decimal("1051.75")))
print(f"Basic pay            ${r.basic_pay}")
print(f"Overtime (60 hours)  ${r.overtime_pay}")
print(f"Expected pay         ${r.expected_pay}")
print(f"Received             ${r.amount_received}")
print(f"Result               {r.status}: ${r.difference}")
for f in r.findings:
    print(f"- {f.message}")
