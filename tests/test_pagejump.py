"""Clicking a page in Typeset Pages: the pages' map of what's where (render.py). A page whose top is a
figure moved there knows it; a page that starts partway through a paragraph is pinned to its first
words even when a figure sits above them or a citation prints words the text doesn't have; and a
click on a page finds what's under the pointer: the figure or table, or the line, in its paragraph."""
import types

import pytest
from PIL import Image

from prose import render
from prose.render import back_over, float_boxes, in_box, line_at, match_words, page_lines, page_spot, word_matches


# -- Matching words read off a page in the text -----------------------------------------------------

TEXT = ("Since 2011, LADS has ravaged sunflower fields \x20(\x20). Trees afflicted with the disease display stunted "
        "growth. The trees grew through the season. The trees grew through the season and were measured.")


def test_words_match_with_citations_and_cross_references_printed_between():
    # (the page prints "fields1(Fig. 1a,b)": the citation and the figure's mention are single objects in the text)
    words = ["Since", "LADS", "has", "ravaged", "sunflower", "fields", "Fig", "Trees", "afflicted", "with"]
    assert match_words(words, TEXT) == (0, TEXT.index("with") + 4)
    # (a line that starts with a citation's words lands on the text's)
    assert match_words(["Lindqvist", "Trees", "afflicted", "with", "the"], TEXT)[0] == TEXT.index("Trees")


def test_a_word_hyphenated_across_the_break_starts_at_the_word():
    text = "We used a high-throughput screening approach to find them."
    assert match_words(["throughput", "screening", "approach", "find", "them"], text)[0] == text.index("high-throughput")


def test_the_last_words_of_a_block_match_though_the_page_goes_on():
    # (a page starting with a paragraph's last line, then the next block's words)
    text = "Its symptoms were first seen in diseased trees (Figure 1a)."
    got = match_words(["diseased", "trees", "Lindqvist", "Moreau", "Tanaka", "Figure", "LADS", "has"], text, 20)
    assert got and got[0] == text.index("diseased")
    assert back_over("in ", text, got[0]) == text.index("in diseased")


def test_the_earliest_place_wins_and_each_place_counts_once():
    found = [m for m in word_matches(["The", "trees", "grew", "through", "the", "season"], TEXT) if m[3]]
    starts = [m[0] for m in found if not any(o[2] > m[2] and o[0] <= m[0] < o[1] for o in found)]
    assert starts[:2] == [TEXT.index("The trees"), TEXT.rindex("The trees")]
    assert match_words(["The", "trees", "grew", "through", "the", "season"], TEXT)[0] == TEXT.index("The trees")
    assert match_words(["nothing", "like", "this"], TEXT) is None


# -- Where figures and tables printed ---------------------------------------------------------------

def test_boxes_pair_each_top_with_its_end_on_its_page():
    landed = [{"id": 50, "page": 2, "x": 71, "y": 71}, {"id": 80, "page": 3, "x": 71, "y": 300, "wide": True},
              {"id": 50, "page": 2, "x": 300, "y": 71, "again": True}, {"id": 99, "page": 4, "x": 71, "y": 600}]
    ends = [{"id": 50, "page": 2, "y": 400, "pad": 10}, {"id": 50, "page": 1, "y": 120, "pad": 10},   # (a List of Figures' legend)
            {"id": 80, "page": 3, "y": 500, "pad": 0}, {"id": 50, "page": 2, "y": 380, "pad": 10, "again": True},
            {"id": 99, "page": 5, "y": 200, "pad": 0}]   # (a table that runs on to the next page: no box)
    boxes = {(b["id"], b["again"]): b for b in float_boxes(landed, ends)}
    assert set(boxes) == {(50, False), (80, False), (50, True)}
    assert (boxes[(50, False)]["top"], boxes[(50, False)]["bottom"]) == (71, 410)
    assert boxes[(80, False)]["wide"] and not boxes[(50, False)]["wide"]
    # (in its column on two-column pages; across both when wide)
    assert in_box(boxes[(50, False)], 100, 200, 306) and not in_box(boxes[(50, False)], 400, 200, 306)
    assert in_box(boxes[(80, False)], 400, 400, 306) and in_box(boxes[(50, False)], 400, 200, None)


# -- The lines of a page ----------------------------------------------------------------------------

