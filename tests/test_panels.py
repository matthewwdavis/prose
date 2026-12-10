"""A figure's panel labels (panels.py), read to fill its legend: from the mosaic document it was
exported from (`mosaic info --json`), a PDF's own text (bold letters standing alone, in one font,
running from a), an SVG's text, or a picture read by the Mac; and the filter: a legend's prompts
never print, its live panel labels print as their text."""
import json
import os
import stat
import sys
import zipfile

import pytest

from prose import journalfigs, pandoc_io, panels

API = [1, 23, 1]


def keys(found, fill=False):
    return [p["panel"] + p["sub"] for p in panels.ordered(found, fill_gaps=fill)]


def test_labels_in_order_with_sub_panels_under_their_panel():
    found = [{"text": "b", "x": 200, "y": 0, "level": 1}, {"text": "a", "x": 0, "y": 0, "level": 1},
             {"text": "c", "x": 0, "y": 100, "level": 1}, {"text": "ii", "x": 80, "y": 110, "level": 2},
             {"text": "i", "x": 20, "y": 110, "level": 2}, {"text": "c(iii)", "x": 140, "y": 111, "level": 2}]
    assert keys(found) == ["a", "b", "c", "ci", "cii", "c(iii)"]
    # (an "i" among letters that reach h is panel i, not a numeral)
    letters = [{"text": ch, "x": i * 10, "y": 0, "level": 1} for i, ch in enumerate("abcdefghi")]
    assert keys(letters)[-1] == "i"
    # (a reader that missed some: the letters between filled in)
    assert keys([{"text": "a"}, {"text": "C"}, {"text": "d"}], fill=True) == ["a", "b", "c", "d"]


def word(text, x, y, font="Helvetica-Bold", size=8.0):
    return {"text": text, "font": font, "size": size, "weight": 400, "x": x, "y": y, "last": x + 0.6 * size * (len(text) - 1)}


def test_a_pdfs_labels_bold_letters_on_their_own_running_from_a():
    words = [word("a", 1, 8), word("b", 200, 8), word("c", 1, 120), word("Height", 20, 8, "Helvetica", 6),
             word("A", 60, 40, "Helvetica", 6), word("Type", 1, 300), word("II", 20, 300)]
    assert [d["text"] for d in panels.labels_in_words(words)] == ["a", "b", "c"]
    # (plot text beside a label, in another font, doesn't stop it being one)
    assert len(panels.labels_in_words([word("a", 1, 8), word("Height", 6, 8, "Helvetica", 6), word("b", 80, 8)])) == 2
    # Not labels: a bold heading's words, nucleotides, one letter alone
    assert panels.labels_in_words([word("a", 1, 8), word("Title", 7, 8), word("b", 1, 50), word("More", 7, 50)]) == []
    assert panels.labels_in_words([word(c, i * 30, 8) for i, c in enumerate("ACGT")]) == []
    assert panels.labels_in_words([word("a", 1, 8)]) == []


def test_characters_make_words():
    chars = [("a", "Helvetica-Bold", 8.0, 400, 1.0, 8.0), ("\r", "", 1.0, -1, 5.0, 8.0),
             ("T", "Helvetica", 6.0, 400, 20.0, 8.0), ("y", "Helvetica", 6.0, 400, 23.5, 8.0), ("p", "Helvetica", 6.0, 400, 26.5, 8.0)]
    assert [w["text"] for w in panels.words_of(chars)] == ["a", "Typ"]


def test_an_svgs_labels(tmp_path):
    svg = tmp_path / "fig.svg"
    svg.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">'
                   '<text x="2" y="10" style="font-family: Arial; font-size: 8px; font-weight: bold;">a</text>'
                   '<text x="100" y="10" style="font-family: Arial; font-size: 8px; font-weight: bold;">b</text>'
                   '<text x="30" y="50" style="font-family: Arial; font-size: 6px;">Height (cm)</text></svg>', encoding="utf-8")
    assert keys(panels.from_svg(str(svg))) == ["a", "b"]


