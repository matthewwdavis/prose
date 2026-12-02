"""LaTeX in and out (prose/latexin.py, prose/latexout.py): a .tex, its project folder or an Overleaf
zip opened as a new document (headings, citations with the .bib's references, figures placed from
the project's files, tables, numbered equations, cross-references), the LaTeX files never written to,
what couldn't come in listed; LaTeX pasted as text; and Edit ▸ Copy as LaTeX (natbib citations,
booktabs tables, \\includegraphics of the figure's own file)."""
import hashlib
import json
import os
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

MAIN = r"""\documentclass{article}
\usepackage{graphicx,booktabs,natbib}
\graphicspath{{figures/}}
\newcommand{\sp}[1]{\textit{#1}}
\title{Somatic mutations in \emph{Pistacia}}
\author{Jane Doe \and John Roe}
\begin{document}
\maketitle
\begin{abstract}
We found things.
\end{abstract}
\section{Introduction}\label{sec:intro}
Trees grow \citep{smith2020, doe2019}. \citet{smith2020} showed that \sp{P. vera} and \gene{ABC1} matter,
see Figure~\ref{fig:growth}, Table~\ref{tab:counts} and \eqref{eq:energy}.
% a comment line
\input{sections/methods}
\input{sections/missing}
\begin{figure}[tbp]
\centering
\includegraphics[page=2,width=0.8\textwidth]{growth}
\caption{Growth of the tree.}\label{fig:growth}
\end{figure}
\begin{table}
\caption{Counts.}\label{tab:counts}
\begin{tabular}{lr}
\toprule
Tree & Count\\
\midrule
A & 1\\
\bottomrule
\end{tabular}
\end{table}
\begin{equation}\label{eq:energy}
E = mc^2
\end{equation}
\begin{figure}\includegraphics{lost}\caption{Not there.}\end{figure}
\begin{tikzpicture}
\draw (0,0) -- (1,1);
\end{tikzpicture}
\todo{fix this}
\cite{inlibrary2021}
\bibliographystyle{plainnat}
\bibliography{refs}
\end{document}
"""
METHODS = r"""\section{Methods}
We sequenced\footnote{With care.} DNA from \textbf{three} trees as in Section~\ref{sec:intro}.
"""
BIB = r"""@article{smith2020, author={Smith, A. and Jones, B.}, title={Growing trees}, journal={Nature}, year={2020}}
@article{doe2019, author={Doe, J.}, title={Old trees}, journal={Science}, year={2019}}
@article{unused2018, author={Unused, U.}, title={Unused}, journal={Cell}, year={2018}}
"""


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


def two_page_pdf(path):
    import typst
    src = str(path) + ".typ"
    with open(src, "w") as fh:
        fh.write("#set page(width: 80mm, height: 50mm, margin: 0mm)\n#rect(width: 100%, height: 60%, fill: blue)\n"
                 "#pagebreak()\n#rect(width: 100%, height: 40%, fill: red)\n")
    typst.compile(src, output=str(path))
    os.remove(src)


def project(folder):
    os.makedirs(os.path.join(folder, "figures"))
    os.makedirs(os.path.join(folder, "sections"))
    for name, text in (("main.tex", MAIN), ("sections/methods.tex", METHODS), ("refs.bib", BIB),
                       ("notes.tex", "\\section{Notes}\nJust notes.\n")):
        with open(os.path.join(folder, name), "w") as fh:
            fh.write(text)
    two_page_pdf(os.path.join(folder, "figures", "growth.pdf"))
    return folder


def snapshot(folder):
    out = {}
    for root, _, files in os.walk(folder):
        for f in files:
            p = os.path.join(root, f)
            with open(p, "rb") as fh:
                out[os.path.relpath(p, folder)] = (hashlib.sha256(fh.read()).hexdigest(), os.path.getmtime(p))
    return out


