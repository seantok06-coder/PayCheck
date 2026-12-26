"""Draw made-up sample documents. They use handwriting-style fonts, so real handwriting is harder.

Needs Windows for the fonts. Run from the project folder: python samples/make.py
"""
import json
import random
from datetime import date, timedelta
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).parent
FONTS = Path("C:/Windows/Fonts")
random.seed(7)


def font(name, size):
    return ImageFont.truetype(str(FONTS / name), size)


def like_a_photo(page, angle, name):
    """Tilt it on a desk, blur it slightly and darken one side."""
    page = page.convert("RGB").rotate(angle, expand=True, fillcolor=(96, 78, 62), resample=Image.BICUBIC)
    shade = Image.linear_gradient("L").rotate(90).resize(page.size).point(lambda v: 150 + v * 105 // 255)
    page = Image.composite(page, Image.new("RGB", page.size, (40, 32, 28)), shade)
    page.filter(ImageFilter.GaussianBlur(0.8)).save(HERE / f"{name}.jpg", quality=82)


def timecard():
    page = Image.new("RGB", (1300, 1900), (246, 242, 228))
    draw, print_, hand = ImageDraw.Draw(page), font("arial.ttf", 30), font("Inkfree.ttf", 42)
    draw.text((60, 40), "TIME CARD   (made-up sample)", font=font("arialbd.ttf", 40), fill="black")
    draw.text((60, 110), "Month:", font=print_, fill="black")
    draw.text((180, 98), "Nov 2026", font=hand, fill=(20, 40, 140))
    columns = (60, 280, 560, 840, 1240)
    for x, title in zip(columns, ("Date", "In", "Out", "Remarks")):
        draw.text((x + 10, 180), title, font=print_, fill="black")
    days, y, day = [], 230, date(2026, 11, 2)
    while day.month == 11:
        if day.weekday() != 6:
            holiday = day == date(2026, 11, 9)
            out = random.choice([17, 17, 19, 20, 21])
            draw.line((60, y, 1240, y), fill=(120, 120, 120), width=2)
            wobble = lambda: random.randint(-4, 4)
            for x, text in ((columns[0], f"{day.day}/11"), (columns[1], "8.00 am"),
                            (columns[2], f"{out - 12}.00 pm"), (columns[3], "PH - worked" if holiday else "")):
                draw.text((x + 14 + wobble(), y + 6 + wobble()), text, font=hand, fill=(20, 40, 140))
            days.append({"day": day.isoformat(), "start": "08:00", "end": f"{out}:00", "break_minutes": None,
                         "kind": "holiday" if holiday else "normal"})
            y += 62
        day += timedelta(days=1)
    for x in columns:
        draw.line((x, 170, x, y), fill=(120, 120, 120), width=2)
    draw.line((60, y, 1240, y), fill=(120, 120, 120), width=2)
    like_a_photo(page, 2.5, "timecard")
    return {"document": "timecard", "days": days}


def payslip():
    page = Image.new("RGB", (1200, 1100), (250, 250, 250))
    draw, plain, bold = ImageDraw.Draw(page), font("arial.ttf", 32), font("arialbd.ttf", 34)
    draw.text((60, 50), "PAYSLIP   (made-up sample)", font=bold, fill="black")
    draw.text((60, 110), "Example Builders Pte Ltd     01/11/2026 - 30/11/2026", font=plain, fill="black")
    rows = [("Basic pay (monthly)", "800.00"), ("Overtime hours", "60"), ("Overtime pay", "251.75"),
            ("Site allowance", "50.00"), ("Less: dormitory", "120.00"), ("Less: levy", "80.00")]
    for i, (name, value) in enumerate(rows):
        draw.text((80, 220 + i * 90), name, font=plain, fill="black")
        draw.text((880, 220 + i * 90), value, font=plain, fill="black")
    draw.line((60, 770, 1140, 770), fill="black", width=3)
    draw.text((80, 800), "Net pay", font=bold, fill="black")
    draw.text((880, 800), "901.75", font=bold, fill="black")
    like_a_photo(page, -1.5, "payslip")
    return {"document": "payslip", "pay_type": "monthly", "basic_rate": "800", "overtime_hours": "60",
            "allowances": "50", "amount_received": "901.75", "days": [],
            "deductions": [{"type": "accommodation", "amount": "120"}, {"type": "work_pass_costs", "amount": "80"}]}


if __name__ == "__main__":
    (HERE / "answers.json").write_text(json.dumps({"timecard": timecard(), "payslip": payslip()}, indent=1))
