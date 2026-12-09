"""archive as prose's first citation source, and documents passed between people (prose/archivelink.py,
the build plan's sections 4.5 and 4.7). Every library here is a scratch one made by the test, in a
scratch archive settings folder (ARCHIVE_HOME); nothing touches the network."""
import json
import os
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from prose import archivelink, docfile, pandoc_io  # noqa: E402
from prose._labapp.references import locate  # noqa: E402
from prose._labapp.references.store import Library  # noqa: E402
from prose.citations import Citations  # noqa: E402

ROOTS = {"type": "article-journal", "title": "Root hydraulics of pistachio under drought",
         "author": [{"family": "Lee", "given": "Ana"}], "issued": {"date-parts": [[2020]]},
         "container-title": "Tree Physiology", "volume": "40", "page": "1-10", "DOI": "10.1000/roots"}
LEAVES = {"type": "article-journal", "title": "Leaf mass and canopy shape in bushy top trees",
          "author": [{"family": "Okafor", "given": "Chidi"}], "issued": {"date-parts": [[2022]]},
          "container-title": "Plant Cell", "volume": "34", "page": "200-215", "DOI": "10.1000/leaves", "PMID": "35000001"}
GENOME = {"type": "article-journal", "title": "A chromosome-level genome of pistachio",
          "author": [{"family": "Kim", "given": "Su"}], "issued": {"date-parts": [[2019]]},
          "container-title": "Genome Research", "volume": "29", "page": "100-110", "DOI": "10.1000/genome"}


def make_library(home, name, refs=(), kind="personal"):
    """A library in an archive settings folder (as archive lays it out), registered in its libraries.json."""
    os.environ["ARCHIVE_HOME"] = str(home)
    lib_id = {"Ana's library": "aaaaaaaa-0000-4000-8000-000000000001", "Giulia's library": "bbbbbbbb-0000-4000-8000-000000000002"}.get(
        name, f"cccccccc-0000-4000-8000-{abs(hash(name)) % 10**12:012d}")
    path = os.path.join(str(home), "libraries", lib_id, "repo")
    lib = Library.create(path, name, library_id=lib_id)
    for csl, key in refs:
        lib.add(dict(csl), key=key)
    lib.checkpoint("Added the papers")
    locate.register({"id": lib.id, "name": name, "path": path, "remote": None, "sync": False, "kind": kind})
    return lib


class Person:
    """One person's prose (their settings and archive libraries), as far as citing goes."""

    def __init__(self, tmp_path, who, monkeypatch):
        self.home = tmp_path / who / "archive"
        self.prefs = {"user_name": who}
        self.monkeypatch = monkeypatch
        self.cit = Citations(lambda: self.prefs, self.prefs.update)
        monkeypatch.setattr(self.cit, "zotero_search", lambda q, limit=25: [])
        monkeypatch.setattr(self.cit, "_zotero_library", lambda: [])
        monkeypatch.setattr(self.cit, "zotero_status", lambda: "not running")

    def __enter__(self):
        os.environ["ARCHIVE_HOME"] = str(self.home)
        return self

    def __exit__(self, *exc):
        return False

    @property
    def archive(self):
        return self.cit.archive

    def cite(self, refs: list, query: str) -> dict:
        """The first search result for query, cited: added to refs as the editor's addReferences does."""
        hit = self.cit.search(query)[0]
        assert hit.get("archive"), hit
        entry = dict(hit["csl"])
        refs.append(entry)
        return entry


@pytest.fixture()
def scratch(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "prose-cache"))
    import importlib

    import prose.archivelink
    import prose.constants
    importlib.reload(prose.constants)
    monkeypatch.setattr(prose.archivelink, "CACHE_DIR", str(tmp_path / "prose-cache"))
    monkeypatch.setattr(prose.archivelink.applink, "open_ref_url", lambda url: False)   # (never starts the real archive)
    monkeypatch.setenv("ARCHIVE_HOME", str(tmp_path / "nobody"))
    return tmp_path


def cite_para(*keys):
    """A paragraph citing these keys, as pandoc JSON."""
    return pandoc_io.md_to_json("See " + " and ".join(f"[@{k}]" for k in keys) + ".\n")