def walk(x, found):
    if isinstance(x, dict):
        if "t" in x:
            found.append(x)
        for v in x.values():
            walk(v, found)
    elif isinstance(x, list):
        for v in x:
            walk(v, found)
    return found


def of(pd, t):
    return [e for e in walk(pd["blocks"], []) if e["t"] == t]


LIBRARY = [{"id": "inlibrary2021", "type": "article-journal", "title": "From the library"}, {"id": "smith2020", "title": "library's copy"}]


def test_find_main_and_what_counts_as_latex(tmp_path):
    from prose import latexin
    folder = project(str(tmp_path / "Bushy top paper"))
    assert latexin.find_main(folder).endswith("main.tex")
    assert latexin.is_source(folder) and latexin.is_source(os.path.join(folder, "main.tex"))
    assert not latexin.is_source(os.path.join(folder, "refs.bib"))
    # (several with \documentclass: main.tex, else the folder's own name, else the largest)
    other = tmp_path / "other"
    other.mkdir()
    (other / "a.tex").write_text("\\documentclass{article}\\begin{document}x\\end{document}")
    (other / "other.tex").write_text("\\documentclass{article}\\begin{document}y\\end{document}")
    assert latexin.find_main(str(other)).endswith("other.tex")
    (tmp_path / "empty").mkdir()
    assert latexin.find_main(str(tmp_path / "empty")) is None and not latexin.is_source(str(tmp_path / "empty"))
    z = tmp_path / "nope.zip"
    with zipfile.ZipFile(z, "w") as zf:
        zf.writestr("readme.txt", "hi")
    assert not latexin.is_source(str(z))


def test_open_a_project_folder(tmp_path, ws):
    from prose import latexin
    folder = project(str(tmp_path / "Bushy top paper"))
    before = snapshot(folder)
    got = latexin.open_project(folder, ws, lambda: LIBRARY)
    pd, r = got["pandoc"], got["report"]
    assert snapshot(folder) == before   # (the LaTeX files only read: nothing written, nothing added)
    assert got["name"] == "Bushy top paper"
    # Title, authors and abstract (Document Info's and the title's)
    assert set(pd["meta"]) == {"title", "author", "abstract"}
    # Headings (\input's too), the referenced one with an id
    heads = of(pd, "Header")
    assert [h["c"][1][0] for h in heads] == ["sec-intro", ""] and len(heads) == 2
    # Citations: natbib's forms kept for pandoc's citationMode
    cites = [(c["c"][0][0]["citationId"], c["c"][0][0]["citationMode"]["t"]) for c in of(pd, "Cite") if not c["c"][0][0]["citationId"].startswith(("fig-", "tbl-", "eq-", "sec-"))]
    assert cites[:2] == [("smith2020", "NormalCitation"), ("smith2020", "AuthorInText")]
    # References: all of refs.bib, and a key it doesn't have from the libraries
    ids = [x["id"] for x in got["references"]]
    assert ids == ["smith2020", "doe2019", "unused2018", "inlibrary2021"] and got["references"][0]["title"] == "Growing trees"
    assert r["bibs"] == ["refs.bib"] and r["fromLibrary"] == 1 and r["noReference"] == []
    # The figure: its page 2 placed from figures/growth.pdf, cropped as Insert ▸ Picture crops it
    figs = of(pd, "Figure")
    assert [f["c"][0][0] for f in figs] == ["fig-growth"]
    img = walk(figs[0]["c"][2], [])[1]
    kv = dict(img["c"][0][2])
    assert img["c"][2][0].startswith("assets/") and os.path.isfile(os.path.join(ws.assets, img["c"][2][0][7:]))
    assert kv["page"] == "2" and kv["width"] == "80.0mm" and kv["autocrop"] == "true" and kv["original"].endswith("growth.pdf")
    assert float(kv["crop-bottom"].rstrip("mm")) > 20   # (page 2's drawing fills its top 40%)
    # The figure whose file isn't there: its legend kept as a paragraph, and said
    assert any(x["file"] == "lost" for x in r["pictures"])
    assert any(walk(b, []) and "Not" in json.dumps(b) for b in pd["blocks"] if b["t"] == "Para")
    # Table and numbered equation with their labels' ids, and cross-references to them
    assert [t["c"][0][0] for t in of(pd, "Table")] == ["tbl-counts"]
    spans = [s for s in of(pd, "Span") if s["c"][0][0] == "eq-energy"]
    assert spans and spans[0]["c"][1][0]["c"][1] == "E = mc^2"
    refs = [(c["c"][0][0]["citationId"], c["c"][0][0]["citationMode"]["t"]) for c in of(pd, "Cite") if c["c"][0][0]["citationId"].startswith(("fig-", "tbl-", "eq-", "sec-"))]
    assert refs == [("fig-growth", "AuthorInText"), ("tbl-counts", "AuthorInText"), ("eq-energy", "SuppressAuthor"), ("sec-intro", "AuthorInText")]
    text = json.dumps(pd)
    assert "Figure\\u00a0" not in text and "Section\\u00a0" not in text   # (the word before each taken into it)
    # A command pandoc doesn't know keeps its words; the document's own macros are expanded
    assert '"ABC1"' in text and r["kept"] == ["gene"]
    assert '"P."' in text
    # What couldn't come in: the drawing, the \todo, the missing \input; not LaTeX's layout commands
    names = [x["name"] for x in r["leftOut"]]
    assert "tikzpicture" in names and "todo" in names and "maketitle" not in names and "centering" not in names
    assert r["missingFiles"] == ["sections/missing.tex"]
    assert r["took"]["figures"] == 1 and r["took"]["tables"] == 1 and r["took"]["equations"] == 1 and r["took"]["references"] == 4


