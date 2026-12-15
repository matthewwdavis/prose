"""Word export, three more parts of the journal's printed look (prose/the journal file's word.layout,
measured by tools/measure_journal_layout.py): headings the class runs into their paragraph (Word's
Style Separator), the running heads and feet, and tables ruled as the class rules them."""
import datetime
import json
import os
import re
import zipfile

import pytest

from test_compare import api, compare, sample_doc   # noqa: F401 (pytest fixture)
from test_word_layout import TOOL, TW, export, laid_out, paragraphs, sections, style_of, ws   # noqa: F401 (pytest fixture)


def doc_xml(z):
    return z.read("word/document.xml").decode("utf-8")


def heading_and_next(z, text):
    """The heading paragraph with this text and the paragraph after it (their XML)."""
    paras = re.findall(r"<w:p\b[^>]*>(?:(?!</w:p>).)*</w:p>", doc_xml(z), re.S)
    for a, b in zip(paras, paras[1:]):
        if "<w:pStyle w:val=\"Heading" in a and text in "".join(re.findall(r"<w:t(?: [^>]*)?>([^<]*)</w:t>", a)):
            return a, b
    raise AssertionError(f"no heading {text!r}")


def run_in_journals():
    from prose import exporting
    return [k for k in laid_out() if exporting.run_in_levels(exporting.layout_for(k))]


# ---------------------------------------------------------------------------------------------
# 1. Run-in headings

def test_pnas_measures_its_subheadings_as_run_in_with_a_full_stop():
    from prose import exporting
    e = exporting.layout_for("pnas")
    levels = exporting.run_in_levels(e)
    assert sorted(levels) == [2, 3]
    for n in (2, 3):
        assert levels[n]["run_in_punct"] == "." and 3 < levels[n]["run_in_gap_pt"] < 12
    assert not exporting.run_in_levels(exporting.layout_for("nature"))


@pytest.mark.parametrize("key", run_in_journals() + ["nature"])
def test_run_in_headings_share_their_paragraph_s_line(ws, tmp_path, key):
    """A run-in heading keeps its Heading style; its paragraph mark is Word's Style Separator
    (hidden, specVanish); the paragraph after it starts with the heading's punctuation and space in
    the Run-in Heading n End character style, not indented."""
    from prose import exporting
    levels = exporting.run_in_levels(exporting.layout_for(key))
    z = export(ws, tmp_path, key)
    for n, words in ((2, TOOL.H2), (3, TOOL.H3)):
        head, nxt = heading_and_next(z, words)
        assert f'<w:pStyle w:val="Heading{n}"' in head
        if n in levels:
            assert re.search(r"<w:pPr>.*<w:rPr><w:vanish/><w:specVanish/></w:rPr>.*</w:pPr>", head, re.S), key
            sid = exporting.RUN_IN_STYLE.format(n)
            first = re.search(r"</w:pPr>\s*<w:r>(.*?)</w:r>", nxt, re.S).group(1)
            assert f'<w:rStyle w:val="{sid}"/>' in first and f">{levels[n]['run_in_punct']}</w:t>" in first
            assert '<w:ind w:firstLine="0"/>' in nxt
            style = style_of(z, sid)
            assert 'w:type="character"' in style and "<w:b/>" in style   # (PNAS's are bold, as the heading)
        else:
            assert "specVanish" not in head and "RunInHeading" not in nxt


def test_a_run_in_heading_only_runs_into_text(ws, tmp_path):
    """Before a figure, a list or another heading a heading stands on its own line."""
    doc = TOOL.sample_manuscript()
    blocks = [b for b in doc["blocks"] if b["t"] != "Figure"]
    at = next(i for i, b in enumerate(blocks) if b["t"] == "Header" and b["c"][0] == 3)
    blocks.insert(at + 1, {"t": "BulletList", "c": [[{"t": "Plain", "c": TOOL._inl("A listed leaf.")}]]})
    blocks.insert(0, TOOL._header(2, "Background first"))
    blocks.insert(1, TOOL._header(3, "Then a subheading"))
    doc["blocks"] = blocks
    z = export(ws, tmp_path, "pnas", doc)
    for words in ("Background first", "Then a subheading", TOOL.H3):
        head, _ = heading_and_next(z, words)
        assert "specVanish" not in head, words
    head, _ = heading_and_next(z, TOOL.H2)
    assert "specVanish" in head