def save(path, refs, keys, settings):
    pd = cite_para(*keys)
    docfile.save(str(path), pandoc_io.json_to_md(pd), {"comments": {}}, refs, settings, str(path.parent), [], pd)


# 1. The source --------------------------------------------------------------------------------------

def test_no_archive_library_changes_nothing(scratch, monkeypatch):
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        assert p.archive.status()["libraries"] == []
        assert p.cit.search("Lee 2020") == []
        got = p.archive.document_opened([{**ROOTS, "id": "lee2020root"}], {"id": "d1"}, "Draft")
        assert got["libraries"] == 0 and got["added"] == [] and got["known"] == {}
        assert p.cit.status()["archive"]["libraries"] == []


def test_archive_results_first_with_their_library(scratch, monkeypatch):
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [(ROOTS, None), (LEAVES, None)])
        bib = scratch / "other.bib"
        bib.write_text("@article{lee2020other, title={Root hydraulics in other trees}, author={Lee, Ana}, year={2020}, doi={10.1000/other}}\n"
                       "@article{lee2020dup, title={Root hydraulics of pistachio under drought}, author={Lee, Ana}, year={2020}, doi={10.1000/ROOTS}}\n")
        p.prefs["bib_files"] = [str(bib)]
        found = p.cit.search("Lee et al., 2020 root")
        assert [f["source"] for f in found] == ["Ana's library", "other.bib"]   # (archive's first; the same DOI not twice)
        first = found[0]
        ref = lib.by_key(first["key"])
        assert first["archive"] == {"library": lib.id, "id": ref["id"], "libraryName": "Ana's library"}
        assert first["csl"]["_archive"] == {"library": lib.id, "id": ref["id"]}
        assert first["csl"]["id"] == ref["key"] and first["csl"]["_cited_by"] == "Ana"
        assert p.cit.search("10.1000/leaves")[0]["title"] == LEAVES["title"]   # (a DOI)
        assert p.cit.search("canopy bushy")[0]["key"] == lib.by_key(p.cit.search("canopy bushy")[0]["key"])["key"]
        st = p.cit.status()["archive"]
        assert st["enabled"] and st["libraries"][0]["name"] == "Ana's library" and st["libraries"][0]["count"] == 2
        # (the switch in Settings: off, archive isn't searched)
        p.prefs["archive_source"] = False
        assert [f["source"] for f in p.cit.search("Lee 2020 root")] == ["other.bib", "other.bib"]


def test_older_keys_resolve_through_aliases(scratch, monkeypatch):
    """A manuscript written before archive cites prose's own keys (li2009fast, Zotero's li2009fast-ab12):
    they find the library's reference (keys.aliases_for)."""
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [(ROOTS, None)])
        from prose.citations import make_key, zotero_key
        for old in (make_key(ROOTS), zotero_key(ROOTS)):
            got = p.archive.entries_for(keys=[old])
            assert got["missing"] == [] and got["entries"][0]["archive"]["library"] == lib.id
            assert got["entries"][0]["key"] == old   # (still cited by the document's key)
        got = p.archive.entries_for(urls=[f"archive://ref/{lib.id}/{lib.refs()[0]['id']}", "archive://ref/x/r00000000000"])
        assert len(got["entries"]) == 1 and got["missing"] == ["archive://ref/x/r00000000000"]


def test_folder_tie_files_what_is_cited(scratch, monkeypatch):
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [(ROOTS, None)])
        folder = p.archive.new_folder(lib.id, "pbts")
        settings = {"id": "doc1", "archiveFolder": {"library": lib.id, "folder": folder["id"]}}
        refs = []
        entry = p.cite(refs, "Lee root")
        zot = {**GENOME, "id": "kim2019chromosome-ab12"}   # (cited from Zotero: no archive id)
        got = p.archive.cited([entry, zot], settings, "Draft")
        assert got["filed"] == 2 and list(got["updates"]) == ["kim2019chromosome-ab12"]
        assert all(folder["id"] in r["folders"] for r in lib.refs())
        assert lib.by_key("kim2019chromosome-ab12")["id"] == got["updates"]["kim2019chromosome-ab12"]["id"]
        assert p.archive.describe_tie(settings)["folderName"] == "pbts"
        assert lib.history()[0]["message"].startswith("Put 2 references cited in “Draft” in “pbts”")


