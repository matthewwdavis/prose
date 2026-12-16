"""An in-house template (templates/biorxiv_house, the in-house bioRxiv template): its
starter document, its look in the pages (Typst), the LaTeX package and Word, and figures repeated
under Figures at the end."""
import io
import os
import re
import zipfile

import pytest

KEY = "biorxiv_house"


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
    import typst
    a = prose.app.api.Api()
    a.doc_id = a.new_document()["docId"]
    ws = a.workspace(a.doc_id)
    src = tmp_path / "fig.typ"
    src.write_text('#set page(width: 177.8mm, height: 100mm, margin: 0pt)\n#rect(width: 100%, height: 100%, fill: luma(210))')
    open(os.path.join(ws.assets, "0123abcd.pdf"), "wb").write(typst.compile(str(src), format="pdf"))
    yield a
    for w in list(a.workspaces.values()):
        w.close()


def starter_with_figure(api) -> dict:
    """The starter document, with a figure placed in the Introduction and a reference to it, and
    Document Info's authors (so the running head is "Dawes et al. ...")."""
    pd = api.journal_starter(KEY)
    blocks = pd["blocks"]
    at = next(i for i, b in enumerate(blocks) if b["t"] == "Header" and b["c"][2][0]["c"] == "Introduction") + 2
    img = {"t": "Image", "c": [["", [], [["page", "1"], ["width", "177.8mm"], ["height", "100mm"]]],
                               [{"t": "Str", "c": "Layout"}], ["assets/0123abcd.pdf", ""]]}
    fig = {"t": "Figure", "c": [["fig-layout", [], []], [None, [{"t": "Plain", "c": [{"t": "Str", "c": "The"}, {"t": "Space"}, {"t": "Str", "c": "layout."}]}]],
                                [{"t": "Plain", "c": [img]}]]}
    ref = {"t": "Para", "c": [{"t": "Str", "c": "See"}, {"t": "Space"},
                              {"t": "Cite", "c": [[{"citationId": "fig-layout", "citationPrefix": [], "citationSuffix": [],
                                                    "citationMode": {"t": "AuthorInText"}, "citationNoteNum": 0, "citationHash": 0}],
                                                  [{"t": "Str", "c": "@fig-layout"}]]}, {"t": "Str", "c": "."}]}
    blocks[at:at] = [ref, fig]
    pd["meta"]["authors"] = {"t": "MetaList", "c": [
        {"t": "MetaMap", "c": {"given": {"t": "MetaInlines", "c": [{"t": "Str", "c": "Malcolm"}]},
                               "family": {"t": "MetaInlines", "c": [{"t": "Str", "c": "Dawes"}]}}},
        {"t": "MetaMap", "c": {"given": {"t": "MetaInlines", "c": [{"t": "Str", "c": "Sam"}]},
                               "family": {"t": "MetaInlines", "c": [{"t": "Str", "c": "Rivera"}]}}}]}
    return pd


def test_listed_with_its_starter(api):
    from prose import journals
    j = journals.public()[KEY]
    assert j["name"] == "bioRxiv (house style)" and j["publisher"] == "In house" and j["house"] and j["starter"]
    assert j["styles"]["normal"] == {"font": "Arial", "size": 11.0} and j["page"]["margin_mm"]["left"] == 19.05
    pd = api.journal_starter(KEY)
    heads = [" ".join(x["c"] for x in b["c"][2] if x["t"] == "Str") for b in pd["blocks"] if b["t"] == "Header"]
    for h in ("Abstract", "Short summary", "Introduction", "Materials and Methods", "Discussion", "Author contributions",
              "Figures", "Tables", "Supplemental Materials", "References"):
        assert any(x.startswith(h.split()[0]) and h.split()[-1] in x for x in heads), h
    # (no page break after the front matter: the two columns start on the same page, as in the template's Word file)
    assert not any(b["t"] == "Div" and "pagebreak" in b["c"][0][1] for b in pd["blocks"])


def test_pages_have_the_look_and_repeat_figures(api):
    from prose.render import Renderer
    pd = starter_with_figure(api)
    ws = api.workspace(api.doc_id)
    ws.renderer = Renderer(ws)
    res = ws.renderer.render(pd, [], {"journal": KEY}, [])
    assert "error" not in res, res.get("error")
    src = ws.renderer.last_source
    assert 'fill: rgb("#1c4587")' in src and "number-align: left + bottom" in src
    assert "logo" not in src, "no bioRxiv logo on the first page (Cold Spring Harbor's; taken out 2026-11-30)"
    assert "Dawes et al. Title" in src, "the running head: first author et al. and the title"
    assert "#show ref: it => if it.element != none and it.element.func() == figure { strong(it) }" in src
    # The figure in the Introduction, and again at the end of the Figures section (before Tables)
    assert src.count("truesize(\"") == 2, "the figure, and its copy (not the definition)"
    after = src[src.index("= Figures"):]
    assert after.index("#repeated-figure(") < after.index("= Tables") and "[Figure 1.]" in after


def test_latex_and_word(api, tmp_path):
    from prose import exporting
    pd = starter_with_figure(api)
    ws = api.workspace(api.doc_id)
    out = tmp_path / "lab.zip"
    result = exporting.export_latex(ws, pd, {"journal": KEY}, [], str(out))
    z = zipfile.ZipFile(out)
    tex = z.read("manuscript/manuscript.tex").decode()
    assert result["pdf"], result["log"][-1500:]
    assert not any("logo" in name for name in z.namelist()) and "includegraphics[height=0.28in]" not in tex
    assert r"\fancyhead[L]{\small Dawes et al. Title}" in tex
    assert r"\textbf{Fig.~\ref{fig-layout}}" in tex, "references to figures in bold, as Fig. 1 (chosen 2026-11-16)"
    assert r"\caption*{\textbf{Figure 1.} The layout.}" in tex and r"\begin{figure}[H]" in tex
    # Word: the template's styles and running head, with this document's running head in it
    docx = tmp_path / "lab.docx"
    exporting.export_docx(ws, pd, {"journal": KEY}, [], str(docx))
    w = zipfile.ZipFile(docx)
    headers = " ".join(w.read(n).decode() for n in w.namelist() if re.match(r"word/header\d*\.xml$", n))
    assert "Dawes et al. Title" in headers and "Author et al. Short Title" not in headers
    assert "1c4587" in w.read("word/styles.xml").decode().lower(), "Heading 1 keeps the template's blue"
    assert any(n.startswith("word/media/") for n in w.namelist()), "the logo in the first page's header"
    doc = w.read("word/document.xml").decode()
    assert '<w:titlePg' in doc and 'w:type="first"' in doc


def test_latin_phrases_in_italics():
    """Chosen for the in-house template (2026-11-16): in vitro, de novo… in italics; the other
    house-style rules are left as typed."""
    from prose import journals
    j = journals.public()[KEY]
    assert j["house_style"] == {"latin": {"italic": True}}
