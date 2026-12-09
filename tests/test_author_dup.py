"""The authors printed once, in every journal and every output (author-dup).

A document has Document Info's authors in its metadata, and, for a template with the authors in the
text (bioRxiv (in house)), the live author block under the title too (editor/src/authorblock.js).
Whichever way it reaches the pages, the PDF, LaTeX and Word (as the editor sends it, with the block
left in, as a document is saved, or an older document with its authors only in Document Info), the
author list, the affiliations and the correspondence line print exactly once: in the journal's own
title block, or as the block for bioRxiv (pandoc_io.authors_once)."""
import json
import os
import re
import subprocess
import sys
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT_URL = __import__("pathlib").Path(ROOT).as_uri()   # (what an import names: a path only works as one off Windows)
NODE = os.path.join(os.path.dirname(sys.executable), "node")
sys.path.insert(0, ROOT)

from prose import exporting, journals, pandoc_io  # noqa: E402
from prose.tools import tool  # noqa: E402

# (distinctive words: the second author isn't corresponding, so their name is only in the author list)
META = {
    "authors": [
        {"given": "Zebulon", "family": "Quackenbush", "affiliation": "2", "corresponding": True, "email": "zeb@roots.example"},
        {"given": "Wilhelmina", "family": "Zabriskie", "affiliation": "1"},
    ],
    "affiliations": [{"id": "1", "name": "Department of Xylophagy"}, {"id": "2", "name": "Institute of Rhizomania"}],
}
ONCE = ("Wilhelmina", "Xylophagy", "Rhizomania")
MAIL = "zeb@roots.example"

# "editor": as the editor sends it (pandocOpts: the block left out where the journal prints the
# authors itself); "saved": the block in, as a document keeps it; "info": an older document, no block
SCRIPT = """
import { schema } from "%(root)s/editor/src/schema.js";
import { docToPandoc } from "%(root)s/editor/src/pandoc.js";
import { blockStyle, authorsInText } from "%(root)s/editor/src/authorblock.js";
const N = schema.nodes, t = (s) => schema.text(s);
const [meta, journal] = JSON.parse(process.argv[2]);
const out = {};
for (const mode of ["editor", "saved", "info"]) {
  const doc = N.doc.create(null, [N.title.create(null, t("Roots in shade")), ...(mode === "info" ? [] : [N.author_block.create()]),
    N.heading.create({ level: 1 }, t("Introduction")), N.paragraph.create(null, t("Roots grew."))]);
  const opts = { authorStyle: blockStyle(journal) };
  if (mode === "editor") Object.assign(opts, { authorBlockOut: !authorsInText(journal), typedAuthorsOut: !journal.thesis && !journal.letter && !authorsInText(journal) });
  out[mode] = docToPandoc(doc, meta, opts);
}
process.stdout.write(JSON.stringify(out));
"""

KEYS = [k for k, j in journals.JOURNALS.items() if not j.get("letter")]


def documents(tmp_path, key, meta=None):
    j = journals.journal(key)
    path = tmp_path / "docs.mjs"
    path.write_text(SCRIPT % {"root": ROOT_URL}, encoding="utf-8")
    spec = {"look": j.get("look") or {}, "thesis": bool(j.get("thesis")), "letter": bool(j.get("letter"))}
    got = subprocess.run([NODE, str(path), json.dumps([meta or META, spec])], capture_output=True, text=True, encoding="utf-8")
    assert got.returncode == 0, got.stderr
    return json.loads(got.stdout)


class WS:
    def __init__(self, d):
        self.dir = str(d)
        self.renderer = None
        self.assets = os.path.join(self.dir, "assets")
        os.makedirs(self.assets, exist_ok=True)


def flat(text: str) -> str:
    return " ".join(text.split())


def pdf_text(data: bytes) -> str:
    import pypdfium2
    doc = pypdfium2.PdfDocument(data)
    return flat(" ".join(doc[i].get_textpage().get_text_range() for i in range(len(doc))))


def assert_once(text: str, where: str, mail: bool = True, correspondence: bool = True):
    for w in ONCE:
        assert text.count(w) == 1, f"{where}: {w!r} {text.count(w)} times\n{text[:1500]}"
    if mail:
        assert text.count(MAIL) == 1, f"{where}: the e-mail {text.count(MAIL)} times\n{text[:1500]}"
    if correspondence:
        assert text.lower().count("orrespond") == 1, f"{where}: {text.lower().count('orrespond')} correspondence lines\n{text[:1500]}"


