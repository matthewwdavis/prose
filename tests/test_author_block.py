"""The author block under the title, made from Document Info (editor/src/authorblock.js), as it
reaches the pages, LaTeX and Word; affiliations numbered by first appearance in every export; the
ORCID list never printed or exported unless a Word copy asks for the co-authors' table; and that
table, filled in by a co-author, read back into Document Info (the Word round trip)."""
import html
import json
import os
import re
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT_URL = __import__("pathlib").Path(ROOT).as_uri()   # (what an import names: a path only works as one off Windows)
NODE = os.path.join(os.path.dirname(sys.executable), "node")
sys.path.insert(0, ROOT)

from prose import exporting, journals, pandoc_io  # noqa: E402

META = {
    "authors": [
        {"given": "Ana", "family": "Lopez", "affiliation": "2", "corresponding": True, "email": "ana@example.edu", "orcid": "0000-0002-1825-0097"},
        {"given": "Li", "family": "Wei", "affiliation": "3,2"},
        {"given": "Sam", "family": "Kerr", "affiliation": "1", "email": "sam@example.edu"},
    ],
    "affiliations": [{"id": "1", "name": "Department of Roots"}, {"id": "2", "name": "Department of Shoots"}, {"id": "3", "name": "Department of Leaves"}],
}

SCRIPT = """
import { schema } from "%(root)s/editor/src/schema.js";
import { docToPandoc } from "%(root)s/editor/src/pandoc.js";
import { blockStyle } from "%(root)s/editor/src/authorblock.js";
const N = schema.nodes, t = (s) => schema.text(s);
const [meta, journal, opts] = JSON.parse(process.argv[2]);
const doc = N.doc.create(null, [N.title.create(null, t("Roots in shade")), ...(opts.block ? [N.author_block.create()] : []),
  N.heading.create({ level: 1 }, t("Introduction")), N.paragraph.create(null, t("Roots grew."))]);
process.stdout.write(JSON.stringify(docToPandoc(doc, meta, { authorStyle: blockStyle(journal), coauthorDetails: !!opts.details, authorBlockOut: !!opts.out })));
"""

TAKE = """
import { takeCoauthorRows, takenNote } from "%(root)s/editor/src/authorblock.js";
const [rows, meta] = JSON.parse(process.argv[2]);
const res = takeCoauthorRows(rows, meta);
process.stdout.write(JSON.stringify({ info: res.info, note: takenNote(res, "Kevin Morimoto’s copy") }));
"""


def node(tmp_path, script, *args):
    path = tmp_path / f"s{abs(hash(script)) % 10**8}.mjs"
    path.write_text(script % {"root": ROOT_URL}, encoding="utf-8")
    out = subprocess.run([NODE, str(path), json.dumps(list(args))], capture_output=True, text=True, encoding="utf-8")
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def pandoc_of(tmp_path, key, block=True, details=False, meta=META):
    j = journals.journal(key)
    return node(tmp_path, SCRIPT, meta, {"look": j.get("look") or {}}, {"block": block, "details": details, "out": not (j.get("look") or {}).get("authors-in-text")})


class WS:
    def __init__(self, d):
        self.dir = str(d)
        self.renderer = None
        self.assets = os.path.join(self.dir, "assets")
        os.makedirs(self.assets, exist_ok=True)


def word_text(path) -> str:
    xml = zipfile.ZipFile(path).read("word/document.xml").decode("utf-8")
    return " ".join(re.sub(r"<[^>]+>", " ", re.sub(r"</w:p>", "\n", xml)).split())


def word_paras(path) -> list[tuple[str, str]]:
    xml = zipfile.ZipFile(path).read("word/document.xml").decode("utf-8")
    out = []
    for m in re.finditer(r"<w:p\b.*?</w:p>", xml, re.S):
        st = re.search(r'<w:pStyle w:val="([^"]+)"', m.group(0))
        runs = []
        for r in re.finditer(r"<w:r\b.*?</w:r>", m.group(0), re.S):
            text = "".join(re.findall(r"<w:t(?: [^>]*)?>([^<]*)</w:t>", r.group(0)))
            runs.append(f"^{text}^" if 'w:val="superscript"' in r.group(0) else text)
        out.append((st.group(1) if st else "", html.unescape("".join(runs))))
    return out


