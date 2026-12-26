"""These never call the AI service. samples/check.py does that."""
import io
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import httpx2
from google.genai import errors
from google.genai.types import FinishReason
from PIL import Image

import app as web
from paycheck.photo import MAX_EDGE, MODELS, PhotoError, Reading, prepare, read_photo


def picture(size=(40, 20), kind="JPEG", **save):
    out = io.BytesIO()
    Image.new("RGB", size, "white").save(out, kind, **save)
    return out.getvalue()


def reading(**changes):
    base = dict(document="timecard", pay_type=None, basic_rate=None, days_worked=None, overtime_hours=None,
                allowances=None, amount_received=None, deductions=[], days=[], unclear_fields=[])
    return Reading(**{**base, **changes})


def day(**changes):
    return {**dict(day="2026-11-02", start="08:00", end="17:00", break_minutes=60, kind="normal", unclear=False), **changes}


def reply(parsed, reason=FinishReason.STOP):
    return SimpleNamespace(parsed=parsed, candidates=[SimpleNamespace(finish_reason=reason)])


def ai(*results):
    """Stand in for the AI service, giving each result (or raising it) in turn."""
    client = patch("paycheck.photo.genai.Client")
    mock = client.start()
    mock.return_value.models.generate_content.side_effect = results
    return client, mock.return_value.models.generate_content


def api_error(cls, code):
    return cls(code, {"error": {"code": code, "message": "x", "status": "X"}})


class Prepare(unittest.TestCase):
    def open(self, data):
        return Image.open(io.BytesIO(prepare(data)))

    def test_shrinks_large_photos_only(self):
        self.assertEqual(self.open(picture((4000, 3000))).size, (MAX_EDGE, 1932))
        self.assertEqual(self.open(picture((400, 300), "PNG")).size, (400, 300))

    def test_turns_upright_and_removes_hidden_details(self):
        exif = Image.Exif()
        exif[0x0112] = 6  # taken sideways
        exif[0x010F] = "PhoneMaker"
        image = self.open(picture(exif=exif))
        self.assertEqual((image.size, len(image.getexif())), ((20, 40), 0))

    def test_rejects_bad_files(self):
        for data in (b"", b"not a photo", picture()[:60], picture(kind="BMP")):
            with self.assertRaises(PhotoError) as caught:
                prepare(data)
            self.assertEqual(caught.exception.code, "photo_bad_file")


class ReadPhoto(unittest.TestCase):
    def setUp(self):
        key = patch.dict("os.environ", {"GEMINI_API_KEY": "test"})
        key.start()
        self.addCleanup(key.stop)
        pause = patch("paycheck.photo.time.sleep")
        self.pause = pause.start()
        self.addCleanup(pause.stop)

    def read(self, *results):
        client, self.call = ai(*results)
        self.addCleanup(client.stop)
        return read_photo(picture())

    def code(self, *results):
        with self.assertRaises(PhotoError) as caught, self.assertLogs(level="WARNING") as _:
            import logging
            logging.warning("keeps assertLogs quiet when nothing is logged")
            self.read(*results)
        return caught.exception.code

    def test_good_reading(self):
        r = self.read(reply(reading(days=[day()])))
        self.assertEqual((r["days"][0]["start"], r["days"][0]["unclear"]), ("08:00", False))

    def test_bad_or_missing_values_are_blanked_and_flagged(self):
        r = self.read(reply(reading(days=[day(start="8am"), day(day="2026-02-30"), day(end=None), day(break_minutes=-5)])))
        self.assertTrue(all(d["unclear"] for d in r["days"]))
        self.assertEqual((r["days"][0]["start"], r["days"][1]["day"], r["days"][3]["break_minutes"]), (None, None, None))

    def test_missing_break_stays_missing(self):
        r = self.read(reply(reading(days=[day(break_minutes=None)])))
        self.assertEqual((r["days"][0]["break_minutes"], r["days"][0]["unclear"]), (None, False))

    def test_backup_model_covers_for_the_first(self):
        for failure in (reply(None), reply(None, FinishReason.SAFETY), httpx2.ReadTimeout("slow"),
                        api_error(errors.ServerError, 503), api_error(errors.ClientError, 429)):
            with self.assertLogs(level="WARNING"):
                self.read(failure, reply(reading(days=[day()])))
            models = [call.kwargs["model"] for call in self.call.call_args_list]
            self.assertEqual(models, [name for name, _ in MODELS])
        self.assertEqual(self.code(reply(None), reply(None)), "photo_not_read")

    def test_tries_again_after_a_pause_when_all_are_busy(self):
        busy = api_error(errors.ServerError, 503)
        with self.assertLogs(level="WARNING"):
            self.read(busy, busy, reply(reading(days=[day()])))
        self.pause.assert_called_once()
        self.assertEqual(self.call.call_args.kwargs["model"], MODELS[0][0])

    def test_empty_answer(self):
        empty = SimpleNamespace(parsed=None, candidates=None)
        self.assertEqual(self.code(empty, empty), "photo_not_read")

    def test_missing_key(self):
        with patch.dict("os.environ", clear=True):
            self.assertEqual(self.code(), "photo_unavailable")
        self.call.assert_not_called()

    def test_failures_become_messages(self):
        for error, code in [(api_error(errors.ClientError, 400), "photo_unavailable"),
                            (api_error(errors.ClientError, 429), "photo_busy"),
                            (api_error(errors.ServerError, 503), "photo_busy"),
                            (httpx2.ReadTimeout("slow"), "photo_busy"),
                            (httpx2.ConnectError("offline"), "photo_unavailable"),
                            (reply(reading(document="other")), "photo_not_pay")]:
            with self.subTest(code=code, error=type(error).__name__):
                self.assertEqual(self.code(error, error, error), code)


class PhotoRoute(unittest.TestCase):
    def setUp(self):
        web._photo_count.update(day=None, used=0)

    def post(self, data):
        return web.app.test_client().post("/api/photo", data={"photo": (io.BytesIO(data), "x.jpg")})

    def test_returns_reading(self):
        with patch("app.read_photo", return_value={"days": []}):
            self.assertEqual(self.post(b"x" * 200_000).json, {"reading": {"days": []}})  # over the 64 KB form limit

    def test_errors(self):
        self.assertEqual(self.post(b"junk").json, {"error": "photo_bad_file"})
        self.assertEqual(web.app.test_client().post("/api/photo").json, {"error": "photo_bad_file"})
        big = self.post(b"x" * (web.MAX_PHOTO_BYTES + 1))
        self.assertEqual((big.status_code, big.json), (413, {"error": "photo_too_big"}))

    def test_daily_limit(self):
        with patch("app.read_photo", return_value={}) as read, patch("app.PHOTO_DAILY_LIMIT", 2):
            answers = [self.post(b"x").json for _ in range(3)]
        self.assertEqual((answers[2], read.call_count), ({"error": "photo_busy"}, 2))


if __name__ == "__main__":
    unittest.main()