def test_open_one_tex_and_keys_with_no_reference(tmp_path, ws):
    from prose import latexin
    folder = project(str(tmp_path / "paper"))
    os.remove(os.path.join(folder, "refs.bib"))
    got = latexin.open_project(os.path.join(folder, "main.tex"), ws, lambda: [])
    r = got["report"]
    assert got["name"] == "paper"   # (main.tex: named for its folder)
    assert r["kind"] == "tex" and r["main"] == "main.tex"
    assert r["missingBibs"] == ["refs.bib"]
    assert set(r["noReference"]) == {"smith2020", "doe2019", "inlibrary2021"}


def test_open_an_overleaf_zip(tmp_path, ws):
    from prose import latexin
    folder = project(str(tmp_path / "src"))
    secret = tmp_path / "secret.tex"
    secret.write_text("SECRET WORDS")
    with open(os.path.join(folder, "sections", "methods.tex"), "a") as fh:
        fh.write("\\input{../../secret}\n\\input{" + str(secret) + "}\n")
    zpath = tmp_path / "Bushy Top.zip"
    with zipfile.ZipFile(zpath, "w") as z:
        for root, _, files in os.walk(folder):
            for f in files:
                full = os.path.join(root, f)
                z.write(full, os.path.relpath(full, folder))
        z.writestr("../escape.tex", "outside")
        z.writestr("__MACOSX/._main.tex", "junk")
    zip_before = zpath.read_bytes()
    assert latexin.is_source(str(zpath))
    got = latexin.open_project(str(zpath), ws, lambda: [])
    assert zpath.read_bytes() == zip_before
    assert got["name"] == "Bushy Top" and got["report"]["kind"] == "zip"
    text = json.dumps(got["pandoc"])
    assert "SECRET" not in text   # (an \input outside the zip isn't read)
    assert got["report"]["outside"] == 2
    figs = of(got["pandoc"], "Figure")
    kv = dict(walk(figs[0]["c"][2], [])[1]["c"][0][2])
    assert "original" not in kv   # (prose's copy of the zip is gone: no file to follow)
    assert not (tmp_path / "escape.tex").exists() and not os.path.exists(os.path.join(ws.dir, "..", "escape.tex"))
    assert not [d for d in os.listdir(ws.dir) if d.startswith("latex-")]   # (the unpacked copy gone)
    assert [x["id"] for x in got["references"]][:2] == ["smith2020", "doe2019"]


