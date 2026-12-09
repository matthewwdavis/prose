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


# A citation in a figure's legend (GitHub issue #2: the pages stopped with "label `<smith2020>` does
# not exist", as the legend went to Typst written by the filter, where citeproc never saw it; LaTeX
# printed "[@smith2020]"). Every route numbers it where the legend stands in the document, in reading
# order with the text's citations, and lists it with the rest: Word (a legend there is the document's
# own caption) did so already. A journal's own order, text first, then the legends (Nature, Science),
# follows from where the legends are: a manuscript's legends come after its text (the Submission
# Package's figures as files: prose-figures "separate").

def cited_legend_doc(author_only=False):
    legend = s("Growth of the trees, after") + [{"t": "Space"}, cite("smith2020")]
    legend[-1]["c"][0][0]["citationSuffix"] = [{"t": "Str", "c": ","}, {"t": "Space"}] + s("Fig. 3")
    legend.append({"t": "Str", "c": "."})
    if author_only:   # (as the editor writes one: citeforms.js)
        legend += [{"t": "Space"}] + s("As") + [{"t": "Space"}, {"t": "Span", "c": [["", ["cite-author"], []], [cite("brown2021", "AuthorInText")]]},
                                               {"t": "Str", "c": "."}]
    return {"pandoc-api-version": API, "meta": {}, "blocks": [
        para("Body cites", {"t": "Space"}, cite("jones2019"), "."),
        figure("fig-a", legend),
        para("Later cites", {"t": "Space"}, cite("brown2021"), ".")]}


def in_order(text, *words):
    at = [text.find(w) for w in words]
    return all(a >= 0 for a in at) and at == sorted(at)


def test_legend_citation_on_the_pages_numbered(tmp_path):
    picture(tmp_path)
    key = "nature"
    src = pandoc_io.json_to_typst(cited_legend_doc(), key, journals.typst_variables(key, False, {}), refs_file(tmp_path),
                                  journals.journal(key)["csl"], cwd=str(tmp_path))
    assert "@smith2020" not in src and "PROSECITE" not in src
    # (Nature's superscript numbers: the legend's the second, between the text's)
    assert "Body cites#super[1]." in src and "Later cites#super[3]." in src
    # (the text after it as the text's own citations have it)
    assert "caption: [Growth of the trees, after#super[2, Fig. 3].]" in src, src[-2500:]
    text = typst_pdf_text(tmp_path, src)
    assert in_order(text, "A study of jones", "A study of smith", "A study of brown"), text


def test_legend_citation_on_the_pages_author_year(tmp_path):
    picture(tmp_path)
    key = "genome_research"
    src = pandoc_io.json_to_typst(cited_legend_doc(author_only=True), key, journals.typst_variables(key, False, {}), refs_file(tmp_path),
                                  journals.journal(key)["csl"], cwd=str(tmp_path))
    assert "@smith2020" not in src and "@brown2021" not in src
    text = " ".join(typst_pdf_text(tmp_path, src).split())
    assert "Growth of the trees, after (Smith 2020, Fig. 3). As Brown." in text, text
    assert "A study of smith" in text


def test_legend_citation_in_latex(tmp_path):
    key = "nature"
    tex = " ".join(pandoc_io.json_to_latex(cited_legend_doc(), key, {}).split())
    assert "\\caption{Growth of the trees, after \\citep[Fig. 3]{smith2020}.}\\label{fig-a}" in tex, tex[-1500:]
    # (a journal with no BibTeX style of its own: the citations written out, as on the pages)
    tex = pandoc_io.json_to_latex(cited_legend_doc(), key, {}, refs_path=refs_file(tmp_path), csl=journals.journal(key)["csl"])
    assert "\\caption{Growth of the trees, after\\textsuperscript{2, Fig. 3}.}" in " ".join(tex.split()), tex[-2500:]
    assert in_order(tex, "A study of jones", "A study of smith", "A study of brown")


def test_legend_citation_in_word(tmp_path):
    picture(tmp_path)
    key = "nature"
    out = tmp_path / "out.docx"
    pandoc_io.json_to_docx(cited_legend_doc(), str(out), key, refs_file(tmp_path), journals.journal(key)["csl"], cwd=str(tmp_path))
    with zipfile.ZipFile(out) as z:
        xml = z.read("word/document.xml").decode("utf-8")
    text = "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", xml))
    assert "after2, Fig. 3." in text and "@smith2020" not in xml, text
    assert in_order(text, "A study of jones", "A study of smith", "A study of brown")


@pytest.mark.skipif(not __import__("shutil").which("tectonic") and not os.path.exists(
    os.path.join(os.path.dirname(__import__("sys").executable), "tectonic")), reason="Tectonic isn't installed")
