"""A UC Davis dissertation: the title page from the dissertation's details, the copyright page,
the dedication on its own page, the contents lists, the abstract after them, the chapters numbered
from page 1 with figures by chapter (Figure 1.1) and each chapter's own reference list numbered from
1; an accessible (PDF/UA-1) PDF when figures have alt text; LaTeX with the ucdavisthesis class
(compiled); Word with its title page."""
import io
import json
import os
import re
import subprocess
import sys
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NODE = os.path.join(os.path.dirname(sys.executable), "node")
KEY = "ucdavis_dissertation"

DOC = """---
title: "Leaf Area Syndrome in Sunflower"
abstract: |
  We studied a disease of sunflower seedlots.
thesis:
  name: "Test Student"
  degrees: ["B.S. (University of Somewhere) 2019"]
  major: "Plant Biology"
  year: "2027"
  month: "June"
  committee:
    - name: "Chair Person"
      chair: true
    - name: "Member One"
    - name: "Member Two"
---

# Dedication {.unnumbered}

To my family.

::: {.toc kind="contents"}
:::

::: {.toc kind="figures"}
:::

::: {.toc kind="tables"}
:::

# Acknowledgments {.unnumbered}

Thanks to the lab.

# Introduction

Sunflower seedlots fail [@jones2019; @smith2020], as @fig-a shows.

![A test figure.](assets/0123abcd.pdf){#fig-a page="1" width="60mm" alt="A grey box standing for a figure."}

# A Second Study

Again [@smith2020].

# Conclusions

Done.
"""

REFS = [{"id": "smith2020", "type": "article-journal", "title": "Leaves of sunflower trees", "author": [{"family": "Smith", "given": "A"}],
         "issued": {"date-parts": [[2020]]}, "container-title": "J"},
        {"id": "jones2019", "type": "book", "title": "Roots of sunflower trees", "author": [{"family": "Jones", "given": "B"}],
         "issued": {"date-parts": [[2019]]}, "publisher": "P"}]


