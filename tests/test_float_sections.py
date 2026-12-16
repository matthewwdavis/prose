"""Figures stay in the section they're placed in (15 Nov 2026): one floated to the top of the next
page (it didn't fit) is placed before the next heading, not under it; on prose's pages (place.flush()
before each heading) and in the journal LaTeX (\\FloatBarrier before each heading)."""
import os
import re

import pytest

from prose import pandoc_io

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PARA = "The trees grew through the season and were measured each week. " * 6


def where(pdf):
    """(page, mm down) of the grey figure's top and of the word "Discussion"."""
    import pypdfium2 as pdfium
    d = pdfium.PdfDocument(pdf)
    fig = head = None
    for i in range(len(d)):
        pg = d[i]
        tp = pg.get_textpage()
        r = tp.search("Discussion", match_case=True).get_next()
        if r and head is None:
            head = (i + 1, (pg.get_height() - tp.get_charbox(r[0])[3]) * 25.4 / 72)
        im = pg.render(scale=1).to_pil().convert("L")
        px = im.height / (pg.get_height() * 25.4 / 72)
        rows = [y for y in range(im.height) if 190 <= im.getpixel((im.width // 2, y)) <= 210]
        if rows and fig is None:
            fig = (i + 1, rows[0] / px)
    return fig, head


@pytest.mark.parametrize("template", ["screen.typ", "ucdavis_dissertation/screen.typ", "cover_letter/screen.typ"])
def test_pages_keep_a_floated_figure_before_the_next_heading(tmp_path, template):
    import typst
    text = open(os.path.join(ROOT, "prose", "templates", template), encoding="utf-8").read()
    rule = re.search(r"^#show heading: it => \{ place\.flush\(\); it \}$", text, re.M)
    assert rule, "the rule that keeps figures in their section"
    body = "\n\n".join([PARA] * 5)
    src = tmp_path / "t.typ"
    for with_rule, in_section in ((False, False), (True, True)):
        src.write_text('#set page(paper: "a4", margin: 25mm)\n' + (rule.group(0) if with_rule else "") + "\n= Results\n" + body
                       + "\\n#figure(placement: auto, rect(width: 100%, height: 150mm, fill: luma(200)), caption: [In Results.])\nA last sentence.\n"
                       + "= Discussion\n" + "\n\n".join([PARA] * 6))
        fig, head = where(typst.compile(str(src), format="pdf"))
        assert (fig < head) == in_section, (with_rule, fig, head)


def test_latex_puts_a_float_barrier_before_each_heading():
    def h(level, word):
        return {"t": "Header", "c": [level, [word.lower(), [], []], [{"t": "Str", "c": word}]]}
    para = {"t": "Para", "c": [{"t": "Str", "c": "Text."}]}
    doc = {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [h(1, "Results"), para, h(2, "Background"), para, h(1, "Discussion"), para]}
    tex = pandoc_io.json_to_latex(doc, "nature", {})
    assert tex.count("\\ifdefined\\FloatBarrier\\FloatBarrier\\fi") == 3
    assert re.search(r"\\FloatBarrier\\fi\s*\\section\*?\{Results", tex)


def test_page_filling_never_pushes_a_figure_past_the_next_heading(tmp_path):
    """Page filling (prose.lua: placement: auto) moves a figure that doesn't fit to the top of the
    next page, but not into the next section: it prints before the next heading, in every journal's
    pages, and the text before it still fills the page."""
    import pypdfium2 as pdfium
    import typst
    from PIL import Image

    from prose import journals

    def inl(text):
        out = []
        for i, w in enumerate(text.split()):
            out += ([{"t": "Space"}] if i else []) + [{"t": "Str", "c": w}]
        return out

    def para(k):
        return {"t": "Para", "c": inl(f"Paragraph {k}. " + PARA)}

    def head(word):
        return {"t": "Header", "c": [1, [word.lower(), [], []], inl(word)]}

    fig = {"t": "Figure", "c": [["fig-1", [], []], [None, [{"t": "Plain", "c": inl("The legend of figure one.")}]],
                                [{"t": "Plain", "c": [{"t": "Image", "c": [["", [], [["width", "120mm"]]], [], ["fig.png", ""]]}]}]]}
    Image.new("RGB", (900, 1100), (200, 215, 235)).save(tmp_path / "fig.png")

    def position(pdf, words):
        for i in range(len(pdf)):
            tp = pdf[i].get_textpage()
            r = tp.search(words, match_case=True).get_next()
            if r:
                return (i, pdf[i].get_height() - tp.get_charbox(r[0])[3])
        return None

    for key in ("nature", "general", "plos_genetics", "biorxiv_house"):
        blocks = [head("Results"), para(1), para(2), para(3), para(4), fig, para(5), head("Discussion")] + [para(k) for k in range(6, 12)]
        doc = {"pandoc-api-version": [1, 23, 1], "meta": {"title": {"t": "MetaInlines", "c": inl("Sections")}}, "blocks": blocks}
        (tmp_path / "main.typ").write_text(pandoc_io.json_to_typst(doc, key, journals.typst_variables(key, False, {})), encoding="utf-8")
        pdf = pdfium.PdfDocument(typst.compile(str(tmp_path / "main.typ"), root=str(tmp_path), format="pdf"))
        legend, discussion, five = position(pdf, "legend of figure one"), position(pdf, "Discussion"), position(pdf, "Paragraph 5.")
        assert legend and discussion and five, key
        assert legend < discussion, (key, "the figure printed after the next heading", legend, discussion)
        assert five[0] <= legend[0], (key, "the text after the figure still fills the page before it", five, legend)
