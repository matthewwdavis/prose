"""The Submission Package: the files a journal's submission system asks for, in a folder. A first
submission's manuscript with its figures in it (Word: lines numbered, double-spaced); a revision's
figures as files of their own (vector PDFs cut to what shows, or TIFFs at 600 dpi) with their
legends after the references; a revision's marked-up copy; a blinded manuscript and its title page."""
import json
import os
import re
import subprocess
import sys
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NODE = os.path.join(os.path.dirname(sys.executable), "node")

DOC = """---
title: "Leaf area"
---

# Results

Trees die [@smith2020], as @fig-one shows; @fig-two too.

![The first figure.](assets/11111111.pdf){#fig-one page="1" width="60mm" height="40mm" crop-bottom="10mm"}

![The second figure.](assets/22222222.png){#fig-two width="40mm" height="20mm"}

# References
"""
REFS = [{"id": "smith2020", "type": "article-journal", "title": "Leaves of sunflower trees", "author": [{"family": "Smith", "given": "A"}],
         "issued": {"date-parts": [[2020]]}, "container-title": "J"}]


@pytest.fixture()
def ws(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.workspace
    importlib.reload(prose.workspace)
    import typst
    from PIL import Image
    w = prose.workspace.Workspace()
    src = tmp_path / "f.typ"
    src.write_text('#set page(width: 60mm, height: 40mm, margin: 0pt)\n#rect(width: 100%, height: 100%, fill: luma(220))[#align(center + horizon)[Figure text]]')
    open(os.path.join(w.assets, "11111111.pdf"), "wb").write(typst.compile(str(src), format="pdf"))
    Image.new("RGB", (472, 236), (90, 140, 200)).save(os.path.join(w.assets, "22222222.png"), dpi=(300, 300))
    yield w
    w.close()


def editor_json(md=DOC):
    from prose import pandoc_io
    pd = pandoc_io.md_to_json(md)
    out = subprocess.run([NODE, os.path.join(ROOT, "editor", "tools", "render-json.mjs")], input=json.dumps(pd),
                         capture_output=True, text=True, encoding="utf-8", check=True).stdout
    return json.loads(out)["pandoc"]


def plan(**kw):
    return {"stage": "first", "formats": ["pdf", "docx"], "review_copy": True, "figures": "embedded", "figure_format": "pdf",
            "dpi": 600, "naming": "Fig{n}", "tables": "text", "journal": "Nature", **kw}


def word_xml(path):
    z = zipfile.ZipFile(path)
    return z.read("word/document.xml").decode(), z.read("word/styles.xml").decode()


def test_first_submission(ws, tmp_path):
    from prose import exporting
    folder = str(tmp_path / "Leaf area – Nature submission (first submission)")
    res = exporting.submission_package(ws, {"clean": editor_json()}, {"journal": "nature", "cites": True}, REFS, folder,
                                       plan(checks=["Warning: Figure 2 has no alt text"]))
    assert res["files"] == ["Manuscript.pdf", "Manuscript.docx", "Read me.txt"]
    doc, styles = word_xml(os.path.join(folder, "Manuscript.docx"))
    assert '<w:lnNumType w:countBy="1" w:restart="continuous"/>' in doc, "lines numbered"
    normal = re.search(r'<w:style\b[^>]*w:styleId="Normal"[^>]*>.*?</w:style>', styles, re.S).group(0)
    # (double-spaced: as Nature's class spaces its review copy, the journal file's word.layout)
    line = exporting.word_layout_of({"journal": "nature"}, "nature")["submission"]["line_pt"]
    assert f'w:line="{int(round(line * 20))}"' in normal and line >= 1.6 * exporting.word_layout_of({"journal": "nature"}, "nature")["body"]["size"], "double-spaced"
    assert doc.count("<w:drawing") == 2, "the figures in it"
    readme = open(os.path.join(folder, "Read me.txt"), encoding="utf-8").read()
    assert "Nature first submission" in readme and "Manuscript.pdf: the manuscript, its figures in it, lines numbered and double-spaced" in readme
    assert "Check for Submission still finds these" in readme and "- Warning: Figure 2 has no alt text" in readme


def test_revision_figures_as_files(ws, tmp_path):
    import pypdfium2 as pdfium
    from PIL import Image

    from prose import exporting
    folder = str(tmp_path / "rev")
    res = exporting.submission_package(ws, {"clean": editor_json()}, {"journal": "nature", "cites": True}, REFS, folder,
                                       plan(stage="revision", formats=["docx"], figures="separate"))
    assert res["files"] == ["Manuscript.docx", "Fig1.pdf", "Fig2.tif", "Read me.txt"]
    # A vector figure cut to what shows (60 × 30 mm: 10 mm off its bottom), its text still text
    d = pdfium.PdfDocument(os.path.join(folder, "Fig1.pdf"))
    w, h = (round(v * 25.4 / 72, 1) for v in d[0].get_size())
    assert (w, h) == (60.0, 30.0)
    assert "Figure text" in d[0].get_textpage().get_text_range()
    with Image.open(os.path.join(folder, "Fig2.tif")) as im:
        assert round(im.info["dpi"][0]) == 600
    # The manuscript: no pictures, the legends after the references
    doc, _ = word_xml(os.path.join(folder, "Manuscript.docx"))
    texts = "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", doc))
    assert "<w:drawing" not in doc
    assert texts.index("Smith") < texts.index("Figure legends") < texts.index("The first figure.")
    # TIFFs where a journal wants them
    res2 = exporting.submission_package(ws, {"clean": editor_json()}, {"journal": "plos_genetics", "cites": True}, REFS, str(tmp_path / "plos"),
                                        plan(stage="revision", formats=["docx"], figures="separate", figure_format="tif", naming="Fig{n}"))
    assert res2["files"][1:3] == ["Fig1.tif", "Fig2.tif"]


