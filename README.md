<img src="images/logo.png" alt="PayCheck logo" width="360">

# PayCheck

Helps migrant workers in Singapore work out what they should have been paid.
They photograph a timecard or payslip (or type their pay and hours), confirm the numbers, and see
an estimate with the working. We do not save anything they enter.

**Try it: https://paycheck-sg.onrender.com** (the first visit can take about a minute while the free server wakes up)

| Start with a photo | Confirm the numbers | See the result |
|---|---|---|
| <img src="images/start.png" alt="Start screen with a button to choose or take a photo" width="250"> | <img src="images/confirm.png" alt="Confirm screen listing the pay details and hours" width="250"> | <img src="images/result-en.png" alt="Result screen showing a possible shortfall of $315.38 and the working" width="250"> |

The same result in [Bengali](images/result-bn.png) and [Tamil](images/result-ta.png).

## The problem
A worker may have a timecard and a bank transfer, but no easy way to tell whether the two match. Checking
means knowing the overtime formula, the public holiday rules and which deductions are allowed.

In 2025, foreign employees in Singapore lodged 5.16 salary claims per 1,000 employees, compared with 1.61 for
local employees. Their top three claim items were basic salary, overtime, and pay for work on rest days and
public holidays. Source: [Ministry of Manpower, Employment Standards Report 2025](https://www.mom.gov.sg/-/media/mom/documents/press-releases/2026/0724-annex-employment-standards-report-2025.pdf).

## Try the example
1. Download the made-up [timecard](samples/timecard.jpg) and choose it on the [live site](https://paycheck-sg.onrender.com).
2. Enter 60 minutes for the usual break and press **Use for these days**.
3. Enter $800 basic pay per month and $1,000 received.
4. Add a deduction of $80 for "Levy, work pass, insurance, medical or training".
5. Continue and confirm. The result should be a possible shortfall of **$315.38**.

## How AI is used
**AI reads, tested code calculates, and the worker confirms.**

![Six steps: take a photo, clean it, AI reads it, the worker confirms, code calculates, see the result](images/architecture.png)

The AI only copies what is on the paper into the form. It never works out pay. Rows it finds hard to
read are flagged, missing values are left blank for the person to fill in, and they confirm everything
before any result is shown. Photos are shrunk and stripped of hidden details such as location,
then sent to Google.

## Run it
Needs Python 3.11 or newer. In the Windows Command Prompt, from this folder:
```
py -m venv %USERPROFILE%\.venvs\paycheck
%USERPROFILE%\.venvs\paycheck\Scripts\python.exe -m pip install -r requirements.txt
%USERPROFILE%\.venvs\paycheck\Scripts\python.exe app.py
```
Then open http://localhost:5000. Run the tests with `python -m unittest` from the same environment.

### Photo reading
Photo reading uses Google's Gemini API (`gemini-3.5-flash-lite`, with
`gemini-4-hydrogen` as a backup when it is busy), which has a free tier. Create a key at
https://aistudio.google.com/apikey and put it in a file named `.env` in this folder, which Git ignores:
```
GEMINI_API_KEY=your-key-here
```
Without a key, the rest of the app still works. `PHOTO_DAILY_LIMIT` (default 100) caps how
many photos each server process reads per day.

**Use made-up documents only.** On the free tier, Google may use photos to improve its products, human
reviewers may see them, and its terms say not to send personal information. Real workers' documents
would need the paid tier, where Google says it does not use content this way.

`python samples/check.py` reads the made-up samples with the real AI and counts its mistakes.

## Languages
The page works in English, Bengali and Tamil. All wording is in `static/lang`, one file per language, and
the tests check that no message is missing. The Bengali and Tamil are AI-written drafts that a fluent
speaker has not checked yet, and the page says so.

## Put it online
`render.yaml` sets up a free web service on [Render](https://render.com). Push the repo to GitHub, then in
the Render dashboard choose New > Blueprint, connect the repo and enter your `GEMINI_API_KEY`. A free
service sleeps after 15 minutes without visitors and takes about a minute to wake up.

Google's terms allow only the paid tier for apps offered to people in the UK, Switzerland or the European
Economic Area, so the page asks people there not to use photo reading.

## Files
- `paycheck/photo.py` - reads photos into form values
- `app.py` - web server
- `static/` - the entry, confirm and result screens
- `samples/` - made-up documents and a script that scores the AI's reading
- `tests/` - automated tests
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

## Built with help from AI
Claude Code, an AI coding assistant, helped build and test this project and drafted the translations.
