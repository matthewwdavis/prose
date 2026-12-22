"""An export without its figures' pictures, their legends, or both (settings leavePictures and
leaveLegends: exporting.with_figure_choices, prose.lua leave_out_figures), in PDF, Word and LaTeX: the
main text's, Extended Data and supplementary figures alike, the text's references as they were, the
legends where the journal's manuscripts have them, and nothing left where a figure was."""
import json
import os
import re
import subprocess
import sys
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
NODE = os.environ.get("NODE", "node")

from prose import exporting, journals, pandoc_io  # noqa: E402
from test_columns import pictures  # noqa: E402

DOC = """---
title: "Leaf area"
---

# Results

Trees die, as @fig-main01 shows; see @fig-main02, @fig-supp01, @fig-ed01 and @tbl-main01.

![Main one. []{.prose-panel} More of one.](assets/narrow.pdf){#fig-main01 width="85mm" height="60mm"}

::: {#tbl-main01}
| A | B |
|---|---|
| 1 | 2 |

: Main table.
:::

# Discussion

![Main two.](assets/wide.pdf){#fig-main02 width="170mm" height="70mm"}

Under the heading.

# Extended figures

![Extended one.](assets/narrow.pdf){#fig-ed01 part="extended" width="85mm" height="60mm"}

::: {.pagebreak}
:::

# Supplementary Figures

![Supp one.](assets/narrow.pdf){#fig-supp01 width="85mm" height="60mm"}
"""
LEGENDS = ["Main one.", "Main two.", "Extended one.", "Supp one."]
# (one whose manuscripts list the legends at the end, one that doesn't say, the in-house one in two
# columns with its figures repeated at the end)
KEYS = ["nature", "pnas", "biorxiv_house"]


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
    pictures(w.dir)
    yield w
    w.close()


def document(key):
    out = subprocess.run([NODE, os.path.join(ROOT, "editor", "tools", "parts-json.mjs")],
                         input=json.dumps({"pandoc": pandoc_io.md_to_json(DOC), "journal": journals.public()[key], "convert": False}),
                         capture_output=True, text=True, encoding="utf-8", check=True).stdout
    return json.loads(out)["pandoc"]


def flat(t):
    return re.sub(r"\s+", " ", re.sub("[\u00a0~\u200b\u2060\ufffe]", " ", t)).strip()