def test_biorxiv_block_in_the_pages_latex_and_word_without_orcids(tmp_path):
    key = "biorxiv_monroe"
    pd = pandoc_of(tmp_path, key)
    src = pandoc_io.json_to_typst(pd, key, journals.typst_variables(key, False, {}, None, None), cwd=str(tmp_path))
    flat = " ".join(src.split())
    assert "Lopez" in flat and "Department of Leaves" in flat and "Correspondence to" in flat
    assert "0000-0002-1825-0097" not in src and "ORCID" not in src
    out = tmp_path / "lab.zip"
    exporting.export_latex(WS(tmp_path), pd, {"journal": key}, [], str(out), build_pdf=False)
    tex = zipfile.ZipFile(out).read("manuscript/manuscript.tex").decode()
    assert "Lopez" in tex and "0000-0002-1825-0097" not in tex and "ORCID" not in tex
    docx = tmp_path / "lab.docx"
    exporting.export_docx(WS(tmp_path), pd, {"journal": key}, [], str(docx))
    paras = word_paras(docx)
    styles = {s: t for s, t in paras if s in ("Author", "Affiliation", "Correspondence")}
    # (affiliations by first appearance: Shoots 1, Leaves 2, Roots 3; the bioRxiv punctuation)
    assert ("Author", "Ana Lopez^1*^, Li Wei^1,2^, & Sam Kerr^3^") in paras, paras[:8]
    assert [t for s, t in paras if s == "Affiliation"] == ["^1^Department of Shoots", "^2^Department of Leaves", "^3^Department of Roots"]
    assert styles["Correspondence"] == "*Correspondence to: ana@example.edu"
    text = word_text(docx)
    assert "0000-0002-1825-0097" not in text and "ORCID" not in text


def test_journals_that_print_document_info_number_by_first_appearance(tmp_path):
    """Word's Author lines, LaTeX's \\author and the pages' title block (prose.lua number_affiliations)."""
    key = "nature"
    pd = pandoc_of(tmp_path, key, block=False)
    docx = tmp_path / "nature.docx"
    exporting.export_docx(WS(tmp_path), pd, {"journal": key}, [], str(docx))
    paras = word_paras(docx)
    assert ("Author", "Ana Lopez^1*^, Li Wei^1,2^, Sam Kerr^3^") in paras, paras[:8]
    assert [t for s, t in paras if s == "Affiliation"] == ["^1^Department of Shoots", "^2^Department of Leaves", "^3^Department of Roots"]
    assert "0000-0002-1825-0097" not in word_text(docx)
    out = tmp_path / "nature.zip"
    exporting.export_latex(WS(tmp_path), pd, {"journal": key}, [], str(out), build_pdf=False)
    tex = zipfile.ZipFile(out).read("manuscript/manuscript.tex").decode()
    assert re.search(r"\\author\*\[1\]\{\\fnm\{Ana\} \\sur\{Lopez\}\}", tex), tex[:3000]
    assert re.search(r"\\author\[1,2\]\{\\fnm\{Li\} \\sur\{Wei\}\}", tex)
    assert re.search(r"\\affil\[2\]\{\\orgname\{Department of Leaves\}\}", tex)
    assert "0000-0002-1825-0097" not in tex
    src = pandoc_io.json_to_typst(pd, "general", journals.typst_variables("general", False, {}, None, None), cwd=str(tmp_path))
    flat = " ".join(src.split())
    assert "Li Wei#super[1,2]" in flat and "#super[2]Department of Leaves" in flat, flat[:2000]


def pandoc_io_text(v) -> str:
    from prose.paperpile import stringify
    return stringify(v["c"]) if v.get("t") == "MetaInlines" else str(v.get("c", ""))


