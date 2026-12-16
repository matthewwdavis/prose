"""Two columns in the in-house bioRxiv template (house.json look.columns; prose.lua section 9), as
the template's Word file has them: the front matter one column across the page, the main text from the
Introduction through Author contributions in two columns of 3.375 in, 0.25 in apart, and the end
(Figures, Tables, Supplemental Materials, the References heading and list) one column. A figure or
table at most a column wide sits in its column; a wider one spans both. Prose's pages (Typst), the
LaTeX package and Word each."""
import io
import os
import re
import zipfile

import pypdfium2 as pdfium
import pytest
import typst

from prose import journals, pandoc_io

KEY = "biorxiv_house"
NARROW, WIDE = (200, 220, 240), (230, 215, 190)   # (the two pictures' fills, found on the pages)
LOREM = ("The trees grew through the season and were measured each week; branches that formed on the upper canopy "
         "were counted and their length recorded, together with the number of buds. ")


def inl(text):
    out = []
    for i, w in enumerate(text.split()):
        out += ([{"t": "Space"}] if i else []) + [{"t": "Str", "c": w}]
    return out


def head(text, kind=None, level=1):
    return {"t": "Header", "c": [level, ["", [f"prose-kind-{kind}"] if kind else [], []], inl(text)]}


def para(n=6, start="Text"):
    return {"t": "Para", "c": inl(f"{start}. " + LOREM * n)}


def figure(fid, asset, width):
    img = {"t": "Image", "c": [["", [], [["page", "1"], ["width", f"{width}mm"]]], [], [f"assets/{asset}", ""]]}
    cap = inl(f"Legend of {fid}.")
    return {"t": "Figure", "c": [[fid, [], []], [None, [{"t": "Plain", "c": cap}]], [{"t": "Plain", "c": [img]}]]}


def table(tid, columns=3):
    cell = lambda t: [["", [], []], {"t": "AlignDefault"}, 1, 1, [{"t": "Plain", "c": inl(t)}]]   # noqa: E731
    row = lambda cells: [["", [], []], [cell(c) for c in cells]]   # noqa: E731
    names = ["Tree", "n", "Branches", "Height (cm)", "Girth (cm)", "Buds per shoot", "Shoots per branch", "Season"][:columns]
    rows = [[f"{v} value {k}" if columns > 3 else str(k) for v in range(columns)] for k in range(3)]
    t = {"t": "Table", "c": [["", [], []], [None, [{"t": "Plain", "c": inl(f"Caption of {tid}.")}]],
                             [[{"t": "AlignDefault"}, {"t": "ColWidthDefault"}]] * columns, [["", [], []], [row(names)]],
                             [[["", [], []], 0, [], [row(r) for r in rows]]], [["", [], []], []]]}
    return {"t": "Div", "c": [[tid, [], []], [t]]}


def sample(wide_table=False, kinds=True, pagebreak=False):
    k = (lambda x: x) if kinds else (lambda x: None)
    blocks = [{"t": "Div", "c": [["", ["prose-authors"], []], [{"t": "Para", "c": inl("First Author and Second Author")}]]},
              head("Abstract", k("abstract")), {"t": "Para", "c": inl("Front matter abstract text.")},
              head("Short summary", k("short_summary")), {"t": "Para", "c": inl("Front matter summary.")}]
    if pagebreak:
        blocks.append({"t": "Div", "c": [["", ["pagebreak"], []], []]})
    blocks += [head("Introduction", k("introduction")), para(8, "Opening"), para(5), figure("fig-wide", "wide.pdf", 177.8), para(7),
               figure("fig-narrow", "narrow.pdf", 85), para(6), table("tbl-counts", 6 if wide_table else 3), para(8),
               head("Discussion", k("discussion")), para(9),
               head("Author contributions", k("author_contributions")), {"t": "Para", "c": inl("Conceptualization: M.W.D.")},
               head("Figures", k("figures")), {"t": "Para", "c": inl("Figures repeated here.")},
               head("References", k("references")), {"t": "Para", "c": inl("Darwin C. On the origin of species. 1859. " * 4)}]
    return {"pandoc-api-version": [1, 23, 1], "meta": {"title": {"t": "MetaInlines", "c": inl("Two columns")}}, "blocks": blocks}


