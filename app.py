"""PayCheck web app. Nothing a user enters is saved or logged.

Photos are sent to Google's Gemini API to be read; see paycheck/photo.py.
"""
import os
import threading
from dataclasses import asdict
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from werkzeug.exceptions import RequestEntityTooLarge

from paycheck import check_pay
from paycheck.form import FormError, read_form
from paycheck.photo import PhotoError, read_photo

load_dotenv()

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024
MAX_PHOTO_BYTES = 12 * 1024 * 1024

# The page is open to anyone, so stop one visitor using up the whole AI allowance (or, on a paid
# key, running up a bill).
# Counted per server process, and starts again when the server restarts.
PHOTO_DAILY_LIMIT = int(os.environ.get("PHOTO_DAILY_LIMIT", "100"))
_photo_lock = threading.Lock()
_photo_count = {"day": None, "used": 0}


def _use_photo_allowance() -> bool:
    with _photo_lock:
        if _photo_count["day"] != date.today():
            _photo_count.update(day=date.today(), used=0)
        if _photo_count["used"] >= PHOTO_DAILY_LIMIT:
            return False
        _photo_count["used"] += 1
        return True


def _plain(value):
    """Decimals travel as text so no cents are lost."""
    if isinstance(value, Decimal):
        return f"{value:f}"
    if isinstance(value, dict):
        return {k: _plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_plain(v) for v in value]
    return value


@app.get("/")
def home():
    return app.send_static_file("index.html")


@app.post("/api/check")
def check():
    try:
        record = read_form(request.get_json(silent=True))
    except FormError as e:
        return jsonify(errors=e.errors), 400
    hours = record.overtime_hours.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return jsonify(result=_plain(asdict(check_pay(record))), overtime_hours=_plain(hours),
                   holidays_worked=_plain(record.holidays_worked))


@app.post("/api/photo")
def photo():
    request.max_content_length = MAX_PHOTO_BYTES
    try:
        upload = request.files.get("photo")
        if not upload:
            raise PhotoError("photo_bad_file")
        if not _use_photo_allowance():
            raise PhotoError("photo_busy")
        return jsonify(reading=read_photo(upload.read()))
    except RequestEntityTooLarge:
        return jsonify(error="photo_too_big"), 413
    except PhotoError as e:
        return jsonify(error=e.code), 400


@app.after_request
def headers(response):
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


if __name__ == "__main__":
    app.run(port=5000)