def test_not_latex(tmp_path, ws):
    from prose import latexin
    (tmp_path / "x.txt").write_text("hi")
    with pytest.raises(latexin.LatexError):
        latexin.open_project(str(tmp_path / "x.txt"), ws)
    (tmp_path / "empty").mkdir()
    with pytest.raises(latexin.LatexError, match="no LaTeX manuscript"):
        latexin.open_project(str(tmp_path / "empty"), ws)


def test_equations_as_prose_keeps_them():
    from prose import latexin
    body, numbered, labels = latexin._math_parts("\\begin{align}\na &= b \\label{eq:a}\\\\\nc &= d \\nonumber\n\\end{align}")
    assert body == "\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}" and numbered and labels == ["eq:a"]
    assert latexin._math_parts("\\begin{equation*}\n x = 1\n\\end{equation*}") == ("x = 1", False, [])
    assert latexin._math_parts("y = 2") == ("y = 2", False, [])
    assert latexin._math_parts("\\begin{equation}z\\end{equation}")[1] is True


def test_pasted_text():
    from prose import latexin
    text = (r"\subsection{Results}\label{sec:res}" "\n"
            r"As \citet{doe2019} and \citep{inlibrary2021} found (Fig.~\ref{fig:growth}; Figs.~\ref{fig:a} and~\ref{fig:b}), "
            r"\gene{ABC1} rose (Table~\ref{tab:x}) \todo{check}:" "\n"
            r"\[ y = 2 \]" "\n"
            r"\begin{figure}\includegraphics{f}\caption{A legend.}\label{fig:a}\end{figure}" "\n")
    got = latexin.from_text(text, doc_ids=["fig-growth"], known=["doe2019"], library=lambda: LIBRARY)
    pd, r = got["pandoc"], got["report"]
    assert pd["meta"] == {}
    assert [x["id"] for x in got["references"]] == ["inlibrary2021"] and r["matched"] == 1 and r["noReference"] == []
    xrefs = [c["c"][0][0]["citationId"] for c in of(pd, "Cite") if c["c"][0][0]["citationId"].startswith(("fig-", "tbl-"))]
    assert xrefs == ["fig-growth", "fig-a"]   # (fig:growth: the document's own figure; fig:b and tab:x: nowhere)
    plural = [s for s in of(pd, "Span") if "xref-plural" in s["c"][0][1]]
    assert len(plural) == 1
    assert sorted(r["unknownRefs"]) == ["fig:b", "tab:x"] and json.dumps(pd).count('"??"') == 2
    assert r["pictures"] == ["f"] and "legend" in json.dumps(pd)   # (the figure: its legend, its picture not on the clipboard)
    assert [x["name"] for x in r["leftOut"]] == ["todo"] and r["kept"] == ["gene"]
    assert r["leftOut"][0]["where"] == "line 2"
    # The displayed equation: a paragraph of its own, unnumbered
    eqs = [b for b in pd["blocks"] if b["t"] == "Para" and b["c"] and b["c"][0].get("t") == "Math"]
    assert eqs and eqs[0]["c"][0]["c"][1] == "y = 2"


