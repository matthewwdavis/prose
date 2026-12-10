"""A legend's automatic pieces set by hand (editor/src/legendlabels.js): a figure's or table's label
in its own words or taken out, a panel label in its own words or taken out. Printed exactly as set on
the pages, in Word and in LaTeX; the other figures numbered as before and references to them the
journal's; back as they were from prose's own Word and LaTeX files."""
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

from prose import journals, pandoc_io  # noqa: E402

DOC = """---
title: "Leaf area"
---

# Results

Trees die (@fig-a, @fig-b, @fig-c, @fig-d and @tbl-a).

![Trees. [a,]{.prose-panel-label panel="a"} Height. []{.prose-panel-label panel="b" off="true"} Width.](assets/22222222.png){#fig-a width="40mm" height="20mm"}

![Leaves. [(i)]{.prose-panel-label panel="a" text="(i)"} Upper side.](assets/22222222.png){#fig-b own-label="Figure S9." width="40mm" height="20mm"}

![Roots in section.](assets/22222222.png){#fig-c own-label="" width="40mm" height="20mm"}

![Bark.](assets/22222222.png){#fig-d width="40mm" height="20mm"}

::: {#tbl-a own-label="Table S4."}
| A | B |
|---|---|
| 1 | 2 |

: Sites.
:::
"""


def editor(key, doc=DOC):
    pd = pandoc_io.md_to_json(doc)
    out = subprocess.run([NODE, os.path.join(ROOT, "editor", "tools", "parts-json.mjs")],
                         input=json.dumps({"pandoc": pd, "journal": journals.public()[key], "convert": False}),
                         capture_output=True, text=True, encoding="utf-8", check=True).stdout
    return json.loads(out)


def flat(t):
    return re.sub(r"\s+", " ", re.sub("[ ~]", " ", t)).strip()


def pdf_text(data) -> str:
    import pypdfium2
    doc = pypdfium2.PdfDocument(data)
    return flat(" ".join(doc[i].get_textpage().get_text_range() for i in range(len(doc))))


def assert_as_set(text, where):
    """Nature's legends as set: Fig. 1's b taken out, Fig. 2 in its own words with its own (i), Fig. 3
    with none, Fig. 4 numbered as before; Table S4; the text's references the journal's."""
    # (its a in the legend style the tool sets, its b taken out)
    assert re.search(r"Fig\. 1 \| Trees\. (?:a,|\(A\)) Height\. Width\.", text), (where, text[:3000])
    assert "Figure S9. Leaves. (i) Upper side." in text and "Fig. 2 |" not in text, (where, text[:3000])
    assert "Roots in section." in text and "Fig. 3 |" not in text, where
    assert "Fig. 4 | Bark." in text, where
    assert "Table S4. Sites." in text and "Table 1." not in text, where
    assert "Figs. 1–4" in text or "Fig. 2" in text, (where, text[:600])