def pictures(folder):
    os.makedirs(os.path.join(folder, "assets"), exist_ok=True)
    for name, w, h, fill in (("narrow.pdf", 85, 60, NARROW), ("wide.pdf", 177.8, 70, WIDE)):
        src = os.path.join(folder, name + ".typ")
        with open(src, "w") as fh:
            fh.write(f"#set page(width: {w}mm, height: {h}mm, margin: 0pt)\n#rect(width: 100%, height: 100%, fill: rgb{fill})")
        data = typst.compile(src, format="pdf")
        with open(os.path.join(folder, "assets", name), "wb") as fh:
            fh.write(data)
    return folder


def spans(pdf, colour, scale=0.5):
    """Each page where a picture of this fill is: {page index: (left, right) as fractions of the page's width}."""
    out = {}
    for i in range(len(pdf)):
        im = pdf[i].render(scale=scale).to_pil().convert("RGB")
        px, xs = im.load(), []
        for x in range(0, im.width, 2):
            for y in range(0, im.height, 6):
                if all(abs(a - b) <= 6 for a, b in zip(px[x, y], colour)):
                    xs.append(x)
                    break
        if xs:
            out[i] = (min(xs) / im.width, max(xs) / im.width)
    return out


def lines_of(pdf, page, text):
    """Where a text's first character is on a page: (x as a fraction of the page's width, y from the top in points)."""
    tp = pdf[page].get_textpage()
    found = tp.search(text, match_case=True).get_next()
    if not found:
        return None
    l, b, r, t = tp.get_charbox(found[0])
    w, h = pdf[page].get_size()
    return l / w, h - t


def find_page(pdf, text):
    return next(i for i in range(len(pdf)) if text in pdf[i].get_textpage().get_text_range())


# -- Which parts are in two columns --------------------------------------------------------------

def parts(src: str):
    """The Typst source's three parts: front matter, the columns, the end."""
    at = src.index("#prose-columns(")
    rest = src[at:]
    a = rest.index("\n], [\n")
    b = rest.index("\n], [\n", a + 4)
    return rest[:a], rest[a:b], rest[b:]


@pytest.mark.parametrize("kinds", [True, False])
def test_the_columns_run_from_the_introduction_to_author_contributions(kinds):
    """By section: the editor's kinds, or (sent without them) the template's own names."""
    src = pandoc_io.json_to_typst(sample(kinds=kinds), KEY, journals.typst_variables(KEY, False, {}))
    front, body, end = parts(src)
    assert "Abstract" in front and "Short summary" in front and "Introduction" not in front
    assert "= Introduction" in body and "Author contributions" in body and "Figures" not in body
    assert "= Figures" in end and "= References" in end
    assert "#prose-columns(float: true, count: 2, gutter: 6.35mm" in src, "no page break added: on the same page"