def made(ws, tmp_path, key, kind, pictures_out, legends_out):
    """The export: (its text, how many figures' pictures are in it)."""
    settings = {"journal": key, "leavePictures": pictures_out, "leaveLegends": legends_out}
    if kind == "docx":
        out = str(tmp_path / "x.docx")
        exporting.export_docx(ws, document(key), settings, [], out)
        with zipfile.ZipFile(out) as z:
            xml = z.read("word/document.xml").decode("utf-8")
            paras = re.findall(r"<w:p\b[^>]*>(?:(?!</w:p>).)*</w:p>", xml, re.S)
            return (flat(" ".join("".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", p)) for p in paras)),
                    len(re.findall(r"<w:drawing\b", xml)), xml)
    if kind == "latex":
        out = str(tmp_path / "x.zip")
        exporting.export_latex(ws, document(key), settings, [], out, build_pdf=False)
        with zipfile.ZipFile(out) as z:
            tex = z.read("manuscript/manuscript.tex").decode("utf-8")
            files = [n for n in z.namelist() if "/figures/" in n and not n.endswith("/")]
        body = tex[tex.index("Trees die"):]
        assert len(files) == (0 if pictures_out else 4), files
        return flat(body), len(set(re.findall(r"\\includegraphics\[[^\]]*\]\{(figures/[^}]*)\}", body))), tex
    import pypdfium2
    out = str(tmp_path / "x.pdf")
    exporting.export_pdf(ws, document(key), settings, [], out)
    # (read whole, not left open: on Windows an open file can't be exported over again)
    with open(out, "rb") as fh:
        raw = fh.read()
    doc = pypdfium2.PdfDocument(raw)
    text = flat(" ".join(doc[i].get_textpage().get_text_bounded() for i in range(len(doc))))
    return text, None if not pictures_out else 0, raw


@pytest.mark.parametrize("kind", ["pdf", "docx", "latex"])
@pytest.mark.parametrize("key", KEYS)
def test_pictures_out_legends_where_the_journal_has_them(ws, tmp_path, key, kind):
    t, pics, raw = made(ws, tmp_path, key, kind, True, False)
    assert pics == 0
    for legend in LEGENDS:
        assert t.count(legend) == 1, (legend, t)
    label = journals.public()[key]["label"]
    assert re.search(re.escape(label) + r" 1[^A-Za-z]*(?:textbar\{\})?[^A-Za-z]*(?:textbf\{)?Main one\.", t), t
    assert "??" not in t and "\\ref{fig" not in t, "the text's references to them are text"
    at_the_end = key == "nature"
    assert ("Figure legends" in t) == at_the_end
    if at_the_end:
        assert t.index("Figure legends") > t.index("Under the heading.") and t.index("Main one.") > t.index("Figure legends")
        assert "Extended figures" not in t and "Supplementary Figures" not in t, "no heading left with nothing under it"
    else:
        # (each where its figure was: under its heading, not between a heading and its paragraph)
        assert t.index("Trees die") < t.index("Main one.") < t.index("Discussion") < t.index("Under the heading.") < t.index("Main two.") \
            < t.index("Extended figures") < t.index("Extended one.") < t.index("Supp one.")


@pytest.mark.parametrize("kind", ["pdf", "docx", "latex"])
@pytest.mark.parametrize("key", KEYS)
def test_legends_out_pictures_keep_their_number(ws, tmp_path, key, kind):
    t, pics, raw = made(ws, tmp_path, key, kind, False, True)
    assert pics in (4, None)
    for words in [*LEGENDS, "More of one"]:
        assert words not in t, (words, t)
    label = journals.public()[key]["label"]
    # (the label alone, no " |" or full stop after it)
    assert re.search(re.escape(label) + r" 1(?! ?[|.\d])", t), t
    if kind == "docx":
        assert "More of one" not in raw, "nor hidden in the picture's description"


@pytest.mark.parametrize("kind", ["pdf", "docx", "latex"])
@pytest.mark.parametrize("key", KEYS)
def test_both_out_leaves_nothing_but_the_references(ws, tmp_path, key, kind):
    t, pics, raw = made(ws, tmp_path, key, kind, True, True)
    assert pics == 0
    for words in [*LEGENDS, "More of one", "Extended figures", "Supplementary Figures", "Figure legends", "??"]:
        assert words not in t, (words, t)
    refs = {"nature": ("Figs. 1", "Fig. 1"), "pnas": ("Figs. 1", "Fig. 1"), "biorxiv_house": ("Figs. 1", "Fig. 1")}[key]
    assert any(r in t for r in refs), t
    assert "Main table." in t and "Under the heading." in t
    if kind == "docx":
        assert not re.search(r'<w:br w:type="page"', raw), "no page break left where only figures were"


def test_the_figures_whole_by_default_and_the_document_untouched(ws, tmp_path):
    doc = document("nature")
    before = json.dumps(doc)
    assert exporting.with_figure_choices(doc, {"journal": "nature"}) is doc
    exporting.with_figure_choices(doc, {"journal": "nature", "leavePictures": True})
    assert json.dumps(doc) == before
    t, pics, _ = made(ws, tmp_path, "nature", "docx", False, False)
    assert pics == 4 and all(x in t for x in LEGENDS)


def test_a_supplement_of_its_own_keeps_its_legends_in_place(ws, tmp_path):
    """Nature lists a manuscript's legends at the end; a supplement's stay where its figures were."""
    d = document("nature")
    d["meta"]["prose-part"] = {"t": "MetaString", "c": "supplement"}
    out = str(tmp_path / "s.docx")
    exporting.export_docx(ws, d, {"journal": "nature", "leavePictures": True}, [], out)
    with zipfile.ZipFile(out) as z:
        t = flat("".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", z.read("word/document.xml").decode())))
    assert "Figure legends" not in t and "Supp one." in t


def test_latex_without_pictures_compiles(ws, tmp_path):
    from prose.tools import tool
    if not (tool("tectonic") or os.path.exists(os.path.join(os.path.dirname(sys.executable), "tectonic"))):
        pytest.skip("Tectonic isn't installed")
    for n, choice in enumerate(({"leavePictures": True}, {"leaveLegends": True}, {"leavePictures": True, "leaveLegends": True})):
        res = exporting.export_latex(ws, document("biorxiv_house"), {"journal": "biorxiv_house", **choice}, [], str(tmp_path / f"{n}.zip"))
        assert res["pdf"], (choice, res["log"][-1500:])


def test_packages_separate_figures_leave_no_broken_reference(ws):
    """The Submission Package's figures as files of their own: the manuscript's references to them had
    nothing to point at (Typst stopped; LaTeX printed ??)."""
    d = document("nature")
    d["meta"]["prose-figures"] = {"t": "MetaString", "c": "separate"}
    tex = pandoc_io.json_to_latex(d, "nature", {})
    assert "\\ref{fig" not in tex and "Fig" in tex
    import typst
    src = pandoc_io.json_to_typst(d, "nature", journals.typst_variables("nature", False, {}, None, None), cwd=ws.dir)
    path = os.path.join(ws.dir, "separate.typ")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(src)
    assert typst.compile(path, root=ws.dir, format="pdf")
