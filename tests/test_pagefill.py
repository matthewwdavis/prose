"""Filling the page: a figure that doesn't fit where it's placed goes, with its legend, to the top
or bottom of a page, and the text carries on, so no page is left part empty. One kept where it is
(Keep Here) prints there, as before. A short table does the same; a long one stays in the text."""
import os
import re

import pypdfium2 as pdfium
import pytest
import typst
from PIL import Image

from prose import journals, pandoc_io
from prose.render import moved_figures


def inl(text):
    out = []
    for i, w in enumerate(text.split()):
        out += ([{"t": "Space"}] if i else []) + [{"t": "Str", "c": w}]
    return out


def para(k, n=9):
    return {"t": "Para", "c": inl(f"Paragraph {k}. " + "The trees grew through the season and were measured each week. " * n)}


def figure(i, pin=False, pos=None):
    kv = [["width", "120mm"]] + ([["pin", "true"]] if pin else []) + ([["float-pos", str(pos)]] if pos is not None else [])
    return {"t": "Figure", "c": [[f"fig-{i}", [], []], [None, [{"t": "Plain", "c": inl(f"The legend of figure {i}, which says what its panels show.")}]],
            [{"t": "Plain", "c": [{"t": "Image", "c": [["", [], kv], [], ["fig.png", ""]]}]}]]}


def table(i, rows, pin=False):
    cell = lambda t: [["", [], []], {"t": "AlignDefault"}, 1, 1, [{"t": "Plain", "c": inl(t)}]]   # noqa: E731
    row = lambda r: [["", [], []], [cell(f"row {r}"), cell("value")]]   # noqa: E731
    t = {"t": "Table", "c": [["", [], []], [None, [{"t": "Plain", "c": inl(f"Caption of table {i}.")}]],
                             [[{"t": "AlignDefault"}, {"t": "ColWidthDefault"}]] * 2, [["", [], []], [row("head")]],
                             [[["", [], []], 0, [], [row(r) for r in range(rows)]]], [["", [], []], []]]}
    return {"t": "Div", "c": [[f"tbl-{i}", [], [["pin", "true"]] if pin else []], [t]]}


def typeset(tmp_path, blocks, key="nature"):
    Image.new("RGB", (900, 1100), (200, 215, 235)).save(tmp_path / "fig.png")
    doc = {"pandoc-api-version": [1, 23, 1], "meta": {"title": {"t": "MetaInlines", "c": inl("Filling pages")}}, "blocks": blocks}
    src = pandoc_io.json_to_typst(doc, key, journals.typst_variables(key, False, {}))
    (tmp_path / "main.typ").write_text(src, encoding="utf-8")
    pdf = typst.compile(str(tmp_path / "main.typ"), root=str(tmp_path), format="pdf")
    return src, pdfium.PdfDocument(pdf)


def fill(pdf, index=0):
    """How far down a page its text and pictures reach, leaving the page number out (0 to 1)."""
    im = pdf[index].render(scale=0.5).to_pil().convert("L")
    px = im.load()
    for y in range(int(im.height * 0.93), -1, -1):
        if any(px[x, y] < 200 for x in range(0, im.width, 3)):
            return y / im.height
    return 0.0


BLOCKS = lambda pin=False: [para(1), para(2), para(3), para(4), figure(1, pin), para(5), para(6), para(7), para(8)]   # noqa: E731


@pytest.mark.parametrize("key", ["nature", "general", "plos_genetics", "biorxiv_house", "ucdavis_dissertation"])
def test_a_figure_that_does_not_fit_leaves_no_empty_space(tmp_path, key):
    src, pdf = typeset(tmp_path, BLOCKS(), key)
    assert "f(auto)" in src   # (it goes to the top or bottom of a page when it does not fit)
    text = [pdf[i].get_textpage().get_text_range() for i in range(len(pdf))]
    first = next(i for i, t in enumerate(text) if "Paragraph 1." in t)   # (a dissertation has its title pages first)
    assert fill(pdf, first) > 0.8, f"the page it didn't fit on is filled with text ({fill(pdf, first):.2f})"
    assert "legend of figure 1" in text[first + 1]   # (its legend went with it)


def test_keep_here_prints_it_where_it_is_placed(tmp_path):
    src, pdf = typeset(tmp_path, BLOCKS(pin=True))
    assert "placement: auto" not in src
    assert fill(pdf) < 0.75, "the page it didn't fit on is left as it was"


def test_a_short_table_fills_the_page_and_a_long_one_runs_on(tmp_path):
    _, pdf = typeset(tmp_path, [para(1), para(2), para(3), para(4), para(5, 5), table(1, 14), para(6), para(7), para(8)])
    assert fill(pdf) > 0.8
    assert "Caption of table 1" in pdf[1].get_textpage().get_text_range()
    src, pdf = typeset(tmp_path, [para(1), table(2, 90), para(2)])
    first = pdf[0].get_textpage().get_text_range()
    assert len(pdf) >= 3 and "Paragraph 1." in first and "row 0" in first   # (it starts where it's placed and runs on)
    src, _ = typeset(tmp_path, [para(1), table(3, 5, pin=True), para(2)])
    assert "placement: auto" not in src