def test_a_pictures_labels_from_text_recognition():
    lines = [(1.0, 0.0, 0.0, 0.012, "a"), (1.0, 0.4, 0.0, 0.012, "C"), (1.0, 0.0, 0.2, 0.012, "d"), (1.0, 0.5, 0.2, 0.012, "12"),
             (1.0, 0.3, 0.3, 0.012, "Scion"), (0.9, 0.6, 0.3, 0.012, "e"), (1.0, 0.1, 0.6, 0.06, "f")]
    found = panels.labels_in_ocr(lines)
    assert sorted(d["text"] for d in found) == ["C", "a", "d", "e"], "numbers, words and a much bigger letter left out"
    assert keys(found, fill=True) == ["a", "b", "c", "d", "e"]


@pytest.fixture
def fake_mosaic(tmp_path, monkeypatch):
    """A mosaic command line that answers `info --json` with a page's labels."""
    info = {"title": "Fig", "pages": [{"number": 1, "labels": [{"text": "a", "x": 0, "y": 0, "level": 1}, {"text": "b", "x": 90, "y": 0, "level": 1},
                                                                {"text": "i", "x": 100, "y": 40, "level": 2}, {"text": "ii", "x": 140, "y": 40, "level": 2}]},
                                      {"number": 2, "alt": ""},
                                      # (a one-panel micrograph whose only "label" is a note's V., for Vasculature; one labelled a alone)
                                      {"number": 3, "labels": [{"text": "V.", "x": 130, "y": 37, "level": 1}]},
                                      {"number": 4, "labels": [{"text": "a", "x": 0, "y": 0, "level": 1}]}]}
    script = tmp_path / "mosaic"
    script.write_text(f"#!{sys.executable}\nimport sys, json\nif sys.argv[1:3] == ['export', '--help']: print('--journal')\n"
                      f"elif sys.argv[1] == 'info': print(json.dumps({info!r}))\n", encoding="utf-8")
    script.chmod(script.stat().st_mode | stat.S_IEXEC)
    monkeypatch.setenv("PROSE_MOSAIC", str(script))
    journalfigs._capable.clear()
    panels._cache.clear()
    return script


@pytest.mark.skipif(os.name == "nt", reason="the fake mosaic is a script")
def test_a_figure_from_mosaic_takes_its_labels_from_the_document(tmp_path, fake_mosaic):
    pdf = tmp_path / "figs.pdf"
    pdf.write_bytes(b"%PDF-1.4 not read")
    (tmp_path / "figs.mff").write_bytes(b"")
    (tmp_path / "figs.mosaic").write_bytes(b"")
    got = panels.figure_panels(str(pdf), None, 1)
    assert got["source"] == "mosaic" and [p["panel"] + p["sub"] for p in got["panels"]] == ["a", "b", "bi", "bii"]
    # (page 2 from a mosaic that gives no labels there: the PDF read instead, which has none)
    panels._cache.clear()
    assert panels.figure_panels(str(pdf), None, 2)["source"] == "pdf"


@pytest.mark.skipif(os.name == "nt", reason="the fake mosaic is a script")
def test_a_one_panel_mosaic_figure_has_no_panels(tmp_path, fake_mosaic):
    """2026-12-09: a one-panel supplementary figure's legend was filled with "(v)" and "Describe panel
    v": mosaic gave its page's one bold "V." (a note: V. = Vasculature) as a label, and prose took
    mosaic's labels as they came. Now as a PDF's text: two at least, from a."""
    pdf = tmp_path / "figs.pdf"
    pdf.write_bytes(b"%PDF-1.4 not read")
    (tmp_path / "figs.mff").write_bytes(b"")
    (tmp_path / "figs.mosaic").write_bytes(b"")
    for page in (3, 4):
        panels._cache.clear()
        got = panels.figure_panels(str(pdf), None, page)
        assert got["source"] == "mosaic" and got["panels"] == [], page
    assert panels.plausible([{"panel": "a", "sub": ""}, {"panel": "a", "sub": "(i)"}, {"panel": "a", "sub": "(ii)"}]) != []


