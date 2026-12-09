"""References inside a figure's legend, in every export that goes through the filter (the pages and
PDF in Typst, LaTeX, Word): a reference to another figure (GitHub issue #1: the filter stopped with
"attempt to index a nil value (local 'place')", since the legend's words are also the picture's
description, which the filter reached without a place in a sentence)."""
import json
import os
import re
import zipfile

import pytest

from prose import journals, pandoc_io

API = [1, 23, 1]


def s(text):
    out = []
    for i, w in enumerate(text.split(" ")):
        if i:
            out.append({"t": "Space"})
        out.append({"t": "Str", "c": w})
    return out


def cite(key, mode="NormalCitation"):
    """A citation or cross-reference, as the editor writes one (editor/src/pandoc.js)."""
    return {"t": "Cite", "c": [[{"citationId": key, "citationPrefix": [], "citationSuffix": [], "citationMode": {"t": mode},
                                 "citationNoteNum": 0, "citationHash": 0}], [{"t": "Str", "c": f"@{key}"}]]}


def figure(fid, caption):
    """A figure as the editor writes one: its legend also the picture's description."""
    img = {"t": "Image", "c": [["", [], [["page", "1"], ["width", "40mm"], ["pin", "true"]]], json.loads(json.dumps(caption)),
                               ["assets/fig.png", ""]]}
    return {"t": "Figure", "c": [[fid, [], []], [None, [{"t": "Plain", "c": caption}]], [{"t": "Plain", "c": [img]}]]}


def para(*parts):
    out = []
    for p in parts:
        out += s(p) if isinstance(p, str) else [p]
    return {"t": "Para", "c": out}


REFS = [{"id": k, "type": "article-journal", "title": f"A study of {k[:-4]}", "author": [{"family": k[:-4].title(), "given": "Ann"}],
         "issued": {"date-parts": [[int(k[-4:])]]}, "container-title": "Plant Journal"} for k in ("jones2019", "smith2020", "brown2021")]


def xref_doc(cites):
    """Issue #1's reproduction: a second figure's legend refers to the first; with cites, the text
    cites a reference too (citeproc on)."""
    blocks = [para("See", {"t": "Space"}, cite("fig-a", "AuthorInText"), "."),
              figure("fig-a", s("First figure.")),
              figure("fig-b", s("Second figure, as in") + [{"t": "Space"}, cite("fig-a", "AuthorInText"), {"t": "Str", "c": "."}])]
    if cites:
        blocks.insert(0, para("Body cites", {"t": "Space"}, cite("jones2019"), "."))
    return {"pandoc-api-version": API, "meta": {}, "blocks": blocks}


def refs_file(tmp_path):
    path = tmp_path / "refs.json"
    path.write_text(json.dumps(REFS), encoding="utf-8")
    return str(path)


def picture(tmp_path):
    from PIL import Image
    os.makedirs(tmp_path / "assets", exist_ok=True)
    Image.new("RGB", (40, 20), "grey").save(tmp_path / "assets" / "fig.png")


def typst_pdf_text(tmp_path, src):
    import pypdfium2 as pdfium
    import typst
    path = tmp_path / "main.typ"
    path.write_text(src, encoding="utf-8")
    pdf = pdfium.PdfDocument(typst.compile(str(path), root=str(tmp_path), format="pdf"))
    return "\n".join(page.get_textpage().get_text_range() for page in pdf).replace("\r", "")


@pytest.mark.parametrize("cites", [False, True])
def test_legend_refers_to_another_figure_pages(tmp_path, cites):
    picture(tmp_path)
    key = "nature"
    refs = refs_file(tmp_path) if cites else None
    src = pandoc_io.json_to_typst(xref_doc(cites), key, journals.typst_variables(key, False, {}), refs,
                                  journals.journal(key)["csl"] if cites else None, cwd=str(tmp_path))
    assert re.search(r"caption: \[Second figure, as in #ref\(<fig-a>, supplement: \[Fig\.\]\);\.\]", src), src[-1500:]
    text = typst_pdf_text(tmp_path, src)
    assert "as in Fig. 1." in text.replace(" ", " "), text


@pytest.mark.parametrize("cites", [False, True])
def test_legend_refers_to_another_figure_latex(tmp_path, cites):
    key = "nature"
    if cites:
        tex = pandoc_io.json_to_latex(xref_doc(True), key, {}, refs_path=refs_file(tmp_path), csl=journals.journal(key)["csl"])
    else:
        tex = pandoc_io.json_to_latex(xref_doc(False), key, {})
    assert "\\caption{Second figure, as in Fig.~\\ref{fig-a}.}\\label{fig-b}" in tex, tex[-1500:]


@pytest.mark.parametrize("cites", [False, True])
def test_legend_refers_to_another_figure_word(tmp_path, cites):
    picture(tmp_path)
    key = "nature"
    out = tmp_path / "out.docx"
    pandoc_io.json_to_docx(xref_doc(cites), str(out), key, refs_file(tmp_path) if cites else None,
                           journals.journal(key)["csl"] if cites else None, cwd=str(tmp_path))
    with zipfile.ZipFile(out) as z:
        xml = z.read("word/document.xml").decode("utf-8").replace(" ", " ")
    text = "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", xml))
    assert "Second figure, as in Fig. 1." in text, text
    assert "@fig-a" not in xml, "the picture's description too"