def test_other_headings_still_get_sensible_columns():
    """Headings the template doesn't name: from the first section after the front matter to the end of
    the statements, the references one column."""
    blocks = [head("Summary", "abstract"), para(1), head("Background", "introduction"), para(2), head("Approach"), para(2),
              head("Findings"), para(2), head("Conclusions", "conclusions"), para(1), head("Funding", "funding"), para(1),
              head("Literature Cited", "references"), para(1)]
    src = pandoc_io.json_to_typst({"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": blocks}, KEY,
                                  journals.typst_variables(KEY, False, {}))
    front, body, end = parts(src)
    assert "Summary" in front and "= Background" in body and "= Funding" in body and "= Literature Cited" in end
    # (no main section at all: one column, as before)
    src = pandoc_io.json_to_typst({"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [para(2), head("References", "references")]},
                                  KEY, journals.typst_variables(KEY, False, {}))
    assert "#prose-columns(" not in src
    # (another journal: one column)
    assert "#prose-columns(" not in pandoc_io.json_to_typst(sample(), "nature", journals.typst_variables("nature", False, {}))


def test_one_column_width_is_a_figure_width():
    assert journals.public()[KEY]["figure_widths_mm"]["one column"] == 85.7
    spec = pandoc_io.columns_spec(KEY)
    assert (spec["count"], spec["width_mm"], spec["gap_mm"]) == (2, 85.725, 6.35)


def test_a_page_break_after_the_front_matter_starts_the_columns_on_the_next_page():
    src = pandoc_io.json_to_typst(sample(pagebreak=True), KEY, journals.typst_variables(KEY, False, {}))
    assert "#prose-columns(float: false" in src and "#pagebreak()" not in src


# -- Prose's pages (Typst) ------------------------------------------------------------------------

def typeset(tmp_path, doc, submission=False):
    pictures(str(tmp_path))
    src = pandoc_io.json_to_typst(doc, KEY, journals.typst_variables(KEY, submission, {}))
    (tmp_path / "main.typ").write_text(src, encoding="utf-8")
    return src, pdfium.PdfDocument(typst.compile(str(tmp_path / "main.typ"), root=str(tmp_path), format="pdf"))


def test_pages_front_matter_across_columns_end_across(tmp_path):
    src, pdf = typeset(tmp_path, sample())
    # Front matter one column across the page; the Introduction on the same page, in the left column,
    # with text in the right column beside it
    assert find_page(pdf, "Front matter abstract text") == 0 and find_page(pdf, "Opening.") == 0
    x, _ = lines_of(pdf, 0, "Introduction")
    assert x < 0.15
    tp = pdf[0].get_textpage()
    xs = [tp.get_charbox(i)[0] / pdf[0].get_size()[0] for i in range(tp.count_chars())]
    assert any(0.5 < v < 0.6 for v in xs), "the right-hand column has text on the first page"
    # A narrow figure in its column, a wide one across both
    narrow, wide = spans(pdf, NARROW), spans(pdf, WIDE)
    p, (l, r) = next(iter(narrow.items()))
    assert r < 0.52 or l > 0.48, f"the one-column figure stays in a column ({l:.2f}-{r:.2f})"
    first_wide = min(wide)
    l, r = wide[first_wide]
    assert l < 0.15 and r > 0.85, "the full-width figure spans both columns"
    # The end: one column, its lines across the page
    p = find_page(pdf, "Darwin C.")
    tp = pdf[p].get_textpage()
    xs = [tp.get_charbox(i)[2] / pdf[p].get_size()[0] for i in range(tp.count_chars())]
    assert max(xs) > 0.8 and find_page(pdf, "Figures repeated here.") > find_page(pdf, "Conceptualization")


def test_pages_wide_table_spans_and_narrow_sits_in_a_column(tmp_path):
    src, _ = typeset(tmp_path, sample())
    assert "#prose-wide[" not in src, "a three-column table fits a column"
    src, pdf = typeset(tmp_path, sample(wide_table=True))
    assert "#prose-wide[" in src
    p = find_page(pdf, "Caption of tbl-counts")
    x, _ = lines_of(pdf, p, "Caption of tbl-counts")
    tp = pdf[p].get_textpage()
    found = tp.search("Buds per shoot", match_case=True).get_next()
    assert found and tp.get_charbox(found[0])[0] / pdf[p].get_size()[0] > 0.5 and x < 0.3, "the wide table runs across both columns"


def test_pages_line_numbers_each_column(tmp_path):
    """Submission Version: each column's lines numbered in its own margin; prose reads both
    (render.line_numbers, for a Response to Reviewers)."""
    from prose import pdf as _pdf
    _, pdf = typeset(tmp_path, sample(), submission=True)
    data = io.BytesIO()
    pdf.save(data)
    j = journals.journal(KEY)
    w = j["page"]["width_mm"] / 25.4 * 72
    left = _pdf.margin_numbers(data.getvalue(), [1], 19.05 / 25.4 * 72)[1]
    right = _pdf.margin_numbers(data.getvalue(), [1], 19.05 / 25.4 * 72, w - 19.05 / 25.4 * 72)[1]
    assert left and right, "numbers down both margins"
    assert min(n for n, _ in right) > max(n for n, _ in left), "the right-hand column's lines follow the left's"


def test_moved_figures_by_column():
    from prose.render import moved_figures
    marks = [{"id": 1, "page": 1, "x": 54, "y": 100}, {"id": 5, "page": 1, "x": 320, "y": 100}, {"id": 9, "page": 1, "x": 320, "y": 400}]
    # (in the right-hand column below the text before it: where it was placed)
    assert moved_figures(marks, [{"id": 5, "page": 1, "x": 330, "y": 104}], 72, 306) == []
    # (one column's height lower but in the left-hand column: not where it was placed)
    assert moved_figures(marks, [{"id": 5, "page": 1, "x": 60, "y": 500}], 72, 306) == [{"id": 5, "page": 1, "where": "top"}]


# -- LaTeX ----------------------------------------------------------------------------------------

@pytest.fixture()
def api(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.app.api
    import prose.constants
    import prose.recovery
    import prose.versions
    import prose.workspace
    for m in (prose.constants, prose.workspace, prose.recovery, prose.versions, prose.app.api):
        importlib.reload(m)
    a = prose.app.api.Api()
    a.doc_id = a.new_document()["docId"]
    ws = a.workspace(a.doc_id)
    pictures(str(tmp_path / "pics"))
    for f in ("narrow.pdf", "wide.pdf"):
        with open(tmp_path / "pics" / "assets" / f, "rb") as src, open(os.path.join(ws.assets, f), "wb") as dst:
            dst.write(src.read())
    yield a
    for w in list(a.workspaces.values()):
        w.close()


@pytest.mark.skipif(not __import__("prose.tools", fromlist=["tool"]).tool("tectonic"), reason="Tectonic isn't installed")
@pytest.mark.parametrize("wide_table", [False, True])
def test_latex_compiles_in_two_columns(api, tmp_path, wide_table):
    from prose import exporting
    ws = api.workspace(api.doc_id)
    out = tmp_path / "lab.zip"
    res = exporting.export_latex(ws, sample(wide_table=wide_table), {"journal": KEY}, [], str(out))
    assert res["pdf"], res["log"][-1500:]
    z = zipfile.ZipFile(out)
    tex = z.read("manuscript/manuscript.tex").decode()
    assert r"\prosefront{1}{%" in tex and r"\proseend" in tex and r"\setlength{\columnsep}{0.25in}" in tex
    assert r"\begin{figure*}[tbp]" in tex and r"\makebox[\linewidth][c]" in tex
    assert (r"\begin{prosewidetable}" if wide_table else r"\begin{prosecoltable}") in tex
    assert tex.rindex(r"\proseend") < tex.index("{Figures}") and tex.index("{Author contributions}") < tex.rindex(r"\proseend")
    pdf = pdfium.PdfDocument(z.read("manuscript/manuscript.pdf"))
    narrow, wide = spans(pdf, NARROW), spans(pdf, WIDE)
    l, r = narrow[min(narrow)]
    assert r < 0.52 or l > 0.48
    l, r = wide[min(wide)]
    assert l < 0.15 and r > 0.85
    assert find_page(pdf, "Front matter abstract text") == 0 and find_page(pdf, "Opening.") == 0


# -- Word -----------------------------------------------------------------------------------------

def sections(doc: str):
    """Each section's properties and the text in it: [(sectPr, text)]."""
    out, at = [], 0
    for m in re.finditer(r"<w:sectPr\b[^>]*>.*?</w:sectPr>", doc, re.S):
        chunk = doc[at:m.start()]
        out.append((m.group(0), "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", chunk)), chunk))
        at = m.end()
    return out


