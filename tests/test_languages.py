"""Every message exists in every language, with the same blanks to fill."""
import json
import re
import unittest
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).parent.parent
LANG = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in (ROOT / "static/lang").glob("*.json")}
EN = LANG["en"]
HTML = (ROOT / "static/index.html").read_text(encoding="utf-8")
JS = (ROOT / "static/app.js").read_text(encoding="utf-8")


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.key, self.texts, self.untagged = None, {}, []

    def handle_starttag(self, tag, attrs):
        self.key = dict(attrs).get("data-i18n")

    def handle_endtag(self, tag):
        self.key = None

    def handle_data(self, data):
        if self.key:
            self.texts[self.key] = data
        elif data.strip():
            self.untagged.append(data.strip())


class Languages(unittest.TestCase):
    def test_same_messages_and_blanks(self):
        for code, words in LANG.items():
            self.assertEqual(words.keys(), EN.keys(), code)
            for key, text in words.items():
                with self.subTest(language=code, key=key):
                    self.assertTrue(text.strip())
                    self.assertEqual(sorted(re.findall(r"{\w+}", text)), sorted(re.findall(r"{\w+}", EN[key])))

    def test_page_text_is_all_translatable_and_matches_english(self):
        page = Page()
        page.feed(HTML)
        for key, text in page.texts.items():
            self.assertEqual(text, EN[key])
        self.assertEqual(page.untagged, ["PayCheck", "English", "বাংলা", "தமிழ்"])

    def test_every_code_from_the_server_has_words(self):
        def codes(file, pattern):
            return set(re.findall(pattern, (ROOT / file).read_text(encoding="utf-8")))
        wanted = {"find_" + c for c in codes("paycheck/engine.py", r'(?:flag|Finding)\("(\w+)"')}
        wanted |= {"ded_" + c for c in codes("paycheck/engine.py", r'    [A-Z_]+ = "(\w+)"') - {"monthly", "daily"}}
        wanted |= {"group_" + c for c in codes("paycheck/engine.py", r'\("(\w+)", {D\.')}
        wanted |= {"err_" + c for c in codes("paycheck/form.py", r'errors\[[^\]]+\] = "(\w+)"')}
        wanted |= {"err_" + c for c in codes("paycheck/photo.py", r'"(photo_\w+)"') | codes("app.py", r'"(photo_\w+)"')}
        self.assertGreater(len(wanted), 35)
        self.assertEqual(wanted - EN.keys(), set())

    def test_no_unused_messages(self):
        dynamic = ("err_", "find_", "ded_", "group_", "kind_")
        unused = [k for k in EN if not k.startswith(dynamic) and f'"{k}"' not in HTML + JS
                  and f'"{k.removesuffix("_text")}"' not in JS]
        self.assertEqual(unused, [])


if __name__ == "__main__":
    unittest.main()
