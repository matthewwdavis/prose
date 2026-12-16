"""A word too long for a line (a URL, a DNA sequence, an accession) stays inside the print area in
every output (filters/longwords.lua, longwords.py): the pages and PDF (Typst, one column and two),
LaTeX (the journals' classes and BibTeX styles too) and Word, in the body, headings, the title, table
cells, legends, footnotes and the reference list. The typing view's side is editor/tests/longwords.test.mjs."""
import json
import os
import re
import zipfile

import pypdfium2 as pdfium
import pytest
import typst

from prose import exporting, journals, pandoc_io
from prose.longwords import breakable_bib
from prose.tools import tool

SEQ = "ACGTTGCAAGCTTGCATGCCTGCAGGTCGACTCTAGAGGATCCCCGGGTACCGAGCTCGAATTCACTGGCCGTCGTTTTACAACGTCGTGACTGGG"
ID = "GCF_000001405.40_GRCh38.p14_genomic_annotation_release_110_reference_sequence_identifier"
URL = "https://www.ncbi.nlm.nih.gov/bioproject/PRJNA1234567/very_long_path_component_for_testing_overflow"
REFS = [{"id": "lopez2024", "type": "article-journal", "title": f"Roots in shade with {ID}", "author": [{"family": "Lopez", "given": "Ana"}],
         "container-title": "Plant Journal", "issued": {"date-parts": [[2024]]}, "volume": "12", "page": "1-10", "URL": URL}]


def inl(text):
    return [x for i, w in enumerate(text.split()) for x in ([{"t": "Space"}] if i else []) + [{"t": "Str", "c": w}]]


def head(text, kind=None):
    return {"t": "Header", "c": [1, ["", [f"prose-kind-{kind}"] if kind else [], []], inl(text)]}


def picture(folder):
    os.makedirs(os.path.join(folder, "assets"), exist_ok=True)
    src = os.path.join(folder, "fig.typ")
    with open(src, "w") as fh:
        fh.write("#set page(width: 80mm, height: 30mm, margin: 0pt)\n#rect(width: 100%, height: 100%, fill: rgb(200, 220, 240))")
    with open(os.path.join(folder, "assets", "fig.pdf"), "wb") as fh:
        fh.write(typst.compile(src, format="pdf"))


def sample():
    link = {"t": "Link", "c": [["", [], []], [{"t": "Str", "c": URL}], [URL, ""]]}
    note = {"t": "Note", "c": [{"t": "Para", "c": inl(f"A footnote with {SEQ}.")}]}
    cite = {"t": "Cite", "c": [[{"citationId": "lopez2024", "citationPrefix": [], "citationSuffix": [], "citationMode": {"t": "NormalCitation"},
                                 "citationNoteNum": 0, "citationHash": 0}], [{"t": "Str", "c": "[@lopez2024]"}]]}
    cell = lambda t: [["", [], []], {"t": "AlignDefault"}, 1, 1, [{"t": "Plain", "c": inl(t)}]]   # noqa: E731
    row = lambda cs: [["", [], []], [cell(c) for c in cs]]   # noqa: E731
    table = {"t": "Div", "c": [["tbl-long", [], []], [{"t": "Table", "c": [["", [], []], [None, [{"t": "Plain", "c": inl(f"Accessions {ID}.")}]],
             [[{"t": "AlignDefault"}, {"t": "ColWidthDefault"}]] * 3, [["", [], []], [row(["Tree", "Sequence", "Accession"])]],
             [[["", [], []], 0, [], [row(["alder", SEQ, ID])]]], [["", [], []], []]]}]]}
    img = {"t": "Image", "c": [["", [], [["page", "1"], ["width", "80mm"]]], [], ["assets/fig.pdf", ""]]}
    fig = {"t": "Figure", "c": [["fig-long", [], []], [None, [{"t": "Plain", "c": inl(f"Growth. Reads of {SEQ} at") + [{"t": "Space"}, link]}]],
                                [{"t": "Plain", "c": [img]}]]}
    blocks = [head("Introduction", "introduction"),
              {"t": "Para", "c": inl(f"The sequence {SEQ} was read from") + [{"t": "Space"}, link, {"t": "Space"}] + inl(f"and filed as {ID}") + [note, {"t": "Space"}, cite]},
              {"t": "Para", "c": inl("The trees grew. " * 40)},
              head(f"Results {SEQ[:60]}", "results"), table, fig, {"t": "Para", "c": inl("The trees grew. " * 40)},
              head("Author contributions", "author_contributions"), {"t": "Para", "c": inl("All.")},
              head("References", "references")]
    return {"pandoc-api-version": [1, 23, 1], "meta": {"title": {"t": "MetaInlines", "c": inl(f"Long words {SEQ[:50]}")}}, "blocks": blocks}


def outside(data, key):
    """Characters printed outside the journal's text area: [(page, text near it)]."""
    m = journals.journal(key)["page"]["margin_mm"]
    left, right = m["left"] / 25.4 * 72, m["right"] / 25.4 * 72
    bad = []
    pdf = pdfium.PdfDocument(data)
    for i in range(len(pdf)):
        w = pdf[i].get_size()[0]
        tp = pdf[i].get_textpage()
        for k in range(tp.count_chars()):
            ch = tp.get_text_range(k, 1)
            if ch.strip():
                l, _, r, _ = tp.get_charbox(k)
                if r > w - right + 1.5 or l < left - 1.5:
                    bad.append((i + 1, tp.get_text_range(max(0, k - 20), 20)))
    return bad