SAMPLE = {"pandoc-api-version": [1, 23, 1, 2], "meta": {"title": {"t": "MetaInlines", "c": [{"t": "Str", "c": "Leaves"}]}}, "blocks": [
    {"t": "Header", "c": [1, ["sec-intro", [], []], [{"t": "Str", "c": "Introduction"}]]},
    {"t": "Para", "c": [{"t": "Str", "c": "Trees"}, {"t": "Space"},
                        {"t": "Cite", "c": [[{"citationId": "smith2020", "citationPrefix": [], "citationSuffix": [], "citationMode": {"t": "NormalCitation"}, "citationNoteNum": 0, "citationHash": 0},
                                             {"citationId": "doe2019", "citationPrefix": [], "citationSuffix": [], "citationMode": {"t": "NormalCitation"}, "citationNoteNum": 0, "citationHash": 0}], [{"t": "Str", "c": "x"}]]},
                        {"t": "Space"},
                        {"t": "Cite", "c": [[{"citationId": "smith2020", "citationPrefix": [], "citationSuffix": [], "citationMode": {"t": "AuthorInText"}, "citationNoteNum": 0, "citationHash": 0}], [{"t": "Str", "c": "x"}]]},
                        {"t": "Space"}, {"t": "Str", "c": "in"}, {"t": "Space"},
                        {"t": "Cite", "c": [[{"citationId": "fig-a", "citationPrefix": [], "citationSuffix": [], "citationMode": {"t": "AuthorInText"}, "citationNoteNum": 0, "citationHash": 0}], [{"t": "Str", "c": "@fig-a"}]]},
                        {"t": "Space"}, {"t": "Str", "c": "cost"}, {"t": "Space"}, {"t": "Str", "c": "5%"}, {"t": "Space"}, {"t": "Math", "c": [{"t": "InlineMath"}, "x^2"]}]},
    {"t": "Figure", "c": [["fig-a", [], []], [None, [{"t": "Plain", "c": [{"t": "Str", "c": "Growth."}]}]],
                          [{"t": "Plain", "c": [{"t": "Image", "c": [["", [], [["page", "2"], ["width", "80mm"], ["crop-bottom", "2mm"], ["autocrop", "true"], ["original", "/x/main_figures.mff"]]], [], ["assets/abc123.pdf", ""]]}]}]]},
    {"t": "Div", "c": [["tbl-b", [], []], [{"t": "Table", "c": [["", [], []], [None, [{"t": "Plain", "c": [{"t": "Str", "c": "Counts."}]}]],
                                                                  [[{"t": "AlignDefault"}, {"t": "ColWidthDefault"}], [{"t": "AlignDefault"}, {"t": "ColWidthDefault"}]],
                                                                  [["", [], []], [[["", [], []], [[["", [], []], {"t": "AlignDefault"}, 1, 1, [{"t": "Plain", "c": [{"t": "Str", "c": "Tree"}]}]],
                                                                                                  [["", [], []], {"t": "AlignDefault"}, 1, 1, [{"t": "Plain", "c": [{"t": "Str", "c": "Count"}]}]]]]]],
                                                                  [[["", [], []], 0, [], [[["", [], []], [[["", [], []], {"t": "AlignDefault"}, 1, 1, [{"t": "Plain", "c": [{"t": "Str", "c": "A"}]}]],
                                                                                                         [["", [], []], {"t": "AlignRight"}, 1, 1, [{"t": "Plain", "c": [{"t": "Str", "c": "1"}]}]]]]]]],
                                                                  [["", [], []], []]]}]]},
    {"t": "Para", "c": [{"t": "Span", "c": [["eq-c", [], []], [{"t": "Math", "c": [{"t": "DisplayMath"}, "E = mc^2"]}]]}]},
]}


def test_copy_as_latex():
    from prose import latexout
    tex = latexout.latex_of(SAMPLE)
    assert tex.startswith("\\title{Leaves}\n\n\\section{Introduction}\\label{sec-intro}")
    assert "Trees \\citep{smith2020, doe2019} \\citet{smith2020} in Fig.~\\ref{fig-a} cost 5\\% $x^2$" in tex
    # (the figure: its own file's name, a mosaic document's drawing as its .pdf; no export scaffolding)
    assert "\\includegraphics[page=2,trim=0 2mm 0 0mm,clip]{main_figures.pdf}" in tex and "\\makebox" not in tex
    assert "\\caption{Growth.}\n\\label{fig-a}" in tex
    assert "FloatBarrier" not in tex and "secnumdepth" not in tex
    # (the table: booktabs in a table float, the column's alignment from its cells)
    assert "\\begin{table}[tbp]\n\\centering\n\\caption{Counts.}" in tex and "\\label{tbl-b}" in tex
    assert "\\begin{tabular}{@{}lr@{}}\n\\toprule\nTree & Count \\\\\n\\midrule\nA & 1 \\\\\n\\bottomrule\n\\end{tabular}" in tex
    assert "longtable" not in tex
    assert "\\begin{equation}\nE = mc^2\n\\label{eq-c}\n\\end{equation}" in tex
    assert original_unchanged(SAMPLE)