def test_run_in_headings_read_back_as_a_heading_and_its_paragraph(ws, tmp_path):
    """prose's own Word file opened again (Import, Combine): each run-in heading is a heading again
    and its paragraph starts with its own text, without the punctuation Word export put there."""
    from prose import pandoc_io
    export(ws, tmp_path, "pnas", name="back.docx")
    pd = pandoc_io.docx_to_json(str(tmp_path / "back.docx"), str(tmp_path / "media"))
    blocks = pd["blocks"]
    for words, para in ((TOOL.H2, "Paragraph 3."), (TOOL.H3, "Paragraph 6.")):
        i = next(i for i, b in enumerate(blocks) if b["t"] == "Header" and pandoc_text(b["c"][2]) == words)
        assert blocks[i + 1]["t"] == "Para" and pandoc_text(blocks[i + 1]["c"]).startswith(para), pandoc_text(blocks[i + 1]["c"])[:40]


def test_run_in_punctuation_comes_off_without_its_character_style(ws, tmp_path):
    """Through Google Docs the character style can be lost (the bold kept): the punctuation and
    space at the start of the paragraph after a heading still come off."""
    from prose import pandoc_io
    z = export(ws, tmp_path, "pnas", name="gdocs.docx")
    xml = doc_xml(z)
    xml = re.sub(r'<w:rStyle w:val="RunInHeading(\d)End"/>', lambda m: "<w:b/>" + ("<w:i/>" if m.group(1) == "3" else ""), xml)
    xml = re.sub(r"<w:vanish/><w:specVanish/>", "", xml)
    src = str(tmp_path / "gdocs-back.docx")
    pandoc_io._with_document_xml(str(tmp_path / "gdocs.docx"), src, xml)
    blocks = pandoc_io.docx_to_json(src, str(tmp_path / "media"))["blocks"]
    i = next(i for i, b in enumerate(blocks) if b["t"] == "Header" and pandoc_text(b["c"][2]) == TOOL.H3)
    assert pandoc_text(blocks[i + 1]["c"]).startswith("Paragraph 6.")
    # (a paragraph that starts with words is left as it is)
    plain = [{"t": "Header", "c": [2, ["", [], []], [{"t": "Str", "c": "A"}]]},
             {"t": "Para", "c": [{"t": "Str", "c": "Text."}, {"t": "Space"}, {"t": "Str", "c": "More"}]}]
    pandoc_io._run_in_punctuation(plain)
    assert pandoc_text(plain[1]["c"]) == "Text. More"


def pandoc_text(inlines):
    out = []

    def walk(xs):
        for x in xs:
            if x["t"] == "Str":
                out.append(x["c"])
            elif x["t"] == "Space":
                out.append(" ")
            elif x["t"] in ("Strong", "Emph"):
                walk(x["c"])
            elif x["t"] == "Span":
                walk(x["c"][1])
    walk(inlines)
    return "".join(out)


def test_review_copy_runs_in_what_the_review_copy_runs_in(ws, tmp_path):
    from prose import exporting
    e = exporting.layout_for("pnas")
    assert sorted(exporting.run_in_levels(e, submission=True)) == sorted(int(k[1]) for k in e["submission"]["run_in"])
    z = export(ws, tmp_path, "pnas", submission=True)
    head, _ = heading_and_next(z, TOOL.H2)
    assert ("specVanish" in head) == ("h2" in e["submission"]["run_in"])


def test_word_file_with_run_in_headings_compares_with_no_changes(api, tmp_path, monkeypatch):   # noqa: F811
    """A PNAS Word file read back (as a co-author's file comes back) shows no changes from the run-in
    headings, the ruled table with merged header cells or the running feet: it compares with the
    document exactly as the same file made without them does. (PNAS's file already came back with its
    citations' brackets as inserted text before these parts: not theirs to fix.)"""
    from prose import exporting
    doc_id, ws_, pd = sample_doc(api, tmp_path)
    at = next(i for i, b in enumerate(pd["blocks"]) if b["t"] == "Para" and "Code" in json.dumps(b)[:200])
    pd["blocks"].insert(at, {"t": "Header", "c": [2, ["", [], []], [{"t": "Str", "c": "Leaf"}, {"t": "Space"}, {"t": "Str", "c": "counts"}]]})
    refs = [{"id": "smith2020", "type": "article-journal", "title": "A paper", "author": [{"family": "Smith", "given": "A"}],
             "issued": {"date-parts": [[2020]]}, "container-title": "J"},
            {"id": "jones2019", "type": "book", "title": "A book", "author": [{"family": "Jones", "given": "B"}],
             "issued": {"date-parts": [[2019]]}, "publisher": "P"}]

    def read_back(name):
        docx = str(tmp_path / name)
        exporting.export_docx(ws_, pd, {"journal": "pnas", "cites": True}, refs, docx)
        return docx, api._word_into(docx, api.workspace(api.new_document()["docId"]))["pandoc"]
    docx, back = read_back("pnas.docx")
    xml = zipfile.ZipFile(docx).read("word/document.xml")
    assert b"specVanish" in xml and b"RunInHeading2End" in xml
    for step in ("word_run_in", "word_tables", "word_running"):
        monkeypatch.setattr(exporting, step, lambda *a, **k: None, raising=False)
    _, plain = read_back("plain.docx")
    assert compare(pd, back, "revised", refs)["list"] == compare(pd, plain, "revised", refs)["list"]
    heads = [b for b in back["blocks"] if b["t"] == "Header" and b["c"][0] == 2]
    assert heads, "the run-in heading came back as a heading"


