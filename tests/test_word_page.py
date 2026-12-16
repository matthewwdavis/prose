"""Word's page is the Typeset Pages' page, for every journal: the same paper, the same text area in
the same place (centred where theirs is), and figures as wide as the Typeset Pages print them, a
figure wider than the text centred over both margins, never past them (exporting.word_page).

The Typeset Pages' text area is measured from Typst itself (a probe on the second page of a typeset
document reports where the text area starts and how big it is), not taken from journals.py, so the
test fails if either side moves."""
import json
import os
import re
import zipfile

import pytest

from test_myjournals import MINE, home  # noqa: F401 (the fixture)
from test_word_layout import TOOL, export, sections, ws  # noqa: F401 (the fixture)

TW = 1440 / 25.4
MM_EMU = 36000
TOL_MM = 0.5
PROBE = ("#pagebreak()\n#layout(size => place(top + left, context [#metadata((x: here().position().x.mm(), "
         "y: here().position().y.mm(), w: size.width.mm(), h: size.height.mm(), pw: page.width.mm(), "
         "ph: page.height.mm())) <prose-page-probe>]))")


def journals_with_word():
    from prose import journals
    return [k for k, j in journals.JOURNALS.items() if not j.get("letter")]


def laid_out():
    from prose import exporting
    return [k for k in journals_with_word() if exporting.layout_for(k)]


def typeset_area(ws, key):  # noqa: F811
    """The Typeset Pages' page and text area (mm): {"pw", "ph", "left", "top", "right", "bottom"}."""
    import typst

    from prose import pandoc_io
    from prose.render import Renderer
    doc = pandoc_io.md_to_json("Some text.\n")
    doc["blocks"].append({"t": "RawBlock", "c": ["typst", PROBE]})
    if ws.renderer is None:
        ws.renderer = Renderer(ws)
    path = os.path.join(ws.dir, "probe.typ")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(ws.renderer.typst_source(doc, {"journal": key}, []))
    got = json.loads(typst.Compiler(path, root=ws.dir).query("<prose-page-probe>", field="value"))[0]
    return {"pw": got["pw"], "ph": got["ph"], "left": got["x"], "top": got["y"],
            "right": got["pw"] - got["x"] - got["w"], "bottom": got["ph"] - got["y"] - got["h"]}


def word_area(z):
    """Each section's page and margins in a Word file (mm), landscape sections left out."""
    out = []
    for sp in sections(z):
        if 'w:orient="landscape"' in sp:
            continue
        size = dict(re.findall(r'w:(\w+)="([^"]*)"', re.search(r"<w:pgSz\b[^>]*/>", sp).group(0)))
        mar = dict(re.findall(r'w:(\w+)="([^"]*)"', re.search(r"<w:pgMar\b[^>]*/>", sp).group(0)))
        out.append({"pw": int(size["w"]) / TW, "ph": int(size["h"]) / TW,
                    **{side: int(mar[side]) / TW for side in ("top", "bottom", "left", "right")}})
    return out


@pytest.mark.parametrize("key", journals_with_word())
def test_word_page_and_text_area_are_the_typeset_pages(ws, tmp_path, key):  # noqa: F811
    want = typeset_area(ws, key)
    z = export(ws, tmp_path, key)
    got = word_area(z)
    assert got
    for g in got:
        for k, v in want.items():
            assert abs(g[k] - v) <= TOL_MM, (key, k, round(g[k], 2), round(v, 2))
        if abs(want["left"] - want["right"]) <= TOL_MM:
            assert abs(g["left"] - g["right"]) <= TOL_MM, (key, "centred across, as the Typeset Pages are")
    # (not mirrored: the Typeset Pages aren't, so odd and even pages have the text in the same place)
    assert "<w:mirrorMargins" not in z.read("word/settings.xml").decode("utf-8"), key


def test_word_page_is_the_typeset_pages_not_the_class_s_trim():
    """Nature: the class (sn-jnl) prints a 131 × 194 mm text block high up on A4, off-centre; Word
    takes the Typeset Pages' A4 with 25 mm all round."""
    from prose import exporting
    cls = exporting.layout_for("nature")["page"]["margins_mm"]
    assert cls["bottom"] > 70 and abs(cls["left"] - cls["right"]) > 5, "the class's own page, kept for reading its pages"
    page = exporting.word_page("nature")
    assert (page["width_mm"], page["height_mm"]) == (210.0, 297.0)
    assert page["margins_mm"] == {"top": 25.0, "bottom": 25.0, "left": 25.0, "right": 25.0}