def test_where_each_figure_landed_is_told(tmp_path):
    # (as render.py asks Typst: the place in the text, <blk>, and the figure itself, <flt>)
    blk = lambda pos: {"t": "RawBlock", "c": ["typst", f"#context [#metadata((id: {pos}, page: here().page(), y: here().position().y.pt())) <blk>]"]}   # noqa: E731
    blocks = []
    for pos, b in ((10, para(1)), (20, para(2)), (30, para(3)), (40, para(4)), (50, figure(1, pos=50)), (60, para(5)), (70, para(6)), (80, figure(2, pin=True, pos=80)), (90, para(7))):
        blocks += [blk(pos), b]
    Image.new("RGB", (900, 1100), (200, 215, 235)).save(tmp_path / "fig.png")
    doc = {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": blocks}
    (tmp_path / "main.typ").write_text(pandoc_io.json_to_typst(doc, "nature", journals.typst_variables("nature", False, {})), encoding="utf-8")
    import json
    compiler = typst.Compiler(str(tmp_path / "main.typ"), root=str(tmp_path))
    compiler.compile(format="pdf")
    markers = json.loads(compiler.query("<blk>", field="value"))
    landed = json.loads(compiler.query("<flt>", field="value"))
    assert sorted(f["id"] for f in landed) == [50, 80]
    moved = moved_figures(markers, landed, top=72)
    assert [(m["id"], m["page"], m["where"]) for m in moved] == [(50, 2, "top")]   # (the kept one is where it was placed)


def test_moved_figures_by_hand():
    marks = [{"id": 1, "page": 1, "y": 100}, {"id": 5, "page": 1, "y": 600}, {"id": 9, "page": 1, "y": 620}, {"id": 12, "page": 2, "y": 80}]
    assert moved_figures(marks, [{"id": 5, "page": 1, "y": 604}], 72) == []                                   # in place
    assert moved_figures(marks, [{"id": 5, "page": 2, "y": 72}], 72) == [{"id": 5, "page": 2, "where": "top"}]
    assert moved_figures(marks, [{"id": 5, "page": 1, "y": 72}], 72) == [{"id": 5, "page": 1, "where": "top"}]
    assert moved_figures(marks, [{"id": 5, "page": 1, "y": 700}], 72) == [{"id": 5, "page": 1, "where": "bottom"}]   # (the text after it is above it)
    assert moved_figures(marks, [{"id": 77, "page": 1, "y": 72}], 72) == []                                    # (no place known)


@pytest.mark.parametrize("key", ["nature", "general", "biorxiv_house"])
def test_a_figure_that_fits_stays_where_it_is_placed(tmp_path, key):
    # (a float may go to the top of its own page: above the paragraph before it, its heading and even
    # the title. Only one that doesn't fit in what's left of the page moves; Fig. 1 is cited by its
    # number, so its label is kept)
    head = {"t": "Header", "c": [1, ["introduction", [], []], inl("Introduction")]}
    small = figure(1)
    small["c"][2][0]["c"][0]["c"][0][2][0] = ["width", "60mm"]
    cite = {"t": "Para", "c": inl("As") + [{"t": "Space"}, {"t": "Cite", "c": [[{"citationId": "fig-1", "citationPrefix": [], "citationSuffix": [],
                                                                                "citationMode": {"t": "NormalCitation"}, "citationNoteNum": 0, "citationHash": 0}], [{"t": "Str", "c": "@fig-1"}]]}]}
    _, pdf = typeset(tmp_path, [head, para(1), small, cite] + [para(k) for k in range(2, 7)], key)
    tp = pdf[0].get_textpage()
    text = tp.get_text_range()
    y = lambda w: tp.get_charbox(tp.search(w, match_case=True).get_next()[0])[3]   # noqa: E731 (PDF y: up is more)
    assert y("Filling pages") > y("Introduction") > y("Paragraph 1.") > y("legend of figure 1")
    assert "??" not in text and re.search(r"As Fig(ure|\.)\s1", text), text[:400]


@pytest.mark.parametrize("pin", [False, True])
def test_word_puts_the_figure_where_the_pages_do(tmp_path, monkeypatch, pin):
    """Word: a figure that doesn't fit moves, with its legend, to the paragraph boundary nearest where
    the pages put it (the text before it fills the page); one kept where it is (Keep Here) stays."""
    import importlib
    import zipfile
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    import prose.constants
    import prose.workspace
    importlib.reload(prose.constants)
    importlib.reload(prose.workspace)
    from prose import exporting
    ws = prose.workspace.Workspace()
    Image.new("RGB", (900, 1100), (200, 215, 235)).save(os.path.join(ws.dir, "fig.png"))
    doc = {"pandoc-api-version": [1, 23, 1], "meta": {"title": {"t": "MetaInlines", "c": inl("Filling pages")}}, "blocks": BLOCKS(pin)}
    out = str(tmp_path / "w.docx")
    monkeypatch.setattr(exporting, "WORD_FIGURES", "pages")
    exporting.export_docx(ws, doc, {"journal": "nature"}, [], out)
    body = zipfile.ZipFile(out).read("word/document.xml").decode("utf-8")
    at = lambda words: body.index(words)   # noqa: E731
    if pin:
        assert at("Paragraph 4.") < at("legend of figure 1") < at("Paragraph 5.")
    else:
        # (moved from where it was typed, to a page's top or bottom where Word has room for it: on Nature's
        # Typeset Pages' page, 160 × 247 mm, the bottom of the first page, the text running on under the
        # title above it and on to the next page)
        assert not at("Paragraph 4.") < at("legend of figure 1") < at("Paragraph 5."), "it moved"
        assert re.search(r'<w:framePr\b[^>]*w:yAlign="(top|bottom)"', body), "to a page's top or bottom"
        assert at("<w:drawing") < at("legend of figure 1"), "its legend still under it"
    ws.close()
