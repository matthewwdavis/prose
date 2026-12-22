"""Word's floating figures (exporting.word_float_figures): each figure with its legend floats at the
top or bottom of a page as a typeset paper's do (Word's frames, w:framePr), the text running on
above and below, anchored where Word will have room for it (wordpages.py works out Word's pages);
Keep Here keeps one in the text; two columns: across both (no section of its own) or in its column;
read back, each goes back where it was typed."""
import json
import re
import zipfile

import pytest

from test_word_layout import TOOL, export, two_columns, ws  # noqa: F401 (the fixtures)

FRAME = re.compile(r"<w:framePr\b[^>]*/>")


def paragraphs(z):
    body = z.read("word/document.xml").decode("utf-8")
    return re.findall(r"<w:p\b[^>]*>(?:(?!</w:p>).)*</w:p>", body, re.S)


def style(p):
    m = re.search(r'<w:pStyle w:val="([^"]+)"', p)
    return m.group(1) if m else ""


def figures(z):
    """Each figure: (its picture paragraph's index, the paragraphs of its legend)."""
    ps = paragraphs(z)
    out = []
    for i, p in enumerate(ps):
        if style(p) == "CaptionedFigure":
            legend = []
            k = i + 1
            while k < len(ps) and style(ps[k]) == "ImageCaption":
                legend.append(ps[k])
                k += 1
            out.append((i, legend))
    return ps, out


def attrs(frame: str) -> dict:
    return dict(re.findall(r'w:(\w+)="([^"]*)"', frame))


def pinned(doc, fid):
    for b in doc["blocks"]:
        if b["t"] == "Figure" and b["c"][0][0] == fid:
            b["c"][2][0]["c"][0]["c"][0][2].append(["pin", "true"])
    return doc


@pytest.mark.parametrize("key", ["nature", "biorxiv_house", "pnas"])
def test_figures_float_with_their_legend_at_the_top_or_bottom(ws, tmp_path, key):  # noqa: F811
    z = export(ws, tmp_path, key, TOOL.sample_manuscript(), place=True)
    ps, figs = figures(z)
    assert len(figs) == 2
    for i, legend in figs:
        frame = FRAME.search(ps[i])
        assert frame, "the picture is in a frame"
        a = attrs(frame.group(0))
        assert a["vAnchor"] == "margin" and a["yAlign"] in ("top", "bottom") and a["wrap"] == "around" and a["xAlign"] == "center"
        assert legend and all(FRAME.search(p) and FRAME.search(p).group(0) == frame.group(0) for p in legend), \
            "the legend's paragraphs have the same frame: one block with the picture"
        assert "ImageCaption" in legend[0], "the legend keeps Word's caption style"
        assert not FRAME.search(ps[i + len(legend) + 1]), "the anchor (the paragraph after it) isn't in the frame"
        assert "<w:ind w:left=\"-" not in ps[i], "centred by its frame, not by negative indents"
    body = z.read("word/document.xml").decode("utf-8")
    assert "prose-pb-" not in body, "the marks of the paragraphs are taken out"


def test_frame_widths_and_two_columns(ws, tmp_path, two_columns):  # noqa: F811
    """Two columns: the wide figure floats across both columns from the margin, with no section of
    one column around it; the one-column-wide one floats in its column."""
    from prose import exporting
    z = export(ws, tmp_path, "pnas", TOOL.sample_manuscript(), place=True)
    ps, figs = figures(z)
    page = exporting.word_page("pnas")
    text_w = (page["width_mm"] - page["margins_mm"]["left"] - page["margins_mm"]["right"]) * 1440 / 25.4
    col_w = (text_w - exporting.word_columns_for("pnas")["gap_mm"] * 1440 / 25.4) / 2
    widths = {}
    for i, _legend in figs:
        a = attrs(FRAME.search(ps[i]).group(0))
        cx = int(re.search(r'<wp:extent cx="(\d+)"', ps[i]).group(1))
        widths[round(cx / 36000)] = a
        assert "<w:sectPr" not in ps[i - 1] or "w:num=\"2\"" not in ps[i - 1], "no section break of its own before it"
    wide, narrow = widths[160], widths[80]
    assert wide["hAnchor"] == "margin" and abs(int(wide["w"]) - text_w) < 40
    assert narrow["hAnchor"] == "text" and abs(int(narrow["w"]) - col_w) < 40
    # (the body is one section in two columns: the figure's section breaks taken out)
    body = z.read("word/document.xml").decode("utf-8")
    assert len(re.findall(r'<w:cols w:space="720"/>', body)) <= 1


