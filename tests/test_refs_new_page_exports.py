"""The reference list starts a new page in Word and in LaTeX too, as on the typeset pages
(test_refs_new_page.py), for every journal, General, a journal of your own and each chapter's list
in the dissertation.

Word: "page break before" on the References heading's paragraph (nothing else: no empty paragraph
with a break, no section break), none when nothing is cited; prose's estimate of Word's pages
(wordpages.py) puts the heading on a new page; the file read back into prose has no page break
and no tracked change from it.

LaTeX (compiled with Tectonic): the list on a page of its own start, no blank page, and one
References heading: with BibTeX, the class's list (under its own heading) where the document's
References heading was, the heading not printed twice (PNAS's list has none: the document's stays)."""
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
sys.path.insert(0, ROOT)

from prose import exporting, journals  # noqa: E402
from test_refs_new_page import KEYS, REFS, document, editor_json  # noqa: E402

HEADS = re.compile(r"(?im)^\s*\d*\s*(references( and notes)?|literature cited)\s*\d*\s*$")   # (line numbers either side)


@pytest.fixture()
def ws(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.workspace
    importlib.reload(prose.workspace)
    w = prose.workspace.Workspace()
    yield w
    w.close()


def paragraphs(xml: str) -> list[str]:
    return re.findall(r"<w:p\b[^>]*>.*?</w:p>", xml, flags=re.S)


def text(p: str) -> str:
    return "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", p))


def word(ws, tmp_path, md: str, key: str, refs=REFS) -> str:
    out = str(tmp_path / f"{key}.docx")
    exporting.export_docx(ws, editor_json(md)["pandoc"], {"journal": key, "cites": True}, refs, out)
    return out


@pytest.mark.parametrize("key", KEYS)
def test_word_heading_has_page_break_before(ws, tmp_path, key):
    path = word(ws, tmp_path, document("Short."), key)
    z = zipfile.ZipFile(path)
    xml = z.read("word/document.xml").decode("utf-8")
    ps = paragraphs(xml)
    # (a dissertation: the chapter's own list, under a Heading 2)
    style = "Heading2" if journals.journal(key).get("thesis") else r"Heading\d"
    head = [k for k, p in enumerate(ps) if text(p).strip() == "References" and re.search(rf'<w:pStyle w:val="{style}"', p)]
    assert len(head) == 1, f"{key}: {len(head)} References headings"
    k = head[0]
    pbb = "<w:pageBreakBefore/>"
    # (the heading's own "page break before"; a two-column template's end, which starts a page with a
    # small empty paragraph of its own (prose.lua set_columns), already has one just before it)
    own = pbb in ps[k]
    ends = pbb in ps[k - 1] and not text(ps[k - 1]) and (journals.journal(key).get("look") or {}).get("columns")
    assert own != bool(ends), f"{key}: own {own}, the end's {bool(ends)}"
    assert len([p for p in ps if pbb in p]) == 1, key
    assert "prosepagebreak" not in xml
    # (no other way of breaking: no page break run, no section break, just before it)
    assert '<w:br w:type="page"/>' not in ps[k - 1] and "<w:sectPr" not in ps[k - 1]
    # prose's estimate of Word's pages: the heading starts a new page
    from prose import wordpages
    items = {n: z.read(n) for n in z.namelist()}
    parts = {n: v for n, v in items.items() if n.startswith("word/") and n != "word/document.xml" and n.endswith((".xml", ".rels"))}
    els, *_ = wordpages.body_elements(xml)
    d = wordpages.Doc(xml, parts)
    r = wordpages.Pages(d).layout()
    at = next(i for i, (n, x) in enumerate(els) if n == "p" and x == ps[k])
    done = next(i for i, (n, x) in enumerate(els) if n == "p" and text(x).strip() == ("Done." if not journals.journal(key).get("thesis") else "Short."))
    assert r.at[at].page == r.at[done].page + 1, (r.at[at], r.at[done])


@pytest.mark.parametrize("key", ["general", "nature", "ucdavis_dissertation"])
def test_word_nothing_cited_no_break(ws, tmp_path, key):
    for md in (document("Short.", cite="nothing"), document("Short.", cite="[[@smith2020]]{.leftout}")):
        xml = zipfile.ZipFile(word(ws, tmp_path, md, key, refs=[])).read("word/document.xml").decode("utf-8")
        assert "pageBreakBefore" not in xml and "prosepagebreak" not in xml


@pytest.mark.parametrize("key", ["general", "nature", "biorxiv_monroe", "ucdavis_dissertation"])
def test_word_read_back_has_no_page_break(ws, tmp_path, key):
    # Open/Import, Compare and Combine read a Word file the same way (api._word_into: pandoc, then the
    # editor's document): the heading's page break isn't a page break of the text, nor a change
    from prose import pandoc_io
    path = word(ws, tmp_path, document("Short."), key)
    pd = pandoc_io.docx_to_json(path, str(tmp_path / "media"))
    out = subprocess.run([NODE, os.path.join(ROOT, "editor", "tools", "render-json.mjs")], input=json.dumps(pd),
                         capture_output=True, text=True, encoding="utf-8", check=True).stdout
    back = json.dumps(json.loads(out)["pandoc"])
    assert '"pagebreak"' not in back
    assert '"insertion"' not in back and '"deletion"' not in back
    assert "prosepagebreak" not in back
    assert any(b.get("t") == "Header" and "References" in json.dumps(b) for b in json.loads(out)["pandoc"]["blocks"])