# ---------------------------------------------------------------------------------------------
# 2. Running heads and feet

def header_parts(z):
    return {n: z.read(n).decode("utf-8") for n in z.namelist() if re.match(r"word/(header|footer)Prose\w+\.xml$", n)}


def part_text(xml):
    return "".join(re.findall(r"<w:t(?: [^>]*)?>([^<]*)</w:t>", xml))


@pytest.mark.parametrize("key", laid_out())
def test_running_heads_where_the_class_prints_them(ws, tmp_path, key):
    from prose import exporting
    e = exporting.layout_for(key)
    running = exporting.running_for(e)
    z = export(ws, tmp_path, key)
    parts = header_parts(z)
    settings = z.read("word/settings.xml").decode()
    if not running:
        assert not parts, f"{key} prints no running head"
        return
    for variant, typ in (("odd", "default"), ("even", "even"), ("first", "first")):
        has = variant in running
        assert (f"word/headerProse{variant.title()}.xml" in parts) == has
        for sp in sections(z):
            assert (f'<w:headerReference w:type="{typ}"' in sp) == has, (key, variant)
            assert (f'<w:footerReference w:type="{typ}"' in sp) == has, (key, variant)
        if not has:
            continue
        for kind in ("header", "footer"):
            xml = parts[f"word/{kind}Prose{variant.title()}.xml"]
            lines = [ln for ln in running[variant] if ln["where"] == kind]
            want = "".join(r["text"] for ln in lines for p in ln["parts"] for r in p["runs"])
            got = part_text(xml)
            at = 0
            for piece in re.split(r"\{(?:page|pages|date)\}", want.replace("{year}", str(datetime.date.today().year))):
                at = got.find(piece, at)
                assert at >= 0, (key, variant, kind, piece, got)
            assert (" PAGE " in xml) == ("{page}" in want), (key, variant, kind)
            assert (" NUMPAGES " in xml) == ("{pages}" in want), (key, variant, kind)
    assert ("<w:evenAndOddHeaders/>" in settings) == ("even" in running)
    assert all(("<w:titlePg/>" in sp) == ("first" in running) for sp in sections(z))
    # (the page number is in the running head: not printed a second time)
    assert not [n for n in z.namelist() if re.match(r"word/(header|footer)\d+\.xml$", n) and " PAGE " in z.read(n).decode()]


def test_oup_running_heads_alternate_with_the_page_number_outside(ws, tmp_path):
    """Genetics: "2 | GENETICS, 2026" at the left of even pages, the same with the page number last
    at the right of odd pages (no "Volume XX, Issue x"); page 1 none (its masthead, "GENETICS, 2026,
    pp. 1–n" over the article type, is the publisher's)."""
    z = export(ws, tmp_path, "genetics")
    parts = header_parts(z)
    year = str(datetime.date.today().year)
    odd, even, first = (parts[f"word/headerProse{v}.xml"] for v in ("Odd", "Even", "First"))
    assert part_text(even) == "1 | GENETICS, " + year
    assert part_text(odd) == "GENETICS, " + year + " | 1"
    assert '<w:tab w:val="right"' in odd and " PAGE " in odd and " PAGE " in even
    assert part_text(first) == ""


PLACEHOLDER = re.compile(r"\bX{2,}\b|\bx{2,}\b|Issue x\b|Vol\. X|LaTe[xX] v\d|e?X{5,}|added during production|to be updated by the publisher")


def test_no_placeholders_in_any_journal_s_running_heads():
    """No class's placeholders ("Volume XX, Issue x", PNAS's "LaTex v2025 Vol. XXX No. XX
    eXXXXXXXXXX") in what Word copies; the journal's name and the page numbers stay."""
    from prose import exporting
    for key in laid_out():
        e = exporting.layout_for(key)
        for running in (e.get("running"), (e.get("submission") or {}).get("running")):
            for lines in (running or {}).values():
                for ln in lines:
                    text = "".join(r["text"] for p in ln["parts"] for r in p["runs"])
                    assert not PLACEHOLDER.search(text), (key, text)
    texts = {k: "".join(r["text"] for ln in exporting.layout_for(k)["running"]["odd"] for p in ln["parts"] for r in p["runs"])
             for k in ("genetics", "mbe", "pnas")}
    assert texts["genetics"] == "GENETICS, {year} | {page}"
    assert texts["mbe"] == "Molecular Biology and Evolution, {year}{page}"
    assert texts["pnas"].startswith("PNAS {date}") and texts["pnas"].endswith("{page} of {pages}")