def fill_in(src, dst, orcid_for: dict):
    """A co-author's Word: their ORCID typed into their blank cell of the table."""
    with zipfile.ZipFile(src) as z:
        parts = {n: z.read(n) for n in z.namelist()}
    xml = parts["word/document.xml"].decode("utf-8")
    for name, orcid in orcid_for.items():
        row = re.search(r"<w:tr\b(?:(?!</w:tr>).)*?" + re.escape(name) + r".*?</w:tr>", xml, re.S)
        cells = list(re.finditer(r"<w:tc\b.*?</w:tc>", row.group(0), re.S))
        cell = cells[1].group(0)
        run = "<w:r><w:t>" + orcid + "</w:t></w:r>"
        filled = re.sub(r"<w:p\s*/>", "<w:p>" + run + "</w:p>", cell, count=1) if re.search(r"<w:p\s*/>", cell) \
            else re.sub(r"(<w:p\b[^>]*>(?:<w:pPr>.*?</w:pPr>)?)", lambda m: m.group(1) + run, cell, count=1, flags=re.S)
        new_row = row.group(0).replace(cell, filled, 1)
        xml = xml.replace(row.group(0), new_row, 1)
    parts["word/document.xml"] = xml.encode("utf-8")
    with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
        for n, b in parts.items():
            z.writestr(n, b)


def test_word_round_trip_fills_orcids_back_in(tmp_path):
    for key, block in (("biorxiv_monroe", True), ("nature", False)):
        pd = pandoc_of(tmp_path, key, block=block, details=True)
        docx = tmp_path / f"{key}-sent.docx"
        exporting.export_docx(WS(tmp_path), pd, {"journal": key}, [], str(docx))
        paras = word_paras(docx)
        label = next(i for i, (s, t) in enumerate(paras) if s == "CoauthorDetails")
        assert paras[label][1].startswith("For co-authors: please fill in your ORCID iD and e-mail")
        # (after the authors, before the rest)
        assert max(i for i, (s, _) in enumerate(paras) if s in ("Author", "Affiliation", "Correspondence")) < label
        text = word_text(docx)
        assert "Author ORCID E-mail" in text and "0000-0002-1825-0097" in text
        # (a co-author fills in their blank)
        back = tmp_path / f"{key}-back.docx"
        fill_in(docx, back, {"Li Wei": "0000-0003-1111-2222"})
        read = pandoc_io.docx_to_json(str(back), str(tmp_path / f"{key}-media"))
        rows = [{k: v["c"] for k, v in r["c"].items()} for r in read["meta"]["prose-coauthor-details"]["c"]]
        assert rows[1] == {"name": "Li Wei", "orcid": "0000-0003-1111-2222", "email": ""}
        # (the table isn't text in the document read back, nor its label)
        assert "For co-authors" not in json.dumps(read["blocks"]) and "0000-0003-1111-2222" not in json.dumps(read["blocks"])
        # (and the authors themselves came back as Document Info's, not text: bioRxiv's ", &" too)
        assert "Lopez" not in json.dumps(read["blocks"])
        people = [(pandoc_io_text(a["c"]["given"]), pandoc_io_text(a["c"]["family"])) for a in read["meta"]["authors"]["c"]]
        assert people == [("Ana", "Lopez"), ("Li", "Wei"), ("Sam", "Kerr")], people
        got = node(tmp_path, TAKE, rows, META)
        wei = next(a for a in got["info"]["authors"] if a["family"] == "Wei")
        assert wei["orcid"] == "0000-0003-1111-2222"
        assert got["note"] == "1 ORCID added from Kevin Morimoto’s copy"


def test_without_the_option_no_table(tmp_path):
    pd = pandoc_of(tmp_path, "biorxiv_monroe", details=False)
    docx = tmp_path / "plain.docx"
    exporting.export_docx(WS(tmp_path), pd, {"journal": "biorxiv_monroe"}, [], str(docx))
    assert "CoauthorDetails" not in zipfile.ZipFile(docx).read("word/document.xml").decode()
    # (the table asked for: never in the pages or LaTeX)
    pd = pandoc_of(tmp_path, "biorxiv_monroe", details=True)
    src = pandoc_io.json_to_typst(pd, "biorxiv_monroe", journals.typst_variables("biorxiv_monroe", False, {}, None, None), cwd=str(tmp_path))
    assert "0000-0002-1825-0097" not in src and "For co-authors" not in src


def test_the_biorxiv_starter_has_the_block():
    from prose import journals as j
    with open(j.journal("biorxiv_monroe")["starter"], encoding="utf-8") as fh:
        md = fh.read()
    pd = pandoc_io.md_to_json(md)
    div = next(b for b in pd["blocks"] if b["t"] == "Div")
    assert div["c"][0][1] == ["prose-authors"] and ["live", "true"] in div["c"][0][2]
    assert "ORCIDs:" not in md and "Corresponding Author" not in md


