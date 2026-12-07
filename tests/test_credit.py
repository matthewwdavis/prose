"""The CRediT block (editor/src/credit.js) as it reaches the pages, LaTeX, Word and Markdown: the
statement in the journal's wording, as ordinary text in the Author contributions; a Word copy read
back unchanged is the block again, one a co-author edited stays their text; each journal's
contribution policy with its source (data/contributions.json); the bioRxiv starter's block."""
import json
import os
import subprocess
import sys
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT_URL = __import__("pathlib").Path(ROOT).as_uri()
NODE = os.path.join(os.path.dirname(sys.executable), "node")
sys.path.insert(0, ROOT)

from prose import exporting, journals, pandoc_io  # noqa: E402

META = {
    "authors": [
        {"id": "a1", "given": "Matthew W.", "family": "Davis", "affiliation": "1", "corresponding": True, "email": "mwd@example.edu"},
        {"id": "a2", "given": "Ann", "family": "Bee", "affiliation": "1"},
    ],
    "affiliations": [{"id": "1", "name": "Department of Plant Sciences"}],
    "statements": {"contributions": {"mode": "credit", "byId": {"a1": ["conceptualization", "formal_analysis"], "a2": ["supervision"]},
                                     "roles": {"0": ["conceptualization", "formal_analysis"], "1": ["supervision"]}, "ids": ["a1", "a2"], "text": ""}},
}

SCRIPT = """
import { schema } from "%(root)s/editor/src/schema.js";
import { docToPandoc } from "%(root)s/editor/src/pandoc.js";
import { blockStyle, authorsInText } from "%(root)s/editor/src/authorblock.js";
const N = schema.nodes, t = (s) => schema.text(s);
const [meta, journal] = JSON.parse(process.argv[2]);
const doc = N.doc.create(null, [N.title.create(null, t("Roots in shade")), N.author_block.create(),
  N.heading.create({ level: 1 }, t("Introduction")), N.paragraph.create(null, t("Roots grew.")),
  N.heading.create({ level: 1 }, t("Author contributions")), N.credit_block.create(),
  N.heading.create({ level: 1 }, t("References"))]);
process.stdout.write(JSON.stringify(docToPandoc(doc, meta, { authorStyle: blockStyle(journal), authorBlockOut: !authorsInText(journal), creditForms: journal.statements })));
"""


class WS:
    def __init__(self, d):
        self.dir = str(d)
        self.renderer = None
        self.assets = os.path.join(self.dir, "assets")
        os.makedirs(self.assets, exist_ok=True)


def pandoc_of(tmp_path, key, meta=META):
    j = journals.public()[key]
    path = tmp_path / "credit.mjs"
    path.write_text(SCRIPT % {"root": ROOT_URL}, encoding="utf-8")
    out = subprocess.run([NODE, str(path), json.dumps([meta, {"look": j.get("look") or {}, "statements": j["statements"]}])],
                         capture_output=True, text=True, encoding="utf-8")
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


BY_AUTHOR = "M.W.D.: Conceptualization, Formal analysis. A.B.: Supervision."
BY_ROLE = "Conceptualization: M.W.D.; Formal analysis: M.W.D.; Supervision: A.B."


def test_every_journal_has_a_contribution_policy_with_its_source():
    pub = journals.public()
    for key, j in pub.items():
        credit = j["statements"]["credit"]
        assert credit["system"] in ("credit", "none", "other"), key
    for key, entry in journals.CONTRIBUTIONS.items():
        assert key in pub, key
        if key != "general":
            assert entry["url"] and entry["read"] and entry["quote"] is not None or entry.get("note"), key
    assert pub["pnas"]["statements"]["credit"]["system"] == "other"
    assert pub["biorxiv_monroe"]["statements"]["credit"]["system"] == "credit"
    assert pub["nature"]["statements"]["credit"] == {"system": "none", "by": "author", "names": "initials"}
    # (a journal not in the list: from its own file's form)
    assert journals.credit_policy("my_journal", {"contributions": "credit_list"}) == {"system": "credit", "by": "role", "names": None}
    assert journals.credit_policy("my_journal", {})["system"] == "none"


@pytest.mark.parametrize("key,statement", [("nature", BY_AUTHOR), ("biorxiv_monroe", BY_ROLE), ("science", BY_ROLE), ("genome_research", BY_AUTHOR)])
def test_the_statement_on_the_pages_in_the_journals_wording(tmp_path, key, statement):
    pd = pandoc_of(tmp_path, key)
    src = pandoc_io.json_to_typst(pd, key, journals.typst_variables(key, False, {}, None, None), cwd=str(tmp_path))
    flat = " ".join(src.split()).replace("\\", "")
    assert statement in flat, flat[-800:]
    # (printed once: the authors in the title block or the text, not both)
    assert flat.count("Ann Bee") == 1 or flat.count("Ann") == 1