@pytest.mark.parametrize("key", ["genetics", "mbe", "pnas"])
def test_latex_prints_no_placeholders_in_its_heads(ws, tmp_path, key):
    """The LaTeX package (what a writer might upload) prints none either: OUP's heads and page 1,
    PNAS's footer."""
    from prose import exporting
    from prose.tools import tool
    if not tool("tectonic"):
        pytest.skip("Tectonic isn't installed")
    doc = TOOL.sample_manuscript()
    doc["blocks"] = [b for b in doc["blocks"] if b["t"] != "Figure"]
    zpath = str(tmp_path / "t.zip")
    assert exporting.export_latex(ws, doc, {"journal": key, "cites": True}, TOOL.REFERENCES, zpath)["pdf"]
    with zipfile.ZipFile(zpath) as z:
        (tmp_path / "t.pdf").write_bytes(z.read(next(n for n in z.namelist() if n.endswith("manuscript.pdf"))))
    import pypdfium2 as pdfium
    d = pdfium.PdfDocument(str(tmp_path / "t.pdf"))
    text = "\n".join(d[i].get_textpage().get_text_range() for i in range(len(d)))
    d.close()
    hit = PLACEHOLDER.search(text)
    assert not hit, hit.group(0) if hit else ""
    name = {"genetics": "GENETICS", "mbe": "Molecular Biology and Evolution", "pnas": "PNAS"}[key]
    assert text.count(name) >= 2, "the journal's name still in the running heads"


def test_mbe_running_head_has_its_grey_rule_under_it(ws, tmp_path):
    from prose import exporting
    e = exporting.layout_for("mbe")
    rule = e["running"]["odd"][0]["rule_below"]
    z = export(ws, tmp_path, "mbe")
    odd = header_parts(z)["word/headerProseOdd.xml"]
    assert f'<w:bottom w:val="single" w:sz="{round(rule["pt"] * 8)}"' in odd and f'w:color="{rule["color"]}"' in odd
    assert "<w:b/>" in odd and "<w:i/>" in odd   # (page number bold, journal italic)
    assert "word/headerProseFirst.xml" in header_parts(z) and not part_text(header_parts(z)["word/headerProseFirst.xml"])


def test_running_feet_for_wiley_and_pnas(ws, tmp_path):
    year = str(datetime.date.today().year)
    z = export(ws, tmp_path, "new_phytologist")
    parts = header_parts(z)
    assert "New Phytologist, " + year in part_text(parts["word/footerProseEven.xml"])
    assert " of " in part_text(parts["word/footerProseOdd.xml"]) and " NUMPAGES " in parts["word/footerProseOdd.xml"]
    z = export(ws, tmp_path, "pnas", name="pnas.docx")
    odd = part_text(header_parts(z)["word/footerProseOdd.xml"])
    today = datetime.date.today()
    assert odd.startswith("PNAS " + f"{today:%B} {today.day}, {today.year}") and "pnas.org" in part_text(header_parts(z)["word/footerProseEven.xml"])


def _tab_stops(xml):
    """Each running line's tab stops (twips from the page's margin, as Word measures them) and indents."""
    out = []
    for p in re.findall(r"<w:p\b[^>]*>.*?</w:p>", xml, re.S):
        tabs = [(v, int(pos)) for v, pos in re.findall(r'<w:tab w:val="(\w+)" w:pos="(-?\d+)"/>', p)]
        ind = re.search(r'<w:ind w:left="(-?\d+)" w:right="(-?\d+)"', p)
        out.append((tabs, (int(ind.group(1)), int(ind.group(2))) if ind else (0, 0)))
    return out