def _widest(key):
    from prose import journals
    j = journals.journal(key)
    return max([float(w) for w in (j.get("figure_widths_mm") or {}).values()] + [float(j.get("figure_max_width_mm") or 0)] or [160.0])


def _with_widest(ws, key):  # noqa: F811
    """The sample with its wide figure as wide as the journal takes them (its widest figure type)."""
    w = _widest(key)
    TOOL.figure_pdf(os.path.join(ws.assets, "figwide.pdf"), w, 100)
    doc = TOOL.sample_manuscript()

    def walk(x):
        if isinstance(x, dict):
            if x.get("t") == "Image" and x["c"][2][0].endswith("fig2.pdf"):
                x["c"][2][0] = x["c"][2][0].replace("fig2.pdf", "figwide.pdf")
                x["c"][0][2] = [[k, f"{w}mm" if k == "width" else "100mm" if k == "height" else v] for k, v in x["c"][0][2]]
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
    walk(doc["blocks"])
    return doc, w


@pytest.mark.parametrize("key", laid_out() + ["biorxiv_house"])
def test_figures_as_wide_as_printed_and_within_the_page(ws, tmp_path, key):  # noqa: F811
    """Each figure frame: as wide as the text (or its column), or, for a picture wider than the text
    (as the Typeset Pages print it too), the picture's width, centred on the text area so it reaches
    equally into both margins and never past them. The picture is as wide as the Typeset Pages print
    it (a journal that fits figures to the text area, bioRxiv, scales it down)."""
    from prose import journals
    doc, w = _with_widest(ws, key)
    z = export(ws, tmp_path, key, doc, place=True)
    area = word_area(z)[-1]
    text_w = area["pw"] - area["left"] - area["right"]
    fit = journals.journal(key).get("figure_fit_mm")
    printed = min(w, fit[0]) if fit else w
    body = z.read("word/document.xml").decode("utf-8")
    pics = [int(c) / MM_EMU for c in re.findall(r'<wp:extent cx="(\d+)"', body)]
    assert any(abs(p - printed) <= TOL_MM for p in pics), (key, pics, printed)
    frames = re.findall(r"<w:framePr\b[^>]*/>", body)
    assert frames, key
    for p in re.findall(r"<w:p\b[^>]*>(?:(?!</w:p>).)*</w:p>", body, re.S):
        fr = re.search(r"<w:framePr\b[^>]*/>", p)
        ext = re.search(r'<wp:extent cx="(\d+)"', p)
        if not fr or not ext:
            continue
        a = dict(re.findall(r'w:(\w+)="([^"]*)"', fr.group(0)))
        fw, pw = int(a["w"]) / TW, int(ext.group(1)) / MM_EMU
        assert a["xAlign"] == "center", key
        if a["hAnchor"] == "margin":
            assert fw <= max(text_w, pw) + TOL_MM, (key, "no wider than the text, or than a wider picture")
            over = (max(fw, pw) - text_w) / 2
            assert over <= min(area["left"], area["right"]) + TOL_MM, (key, "within the page's margins")
        else:
            assert pw <= fw + 1.5, (key, "a picture in its column fits it")


def test_a_journal_of_your_own_without_a_word_layout(home, ws, tmp_path):  # noqa: F811
    """A journal of your own with no measured layout and no Word template: Word's page is still its
    Typeset Pages' (its own paper and margins), not prose's reference file's narrow margins."""
    from prose import exporting, journals, myjournals
    key = myjournals.save(MINE)["key"]
    journals.refresh_user()
    assert not exporting.layout_for(key) and not journals.journal(key).get("word")
    want = typeset_area(ws, key)
    z = export(ws, tmp_path, key)
    for g in word_area(z):
        for k, v in want.items():
            assert abs(g[k] - v) <= TOL_MM, (k, round(g[k], 2), round(v, 2))


def test_columns_are_the_typeset_pages():
    """Word's body in the Typeset Pages' columns: one for every journal with a measured layout (PNAS's
    class prints two, but its 87 mm one-column figures don't fit a column of the Typeset Pages' US
    Letter page with 1 inch margins), a template's own two (bioRxiv's, its own Word template)."""
    from prose import exporting, journals
    for key in laid_out():
        assert exporting.word_columns_for(key)["count"] == 1, key
    assert exporting.layout_for("pnas")["columns"]["count"] == 2, "the class's own two, kept for reading its pages"
    assert exporting.word_columns_for("biorxiv_house")["count"] == 2 == journals.journal("biorxiv_house")["look"]["columns"]["count"]
