"""Hyphenation (Layout ▸ Hyphenate): off unless it's turned on, each document its own. Off, no word
is broken with a hyphen at a line's end, in the pages and PDF, the LaTeX (with a little more stretch
between words, so the lines stay inside the margins) and Word (its own default). On, long words
break where it helps; the title, the authors and the headings never do. (pdfium reads a line-break
hyphen as U+FFFE.)"""
import os
import re
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TITLE = "Characterisation of transcriptional heterogeneity and developmental instability in grafted sunflower seedlots under prolonged environmental perturbation"
BODY = ("Phosphoenolpyruvate carboxykinase phosphorylation accompanies interdisciplinary characterisation of "
        "internationally distributed photosynthetically hyperaccumulating seedlots. ") * 12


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


def inl(text):
    out = []
    for i, w in enumerate(text.split()):
        out += ([{"t": "Space"}] if i else []) + [{"t": "Str", "c": w}]
    return out


def doc():
    return {"pandoc-api-version": [1, 23, 1], "meta": {"title": {"t": "MetaInlines", "c": inl(TITLE)}},
            "blocks": [{"t": "Header", "c": [1, ["", [], []], inl(TITLE)]}, {"t": "Para", "c": inl(BODY)}]}


def pdf_text(ws, source):
    import pypdfium2 as pdfium
    import typst
    path = os.path.join(ws.dir, "hyphens.typ")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(source)
    pdf = pdfium.PdfDocument(typst.compile(path, root=ws.dir, format="pdf"))
    return "".join(page.get_textpage().get_text_range() for page in pdf)


@pytest.mark.parametrize("key", ["nature", "plos_genetics", "general"])
def test_pages_off_unless_turned_on(ws, key):
    from prose.render import Renderer
    ws.renderer = Renderer(ws)
    for on in (False, True):
        res = ws.renderer.render(doc(), [], {"journal": key, **({"hyphenate": True} if on else {})}, [])
        assert "error" not in res, res.get("error")
        src = ws.renderer.last_source
        assert f"#set text(hyphenate: {'true' if on else 'false'})" in src
        text = pdf_text(ws, src)
        assert ("￾" in text) is on, "a long word broken at a line's end only when it's on"
        # (the title and the heading: each word whole, on or off)
        for word in ("Characterisation", "transcriptional", "heterogeneity", "developmental", "environmental", "perturbation"):
            assert text.count(word) >= 2, (on, word)


def test_dissertation_and_letter_templates():
    from prose import journals, pandoc_io
    for key in ("ucdavis_dissertation", "cover_letter"):
        off = pandoc_io.json_to_typst(doc(), key, journals.typst_variables(key, False, {}))
        on = pandoc_io.json_to_typst(doc(), key, {**journals.typst_variables(key, False, {}), "hyphenate": True})
        assert "#set text(hyphenate: false)" in off and "#set text(hyphenate: true)" not in off
        assert "#set text(hyphenate: true)" in on
    # (the dissertation's title page, set unjustified: its title never broken with a hyphen)
    on = pandoc_io.json_to_typst(doc(), "ucdavis_dissertation", {**journals.typst_variables("ucdavis_dissertation", False, {}), "hyphenate": True})
    page = on[on.index('#page(numbering: "i"'):]
    assert "#set text(hyphenate: false)" in page[:page.index("Characterisation")]


def test_latex_every_template():
    from prose import pandoc_io
    keys = sorted(d for d in os.listdir(os.path.join(ROOT, "prose", "templates"))
                  if os.path.exists(os.path.join(ROOT, "prose", "templates", d, "journal.latex")))
    assert len(keys) >= 20
    for key in keys:
        off = pandoc_io.json_to_latex(doc(), key, {"bibstem": "references"})
        on = pandoc_io.json_to_latex(doc(), key, {"bibstem": "references", "hyphenate": True})
        # (the template's own line, for the whole document: a title in the preamble has one of its own when it's on)
        whole_doc = re.compile(r"(?m)^\\hyphenpenalty=10000$")
        head = off[:off.index("\\begin{document}")]
        assert whole_doc.search(head) and "\\emergencystretch=3em" in head, key
        assert not whole_doc.search(on[:on.index("\\begin{document}")]), key


def test_word_off_unless_turned_on(ws, tmp_path):
    from prose import exporting
    for on in (False, True):
        out = str(tmp_path / f"h{int(on)}.docx")
        exporting.export_docx(ws, doc(), {"journal": "nature", **({"hyphenate": True} if on else {})}, [], out)
        with zipfile.ZipFile(out) as z:
            settings = z.read("word/settings.xml").decode("utf-8")
            styles = z.read("word/styles.xml").decode("utf-8")
        assert settings.count("<w:autoHyphenation/>") == (1 if on else 0)
        if on:
            assert re.search(r"<w:defaultTabStop [^>]*/><w:autoHyphenation/>", settings), "where Word's schema has it"

        def style(sid):
            return re.search(rf'<w:style w:type="paragraph"[^>]*w:styleId="{sid}"[^>]*>.*?</w:style>', styles, re.S).group(0)
        for sid in ("Title", "Author", "Heading1", "Heading2"):
            assert ("<w:suppressAutoHyphens/>" in style(sid)) is on, sid
            if on:   # (before the spacing and the alignment, in Word's order)
                ppr = re.search(r"<w:pPr>.*?</w:pPr>", style(sid), re.S).group(0)
                for later in ("<w:spacing", "<w:jc", "<w:outlineLvl"):
                    if later in ppr:
                        assert ppr.index("<w:suppressAutoHyphens/>") < ppr.index(later), (sid, later)
        assert "<w:suppressAutoHyphens" not in style("Normal") and "<w:suppressAutoHyphens" not in style("BodyText")


