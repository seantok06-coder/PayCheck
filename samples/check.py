"""Read each sample with the real AI service and count the mistakes. This uses some of the free allowance.

Run from the project folder: python samples/check.py
"""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))
from dotenv import load_dotenv  # noqa: E402

from paycheck.photo import PhotoError, read_photo  # noqa: E402

load_dotenv(HERE.parent / ".env")


def same(a, b):
    try:
        return Decimal(str(a)) == Decimal(str(b))
    except ArithmeticError:
        return a == b


def compare(answer, reading):
    """Return (values checked, list of mistakes)."""
    checked, wrong = 0, []

    def check(name, want, got):
        nonlocal checked
        checked += 1
        if not same(want, got):
            wrong.append(f"{name}: should be {want}, read as {got}")

    for name, want in answer.items():
        if name not in ("days", "deductions"):
            check(name, want, reading[name])
    for key, name in (("day", "days"), ("type", "deductions")):
        want = {row[key]: row for row in answer.get(name, [])}
        got = {row[key]: row for row in reading[name]}
        for k in want.keys() | got.keys():
            for part in (want.get(k) or got[k]).keys() - {key, "unclear"}:
                check(f"{k} {part}", want.get(k, {}).get(part, "nothing"), got.get(k, {}).get(part, "nothing"))
    return checked, wrong


def run(name):
    try:
        return read_photo((HERE / f"{name}.jpg").read_bytes())
    except PhotoError as e:
        return e.code


if __name__ == "__main__":
    answers = json.loads((HERE / "answers.json").read_text())
    failed = False
    with ThreadPoolExecutor() as pool:
        for name, reading in zip(answers, pool.map(run, answers)):
            if isinstance(reading, str):
                print(f"{name}: could not be read ({reading})")
                failed = True
                continue
            checked, wrong = compare(answers[name], reading)
            print(f"{name}: {checked - len(wrong)} of {checked} values correct")
            for line in wrong:
                print("  " + line)
            failed |= bool(wrong)
    sys.exit(failed)