def test_a_picture_nobody_can_read_asks(tmp_path, monkeypatch):
    from PIL import Image
    png = tmp_path / "photo.png"
    Image.new("RGB", (40, 20), "grey").save(png)
    monkeypatch.setattr(panels, "from_picture", lambda path: None)
    panels._cache.clear()
    assert panels.figure_panels(None, str(png), 1) == {"panels": None, "source": None, "ask": True}
    assert panels.figure_panels(None, str(tmp_path / "gone.png"), 1)["panels"] is None


def test_a_real_pdf_figures_labels(tmp_path):
    """Typeset with Typst: a bold 8 pt letter at each panel's corner, plot text beside them."""
    import typst as typst_py
    src = tmp_path / "fig.typ"
    src.write_text('#set page(width: 300pt, height: 200pt, margin: 0pt)\n#set text(font: "Helvetica", size: 6pt)\n'
                   + "".join(f'#place(top + left, dx: {x}pt, dy: {y}pt)[#text(size: 8pt, weight: "bold")[{c}]]\n'
                             f'#place(top + left, dx: {x + 12}pt, dy: {y + 1}pt)[Height of the trees (cm)]\n'
                             for c, x, y in (("a", 2, 2), ("b", 150, 2), ("c", 2, 100), ("d", 150, 100))), encoding="utf-8")
    pdf = tmp_path / "fig.pdf"
    pdf.write_bytes(typst_py.compile(str(src), format="pdf"))
    assert keys(panels.from_pdf(str(pdf), 1)) == ["a", "b", "c", "d"]


# The filter: prompts never print; live labels print as their text
def span(cls, kv, content):
    return {"t": "Span", "c": [["", [cls], kv], content]}


def caption():
    return [span("prose-prompt", [["kind", "title"], ["panel", ""]], [{"t": "Str", "c": "Title"}]), {"t": "Space"},
            span("prose-panel", [], []),
            span("prose-panel-label", [["panel", "a"]], [{"t": "Strong", "c": [{"t": "Str", "c": "a"}]}, {"t": "Str", "c": ","}]),
            {"t": "Space"}, {"t": "Str", "c": "Height."}, {"t": "Space"},
            span("prose-panel", [], []),
            span("prose-panel-label", [["panel", "b"]], [{"t": "Strong", "c": [{"t": "Str", "c": "b"}]}, {"t": "Str", "c": ","}]),
            {"t": "Space"}, span("prose-prompt", [["kind", "panel"], ["panel", "b"]], [{"t": "Str", "c": "Describe panel b"}])]


def doc_with(cap):
    img = {"t": "Image", "c": [["", [], [["page", "1"], ["width", "80mm"], ["pin", "true"]]], cap, ["assets/fig.png", ""]]}
    fig = {"t": "Figure", "c": [["fig-a", [], []], [None, [{"t": "Plain", "c": cap}]], [{"t": "Plain", "c": [img]}]]}
    return {"pandoc-api-version": API, "meta": {}, "blocks": [{"t": "Para", "c": [{"t": "Str", "c": "Text."}]}, fig]}


def test_prompts_never_print_and_labels_print_as_their_text(tmp_path):
    from PIL import Image
    os.makedirs(tmp_path / "assets", exist_ok=True)
    Image.new("RGB", (40, 20), "grey").save(tmp_path / "assets" / "fig.png")
    typ = pandoc_io.json_to_typst(doc_with(caption()), "nature", {})
    assert "Describe panel" not in typ and "Title" not in typ
    assert "#strong[a], Height. #strong[b]," in typ, typ[-600:]
    tex = pandoc_io.json_to_latex(doc_with(caption()), "nature", {})
    assert "Describe panel" not in tex and "\\textbf{a}, Height. \\textbf{b}," in tex
    out = tmp_path / "f.docx"
    pandoc_io.json_to_docx(doc_with(caption()), str(out), "nature", cwd=str(tmp_path))
    with zipfile.ZipFile(out) as z:
        xml = z.read("word/document.xml").decode("utf-8")
    assert "Describe panel" not in xml and "Title" not in xml and "Height." in xml


