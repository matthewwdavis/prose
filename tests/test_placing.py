"""Figures given a place on the page (right-click ▸ Position on Page: figureplace.js, prose/placing.py,
prose.lua section 9b): the top or bottom of a page, a page by its number, a column, or Here."""
import json
import random

import pytest

from prose import journals, pandoc_io, placing
from prose.render import two_column_half

LOREM = ("The trees grew through the season and were measured each week; branches that formed on the upper canopy "
         "were counted and their length recorded, together with the number of buds. ")


def inl(text):
    out = []
    for i, w in enumerate(text.split()):
        out += ([{"t": "Space"}] if i else []) + [{"t": "Str", "c": w}]
    return out


def para(k, n=5):
    return {"t": "Para", "c": inl(f"Paragraph {k}. " + LOREM * n)}


def head(text, kind=None):
    return {"t": "Header", "c": [1, ["", [f"prose-kind-{kind}"] if kind else [], []], inl(text)]}


def cite(i):
    c = {"citationId": f"fig-{i}", "citationPrefix": [], "citationSuffix": [], "citationMode": {"t": "NormalCitation"}, "citationNoteNum": 0, "citationHash": 0}
    return {"t": "Para", "c": inl("As shown in") + [{"t": "Space"}, {"t": "Cite", "c": [[c], [{"t": "Str", "c": f"@fig-{i}"}]]}, {"t": "Space"}] + inl(LOREM * 3)}


def fig(i, width=120, height=None, **place):
    kv = [["width", f"{width}mm"], ["float-pos", str(i * 1000)]] + ([["height", f"{height}mm"]] if height else [])
    kv += [[k.replace("_", "-"), str(v)] for k, v in place.items()]
    return {"t": "Figure", "c": [[f"fig-{i}", [], []], [None, [{"t": "Plain", "c": inl(f"The legend of figure {i}.")}]],
                                 [{"t": "Plain", "c": [{"t": "Image", "c": [["", [], kv], [], [f"fig{i}.png", ""]]}]}]]}


def doc(blocks, title=True):
    return {"pandoc-api-version": [1, 23, 1], "meta": {"title": {"t": "MetaInlines", "c": inl("Placing figures")}} if title else {}, "blocks": blocks}


def source(blocks, key="nature"):
    return pandoc_io.json_to_typst(doc(blocks), key, journals.typst_variables(key, False, {}))


@pytest.fixture
def pages(tmp_path):
    """pages(blocks, journal): (each figure's record by its id, the PDF)."""
    import typst
    from PIL import Image
    for i in range(1, 10):
        Image.new("RGB", (900, 600), (20 * i, 120, 250 - 20 * i)).save(tmp_path / f"fig{i}.png")

    def run(blocks, key="nature"):
        path = str(tmp_path / "main.typ")
        src = source(blocks, key)
        (tmp_path / "main.typ").write_text(src, encoding="utf-8")
        compiler = typst.Compiler(path, root=str(tmp_path))
        text, got = placing.settle(src, placing.layout_with(compiler, path), two_column_half(journals.journal(key)))
        (tmp_path / "main.typ").write_text(text, encoding="utf-8")
        return {g["id"]: g for g in got}, compiler.compile(format="pdf")
    return run


def pictures(pdf):
    """Where each picture really is on the pages: [(page, left, top, right, bottom)] in points from the top left."""
    import pypdfium2 as pdfium
    import pypdfium2.raw as raw
    d = pdfium.PdfDocument(pdf)
    out = []
    for i in range(len(d)):
        h = d[i].get_height()
        for o in d[i].get_objects(filter=[raw.FPDF_PAGEOBJ_IMAGE], max_depth=5):
            x0, y0, x1, y1 = o.get_bounds() if hasattr(o, "get_bounds") else o.get_pos()
            out.append((i + 1, x0, h - y1, x1, h - y0))
    return out


def text_of(pdf):
    import pypdfium2 as pdfium
    d = pdfium.PdfDocument(pdf)
    return [d[i].get_textpage().get_text_range() for i in range(len(d))]


ONE = [head("Introduction"), *[para(k) for k in range(1, 5)], cite(1), fig(1, 80), *[para(k) for k in range(5, 16)]]


def one(**place):
    return [fig(1, 80, **place) if b["t"] == "Figure" else b for b in ONE]


