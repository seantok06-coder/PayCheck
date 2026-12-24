"""PayCheck web app. Nothing a user enters is saved or logged."""
from dataclasses import asdict
from decimal import ROUND_HALF_UP, Decimal

from flask import Flask, jsonify, request

from paycheck import check_pay
from paycheck.form import FormError, read_form

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024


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