@pytest.mark.parametrize("key", [k for k in laid_out() if k in ("plos_genetics", "new_phytologist", "plant_journal", "pnas", "mbe", "genetics")])
def test_running_parts_sit_where_the_class_puts_them_against_the_text(ws, tmp_path, key):
    """Word measures a tab stop from the page's margin, not from the paragraph's indent: a running
    line that starts in the margin (PLOS's foot, its rule from the page's left edge) put its page
    number against the paper's right edge. Each right-aligned part ends where the class ends it, at
    the text's right edge (plus the class's offset), and nothing lies past the paper."""
    from prose import exporting
    running = exporting.running_for(exporting.layout_for(key))
    z = export(ws, tmp_path, key)
    sp = sections(z)[-1]
    width = int(re.search(r'<w:pgSz\b[^>]*w:w="(\d+)"', sp).group(1))
    left, right = (int(re.search(rf'<w:pgMar\b[^>]*w:{s}="(\d+)"', sp).group(1)) for s in ("left", "right"))
    text = width - left - right
    parts = header_parts(z)
    for variant, lines in running.items():
        for kind in ("header", "footer"):
            mine = [ln for ln in lines if ln["where"] == kind]
            got = _tab_stops(parts[f"word/{kind}Prose{variant.title()}.xml"])
            for ln, (tabs, (ind_l, ind_r)) in zip(mine, got):
                want = [round(float(p["offset_mm"]) * 1440 / 25.4) for p in ln["parts"] if p["align"] == "right"]
                rights = [pos for v, pos in tabs if v == "right"]
                assert [abs(pos - (text + w)) <= 2 for pos, w in zip(rights, want)] == [True] * len(want), (key, variant, kind, rights, text, want)
                assert all(-left <= pos <= text + right for _v, pos in tabs), (key, variant, kind, tabs)
                assert ind_l >= -left and ind_r >= -right, (key, variant, kind)


@pytest.mark.parametrize("key", ["new_phytologist", "plant_journal", "plos_genetics", "pnas", "mbe", "genetics"])
def test_running_heads_keep_the_class_s_distance_from_the_text(ws, tmp_path, key):
    """The class measures its running heads and feet from its own page's edge, but Word's page has the
    Typeset Pages' margins: Wiley's foot sat 3 mm from the paper's bottom edge (the class's 276 mm
    page with a 17 mm margin) on A4 with 25 mm. They now keep the class's distance from the text
    (moved with the margin), never nearer the paper's edge than 4 mm."""
    from prose import exporting
    layout = exporting.word_layout_of({"journal": key}, key)
    running = exporting.running_for(layout)
    z = export(ws, tmp_path, key)
    sp = sections(z)[-1]
    mar = {s: int(re.search(rf'<w:pgMar\b[^>]*w:{s}="(\d+)"', sp).group(1)) / TW for s in ("top", "bottom", "header", "footer")}
    cls = layout["page"]["margins_mm"]
    pt = 25.4 / 72
    for kind, edge in (("header", "top"), ("footer", "bottom")):
        lines = [ln for v in running.values() for ln in v if ln["where"] == kind]
        if not lines:
            continue
        if kind == "header":
            at = min(ln["baseline_mm"] - exporting.ASCENT * ln["size"] * pt for ln in lines)
        else:
            at = min(ln["baseline_mm"] - exporting.DESCENT * ln["size"] * pt for ln in lines)
        want = max(4.0, at + mar[edge] - cls[edge])
        assert abs(mar[kind] - want) <= 0.2, (key, kind, round(mar[kind], 2), round(want, 2))
        assert mar[kind] >= 4.0 - 0.05, (key, kind)
    if key in ("new_phytologist", "plant_journal"):
        assert mar["footer"] > 10, "Wiley's foot no longer 3 mm from the paper's edge"


def test_review_copy_without_a_running_head_gets_none(ws, tmp_path):
    """A journal whose review copy prints no running head: Submission Version has none (the page
    number alone, where the class prints it)."""
    import copy
    import shutil

    from prose import exporting, pandoc_io
    pandoc_io.json_to_docx(TOOL.sample_manuscript(), str(tmp_path / "plain.docx"), "genetics", cwd=ws.dir)
    path = str(tmp_path / "again.docx")
    e = copy.deepcopy(exporting.layout_for("genetics"))
    e["submission"]["running"] = None
    for name in ("final", "review"):
        shutil.copyfile(str(tmp_path / "plain.docx"), path)
        exporting.word_layout(path, e, submission=name == "review")
        with zipfile.ZipFile(path) as z:   # (closed: Windows can't write over a file still open)
            assert bool(header_parts(z)) == (name == "final")
            if name == "review":   # (the page number alone, as W6 printed it)
                assert any(" PAGE " in z.read(n).decode() for n in z.namelist() if re.match(r"word/header\d+\.xml$", n))


def test_running_heads_are_not_read_back_as_text(ws, tmp_path):
    from prose import pandoc_io
    export(ws, tmp_path, "mbe", name="back.docx")
    pd = pandoc_io.docx_to_json(str(tmp_path / "back.docx"), str(tmp_path / "media"))
    assert "Volume XX" not in json.dumps(pd)


# ---------------------------------------------------------------------------------------------
# 3. Tables ruled as the class rules them

def tables(z):
    return re.findall(r"<w:tbl>.*?</w:tbl>", doc_xml(z), re.S)


