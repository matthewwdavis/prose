"""The reference list starts a new page on the typeset pages (the pages view, Print Layout, the PDF
and the Submission Package's PDFs: all typeset from the same Typst source), its heading first on
the page, for every journal (two-column ones: a new page, not a new column), General and the
dissertation (each chapter's list). No blank page: a list already at a page's top gets no break, a
document with nothing cited (or all of it left out) none at all. The editor's page model (the
render's pages and where each starts) agrees, as it reads the typeset pages' marks."""
import io
import json
import os
import re
import subprocess
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NODE = os.path.join(os.path.dirname(sys.executable), "node")
sys.path.insert(0, ROOT)

from prose import journals, pandoc_io  # noqa: E402

REFS = [{"id": "smith2020", "type": "article-journal", "title": "Leaves of sunflower trees", "author": [{"family": "Smith", "given": "Alice"}],
         "issued": {"date-parts": [[2020]]}, "container-title": "Journal of Examples"},
        {"id": "jones2019", "type": "book", "title": "Roots of sunflower trees", "author": [{"family": "Jones", "given": "Bob"}],
         "issued": {"date-parts": [[2019]]}, "publisher": "Example Press"}]
LOREM = ("The trees grew through the season and were measured each week; branches that formed on the upper canopy "
         "were counted and their length recorded, together with the number of buds. ")
RUNNING = "Roots in shade"   # (the running head of a journal that has one: the short title)
# (every journal's pages but the cover letter's, which has no reference list of its own)
KEYS = [k for k, j in journals.JOURNALS.items() if not j.get("letter")]


def document(body: str, cite: str = "[@smith2020; @jones2019]", after: str = "# Supplementary Information\n\nAfter the list.\n") -> str:
    return (f"---\ntitle: \"Roots in shade\"\n---\n\n# Introduction\n\nCited {cite}.\n\n{body}\n\n# Discussion\n\nDone.\n\n"
            f"# References\n\n{after}")


def editor_json(md: str) -> dict:
    """The document as the editor sends it to the pages, with the marks of where each block lands."""
    pd = pandoc_io.md_to_json(md)
    out = subprocess.run([NODE, os.path.join(ROOT, "editor", "tools", "render-json.mjs")], input=json.dumps(pd),
                         capture_output=True, text=True, encoding="utf-8", check=True).stdout
    return json.loads(out)