# 2. Documents passed between people (4.7) ------------------------------------------------------------------

def test_the_document_goes_to_a_coauthor_and_comes_back(scratch, monkeypatch):
    """The build plan's example: Ana's document cites from her library; Giulia cites a paper Ana lacks
    and one Ana has under another key; the document comes back. Ana's library gains the first, the
    second resolves without a duplicate, and the reference list is right."""
    doc = scratch / "pbts draft.pwf"
    ana, giulia = Person(scratch, "Ana", monkeypatch), Person(scratch, "Giulia", monkeypatch)
    with ana:
        lib_a = make_library(ana.home, "Ana's library", [(ROOTS, None), (GENOME, None)])
        refs = []
        roots = ana.cite(refs, "Lee root hydraulics")
        settings = {"id": "doc-pbts", "journal": "nature"}
        save(doc, refs, [roots["id"]], settings)
        genome_a = lib_a.by_key(ana.cit.search("chromosome genome pistachio")[0]["key"])
    with giulia:
        lib_g = make_library(giulia.home, "Giulia's library", [(LEAVES, None), (GENOME, "Kim2019-genome")])
        got = docfile.load(str(doc), None)
        opened = giulia.archive.document_opened(got["references"], got["settings"], "pbts draft")
        # (she lacks Ana's paper: it's added to her library, in "From pbts draft", saying who cited it)
        assert [a["key"] for a in opened["added"]] == [roots["id"]] and opened["who"] == "Ana"
        assert opened["target"]["folderName"] == "From pbts draft"
        assert lib_g.by_key(roots["id"])["origin"]["via"] == "document"
        refs = list(got["references"])
        leaves = giulia.cite(refs, "Okafor leaf mass")
        genome = giulia.cite(refs, "Kim chromosome genome")
        assert genome["id"] == "Kim2019-genome" != genome_a["key"]   # (her key for it isn't Ana's)
        save(doc, refs, [roots["id"], leaves["id"], genome["id"]], got["settings"])
    with ana:
        before = len(lib_a.refs())
        got = docfile.load(str(doc), None)
        keys = [r["id"] for r in got["references"]]
        assert keys == [roots["id"], leaves["id"], "Kim2019-genome"]
        opened = ana.archive.document_opened(got["references"], got["settings"], "pbts draft")
        # the paper she lacked: added (one checkpoint, Undo-able), said to be from Giulia
        assert [a["key"] for a in opened["added"]] == [leaves["id"]] and opened["who"] == "Giulia"
        assert opened["undo"] and opened["missing"] == [] and opened["close"] == []
        assert len(lib_a.refs()) == before + 1
        new = lib_a.by_key(leaves["id"])
        assert new["csl"]["DOI"] == LEAVES["DOI"] and new["origin"]["via"] == "document"
        assert new["origin"]["from"] == {"library": lib_g.id, "id": lib_g.by_key(leaves["id"])["id"]}
        assert any(f["name"] == "From pbts draft" and f["id"] in new["folders"] for f in lib_a.folders())
        # the one she has under another key: matched by its DOI, no duplicate, Giulia's key now one of its keys
        assert opened["known"]["Kim2019-genome"] == {"library": lib_a.id, "id": genome_a["id"], "how": "doi",
                                                    "libraryName": "Ana's library", "refKey": genome_a["key"]}
        assert sum(1 for r in lib_a.refs() if r["csl"].get("DOI") == GENOME["DOI"]) == 1
        assert lib_a.by_key("Kim2019-genome")["id"] == genome_a["id"]
        assert opened["known"][roots["id"]]["how"] == "id"
        # opened again: nothing more to do
        again = ana.archive.document_opened(got["references"], got["settings"], "pbts draft")
        assert again["added"] == [] and again["aliased"] == 0 and len(lib_a.refs()) == before + 1
        # the reference list, typeset from what the document carries
        bib = pandoc_io.bibliography_html(keys, got["references"], None)
        assert [b["id"] for b in bib] == sorted(keys, key=lambda k: {"Kim2019-genome": 0, roots["id"]: 1, leaves["id"]: 2}[k])
        text = " ".join(b["html"] for b in bib)
        for paper in (ROOTS, LEAVES, GENOME):
            assert paper["author"][0]["family"] in text
        assert "pistachio" in text.lower() and "leaf mass" in text.lower()
        # Undo on the notice takes the added paper out again
        assert ana.archive.undo(opened["undo"])["ok"]
        assert lib_a.by_key(leaves["id"]) is None and len(lib_a.refs()) == before