def chars(text, x, base, size=9.0, step=5.0):
    return [(ch, "Arial", size, 400, x + i * step, base) for i, ch in enumerate(text)]


def test_lines_keep_their_superscripts_and_skip_the_figures():
    cs = chars("Since 2011, LADS has ravaged sunflower fields", 71, 500, 12, 6)
    cs += [("1", "Arial", 7.8, 400, 71 + 46 * 6, 494.5)]                     # (a citation's number, raised)
    cs += chars("(Fig. 1a). Trees afflicted.", 71 + 47 * 6, 500, 12, 6)
    cs += chars("Next line of the paragraph.", 71, 514, 12, 6)
    cs += chars("Text inside the figure", 90, 300, 7, 4)
    lines = page_lines(cs, None, [{"id": 5, "page": 1, "x": 71, "top": 250, "bottom": 350, "wide": False}])
    assert [ln["text"] for ln in lines] == ["Since 2011, LADS has ravaged sunflower fields1(Fig. 1a). Trees afflicted.", "Next line of the paragraph."]
    assert line_at(lines, 0, 495) == 0 and line_at(lines, 0, 512) == 1 and line_at(lines, 0, 560) is None
    # (two columns: each column's lines, the left-hand one's first)
    two = page_lines(chars("Left words here", 60, 100) + chars("Right words here", 320, 90), 306)
    assert [(ln["col"], ln["text"]) for ln in two] == [(0, "Left words here"), (1, "Right words here")]


# -- A click on a page -----------------------------------------------------------------------------

def page_map(half=None):
    """A page 2 with a figure moved to its top (id 40, its place in the text on page 1), the end of
    paragraph 30 under it, then paragraph 60."""
    texts = {10: "A first paragraph on page one.", 30: "Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi.",
             40: "Legend of the figure.", 60: "Second paragraph words here, and some more of them follow."}
    flow = [{"id": 10, "page": 1, "x": 71, "y": 71}, {"id": 30, "page": 1, "x": 71, "y": 700}, {"id": 60, "page": 2, "x": 71, "y": 420}]
    boxes = [{"id": 40, "page": 2, "x": 71, "top": 71, "bottom": 360, "wide": False, "again": False}]
    starts = [{"page": 1, "id": None, "offset": 0}, {"page": 2, "id": 30, "offset": texts[30].index("iota"), "exact": True, "float": 40}]
    return {"flow": flow, "boxes": boxes, "starts": starts, "texts": texts, "half": half, "sizes": [(595, 842), (595, 842)],
            "margins": (71, 71, 71, 71), "pdf": b""}


PAGE2 = chars("iota kappa lambda mu nu xi.", 71, 390) + chars("Second paragraph words here, and some", 71, 432) + chars("more of them follow.", 71, 444)


def test_a_click_on_the_figure_is_the_figure_and_the_margin_the_page_top():
    pm = page_map()
    assert page_spot(pm, 2, 300, 200, PAGE2)["kind"] == "float" and page_spot(pm, 2, 300, 200, PAGE2)["id"] == 40
    top = page_spot(pm, 2, 20, 500, PAGE2)
    assert (top["kind"], top["id"]) == ("float", 40), "the page's top: the figure printed first on it"
    # (page 1, above everything: the document's top)
    assert page_spot(pm, 1, 20, 30, [])["id"] is None


def test_a_click_on_a_line_is_that_line_of_its_paragraph():
    pm = page_map()
    t = pm["texts"]
    got = page_spot(pm, 2, 100, 386, PAGE2)   # (the end of paragraph 30, carried on from page 1)
    assert (got["kind"], got["id"]) == ("text", 30) and t[30][got["offset"]:].startswith("iota")
    got = page_spot(pm, 2, 100, 441, PAGE2)
    assert (got["id"], t[60][got["offset"]:got["end"]]) == (60, "more of them follow")
    got = page_spot(pm, 2, 100, 428, PAGE2)
    assert got["id"] == 60 and got["offset"] == 0


# -- On real pages ----------------------------------------------------------------------------------

def inl(text):
    out = []
    for i, w in enumerate(text.split()):
        out += ([{"t": "Space"}] if i else []) + [{"t": "Str", "c": w}]
    return out


