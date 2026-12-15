"""Authors who contributed equally (Document Info's "Contributed equally"), in every journal and every
output: the journal's marks after each name and its note, where the journal has it (before or after
the correspondence line: prose/data/equal_contribution.json), in the pages, Word and the LaTeX
package (compiled, each through its class's own way: sn-jnl's \\equalcont, PNAS's \\equalauthors, the
OUP class's \\corresp, authblk's affiliations and footnotes, Wiley's author line); read back from
prose's Word front matter, from LaTeX's author commands and from a saved document; and a document
with no group of two prints exactly as before (tests/test_journal_snapshot.py proves it for the
journals' sample; here for a group of one)."""
import json
import os
import re
import subprocess
import zipfile

import pytest

from prose import docfile, exporting, journals, latexin, pandoc_io, templatefiles
from prose.tools import tool
from test_author_dup import NODE, ROOT_URL, WS, documents, flat, pdf_text, typst_pdf

MAIL = "bo@x.example"
# (two co-first authors, a third, two co-senior authors; Bo Chen corresponding)
META = {
    "authors": [
        {"given": "Ana", "family": "Lopez", "affiliation": "1", "equal": "1"},
        {"given": "Bo", "family": "Chen", "affiliation": "2", "equal": "1", "corresponding": True, "email": MAIL},
        {"given": "Cy", "family": "Diaz", "affiliation": "1"},
        {"given": "Dee", "family": "Eng", "affiliation": "2", "equal": "2"},
        {"given": "Eva", "family": "Fox", "affiliation": "1", "equal": "2"},
    ],
    "affiliations": [{"id": "1", "name": "Department of Roots"}, {"id": "2", "name": "Institute of Shoots"}],
}
PLAIN = {**META, "authors": [{k: v for k, v in a.items() if k != "equal"} for a in META["authors"]]}
GROUPS = [["Ana Lopez", "Bo Chen"], ["Dee Eng", "Eva Fox"]]
KEYS = [k for k, j in journals.JOURNALS.items() if not j.get("letter") and not j.get("thesis")]
# (templates whose author lines are text, not author commands: read back as typed lines, in the editor)
AUTHORS_AS_TEXT = {"biorxiv_monroe", "plos_genetics", "science"}


def expected(key: str) -> dict:
    """What the journal prints: each author's marks and the notes, in order (pandoc_io.author_numbering,
    which tests/test_author_dup.py holds to the editor's)."""
    nb = pandoc_io.author_numbering(META, journals.equal_policy(key))
    return {"marks": [pandoc_io.author_marks(p) for p in nb["authors"]], "notes": nb["notes"]}


def test_every_journal_has_a_rule_with_its_source():
    """Each journal's way is listed with where it was read (or that it couldn't be: the General
    template's), and its template's SOURCE.md says the same."""
    for key in KEYS:
        rule = journals.EQUAL_CONTRIBUTION.get(key)
        assert rule, f"{key}: no equal-contribution rule"
        assert rule["status"] in ("stated", "print", "none", "general"), key
        assert rule["marks"] == "numbers" or (rule["marks"] and "*" not in rule["marks"]), f"{key}: * is the corresponding author's"
        if rule["status"] in ("stated", "print"):
            assert rule.get("url") and rule.get("read") and rule.get("quote"), key
        source = os.path.join(os.path.dirname(journals.__file__), "templates", key, "SOURCE.md")
        if os.path.exists(source):
            with open(source, encoding="utf-8") as fh:
                text = fh.read()
            assert "## Equal contribution" in text, f"{key}: SOURCE.md has no Equal contribution entry"


