"""An annotated PDF read back (pdfnotes.py): a typeset page annotated here as a co-author would in
Preview or Acrobat (a highlight with a note, a strike-through, an insertion, a sticky note, a pen
drawing), each read with its author, date, the words it's on and those around them."""
import ctypes
import os
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

TEXT = ("Irrigated trees lose apical dominance in the nursery, and their shoots branch again and again.\n\n"
        "Affected trees grow very tall shoots in their first year.\n\n"
        "Roots spread wide in sandy soil, as in healthy trees.")


def wide(s):
    return ctypes.cast(ctypes.create_string_buffer((s + "\0").encode("utf-16-le")), ctypes.POINTER(ctypes.c_ushort))


def annotated(tmp_path):
    """The page, typeset, then annotated through pdfium."""
    import pypdfium2 as pdfium
    import pypdfium2.raw as r
    import typst
    src = tmp_path / "page.typ"
    src.write_text('#set page(paper: "us-letter", margin: 1in)\n#set text(size: 12pt)\n' + TEXT, encoding="utf-8")
    plain = tmp_path / "plain.pdf"
    plain.write_bytes(typst.compile(str(src), format="pdf"))
    pdf = pdfium.PdfDocument(str(plain))
    page = pdf[0]
    tp = page.get_textpage()

    def box(words):
        s = tp.search(words)
        i, n = s.get_next()
        boxes = [tp.get_charbox(k) for k in range(i, i + n)]
        return min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)

    def make(kind, rect, contents="", author="Nora", quads=None, ink=None):
        a = r.FPDFPage_CreateAnnot(page.raw, kind)
        x0, y0, x1, y1 = rect
        r.FPDFAnnot_SetRect(a, ctypes.byref(r.FS_RECTF(x0, y1, x1, y0)))
        for q in quads or []:
            qx0, qy0, qx1, qy1 = q
            r.FPDFAnnot_AppendAttachmentPoints(a, ctypes.byref(r.FS_QUADPOINTSF(qx0, qy1, qx1, qy1, qx0, qy0, qx1, qy0)))
        for stroke in ink or []:
            pts = (r.FS_POINTF * len(stroke))(*[r.FS_POINTF(x, y) for x, y in stroke])
            r.FPDFAnnot_AddInkStroke(a, pts, len(stroke))
        r.FPDFAnnot_SetStringValue(a, b"T", wide(author))
        r.FPDFAnnot_SetStringValue(a, b"M", wide("D:20261115093000-08'00'"))
        if contents:
            r.FPDFAnnot_SetStringValue(a, b"Contents", wide(contents))
        r.FPDFPage_CloseAnnot(a)

    hb = box("apical dominance")
    make(r.FPDF_ANNOT_HIGHLIGHT, hb, "Say which hormone.", quads=[hb])
    sb = box("very ")
    make(r.FPDF_ANNOT_STRIKEOUT, sb, quads=[sb])
    rb = box("Roots")
    make(r.FPDF_ANNOT_CARET, (rb[2] - 3, rb[1], rb[2] + 3, rb[3]), " deeply")
    ab = box("Affected")
    make(r.FPDF_ANNOT_TEXT, (ab[0], ab[3] - 18, ab[0] + 18, ab[3]), "Which trees? All of them?", author="Ann")
    yb = box("sandy soil")
    make(r.FPDF_ANNOT_INK, (yb[0], yb[1] - 12, yb[2], yb[3] + 12), ink=[[(yb[0] + k * 6, yb[1] + (k % 2) * 10) for k in range(12)]])
    out = tmp_path / "annotated.pdf"
    pdf.save(str(out))
    return str(out)