@pytest.mark.parametrize("key", ["general", "biorxiv_house", "nature"])
def test_the_pages_keep_every_line_inside(tmp_path, key):
    picture(str(tmp_path))
    refs = tmp_path / "refs.json"
    refs.write_text(json.dumps(REFS), encoding="utf-8")
    src = pandoc_io.json_to_typst(sample(), key, journals.typst_variables(key, False, {}, None, None), str(refs),
                                  journals.journal(key)["csl"], cwd=str(tmp_path))
    (tmp_path / "main.typ").write_text(src, encoding="utf-8")
    data = typst.compile(str(tmp_path / "main.typ"), root=str(tmp_path), format="pdf")
    assert outside(data, key) == []
    text = "".join(pdfium.PdfDocument(data)[i].get_textpage().get_text_range() for i in range(len(pdfium.PdfDocument(data))))
    # (nothing added to the text: the sequence copied from the PDF is the sequence; the reference's URL printed)
    assert "​" not in text
    assert SEQ in re.sub(r"[\r\n￾-]", "", text)
    assert "PRJNA1234567" in text


def test_ordinary_words_are_left_alone(tmp_path):
    doc = {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [{"t": "Para", "c": inl("immunohistochemistry and phosphatidylinositol")}]}
    src = pandoc_io.json_to_typst(doc, "general", journals.typst_variables("general", False, {}, None, None), cwd=str(tmp_path))
    assert "immunohistochemistry and phosphatidylinositol" in src and "box(" not in src.split("immunohistochemistry")[1][:200]


class WS:
    def __init__(self, d):
        self.dir = str(d)
        self.renderer = None
        self.assets = os.path.join(self.dir, "assets")
        os.makedirs(self.assets, exist_ok=True)

    def asset_path(self, name):
        return os.path.join(self.assets, name)

    def png_copy(self, name, *_):
        return name


@pytest.mark.skipif(not tool("tectonic"), reason="Tectonic isn't installed")
@pytest.mark.parametrize("key", ["general", "biorxiv_house", "nature"])
def test_latex_has_no_overfull_lines(tmp_path, key):
    picture(str(tmp_path))
    out = tmp_path / "x.zip"
    res = exporting.export_latex(WS(tmp_path), sample(), {"journal": key, "cites": True}, REFS, str(out))
    assert res["pdf"], res["log"][-1500:]
    over = [float(x) for x in re.findall(r"Overfull \\hbox \(([\d.]+)pt too wide\)", res["log"])]
    assert not [x for x in over if x > 1], res["log"][-3000:]


def test_bibtex_titles_breakable_urls_as_they_are():
    bib = ("@article{a,\n  title = {Roots with\n    {GCF\\_000001405.40\\_GRCh38} and ACGTTGCAAGCTTGCATGCCTGCAGG and short words},\n"
           "  url = {https://www.ncbi.nlm.nih.gov/bioproject/PRJNA1234567/very_long_path},\n  doi = {10.1111/a.very.long.doi.identifier.2024}\n}\n")
    out = breakable_bib(bib)
    assert "ACGTTGCAAG\\allowbreak{}CTTGCATGCC\\allowbreak{}TGCAGG and short words" in out
    assert "GCF\\_\\allowbreak{}" in out and "Roots with" in out
    assert "url = {https://www.ncbi.nlm.nih.gov/bioproject/PRJNA1234567/very_long_path}" in out
    assert "doi = {10.1111/a.very.long.doi.identifier.2024}" in out
    assert breakable_bib("@article{b,\n  title = {Short title},\n}\n") == "@article{b,\n  title = {Short title},\n}\n"


def test_word_table_with_a_long_word_gets_fixed_widths(tmp_path):
    picture(str(tmp_path))
    docx = tmp_path / "x.docx"
    exporting.export_docx(WS(tmp_path), sample(), {"journal": "general"}, [], str(docx), place_figures=False)
    xml = zipfile.ZipFile(docx).read("word/document.xml").decode()
    tables = re.findall(r"<w:tbl>.*?</w:tbl>", xml, re.S)
    long = [t for t in tables if "Accession" in t]
    assert long and '<w:tblLayout w:type="fixed"' in long[0]
    # (a table without one keeps Word's AutoFit)
    short = {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [{"t": "Table", "c": [["", [], []], [None, []], [[{"t": "AlignDefault"}, {"t": "ColWidthDefault"}]],
             [["", [], []], []], [[["", [], []], 0, [], [[["", [], []], [[["", [], []], {"t": "AlignDefault"}, 1, 1, [{"t": "Plain", "c": inl("short")}]]]]]]], [["", [], []], []]]}]}
    exporting.export_docx(WS(tmp_path), short, {"journal": "general"}, [], str(docx), place_figures=False)
    assert "tblLayout" not in zipfile.ZipFile(docx).read("word/document.xml").decode()