def source_mails(tex: str, mail: str) -> int:
    """How often the LaTeX source gives the e-mail address: a link's target and its text (as
    \\href{mailto:x}{x} writes it) count once."""
    return tex.count(mail) - tex.count("mailto:" + mail)


def typst_pdf(tmp_path, src: str) -> bytes:
    import typst
    p = tmp_path / "pages.typ"
    p.write_text(src, encoding="utf-8")
    return typst.compile(str(p), root=str(tmp_path), format="pdf")


@pytest.mark.parametrize("key", KEYS)
def test_authors_once_in_every_output(tmp_path, key):
    from prose.render import Renderer
    docs = documents(tmp_path, key)
    thesis = bool(journals.journal(key).get("thesis"))
    ws = WS(tmp_path)
    ws.renderer = Renderer(ws)
    sources, tex, words = {}, {}, {}
    for mode, pd in docs.items():
        # Typeset Pages (and the PDF, typeset from the same source: exporting.export_pdf)
        sources[mode] = ws.renderer.typst_source(pd, {"journal": key}, [])
        # Word
        docx = tmp_path / f"{mode}.docx"
        exporting.export_docx(ws, pd, {"journal": key}, [], str(docx))
        words[mode] = flat(re.sub(r"<[^>]+>", " ", zipfile.ZipFile(docx).read("word/document.xml").decode("utf-8")))
        # LaTeX
        out = tmp_path / f"{mode}.zip"
        exporting.export_latex(ws, pd, {"journal": key}, [], str(out), build_pdf=False)
        tex[mode] = zipfile.ZipFile(out).read("manuscript/manuscript.tex").decode("utf-8")
    # The same whichever way the document came: the block left in or not there at all prints as the
    # editor's own (the journal's title block, or bioRxiv's block made from Document Info)
    assert sources["saved"] == sources["editor"] == sources["info"], key
    assert tex["saved"] == tex["editor"] == tex["info"], key
    assert words["saved"] == words["editor"] == words["info"], key
    if thesis:
        # (a dissertation: one author, its own (Layout ▸ Dissertation); Document Info's authors and
        # the block print nowhere)
        for text in (pdf_text(typst_pdf(tmp_path, sources["info"])), words["info"], flat(tex["info"])):
            assert "Wilhelmina" not in text and "Rhizomania" not in text
        return
    assert_once(pdf_text(typst_pdf(tmp_path, sources["info"])), f"{key} pages")
    assert_once(words["info"], f"{key} Word")
    # (LaTeX's source: the names, the affiliations and the e-mail once; the correspondence line's
    # words are the class's own, checked compiled below)
    assert_once(flat(tex["info"]), f"{key} LaTeX", mail=False, correspondence=False)
    assert source_mails(tex["info"], MAIL) == 1, f"{key} LaTeX: the e-mail {source_mails(tex['info'], MAIL)} times"


# The LaTeX package compiled, as Export ▸ LaTeX checks it: a journal of each class family, and every
# journal whose correspondence line gained the e-mail (latex-email)
COMPILED = ["nature", "biorxiv_monroe", "genetics", "cell", "molecular_plant", "plos_genetics", "new_phytologist", "plant_journal",
            "science", "pnas", "genome_research", "general"]
# (PLOS's line is the e-mail alone, "* zeb@roots.example", as its template gives it: no "correspond")
NO_CORRESPONDENCE_WORD = {"plos_genetics"}


@pytest.mark.skipif(not tool("tectonic"), reason="Tectonic isn't installed")
@pytest.mark.parametrize("key", COMPILED)
def test_authors_once_in_the_compiled_latex(tmp_path, key):
    pd = documents(tmp_path, key)["saved"]
    out = tmp_path / "pkg.zip"
    res = exporting.export_latex(WS(tmp_path), pd, {"journal": key}, [], str(out), build_pdf=True)
    assert res["pdf"], res["log"][-1500:]
    text = pdf_text(zipfile.ZipFile(out).read("manuscript/manuscript.pdf"))
    assert_once(text, f"{key} LaTeX PDF", correspondence=key not in NO_CORRESPONDENCE_WORD)


