# PayCheck

Helps migrant workers in Singapore work out what they should have been paid.
So far this is the pay calculator only. It needs Python 3.11+ and no other packages.

```
py demo.py
py -m unittest
```

- `paycheck/rules.py` - legal rates and limits, with links to the official pages
- `paycheck/timecard.py` - overtime hours from start and end times
- `paycheck/engine.py` - expected pay, deduction checks, comparison with pay received

## Limits
Results are estimates, not legal advice. Not covered: pay for working on rest days or public
holidays, piece-rated pay, part-month salary, and rotating shifts averaged over several weeks.

Assumptions where the official pages are silent: percentage caps use total pay before
deductions; amounts are rounded only at the end; differences up to $1 count as a match.