@pytest.mark.parametrize("wide_table", [False, True])
def test_word_sections(api, tmp_path, wide_table):
    from prose import exporting
    ws = api.workspace(api.doc_id)
    out = tmp_path / "lab.docx"
    exporting.export_docx(ws, sample(wide_table=wide_table), {"journal": KEY}, [], str(out))
    doc = zipfile.ZipFile(out).read("word/document.xml").decode()
    secs = sections(doc)
    cols = lambda sp: int((re.search(r'<w:cols\b[^>]*w:num="(\d+)"', sp) or [0, 1])[1])   # noqa: E731
    kind = lambda sp: (re.search(r'<w:type w:val="(\w+)"', sp) or [0, "nextPage"])[1]   # noqa: E731
    # 1. Front matter, one column: the running heads (the logo's on the first page) and the Introduction's heading
    first, text, _ = secs[0]
    assert cols(first) == 1 and "<w:titlePg/>" in first and 'w:type="first"' in first and "Front matter abstract text" in text
    assert text.rstrip().endswith("Introduction"), "the Introduction's heading above the columns, as in the template"
    # 2. The main text in two columns of 3.375 in, 0.25 in apart, on the same page
    body = secs[1:-1]
    assert body and all(kind(sp) == "continuous" for sp, _, _ in body)
    two = [s for s in body if cols(s[0]) == 2]
    assert two and all('w:space="360"' in sp for sp, _, _ in two)
    assert all(re.search(r'<w:pgSz\b[^>]*w:w="12240"', sp) and 'w:left="1080"' in sp for sp, _, _ in body), "the page and margins in each"
    assert "Opening." in two[0][1] and any("Conceptualization" in t for _, t, _ in two)
    # (the wide figure floats across both columns with its legend, in the columns' own section: no
    # section of its own (test_word_figures.py); the narrow one floats in its column)
    ones = [s for s in body if cols(s[0]) == 1]
    wide = [s for s in two if "Legend of fig-wide" in s[1]]
    assert wide and 'cx="' + str(int(177.8 / 25.4 * 914400))[:4] in wide[0][2]
    assert not any("Legend of fig-wide" in t for _, t, _ in ones)
    frame = lambda chunk, legend: re.search(r'<w:framePr\b[^>]*/>(?:(?!<w:framePr).)*' + legend, chunk, re.S)   # noqa: E731
    assert frame(wide[0][2], "Legend of fig-wide") and 'w:hAnchor="margin"' in frame(wide[0][2], "Legend of fig-wide").group(0)
    narrow = [s for s in two if "Legend of fig-narrow" in s[1]]
    assert narrow and 'w:hAnchor="text"' in frame(narrow[0][2], "Legend of fig-narrow").group(0)
    if wide_table:
        assert any("Caption of tbl-counts" in t for _, t, _ in ones)
    else:
        assert any("Caption of tbl-counts" in t for _, t, _ in two)
    # 3. The end, one column, from a new page; the references in it; the first page's head isn't its
    last, text, chunk = secs[-1]
    assert cols(last) == 1 and kind(last) == "continuous" and "<w:titlePg" not in last
    assert "Figures repeated here." in text and "Darwin C." in text and "<w:pageBreakBefore/>" in chunk.split("Figures")[0]
    # (the reference file's own sections aren't copied: only the ones the document's sections make)
    assert len(secs) == 3 + (2 if wide_table else 0)