def test_the_block_made_here_is_the_editors(tmp_path):
    """pandoc_io.author_block (for a document without the block) is authorblock.js blockPandoc."""
    script = tmp_path / "bp.mjs"
    script.write_text("""
import { blockPandoc, blockStyle } from "%(root)s/editor/src/authorblock.js";
const [meta, look] = JSON.parse(process.argv[2]);
process.stdout.write(JSON.stringify(blockPandoc(meta, blockStyle({ look }))));
""" % {"root": ROOT_URL}, encoding="utf-8")

    def meta_value(v):
        if isinstance(v, dict):
            return {"t": "MetaMap", "c": {k: meta_value(x) for k, x in v.items()}}
        if isinstance(v, list):
            return {"t": "MetaList", "c": [meta_value(x) for x in v]}
        if isinstance(v, bool):
            return {"t": "MetaBool", "c": v}
        return {"t": "MetaInlines", "c": pandoc_io._words(str(v))}
    metas = [
        META,
        {"authors": [{"given": "Ana", "family": "Lopez", "affiliation": "2", "corresponding": True, "email": "ana@x.edu"},
                     {"given": "Li", "family": "Wei", "affiliation": "3,2"},
                     {"given": "Sam", "family": "Kerr", "affiliation": "1", "corresponding": "true", "email": "sam@x.edu"}],
         "affiliations": [{"id": "1", "name": "Roots"}, {"id": "2", "name": "Shoots"}, {"id": "3", "name": "Leaves"}, {"id": "4", "name": "Unused"}]},
        {"authors": [{"given": "Ana", "family": "Lopez"}, {"given": "Li", "family": "Wei", "corresponding": True}],
         "affiliations": [{"id": "1", "name": "Roots of the Earth"}]},
        {"authors": [{"given": "", "family": ""}, {"given": "Ben K.", "family": "Ortiz", "affiliation": "1", "corresponding": True, "email": "p@b.c"}],
         "affiliations": [{"name": "No id"}]},
    ]
    for key in ("biorxiv_monroe", "nature"):
        look = journals.journal(key).get("look") or {}
        for m in metas:
            got = subprocess.run([NODE, str(script), json.dumps([m, look])], capture_output=True, text=True, encoding="utf-8")
            assert got.returncode == 0, got.stderr
            mine = pandoc_io.author_block({k: meta_value(v) for k, v in m.items()}, pandoc_io.author_style(key))
            assert mine == json.loads(got.stdout), (key, m)


def test_typed_lines_kept_where_they_are_the_authors():
    """Author lines typed under the title (no live block) are left alone where they're what prints:
    no Document Info authors, or a template with the authors in the text; left out, as the editor
    does, where the journal prints Document Info's."""
    typed = {"t": "Div", "c": [["", ["prose-authors"], []], [{"t": "Para", "c": pandoc_io._words("Ana Lopez and Li Wei")}]]}
    body = {"t": "Para", "c": pandoc_io._words("Roots grew.")}
    authors = {"authors": {"t": "MetaList", "c": [{"t": "MetaMap", "c": {"given": {"t": "MetaInlines", "c": pandoc_io._words("Ana")},
                                                                         "family": {"t": "MetaInlines", "c": pandoc_io._words("Lopez")}}}]}}
    bare = {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [typed, body]}
    assert pandoc_io.authors_once(bare, "nature")["blocks"] == [typed, body]
    assert pandoc_io.authors_once(bare, "biorxiv_monroe")["blocks"] == [typed, body]
    assert pandoc_io.authors_once({**bare, "meta": authors}, "nature")["blocks"] == [body]
    assert pandoc_io.authors_once({**bare, "meta": authors}, "biorxiv_monroe")["blocks"] == [typed, body]
    # (a dissertation keeps typed lines; a supplement gets no block)
    assert pandoc_io.authors_once({**bare, "meta": authors}, "ucdavis_dissertation")["blocks"] == [typed, body]
    supp = {"pandoc-api-version": [1, 23, 1], "meta": {**authors, "prose-part": {"t": "MetaString", "c": "supplement"}}, "blocks": [body]}
    assert pandoc_io.authors_once(supp, "biorxiv_monroe")["blocks"] == [body]