@pytest.fixture()
def ws(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.workspace
    importlib.reload(prose.workspace)
    w = prose.workspace.Workspace()
    import typst
    src = tmp_path / "fig.typ"
    src.write_text('#set page(width: 60mm, height: 40mm, margin: 0pt)\n#rect(width: 100%, height: 100%, fill: luma(220))[A]')
    (tmp_path / "fig.pdf").write_bytes(typst.compile(str(src), format="pdf"))
    import shutil
    shutil.copyfile(tmp_path / "fig.pdf", os.path.join(w.assets, "0123abcd.pdf"))
    yield w
    w.close()


def editor_json():
    """The dissertation as the editor has it (its conversion both ways)."""
    from prose import pandoc_io
    pd = pandoc_io.md_to_json(DOC)
    out = subprocess.run([NODE, os.path.join(ROOT, "editor", "tools", "render-json.mjs")], input=json.dumps(pd),
                         capture_output=True, text=True, encoding="utf-8", check=True).stdout
    return json.loads(out)["pandoc"]


def pdf_pages(pdf: bytes) -> list[str]:
    import pypdfium2 as pdfium
    d = pdfium.PdfDocument(io.BytesIO(pdf))
    return [d[i].get_textpage().get_text_range().replace("\r\n", "\n") for i in range(len(d))]


def test_listed_as_a_dissertation():
    from prose import journals
    j = journals.public()[KEY]
    assert j["name"] == "UC Davis Dissertation (PhD)" and j["thesis"] and j["numbered_headings"] and j["starter"]
    assert j["page"]["margin_mm"]["left"] == 25.4 and j["paper"] == "letter"


def test_the_pages(ws):
    import typst

    from prose.render import Renderer
    pd = editor_json()
    r = Renderer(ws)
    res = r.render(pd, [], {"journal": KEY, "cites": True}, REFS)
    assert "error" not in res, res.get("error")
    pdf = typst.compile(os.path.join(ws.dir, "main.typ") if os.path.exists(os.path.join(ws.dir, "main.typ")) else r.main, root=ws.dir, format="pdf")
    pages = pdf_pages(pdf)
    title = pages[0]
    for words in ("Leaf Area Syndrome in Sunflower", "TEST STUDENT\nDISSERTATION",
                  "Submitted in partial satisfaction of the requirements for the degree of", "DOCTOR OF PHILOSOPHY", "in the",
                  "Plant Biology", "OFFICE OF GRADUATE STUDIES", "UNIVERSITY OF CALIFORNIA", "DAVIS",
                  "Chair Person, Chair", "Member One", "Committee in Charge", "2027"):
        assert words in title, words
    # (Graduate Studies' sample title page, 2026-11-16: "Do NOT include previous degrees")
    assert "B.S." not in title
    assert title.strip().endswith("i")
    assert "Copyright © 2027 by" in pages[1] and not re.search(r"\n[ivx]+\s*$", pages[1].strip()), "the copyright page: no number"
    assert pages[2].strip().startswith("To my family.") and pages[2].strip().endswith("ii")
    order = [next(i for i, p in enumerate(pages) if p.lstrip().startswith(h)) for h in ("Contents", "List of Figures", "Abstract", "Acknowledgments")]
    assert order == sorted(order), order
    # The lists are in the contents, as the class has them; the List of Tables, with nothing in it, is left out
    contents = pages[order[0]]
    for entry in ("List of Figures", "Abstract", "Acknowledgments", "Introduction"):
        assert entry in contents, entry
    assert "List of Tables" not in "\n".join(pages)
    chapter1 = next(i for i, p in enumerate(pages) if "Chapter 1" in p and "Introduction" in p)
    assert pages[chapter1].strip().endswith("1") and not pages[chapter1].strip().endswith("11")
    assert "Leaf Area Syndrome in Sunflower" in pages[order[2]], "the title above the abstract"
    text = "\n".join(pages)
    assert "Figure 1.1" in text and "Fig. 1 " not in text
    # Each chapter's own references, numbered from 1: Smith is 2 in chapter 1, 1 in chapter 2
    ch1 = text[text.index("Chapter 1"):text.index("Chapter 2")]
    ch2 = text[text.index("Chapter 2"):text.index("Chapter 3")]
    assert "References" in ch1 and "References" in ch2
    assert re.search(r"1\.\s*Jones", ch1) and re.search(r"2\.\s*Smith", ch1)
    assert re.search(r"1\.\s*Smith", ch2) and "Jones" not in ch2


def test_accessible_pdf(ws, tmp_path):
    from prose import exporting
    out = str(tmp_path / "thesis.pdf")
    note = exporting.export_pdf(ws, editor_json(), {"journal": KEY, "cites": True}, REFS, out)
    assert os.path.getsize(out) > 1000
    assert note and note.get("accessible") is True, note
    # Without alt text: still a tagged PDF, with what's missing said
    pd = editor_json()
    raw = json.dumps(pd).replace('"A grey box standing for a figure."', '""')
    note2 = exporting.export_pdf(ws, json.loads(raw), {"journal": KEY, "cites": True}, REFS, str(tmp_path / "b.pdf"))
    assert note2 and note2.get("accessible") is False and "alt text" in note2.get("reason", ""), note2


def test_latex_with_the_ucdavis_class(ws, tmp_path):
    from prose import exporting
    out = tmp_path / "thesis.zip"
    result = exporting.export_latex(ws, editor_json(), {"journal": KEY, "cites": True}, REFS, str(out))
    tex = zipfile.ZipFile(out).read("manuscript/manuscript.tex").decode()
    assert "\\documentclass[12pt,notableslist]{ucdavisthesis}" in tex, "the class's List of Tables only with tables"
    assert "\\committee{Chair Person}{Member One}{Member Two}{}{}" in tex
    assert "\\author{Test Student}" in tex and "\\officialmajor{Plant Biology}" in tex and "\\degreeyear{2027}" in tex
    assert "\\dedication{To my family.}" in " ".join(tex.split())
    assert "Thanks to the lab." in tex[:tex.index("\\begin{document}")], "the acknowledgments go to the class"
    body = tex[tex.index("\\begin{document}"):]
    assert "\\makeintropages" in body and "\\tableofcontents" not in body and "\\chapter{Introduction}" in body
    assert body.count("References") >= 2
    assert result["pdf"], result["log"][-1500:]
    # (the title page as Graduate Studies' sample: capitals, no earlier degrees; 2026-11-16)
    with zipfile.ZipFile(out) as z:
        name = next(n for n in z.namelist() if n.endswith("manuscript.pdf"))
        title = pdf_pages(z.read(name))[0]
    for words in ("TEST STUDENT", "DISSERTATION", "DOCTOR OF PHILOSOPHY", "OFFICE OF GRADUATE STUDIES", "UNIVERSITY OF CALIFORNIA",
                  "DAVIS", "Plant Biology", "Chair Person, Chair", "Committee in Charge"):
        assert words in title, (words, title)
    assert "B.S." not in title


def test_word_with_its_title_page(ws, tmp_path):
    from prose import exporting
    out = str(tmp_path / "thesis.docx")
    exporting.export_docx(ws, editor_json(), {"journal": KEY, "cites": True}, REFS, out)
    xml = zipfile.ZipFile(out).read("word/document.xml").decode()
    texts = re.findall(r"<w:t[^>]*>([^<]*)</w:t>", xml)
    for words in ("TEST STUDENT", "DISSERTATION", "OFFICE OF GRADUATE STUDIES", "Chair Person, Chair", "Committee in Charge",
                  "Copyright © 2027 by"):
        assert words in texts, words
    assert not any("B.S." in t for t in texts[:texts.index("Committee in Charge")]), "no earlier degrees on the title page"
    assert texts.index("Committee in Charge") < texts.index("Abstract") < texts.index("Thanks to the lab.")
    assert "Figure 1.1." in "".join(texts) or "Figure 1.1" in "".join(texts)
    # The List of Figures in the contents (an outline level for Word's TOC field) and in its filled-in
    # entries with the abstract; no List of Tables, with nothing in it
    assert re.search(r'<w:pStyle w:val="TOCHeading"/><w:outlineLvl w:val="0"/></w:pPr><w:r><w:t>List of Figures<', xml)
    toc = texts[texts.index("Contents"):texts.index("Thanks to the lab.")]
    assert toc.index("List of Figures") < toc.index("Abstract") < toc.index("Acknowledgments"), toc
    assert "List of Tables" not in texts
    # The title once on the first page (not pandoc's title above the title page too); the dedication
    # on its own page, centred, without its heading; the styles' run properties as Word wants them
    assert 'w:val="Title"' not in xml and texts[0] == "Leaf Area Syndrome in Sunflower"
    assert "Dedication" not in texts
    assert re.search(r'<w:pStyle w:val="Dedication"\s*/>(?:(?!</w:p>).)*To my family\.', xml, re.S)
    styles = zipfile.ZipFile(out).read("word/styles.xml").decode()
    heading1 = re.search(r'<w:style\b[^>]*w:styleId="Heading1"[^>]*>.*?</w:style>', styles, re.S).group(0)
    assert re.search(r'<w:color w:val="000000"\s*/>', heading1) and '<w:sz w:val="36"/>' in heading1 and heading1.count("<w:sz ") == 1
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from test_journals import assert_run_props_in_order
    assert_run_props_in_order(styles)


def test_chapter_from_paper(ws):
    """A chapter from a paper (Div.paper-chapter in the .prose file): a chapter like any other on the
    pages, numbered (Chapter 2, Figure 2.1), its references listed at its end."""
    import typst

    from prose import pandoc_io
    from prose.render import Renderer
    chapter = """::: {.paper-chapter link="{}"}
# A Paper as a Chapter {#sec-ch-k1}

*This chapter was published as: Dawes M. A paper. Nature.*

## Results

Again [@smith2020], see @fig-b-k1.

![Its figure.](assets/0123abcd.pdf){#fig-b-k1 page="1" width="60mm" alt="A grey box."}
:::
"""
    md = DOC.replace("# A Second Study\n\nAgain [@smith2020].\n", chapter)
    assert md != DOC
    pd = pandoc_io.md_to_json(md)
    out = subprocess.run([NODE, os.path.join(ROOT, "editor", "tools", "render-json.mjs")], input=json.dumps(pd),
                         capture_output=True, text=True, encoding="utf-8", check=True).stdout
    pd = json.loads(out)["pandoc"]
    assert any(b["t"] == "Div" and "paper-chapter" in b["c"][0][1] for b in pd["blocks"]), "kept as a chapter from a paper"
    r = Renderer(ws)
    res = r.render(pd, [], {"journal": KEY, "cites": True}, REFS)
    assert "error" not in res, res.get("error")
    pdf = typst.compile(os.path.join(ws.dir, "main.typ") if os.path.exists(os.path.join(ws.dir, "main.typ")) else r.main, root=ws.dir, format="pdf")
    text = "\n".join(pdf_pages(pdf))
    ch2 = text[text.index("Chapter 2"):text.index("Chapter 3")]
    assert "A Paper as a Chapter" in ch2 and "This chapter was published as" in ch2
    assert "Figure 2.1" in ch2 and re.search(r"1\.\s*Smith", ch2) and "References" in ch2