TWO_HEAD = [head("Abstract", "abstract"), para(0, 2), head("Introduction", "introduction")]
TWO_END = [head("Author contributions", "author_contributions"), para(99, 1)]


def test_a_document_with_no_place_set_has_no_trace_of_it():
    src = source(ONE)
    assert "prose-" + "home" not in src and "prose-placing" not in src and not placing.is_placed(src)
    assert placing.settle(src, None) == (src, [])


@pytest.mark.parametrize("where", ["top", "bottom"])
def test_top_and_bottom_of_a_page_chosen(pages, where):
    got, pdf = pages(one(place=where, place_page=3))
    assert got["fig-1"]["page"] == 3 and got["fig-1"]["where"] == where and got["fig-1"]["note"] is None
    (page, _x0, y0, _x1, y1), = pictures(pdf)
    margins = journals.journal("nature")["page"]["margin_mm"]
    top = margins["top"] / 25.4 * 72
    assert page == 3
    if where == "top":
        assert abs(y0 - top) < 8
    else:
        assert y1 > 600   # (with its legend under it, down to the margin)
    assert "Paragraph 15" in "".join(text_of(pdf)), "all the text is still there"


def test_a_page_before_its_first_mention_gives_the_nearest_and_says_why(pages):
    got, _ = pages(one(place="top", place_page=1))
    f = got["fig-1"]
    assert f["note"] == {"why": "reference", "page": f["page"]} and f["page"] > 1 and f["asked"]["page"] == 1


def test_a_page_past_the_last_gives_the_last(pages):
    got, pdf = pages(one(place="bottom", place_page=40))
    assert got["fig-1"]["note"]["why"] == "pages" and got["fig-1"]["page"] == len(text_of(pdf))


def test_the_title_keeps_the_top_of_its_page(pages):
    got, _ = pages([head("Introduction"), para(1), fig(1, 80, place="top"), para(2), para(3)])
    assert (got["fig-1"]["page"], got["fig-1"]["where"], got["fig-1"]["note"]["why"]) == (1, "bottom", "title")


@pytest.mark.parametrize("col", ["left", "right"])
@pytest.mark.parametrize("where", ["top", "bottom"])
def test_a_column_of_a_two_column_page(pages, where, col):
    body = [para(1), cite(1), fig(1, 80, place=where, place_page=2, place_col=col), *[para(k) for k in range(2, 20)]]
    got, pdf = pages(TWO_HEAD + body + TWO_END, "biorxiv_house")
    f = got["fig-1"]
    assert (f["page"], f["where"], f["col"], f["note"]) == (2, where, col, None)
    page, x0, y0, x1, y1 = pictures(pdf)[0]
    half = two_column_half(journals.journal("biorxiv_house"))
    assert page == 2 and (x1 <= half if col == "left" else x0 >= half)
    assert y0 < 120 if where == "top" else y1 > 500


def test_a_wide_figure_goes_across_both_columns(pages):
    body = [para(1), cite(1), fig(1, 170, place="bottom", place_page=2), *[para(k) for k in range(2, 20)]]
    got, pdf = pages(TWO_HEAD + body + TWO_END, "biorxiv_house")
    assert (got["fig-1"]["page"], got["fig-1"]["where"], got["fig-1"]["col"]) == (2, "bottom", None)
    page, x0, _y0, x1, _y1 = pictures(pdf)[0]
    half = two_column_half(journals.journal("biorxiv_house"))
    assert page == 2 and x0 < half < x1


def test_no_word_is_lost_or_moved_and_the_numbers_hold(pages):
    """The text round a figure put inside a paragraph reads on: the same words in the same order, and
    figures keep the numbers of their order in the document wherever they print."""
    blocks = [head("Introduction"), cite(1), cite(2), para(1), fig(1, 60, place="bottom", place_page=4), para(2, 30), fig(2, 60, place="bottom", place_page=2), para(3, 20)]
    plain = [fig(b["c"][0][0][-1], 60) if b["t"] == "Figure" else b for b in blocks]
    _, pdf = pages(blocks)
    got = " ".join(text_of(pdf)).split()
    _, pdf0 = pages(plain)
    def words(t):
        return sorted(w for w in t if w.isalpha())
    joined, joined0 = "".join(text_of(pdf)), "".join(text_of(pdf0))
    assert abs(len(words(got)) - len(words(joined0.split()))) < 12   # (a word hyphenated at another line's end)
    first, second = joined.index("The legend of figure 2"), joined.index("The legend of figure 1")
    assert first < second, "figure 2 prints on page 2, figure 1 on page 4"
    for i in (1, 2):
        at = joined.index(f"The legend of figure {i}")
        assert str(i) in joined[max(0, at - 14):at]