WORDS = ("alder birch cedar dogwood elm fir ginkgo hazel ironwood juniper kauri larch maple nutmeg oak pine quince "
         "rowan spruce tamarack upas viburnum willow yew zelkova acacia baobab carob durian ebony").split()


def sentence(k, i):
    """A sentence of its own (its trees named), so a line's words are in one place in the text."""
    a, b = WORDS[(k * 7 + i) % len(WORDS)], WORDS[(k * 3 + i * 5 + 1) % len(WORDS)]
    return f"The {a} and {b} trees grew through the season and were measured each week. "


def marked(blocks):
    """Blocks with the pages' marks, as the editor sends them (pandoc.js): one before each, and each
    figure's and table's place; and the blocks' text, as the editor sends it."""
    out, texts = [], []
    for k, b in enumerate(blocks):
        pos = (k + 1) * 1000
        out.append({"t": "RawBlock", "c": ["typst", f"#context [#metadata((id: {pos}, page: here().page(), x: here().position().x.pt(), y: here().position().y.pt())) <blk>]"]})
        if b["t"] == "Figure":
            b["c"][2][0]["c"][0]["c"][0][2].append(["float-pos", str(pos)])
            texts.append({"id": pos, "text": "The legend of the figure."})
        elif b["t"] == "Div":
            b["c"][0][2].append(["float-pos", str(pos)])
            texts.append({"id": pos, "text": "Caption of the table."})
        else:
            inls = b["c"][2] if b["t"] == "Header" else b["c"]
            texts.append({"id": pos, "text": " ".join(x["c"] for x in inls if x["t"] == "Str")})
        out.append(b)
    return out, texts


def para(k, n=9):
    return {"t": "Para", "c": inl(f"Paragraph {k}. " + "".join(sentence(k, i) for i in range(n)))}


def figure(height_px=1100):
    img = {"t": "Image", "c": [["", [], [["width", "150mm"]]], [], ["fig.png", ""]]}
    return {"t": "Figure", "c": [["fig-1", [], []], [None, [{"t": "Plain", "c": inl("The legend of the figure.")}]], [{"t": "Plain", "c": [img]}]]}


def table(rows=14):
    cell = lambda t: [["", [], []], {"t": "AlignDefault"}, 1, 1, [{"t": "Plain", "c": inl(t)}]]   # noqa: E731
    row = lambda r: [["", [], []], [cell(f"row {r}"), cell("value")]]   # noqa: E731
    t = {"t": "Table", "c": [["", [], []], [None, [{"t": "Plain", "c": inl("Caption of the table.")}]],
                             [[{"t": "AlignDefault"}, {"t": "ColWidthDefault"}]] * 2, [["", [], []], [row("head")]],
                             [[["", [], []], 0, [], [row(r) for r in range(rows)]]], [["", [], []], []]]}
    return {"t": "Div", "c": [["tbl-1", [], []], [t]]}


def render_pages(tmp_path, blocks, key="nature"):
    Image.new("RGB", (900, 1100), (200, 215, 235)).save(tmp_path / "fig.png")
    body, texts = marked(blocks)
    doc = {"pandoc-api-version": [1, 23, 1], "meta": {"title": {"t": "MetaInlines", "c": inl("Page jumps")}}, "blocks": body}
    r = render.Renderer(types.SimpleNamespace(dir=str(tmp_path)))
    res = r.render(doc, texts, {"journal": key}, [])
    assert "error" not in res, res
    return r, res, {t["id"]: t["text"] for t in texts}