def test_reference_docx_has_the_template_sections():
    """The Word starting file carries the template's three sections (the body's example text,
    pictures and comments taken out)."""
    path = os.path.join(os.path.dirname(pandoc_io.__file__), "templates", KEY, "reference.docx")
    z = zipfile.ZipFile(path)
    doc = z.read("word/document.xml").decode()
    secs = re.findall(r"<w:sectPr\b[^>]*>.*?</w:sectPr>", doc, re.S)
    assert len(secs) == 3 and 'w:num="2" w:space="360"' in secs[1] and "<w:titlePg/>" in secs[0]
    assert not any(n.startswith("word/comments") for n in z.namelist()) and not re.search(r"<w:(drawing|t)[ >]", doc)
    assert [n for n in z.namelist() if n.startswith("word/media/")] == [], "no pictures: no bioRxiv logo (taken out 2026-11-30)"
    assert "<w:drawing>" not in z.read("word/header1.xml").decode()


def test_response_line_numbers_read_each_column(tmp_path, monkeypatch):
    """render.line_numbers (a Response to Reviewers' line numbers): a passage in the right-hand column
    takes that column's numbers, from the right margin."""
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.constants
    import prose.workspace
    importlib.reload(prose.constants)
    importlib.reload(prose.workspace)
    from prose import render
    ws = prose.workspace.Workspace()
    try:
        pictures(ws.dir)
        doc = sample()
        blocks = doc["blocks"]

        def mark(b, ident):
            c = blocks[b]["c"]
            c.insert(len(c), {"t": "Span", "c": [["", ["lineref-end"], [["lr-id", ident]]], []]})
            c.insert(0, {"t": "Span", "c": [["", ["lineref-start"], [["lr-id", ident]]], []]})
        intro = next(i for i, b in enumerate(blocks) if b["t"] == "Header" and b["c"][2][0]["c"] == "Introduction")
        mark(intro + 1, "lr-left")    # (the Introduction's first paragraph: the left-hand column)
        mark(intro + 2, "lr-right")   # (the next: the right-hand column, on the same page)
        got = render.line_numbers(ws, doc, {"journal": KEY}, [])
        left, right = got["lr-left"], got["lr-right"]
        assert left["page"] == right["page"] == 1
        assert 1 <= left["from"] < left["to"] < right["from"] <= right["to"]
    finally:
        ws.close()


def test_with_the_pages_marks_of_each_block():
    """As the editor sends the pages (a mark before each block, editor/src/pandoc.js): a page break
    after the front matter still starts the columns on the next page, and the Introduction's mark
    goes with it into the columns."""
    doc = sample(pagebreak=True)
    blocks = []
    for i, b in enumerate(doc["blocks"]):
        blocks += [{"t": "RawBlock", "c": ["typst", f"#context [#metadata((id: {i}, page: here().page(), x: here().position().x.pt(), y: here().position().y.pt())) <blk>]"]}, b]
    doc["blocks"] = blocks
    src = pandoc_io.json_to_typst(doc, KEY, journals.typst_variables(KEY, False, {}))
    front, body, _ = parts(src)
    intro = next(i for i, b in enumerate(sample(pagebreak=True)["blocks"]) if b["t"] == "Header" and b["c"][2][0]["c"] == "Introduction")
    assert "#prose-columns(float: false" in src and "#pagebreak()" not in src
    assert f"(id: {intro}," in body and f"(id: {intro}," not in front
