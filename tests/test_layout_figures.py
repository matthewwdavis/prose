"""Print Layout's moved figures: each figure that prints on another page comes with where it printed
on that page (render.with_boxes), so the sheet of that page can mark the place and its height."""
import pytest

from prose.render import settle_under_text, text_under, with_boxes
from test_pagejump import figure, para, render_pages


def test_moved_figures_carry_their_printed_box():
    floats = [{"id": 50, "page": 3, "where": "top"}, {"id": 90, "page": 4, "where": "bottom"}]
    boxes = {50: {"id": 50, "page": 3, "x": 71, "top": 70.86, "bottom": 410.04, "wide": True, "again": False}}
    got = with_boxes(floats, boxes)
    assert got[0] == {"id": 50, "page": 3, "where": "top", "x": 71, "top": 70.9, "bottom": 410.0, "wide": True}
    assert got[1] == {"id": 90, "page": 4, "where": "bottom"}, "no box: left as it was"
    assert floats[1] is not got[1]


TEXT = "Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon."


def chars_of(lines):
    out = []
    for y, text in lines:
        for i, c in enumerate(text):
            out.append((c, "F", 10.0, 400, 72 + 5 * i, y))
    return out


def page_map(box):
    return {"half": None, "margins": (72.0, 72.0, 72.0, 72.0), "sizes": [(612.0, 792.0)], "boxes": [box],
            "flow": [{"id": 10, "page": 1, "x": 72, "y": 80}], "starts": [{"page": 1, "id": 10, "offset": 0}], "texts": {10: TEXT}}


def test_a_figure_under_the_text_that_starts_its_page_marks_where_that_text_carries_on():
    box = {"id": 50, "page": 1, "x": 72, "top": 200.0, "bottom": 400.0, "wide": False, "again": False}
    pm = page_map(box)
    chars = chars_of([(100, "Alpha beta gamma delta epsilon"), (114, "zeta eta theta iota kappa"),
                      (420, "lambda mu nu xi omicron"), (434, "pi rho sigma tau upsilon.")])
    f = {"id": 50, "page": 1, "where": "top", "x": 72, "top": 200.0, "bottom": 400.0, "wide": False}
    assert text_under(pm, f, chars) == {"id": 10, "offset": TEXT.index("lambda")}
    # (at the page's top: nothing above it, the mark goes at the page's top)
    assert text_under(pm, {**f, "top": 74.0}, chars) is None
    # (nothing printed under it)
    assert text_under(pm, f, chars_of([(100, "Alpha beta gamma delta epsilon")])) is None


def test_a_figure_under_the_text_that_starts_its_page_down_to_its_foot_is_at_its_bottom():
    box = {"id": 50, "page": 1, "x": 72, "top": 200.0, "bottom": 712.0, "wide": False, "again": False}
    chars = chars_of([(100, "Alpha beta gamma delta epsilon"), (114, "zeta eta theta iota kappa")])
    f = settle_under_text(page_map(box), {"id": 50, "page": 1, "where": "top", "x": 72, "top": 200.0, "bottom": 712.0}, chars)
    assert f["where"] == "bottom" and "under" not in f
    box2 = {**box, "bottom": 400.0}
    f2 = settle_under_text(page_map(box2), {"id": 50, "page": 1, "where": "top", "x": 72, "top": 200.0, "bottom": 400.0},
                           chars + chars_of([(420, "lambda mu nu xi omicron")]))
    assert f2["where"] == "top" and f2["under"] == {"id": 10, "offset": TEXT.index("lambda")}


@pytest.mark.parametrize("key", ["nature", "biorxiv_house"])
def test_a_figure_moved_to_the_next_page_says_where_on_it_it_printed(tmp_path, key):
    blocks = [para(1), para(2), para(3), para(4), figure(), para(5), para(6), para(7), para(8), para(9), para(10)]
    if key == "biorxiv_house":
        blocks = [{"t": "Header", "c": [1, ["", ["prose-kind-introduction"], []], [{"t": "Str", "c": "Introduction"}]]}] + blocks + [para(11), para(12)]
    r, res, texts = render_pages(tmp_path, blocks, key)
    fig = next(t for t, x in texts.items() if x.startswith("The legend"))
    moved = next(f for f in res["floats"] if f["id"] == fig)
    h_pt = res["pages"][moved["page"] - 1]["h"] / 25.4 * 72
    assert moved["where"] == "top"
    assert moved["top"] < 0.2 * h_pt, moved
    assert 150 < moved["bottom"] - moved["top"] < h_pt, moved   # (the picture and its legend)
    if key == "biorxiv_house":
        assert moved["wide"], "150 mm is wider than a column: across both"
