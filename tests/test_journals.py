"""Every journal's template: the sample paper typesets in each one (Typst), and Word export gives
changed fonts and the document's style fonts as Word styles."""
import json
import os
import re
import subprocess
import sys
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SAMPLE = os.path.join(ROOT, "editor", "tests", "fixtures", "sample.md")
NODE = os.path.join(os.path.dirname(sys.executable), "node")


@pytest.fixture()
def ws(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.workspace
    importlib.reload(prose.workspace)
    import typst
    w = prose.workspace.Workspace()
    src = tmp_path / "fig.typ"
    src.write_text('#set page(width: 180mm, height: 120mm, margin: 0pt)\n#rect(width: 100%, height: 100%, fill: luma(220))')
    open(os.path.join(w.assets, "0123abcd.pdf"), "wb").write(typst.compile(str(src), format="pdf"))
    yield w
    w.close()


def editor_json():
    from prose import pandoc_io
    pd = pandoc_io.md_to_json(open(SAMPLE).read())
    out = subprocess.run([NODE, os.path.join(ROOT, "editor", "tools", "render-json.mjs")], input=json.dumps(pd),
                         capture_output=True, text=True, encoding="utf-8", check=True).stdout
    return json.loads(out)


def test_mosaic_journals_all_present():
    from prose import journals
    names = {j["name"] for j in journals.JOURNALS.values()} | {journals.mosaic_name(k) for k in journals.JOURNALS}
    assert set(journals.MOSAIC) <= names, "every mosaic journal has a template (bioRxiv: the in-house template, which names it)"
    for key, j in journals.JOURNALS.items():
        assert os.path.exists(j["csl"]), f"{key} has a reference style"


def with_alt_text(node):
    """The document with alt text on every picture (as figure ▸ add alt text gives it)."""
    if isinstance(node, dict):
        if node.get("t") == "Image":
            kv = node["c"][0][2]
            node["c"][0][2] = [p for p in kv if p[0] != "alt"] + [["alt", "A grey box standing for a figure."]]
        for v in node.values():
            with_alt_text(v)
    elif isinstance(node, list):
        for v in node:
            with_alt_text(v)
    return node


@pytest.mark.parametrize("key", sorted(__import__("prose.journals", fromlist=["JOURNALS"]).JOURNALS))
def test_every_journal_typesets(ws, key):
    from prose.render import Renderer
    data = editor_json()
    with_alt_text(data["pandoc"])
    assert '"alt"' in json.dumps(data["pandoc"]), "the sample has a picture"
    refs = [{"id": "smith2020", "type": "article-journal", "title": "A made-up paper", "author": [{"family": "Smith", "given": "A."}],
             "issued": {"date-parts": [[2020]]}, "container-title": "Journal of Examples"}]
    res = Renderer(ws).render(data["pandoc"], data["blocks"], {"journal": key, "cites": True, "styles": {"h1": {"font": "Arial"}}}, refs)
    assert "error" not in res, res.get("error")
    assert len(res["pages"]) >= 3


def test_word_fonts(ws, tmp_path):
    from prose import exporting
    from prose.render import Renderer
    data = editor_json()
    ws.renderer = Renderer(ws)
    out = tmp_path / "fonts.docx"
    exporting.export_docx(ws, data["pandoc"], {"journal": "pnas", "styles": {"normal": {"size": 11}}}, [], str(out))
    styles = zipfile.ZipFile(out).read("word/styles.xml").decode()
    doc = zipfile.ZipFile(out).read("word/document.xml").decode()
    arial = re.search(r'<w:style\b[^>]*>(?:(?!</w:style>).)*?<w:name w:val="Prose font: Arial" ?/>(?:(?!</w:style>).)*</w:style>', styles, re.S)
    assert arial and 'w:ascii="Arial"' in arial.group(0), "text in Arial has an Arial run style"
    size14 = re.search(r'<w:name w:val="Prose size: 14pt" ?/>(?:(?!</w:style>).)*', styles, re.S)
    assert size14 and '<w:sz w:val="28"/>' in size14.group(0), "text at 14 pt has a 14 pt run style"
    normal = re.search(r'<w:style\b[^>]*w:styleId="Normal"[^>]*>.*?</w:style>', styles, re.S).group(0)
    font = exporting.layout_for("pnas")["body"]["font"]   # (the journal's printed font: the journal file's word.layout)
    assert f'w:ascii="{font}"' in normal and '<w:sz w:val="22"/>' in normal, "Normal is the journal's font at the document's 11 pt"
    assert "Prose" in doc and "w:rStyle" in doc
    assert_run_props_in_order(styles)
    assert "Fig. 1." in doc, "PNAS captions read Fig. 1."


def assert_run_props_in_order(styles: str) -> None:
    """Each style's run properties in Word's order, none twice (else Word calls the file damaged)."""
    from prose.exporting import RUN_PROPS_ORDER as order
    for st in re.findall(r"<w:style\b.*?</w:style>", styles, re.S):
        rpr = re.search(r"<w:rPr>(.*?)</w:rPr>", st, re.S)
        names = [n for n in (re.findall(r"<w:(\w+)", rpr.group(1)) if rpr else []) if n in order]
        sid = re.search(r'w:styleId="([^"]+)"', st).group(1)
        assert len(names) == len(set(names)) and names == sorted(names, key=order.index), (sid, names)


def test_every_journal_has_latex():
    """Every journal exports LaTeX; only Genome Research's template is provisional (made without
    its guidelines)."""
    from prose import journals
    assert all(journals.has_latex(k) for k in journals.JOURNALS)
    assert [k for k in journals.JOURNALS if journals.latex_provisional(k)] == ["genome_research"]
    assert journals.public()["genome_research"]["latex_provisional"] is True


def test_genome_research_latex_writes_out_its_references(ws, tmp_path):
    """Genome Research's provisional template has no BibTeX style: the citations and the reference
    list are written out in Cold Spring Harbor Laboratory Press's style, as on prose's pages."""
    from prose import exporting
    data = editor_json()
    refs = [{"id": "smith2020", "type": "article-journal", "title": "A made-up paper", "author": [{"family": "Smith", "given": "Alice"}],
             "issued": {"date-parts": [[2020]]}, "container-title": "Journal of Examples", "volume": "12", "page": "34-56"},
            {"id": "jones2019", "type": "book", "title": "A made-up book", "author": [{"family": "Jones", "given": "Bob"}],
             "issued": {"date-parts": [[2019]]}, "publisher": "Example Press"}]
    out = tmp_path / "gr.zip"
    result = exporting.export_latex(ws, data["pandoc"], {"journal": "genome_research", "cites": True}, refs, str(out))
    z = zipfile.ZipFile(out)
    tex = " ".join(z.read("manuscript/manuscript.tex").decode().split())   # pandoc wraps lines
    assert not re.search(r"\\cite[pt]\{|\\bibliography\{", tex)
    assert "(Smith 2020; Jones 2019)" in tex
    assert "Smith A. 2020." in tex and "Jones B. 2019." in tex
    assert tex.index("Jones B. 2019.") < tex.index("Smith A. 2020."), "alphabetical"
    assert "manuscript/references.bib" in z.namelist()
    assert result["pdf"], result["log"][-1500:]


def test_submission_rules_well_formed():
    """Every journal's Submission Package rules: what the package and its dialog understand."""
    from prose import journals
    assert set(journals.SUBMISSION) == set(journals.SETUP), "every journal has its submission rules"
    for key in journals.SETUP:
        r = journals.submission_rules(key)
        assert r["anonymised"] in ("required", "optional", "no"), key
        assert r.get("from", "confirmed") in ("confirmed", "unconfirmed"), key
        for stage in ("first", "revision"):
            s = r[stage]
            assert set(s["formats"]) <= set(s["accepts"]) <= {"pdf", "docx", "latex"}, (key, stage)
            assert s["figures"] in ("embedded", "separate", "both"), (key, stage)
            if s["figures"] != "embedded":
                assert s.get("figure_format", "pdf") in ("pdf", "tif"), (key, stage)
                assert s.get("naming", "Fig{n}").format(n=1, surname="Lee").endswith("1"), (key, stage)
            assert set(s) <= {"formats", "accepts", "figures", "figure_format", "dpi", "naming", "max_mb", "pdf_embedded",
                              "tables", "review_copy", "marked_up", "also"}, (key, stage)
    assert journals.submission_rules("plos_genetics")["revision"]["figure_format"] == "tif", "PLOS takes no PDF figures"
    assert journals.submission_rules("heredity")["anonymised"] == "required"
    assert journals.submission_rules("genome_biology")["revision"]["marked_up"] is False


def test_house_styles_well_formed():
    """Every journal's house style (journals.HOUSE_STYLE): only what housestyle.js knows, each with
    where it came from; and the conventions the journals print differently, different."""
    from prose import journals
    allowed = {"p", "etal", "unit_space", "range", "small", "thousands", "percent", "celsius", "latin", "units", "ordinal"}
    for key, st in journals.HOUSE_STYLE.items():
        assert key in journals.SETUP and set(st) <= allowed, key
        assert set(journals.HOUSE_FROM[key]) == set(st) and set(journals.HOUSE_FROM[key].values()) <= {"stated", "print"}, key
        assert set(st.get("p", {})) <= {"letter", "italic", "space", "zero"}, key
        assert st.get("small") in (None, "words", "numerals") and st.get("range") in (None, "–", " to "), key
        assert st.get("thousands", {}).get("sep", ",") in (",", " ", "") and st.get("thousands", {}).get("from", 4) in (4, 5), key
        assert set(st.get("units", {})) <= {"h", "s", "mL", "uL", "L"}, key
        assert st.get("ordinal") in (None, "super", "line"), key
    hs = journals.HOUSE_STYLE
    assert hs["cell"]["p"]["letter"] == "p" and hs["genetics"]["p"]["letter"] == "P"
    assert hs["cell"]["celsius"]["space"] is False and hs["nature"]["celsius"]["space"] is True
    assert hs["genetics"]["small"] == "numerals" and hs["new_phytologist"]["small"] == "words"
    assert hs["nature"]["units"]["mL"] == "ml" and hs["new_phytologist"]["thousands"]["sep"] == " "
    assert "science" not in hs, "two articles: too few to say"
    # (ordinals: on the line where print settles it; raised, Word's way, where it mixes them)
    assert hs["nature"]["ordinal"] == "line" and hs["genetics"]["ordinal"] == "line" and "ordinal" not in hs["cell"]
    assert "ordinal" not in hs["new_phytologist"] and "ordinal" not in hs["plos_genetics"]
    assert journals.public()["cell"]["house_style"] == hs["cell"]


def test_general_document_theme_look():
    """A General document's theme (Layout ▸ Theme) reaches the pages: its heading colour and title;
    a journal's template keeps its own look whatever the document says."""
    from prose import journals
    look = {"h1-color": "#1f4e8c", "title-align": "left", "title-bold": False}
    v = journals.typst_variables("general", False, {"h1": {"font": "Helvetica Neue"}}, look=look)
    assert v["h1-color"] == "#1f4e8c" and v["title-left"] and v["title-regular"] and v["h1-font"] == "Helvetica Neue"
    n = journals.typst_variables("nature", False, {}, look=look)
    assert not n.get("h1-color") and not n.get("title-left")


def test_the_journal_menu_groups_by_the_publisher_in_the_table_mosaic_shares():
    """The Journal menu's groups come from the shared table's "publisher", which mosaic groups its
    journal lists by too; in-house templates keep their own (house.json)."""
    from prose import journals
    for key, (name, *_rest) in journals.SETUP.items():
        assert journals.JOURNALS[key]["publisher"] == journals.MOSAIC[name]["publisher"], key
    pub = {k: j["publisher"] for k, j in journals.JOURNALS.items()}
    assert pub["nature"] == pub["heredity"] == "Springer Nature" and pub["genome_biology"] == "BMC (Springer Nature)"
    assert pub["biorxiv_house"] == journals.MOSAIC["bioRxiv"]["publisher"] == "In house"
    assert pub["ucdavis_dissertation"] == "Theses" and pub["cover_letter"] == "Letters" and pub["general"] == ""