# -- The authors straight after the title, before the abstract (22 Nov 2026) ------------------------

def _inl(text):
    return [x for i, w in enumerate(text.split()) for x in ([{"t": "Space"}] if i else []) + [{"t": "Str", "c": w}]]


def _order(text: str) -> list[str]:
    text = " ".join(text.split())
    where = {k: text.find(w) for k, w in (("title", "Roots in shade"), ("authors", "Ana Lopez"), ("abstract", "Abstractword"), ("text", "Bodyword"))}
    assert all(v >= 0 for v in where.values()), where
    return sorted(where, key=where.get)


def _biorxiv_doc(tmp_path, abstract_in_box: bool):
    """bioRxiv's author block, with the abstract in the box (Document Info's metadata), or as an
    "Abstract" section the block landed under (a real draft on 22 Nov: the box made a section first)."""
    block = pandoc_io.author_block({k: {"t": "MetaList", "c": [{"t": "MetaMap", "c": {f: {"t": "MetaString", "c": str(v)} for f, v in x.items()}} for x in META[k]]}
                                    for k in ("authors", "affiliations")}, pandoc_io.author_style("biorxiv_monroe"))
    marker = {"t": "RawBlock", "c": ["typst", "#context [#metadata((id: 7, page: here().page(), x: here().position().x.pt(), y: here().position().y.pt())) <blk>]"]}
    body = [{"t": "Header", "c": [1, ["", [], []], _inl("Introduction")]}, {"t": "Para", "c": _inl("Bodyword text.")}]
    meta = {"title": {"t": "MetaInlines", "c": _inl("Roots in shade")}}
    if abstract_in_box:
        meta["abstract"] = {"t": "MetaBlocks", "c": [{"t": "Para", "c": _inl("Abstractword roots.")}]}
        blocks = [marker, block, *body]
    else:
        blocks = [{"t": "Header", "c": [1, ["", [], []], _inl("Abstract")]}, {"t": "Para", "c": _inl("Abstractword roots.")}, marker, block, *body]
    return {"pandoc-api-version": [1, 23, 1], "meta": meta, "blocks": blocks}


import pytest  # noqa: E402


@pytest.mark.parametrize("abstract_in_box", [True, False])
def test_biorxiv_authors_before_the_abstract_on_the_pages_in_latex_and_word(tmp_path, abstract_in_box):
    import pypdfium2 as pdfium
    import typst
    key = "biorxiv_monroe"
    pd = _biorxiv_doc(tmp_path, abstract_in_box)
    src = pandoc_io.json_to_typst(pd, key, journals.typst_variables(key, False, {}, None, None), cwd=str(tmp_path))
    (tmp_path / "main.typ").write_text(src, encoding="utf-8")
    pdf = pdfium.PdfDocument(typst.compile(str(tmp_path / "main.typ"), root=str(tmp_path), format="pdf"))
    assert _order(pdf[0].get_textpage().get_text_range()) == ["title", "authors", "abstract", "text"]
    # (the block's marker went with it: the pages still know where it landed)
    assert src.count("<blk>") == 1 and src.index("<blk>") < src.index("Lopez")
    out = tmp_path / "lab.zip"
    exporting.export_latex(WS(tmp_path), pd, {"journal": key}, [], str(out), build_pdf=False)
    tex = zipfile.ZipFile(out).read("manuscript/manuscript.tex").decode()
    body = tex[tex.index(r"\newcommand{\prosetitleblock}"):]
    assert _order(re.sub(r"\\[a-zA-Z]+|[{}]", " ", body)) == ["title", "authors", "abstract", "text"]
    docx = tmp_path / "lab.docx"
    exporting.export_docx(WS(tmp_path), pd, {"journal": key}, [], str(docx))
    assert _order(" ".join(t for _, t in word_paras(docx)).replace("^", " ")) == ["title", "authors", "abstract", "text"]


def test_a_block_in_place_is_left_as_it_is():
    pd = {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [{"t": "Div", "c": [["", ["prose-authors"], [["live", "true"]]], []]}, {"t": "Para", "c": []}]}
    assert pandoc_io.authors_once(pd, "biorxiv_monroe", title_block=True) is pd
