"""bioRxiv (house style)'s paragraph indents (its look's "paragraph-indent-mm", one tab, 0.5 in): under
each heading the first paragraph flush and every later one indented, whatever comes between, on the
pages (Typst), in LaTeX and in Word (prose.lua paragraph_indents; exporting.word_paragraph_indent). The
editor's side is editor/tests/parindent.test.mjs."""
import os
import re
import zipfile

import pypdfium2 as pdfium
import typst

from prose import exporting, journals, pandoc_io

KEY = "biorxiv_house"
INDENT_PT = 0.5 * 72


def inl(text):
    return [x for i, w in enumerate(text.split()) for x in ([{"t": "Space"}] if i else []) + [{"t": "Str", "c": w}]]


def head(text, level=1):
    return {"t": "Header", "c": [level, ["", [], []], inl(text)]}


def para(word):
    return {"t": "Para", "c": inl(f"{word} " + "the trees grew through the season and were measured each week. " * 3)}


def sample():
    eq = {"t": "Para", "c": [{"t": "Math", "c": [{"t": "DisplayMath"}, "x^2"]}]}
    items = {"t": "BulletList", "c": [[{"t": "Plain", "c": inl("Itemword one.")}]]}
    blocks = [head("Introduction"), para("Firstword"), para("Secondword"), eq, para("Thirdword"), items, para("Fourthword"),
              head("Discussion"), para("Fifthword"), {"t": "Div", "c": [["", ["prose-align"], [["align", "center"]]], [para("Centreword")]]},
              para("Sixthword"), head("Author contributions"), para("Seventhword")]
    return {"pandoc-api-version": [1, 23, 1], "meta": {"title": {"t": "MetaInlines", "c": inl("Indents")}}, "blocks": blocks}


FLUSH, LATER = ("Firstword", "Fifthword", "Seventhword"), ("Secondword", "Thirdword", "Fourthword", "Sixthword")


def starts(pdf) -> dict:
    """Each marker word's left edge, less its column's left edge (the heading's, or the column's
    first line), in points."""
    out = {}
    for i in range(len(pdf)):
        tp = pdf[i].get_textpage()
        for w in FLUSH + LATER:
            f = tp.search(w, match_case=True).get_next()
            if f:
                out[w] = tp.get_charbox(f[0])[0]
    return out


def column_left(x, lefts):
    return max(l for l in lefts if l <= x + 0.5)


def check_pdf(data):
    pdf = pdfium.PdfDocument(data)
    got = starts(pdf)
    assert set(got) == set(FLUSH + LATER), got
    lefts = sorted({round(v, 1) for k, v in got.items() if k in FLUSH})
    for w in FLUSH:
        assert abs(got[w] - column_left(got[w], lefts)) < 1, (w, got)
    for w in LATER:
        assert abs(got[w] - column_left(got[w], lefts) - INDENT_PT) < 1.5, (w, got)


def test_the_pages_indent_each_sections_later_paragraphs(tmp_path):
    src = pandoc_io.json_to_typst(sample(), KEY, journals.typst_variables(KEY, False, {}, None, None), cwd=str(tmp_path))
    (tmp_path / "main.typ").write_text(src, encoding="utf-8")
    check_pdf(typst.compile(str(tmp_path / "main.typ"), root=str(tmp_path), format="pdf"))


def test_other_templates_have_no_indent(tmp_path):
    src = pandoc_io.json_to_typst(sample(), "general", journals.typst_variables("general", False, {}, None, None), cwd=str(tmp_path))
    assert "#h(12.7mm)" not in src


class WS:
    def __init__(self, d):
        self.dir = str(d)
        self.renderer = None
        self.assets = os.path.join(self.dir, "assets")
        os.makedirs(self.assets, exist_ok=True)


def test_latex_indents_the_same(tmp_path):
    out = tmp_path / "lab.zip"
    from prose.tools import tool
    res = exporting.export_latex(WS(tmp_path), sample(), {"journal": KEY}, [], str(out), build_pdf=bool(tool("tectonic")))
    z = zipfile.ZipFile(out)
    tex = z.read("manuscript/manuscript.tex").decode()
    for w in LATER:
        assert re.search(r"\\noindent\\hspace\*\{12\.7mm\}\s*" + w, tex), w
    for w in FLUSH:
        assert re.search(r"\\noindent\s+" + w, tex), w
    if res.get("pdf"):
        check_pdf(z.read("manuscript/manuscript.pdf"))


def test_word_first_paragraph_and_body_text(tmp_path):
    docx = tmp_path / "lab.docx"
    exporting.export_docx(WS(tmp_path), sample(), {"journal": KEY}, [], str(docx))
    z = zipfile.ZipFile(docx)
    xml = z.read("word/document.xml").decode()
    style = {}
    for m in re.finditer(r"<w:p\b.*?</w:p>", xml, re.S):
        st = re.search(r'<w:pStyle w:val="([^"]+)"', m.group(0))
        text = "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", m.group(0)))
        for w in FLUSH + LATER:
            if text.startswith(w):
                style[w] = st.group(1) if st else ""
    assert {w: style.get(w) for w in FLUSH} == {w: "FirstParagraph" for w in FLUSH}, style
    assert {w: style.get(w) for w in LATER} == {w: "BodyText" for w in LATER}, style
    styles = z.read("word/styles.xml").decode()
    body = re.search(r'<w:style\b[^>]*w:styleId="BodyText".*?</w:style>', styles, re.S).group(0)
    first = re.search(r'<w:style\b[^>]*w:styleId="FirstParagraph".*?</w:style>', styles, re.S).group(0)
    assert 'w:firstLine="720"' in body and 'w:firstLine="0"' in first
    assert re.search(r'<w:basedOn w:val="Normal"\s*/>', body) and re.search(r'<w:basedOn w:val="BodyText"\s*/>', first)