@pytest.fixture()
def notes(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.pdfnotes
    importlib.reload(prose.pdfnotes)
    return prose.pdfnotes.read(annotated(tmp_path), str(tmp_path / "assets"), read_handwriting=False), tmp_path


def test_notes_read_with_their_words(notes):
    got, tmp = notes
    by = {n["kind"]: n for n in got["notes"]}
    assert got["pages"] == 1 and len(got["notes"]) == 4, "(pdfium can't make an insertion mark: tested on its own below)"
    h = by["comment"] if by["comment"]["text"] == "Say which hormone." else next(n for n in got["notes"] if n["text"] == "Say which hormone.")
    assert h["marked"] == "apical dominance" and h["author"] == "Nora" and h["date"] == "2026-11-15T09:30:00-08:00"
    assert h["before"].endswith("Irrigated trees lose ") and h["after"].startswith(" in the nursery")
    d = by["delete"]
    assert d["marked"] in ("very", "very ") and d["before"].endswith("Affected trees grow ") and d["after"].lstrip().startswith("tall shoots")
    sticky = next(n for n in got["notes"] if n["text"] == "Which trees? All of them?")
    assert sticky["kind"] == "comment" and sticky["author"] == "Ann" and sticky["marked"] == "Affected"
    drawing = by["drawing"]
    assert drawing["image"] and os.path.exists(tmp / "assets" / drawing["image"]) and drawing["marked"] in ("sandy", "soil")


def test_insertion_point(tmp_path):
    """Where an insertion mark points: before or after the character at its middle."""
    from prose.pdfengine import open_pdf
    from prose.pdfnotes import _Page
    with open_pdf(annotated(tmp_path)) as h:
        page = _Page(h, 0)
        s = page.text.search("Roots")
        i, n = s.get_next()
        last = page.text.get_charbox(i + n - 1)
        before, after = page.insertion_point((last[2] - 1.5, last[1], last[2] + 4.5, last[3]))
        assert before.endswith("Roots") and after.startswith(" spread wide")
        first = page.text.get_charbox(i)
        before, after = page.insertion_point((first[0] - 3, first[1], first[0] + 1, first[3]))
        assert after.startswith("Roots spread"), "before the R"


def test_pdf_dates():
    from prose.pdfnotes import _date
    assert _date("D:20261115093000-08'00'") == "2026-11-15T09:30:00-08:00"
    assert _date("D:20261115") == "2026-11-15T00:00:00"
    assert _date("D:20261115093000Z") == "2026-11-15T09:30:00Z"
    assert _date("") is None


def test_replies_and_replacements_grouped():
    from prose.pdfnotes import group
    base = {"_pno": 0, "_irt_nm": None, "_irt_rect": None, "_rt": "", "page": 1}
    notes = [
        {**base, "id": "a", "kind": "delete", "marked": "very", "_nm": "s1", "_rect": (1, 2, 3, 4)},
        {**base, "id": "b", "kind": "insert", "text": "rather", "_nm": "c1", "_rect": (3, 2, 4, 4), "_irt_nm": "s1", "_rt": "Group"},
        {**base, "id": "c", "kind": "comment", "text": "Why?", "_nm": "n1", "_rect": (9, 9, 10, 10)},
        {**base, "id": "d", "kind": "comment", "text": "Because.", "_nm": "n2", "_rect": (9, 9, 10, 10), "_irt_rect": (9, 9, 10, 10), "_rt": "R"},
    ]
    got = group(notes)
    assert [n["id"] for n in got] == ["a", "c", "d"]
    assert got[0]["kind"] == "replace" and got[0]["replaces_with"] == "rather"
    assert got[2]["reply_to"] == "c" and not any(k.startswith("_") for n in got for k in n)


@pytest.mark.skipif(sys.platform != "darwin", reason="handwriting is read by macOS's Vision")
def test_handwriting_read(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.pdfnotes
    importlib.reload(prose.pdfnotes)
    from PIL import Image, ImageDraw, ImageFont
    img = Image.new("L", (900, 220), 255)
    try:
        font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Bradley Hand Bold.ttf", 64)
    except OSError:
        pytest.skip("no handwriting font to draw with")
    ImageDraw.Draw(img).text((30, 60), "cite Smith here", fill=0, font=font)
    img.save(tmp_path / "hand.png")
    words, conf = prose.pdfnotes.read_words(str(tmp_path / "hand.png"))
    assert words.lower() == "cite smith here" and conf > 0.5