def test_keep_here_stays_in_the_text(ws, tmp_path):  # noqa: F811
    doc = pinned(TOOL.sample_manuscript(), "fig-flush")
    z = export(ws, tmp_path, "nature", doc, place=True)
    ps, figs = figures(z)
    framed = [bool(FRAME.search(ps[i])) for i, _ in figs]
    assert framed == [True, False], "Keep Here: inline where typed, the other floats"
    i = figs[1][0]
    assert "Flushes came earlier" in re.sub(r"<[^>]+>", "", "".join(ps[i - 2:i])), "still after the paragraph it was typed after"


def test_keep_here_wide_figure_keeps_its_section_in_two_columns(ws, tmp_path, two_columns):  # noqa: F811
    doc = pinned(TOOL.sample_manuscript(), "fig-flush")
    z = export(ws, tmp_path, "pnas", doc, place=True)
    ps, figs = figures(z)
    i = next(i for i, _ in figs if re.search(r'<wp:extent cx="57\d{5}"', ps[i]))
    assert not FRAME.search(ps[i]) and '<w:cols w:num="2"' in ps[i - 1]


def test_off_leaves_figures_in_the_text(ws, tmp_path):  # noqa: F811
    z = export(ws, tmp_path, "nature", TOOL.sample_manuscript(), place=False)
    ps, figs = figures(z)
    assert figs and not any(FRAME.search(ps[i]) for i, _ in figs)


def test_submission_version_still_numbers_lines(ws, tmp_path):  # noqa: F811
    z = export(ws, tmp_path, "nature", TOOL.sample_manuscript(), place=True, submission=True)
    ps, figs = figures(z)
    assert all(FRAME.search(ps[i]) for i, _ in figs)
    assert "<w:lnNumType" in z.read("word/document.xml").decode("utf-8")


def test_read_back_puts_each_figure_where_it_was_typed(ws, tmp_path):  # noqa: F811
    """Opening prose's own Word file again (Import, Combine, a Google Docs round trip through
    pandoc_io.docx_to_json): the figures come back as figures with their legends, after the
    paragraph each was typed after, however the export moved them to place them."""
    import tempfile

    from prose import exporting, pandoc_io
    doc = TOOL.sample_manuscript()
    z = export(ws, tmp_path, "nature", json.loads(json.dumps(doc)), place=True)
    path = z.filename
    z.close()   # (Windows can't write over a file still open)
    homes = pandoc_io.figure_homes(path)
    assert len(homes) == 2 and all(h["after"] and h["legend"] for h in homes)
    # (Word's stamp, added afterwards by the app, keeps them)
    exporting.word_stamp(path, "doc/version")
    assert exporting.word_stamp_of(path) == "doc/version" and len(pandoc_io.figure_homes(path)) == 2
    back = pandoc_io.docx_to_json(path, tempfile.mkdtemp())

    def before_each(blocks):
        out = []
        for i, b in enumerate(blocks):
            if b["t"] == "Figure":
                p = blocks[i - 1]
                out.append(pandoc_io._plain_key(p["c"][2] if p["t"] == "Header" else p["c"])[:25])
        return out
    figs = [b for b in back["blocks"] if b["t"] == "Figure"]
    assert len(figs) == 2 and all(pandoc_io._plain_key(f["c"][1][1]) for f in figs), "figures with their legends"
    assert before_each(back["blocks"]) == before_each(doc["blocks"])


def test_read_back_without_the_record_keeps_the_figures(ws, tmp_path):  # noqa: F811
    """A file whose record of where figures were is gone (Google Docs drops custom properties): the
    figures come back where they float, still figures."""
    import tempfile

    from prose import pandoc_io
    z = export(ws, tmp_path, "nature", TOOL.sample_manuscript(), place=True)
    path = z.filename
    stripped = str(tmp_path / "stripped.docx")
    with zipfile.ZipFile(path) as zin, zipfile.ZipFile(stripped, "w") as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == "docProps/custom.xml":
                data = re.sub(rb'<property\b[^>]*name="prose-figure-\d+".*?</property>', b"", data)
            zout.writestr(item, data)
    back = pandoc_io.docx_to_json(stripped, tempfile.mkdtemp())
    assert len([b for b in back["blocks"] if b["t"] == "Figure"]) == 2