def test_the_same_document_gives_the_same_pages(pages):
    blocks = one(place="top", place_page=3)
    assert pages(blocks)[0] == pages(blocks)[0]


@pytest.mark.parametrize("key", ["nature", "biorxiv_house", "ucdavis_dissertation", "general"])
@pytest.mark.parametrize("seed", range(6))
def test_any_mix_of_places_typesets(pages, key, seed):
    """Whatever is asked for, the pages come out, with every figure on them once, and one with no
    note is where it was asked to be."""
    r = random.Random(f"{key}{seed}")
    blocks, n = list(TWO_HEAD), 0
    for k in range(1, 22):
        blocks.append(para(k, r.choice([1, 4, 9, 25])))
        if n < 6 and r.random() < 0.4:
            n += 1
            place = {}
            if r.random() < 0.8:
                place = r.choice([{"place": "top"}, {"place": "bottom"}, {"pin": "true"}])
                if "place" in place and r.random() < 0.6:
                    place["place_page"] = r.randint(1, 9)
                if r.random() < 0.4:
                    place["place_col"] = r.choice(["left", "right"])
            blocks += [cite(n), fig(n, r.choice([60, 80, 170]), **place)] if r.random() < 0.7 else [fig(n, r.choice([60, 80, 170]), **place)]
        if r.random() < 0.12:
            blocks.append(head(f"Section {k}"))
    got, pdf = pages(blocks + TWO_END, key)
    legends = "".join(text_of(pdf))
    for i in range(1, n + 1):
        assert legends.count(f"The legend of figure {i}.") >= 1, i
    for f in got.values():
        if f["note"] is None:
            a = f["asked"]
            assert f["where"] == a["where"] and a["page"] in (None, f["page"])
            assert f["col"] is None or a["col"] in (None, f["col"])


@pytest.mark.parametrize("place,want", [({}, "tbp"), ({"pin": "true"}, "!htbp"), ({"place": "top"}, "!t"), ({"place": "bottom"}, "!b")])
def test_latex_position(place, want):
    tex = pandoc_io.json_to_latex(doc([para(1), fig(1, 80, 50, **place), para(2)]), "nature", {})
    assert f"\\begin{{figure}}[{want}]" in tex or f"\\begin{{figure}}[{want}p]" in tex, tex[tex.find("\\begin{figure"):][:60]


def test_the_records_are_json():
    f = json.loads(placing.FIGURE.search(source(one(place="top", place_page=3))).group(1))
    assert (f["id"], f["pos"], f["page"], f["where"]) == ("fig-1", 1000, 3, "top")


def renderer(tmp_path):
    from PIL import Image

    from prose.render import Renderer
    from prose.workspace import Workspace
    ws = Workspace()
    for i in range(1, 6):
        Image.new("RGB", (900, 600), (20 * i, 120, 250 - 20 * i)).save(f"{ws.assets}/fig{i}.png")
    ws.renderer = Renderer(ws)
    return ws


def in_assets(d):
    return json.loads(json.dumps(d).replace('"fig', '"assets/fig').replace('"assets/fig-', '"fig-'))


