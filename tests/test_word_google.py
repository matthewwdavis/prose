"""A Word file for Google Docs (exporting.word_for_google; settings forGoogle). Google Docs' importer
drops Word's frames (w:framePr), which float a figure and its legend: seen in a two-column manuscript
uploaded to Google Drive and downloaded again (Dec 2026), where all 16 framed paragraphs came back as
ordinary ones, each full-width picture inside a column half as wide and each legend centred down it,
while the figures without a frame were as sent, and so were the one- and two-column sections. So the
file for Google Docs has none of what Google Docs can't lay out, in any journal; Word's own file
floats its figures as before."""
import copy
import io
import os
import re
import tempfile
import zipfile

import pytest

from test_columns import KEY, figure, head, inl, pictures, sample

# What Google Docs' importer drops, flattens or moves: frames, text boxes, floating tables, pictures
# anchored to the page, and the fallbacks they're wrapped in
HOSTILE = {"a frame": r"<w:framePr\b", "a text box": r"<(?:wps|v|w):(?:txbx|textbox|txbxContent)\b", "a floating table": r"<w:tblpPr\b",
           "an anchored picture": r"<wp:anchor\b", "alternate content": r"<mc:AlternateContent\b"}


@pytest.fixture()
def ws(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    import importlib
    import prose.constants
    importlib.reload(prose.constants)
    import prose.workspace
    importlib.reload(prose.workspace)
    w = prose.workspace.Workspace()
    pictures(w.dir)
    yield w
    w.close()


def keys():
    from prose import journals
    return [k for k, j in journals.public().items() if not j.get("letter") and not k.startswith("my_")]


def export(ws, tmp_path, key, doc, name="google.docx", **settings):
    from prose import exporting
    out = str(tmp_path / name)
    exporting.export_docx(ws, doc, {"journal": key, "forGoogle": True, **settings}, [], out)
    # (read whole, not left open: on Windows an open file can't be exported over again)
    with open(out, "rb") as fh:
        return zipfile.ZipFile(io.BytesIO(fh.read()))


def hostile(z):
    return {f"{what} in {n}" for n in z.namelist() if n.startswith("word/") and n.endswith(".xml")
            for what, rx in HOSTILE.items() if re.search(rx, z.read(n).decode("utf-8"))}


def paragraphs(z):
    return re.findall(r"<w:p\b[^>]*>(?:(?!</w:p>).)*</w:p>", z.read("word/document.xml").decode("utf-8"), re.S)


def style(p):
    return (re.search(r'<w:pStyle w:val="([^"]+)"', p) or [None, ""])[1]


def text(p):
    return "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", p)).replace("\u00a0", " ")


def section_of(ps, i):
    """The section a paragraph is in: the next section break's (columns, page width less margins, EMU)."""
    for p in ps[i:]:
        m = re.search(r"<w:sectPr\b.*?</w:sectPr>", p, re.S)
        if m:
            return sect(m.group(0))
    return None


def sect(sp):
    n = lambda rx: int((re.search(rx, sp) or [0, 0])[1])   # noqa: E731
    cols = n(r'<w:cols\b[^>]*w:num="(\d+)"') or 1
    room = n(r'<w:pgSz\b[^>]*w:w="(\d+)"') - n(r'<w:pgMar\b[^>]*w:left="(\d+)"') - n(r'<w:pgMar\b[^>]*w:right="(\d+)"')
    return cols, (room - (cols - 1) * n(r'<w:cols\b[^>]*w:space="(\d+)"')) // cols * 635


@pytest.mark.parametrize("key", keys())
def test_nothing_google_docs_cannot_lay_out(ws, tmp_path, key):
    z = export(ws, tmp_path, key, sample())
    assert not hostile(z), key
    ps = paragraphs(z)
    final = sect(re.findall(r"<w:sectPr\b.*?</w:sectPr>", z.read("word/document.xml").decode(), re.S)[-1])
    figs = [i for i, p in enumerate(ps) if "<w:drawing" in p]
    assert len(figs) == 2, key
    for i in figs:
        # (the picture in the text, no wider than what it's in, with no indents out into the margins)
        cols, room = section_of(ps, i) or final
        wide = int(re.search(r'<wp:extent cx="(\d+)"', ps[i]).group(1))
        assert "<wp:inline" in ps[i] and wide <= room + 635, (key, wide, room, cols)
        assert not re.search(r'w:(?:left|right)="-', ps[i]), key
        # (its legend the next paragraph, an ordinary one, kept with it)
        assert style(ps[i + 1]) == "ImageCaption" and "Legend of fig-" in text(ps[i + 1]), key
        assert re.search(r"<w:keepNext\s*/>", ps[i]), key