# Several corresponding authors (latex-email): every e-mail on the journal's own correspondence line,
# in the form its publisher's LaTeX template gives (one with an underscore, which LaTeX's moving
# arguments used to break in the link)
TWO = {
    "authors": [
        {"given": "Ana", "family": "Lopez", "affiliation": "2", "corresponding": True, "email": "ana_lopez@x.example"},
        {"given": "Li", "family": "Wei", "affiliation": "1"},
        {"given": "Sam", "family": "Kerr", "affiliation": "1", "corresponding": True, "email": "sam@y.example"},
    ],
    "affiliations": META["affiliations"],
}
TWO_LINES = {
    # Cell Press template: \author[3,*], \author[3,4,**]; \affil[*]{Correspondence: ...} each
    "cell": "*Correspondence: ana_lopez@x.example **Correspondence: sam@y.example",
    "molecular_plant": "*Correspondence: ana_lopez@x.example **Correspondence: sam@y.example",
    # Wiley's sample: \corres{Mark Taylor (\email{...}) ~|~ Pengyue D. Gue (\email{...})}
    "new_phytologist": "Correspondence: Ana Lopez (ana_lopez@x.example) | Sam Kerr (sam@y.example)",
    "plant_journal": "Correspondence: Ana Lopez (ana_lopez@x.example) | Sam Kerr (sam@y.example)",
    # PLOS template: "* correspondingauthor@institute.edu"; several share the asterisk, so named
    "plos_genetics": "* ana_lopez@x.example (Ana Lopez); sam@y.example (Sam Kerr)",
    # article with authblk: a footnote (\thanks) for each
    "general": "Corresponding author. E-mail: ana_lopez@x.example †Corresponding author. E-mail: sam@y.example",
    # prose's own authblk template, its footnote wording; the link survives an underscore too
    "genome_research": "Corresponding author: ana_lopez@x.example †Corresponding author: sam@y.example",
}
MAILS = ("ana_lopez@x.example", "sam@y.example")


def pdf_links(data: bytes) -> set:
    import zlib
    found = set(re.findall(rb"mailto:[^)>\s]*", data))
    for m in re.finditer(rb"stream\r?\n(.*?)endstream", data, re.S):
        try:
            found |= set(re.findall(rb"mailto:[^)>\s]*", zlib.decompress(m.group(1))))
        except zlib.error:
            pass
    return {f.decode("latin-1") for f in found}


@pytest.mark.parametrize("key", list(TWO_LINES))
def test_every_corresponding_email_in_the_latex_source(tmp_path, key):
    tex = []
    for meta in (META, TWO):
        out = tmp_path / "pkg.zip"
        exporting.export_latex(WS(tmp_path), documents(tmp_path, key, meta)["saved"], {"journal": key}, [], str(out), build_pdf=False)
        tex.append(zipfile.ZipFile(out).read("manuscript/manuscript.tex").decode("utf-8"))
    assert source_mails(tex[0], MAIL) == 1, key
    for mail in ("ana\\_lopez@x.example", "sam@y.example"):
        assert source_mails(tex[1], mail) == 1, (key, mail)
    # (an author without an e-mail: no address, and the line as before)
    nomail = {"authors": [{**TWO["authors"][0], "email": ""}, TWO["authors"][1]], "affiliations": META["affiliations"]}
    out = tmp_path / "pkg.zip"
    exporting.export_latex(WS(tmp_path), documents(tmp_path, key, nomail)["saved"], {"journal": key}, [], str(out), build_pdf=False)
    src = zipfile.ZipFile(out).read("manuscript/manuscript.tex").decode("utf-8")
    assert "@x.example" not in src, key


@pytest.mark.skipif(not tool("tectonic"), reason="Tectonic isn't installed")
@pytest.mark.parametrize("key", list(TWO_LINES))
def test_every_corresponding_email_in_the_compiled_latex(tmp_path, key):
    out = tmp_path / "pkg.zip"
    res = exporting.export_latex(WS(tmp_path), documents(tmp_path, key, TWO)["saved"], {"journal": key}, [], str(out), build_pdf=True)
    assert res["pdf"], res["log"][-1500:]
    data = zipfile.ZipFile(out).read("manuscript/manuscript.pdf")
    text = pdf_text(data)
    assert TWO_LINES[key] in text, f"{key}: {text[:700]}"
    for mail in MAILS:
        assert text.count(mail) == 1, (key, mail, text[:700])
    assert pdf_links(data) == {"mailto:" + m for m in MAILS}, key
