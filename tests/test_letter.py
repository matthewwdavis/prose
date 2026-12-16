"""A cover letter (the Cover Letter template): its letterhead, date and addressee from the export's
metadata, on prose's pages (Typst) and in its PDF (LaTeX, typeset by Tectonic), the same design."""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT_URL = __import__("pathlib").Path(ROOT).as_uri()   # (what an import names: a path only works as one off Windows)
NODE = os.path.join(os.path.dirname(sys.executable), "node")
sys.path.insert(0, ROOT)

from prose import exporting, journals, pandoc_io  # noqa: E402

SCRIPT = """
import { letterDoc } from "%s/editor/src/letter.js";
import { docToPandoc } from "%s/editor/src/pandoc.js";
const journal = { name: "Nature", cover_letter: { type: "Article", reviewers: "letter", points: ["why the work matters"] } };
const doc = letterDoc({ title: "Leaf area", journal, reviewers: { suggested: [{ name: "Ann Smith", institution: "UC Riverside" }], excluded: [] } });
const meta = { letterhead: { name: "Test Writer", position: "PhD Candidate", department: "Plant Biology", institution: "Example University",
  address: ["1 Example Road", "Ashby, CA 90000"], email: "writer@example.edu", phone: "" }, date: "November 14, 2026",
  recipient: ["The Editors", "Nature"], closing: "Sincerely," };
process.stdout.write(JSON.stringify(docToPandoc(doc, {}, { meta })));
""" % (ROOT_URL, ROOT_URL)


def letter_json(tmp_path):
    path = tmp_path / "letter.mjs"
    path.write_text(SCRIPT, encoding="utf-8")
    return json.loads(subprocess.run([NODE, str(path)], capture_output=True, text=True, encoding="utf-8", check=True).stdout)


class WS:
    def __init__(self, d):
        self.dir = str(d)
        self.renderer = None
        self.assets = os.path.join(self.dir, "assets")


def test_letter_on_the_pages(tmp_path):
    import typst
    pd = letter_json(tmp_path)
    assert journals.journal("cover_letter")["letter"] and journals.has_latex("cover_letter")
    src = pandoc_io.json_to_typst(pd, "cover_letter", journals.typst_variables("cover_letter", False, {}, None, None), cwd=str(tmp_path))
    flat = " ".join(src.split())   # (pandoc wraps its lines: a space to Typst)
    for words in ("smallcaps[Test Writer]", "PhD Candidate", "1 Example Road", "November 14, 2026", "The Editors", "Sincerely,", "Leaf area"):
        assert words in flat, words
    path = tmp_path / "letter.typ"
    path.write_text(src, encoding="utf-8")
    assert typst.compile(str(path), root=str(tmp_path), format="pdf")[:4] == b"%PDF"


def test_letter_pdf_by_tectonic(tmp_path):
    import pypdfium2 as pdfium
    pd = letter_json(tmp_path)
    out = str(tmp_path / "Cover letter.pdf")
    got = exporting.export_letter_pdf(WS(tmp_path), pd, {"journal": "cover_letter"}, [], out)
    assert got["typeset"] == ("latex" if exporting.tool("tectonic") else "typst")
    text = pdfium.PdfDocument(out)[0].get_textpage().get_text_range()
    for words in ("Test Writer", "The Editors", "Please consider our manuscript", "Suggested reviewers", "Ann Smith", "Sincerely"):
        assert words in text.replace("\r\n", " ").replace("\n", " "), words