@pytest.fixture(scope="module")
def ws(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("legend-labels")
    old = os.environ.get("PROSE_CACHE")
    os.environ["PROSE_CACHE"] = str(tmp / "cache")
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.workspace
    importlib.reload(prose.workspace)
    from PIL import Image
    w = prose.workspace.Workspace()
    Image.new("RGB", (472, 236), (90, 140, 200)).save(os.path.join(w.assets, "22222222.png"), dpi=(300, 300))
    yield w
    w.close()
    if old is None:
        os.environ.pop("PROSE_CACHE", None)
    else:
        os.environ["PROSE_CACHE"] = old


@pytest.fixture(scope="module")
def nature():
    return editor("nature")


def test_the_editor_keeps_them_and_numbers_the_others_as_before(nature):
    assert nature["numbers"]["fig-d"] == "fig:4" and nature["numbers"]["fig-b"] == "fig:2"
    assert nature["labels"]["fig-b"] == "Fig. 2", "references to it: the journal's"
    exp = json.dumps(nature["pandoc"])
    assert '["own-label", "Figure S9."]' in exp and '["own-label", ""]' in exp and '["own-label", "Table S4."]' in exp


def test_the_pages_print_them_as_set(ws, nature, tmp_path):
    from prose import exporting
    out = str(tmp_path / "m.pdf")
    exporting.export_pdf(ws, nature["pandoc"], {"journal": "nature"}, [], out)
    with open(out, "rb") as fh:
        assert_as_set(pdf_text(fh.read()), "pages")


def test_word_prints_them_as_set_and_reads_them_back(ws, nature, tmp_path):
    from prose import exporting
    path = str(tmp_path / "m.docx")
    exporting.export_docx(ws, nature["pandoc"], {"journal": "nature"}, [], path)
    with zipfile.ZipFile(path) as z:
        xml = z.read("word/document.xml").decode("utf-8")
    paras = [flat("".join(re.findall(r"<w:t(?: [^>]*)?>([^<]*)</w:t>", p))) for p in re.findall(r"<w:p[ >].*?</w:p>", xml, re.S)]
    assert_as_set(" ".join(paras), "Word")
    # (opened again: each one's own again, its words out of its legend)
    back = pandoc_io.docx_to_json(path, str(tmp_path / "media"))
    own, caps = {}, {}

    def walk(blocks):
        for b in blocks:
            if b["t"] == "Figure":
                img = next(x for blk in b["c"][2] for x in blk.get("c") or [] if isinstance(x, dict) and x.get("t") == "Image")
                key = flat(pandoc_io._plain_key(b["c"][1][1]))
                own[key[:6]] = dict(img["c"][0][2]).get("own-label")
                caps[key[:6]] = key
            elif b["t"] == "Table":
                key = pandoc_io._plain_key(b["c"][1][1])
                own[key[:6]] = dict(b["c"][0][2]).get("own-label")
                caps[key[:6]] = key
            elif b["t"] == "Div":
                walk(b["c"][1])
    walk(back["blocks"])
    assert own.get("Leaves") == "Figure S9." and caps["Leaves"].startswith("Leaves."), (own, caps)
    assert own.get("Rootsi") == "", own
    assert own.get("Sites.") == "Table S4.", own
    assert own.get("Fig.1|") is None and own.get("Fig.4|") is None, "the journal's: none of their own"


@pytest.mark.parametrize("key", ["nature", "science"])
def test_latex_writes_them_as_set_and_reads_them_back(ws, key, tmp_path):
    from prose import exporting, latexin
    got = editor(key)
    path = str(tmp_path / "m.zip")
    try:
        exporting.export_latex(ws, got["pandoc"], {"journal": key}, [], path, build_pdf=False)
    except FileNotFoundError as e:
        pytest.skip(str(e))
    with zipfile.ZipFile(path) as z:
        tex = z.read("manuscript/manuscript.tex").decode("utf-8")
    assert "\\def\\proseownlabel{Figure S9.}" in tex and re.search(r"\\caption\[[^\]]*\]\{\\textbf\{Figure S9\.\}\s+(?:\\textbf\{)?Leaves\.", tex)
    assert "\\def\\proseowntablelabel{Table S4.}" in tex and re.search(r"\\caption\[[^\]]*\]\{\\textbf\{Table S4\.\}\s+(?:\\textbf\{)?Sites\.", tex)
    assert tex.count("labelformat=empty,labelsep=none") == 3
    assert "Height. Width." in flat(tex) and "(i)" in tex
    opened = latexin.open_project(path, ws)
    back, report = opened["pandoc"], opened["report"]
    own = {}

    def walk(blocks):
        for b in blocks:
            if b["t"] == "Figure":
                img = next(x for blk in b["c"][2] for x in blk.get("c") or [] if isinstance(x, dict) and x.get("t") == "Image")
                own[b["c"][0][0] or pandoc_io._plain_key(b["c"][1][1])[:6]] = (dict(img["c"][0][2]).get("own-label"), pandoc_io._plain_key(b["c"][1][1]))
            elif b["t"] == "Table":
                own[b["c"][0][0]] = (dict(b["c"][0][2]).get("own-label"), pandoc_io._plain_key(b["c"][1][1]))
            elif b["t"] == "Div":
                walk(b["c"][1])
    walk(back["blocks"])
    labels = sorted(((v[0] if v[0] is not None else "-"), v[1][:8]) for v in own.values())
    assert ("Figure S9.", "Leaves.(") in labels and ("", "Rootsins") in labels and ("Table S4.", "Sites.") in labels, labels
    assert ("-", "Bark.") in labels and sum(1 for v in own.values() if v[0] is None) == 2, labels
    assert report["took"]["figures"] == 4, "prose's own figures placed again (\\makebox read as the picture)"


def test_latex_compiles_and_prints_them_as_set(ws, tmp_path):
    from prose import exporting
    from prose.tools import tool
    if not tool("tectonic"):
        pytest.skip("Tectonic isn't installed")
    got = editor("nature")
    path = str(tmp_path / "nature.zip")
    res = exporting.export_latex(ws, got["pandoc"], {"journal": "nature"}, [], path, build_pdf=True)
    assert res["pdf"], res.get("log", "")[-2000:]
    text = pdf_text(zipfile.ZipFile(path).read("manuscript/manuscript.pdf"))
    assert "Figure S9. Leaves. (i) Upper side." in text, text[:3000]
    assert "Roots in section." in text and not re.search(r"Fig(?:ure|\.) ?3\b[^0-9]", text.split("Roots in section.")[0][-40:])
    assert "Table S4. Sites." in text, text[:3000]