def test_the_api_reads_each_figures_panels(tmp_path, monkeypatch):
    from prose.app import api as api_mod
    monkeypatch.setattr(panels, "figure_panels", lambda original, asset, page: {"panels": [{"panel": "a", "sub": ""}], "source": "pdf", "ask": False})
    a = api_mod.Api.__new__(api_mod.Api)
    a.workspaces = {}
    assert a.figure_panels("doc", [{"id": "fig-1", "original": "/x.pdf", "page": 1, "asset": "x.pdf"}]) == [
        {"id": "fig-1", "panels": [{"panel": "a", "sub": ""}], "source": "pdf", "ask": False}]


# Where each panel's label is (panel-refs: a figure reference followed to its panel flashes it there)
def test_label_places_as_fractions_of_the_page(tmp_path):
    found = [{"text": "a", "x": 0, "y": 0, "level": 1}, {"text": "b", "x": 90, "y": 0, "level": 1},
             {"text": "c(ii)", "x": 45, "y": 60, "level": 1}, {"text": "ii", "x": 140, "y": 40, "level": 2}]
    assert panels.spots(found, 180, 120) == {"a": [0.0, 0.0], "b": [0.5, 0.0], "c(ii)": [0.25, 0.5], "c": [0.25, 0.5]}
    assert panels.spots(found, 0, 120) == {}
    # A PDF's labels, with the page's size
    import typst as typst_py
    src = tmp_path / "fig.typ"
    src.write_text('#set page(width: 300pt, height: 200pt, margin: 0pt)\n#set text(font: "Helvetica", size: 6pt)\n'
                   + "".join(f'#place(top + left, dx: {x}pt, dy: {y}pt)[#text(size: 8pt, weight: "bold")[{c}]]\n'
                             for c, x, y in (("a", 2, 2), ("b", 150, 2), ("c", 2, 100))), encoding="utf-8")
    pdf = tmp_path / "fig.pdf"
    pdf.write_bytes(typst_py.compile(str(src), format="pdf"))
    panels._cache.clear()
    got = panels.figure_panels(None, str(pdf), 1)
    assert set(got["spots"]) == {"a", "b", "c"}
    bx, by = got["spots"]["b"]
    assert abs(bx - 0.5) < 0.03 and by < 0.05
    assert abs(got["spots"]["c"][1] - 0.5) < 0.05


@pytest.mark.skipif(os.name == "nt", reason="the fake mosaic is a script")
def test_a_mosaic_figures_label_places(tmp_path, fake_mosaic):
    info = {"pages": [{"number": 1, "width_pt": 180, "height_pt": 120,
                       "labels": [{"text": "a", "x": 0, "y": 0, "level": 1}, {"text": "b", "x": 90, "y": 60, "level": 1}]}]}
    fake_mosaic.write_text(f"#!{sys.executable}\nimport sys, json\nif sys.argv[1:3] == ['export', '--help']: print('--journal')\n"
                           f"elif sys.argv[1] == 'info': print(json.dumps({info!r}))\n", encoding="utf-8")
    pdf = tmp_path / "figs.pdf"
    pdf.write_bytes(b"%PDF-1.4 not read")
    (tmp_path / "figs.mosaic").write_bytes(b"")
    panels._cache.clear()
    got = panels.figure_panels(str(pdf), None, 1)
    assert got["source"] == "mosaic" and got["spots"] == {"a": [0.0, 0.0], "b": [0.5, 0.5]}