def original_unchanged(doc):
    return json.dumps(doc).count("assets/abc123.pdf") == 1


def test_citation_forms_as_natbib():
    """B1's citation forms (pandoc's citationMode, prefix and suffix) come out as natbib's commands."""
    from prose import latexout, pandoc_io
    pd = pandoc_io.md_to_json("A @smith2020 says. B [-@smith2020]. C [see @smith2020, p. 3]. D [@a; @b].")
    tex = latexout.latex_of(pd)
    assert "\\citet{smith2020}" in tex and "\\citeyearpar{smith2020}" in tex and "\\citep[see][p.~3]{smith2020}" in tex and "\\citep{a, b}" in tex
    # (author only: Span.cite-author round the Cite, citeforms.js; the citeforms filter writes \\citeauthor)
    pd["blocks"][0]["c"] += [{"t": "Space"}, {"t": "Span", "c": [["", ["cite-author"], []], [pandoc_io.md_to_json("@doe2019")["blocks"][0]["c"][0]]]}]
    assert "\\citeauthor{doe2019}" in latexout.latex_of(pd)


def test_index_entries_copy_as_index():
    """Insert ▸ Index Entry's words copy with their \\index{term!sub} after them (index.lua)."""
    from prose import latexout
    para = [{"t": "Str", "c": "The"}, {"t": "Space"},
            {"t": "Span", "c": [["", ["indexentry"], [["term", "almond"], ["sub", "UCB-1"]]], [{"t": "Str", "c": "almond"}]]}]
    tex = latexout.latex_of({"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [{"t": "Para", "c": para}]})
    assert tex.strip() == "The almond\\index{almond!UCB-1}"


def test_pasted_citation_forms():
    """natbib's commands pasted: \\citet in the sentence, \\citeyearpar year only, \\citeauthor author only
    (pandoc reads it as \\citet: the Cite goes in Span.cite-author), \\citep with text before and after."""
    from prose import latexin
    got = latexin.from_text(r"\citet{a} \citep[see][Fig. 3]{a} \citeyearpar{a} \citeauthor{a}", [], ["a"], None)
    inl = [x for x in got["pandoc"]["blocks"][0]["c"] if x["t"] != "Space"]
    assert [x["c"][0][0]["citationMode"]["t"] for x in inl[:3]] == ["AuthorInText", "NormalCitation", "SuppressAuthor"]
    assert inl[3]["t"] == "Span" and inl[3]["c"][0][1] == ["cite-author"] and inl[3]["c"][1][0]["t"] == "Cite"
    assert got["report"]["took"]["citations"] == 4


def test_copy_then_paste_back():
    """What Copy as LaTeX writes, pasted back: the same heading, citations, figure legend, table and equation."""
    from prose import latexin, latexout
    tex = latexout.latex_of(SAMPLE)
    got = latexin.from_text(tex)
    pd = got["pandoc"]
    assert len(of(pd, "Header")) == 1   # (its id only where something refers to it)
    keys = [c["c"][0][0]["citationId"] for c in of(pd, "Cite")]
    assert keys[:3] == ["smith2020", "smith2020", "fig-a"]
    assert [t["c"][0][0] for t in of(pd, "Table")] == ["tbl-b"]
    assert any(s["c"][0][0] == "eq-c" for s in of(pd, "Span"))
    assert got["report"]["pictures"] == ["main_figures.pdf"]