def latex_pages(ws, tmp_path, md: str, key: str, refs=REFS) -> tuple[list[str], str]:
    out = str(tmp_path / f"{key}.zip")
    res = exporting.export_latex(ws, editor_json(md)["pandoc"], {"journal": key, "cites": True}, refs, out)
    z = zipfile.ZipFile(out)
    tex = z.read("manuscript/manuscript.tex").decode("utf-8")
    assert res["pdf"], res["log"][-2000:]
    import pypdfium2 as pdfium
    d = pdfium.PdfDocument(io.BytesIO(z.read("manuscript/manuscript.pdf")))
    pages = [d[i].get_textpage().get_text_range().replace("\r\n", "\n") for i in range(len(d))]
    d.close()
    return pages, tex


def no_blank(pages: list[str], what: str):
    for i, p in enumerate(pages):
        assert re.search(r"[A-Za-z]{2}", re.sub(r"\b[0-9ivxlc]+\b", "", p)), f"{what}: page {i + 1} is blank"


TECTONIC = os.path.exists(os.path.join(os.path.dirname(sys.executable), "tectonic"))


@pytest.mark.skipif(not TECTONIC, reason="needs Tectonic")
@pytest.mark.parametrize("key", KEYS)
def test_latex_list_on_a_new_page_once(ws, tmp_path, key):
    pages, tex = latex_pages(ws, tmp_path, document("Short."), key)
    no_blank(pages, key)
    entry = next(i for i, p in enumerate(pages) if re.search(r"(?i)leaves of sunflower", p))
    if journals.journal(key).get("thesis"):
        # (each chapter's own list: on a page of its own start, under its own heading)
        assert "Cited" not in pages[entry] and HEADS.search(pages[entry])
        return
    assert not any("Done." in p for p in pages[entry:]), f"{key}: the list shares a page with the text"
    head = HEADS.findall(pages[entry])
    assert head, f"{key}: no heading over the list\n{pages[entry][:300]}"
    total = sum(len(HEADS.findall(p)) for p in pages)
    assert total == 1, f"{key}: {total} References headings"
    # (what follows the References heading in the document follows the list)
    assert any("After the list." in p for p in pages[entry:]), key
    assert tex.count("\\bibliography{") <= 1


@pytest.mark.skipif(not TECTONIC, reason="needs Tectonic")
@pytest.mark.parametrize("key", ["general", "pnas", "science", "biorxiv_monroe"])
def test_latex_already_at_a_page_top(ws, tmp_path, key):
    # A page break typed just before References: no blank page between
    md = document("Short.").replace("Done.\n\n", "Done.\n\n::: pagebreak\n:::\n\n")
    pages, _ = latex_pages(ws, tmp_path, md, key)
    no_blank(pages, key)


@pytest.mark.parametrize("key", ["general", "nature", "science", "genome_research"])
def test_latex_nothing_cited_keeps_its_heading(ws, tmp_path, key):
    out = str(tmp_path / f"{key}.zip")
    exporting.export_latex(ws, editor_json(document("Short.", cite="nothing"))["pandoc"], {"journal": key, "cites": True}, [], out,
                           build_pdf=False)
    tex = zipfile.ZipFile(out).read("manuscript/manuscript.tex").decode("utf-8")
    assert "prose-references" not in tex and "\\bibliography{" not in tex
    assert re.search(r"\\section\*?\{References\}", tex)
    body = tex[tex.index("\\begin{document}"):]
    assert "\\clearpage" not in body.split("References", 1)[0][-200:]


def test_bibliography_in_place():
    from prose.pandoc_io import bibliography_in_place
    tex = ("\\begin{document}\nText.\n%prose-references-begin\n\\section*{References}\\label{references}\n%prose-references-end\n"
           "\\section{Supplementary}\nAfter.\n\\bibliographystyle{x}\n\\bibliography{references}\n\\end{document}\n")
    got = bibliography_in_place(tex)
    assert "\\section*{References}" not in got and got.count("\\bibliography{references}") == 1
    assert got.index("\\clearpage\n\\bibliography{references}") < got.index("\\section{Supplementary}")
    kept = bibliography_in_place(tex, keep_heading=True)
    assert kept.index("\\clearpage") < kept.index("\\section*{References}") < kept.index("\\bibliography{") < kept.index("\\section{Supplementary}")
    # (no heading marked: a \clearpage before the template's own, none added where it has one)
    plain = "Text.\n\\bibliography{references}\n"
    assert bibliography_in_place(plain) == "Text.\n\\clearpage\n\\bibliography{references}\n"
    science = "Text.\n\\clearpage % Clear all remaining figures\n\n\\bibliography{references}\n"
    assert bibliography_in_place(science) == science


@pytest.mark.skipif(not TECTONIC, reason="needs Tectonic")
def test_a_journal_of_your_own(ws, tmp_path, monkeypatch):
    # A journal of your own (My Journals, from the form): Word's heading breaks, LaTeX's list on a new page
    from prose import myjournals
    from test_myjournals import MINE
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setattr(myjournals, "_get", lambda url: None)
    journals.refresh_user()
    try:
        key = myjournals.save(MINE)["key"]
        journals.refresh_user()
        xml = zipfile.ZipFile(word(ws, tmp_path, document("Short."), key)).read("word/document.xml").decode("utf-8")
        broken = [p for p in paragraphs(xml) if "<w:pageBreakBefore/>" in p]
        assert len(broken) == 1 and text(broken[0]).strip() == "References"
        pages, _ = latex_pages(ws, tmp_path, document("Short."), key)
        no_blank(pages, key)
        entry = next(i for i, p in enumerate(pages) if re.search(r"(?i)leaves of sunflower", p))
        assert not any("Done." in p for p in pages[entry:]) and sum(len(HEADS.findall(p)) for p in pages) == 1
    finally:
        monkeypatch.delenv("PROSE_HOME")
        journals.refresh_user()