@pytest.mark.parametrize("key", laid_out())
def test_tables_ruled_as_the_class_rules_them(ws, tmp_path, key):
    from prose import exporting
    t = exporting.word_layout_of({"journal": key}, key)["table"]
    z = export(ws, tmp_path, key)
    (tbl,) = tables(z)
    borders = re.search(r"<w:tblBorders>(.*?)</w:tblBorders>", tbl, re.S).group(1)
    for side, name in (("top", "top"), ("bottom", "bottom")):
        r = t["rules"][name]
        if r:
            assert f'<w:{side} w:val="single" w:sz="{min(96, max(2, round(r["pt"] * 8)))}"' in borders, (key, side)
        else:
            assert f'<w:{side} w:val="nil"/>' in borders, (key, side)
    assert '<w:insideV w:val="nil"/>' in borders and '<w:left w:val="nil"/>' in borders and '<w:insideH w:val="nil"/>' in borders
    head = re.search(r"<w:tr\b[^>]*>(?:(?!</w:tr>).)*<w:tblHeader(?:(?!</w:tr>).)*</w:tr>", tbl, re.S).group(0)
    r = t["rules"]["header"]
    assert re.findall(r"<w:tcBorders>(.*?)</w:tcBorders>", head) and all(
        (f'w:sz="{max(2, round(r["pt"] * 8))}"' in b) if r else 'w:val="nil"' in b for b in re.findall(r"<w:tcBorders>(.*?)</w:tcBorders>", head))
    # The cells' text in the class's font and size, not indented
    for run in re.findall(r"<w:r>(?:(?!</w:r>).)*</w:r>", tbl, re.S):
        assert f'<w:sz w:val="{int(round(t["size"] * 2))}"/>' in run and f'w:ascii="{t["font"]}"' in run, (key, run[:200])
    assert '<w:ind w:left="0" w:right="0" w:firstLine="0"/>' in tbl
    assert ('<w:jc w:val="center"/>' in re.search(r"<w:tblPr>.*?</w:tblPr>", tbl, re.S).group(0)) == (t["align"] == "center")
    # The caption above it (as every class measured prints it) and the note under it, in the class's size
    body = doc_xml(z)
    cap = body.index('<w:pStyle w:val="TableCaption"')
    assert (cap < body.index("<w:tbl>")) == (t["caption"] == "above")
    note = body.index("Chill hours from the weather station")
    assert note > body.index("</w:tbl>")
    st = exporting.word_layout_of({"journal": key}, key)["styles"].get("table_note")
    if st:
        assert f'<w:sz w:val="{int(round(st["size"] * 2))}"/>' in style_of(z, "TableNote")
    # Word's Table style: the same rules, for a table added in Word
    style = re.search(r'<w:style w:type="table"[^>]*w:styleId="Table".*?</w:style>', z.read("word/styles.xml").decode(), re.S).group(0)
    assert borders in style


def test_pnas_tables_have_no_bottom_rule_and_others_booktabs_weights():
    """Measured, not guessed: booktabs' 0.8/0.5 pt in Springer Nature's and Wiley's classes, OUP's
    thinner rules, PNAS's 0.5 pt rules and no bottom rule."""
    from prose import exporting
    t = {k: exporting.layout_for(k)["table"] for k in ("nature", "new_phytologist", "genetics", "pnas")}
    assert t["nature"]["rules"]["top"]["pt"] == pytest.approx(0.8, abs=0.05) and t["nature"]["rules"]["header"]["pt"] == pytest.approx(0.5, abs=0.05)
    assert t["new_phytologist"]["rules"]["bottom"]["pt"] == pytest.approx(0.8, abs=0.05)
    assert t["genetics"]["rules"]["top"]["pt"] < 0.7
    assert t["pnas"]["rules"]["bottom"] is None and t["pnas"]["rules"]["top"]["pt"] == pytest.approx(0.5, abs=0.05)
    assert all(not v["vertical"] for v in t.values())


def test_review_copy_tables_take_the_review_copy_s_row_spacing(ws, tmp_path):
    from prose import exporting
    e = exporting.word_layout_of({"journal": "nature"}, "nature")
    z = export(ws, tmp_path, "nature", submission=True)
    (tbl,) = tables(z)
    row = e["submission"]["table"]["row_pt"]
    assert f'w:line="{int(round(row * 20))}" w:lineRule="atLeast"' in tbl