def test_word_pages_estimate_follows_frames_and_their_gaps(tmp_path):
    """wordpages: a frame takes room at the top of the page its anchor starts on; one too tall for
    the text before its anchor ends that page early and goes to the next (as Word does)."""
    from prose import wordpages
    para = ("Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et "
            "dolore magna aliqua. ") * 6
    ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    body = "".join(f'<w:p><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/></w:rPr><w:t>{i} {para}</w:t></w:r></w:p>'
                   for i in range(40))
    sect = ('<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" '
            'w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>')
    xml = f'<?xml version="1.0"?><w:document {ns}><w:body>{body}{sect}</w:body></w:document>'
    d = wordpages.Doc(xml, {})
    pages = wordpages.Pages(d)
    plain = pages.layout([])
    assert plain.pages >= 3
    lines = d.blocks_of(0)[0].lines(468.0)
    assert 7 <= len(lines) <= 11 and all(abs(x.h - 11 * 1.15) < 0.5 for x in lines), "Arial 11 pt, single spaced"
    # (a short frame anchored near a page's top: on that page, the page's text pushed down)
    first2 = min(i for i, p in plain.at.items() if p.page == 2)
    r = pages.layout([wordpages.Frame(first2 + 1, (), 200.0, "top", True)])
    assert r.frame_page == {0: 2} and not r.gaps
    assert r.at[first2].y > plain.at[first2].y + 150
    # (one as tall as the page, anchored at the page's foot: that page ends early, Word's way)
    last1 = max(i for i, p in plain.at.items() if p.page == 1)
    r = pages.layout([wordpages.Frame(last1, (), 640.0, "top", True)])
    assert r.gaps and r.gaps[0][1] == 1 and r.frame_page[0] == 2


@pytest.mark.parametrize("key", ["nature", "molecular_plant", "plos_genetics"])
def test_never_anchored_to_an_equation(ws, tmp_path, key):  # noqa: F811
    """A frame anchored to a displayed equation's paragraph is shown by Word on the next page, over
    the figure floating there (seen in Molecular Plant on a real draft): no anchor is an equation."""
    from prose import exporting
    doc = TOOL.sample_manuscript()
    # (equations after every paragraph, so each figure has one near where it would go)
    eq = next(b for b in doc["blocks"] if "Math" in json.dumps(b))
    blocks = []
    for b in doc["blocks"]:
        blocks.append(b)
        if b["t"] == "Para" and "Math" not in json.dumps(b):
            blocks.append(json.loads(json.dumps(eq)))
    doc["blocks"] = blocks
    z = export(ws, tmp_path, key, doc, place=True)
    ps, figs = figures(z)
    assert any(FRAME.search(ps[i]) for i, _ in figs), "they float"
    for i, legend in figs:
        if FRAME.search(ps[i]):
            assert "<m:oMath" not in ps[i + len(legend) + 1], key
    assert exporting.MEET_PT > exporting.ERROR_PT


def placed(doc, fid, **place):
    for b in doc["blocks"]:
        if b["t"] == "Figure" and b["c"][0][0] == fid:
            b["c"][2][0]["c"][0]["c"][0][2] += [[k.replace("_", "-"), v] for k, v in place.items()]
    return doc


@pytest.mark.parametrize("where", ["top", "bottom"])
@pytest.mark.parametrize("key", ["nature", "biorxiv_house"])
def test_a_position_chosen_is_the_frames(ws, tmp_path, key, where):  # noqa: F811
    """Position on Page (Top, Bottom): Word's frame is at that end of its page."""
    doc = TOOL.sample_manuscript()
    ids = [b["c"][0][0] for b in doc["blocks"] if b["t"] == "Figure"]
    z = export(ws, tmp_path, key, placed(doc, ids[1], place=where), place=True)
    ps, figs = figures(z)
    frame = FRAME.search(ps[figs[-1][0]])
    assert frame and attrs(frame.group(0))["yAlign"] == where
    assert not re.search(r"place-page|prose-placed", z.read("word/document.xml").decode("utf-8"))