def test_marked_up_copy_and_blinded(ws, tmp_path):
    from prose import exporting
    marked = editor_json(DOC.replace("Trees die", "Trees [die]{.deletion author=\"A\" sid=\"1\"} [wither]{.insertion author=\"A\" sid=\"2\"}"))
    blinded = editor_json(DOC)
    title = editor_json('---\ntitle: "Leaf area"\n---\n\nAnn Lee, Example University\n\n# Acknowledgements\n\nThe lab.\n')
    folder = str(tmp_path / "b")
    res = exporting.submission_package(ws, {"clean": editor_json(), "marked": marked, "blinded": blinded, "title_page": title},
                                       {"journal": "heredity", "cites": True}, REFS, folder, plan(stage="revision", formats=["docx"]))
    assert res["files"] == ["Manuscript.docx", "Manuscript (tracked changes).docx", "Title page.docx", "Read me.txt"]
    doc, _ = word_xml(os.path.join(folder, "Manuscript (tracked changes).docx"))
    assert "<w:ins " in doc and "<w:del " in doc
    tp, _ = word_xml(os.path.join(folder, "Title page.docx"))
    assert "Ann Lee" in tp
    readme = open(os.path.join(folder, "Read me.txt"), encoding="utf-8").read()
    assert "without the authors (double-anonymised review)" in readme


def test_both_in_it_and_as_files_and_names(ws, tmp_path):
    """Horticulture Research: each figure in the manuscript and as a file of its own; Genome Research's
    Smith_Fig1 names; a figure file over the journal's size limit noted; what else to upload."""
    from prose import exporting
    folder = str(tmp_path / "hr")
    res = exporting.submission_package(ws, {"clean": editor_json()}, {"journal": "horticulture_research", "cites": True}, REFS, folder,
                                       plan(formats=["docx"], figures="both", naming="{surname}_Fig{n}", surname="van Lee",
                                            max_mb=0.000001, also=["the graphical abstract"], journal="Horticulture Research"))
    assert res["files"] == ["Manuscript.docx", "vanLee_Fig1.pdf", "vanLee_Fig2.tif", "Read me.txt"]
    doc, _ = word_xml(os.path.join(folder, "Manuscript.docx"))
    assert doc.count("<w:drawing") == 2, "the figures in it too"
    assert any("vanLee_Fig1.pdf is" in n and "MB limit" in n for n in res["notes"])
    readme = open(os.path.join(folder, "Read me.txt"), encoding="utf-8").read()
    assert "Horticulture Research also asks for these, which prose doesn’t make:\n- the graphical abstract" in readme
    assert "To look at:" in readme


def test_pdf_keeps_its_figures(ws, tmp_path):
    """MBE's revision: the Word file without its figures, the PDF with them, the TIFFs beside."""
    import pypdfium2 as pdfium

    from prose import exporting
    folder = str(tmp_path / "mbe")
    res = exporting.submission_package(ws, {"clean": editor_json()}, {"journal": "mbe", "cites": True}, REFS, folder,
                                       plan(stage="revision", formats=["docx", "pdf"], figures="separate", figure_format="tif",
                                            pdf_embedded=True, journal="Molecular Biology and Evolution", **{"from": "unconfirmed"}))
    assert res["files"] == ["Manuscript.docx", "Manuscript.pdf", "Fig1.tif", "Fig2.tif", "Read me.txt"]
    doc, _ = word_xml(os.path.join(folder, "Manuscript.docx"))
    assert "<w:drawing" not in doc
    text = "".join(p.get_textpage().get_text_range() for p in pdfium.PdfDocument(os.path.join(folder, "Manuscript.pdf")))
    assert "Figure text" in text, "the PDF has its figures in"
    assert any("couldn’t be read directly" in n for n in res["notes"])


def test_figures_in_parts_the_journal_leaves_out_are_not_files():
    from prose import exporting
    img = lambda src: {"t": "Figure", "c": [["", [], []], [None, []], [{"t": "Plain", "c": [{"t": "Image", "c": [["", [], []], [], [src, ""]]}]}]]}
    head = lambda level, text, classes=(): {"t": "Header", "c": [level, ["", list(classes), []], [{"t": "Str", "c": text}]]}
    doc = {"blocks": [head(1, "Graphical abstract", ["prose-unused"]), img("assets/ga.png"), head(2, "Sub"), img("assets/ga2.png"),
                      head(1, "Results"), img("assets/one.pdf"), img("https://example.org/x.png")]}
    assert [i["c"][2][0] for i in exporting._figures_in_use(doc)] == ["assets/one.pdf"]


def test_alt_text_under_each_legend(ws, tmp_path):
    """Horticulture Research asks for each figure's alt text under its legend: in Word and on its pages."""
    from prose import exporting, pandoc_io
    doc = editor_json(DOC.replace('{#fig-one page="1"', '{#fig-one alt="A grey box with a label" page="1"'))
    path = str(tmp_path / "hr.docx")
    exporting.export_docx(ws, doc, {"journal": "horticulture_research", "cites": True}, REFS, path)
    xml, _ = word_xml(path)
    texts = "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", xml))
    assert "The first figure.Alt text: A grey box with a label" in texts.replace(" ", " ")
    typ = pandoc_io.json_to_typst(doc, "horticulture_research", {})
    assert "Alt text:" in typ and "A grey box with a label" in typ
    exporting.export_docx(ws, doc, {"journal": "nature", "cites": True}, REFS, str(tmp_path / "n.docx"))
    assert "Alt text" not in word_xml(str(tmp_path / "n.docx"))[0], "only where the journal asks"
