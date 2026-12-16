"""Word export as the journal prints it: the authors, affiliations and abstract under the title (every
journal), and the columns, styles, line numbers, page numbers and figures taken from the journal's
own LaTeX class (prose/the journal file's word.layout, measured by tools/measure_journal_layout.py),
on the Typeset Pages' page (test_word_page.py)."""
import importlib.util
import json
import os
import re
import zipfile

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def _tool():
    spec = importlib.util.spec_from_file_location("measure_journal_layout", os.path.join(ROOT, "tools", "measure_journal_layout.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


TOOL = _tool()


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
    TOOL.figure_pdf(os.path.join(w.assets, "fig1.pdf"), 80, 60)
    TOOL.figure_pdf(os.path.join(w.assets, "fig2.pdf"), 160, 90)
    yield w
    w.close()


@pytest.fixture()
def two_columns(monkeypatch):
    """Word's body in two columns for a journal with a measured layout (PNAS's Word is one column,
    as its Typeset Pages are: exporting.word_columns_for), to test the two-column layout itself: two
    columns 80.5 mm wide on PNAS's US Letter page, as a journal of your own with its own two columns
    and a measured layout has them."""
    from prose import exporting
    monkeypatch.setattr(exporting, "word_columns_for", lambda key: {"count": 2, "gap_mm": 4.0})


def without_figures(doc):
    doc["blocks"] = [b for b in doc["blocks"] if b["t"] != "Figure"]
    return doc


def export(ws, tmp_path, key, doc=None, name="out.docx", **settings):
    from prose import exporting
    out = str(tmp_path / name)
    place = settings.pop("place", False)
    exporting.export_docx(ws, doc or without_figures(TOOL.sample_manuscript()), {"journal": key, "cites": True, **settings},
                          TOOL.REFERENCES, out, place_figures=place)
    return zipfile.ZipFile(out)


def paragraphs(z):
    """Each paragraph of the body: (its style id, its text)."""
    body = z.read("word/document.xml").decode("utf-8")
    out = []
    for p in re.findall(r"<w:p\b[^>]*>.*?</w:p>", body, re.S):
        st = re.search(r'<w:pStyle w:val="([^"]+)"', p)
        out.append((st.group(1) if st else "", "".join(re.findall(r"<w:t(?: [^>]*)?>([^<]*)</w:t>", p))))
    return out


def journals_with_word():
    from prose import journals
    return [k for k, j in journals.JOURNALS.items() if not j.get("letter") and not j.get("thesis") and not j.get("user")]


# ---------------------------------------------------------------------------------------------
# 6a. Authors and affiliations

@pytest.mark.parametrize("key", journals_with_word())
def test_authors_and_affiliations_before_the_abstract(ws, tmp_path, key):
    z = export(ws, tmp_path, key)
    paras = paragraphs(z)
    text = [t for _, t in paras]
    at = lambda words: next(i for i, t in enumerate(text) if words in t)   # noqa: E731
    title, authors = at("Seasonal growth of sunflower"), at("Ana Lopez")
    aff1, aff2 = at("Department of Plant Sciences"), at("Genome Center")
    corr, abstract = at("ana.lopez@example.edu"), at("Orchard trees grow in seasonal flushes")
    intro = at("Paragraph 1.")
    assert title < authors < aff1 < aff2 < corr < abstract < intro, key
    assert sum("Ana Lopez" in t for t in text) == 1 and sum("Orchard trees grow" in t for t in text) == 1, "printed once"
    assert paras[authors][0] == "Author" and paras[aff1][0] == "Affiliation" and paras[abstract][0] == "Abstract"
    assert text[abstract - 1] in ("Abstract", "Summary") and paras[abstract - 1][0] == "AbstractTitle"
    # (the names with their affiliation numbers in superscript, * for the corresponding author)
    body = z.read("word/document.xml").decode("utf-8")
    author_p = re.findall(r"<w:p\b[^>]*>.*?</w:p>", body, re.S)[authors]
    sups = re.findall(r'<w:vertAlign w:val="superscript"\s*/>\s*</w:rPr>\s*<w:t(?: [^>]*)?>([^<]*)</w:t>', author_p)
    assert sups == ["1*", "1,2", "2"], sups
    # (bioRxiv (house style): its author block, made from Document Info, in its own punctuation, ", &")
    names = "Ana Lopez, Li Wei, &amp; Sam Kerr" if key == "biorxiv_house" else "Ana Lopez, Li Wei, Sam Kerr"
    assert text[authors].replace("1*", "").replace("1,2", "").replace("2", "") == names


def test_the_summary_is_named_as_the_journal_names_it(ws, tmp_path):
    from prose import journals
    key = next(k for k, j in journals.JOURNALS.items() if ((j.get("structure") or {}).get("abstract") or {}).get("name") == "Summary")
    text = [t for _, t in paragraphs(export(ws, tmp_path, key))]
    assert "Summary" in text and "Abstract" not in text


def test_typed_authors_printed_once(ws, tmp_path):
    """bioRxiv (house style) prints the author lines typed under the title: those, once, and the
    abstract after them."""
    doc = without_figures(TOOL.sample_manuscript())
    typed = {"t": "Div", "c": [["", ["prose-authors"], []], [{"t": "Para", "c": TOOL._inl("Ana Lopez, Li Wei and Sam Kerr")},
                                                               {"t": "Para", "c": TOOL._inl("Example University, Ashby")}]]}
    doc["blocks"].insert(0, typed)
    text = [t for _, t in paragraphs(export(ws, tmp_path, "biorxiv_house", doc))]
    assert sum("Ana Lopez" in t for t in text) == 1
    assert text.index("Example University, Ashby") < next(i for i, t in enumerate(text) if "Orchard trees grow" in t)


def test_blinded_copy_and_title_page(ws, tmp_path):
    """A blinded manuscript (no authors in its information) has none; the title page (its authors
    typed as paragraphs) has them once."""
    doc = without_figures(TOOL.sample_manuscript())
    for k in ("authors", "affiliations"):
        doc["meta"].pop(k)
    text = [t for _, t in paragraphs(export(ws, tmp_path, "nature", doc, "blinded.docx"))]
    assert not any("Lopez" in t or "Plant Sciences" in t for t in text)
    assert any("Orchard trees grow" in t for t in text), "the abstract still"
    title_page = {"pandoc-api-version": [1, 23, 1], "meta": {"title": TOOL._meta_str(TOOL.TITLE)},
                  "blocks": [{"t": "Div", "c": [["", ["prose-authors"], []], [{"t": "Para", "c": TOOL._inl("Ana Lopez1, Li Wei2")}]]}]}
    text = [t for _, t in paragraphs(export(ws, tmp_path, "nature", title_page, "title.docx"))]
    assert sum("Ana Lopez" in t for t in text) == 1


def test_nature_latex_prints_the_email():
    from prose import pandoc_io
    tex = pandoc_io.json_to_latex(without_figures(TOOL.sample_manuscript()), "nature", {"bibstem": "references"})
    assert re.search(r"\\author\*\[1\]\{\\fnm\{Ana\} \\sur\{Lopez\}\}\s*\\email\{ana\.lopez@example\.edu\}", tex), tex[:2000]


def test_word_front_matter_reads_back_as_document_info(ws, tmp_path):
    """prose's own Word file opened again (or brought back from Google Docs): its authors,
    affiliations and corresponding e-mail go back into Document Info, not into the text."""
    from prose import pandoc_io
    export(ws, tmp_path, "nature", name="back.docx")
    pd = pandoc_io.docx_to_json(str(tmp_path / "back.docx"), str(tmp_path / "media"))
    meta = pd["meta"]
    text = json.dumps(pd["blocks"])
    assert "Plant Sciences" not in text and "Lopez" not in text and "example.edu" not in text
    names = [(pandoc_io.json.dumps(a["c"]["given"]), a["c"]["family"]["c"][0]["c"]) for a in meta["authors"]["c"]]
    assert [n for _, n in names] == ["Lopez", "Wei", "Kerr"]
    first = meta["authors"]["c"][0]["c"]
    assert first["corresponding"]["c"] is True and first["email"]["c"][0]["c"] == "ana.lopez@example.edu"
    assert meta["authors"]["c"][1]["c"]["affiliation"]["c"][0]["c"] == "1,2"
    assert [f["c"]["id"]["c"][0]["c"] for f in meta["affiliations"]["c"]] == ["1", "2"]
    assert "author" not in meta and "abstract" in meta


# ---------------------------------------------------------------------------------------------
# 6b. The layout taken from the journal's own class (the journal file's word.layout)

def laid_out():
    from prose import exporting
    return [k for k in journals_with_word() if exporting.layout_for(k)]


def test_every_journal_with_latex_has_a_layout():
    from prose import exporting, journals
    keys = [k for k in journals.SETUP] + ["general"]
    missing = [k for k in keys if not exporting.layout_for(k)]
    assert not missing, missing
    for k in keys:
        e = exporting.layout_for(k)
        assert e["measured_from"] and e["page"]["margins_mm"] and e["body"]["font"] and e["styles"]["h1"]


def sections(z):
    return re.findall(r"<w:sectPr\b[^>]*>.*?</w:sectPr>", z.read("word/document.xml").decode("utf-8"), re.S)


def style_of(z, sid):
    st = z.read("word/styles.xml").decode("utf-8")
    m = re.search(rf'<w:style\b[^>]*w:styleId="{sid}"[^>]*>.*?</w:style>', st, re.S)
    return m.group(0) if m else ""


TW = 1440 / 25.4


@pytest.mark.parametrize("key", laid_out())
def test_page_columns_and_styles_as_the_class_prints_them(ws, tmp_path, key):
    from prose import exporting
    e = exporting.word_layout_of({"journal": key}, key)   # (as Word takes it: in the font a journal's guidelines ask for, test_journal_fonts.py)
    doc = without_figures(TOOL.sample_manuscript())
    # (a landscape page too: turned, with the same margins)
    doc["blocks"].insert(5, {"t": "Div", "c": [["", ["landscape"], []], [{"t": "Para", "c": TOOL._inl("A wide table's page.")}]]})
    z = export(ws, tmp_path, key, doc)
    # (the page and margins: the Typeset Pages', not the class's own trim: test_word_page.py)
    page = exporting.word_page(key)
    w, h = round(page["width_mm"] * TW), round(page["height_mm"] * TW)
    mm = page["margins_mm"]
    for sp in sections(z):
        land = 'w:orient="landscape"' in sp
        size = re.search(r'<w:pgSz w:w="(\d+)" w:h="(\d+)"', sp)
        assert (int(size.group(1)), int(size.group(2))) == ((h, w) if land else (w, h)), (key, sp)
        for side in ("top", "bottom", "left", "right"):
            got = int(re.search(rf'<w:pgMar\b[^>]*w:{side}="(-?\d+)"', sp).group(1))
            assert abs(got - mm[side] * TW) <= 1, (key, side)
    assert any('w:orient="landscape"' in sp for sp in sections(z))
    # Columns: the body in the Typeset Pages' columns (one for every journal with a measured
    # layout: PNAS's class prints two, test_word_page.py), the title and abstract across the page
    final = sections(z)[-1]
    cols = exporting.word_columns_for(key)
    if cols["count"] > 1:
        assert f'w:num="{cols["count"]}"' in final and 'w:type w:val="continuous"' in final
        assert any("<w:cols w:space" in sp for sp in sections(z)[:-1]), "the front matter in one column"
    else:
        assert "w:num=" not in final
    # Not mirrored: the Typeset Pages' margins are the same on both sides
    assert "<w:mirrorMargins/>" not in z.read("word/settings.xml").decode()
    # The page number where the class prints it: Word's PAGE field
    if e.get("page_number"):
        part = "header" if e["page_number"].startswith("header") else "footer"
        # (in the running head, where the class prints one: test_word_extras.py)
        parts = [n for n in z.namelist() if re.match(rf"word/{part}(\d+|Prose\w+)\.xml$", n)]
        assert any(" PAGE " in z.read(n).decode() for n in parts)
        assert all(f'<w:{part}Reference w:type="default"' in sp for sp in sections(z))
    # The styles: each one's font, size, weight, slant and alignment as measured
    for key_, sid, _black in exporting.LAYOUT_STYLES:
        st = e["styles"].get(key_)
        if not st or sid in ("Correspondence",):
            continue
        block = style_of(z, sid)
        assert block, (key, sid)
        assert f'w:ascii="{st["font"]}"' in block, (key, sid)
        assert f'<w:sz w:val="{int(round(st["size"] * 2))}"/>' in block, (key, sid)
        # (legends and table captions upright and regular: their label and title are bold runs)
        bold, italic = (False, False) if key_ in ("caption", "table_caption") else (bool(st["bold"]), bool(st["italic"]))
        assert ("<w:b/>" in block) == bold and ("<w:i/>" in block) == italic, (key, sid)
        assert f'<w:jc w:val="{st["align"]}"/>' in block, (key, sid)
    for sid in ("Title", "Heading1", "Heading2", "Heading3"):
        assert '<w:color w:val="000000"/>' in style_of(z, sid), "headings black, as printed"
    normal = style_of(z, "Normal")
    assert f'w:ascii="{e["body"]["font"]}"' in normal and f'<w:sz w:val="{int(round(e["body"]["size"] * 2))}"/>' in normal
    assert f'w:line="{int(round(e["body"]["line_pt"] * 20))}" w:lineRule="atLeast"' in normal
    # No line numbers unless the class always prints them
    assert any("<w:lnNumType" in sp for sp in sections(z)) == bool(e.get("line_numbers"))


@pytest.mark.parametrize("key", ["nature", "pnas", "plos_genetics", "science"])
def test_submission_version_numbers_lines_and_spaces_as_the_review_copy(ws, tmp_path, key):
    from prose import exporting
    e = exporting.word_layout_of({"journal": key}, key)
    z = export(ws, tmp_path, key, submission=True)
    assert all('<w:lnNumType w:countBy="1" w:restart="continuous"/>' in sp for sp in sections(z))
    line = e["submission"]["line_pt"]
    assert f'w:line="{int(round(line * 20))}" w:lineRule="atLeast"' in style_of(z, "Normal")
    if e["submission"]["columns"]["count"] == 1:
        assert "w:num=" not in sections(z)[-1]


def test_the_document_s_own_font_choice_still_wins(ws, tmp_path):
    z = export(ws, tmp_path, "nature", styles={"normal": {"font": "Georgia", "size": 11}, "h1": {"size": 16}})
    assert 'w:ascii="Georgia"' in style_of(z, "Normal") and '<w:sz w:val="22"/>' in style_of(z, "Normal")
    assert '<w:sz w:val="32"/>' in style_of(z, "Heading1")


def test_figures_600_dpi_at_their_printed_width_centred_with_their_legend(ws, tmp_path):
    import io

    from PIL import Image
    z = export(ws, tmp_path, "nature", TOOL.sample_manuscript())
    body = z.read("word/document.xml").decode("utf-8")
    widths = [int(c) / 36000 for c in re.findall(r'<wp:extent cx="(\d+)"', body)]
    assert [round(w) for w in widths] == [80, 160]
    media = sorted(n for n in z.namelist() if n.startswith("word/media/"))
    sizes = sorted(Image.open(io.BytesIO(z.read(n))).width for n in media)
    assert [round(s / 600 * 25.4) for s in sizes] == [80, 160], "600 dpi"
    fig = style_of(z, "CaptionedFigure")
    assert "<w:keepNext/>" in fig and '<w:jc w:val="center"/>' in fig, "the picture kept with its legend, centred"
    assert "<w:keepLines/>" in style_of(z, "ImageCaption")
    # (wider than the text, Nature's 180 mm double column on its 160 mm text: centred over both margins)
    TOOL.figure_pdf(os.path.join(ws.assets, "fig180.pdf"), 180, 90)
    doc = json.loads(json.dumps(TOOL.sample_manuscript()).replace("fig2.pdf", "fig180.pdf").replace('"160mm"', '"180mm"'))
    body = export(ws, tmp_path, "nature", doc, name="wide.docx").read("word/document.xml").decode("utf-8")
    assert sorted(round(int(c) / 36000) for c in re.findall(r'<wp:extent cx="(\d+)"', body)) == [80, 180]
    paras = re.findall(r"<w:p\b[^>]*>.*?</w:p>", body, re.S)
    wide = max((p for p in paras if "<wp:extent" in p), key=lambda p: int(re.search(r'cx="(\d+)"', p).group(1)))
    ind = re.search(r'<w:ind w:left="(-\d+)" w:right="(-\d+)"/>', wide)
    assert ind and ind.group(1) == ind.group(2)


def test_numbered_equation_on_one_line_with_its_number_at_the_right(ws, tmp_path):
    z = export(ws, tmp_path, "nature")
    body = z.read("word/document.xml").decode("utf-8")
    p = next(p for p in re.findall(r"<w:p\b[^>]*>.*?</w:p>", body, re.S) if "<m:oMath" in p)
    assert re.search(r'<w:tabs><w:tab w:val="center" w:pos="\d+"/><w:tab w:val="right" w:pos="\d+"/></w:tabs>', p)
    assert "<m:oMathPara" not in p and re.search(r"<w:tab/></w:r>\s*<w:r>\s*<w:t[^>]*>\(1\)</w:t>", p)
    assert "proseeq_" not in body


def test_abstract_label_hidden_where_the_class_prints_none(ws, tmp_path):
    from prose import exporting
    key = next(k for k in laid_out() if not exporting.layout_for(k)["styles"].get("abstract_title"))
    assert "<w:vanish/>" in style_of(export(ws, tmp_path, key), "AbstractTitle")
    assert "<w:vanish/>" not in style_of(export(ws, tmp_path, "nature", name="n.docx"), "AbstractTitle")


@pytest.mark.parametrize("key", laid_out())
def test_legend_styles_as_the_journal_prints_them(ws, tmp_path, key):
    """Image Caption and Table Caption: the size the journal's class prints legends at, upright and
    regular (pandoc's Caption is italic), whatever size the editor shows them at."""
    from prose import exporting
    e = exporting.word_layout_of({"journal": key}, key)
    z = export(ws, tmp_path, key)
    for key_, sid in (("caption", "ImageCaption"), ("table_caption", "TableCaption")):
        st = e["styles"].get(key_)
        if not st:
            continue
        block = style_of(z, sid)
        assert f'<w:sz w:val="{int(round(st["size"] * 2))}"/>' in block, (key, sid)
        assert "<w:i/>" not in block and '<w:i w:val="0"/>' in block, (key, sid)
        assert "<w:b/>" not in block and '<w:b w:val="0"/>' in block, (key, sid)


def test_a_document_s_own_legend_style_wins(ws, tmp_path):
    z = export(ws, tmp_path, "nature", styles={"caption": {"font": "Georgia", "size": 7}})
    for sid in ("ImageCaption", "TableCaption"):
        block = style_of(z, sid)
        assert 'w:ascii="Georgia"' in block and '<w:sz w:val="14"/>' in block, sid
        assert "<w:i/>" not in block


@pytest.mark.parametrize("key", ["biorxiv_house"])
def test_house_template_legends_take_the_legend_style(ws, tmp_path, key):
    """A template without a measured layout: its legends take its Legend style, upright."""
    from prose import journals
    cap = journals.journal(key)["styles"]["caption"]
    z = export(ws, tmp_path, key, doc=TOOL.sample_manuscript())
    block = style_of(z, "ImageCaption")
    assert block
    if cap.get("size"):
        assert f'<w:sz w:val="{int(round(float(cap["size"]) * 2))}"/>' in block
    assert "<w:i/>" not in block and "<w:b/>" not in block


def test_house_templates_keep_their_own_word_look(ws, tmp_path):
    """bioRxiv (house style) and the dissertation have Word templates of their own: no layout."""
    from prose import exporting
    assert exporting.layout_for("biorxiv_house") is None and exporting.layout_for("ucdavis_dissertation") is None


# ---------------------------------------------------------------------------------------------
# Figures where the journal's pages put them (the Word part of filling the page)

def test_the_journal_s_own_pages_say_where_each_figure_prints(ws, tmp_path, monkeypatch):
    """The LaTeX way (figure_targets): the journal's class compiled once; each figure's page and place
    and each paragraph's start, for Word's floating figures (test_word_figures.py)."""
    from prose import exporting
    from prose.tools import tool
    if not tool("tectonic"):
        pytest.skip("Tectonic isn't installed")
    doc = TOOL.sample_manuscript()
    got = exporting.figure_targets(ws, doc, {"journal": "nature", "cites": True}, TOOL.REFERENCES, exporting.Progress(), "latex")
    assert got and got["by"] == "latex"
    figs = [i for i, b in enumerate(doc["blocks"]) if b["t"] == "Figure"]
    assert set(figs) <= set(got["figs"]), "every figure's place"
    h = exporting._page_height("nature")
    for i in figs:
        page, col, y = got["figs"][i]
        assert page >= 1 and col == 0 and 0 < y < h, "points from the page's top"
    assert all(doc["blocks"][i]["t"] in ("Para", "Plain") for i in got["paras"])
    # (and the Word file has both, floating)
    z = export(ws, tmp_path, "nature", TOOL.sample_manuscript(), place=True)
    assert z.read("word/document.xml").decode().count("<w:drawing") == 2


def pandoc_text(b):
    inl = b["c"][2] if b["t"] == "Header" else b["c"]
    return "".join(x.get("c", " ") if isinstance(x.get("c", " "), str) else "" for x in inl)


def test_two_columns_a_wide_figure_spans_the_page(ws, tmp_path, two_columns):
    """In two columns: a figure wider than a column goes across the page with its legend (a section
    of one column of its own), the narrow one stays in its column."""
    body = export(ws, tmp_path, "pnas", TOOL.sample_manuscript()).read("word/document.xml").decode("utf-8")
    paras = re.findall(r"<w:p\b[^>]*>(?:(?!</w:p>).)*</w:p>", body, re.S)
    wide = next(i for i, p in enumerate(paras) if re.search(r'<wp:extent cx="57\d{5}"', p))
    narrow = next(i for i, p in enumerate(paras) if re.search(r'<wp:extent cx="28\d{5}"', p))
    assert '<w:cols w:num="2"' in paras[wide - 1] and "w:val=\"continuous\"" in paras[wide - 1]
    assert "ImageCaption" in paras[wide + 1] and '<w:cols w:space="720"/>' in paras[wide + 2]
    assert "<w:sectPr" not in paras[narrow - 1] and "<w:ind w:left=\"-" not in paras[wide]


@pytest.mark.parametrize("key,pattern", [("heredity", r"\\email\{ana\.lopez@example\.edu\}"), ("genome_biology", r"\\email\{ana\.lopez@example\.edu\}"),
                                         ("pnas", r"\\correspondingauthor\{.*Email: ana\.lopez@example\.edu\}"),
                                         ("science", r"Corresponding author\. Email: ana\.lopez@example\.edu\}")])
def test_other_latex_templates_print_the_email_where_the_class_does(key, pattern):
    from prose import pandoc_io
    tex = pandoc_io.json_to_latex(without_figures(TOOL.sample_manuscript()), key, {"bibstem": "references"})
    assert re.search(pattern, tex), key