def test_ask_first_and_differences(scratch, monkeypatch):
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [(ROOTS, None)])
        mine = lib.refs()[0]
        p.prefs["archive_add_auto"] = False
        theirs = {**ROOTS, "id": mine["key"], "page": "1-12", "volume": "41"}   # (a typo fixed on their side)
        new = {**LEAVES, "id": "Okafor2022-xx"}
        opened = p.archive.document_opened([theirs, new], {"id": "d"}, "Draft")
        assert opened["added"] == [] and opened["missing"] == ["Okafor2022-xx"]   # (asked first: nothing added)
        assert [(d["key"], d["fields"]) for d in opened["differs"]] == [(mine["key"], ["volume", "pages"])]
        # Use Mine: the library's details, the document's key
        used = p.archive.use_mine(mine["key"], lib.id, mine["id"])["entry"]
        assert used["id"] == mine["key"] and used["page"] == "1-10" and used["_archive"]["id"] == mine["id"]
        # Use Theirs: no longer said to differ
        p.archive.keep_theirs(theirs, lib.id, mine["id"])
        assert p.archive.document_opened([theirs], {"id": "d"}, "Draft")["differs"] == []
        # Update My Library: the document's details into the library (undoable)
        got = p.archive.update_library(theirs, lib.id, mine["id"], "Draft")
        assert lib.get(mine["id"])["csl"]["volume"] == "41" and got["undo"]
        p.archive.undo(got["undo"])
        assert lib.get(mine["id"])["csl"]["volume"] == "40"
        # Add Them (the notice's button, asked first)
        added = p.archive.add_missing([theirs, new], ["Okafor2022-xx"], {"id": "d"}, "Draft")
        assert [a["key"] for a in added["added"]] == ["Okafor2022-xx"] and lib.by_key("Okafor2022-xx") is not None


def test_close_title_is_asked_about(scratch, monkeypatch):
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [({**ROOTS, "DOI": None}, None)])
        near = {**ROOTS, "DOI": None, "title": "Root hydraulic of pistachio under drought", "id": "lee2020rooth"}
        opened = p.archive.document_opened([near], {"id": "d"}, "Draft")
        assert opened["added"] == [] and [c["key"] for c in opened["close"]] == ["lee2020rooth"]
        c = opened["close"][0]
        got = p.archive.confirm_close(near, c["library"], c["id"], True, {"id": "d"}, "Draft")
        assert got["known"]["id"] == lib.refs()[0]["id"] and lib.by_key("lee2020rooth")["id"] == c["id"]


def test_combine_merges_references_by_paper(scratch, monkeypatch):
    """Combine (4.7 rule 7): a co-author's copy's references merged by paper; their key for a paper this
    document cites is changed to this document's; a different paper under one of this document's keys
    comes in as key-2 (rule 6) and is said."""
    from prose.app.api import Api
    ours = [{**ROOTS, "id": "Lee2020-ab"}, {**GENOME, "id": "Kim2019-qq"}]
    theirs = [{**ROOTS, "id": "lee2020root"}, {**LEAVES, "id": "Kim2019-qq"}]
    copy = scratch / "their copy.pwf"
    save(copy, theirs, ["lee2020root", "Kim2019-qq"], {"id": "x"})
    api = Api()
    ws = api._new_workspace()
    got = api.combine_read(ws.id, str(copy), ours)
    assert got["references"] == [{**LEAVES, "id": "Kim2019-qq-2"}]
    assert got["renamed"] == [{"from": "Kim2019-qq", "to": "Kim2019-qq-2", "title": LEAVES["title"]}]
    cites = [c["citationId"] for b in got["pandoc"]["blocks"] for x in b["c"] if x.get("t") == "Cite" for c in x["c"][0]]
    assert cites == ["Lee2020-ab", "Kim2019-qq-2"]
    words = json.dumps(got["pandoc"])
    assert "@Lee2020-ab" in words and "@Kim2019-qq-2" in words and "@lee2020root" not in words
    # (without this document's references, as before: theirs as they are)
    assert "references" not in api.combine_read(ws.id, str(copy))
    api.close_document(ws.id)


