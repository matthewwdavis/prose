"""The citation carrier in prose's Word files (exporting.word_carrier, wordimport.carrier_citations;
the carrier itself is labapp's references/carrier.py): a Word export's citations linked to their
papers, in archive's controls, with the papers' details in the file; read by archive's Word add-in
(its JavaScript reader, labapp/web/carrier.js); and read back into prose as citations, from prose's
own file, from one with links only (through Google Docs), and from one archive's add-in wrote."""
import json
import os
import re
import subprocess
import sys
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NODE = os.path.join(os.path.dirname(sys.executable), "node")

REFS = [{"id": "smith2020", "type": "article-journal", "title": "Roots in dry soil", "author": [{"family": "Smith", "given": "A"}],
         "issued": {"date-parts": [[2020]]}, "container-title": "J Plants", "DOI": "10.5555/smith.2020",
         "_archive": {"id": "r-smith", "library": "lib-1"}},
        {"id": "jones2019", "type": "book", "title": "A book on leaves", "author": [{"family": "Jones", "given": "B"}],
         "issued": {"date-parts": [[2019]]}, "publisher": "P", "PMID": "123"}]
MD = "Plants grow [@smith2020, p. 4]. As @jones2019 says, roots matter [see @smith2020; @jones2019].\n"


@pytest.fixture()
def api(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.workspace
    importlib.reload(prose.workspace)
    import prose.app.api
    importlib.reload(prose.app.api)
    a = prose.app.api.Api()
    yield a
    for ws in list(a.workspaces.values()):
        ws.close()


def export(api, tmp_path, md=MD, refs=REFS, journal="nature"):
    from prose import exporting, pandoc_io
    ws = api.workspace(api.new_document()["docId"])
    out = str(tmp_path / "paper.docx")
    exporting.export_docx(ws, pandoc_io.md_to_json(md), {"journal": journal, "cites": True}, refs, out)
    return out


def word_into(api, path, library=()):
    api.citations.library = lambda force=False: list(library)
    return api._word_into(path, api.workspace(api.new_document()["docId"]))


def cites(pd):
    out = []

    def walk(x):
        if isinstance(x, dict):
            if x.get("t") == "Cite":
                out.append([(c["citationId"], c["citationMode"]["t"], json.dumps(c["citationPrefix"]), json.dumps(c["citationSuffix"])) for c in x["c"][0]])
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
    walk(pd)
    return out


def text_of(pd):
    from prose.paperpile import stringify
    return " ".join(stringify(b["c"]) for b in pd["blocks"] if b.get("t") in ("Para", "Plain"))


def test_export_writes_the_carrier(api, tmp_path):
    from prose._labapp.references import carrier
    path = export(api, tmp_path)
    got = carrier.read_docx(path)
    assert [c["source"] for c in got["citations"]] == ["control", "control", "control"]
    # (the text after as typed, the page in the citation's own text: citeforms.lua; in the sentence, the name before it)
    assert [c["text"] for c in got["citations"]] == ["1, p.\u00a04", "Jones2", "see 1,2"]
    first, second, third = (c["citation"] for c in got["citations"])
    assert first["i"] == [{"k": "smith2020", "a": "r-smith", "lib": "lib-1", "doi": "10.5555/smith.2020", "loc": "4"}]
    assert second["i"] == [{"k": "jones2019", "pmid": "123", "f": "text"}]
    assert [it.get("pre") for it in third["i"]] == ["see", None]
    assert got["bibliography"] and "Roots in dry soil" in got["bibliography"]["text"]
    data = got["data"]
    assert data["style"] == "nature" and set(data["items"]) == {"smith2020", "jones2019"}
    assert set(data["citations"]) == {"1", "2", "3"}
    with zipfile.ZipFile(path) as z:
        xml = z.read("word/document.xml").decode()
        types = z.read("[Content_Types].xml").decode()
        rels = z.read("word/_rels/document.xml.rels").decode()
    # (citations read as the text around them: no Hyperlink style; the part declared)
    for sdt in re.findall(r'<w:sdt>.*?<w:tag w:val="archive-citation"/>.*?</w:sdt>', xml, re.S):
        assert 'w:val="Hyperlink"' not in sdt
    assert "customXmlProperties+xml" in types and "relationships/customXml" in rels


def test_round_trip_through_the_add_ins_reader_and_back_into_prose(api, tmp_path):
    from prose._labapp.references import carrier
    path = export(api, tmp_path)
    with zipfile.ZipFile(path) as z:
        doc, rels = z.read("word/document.xml").decode(), z.read("word/_rels/document.xml.rels").decode()
        part = next(z.read(n).decode() for n in z.namelist() if re.match(r"customXml/item\d+\.xml$", n))
    # archive's Word add-in reads it with labapp/web/carrier.js: the same citations as Python
    js = """
import { readXml, parsePart, resolve } from %s;
let s = ""; for await (const c of process.stdin) s += c;
const { doc, rels, part } = JSON.parse(s);
const found = readXml(doc, rels);
process.stdout.write(JSON.stringify({ found, resolved: resolve(found, parsePart(part)) }));
""" % json.dumps("file://" + os.path.join(ROOT, "prose", "_labapp", "web", "carrier.js"))
    script = tmp_path / "read.mjs"
    script.write_text(js)
    out = json.loads(subprocess.run([NODE, str(script)], input=json.dumps({"doc": doc, "rels": rels, "part": part}),
                                    capture_output=True, text=True, encoding="utf-8", check=True).stdout)
    py = carrier.read_xml(doc, rels)
    assert out["found"]["citations"] == py["citations"]
    assert [[p["csl"].get("title") for p in r["papers"]] for r in out["resolved"]] == [["Roots in dry soil"], ["A book on leaves"], ["Roots in dry soil", "A book on leaves"]]
    # Back into prose: the same citations (keys, page, form, prefix), and no reference list kept as text
    back = word_into(api, path, REFS)
    assert cites(back["pandoc"]) == [
        [("smith2020", "NormalCitation", "[]", json.dumps([{"t": "Str", "c": ","}, {"t": "Space"}, {"t": "Str", "c": "p."}, {"t": "Space"}, {"t": "Str", "c": "4"}]))],
        [("jones2019", "AuthorInText", "[]", "[]")],
        [("smith2020", "NormalCitation", json.dumps([{"t": "Str", "c": "see"}]), "[]"), ("jones2019", "NormalCitation", "[]", "[]")]]
    assert "Roots in dry soil" not in text_of(back["pandoc"])
    assert back["carrier"] == {"citations": 3, "found": 4, "added": 0}
    assert sorted(r["id"] for r in back["references"]) == ["jones2019", "smith2020"]


def test_links_only_still_cite_and_papers_not_in_the_library_come_from_the_file(api, tmp_path):
    path = export(api, tmp_path)
    # As through Google Docs: the controls and the part gone, the links kept
    plain = str(tmp_path / "links-only.docx")
    with zipfile.ZipFile(path) as z, zipfile.ZipFile(plain, "w", zipfile.ZIP_DEFLATED) as out:
        for i in z.infolist():
            if i.filename.startswith("customXml/"):
                continue
            data = z.read(i.filename)
            if i.filename == "word/document.xml":
                xml = data.decode()
                xml = re.sub(r"<w:sdt><w:sdtPr>.*?</w:sdtPr><w:sdtContent>", "", xml, flags=re.S).replace("</w:sdtContent></w:sdt>", "")
                data = xml.encode()
            out.writestr(i, data)
    library = [{**REFS[0], "id": "Smith2020-xy", "_archive": {}}]   # (the same paper under another key: found by its DOI)
    back = word_into(api, plain, library)
    keys = [[c[0] for c in cite] for cite in cites(back["pandoc"])]
    assert keys == [["Smith2020-xy"], ["jones2019"], ["Smith2020-xy", "jones2019"]]
    jones = next(r for r in back["references"] if r["id"] == "jones2019")
    assert jones.get("PMID") == "123"   # (only what the link says: no part to read)
    assert back["carrier"]["added"] == 1


def test_a_file_archives_word_add_in_wrote(api, tmp_path):
    """As the add-in leaves a document: its own text in a control, linked; the part with the papers."""
    from prose._labapp.references import carrier
    path = export(api, tmp_path, md="Nothing cited here.\n")
    cit = {"id": "1", "i": [{"k": "Okafor2019-ab", "doi": "10.5555/okafor.2019", "loc": "12", "lb": "chapter", "f": "year"}]}
    link = carrier.link(cit)
    data = carrier.part_data("apa", "en-GB", {"Okafor2019-ab": {"id": "Okafor2019-ab", "type": "article-journal", "title": "Selection on genomes",
                                                                "author": [{"family": "Okafor", "given": "A."}], "issued": {"date-parts": [[2019]]}}},
                             {"1": cit})
    with zipfile.ZipFile(path) as z:
        files = {i.filename: z.read(i.filename) for i in z.infolist()}
    rels = files["word/_rels/document.xml.rels"].decode().replace(
        "</Relationships>", f'<Relationship Id="rId777" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="{link.replace("&", "&amp;")}" TargetMode="External"/></Relationships>')
    run = '<w:r><w:t xml:space="preserve">(2019, chap. 12)</w:t></w:r>'
    sdt = carrier.citation_sdt(f'<w:hyperlink r:id="rId777">{run}</w:hyperlink>', 5)
    xml = files["word/document.xml"].decode()
    xml = xml.replace("</w:t></w:r></w:p>", "</w:t></w:r>" + sdt + "</w:p>", 1)
    files["word/document.xml"] = xml.encode()
    files["word/_rels/document.xml.rels"] = rels.encode()
    files["customXml/item1.xml"] = carrier.part_xml(data).encode()
    out = str(tmp_path / "from-word.docx")
    with zipfile.ZipFile(out, "w") as z:
        for n, b in files.items():
            z.writestr(n, b)
    back = word_into(api, out, [])
    assert cites(back["pandoc"]) == [[("Okafor2019-ab", "SuppressAuthor", "[]",
                                       json.dumps([{"t": "Str", "c": ","}, {"t": "Space"}, {"t": "Str", "c": "chap."}, {"t": "Space"}, {"t": "Str", "c": "12"}]))]]
    ref = back["references"][0]
    assert ref["title"] == "Selection on genomes" and ref["DOI"] == "10.5555/okafor.2019"


def test_cross_references_and_documents_without_citations_are_left_alone(api, tmp_path):
    from prose import exporting
    pd = {"pandoc-api-version": [1, 23], "meta": {}, "blocks": [{"t": "Para", "c": [
        {"t": "Cite", "c": [[{"citationId": "fig-1", "citationPrefix": [], "citationSuffix": [], "citationMode": {"t": "NormalCitation"},
                              "citationNoteNum": 0, "citationHash": 0}], [{"t": "Str", "c": "[@fig-1]"}]]}]}]}
    same, data = exporting.carrier_links(pd, REFS)
    assert data is None and same["blocks"][0]["c"][0]["t"] == "Cite"
    assert exporting.word_carrier(str(tmp_path / "none.docx"), None) == 0


def test_a_found_dois_record_goes_into_the_carrier_never_who_confirmed_it(api, tmp_path):
    """Merge check M2 (labapp doifound): a cited reference whose DOI an app found takes the record of how
    it came into the Word file's carrier (labapp carrier.found_outside), a confirmation only as true."""
    from prose import exporting, pandoc_io
    found = {"doi": "10.5555/smith.2020", "by": "title", "when": "2026-12-01T09:00:00Z", "filled": {},
             "confirmed": {"by": "Ben", "when": "2026-12-02T10:00:00Z"}}
    refs = [{**REFS[0], "_archive_doi_found": found}, REFS[1]]
    _pd, data = exporting.carrier_links(pandoc_io.md_to_json(MD), refs)
    item = data["items"]["smith2020"]
    assert item["_archive_doi_found"] == {**{k: v for k, v in found.items() if k != "confirmed"}, "confirmed": True}
    assert "Ben" not in json.dumps(data) and "_archive_doi_found" not in data["items"]["jones2019"]


def through_the_editor(pd, tmp_path):
    """pandoc's document as the editor takes it in and gives it out again (editor/src/pandoc.js
    pandocToDoc, docToPandoc): what a Word file's citations are once opened, then exported."""
    js = """
import { pandocToDoc, docToPandoc } from %s;
let s = ""; for await (const c of process.stdin) s += c;
process.stdout.write(JSON.stringify(docToPandoc(pandocToDoc(JSON.parse(s)).doc, {})));
""" % json.dumps("file://" + os.path.join(ROOT, "editor", "src", "pandoc.js"))
    script = tmp_path / "editor.mjs"
    script.write_text(js)
    return json.loads(subprocess.run([NODE, str(script)], input=json.dumps(pd), capture_output=True, text=True, encoding="utf-8", check=True).stdout)


@pytest.mark.skipif(not os.path.isdir(os.path.join(ROOT, "editor", "node_modules")), reason="the editor's packages (npm install in editor/)")
def test_each_papers_own_page_comes_back_and_goes_out_again(api, tmp_path):
    """A citation of several papers each with its own page (as archive's Word add-in writes one, and
    prose's export of it): read in, through the editor (its citation keeps every paper's page:
    citeforms.js each), and out to Word again with each page on its paper."""
    from prose import exporting
    from prose._labapp.references import carrier
    # A Word file with one citation of three papers: pages 3 and 12 (chapter) on the first two, 5 on the last, "see" before
    path = export(api, tmp_path, md="Nothing cited here.\n")
    cit = {"id": "1", "i": [{"k": "smith2020", "doi": "10.5555/smith.2020", "loc": "3", "pre": "see"},
                            {"k": "Okafor2019-ab", "doi": "10.5555/okafor.2019", "loc": "12", "lb": "chapter"},
                            {"k": "jones2019", "pmid": "123", "loc": "5"}]}
    okafor = {"id": "Okafor2019-ab", "type": "article-journal", "title": "Selection on genomes", "author": [{"family": "Okafor", "given": "A."}],
              "issued": {"date-parts": [[2019]]}, "DOI": "10.5555/okafor.2019"}
    link = carrier.link(cit)
    with zipfile.ZipFile(path) as z:
        files = {i.filename: z.read(i.filename) for i in z.infolist()}
    rels = files["word/_rels/document.xml.rels"].decode().replace(
        "</Relationships>", f'<Relationship Id="rId777" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="{link.replace("&", "&amp;")}" TargetMode="External"/></Relationships>')
    sdt = carrier.citation_sdt('<w:hyperlink r:id="rId777"><w:r><w:t xml:space="preserve">(see Smith, 2020, p. 3; Okafor, 2019, chap. 12; Jones, 2019, p. 5)</w:t></w:r></w:hyperlink>', 5)
    files["word/document.xml"] = files["word/document.xml"].decode().replace("</w:t></w:r></w:p>", "</w:t></w:r>" + sdt + "</w:p>", 1).encode()
    files["word/_rels/document.xml.rels"] = rels.encode()
    files["customXml/item1.xml"] = carrier.part_xml(carrier.part_data("apa", "en-GB", {"Okafor2019-ab": okafor}, {"1": cit})).encode()
    word = str(tmp_path / "from-word.docx")
    with zipfile.ZipFile(word, "w") as z:
        for n, b in files.items():
            z.writestr(n, b)
    back = word_into(api, word, REFS)
    pages = [json.loads(c[3]) for c in cites(back["pandoc"])[0]]
    assert [p and text_of({"blocks": [{"t": "Para", "c": p}]}) for p in pages] == [", p. 3", ", chap. 12", ", p. 5"]
    # Through the editor, as opening the file and exporting it again does
    edited = through_the_editor(back["pandoc"], tmp_path)
    assert cites(edited) == cites(back["pandoc"])
    out = str(tmp_path / "again.docx")
    ws = api.workspace(api.new_document()["docId"])
    exporting.export_docx(ws, edited, {"journal": "nature", "cites": True}, back["references"], out)
    items = carrier.read_docx(out)["citations"][0]["citation"]["i"]
    assert [(it["k"], it.get("loc"), it.get("lb"), it.get("pre")) for it in items] == [
        ("smith2020", "3", None, "see"), ("Okafor2019-ab", "12", "chapter", None), ("jones2019", "5", None, None)]