def test_a_picture_scaled_keeps_its_shape(ws, tmp_path):
    """Nature's page is narrower than a 177.8 mm figure: scaled to fit, its height with it, both sizes
    Word keeps (the drawing's and the picture's) the same."""
    ps = paragraphs(export(ws, tmp_path, "nature", sample()))
    p = next(p for p in ps if "<w:drawing" in p)
    cx, cy = map(int, re.search(r'<wp:extent cx="(\d+)" cy="(\d+)"', p).groups())
    assert cx < 177 / 25.4 * 914400 and abs(cx / cy - 177.8 / 70) < 0.02
    assert (str(cx), str(cy)) == re.search(r'<a:ext\b[^>]*cx="(\d+)"[^>]*cy="(\d+)"', p).groups()


def test_two_columns_each_wide_figure_in_a_one_column_section(ws, tmp_path):
    """The in-house bioRxiv layout, where it went wrong: the wide figure and its legend together in one
    column across the page, the text's two columns before and after; the narrow one in its column."""
    ps = paragraphs(export(ws, tmp_path, KEY, sample()))
    at = {t: next(i for i, p in enumerate(ps) if t in text(p)) for t in ("Legend of fig-wide", "Legend of fig-narrow", "Opening.")}
    wide, narrow = at["Legend of fig-wide"], at["Legend of fig-narrow"]
    assert section_of(ps, at["Opening."])[0] == 2
    assert section_of(ps, wide)[0] == section_of(ps, wide - 1)[0] == 1
    assert section_of(ps, narrow)[0] == section_of(ps, narrow - 1)[0] == 2


def test_word_itself_still_floats_them(ws, tmp_path):
    z = export(ws, tmp_path, KEY, sample(), "word.docx", forGoogle=False)
    assert hostile(z) == {"a frame in word/document.xml"}


def after_a_heading():
    doc = sample()
    b = doc["blocks"]
    fig = b.pop(next(i for i, x in enumerate(b) if x["t"] == "Figure" and x["c"][0][0] == "fig-wide"))
    at = next(i for i, x in enumerate(b) if x["t"] == "Header" and x["c"][2][0]["c"] == "Discussion")
    b.insert(at + 1, fig)
    b.insert(at + 3, head("Field trials", level=2))
    b.insert(at + 4, {"t": "Para", "c": inl("Trials ran.")})
    return doc


@pytest.mark.parametrize("key", [KEY, "nature"])
def test_a_figure_typed_after_a_heading_goes_after_its_first_paragraph(ws, tmp_path, key):
    """In the text it would leave the heading alone above it; back in prose it's where it was typed."""
    from prose import pandoc_io
    z = export(ws, tmp_path, key, after_a_heading())
    ps = [p for p in paragraphs(z) if text(p) or "<w:drawing" in p]
    h = next(i for i, p in enumerate(ps) if text(p) == "Discussion")
    assert text(ps[h + 1]).startswith("Text.") and "<w:drawing" in ps[h + 2] and "Legend of fig-wide" in text(ps[h + 3])
    assert text(ps[h + 4]) == "Field trials"
    back = pandoc_io.docx_to_json(str(tmp_path / "google.docx"), tempfile.mkdtemp())["blocks"]
    i = next(i for i, b in enumerate(back) if b["t"] == "Figure" and "wide" in str(b["c"][1]))
    assert back[i - 1]["t"] == "Header" and back[i + 1]["t"] == "Para"


def test_keep_here_stays_after_its_heading(ws, tmp_path):
    doc = after_a_heading()
    fig = next(b for b in doc["blocks"] if b["t"] == "Figure" and b["c"][0][0] == "fig-wide")
    fig["c"][2][0]["c"][0]["c"][0][2].append(["pin", "true"])
    ps = [p for p in paragraphs(export(ws, tmp_path, KEY, doc)) if text(p) or "<w:drawing" in p]
    h = next(i for i, p in enumerate(ps) if text(p) == "Discussion")
    assert "<w:drawing" in ps[h + 1]


def test_a_legend_too_long_for_the_picture_s_page_may_run_on(ws, tmp_path):
    doc = sample()
    fig = next(b for b in doc["blocks"] if b["t"] == "Figure" and b["c"][0][0] == "fig-wide")
    short = copy.deepcopy(doc)
    fig["c"][1][1][0]["c"] = inl("Legend of fig-wide. " + "Every tree was measured each week. " * 200)
    of = lambda d, n: next(p for p in paragraphs(export(ws, tmp_path, KEY, d, n)) if "Legend of fig-wide" in text(p))   # noqa: E731
    assert '<w:keepLines w:val="0"/>' in of(doc, "long.docx")
    assert "<w:keepLines" not in of(short, "short.docx")   # (whole, as its style says)


def test_send_to_google_docs_makes_that_file(ws, tmp_path, monkeypatch):
    from prose import gdrive
    from prose.app import api as api_module
    a = api_module.Api.__new__(api_module.Api)
    monkeypatch.setattr(api_module.Api, "workspace", lambda self, doc_id: ws)
    sent = {}
    monkeypatch.setattr(gdrive, "upload_docx", lambda path, name, **_: sent.update(z=zipfile.ZipFile(path), name=name) or {"id": "1", "link": "x"})
    a.google_send("d", sample(), {"journal": KEY}, [], "Trees", "doc/version")
    assert not hostile(sent["z"]) and os.path.basename(sent["z"].filename) == "for-google.docx"