# The author lines typed under the title, where the journal prints them (pandoc.js keeps them in a
# Div.prose-authors): an affiliation of long words, five times over, that would break if it could
AFFIL = "Department of Agrobiotechnological Microbiologically Phytopathological Investigations, Northwestern Polytechnical Institutes"
AFFIL_WORDS = ("Agrobiotechnological", "Microbiologically", "Phytopathological", "Investigations", "Northwestern", "Polytechnical")


def authors_doc(wrapped=True):
    lines = [{"t": "Para", "c": inl("Ana Lopez and Li Wei")}, {"t": "Para", "c": inl("; ".join([AFFIL] * 5))}]
    d = doc()
    d["blocks"] = ([{"t": "Div", "c": [["", ["prose-authors"], []], lines]}] if wrapped else lines) + d["blocks"]
    return d


def whole(text, words, times):
    return all(text.count(w) >= times for w in words)


@pytest.mark.parametrize("key", ["biorxiv_house", "general"])
def test_pages_typed_authors_never_hyphenated(ws, key):
    """On, the body's long words break; the typed author lines' don't (the same lines outside the
    Div do: the check can tell)."""
    from prose.render import Renderer
    ws.renderer = Renderer(ws)
    for wrapped in (True, False):
        res = ws.renderer.render(authors_doc(wrapped), [], {"journal": key, "hyphenate": True}, [])
        assert "error" not in res, res.get("error")
        text = pdf_text(ws, ws.renderer.last_source)
        assert "\ufffe" in text, "the body's long words break"
        assert whole(text, AFFIL_WORDS, 5) is wrapped, wrapped


def test_latex_on_title_authors_headings_kept_whole_in_the_source():
    from prose import pandoc_io
    mark = "\\texorpdfstring{\\hyphenpenalty=10000\\relax}{}"
    for key in ("biorxiv_house", "nature", "general"):
        on = pandoc_io.json_to_latex(authors_doc(), key, {"bibstem": "references", "hyphenate": True})
        off = pandoc_io.json_to_latex(authors_doc(), key, {"bibstem": "references"})
        body = on[on.index("\\begin{document}"):]
        # (pandoc wraps a heading with LaTeX in it in a \texorpdfstring of its own, the plain words for the bookmark)
        assert re.search(r"\\section\*?\{(\\texorpdfstring\{)?" + re.escape(mark) + "Characterisation", body), key
        assert on.count(mark) >= 2, f"{key}: the title too"
        assert re.search(r"\\begingroup\\hyphenpenalty=10000\\relax\s+Ana Lopez", body), key
        assert "\\providecommand{\\texorpdfstring}" in on[:on.index("\\begin{document}")]
        # (off: the whole document has none already, and its LaTeX stays as it was)
        assert mark not in off and "\\begingroup\\hyphenpenalty" not in off, key


@pytest.mark.skipif(not __import__("prose.tools", fromlist=["tool"]).tool("tectonic"), reason="Tectonic isn't installed")
@pytest.mark.parametrize("key", ["biorxiv_house", "general"])
def test_latex_on_compiles_and_keeps_them_whole(ws, tmp_path, key):
    """The LaTeX package, typeset by Tectonic with hyphenation on: the body's long words break, the
    title's, the heading's and the typed author lines' don't."""
    import pypdfium2 as pdfium
    from prose import exporting
    out = str(tmp_path / f"{key}.zip")
    res = exporting.export_latex(ws, authors_doc(), {"journal": key, "hyphenate": True}, [], out)
    assert res["pdf"], res["log"][-1500:]
    with zipfile.ZipFile(out) as z:
        name = next(n for n in z.namelist() if n.endswith("manuscript.pdf"))
        pdf = pdfium.PdfDocument(z.read(name))
    text = "".join(page.get_textpage().get_text_range() for page in pdf)
    assert "\ufffe" in text or "-\r\n" in text, "the body's long words break"
    assert whole(text, AFFIL_WORDS, 5)
    assert whole(text, ("Characterisation", "transcriptional", "heterogeneity", "developmental", "environmental", "perturbation"), 2)


def test_word_typed_authors(ws, tmp_path):
    from prose import exporting
    for on in (False, True):
        out = str(tmp_path / f"a{int(on)}.docx")
        exporting.export_docx(ws, authors_doc(), {"journal": "biorxiv_house", **({"hyphenate": True} if on else {})}, [], out)
        with zipfile.ZipFile(out) as z:
            body = z.read("word/document.xml").decode("utf-8")
        assert "prosenohyph" not in body, "the bookmarks are gone"
        paras = re.findall(r"<w:p\b[^>]*>.*?</w:p>", body, re.S)
        typed = [p for p in paras if "Agrobiotechnological" in p or "Ana Lopez" in p]
        assert len(typed) == 2
        assert all(("<w:suppressAutoHyphens/>" in p) is on for p in typed)
        assert not any("<w:suppressAutoHyphens" in p for p in paras if "Phosphoenolpyruvate" in p), "the body: hyphenated, when on"