@pytest.mark.parametrize("key", KEYS)
def test_pages_and_word(tmp_path, key):
    from prose.render import Renderer
    want = expected(key)
    pd = documents(tmp_path, key, META)["saved"]
    ws = WS(tmp_path)
    ws.renderer = Renderer(ws)
    pages = pdf_text(typst_pdf(tmp_path, ws.renderer.typst_source(pd, {"journal": key}, [])))
    docx = tmp_path / "w.docx"
    exporting.export_docx(ws, pd, {"journal": key}, [], str(docx))
    word = flat(re.sub(r"<[^>]+>", " ", zipfile.ZipFile(docx).read("word/document.xml").decode("utf-8")))
    before = want["notes"][0]["before"]
    for where, text in (("pages", pages), ("Word", word)):
        for name, marks in zip(["Ana Lopez", "Bo Chen", "Cy Diaz", "Dee Eng", "Eva Fox"], want["marks"]):
            assert re.search(re.escape(name) + r"\s*" + re.escape(marks) + r"(?![\d*†‡§¶☯]|,\d)", text), f"{key} {where}: {name}{marks}\n{text[:600]}"
        at = [text.find(n["text"]) for n in want["notes"]]
        assert all(i >= 0 for i in at) and at == sorted(at), f"{key} {where}: the notes\n{text[:900]}"
        for n in want["notes"]:
            assert re.search(re.escape(n["mark"]) + r"\s*" + re.escape(n["text"]), text), f"{key} {where}: {n['mark']}{n['text']}"
        if len(want["notes"]) == 2 and want["notes"][0]["text"] == want["notes"][1]["text"]:
            assert text.count(want["notes"][0]["text"]) == 2, f"{key} {where}: each note once"
        assert (at[0] < text.find(MAIL)) == before, f"{key} {where}: the notes {'before' if before else 'after'} the correspondence line\n{text[:900]}"


def _latex(tmp_path, key, meta, build):
    out = tmp_path / f"{key}.zip"
    res = exporting.export_latex(WS(tmp_path), documents(tmp_path, key, meta)["saved"], {"journal": key}, [], str(out), build_pdf=build)
    z = zipfile.ZipFile(out)
    return res, z.read("manuscript/manuscript.tex").decode("utf-8"), z


@pytest.mark.parametrize("key", KEYS)
def test_latex_through_the_class(tmp_path, key):
    """The LaTeX package: read back to the same groups; compiled (Tectonic), each note once and the
    marks after the names, where the class puts them."""
    want = expected(key)
    build = bool(tool("tectonic")) and not templatefiles.status(key)["missing"]
    res, tex, z = _latex(tmp_path, key, META, build)
    if key not in AUTHORS_AS_TEXT:
        assert latexin.equal_authors(tex) == GROUPS, f"{key}: read back from the LaTeX"
    if not build:
        pytest.skip("Tectonic or the publisher's class isn't here")
    assert res["pdf"], res["log"][-1500:]
    text = pdf_text(z.read("manuscript/manuscript.pdf"))
    for n in want["notes"]:
        assert n["text"] in text, f"{key}: {n['text']}\n{text[:900]}"
    first, second = want["notes"][0]["mark"], want["notes"][1]["mark"]
    shown = lambda m: {"☯": "[☯Y]"}.get(m, re.escape(m))   # noqa: E731  (marvosym's ☯ reads as Y)
    for name, mark in (("Ana Lopez", first), ("Bo Chen", first), ("Dee Eng", second), ("Eva Fox", second)):
        assert re.search(re.escape(name) + r"[\s,\d*∗]{0,8}" + shown(mark), text), f"{key}: {name}'s {mark}\n{text[:700]}"
    assert not re.match(r"[\s,\d*]{0,6}[†‡§¶☯Y]", text[text.find("Cy Diaz") + 7:]), f"{key}: Cy Diaz unmarked"
    before = want["notes"][0]["before"]
    assert (text.find(want["notes"][0]["text"]) < text.find(MAIL)) == before, f"{key}: the notes' place\n{text[:900]}"