def test_a_table_caption_the_class_prints_below_goes_under_the_table(ws, tmp_path):
    import copy
    import shutil

    from prose import exporting
    export(ws, tmp_path, "nature", name="plain.docx")
    path = str(tmp_path / "below.docx")
    shutil.copyfile(str(tmp_path / "plain.docx"), path)
    e = copy.deepcopy(exporting.layout_for("nature"))
    e["table"]["caption"] = "below"
    exporting.word_tables(path, e)
    body = zipfile.ZipFile(path).read("word/document.xml").decode()
    assert body.index("</w:tbl>") < body.index('<w:pStyle w:val="TableCaption"') < body.index("Chill hours from the weather station")


def test_a_two_row_header_has_its_rule_under_the_last_row_only(ws, tmp_path):
    """A header of two rows (merged cells): LaTeX's one rule under the header, not one per row."""
    from prose import exporting, pandoc_io
    md = ("+-------+---------------+\n| Block | Trees         |\n|       +-------+-------+\n|       | Sick  | Well  |\n"
          "+=======+=======+=======+\n| North | 10    | 3     |\n+-------+-------+-------+\n\n: Trees per block.\n")
    exporting.export_docx(ws, pandoc_io.md_to_json(md), {"journal": "nature"}, [], str(tmp_path / "two.docx"), place_figures=False)
    (tbl,) = tables(zipfile.ZipFile(str(tmp_path / "two.docx")))
    heads = re.findall(r"<w:tr\b[^>]*>(?:(?!</w:tr>).)*<w:tblHeader(?:(?!</w:tr>).)*</w:tr>", tbl, re.S)
    assert len(heads) == 2
    assert all('<w:tcBorders><w:bottom w:val="nil"/>' in c for c in re.findall(r"<w:tc>.*?</w:tc>", heads[0], re.S))
    assert all('<w:tcBorders><w:bottom w:val="single"' in c for c in re.findall(r"<w:tc>.*?</w:tc>", heads[1], re.S))


def test_measuring_tool_tokens():
    tool = TOOL
    year = datetime.date.today().year
    assert tool._tokens(f"GENETICS, {year}, pp. 1–4", 1, 4) == "GENETICS, {year}, pp. {page}–{pages}"
    assert tool._tokens("1of 4", 1, 4) == "{page}of {pages}"
    assert tool._tokens(f"PNAS November 16, {year} Vol. XXX", 3, 9) == "PNAS {date} Vol. XXX"
    assert tool._tokens("e2412", 2, 9) == "e2412"


def test_heading_paragraphs_keep_their_heading_styles_for_the_navigation_pane(ws, tmp_path):
    z = export(ws, tmp_path, "pnas")
    styles = [s for s, t in paragraphs(z) if t in (TOOL.H2, TOOL.H3)]
    assert styles == ["Heading2", "Heading3"]
    assert os.path.exists(str(tmp_path / "out.docx"))


# ---------------------------------------------------------------------------------------------
# 4. A table's label, separator and title alike on the pages, in the PDF, in LaTeX and in Word

def journals_with_latex():
    from prose import journals
    return [k for k in journals.SETUP] + ["general", "biorxiv_monroe"]


def titled_table_doc():
    """The sample without figures, its table's caption marked as a title (as the editor marks it)."""
    doc = TOOL.sample_manuscript()
    doc["blocks"] = [b for b in doc["blocks"] if b["t"] != "Figure"]

    def wrap(node):
        if isinstance(node, dict):
            if node.get("t") == "Table":
                cap = node["c"][1][1][0]
                cap["c"] = [{"t": "Span", "c": [["", ["prose-legend-title"], []], cap["c"]]}]
            for v in node.values():
                wrap(v)
        elif isinstance(node, list):
            for v in node:
                wrap(v)
    wrap(doc["blocks"])
    return doc


def marked(text_bold):
    """[(char, bold)] as text with ** round its bold stretches, spaces outside them, single-spaced."""
    out, bold = "", False
    for ch, b in text_bold:
        b = bold if ch.isspace() else b
        if b != bold:
            out += "**"
            bold = b
        out += " " if ch.isspace() else ch
    out += "**" if bold else ""
    out = re.sub(r" +", " ", out)
    out = re.sub(r"\*\* \*\*", " ", out)
    return re.sub(r" \*\*(?=\s|$)", "** ", out).replace("****", "").strip()


def pdf_table_caption(pdf):
    pages, _, _ = TOOL.read_chars(pdf)
    for chars in pages:
        text = "".join(c.ch for c in chars)
        i = text.find("Orchards and their winter chilling.")
        if i < 0:
            continue
        j = text.rfind("Table", 0, i)
        return marked([(c.ch, TOOL._is_bold(c.font or "", [c])) for c in chars[j:i + len("Orchards and their winter chilling.")]])
    return None