@pytest.fixture()
def renderer(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.workspace
    importlib.reload(prose.workspace)
    from prose.render import Renderer
    w = prose.workspace.Workspace()
    yield Renderer(w)
    w.close()


def typeset(r, md: str, key: str, refs=REFS) -> dict:
    """The pages: each one's text, each block's page and top (pt), the top margin (pt), and the
    render's own page model (pages and their starts)."""
    import pypdfium2 as pdfium
    import typst
    ej = editor_json(md)
    res = r.render(ej["pandoc"], ej["blocks"], {"journal": key, "cites": True}, refs)
    assert "error" not in res, res.get("error")
    c = typst.Compiler(r.main, root=r.ws.dir)
    pdf = c.compile(format="pdf")
    marks = json.loads(c.query("<blk>", field="value") or "[]")
    d = pdfium.PdfDocument(io.BytesIO(pdf))
    pages = [d[i].get_textpage().get_text_range().replace("\r\n", "\n") for i in range(len(d))]
    d.close()
    texts = {b["id"]: b["text"] for b in ej["blocks"]}
    j = journals.journal(key)
    return {"pages": pages, "marks": marks, "texts": texts, "res": res, "top": j["page"]["margin_mm"]["top"] / (25.4 / 72),
            "thesis": bool(j.get("thesis")), "running": bool((j.get("look") or {}).get("running-head")),
            "columns": bool((j.get("look") or {}).get("columns"))}


def block_mark(t: dict, text: str) -> dict:
    ids = [i for i, s in t["texts"].items() if s.strip() == text]
    assert ids, f"no block {text!r}"
    return next(m for m in t["marks"] if m["id"] == ids[-1])


def no_blank_page(t: dict, what: str):
    for i, p in enumerate(t["pages"]):
        words = re.sub(r"\b[0-9ivxlc]+\b", "", p)   # (a page number and line numbers aren't text)
        assert re.search(r"[A-Za-z]{2}", words), f"{what}: page {i + 1} is blank\n{t['pages']}"


def heading_first(t: dict, heading: str, what: str) -> int:
    """The heading is the first thing on its page: its mark at the text's top, no other block's
    mark above it there, and the page's text (after a page number or line numbers) starts with it."""
    m = block_mark(t, heading)
    assert abs(m["y"] - t["top"]) < 1.0, f"{what}: {heading} at {m['y']:.1f} pt, the text's top is {t['top']:.1f} pt"
    assert not [x for x in t["marks"] if x["page"] == m["page"] and x["y"] < m["y"] - 0.5], f"{what}: something above {heading}"
    first = re.sub(r"^[\s0-9]*", "", t["pages"][m["page"] - 1])
    first = first[len(RUNNING):].lstrip() if t["running"] and first.startswith(RUNNING) else first
    assert first.startswith(heading), f"{what}: page {m['page']} starts {first[:80]!r}"
    # (the render's page model, which the editor's Print Layout, page count and "page N of M" read,
    # says the same: as many pages, the list's page starting with its heading)
    assert len(t["res"]["pages"]) == len(t["pages"]), f"{what}: the page model has {len(t['res']['pages'])} pages, the PDF {len(t['pages'])}"
    start = next((s for s in t["res"]["starts"] if s["page"] == m["page"]), None)
    assert start and start["id"] == m["id"] and not start.get("offset"), f"{what}: the page model starts page {m['page']} at {start}"
    return m["page"]


@pytest.mark.parametrize("key", KEYS)
def test_references_start_a_new_page(renderer, key):
    # A short document: everything else fits on the first page, the list starts the next
    t = typeset(renderer, document("Short."), key)
    no_blank_page(t, key)
    if t["thesis"]:
        # (a dissertation: each chapter's own list, under "References", on a page of its own start)
        pages = [i for i, p in enumerate(t["pages"]) if re.sub(r"^[\s0-9ivx]*", "", p).startswith("References")]
        chapter = next(i for i, p in enumerate(t["pages"]) if "Chapter 1" in p and "Introduction" in p)
        assert pages and pages[0] > chapter, t["pages"]
        assert "Smith" in t["pages"][pages[0]] and "Cited" not in t["pages"][pages[0]]
        return
    page = heading_first(t, "References", key)
    assert page >= 2
    assert "Smith" in t["pages"][page - 1] or "Smith" in t["pages"][page]
    assert "Done." in t["pages"][page - 2]
    # What follows the list keeps its place: after it, not forced onto a page of its own
    after = block_mark(t, "After the list.")
    assert after["page"] == page or after["page"] == page + 1


@pytest.mark.parametrize("key", KEYS)
def test_nothing_cited_no_break(renderer, key):
    # No reference list (nothing cited, or every citation left out): no page break, no blank page
    for what, md, refs in (("nothing cited", document("Short.", cite="nothing"), []),
                           ("left out", document("Short.", cite="[[@smith2020]]{.leftout}"), REFS[:0])):
        t = typeset(renderer, md, key, refs)
        no_blank_page(t, f"{key} {what}")
        if t["thesis"]:
            assert not any("Smith" in p for p in t["pages"])
            continue
        ref, done = block_mark(t, "References"), block_mark(t, "Done.")
        # (a two-column template's end, the References heading in it, is one column from a new page
        # of its own design: the same with or without a list)
        assert ref["page"] == done["page"] + (1 if t["columns"] else 0), f"{key} {what}: a break with no list"


@pytest.mark.parametrize("key", KEYS)
def test_already_at_a_page_top(renderer, key):
    # The text before the list ends a page exactly (a page break typed before it, or one-line
    # paragraphs filling the page): the list starts the next page, with no blank page between
    md = document("Short.").replace("Done.\n\n", "Done.\n\n::: pagebreak\n:::\n\n")
    t = typeset(renderer, md, key)
    no_blank_page(t, f"{key} page break")
    if not t["thesis"]:
        heading_first(t, "References", key)
    # One-line paragraphs: as many as fill the first page of a long run of them
    lines = "\n\n".join(f"Line {n}." for n in range(1, 160))
    t = typeset(renderer, document(lines), key)
    if t["thesis"]:
        no_blank_page(t, f"{key} filled")
        return
    first = block_mark(t, "Line 1.")["page"]
    last = max(n for n in range(1, 160) if block_mark(t, f"Line {n}.")["page"] == first)
    md = document("\n\n".join(f"Line {n}." for n in range(1, last + 1)), after="").replace("# Discussion\n\nDone.\n\n", "")
    t = typeset(renderer, md, key)
    no_blank_page(t, f"{key} filled")
    assert block_mark(t, f"Line {last}.")["page"] == first, "the lines still fill the page"
    assert heading_first(t, "References", f"{key} filled") == first + 1


def test_a_journal_of_your_own(renderer, tmp_path, monkeypatch):
    # A journal of your own (My Journals, built from the form) typesets with the same filter
    from prose import myjournals
    from test_myjournals import MINE
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setattr(myjournals, "_get", lambda url: None)
    journals.refresh_user()
    try:
        key = myjournals.save(MINE)["key"]
        journals.refresh_user()
        t = typeset(renderer, document("Short."), key)
        no_blank_page(t, key)
        assert heading_first(t, "References", key) == block_mark(t, "Done.")["page"] + 1
    finally:
        monkeypatch.delenv("PROSE_HOME")
        journals.refresh_user()


def test_pdf_export_and_contents_agree(renderer, tmp_path):
    # File ▸ Export ▸ PDF typesets the same pages; the Table of Contents gives the list's new page
    import pypdfium2 as pdfium

    from prose import exporting
    md = document("Short.").replace("# Introduction", "::: {.toc kind=\"contents\"}\n:::\n\n# Introduction")
    ej = editor_json(md)
    out = tmp_path / "out.pdf"
    exporting.export_pdf(renderer.ws, ej["pandoc"], {"journal": "general", "cites": True}, REFS, str(out))
    d = pdfium.PdfDocument(str(out))
    pages = [d[i].get_textpage().get_text_range().replace("\r\n", "\n") for i in range(len(d))]
    d.close()
    at = [i + 1 for i, p in enumerate(pages) if re.sub(r"^[\s0-9]*", "", p).startswith("References")]
    assert at, pages
    assert "Done." in pages[at[0] - 2] and "Done." not in pages[at[0] - 1]
    toc = re.search(r"References\W*(\d+)", pages[0])
    assert toc and int(toc.group(1)) == at[0], pages[0]