@pytest.mark.parametrize("key", KEYS)
def test_a_group_of_one_prints_as_before(tmp_path, key):
    """No group of two (nothing to mark): the pages, Word and LaTeX exactly as without the field."""
    from prose.render import Renderer
    lone = {**PLAIN, "authors": [dict(a, equal="1") if i == 2 else a for i, a in enumerate(PLAIN["authors"])]}
    outs = []
    for meta in (PLAIN, lone):
        pd = documents(tmp_path, key, meta)["saved"]
        ws = WS(tmp_path)
        ws.renderer = Renderer(ws)
        docx = tmp_path / "w.docx"
        exporting.export_docx(ws, pd, {"journal": key}, [], str(docx))
        outs.append((ws.renderer.typst_source(pd, {"journal": key}, []), zipfile.ZipFile(docx).read("word/document.xml"), _latex(tmp_path, key, meta, False)[1]))
    assert outs[0] == outs[1]


def test_the_block_made_here_is_the_editors_with_its_marks(tmp_path):
    """pandoc_io.author_block, with the groups marked in each journal's way, is authorblock.js blockPandoc."""
    script = tmp_path / "bp.mjs"
    script.write_text("""
import { blockPandoc, blockStyle } from "%(root)s/editor/src/authorblock.js";
const [meta, journal] = JSON.parse(process.argv[2]);
process.stdout.write(JSON.stringify(blockPandoc(meta, blockStyle(journal))));
""" % {"root": ROOT_URL}, encoding="utf-8")

    def meta_value(v):
        if isinstance(v, dict):
            return {"t": "MetaMap", "c": {k: meta_value(x) for k, x in v.items()}}
        if isinstance(v, list):
            return {"t": "MetaList", "c": [meta_value(x) for x in v]}
        if isinstance(v, bool):
            return {"t": "MetaBool", "c": v}
        return {"t": "MetaInlines", "c": pandoc_io._words(str(v))}
    same = {"authors": [{"given": "Ana", "family": "Lopez", "equal": "2"}, {"given": "Al", "family": "Lee", "equal": "2", "corresponding": True, "email": "al@x"},
                        {"given": "Bo", "family": "Chen", "equal": "7"}, {"given": "Cy", "family": "Diaz", "equal": "7"}, {"given": "Di", "family": "Ma", "equal": "3"}]}
    many = {"authors": [{"given": "A", "family": f"N{i}", "affiliation": str(i % 2 + 1), "equal": str(i // 2)} for i in range(10)],
            "affiliations": META["affiliations"]}
    for key in ("biorxiv_monroe", "nature", "cell", "pnas", "plos_genetics", "genome_biology", "plant_cell"):
        j = journals.journal(key)
        spec = {"look": j.get("look") or {}, "equal": journals.equal_policy(key)}
        for m in (META, same, many):
            got = subprocess.run([NODE, str(script), json.dumps([m, spec])], capture_output=True, text=True, encoding="utf-8")
            assert got.returncode == 0, got.stderr
            mine = pandoc_io.author_block({k: meta_value(v) for k, v in m.items()}, pandoc_io.author_style(key))
            assert mine == json.loads(got.stdout), (key, m)


@pytest.mark.parametrize("key", ["nature", "cell", "plos_genetics", "pnas"])
def test_word_front_matter_comes_back(tmp_path, key):
    """prose's own Word file opened again: the groups back in Document Info, a numbered mark taken out of
    the affiliation numbers."""
    pd = documents(tmp_path, key, META)["saved"]
    docx = tmp_path / "w.docx"
    exporting.export_docx(WS(tmp_path), pd, {"journal": key}, [], str(docx))
    back = pandoc_io.docx_to_json(str(docx), str(tmp_path / "media"))
    authors = pandoc_io._meta_plain(back["meta"]["authors"])
    assert [a.get("equal") for a in authors] == ["1", "1", None, "2", "2"], authors
    assert [a.get("affiliation") for a in authors] == ["1", "2", "1", "2", "1"]
    assert "contributed equally" not in json.dumps(back["blocks"]), "the notes aren't text in the document"


SN = r"""\documentclass{sn-jnl}
\begin{document}
\title{A title}
\author*[1,2]{\fnm{Ana} \sur{Lopez}}\email{ana@x.org}
\author[2]{\fnm{Bo} \sur{Chen}}\equalcont{These authors contributed equally to this work.}
\author[1]{\fnm{Cy} \sur{Diaz}}\equalcont{These authors contributed equally to this work.}
\affil*[1]{\orgdiv{Dept}, \orgname{Uni}}
\affil[2]{\orgname{Inst}}
\maketitle
\end{document}
"""
PNAS = r"""\documentclass{pnas-new}
\author[a,1]{Ana Lopez}
\author[b,1]{Bo Chen}
\author[a,2]{Cy Diaz}
\affil[a]{Uni}
\affil[b]{Inst}
\equalauthors{\textsuperscript{1}A.L. (Ana Lopez) contributed equally to this work with B.C. (Bo Chen).}
\correspondingauthor{\textsuperscript{2}To whom correspondence should be addressed. E-mail: cy@x.org}
\begin{document}
\maketitle
\end{document}
"""
THANKS = r"""\documentclass{article}
\usepackage{authblk}
\author[1]{Ana Lopez\thanks{These authors contributed equally to this work.}}
\author[2]{Bo Chen\footnotemark[1]}
\author[1]{Cy Diaz\thanks{Corresponding author: cy@x.org}}
\affil[1]{Uni}
\affil[2]{Inst}
\begin{document}
\maketitle
\end{document}
"""
GENETICS = r"""\documentclass{article}
\author[1,$\dagger$]{Ana Lopez}
\author[2,$\dagger$]{Bo Chen}
\author[1,$\ast$]{Cy Diaz}
\affil[1]{Uni}
\affil[2]{Inst}
\affil[$\dagger$]{These authors contributed equally to this work.}
\begin{document}
\maketitle
\end{document}
"""
def test_latex_author_commands():
    assert latexin.equal_authors(SN) == [["Bo Chen", "Cy Diaz"]]
    assert latexin.equal_authors(PNAS) == [["Ana Lopez", "Bo Chen"]]
    assert latexin.equal_authors(THANKS) == [["Ana Lopez", "Bo Chen"]]
    assert latexin.equal_authors(GENETICS) == [["Ana Lopez", "Bo Chen"]]
    # (nothing said: no group; a corresponding author's \thanks alone isn't one)
    assert latexin.equal_authors(THANKS.replace("These authors contributed equally to this work.", "Now at Mars.")) == []
    assert latexin.equal_authors(SN.replace("\\equalcont{These authors contributed equally to this work.}", "")) == []


def test_latex_opened_gives_document_info_its_groups(tmp_path):
    """File ▸ Open of a .tex: the groups go to the editor with pandoc's authors (prose-equal), which
    makes them Document Info's (editor/tests/equal.test.mjs)."""
    tex = tmp_path / "paper" / "main.tex"
    tex.parent.mkdir()
    tex.write_text(THANKS.replace("\\maketitle", "\\maketitle\nRoots grew."), encoding="utf-8")
    got = latexin.open_project(str(tex), WS(tmp_path / "ws"))
    meta = got["pandoc"]["meta"]
    assert [pandoc_io._meta_plain(x) for x in meta["prose-equal"]["c"]] == [["Ana Lopez", "Bo Chen"]]
    assert [pandoc_io._meta_plain(x) for x in meta["author"]["c"]][:2] == ["Ana Lopez", "Bo Chen"]


def test_saved_and_opened_again(tmp_path):
    """A saved document keeps each author's group; the text-only copy inside it too."""
    pd = documents(tmp_path, "nature", META)["saved"]
    path = tmp_path / "doc.pwf"
    docfile.save(str(path), pandoc_io.json_to_md(pd), {"comments": {}}, [], {}, str(tmp_path), [], pandoc=pd)
    back = docfile.load(str(path), None)
    for got in (back["pandoc"], pandoc_io.md_to_json(back["markdown"])):
        authors = pandoc_io._meta_plain(got["meta"]["authors"])
        assert [a.get("equal") for a in authors] == ["1", "1", None, "2", "2"]