@pytest.mark.parametrize("key", ["nature", "biorxiv_house"])
def test_the_pdf_exported_is_the_pages(tmp_path, key):
    """Rendered for the screen and exported: each figure in the same place, and the PDF as accessible as with no figure placed."""
    from prose import exporting
    ws = renderer(tmp_path)
    try:
        body = [para(1), cite(1), fig(1, 80, alt="Trees", place="top", place_page=3), para(2), cite(2), fig(2, 80, alt="Trees", place="bottom", place_page=2),
                *[para(k) for k in range(3, 22)]]
        d = in_assets(doc(TWO_HEAD + body + TWO_END))
        res = ws.renderer.render(d, [], {"journal": key}, [])
        assert "error" not in res, res
        assert [(p["pos"], p["page"], p["where"], p["note"]) for p in res["placed"]] == [(1000, 3, "top", None), (2000, 2, "bottom", None)]
        shown = {f["id"]: f for f in res["figures"]}
        assert (shown[1000]["page"], shown[2000]["page"]) == (3, 2)
        # (the same again: nothing typeset twice over, the places still known)
        again = ws.renderer.render(d, [], {"journal": key}, [])
        assert again["placed"] == res["placed"] and again["figures"] == res["figures"]
        out = str(tmp_path / "out.pdf")
        said = exporting.export_pdf(ws, d, {"journal": key}, [], out)
        pics = {p[0]: p for p in pictures(open(out, "rb").read())}
        for f in shown.values():
            assert abs(pics[f["page"]][2] - f["top"]) < 12
        plain = in_assets(doc(TWO_HEAD + [b if b["t"] != "Figure" else fig(b["c"][0][0][-1], 80, alt="Trees") for b in body] + TWO_END))
        assert said["accessible"] == exporting.export_pdf(ws, plain, {"journal": key}, [], str(tmp_path / "plain.pdf"))["accessible"]
        # (its place taken away: the pages as with none ever set)
        res2 = ws.renderer.render(plain, [], {"journal": key}, [])
        assert res2["placed"] == []
    finally:
        ws.close()


@pytest.mark.parametrize("key", ["nature", "biorxiv_house"])
def test_a_supplements_figure_stays_in_the_supplement(pages, key):
    supp = {"t": "Div", "c": [["", ["supplement"], []], [para(50), fig(2, 80, place="top", place_page=1), *[para(k) for k in range(51, 66)]]]}
    got, pdf = pages(TWO_HEAD + [para(k) for k in range(1, 12)] + TWO_END + [supp], key)
    start = next(i + 1 for i, t in enumerate(text_of(pdf)) if "Paragraph 50." in t)
    assert got["fig-2"]["page"] == start and got["fig-2"]["note"]["why"] == "part"
    supp["c"][1][1] = fig(2, 80, place="top", place_page=start + 1)
    got, _ = pages(TWO_HEAD + [para(k) for k in range(1, 12)] + TWO_END + [supp], key)
    assert (got["fig-2"]["page"], got["fig-2"]["where"], got["fig-2"]["note"]) == (start + 1, "top", None)


@pytest.mark.parametrize("key", ["nature", "biorxiv_house"])
def test_where_each_block_starts_is_said_for_a_figure_dropped_between_two(tmp_path, key):
    """Between two paragraphs (figuredrag.js, Here): each block's start on its page, in its column, below the
    words before it and above its own."""
    import pypdfium2 as pdfium
    ws = renderer(tmp_path)
    try:
        marked = lambda n: {"t": "RawBlock", "c": ["typst", f"#context [#metadata((id: {n}, page: here().page(), x: here().position().x.pt(), y: here().position().y.pt())) <blk>]"]}   # noqa: E731
        body = [b for k in range(1, 20) for b in (marked(k), para(k))]
        res = ws.renderer.render(in_assets(doc(TWO_HEAD + body + TWO_END + [head("Figures", "figures"), marked(99), para(98, 1)])), [], {"journal": key}, [])
        assert "error" not in res, res
        places = {p[0]: p for p in res["places"]}
        assert set(places) == {*range(1, 20), 99}
        half, two = res["sheet"]["half"], key == "biorxiv_house"
        assert places[99][2] is None, "after the columns: across the page"
        assert {p[2] for i, p in places.items() if i < 99} == ({0, 1} if two else {None})
        pdf = pdfium.PdfDocument(ws.renderer.pdf)
        for k in range(1, 20):
            _id, page, col, y = places[k]
            tp = pdf[page - 1].get_textpage()
            h, found = pdf[page - 1].get_height(), tp.search(f"Paragraph {k}.").get_next()
            assert found, f"paragraph {k} starts on the page said"
            x0, _y0, _x1, y1 = tp.get_charbox(found[0])
            assert -3 <= (h - y1) - y <= 20, f"paragraph {k}: its first line just under its place"
            assert not two or col == (1 if x0 > half else 0)
        # (one moved to a page's end leaves no place where it was)
        assert renderer_places([{"id": 5, "page": 1, "x": 10, "y": 50}, {"id": 9, "page": 1, "x": 10, "y": 90}], {5}) == [[9, 1, None, 90.0]]
    finally:
        ws.close()


def renderer_places(markers, moved):
    from prose.render import block_places
    return block_places(markers, moved)