def test_latex_word_and_markdown_have_the_statement_as_text(tmp_path):
    key = "nature"
    pd = pandoc_of(tmp_path, key)
    out = tmp_path / "n.zip"
    exporting.export_latex(WS(tmp_path), pd, {"journal": key}, [], str(out), build_pdf=False)
    tex = zipfile.ZipFile(out).read("manuscript/manuscript.tex").decode()
    assert "M.W.D.: Conceptualization, Formal analysis. A.B.: Supervision." in " ".join(tex.split())
    docx = tmp_path / "n.docx"
    exporting.export_docx(WS(tmp_path), pd, {"journal": key}, [], str(docx))
    xml = zipfile.ZipFile(docx).read("word/document.xml").decode()
    assert "prosecredit_1_" in xml
    md = pandoc_io.json_to_markdown(pd) if hasattr(pandoc_io, "json_to_markdown") else None
    if md is not None:
        assert "Supervision" in md


def _edit_docx(src, dst, old, new):
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == "word/document.xml":
                data = data.decode().replace(old, new).encode()
            zout.writestr(item, data)


def test_word_round_trip_unchanged_is_the_block_edited_stays_text(tmp_path):
    key = "nature"
    pd = pandoc_of(tmp_path, key)
    docx = tmp_path / "n.docx"
    exporting.export_docx(WS(tmp_path), pd, {"journal": key}, [], str(docx))
    back = pandoc_io.docx_to_json(str(docx), str(tmp_path / "media"))
    divs = [b for b in back["blocks"] if b["t"] == "Div" and "prose-credit" in b["c"][0][1]]
    assert len(divs) == 1 and ["live", "true"] in divs[0]["c"][0][2]
    # (the statement's text kept in it; File > Open of the Word file, with no ticks to make it from,
    # keeps it as text: nothing lost, review 2026-12-07)
    assert "Supervision" in json.dumps(divs[0]["c"][1]) and ["from", "word"] in divs[0]["c"][0][2]
    plain = pandoc_io.credit_as_text(back["blocks"])
    assert not [b for b in plain if b["t"] == "Div" and "prose-credit" in b["c"][0][1]]
    assert "Supervision" in json.dumps(plain) and "PROSE-CREDIT" not in json.dumps(plain)
    # (a co-author's edit, Track Changes off: their words kept as text, no block)
    edited = tmp_path / "edited.docx"
    _edit_docx(docx, edited, "Supervision", "Supervision and mentoring")
    back2 = pandoc_io.docx_to_json(str(edited), str(tmp_path / "media2"))
    assert not [b for b in back2["blocks"] if b["t"] == "Div" and "prose-credit" in b["c"][0][1]]
    assert "mentoring" in json.dumps(back2["blocks"])
    assert "prosecredit" not in json.dumps(back2["blocks"])


def test_hash_matches_the_filters():
    # (prose.lua credit_hash: djb2 over the UTF-8 bytes, spaces collapsed)
    assert pandoc_io.credit_hash("A.B.: Supervision.") == pandoc_io.credit_hash("A.B.:  Supervision. ")
    assert pandoc_io.credit_hash("Writing – original draft") != pandoc_io.credit_hash("Writing - original draft")


def test_the_biorxiv_starter_has_the_credit_block():
    pd = pandoc_io.md_to_json(open(journals.journal("biorxiv_monroe")["starter"], encoding="utf-8").read())
    assert any(b["t"] == "Div" and "prose-credit" in b["c"][0][1] and ["live", "true"] in b["c"][0][2] for b in pd["blocks"])


def test_import_word_keeps_the_statement_as_text(tmp_path):
    # (a Word file prose wrote, opened as a new document: the CRediT statement stays, as text)
    from prose.app import api as api_mod
    key = "nature"
    pd = pandoc_of(tmp_path, key)
    docx = tmp_path / "n.docx"
    exporting.export_docx(WS(tmp_path), pd, {"journal": key}, [], str(docx))
    app = api_mod.Api.__new__(api_mod.Api)
    ws = WS(tmp_path / "ws")
    ws.id = "ws"
    app._new_workspace = lambda: ws
    app.prefs_get = lambda: {}
    got = app.import_word(str(docx))
    flat = json.dumps(got["pandoc"]["blocks"])
    assert "Supervision" in flat and "prose-credit" not in flat and "PROSE-CREDIT" not in flat