def test_legend_citation_latex_compiles(tmp_path):
    """The LaTeX package with natbib's citation in a legend: compiled, every citation found."""
    from prose import exporting
    picture(tmp_path)

    class WS:
        dir = str(tmp_path)
        renderer = None
        assets = str(tmp_path / "assets")

        def asset_path(self, name):
            return os.path.join(self.assets, name)

        def png_copy(self, name, *_):
            return name
    import pypdfium2 as pdfium
    res = exporting.export_latex(WS(), cited_legend_doc(), {"journal": "general", "cites": True}, REFS, str(tmp_path / "x.zip"))
    assert res["pdf"], res["log"][-1500:]
    with zipfile.ZipFile(tmp_path / "x.zip") as z:
        pdf = pdfium.PdfDocument(z.read("manuscript/manuscript.pdf"))
    text = " ".join(" ".join(page.get_textpage().get_text_range() for page in pdf).split())
    # (natbib's numbers: the legend's the second; its reference in the list, between the text's two)
    assert "Growth of the trees, after [2, Fig. 3]." in text, text
    assert in_order(text, "A study of jones", "A study of smith", "A study of brown"), text


TABLES_MD = """Body cites [@jones2019].

::: {#tbl-a}
| Tree | Height |
|------|--------|
| A    | 4 [@brown2021] |

: Heights, after [@smith2020].
:::

::: {#stbl-b}
| Tree | Width |
|------|-------|
| A    | 2     |

: Widths, after [@lee2018].
:::

::: {#sdata-c .data-file name="trees.csv"}
Every tree measured [@kim2017].
:::

Later [@park2016].
"""
MORE = ["lee2018", "kim2017", "park2016"]


def test_table_and_data_file_citations_on_the_pages_and_in_word(tmp_path):
    """A floating table (its caption and a cell), a supplementary table and a data file's legend are
    written as Typst of the filter's own too; their citations numbered as Word numbers them: a
    table's caption before its rows."""
    refs = tmp_path / "refs.json"
    refs.write_text(json.dumps(REFS + [{**REFS[0], "id": k, "title": f"A study of {k[:-4]}", "author": [{"family": k[:-4].title(), "given": "Ann"}],
                                        "issued": {"date-parts": [[int(k[-4:])]]}} for k in MORE]), encoding="utf-8")
    doc = json.loads(pandoc_io.run(["-f", "markdown", "-t", "json"], TABLES_MD))
    key = "nature"
    order = [f"A study of {k}" for k in ("jones", "smith", "brown", "lee", "kim", "park")]
    src = pandoc_io.json_to_typst(doc, key, journals.typst_variables(key, False, {}), str(refs), journals.journal(key)["csl"], cwd=str(tmp_path))
    assert "@" not in re.sub(r"(?s)^.*?Body cites", "", src).split("A study of jones")[0], "every citation formatted"
    assert "caption: [Heights, after#super[2].]" in src and "[4#super[3]]" in src
    assert "Widths, after#super[4]." in src and "measured#super[5]." in src and "Later#super[6]." in src
    assert in_order(typst_pdf_text(tmp_path, src), *order)
    out = tmp_path / "out.docx"
    pandoc_io.json_to_docx(doc, str(out), key, str(refs), journals.journal(key)["csl"], cwd=str(tmp_path))
    with zipfile.ZipFile(out) as z:
        text = "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", z.read("word/document.xml").decode("utf-8")))
    assert in_order(text, *order), "Word numbers them alike"


def test_latex_list_of_figures_entry_without_citations():
    """LaTeX's List of Figures has each legend's title (its short caption): a reference to a figure
    as in the legend, a citation left out (\\cite there would number its reference where the list
    is printed, before the text's)."""
    def title(*parts):
        return [{"t": "Span", "c": [["", ["prose-legend-title"], []], list(parts)]}, {"t": "Space"}] + s("Panels follow.")
    doc = {"pandoc-api-version": API, "meta": {}, "blocks": [
        figure("fig-a", title(*s("Trees grown as before"), {"t": "Space"}, cite("smith2020"), {"t": "Str", "c": "."})),
        figure("fig-b", title(*s("The trees of"), {"t": "Space"}, cite("fig-a", "AuthorInText"), {"t": "Str", "c": "."}))]}
    tex = " ".join(pandoc_io.json_to_latex(doc, "pnas", {}).split())
    assert "\\caption[{Trees grown as before}]{Trees grown as before \\citep{smith2020}. Panels follow.}\\label{fig-a}" in tex, tex[-1500:]
    assert "\\caption[{The trees of Fig.~\\ref{fig-a}}]{The trees of Fig.~\\ref{fig-a}. Panels follow.}\\label{fig-b}" in tex, tex[-1500:]