@pytest.mark.parametrize("key", ["nature", "biorxiv_monroe"])
def test_a_figure_moved_to_the_next_page_is_that_page_s_top_and_its_text_is_found(tmp_path, key):
    blocks = [para(1), para(2), para(3), para(4), figure(), para(5), para(6), para(7), para(8), para(9), para(10)]
    if key == "biorxiv_monroe":   # (two columns from the Introduction on)
        blocks = [{"t": "Header", "c": [1, ["", ["prose-kind-introduction"], []], inl("Introduction")]}] + blocks + [para(11), para(12), para(13)]
    r, res, texts = render_pages(tmp_path, blocks, key)
    fig = next(t for t, x in texts.items() if x.startswith("The legend"))
    moved = [f for f in res["floats"] if f["id"] == fig]
    assert moved, res["floats"]
    page = moved[0]["page"]
    start = next(s for s in res["starts"] if s["page"] == page)
    assert start.get("float") == fig, start
    assert start["id"] != fig and start.get("exact", True), "the page's text start is still pinned to its first words"
    pm = r.maps[res["rev"]]
    box = next(b for b in pm["boxes"] if b["id"] == fig and not b["again"])
    w, h = pm["sizes"][page - 1]
    # The figure, the margin, and each line of text under it on that page
    got = r.spot(res["rev"], page - 1, (box["x"] + 30) / w, (box["top"] + box["bottom"]) / 2 / h)
    assert (got["kind"], got["id"]) == ("float", fig)
    assert r.spot(res["rev"], page - 1, 0.02, 0.5)["id"] == fig
    from prose import pdf as P
    lines = page_lines(P.chars(pm["pdf"], page), pm["half"], [b for b in pm["boxes"] if b["page"] == page])
    body = [ln for ln in lines if ln["top"] > pm["margins"][0] and ln["top"] < h - pm["margins"][1] and len(ln["text"]) > 30]
    assert len(body) > 5
    seen = []
    for ln in body:
        x = (pm["half"] + 20) if ln["col"] else pm["margins"][2] + 20
        s = r.spot(res["rev"], page - 1, x / w, (ln["top"] + ln["bottom"]) / 2 / h)
        assert s["kind"] == "text", (ln, s)
        printed = render.WORD.findall(ln["text"])
        here = render.WORD.findall(texts[s["id"]][s["offset"]:])
        assert here[:3] == printed[:3] or here[1:3] == printed[:2], (ln["text"], texts[s["id"]][s["offset"]:s["offset"] + 60])
        seen.append((s["id"], s["offset"]))
    assert seen == sorted(seen), "down the page, the lines go on through the text"


def test_a_table_moved_to_the_next_page_is_found_by_a_click(tmp_path):
    blocks = [para(1), para(2), para(3), para(4), para(5, 5), table(), para(6), para(7), para(8)]
    r, res, texts = render_pages(tmp_path, blocks)
    tbl = next(t for t, x in texts.items() if x.startswith("Caption of the table"))
    pm = r.maps[res["rev"]]
    box = next(b for b in pm["boxes"] if b["id"] == tbl)
    assert box["bottom"] - box["top"] > 100, box
    w, h = pm["sizes"][box["page"] - 1]
    got = r.spot(res["rev"], box["page"] - 1, 0.5, (box["top"] + box["bottom"]) / 2 / h)
    assert (got["kind"], got["id"]) == ("float", tbl)
    assert tbl in {f["id"] for f in res["floats"]}


def test_the_last_render_but_one_is_kept_for_a_click(tmp_path):
    r, res, _ = render_pages(tmp_path, [para(1), para(2)])
    rev = res["rev"]
    r.render(*_again(tmp_path))
    r.render(*_again(tmp_path))
    assert r.spot(rev, 0, 0.5, 0.5) is None and r.spot(rev + 2, 0, 0.5, 0.5)["rev"] == rev + 2 and r.spot(rev + 1, 0, 0.5, 0.5)


