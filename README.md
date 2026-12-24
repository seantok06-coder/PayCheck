# PayCheck

Helps migrant workers in Singapore work out what they should have been paid.
They enter their pay and hours, confirm the numbers, and see an estimate with the working.
Nothing they enter is saved. Needs Python 3.11+.

## Run it
```
py -m venv %USERPROFILE%\.venvs\paycheck
%USERPROFILE%\.venvs\paycheck\Scripts\python.exe -m pip install -r requirements.txt
%USERPROFILE%\.venvs\paycheck\Scripts\python.exe app.py
```
Then open http://localhost:5000. Run the tests with `python -m unittest` from the same environment.

## Files
- `app.py` - web server
- `static/` - the entry, confirm and result screens
- `paycheck/form.py` - checks what was typed and reports every problem at once
- `paycheck/rules.py` - legal rates and limits, with links to the official pages
- `paycheck/timecard.py` - overtime hours from start and end times
- `paycheck/engine.py` - expected pay, deduction checks, comparison with pay received

## Limits
Results are estimates, not legal advice. Not covered: pay for working on rest days, public
holidays that fall on a non-working day, domestic workers, piece-rated pay, part-month salary, and rotating shifts averaged over several weeks.

Assumptions where the official pages are silent: percentage caps use total pay before
deductions; a daily-rated worker's basic pay for the month is compared with the monthly salary
limit; working any part of a public holiday earns the full extra day; a daily-rated worker's
holiday is paid at the basic rate, because their gross rate is not asked for; amounts are rounded only at the end; differences up to $1 count as a match.