def docx_table_caption(path):
    xml = zipfile.ZipFile(path).read("word/document.xml").decode()
    p = re.search(r'<w:p\b(?:(?!</w:p>).)*?w:val="TableCaption"(?:(?!</w:p>).)*</w:p>', xml, re.S).group(0)
    pairs = []
    for r in re.findall(r"<w:r\b[^>]*>(.*?)</w:r>", p, re.S):
        b = bool(re.search(r"<w:b\s*/>", r))
        pairs += [(ch, b) for ch in "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", r))]
    return marked(pairs)


@pytest.mark.parametrize("key", journals_with_latex())
def test_table_label_alike_on_the_pages_in_pdf_latex_and_word(ws, tmp_path, key):
    """"Table 1." / "Table 1 |" / "Table 1" in bold, then the title (bold where the journal's legend
    titles are), as prose/journals.py LEGENDS says: the pages and the PDF (both prose's Typst), the
    journal's LaTeX (its class's caption made to follow LEGENDS) and Word."""
    from prose import exporting, journals, templatefiles
    from prose.tools import tool
    j = journals.journal(key)
    legend = j["legends"]["table"]   # (a table's own label, measured in the journal's typeset articles)
    title = "Orchards and their winter chilling."
    want = marked([(ch, True) for ch in f"Table 1{legend['sep']}"] + [(" ", False)] + [(ch, legend["title"]["bold"]) for ch in title])
    doc = titled_table_doc()
    settings = {"journal": key, "cites": True}
    # Word
    exporting.export_docx(ws, doc, settings, TOOL.REFERENCES, str(tmp_path / "t.docx"), place_figures=False)
    assert docx_table_caption(str(tmp_path / "t.docx")) == want, ("word", key)
    # The pages and the PDF
    exporting.export_pdf(ws, doc, settings, TOOL.REFERENCES, str(tmp_path / "t.pdf"))
    assert pdf_table_caption(str(tmp_path / "t.pdf")) == want, ("pdf", key)
    # (the pages' own label on screen ends with the same separator: editor/src/legends.js legendEnd)
    assert journals.legend_style(key, j["label"], j["bar"], None)["table"]["sep"] == legend["sep"] or key not in journals.LEGENDS
    # LaTeX, compiled
    if not tool("tectonic"):
        pytest.skip("Tectonic isn't installed")
    if templatefiles.status(key)["missing"]:
        pytest.skip(f"{key}'s publisher files aren't installed here")
    zpath = str(tmp_path / "t.zip")
    res = exporting.export_latex(ws, doc, settings, TOOL.REFERENCES, zpath)
    assert res["pdf"], res.get("log", "")[-800:]
    with zipfile.ZipFile(zpath) as z:
        name = next(n for n in z.namelist() if n.endswith("manuscript.pdf"))
        (tmp_path / "latex.pdf").write_bytes(z.read(name))
    assert pdf_table_caption(str(tmp_path / "latex.pdf")) == want, ("latex", key)


# ---------------------------------------------------------------------------------------------
# 5. Space above and below a displayed equation

def equation_paragraph(z):
    body = z.read("word/document.xml").decode("utf-8")
    return next(p for p in re.findall(r"<w:p\b[^>]*>(?:(?!</w:p>).)*</w:p>", body, re.S) if "<m:oMath" in p)


@pytest.mark.parametrize("key", laid_out())
def test_displayed_equations_have_the_class_s_space_above_and_below(ws, tmp_path, key):
    """Measured from the class (its \\abovedisplayskip and kin, and the space it prints around the
    sample's equation): Word's Spacing Before and After on the equation's paragraph; the number stays
    on its line, and the equation reads back as a displayed equation."""
    from prose import exporting, pandoc_io
    e = exporting.layout_for(key)
    d = e["display"]
    assert d["above_pt"] > 0 and d["below_pt"] > 0 and "printed_above_pt" in d and "printed_below_pt" in d, key
    z = export(ws, tmp_path, key, name="eq.docx")
    p = equation_paragraph(z)
    above, below = exporting.display_space_for(e)
    assert f'w:before="{int(round(above * 20))}" w:after="{int(round(below * 20))}"' in p, key
    assert '<w:tab w:val="right"' in p and "(1)</w:t>" in p
    pd = pandoc_io.docx_to_json(str(tmp_path / "eq.docx"), str(tmp_path / "media"))
    assert '"DisplayMath"' in json.dumps(pd["blocks"])


def test_review_copy_takes_the_review_copy_s_display_space(ws, tmp_path):
    from prose import exporting
    e = exporting.layout_for("nature")
    above, below = exporting.display_space_for(e, submission=True)
    assert (above, below) == (e["submission"]["display"]["printed_above_pt"], e["submission"]["display"]["printed_below_pt"])
    p = equation_paragraph(export(ws, tmp_path, "nature", submission=True))
    assert f'w:before="{int(round(above * 20))}"' in p