def _again(tmp_path):
    body, texts = marked([para(1), para(3)])
    return {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": body}, texts, {"journal": "nature"}, []


def test_the_same_words_again_go_to_the_line_counted_down_to():
    pm = page_map()
    pm["texts"][60] = "Repeat this line now. " * 4
    page = PAGE2[:27] + [c for k in range(4) for c in chars("Repeat this line now. ", 71, 432 + 12 * k)]
    for k in range(4):
        got = page_spot(pm, 2, 100, 429 + 12 * k, page)
        assert (got["id"], got["offset"]) == (60, 22 * k), (k, got)


def test_each_two_column_page_says_where_its_second_column_starts(tmp_path):
    head = lambda text, kind: {"t": "Header", "c": [1, ["", [f"prose-kind-{kind}"], []], inl(text)]}   # noqa: E731
    blocks = [head("Introduction", "introduction")] + [para(k) for k in range(1, 16)] + [head("References", "references"), para(99, 2)]
    r, res, texts = render_pages(tmp_path, blocks, "biorxiv_monroe")
    pm = r.maps[res["rev"]]
    from prose import pdf as P
    cols = {c["page"]: c for c in res["columns"]}
    two = sorted({m["page"] for m in pm["flow"] if render.column(m, pm["half"]) == 1})   # (pages with a block begun in the second column)
    assert two and set(two) <= set(cols) and max(cols) < len(res["pages"]), (two, cols)   # (the References' page: one column)
    for p in two:
        lines = [ln for ln in page_lines(P.chars(pm["pdf"], p), pm["half"]) if ln["col"] == 1 and ln["top"] > pm["margins"][0] - 5]
        c = cols[p]
        printed = render.WORD.findall(lines[0]["text"])
        here = render.WORD.findall(texts[c["id"]][c["offset"]:])
        assert here[:2] == printed[:2], (p, lines[0]["text"], texts[c["id"]][c["offset"]:c["offset"] + 40])
    # (one-column pages: none)
    _, res1, _ = render_pages(tmp_path, [para(k) for k in range(1, 8)])
    assert res1["columns"] == []


def test_pages_past_the_last_block_break_after_it():
    """The references and the figures repeated at the end aren't in the text: their pages' breaks go
    after the last block, not before it."""
    import types as t
    r = render.Renderer(t.SimpleNamespace(dir="."))
    r.sizes = [(595, 842)] * 4
    from prose import render as R
    markers = [{"id": 10, "page": 1, "x": 71, "y": 71}, {"id": 50, "page": 2, "x": 71, "y": 400}]
    blocks = [{"id": 10, "text": "First paragraph words."}, {"id": 50, "text": "References"}]
    orig_sizes, orig_tb = R._pdf.sizes, R._pdf.text_bounded
    R._pdf.sizes = lambda pdf: [(595, 842)] * 4
    R._pdf.text_bounded = lambda pdf, boxes: {p: "Smith J. A paper about trees. Nature 1 (2020)." for p in boxes}
    try:
        boxes = [{"id": 30, "page": 4, "x": 71, "top": 71, "bottom": 600, "wide": False, "again": True}]
        _, starts, cols = r._layout(b"", markers, blocks, {"page": {"margin_mm": {"top": 25, "bottom": 25, "left": 25, "right": 25}}}, None, boxes, set())
    finally:
        R._pdf.sizes, R._pdf.text_bounded = orig_sizes, orig_tb
    assert [(s["page"], s["id"], bool(s.get("after"))) for s in starts[2:]] == [(3, 50, True), (4, 50, True)]
    assert starts[3]["float"] == 30 and cols == []


# -- A cross-reference followed: its figure and its panel's part of the legend on the pages ------------

PANEL_LEGEND = ["Growth of the trees. ", " Height of the alder trees through the season, measured each week. ",
                " Width of the birch trunks at breast height. ", " Leaves counted on the cedar shoots."]


def panel_figure():
    img = {"t": "Image", "c": [["", [], [["width", "120mm"]]], [], ["fig.png", ""]]}
    words = inl(PANEL_LEGEND[0].strip())
    for letter, part in zip("abc", PANEL_LEGEND[1:]):
        words += [{"t": "Space"}, {"t": "Strong", "c": [{"t": "Str", "c": f"({letter})"}]}, {"t": "Space"}] + inl(part.strip())
    return {"t": "Figure", "c": [["fig-1", [], []], [None, [{"t": "Plain", "c": words}]], [{"t": "Plain", "c": [img]}]]}


@pytest.mark.parametrize("key", ["nature", "biorxiv_monroe"])
def test_a_panel_s_part_of_the_legend_is_found_on_its_page(tmp_path, key):
    blocks = [para(1), para(2), panel_figure(), para(3), para(4)]
    if key == "biorxiv_monroe":
        blocks = [{"t": "Header", "c": [1, ["", ["prose-kind-introduction"], []], inl("Introduction")]}] + blocks
    r, res, texts = render_pages(tmp_path, blocks, key)
    fig = next(t for t, x in texts.items() if x.startswith("The legend"))
    from prose import pdf as P
    for which in (1, 2, 3):
        got = r.figure_place(res["rev"], [fig - 1, fig], PANEL_LEGEND, which)
        assert got and got["id"] == fig and got["rects"], got
        pm = r.maps[res["rev"]]
        chars = P.chars(pm["pdf"], got["page"])
        x0, top, x1, bottom = got["box"]
        assert all(top - 1 <= rt[1] and rt[3] <= bottom + 4 and x0 - 2 <= rt[0] and rt[2] <= x1 + 4 for rt in got["rects"]), got
        # (what's printed in its rectangles: its label, then its words, and not the next panel's)
        inside = "".join(c[0] for c in sorted(chars, key=lambda c: (round(c[5]), c[4]))
                         if any(rt[0] - 0.5 <= c[4] <= rt[2] and rt[1] <= c[5] <= rt[3] for rt in got["rects"]))
        flat = "".join(inside.split()).replace("-", "")
        want = "".join(PANEL_LEGEND[which].split()).replace("-", "")
        assert f"({'abc'[which - 1]})" in flat and want.rstrip(".") in flat, (which, flat)
        later = PANEL_LEGEND[which + 1].split()[0] if which < 3 else None
        assert not later or "".join(PANEL_LEGEND[which + 1].split())[:12] not in flat, (which, flat)
    # (a figure the pages don't have, or a render that's gone: None)
    assert r.figure_place(res["rev"], [12345], PANEL_LEGEND, 1) is None
    assert r.figure_place(res["rev"] + 5, [fig], PANEL_LEGEND, 1) is None
    # (the part not found: the figure all the same, no rectangles)
    assert r.figure_place(res["rev"], [fig], ["Nothing like this", " is printed anywhere at all"], 1)["rects"] == []


def test_a_range_of_panels_is_marked_from_the_first_label_to_the_last_part(tmp_path):
    r, res, texts = render_pages(tmp_path, [para(1), panel_figure(), para(2)])
    fig = next(t for t, x in texts.items() if x.startswith("The legend"))
    one = r.figure_place(res["rev"], [fig], PANEL_LEGEND, 1)["rects"]
    both = r.figure_place(res["rev"], [fig], PANEL_LEGEND, [1, 2])["rects"]
    assert both and both[0][1] == one[0][1] and max(x[3] for x in both) >= max(x[3] for x in one)
    assert sum((x[2] - x[0]) for x in both) > sum((x[2] - x[0]) for x in one)


@pytest.mark.parametrize("key", ["nature", "biorxiv_monroe"])
def test_a_table_an_equation_and_a_heading_are_found_on_their_pages(tmp_path, key):
    # (a cross-reference to each followed: the pages go to where it printed, its whole box)
    header = {"t": "Header", "c": [2, ["", [], []], inl("Measuring the alder trees")]}
    eq = {"t": "Para", "c": [{"t": "Math", "c": [{"t": "DisplayMath"}, "h = a + b t + c t^2"]}]}
    blocks = [para(1), para(2), header, para(3), eq, para(4), table(6), para(5)]
    if key == "biorxiv_monroe":
        blocks = [{"t": "Header", "c": [1, ["", ["prose-kind-introduction"], []], inl("Introduction")]}] + blocks
    r, res, texts = render_pages(tmp_path, blocks, key)
    pm = r.maps[res["rev"]]
    from prose import pdf as P
    at = lambda text: next(t for t, x in texts.items() if x == text)   # noqa: E731
    head, tbl = at("Measuring the alder trees"), at("Caption of the table.")
    eq_id = next(t for t, x in texts.items() if x == "" and t > head)
    for which, word in ((head, "Measuring"), (eq_id, None), (tbl, "Caption")):
        got = r.figure_place(res["rev"], [which], None, 0)
        assert got and got["id"] == which and got["rects"] == [], (which, got)
        x0, top, x1, bottom = got["box"]
        assert x0 < x1 and top < bottom, got
        chars = P.chars(pm["pdf"], got["page"])
        inside = "".join(c[0] for c in sorted(chars, key=lambda c: (round(c[5]), c[4])) if x0 - 1 <= c[4] <= x1 + 1 and top - 1 <= c[5] <= bottom + 1)
        if word:
            assert word in inside, (which, inside)
        else:   # (the equation: its letters, and not the paragraphs' around it)
            assert "=" in inside and "+" in inside and "Paragraph" not in inside and "trees" not in inside, inside
        if which == head:   # (a heading's box is its line, not the paragraph after it)
            assert "Paragraph" not in inside and bottom - top < 30, (inside, got["box"])