def test_rename_cites_only_whole_keys():
    pd = cite_para("a", "ab")
    archivelink.rename_cites(pd, {"a": "ab", "ab": "c"})
    cites = [c["citationId"] for b in pd["blocks"] for x in b["c"] if x.get("t") == "Cite" for c in x["c"][0]]
    assert cites == ["ab", "c"]
    strs = [s["c"] for b in pd["blocks"] for x in b["c"] if x.get("t") == "Cite" for s in x["c"][1] if s.get("t") == "Str"]
    assert strs == ["[@ab]", "[@c]"]


def test_export_references_leave_out_archive_notes(scratch, monkeypatch, tmp_path):
    from prose import refexport
    entry = {**ROOTS, "id": "Lee2020-ab", "_archive": {"library": "L", "id": "r000000000aa"}, "_cited_by": "Ana"}
    for fmt in ("bib", "ris", "json"):
        out = tmp_path / f"refs.{fmt}"
        assert refexport.write([entry], fmt, str(out)) == 1
        text = out.read_text()
        assert "_archive" not in text and "r000000000aa" not in text and "Lee" in text
    assert "@article{Lee2020-ab," in (tmp_path / "refs.bib").read_text()


def test_shared_library_is_not_there_yet():
    got = archivelink.make_shared_library("pbts draft", ["giulia"])
    assert got["available"] is False and "aren't ready" in got["message"]


def test_cite_in_prose_message(scratch, monkeypatch):
    """archive's Cite in prose: the message the channel brings reaches the editor in front."""
    from prose.app.api import Api
    api = Api()
    calls = []
    monkeypatch.setattr(api, "_to_front_editor", lambda call: calls.append(call) or True)
    item = {**ROOTS, "id": "Lee2020-ab", "_archive": {"library": "L", "id": "r000000000aa"}}
    assert api._applink_message({"action": "cite", "items": [item]}) == {"ok": True}
    assert calls[0].startswith("archiveCite(") and "Lee2020-ab" in calls[0]
    assert api._applink_message({"action": "cite", "items": []})["ok"] is False
    monkeypatch.setattr(api, "_to_front_editor", lambda call: False)
    assert api._applink_message({"action": "cite", "items": [item]}) == {"ok": False, "error": "No document is open in prose"}


def test_show_in_archive(scratch, monkeypatch):
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        sent = []
        monkeypatch.setattr(archivelink.applink, "send", lambda app, msg, timeout=3.0: sent.append((app, msg)) or {"ok": True})
        assert p.archive.show("L", "r000000000aa") == {"ok": True, "error": None}
        assert sent == [("archive", {"action": "show", "library": "L", "id": "r000000000aa"})]
        opened = []
        monkeypatch.setattr(archivelink.applink, "send", lambda app, msg, timeout=3.0: None)
        monkeypatch.setattr(archivelink.applink, "open_ref_url", lambda url: opened.append(url) or True)
        assert p.archive.show("L", "r000000000aa") == {"ok": True, "started": True}
        assert opened == ["archive://ref/L/r000000000aa"]


def test_without_archive_prose_shows_nothing_of_it(tmp_path, monkeypatch):
    """archive not installed (no library on this computer, the usual case): hello says so, the editor
    then offers no archive menu items, buttons or settings (archivelink.js), and citing asks archive
    nothing. A library made later is noticed (archive_present), and Shared Library waits for archive's
    sharing code."""
    monkeypatch.setenv("ARCHIVE_HOME", str(tmp_path / "no-archive"))
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.app.api
    importlib.reload(prose.app.api)
    api = prose.app.api.Api()
    hello = api.hello()
    assert hello["archive"] is False and hello["archiveShared"] is False
    assert api.archive_present() is False
    assert api.archive_status()["libraries"] == []
    assert not os.path.exists(tmp_path / "no-archive")   # (nothing written in archive's folder)
    # (a citation search, a cite rule and a document's references: nothing found, nothing changed)
    assert api.archive_cite_rule([{"id": "x", "title": "T"}], [], "doc")["swaps"] == []
    make_library(tmp_path / "no-archive", "Ana's library", [(ROOTS, "Lee2020-ab")])
    assert api.archive_present() is True
