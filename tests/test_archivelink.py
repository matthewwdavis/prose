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

ROOTS = {"type": "article-journal", "title": "Root hydraulics of birch under drought",
         "author": [{"family": "Lee", "given": "Ana"}], "issued": {"date-parts": [[2020]]},
         "container-title": "Tree Physiology", "volume": "40", "page": "1-10", "DOI": "10.1000/roots"}
LEAVES = {"type": "article-journal", "title": "Leaf curl and canopy shape in alder trees",
          "author": [{"family": "Okafor", "given": "Chidi"}], "issued": {"date-parts": [[2022]]},
          "container-title": "Plant Cell", "volume": "34", "page": "200-215", "DOI": "10.1000/leaves", "PMID": "35000001"}
GENOME = {"type": "article-journal", "title": "A chromosome-level genome of birch",
          "author": [{"family": "Kim", "given": "Su"}], "issued": {"date-parts": [[2019]]},
          "container-title": "Genome Research", "volume": "29", "page": "100-110", "DOI": "10.1000/genome"}


def make_library(home, name, refs=(), kind="personal"):
    """A library in an archive settings folder (as archive lays it out), registered in its libraries.json."""
    os.environ["ARCHIVE_HOME"] = str(home)
    lib_id = {"Ana's library": "aaaaaaaa-0000-4000-8000-000000000001", "Livia's library": "bbbbbbbb-0000-4000-8000-000000000002"}.get(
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
                       "@article{lee2020dup, title={Root hydraulics of birch under drought}, author={Lee, Ana}, year={2020}, doi={10.1000/ROOTS}}\n")
        p.prefs["bib_files"] = [str(bib)]
        found = p.cit.search("Lee et al., 2020 root")
        assert [f["source"] for f in found] == ["Ana's library", "other.bib"]   # (archive's first; the same DOI not twice)
        first = found[0]
        ref = lib.by_key(first["key"])
        assert first["archive"] == {"library": lib.id, "id": ref["id"], "libraryName": "Ana's library"}
        assert first["csl"]["_archive"] == {"library": lib.id, "id": ref["id"]}
        assert first["csl"]["id"] == ref["key"] and first["csl"]["_cited_by"] == "Ana"
        assert p.cit.search("10.1000/leaves")[0]["title"] == LEAVES["title"]   # (a DOI)
        assert p.cit.search("canopy alder")[0]["key"] == lib.by_key(p.cit.search("canopy alder")[0]["key"])["key"]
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
        folder = p.archive.new_folder(lib.id, "lfcs")
        settings = {"id": "doc1", "archiveFolder": {"library": lib.id, "folder": folder["id"]}}
        refs = []
        entry = p.cite(refs, "Lee root")
        zot = {**GENOME, "id": "kim2019chromosome-ab12"}   # (cited from Zotero: no archive id)
        got = p.archive.cited([entry, zot], settings, "Draft")
        assert got["filed"] == 2 and list(got["updates"]) == ["kim2019chromosome-ab12"]
        assert all(folder["id"] in r["folders"] for r in lib.refs())
        assert lib.by_key("kim2019chromosome-ab12")["id"] == got["updates"]["kim2019chromosome-ab12"]["id"]
        assert p.archive.describe_tie(settings)["folderName"] == "lfcs"
        assert lib.history()[0]["message"].startswith("Put 2 references cited in “Draft” in “lfcs”")


# 2. Documents passed between people (4.7) ------------------------------------------------------------------

def test_the_document_goes_to_a_coauthor_and_comes_back(scratch, monkeypatch):
    """The build plan's example: Ana's document cites from her library; Livia cites a paper Ana lacks
    and one Ana has under another key; the document comes back. Ana's library gains the first, the
    second resolves without a duplicate, and the reference list is right."""
    doc = scratch / "lfcs draft.pwf"
    ana, livia = Person(scratch, "Ana", monkeypatch), Person(scratch, "Livia", monkeypatch)
    # (both chose Settings ▸ Citation Sources' "add them without asking"; it starts off: the next test)
    ana.prefs["archive_add_auto"] = livia.prefs["archive_add_auto"] = True
    with ana:
        lib_a = make_library(ana.home, "Ana's library", [(ROOTS, None), (GENOME, None)])
        refs = []
        roots = ana.cite(refs, "Lee root hydraulics")
        settings = {"id": "doc-lfcs", "journal": "nature"}
        save(doc, refs, [roots["id"]], settings)
        genome_a = lib_a.by_key(ana.cit.search("chromosome genome birch")[0]["key"])
    with livia:
        lib_g = make_library(livia.home, "Livia's library", [(LEAVES, None), (GENOME, "Kim2019-genome")])
        got = docfile.load(str(doc), None)
        opened = livia.archive.document_opened(got["references"], got["settings"], "lfcs draft")
        # (she lacks Ana's paper: it's added to her library, in "From lfcs draft", saying who cited it)
        assert [a["key"] for a in opened["added"]] == [roots["id"]] and opened["who"] == "Ana"
        assert opened["target"]["folderName"] == "From lfcs draft"
        assert lib_g.by_key(roots["id"])["origin"]["via"] == "document"
        refs = list(got["references"])
        leaves = livia.cite(refs, "Okafor leaf curl")
        genome = livia.cite(refs, "Kim chromosome genome")
        assert genome["id"] == "Kim2019-genome" != genome_a["key"]   # (her key for it isn't Ana's)
        save(doc, refs, [roots["id"], leaves["id"], genome["id"]], got["settings"])
    with ana:
        before = len(lib_a.refs())
        got = docfile.load(str(doc), None)
        keys = [r["id"] for r in got["references"]]
        assert keys == [roots["id"], leaves["id"], "Kim2019-genome"]
        opened = ana.archive.document_opened(got["references"], got["settings"], "lfcs draft")
        # the paper she lacked: added (one checkpoint, Undo-able), said to be from Livia
        assert [a["key"] for a in opened["added"]] == [leaves["id"]] and opened["who"] == "Livia"
        assert opened["undo"] and opened["missing"] == [] and opened["close"] == []
        assert len(lib_a.refs()) == before + 1
        new = lib_a.by_key(leaves["id"])
        assert new["csl"]["DOI"] == LEAVES["DOI"] and new["origin"]["via"] == "document"
        assert new["origin"]["from"] == {"library": lib_g.id, "id": lib_g.by_key(leaves["id"])["id"]}
        assert any(f["name"] == "From lfcs draft" and f["id"] in new["folders"] for f in lib_a.folders())
        # the one she has under another key: matched by its DOI, no duplicate, Livia's key now one of its keys
        assert opened["known"]["Kim2019-genome"] == {"library": lib_a.id, "id": genome_a["id"], "how": "doi",
                                                    "libraryName": "Ana's library", "refKey": genome_a["key"]}
        assert sum(1 for r in lib_a.refs() if r["csl"].get("DOI") == GENOME["DOI"]) == 1
        assert lib_a.by_key("Kim2019-genome")["id"] == genome_a["id"]
        assert opened["known"][roots["id"]]["how"] == "id"
        # opened again: nothing more to do
        again = ana.archive.document_opened(got["references"], got["settings"], "lfcs draft")
        assert again["added"] == [] and again["aliased"] == 0 and len(lib_a.refs()) == before + 1
        # the reference list, typeset from what the document carries
        bib = pandoc_io.bibliography_html(keys, got["references"], None)
        assert [b["id"] for b in bib] == sorted(keys, key=lambda k: {"Kim2019-genome": 0, roots["id"]: 1, leaves["id"]: 2}[k])
        text = " ".join(b["html"] for b in bib)
        for paper in (ROOTS, LEAVES, GENOME):
            assert paper["author"][0]["family"] in text
        assert "birch" in text.lower() and "leaf curl" in text.lower()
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


def _marked(entry):
    """A document's copy marked verified for exactly what it prints (as Check References marks it)."""
    from prose._labapp.references import verify
    import datetime as dt
    now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    csl = verify.csl_of(entry)
    rep = {"rules": verify.RULES, "fingerprint": verify.fingerprint(csl), "can_mark": True, "findings": [],
           "checked": {"registry": verify.printed_fields(csl), "person": []},
           "registry": {"status": "agreed", "source": "Crossref", "doi": entry.get("DOI"), "fetched": now, "stale": False}}
    marked = verify.mark_verified(entry, rep, "Ana")
    assert verify.state_of(marked)["mark"]["how"] == "audit"
    return marked


def test_update_my_library_carries_the_verified_mark_and_never_downgrades_unasked(scratch, monkeypatch):
    """Review (not done): Update My Library takes the document's verified mark with its details when it
    holds for what the library's reference then prints; a verified library reference giving way to
    details no one verified is said in the preview (its button not the default: archivelink.js)."""
    from prose._labapp.references import verify
    from prose.app.api_archive import ArchiveApi
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [(ROOTS, None)])
        mine = lib.refs()[0]
        api = ArchiveApi()
        api.citations = p.cit
        # 1. The document's copy verified (a typo fixed on their side): the mark goes across with it
        theirs = _marked({**ROOTS, "id": mine["key"], "volume": "41"})
        assert verify.status(theirs) == "verified"
        pv = api.archive_update_preview(theirs, lib.id, mine["id"])
        assert [f["field"] for f in pv["fields"]] == ["volume"] and pv["after"] == "verified" and not pv["downgrade"]
        assert pv["afterMark"]["how"] == "audit" and "Volume" in pv["afterMark"]["registryFields"]   # (said in the preview)
        got = p.archive.update_library(theirs, lib.id, mine["id"], "Draft")
        ref = lib.get(mine["id"])
        assert got["ok"] and ref["csl"]["volume"] == "41" and verify.status(ref) == "verified"
        assert verify.state_of(ref)["mark"] == verify.state_of(theirs)["mark"]
        # 2. The library's now verified; a document's unverified details would replace it: said first
        plain = {**ROOTS, "id": mine["key"], "volume": "42"}
        pv = api.archive_update_preview(plain, lib.id, mine["id"])
        assert pv["before"] == "verified" and pv["after"] != "verified" and pv["downgrade"]
        p.archive.update_library(plain, lib.id, mine["id"], "Draft")   # (the person said Update anyway)
        assert verify.status(lib.get(mine["id"])) == "changed"   # (never shown as verified)


def test_update_my_library_never_takes_a_mark_resting_on_someone_elses_word(scratch, monkeypatch):
    """Second review P6: a document's mark earned from the registry alone, or made by you, goes into
    your library with its details; one resting on a co-author's confirmation by hand stays with the
    document (said in the preview), and your library's reference is checked again."""
    from prose._labapp.references import verify
    from prose.app.api_archive import ArchiveApi
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [(ROOTS, None)])
        mine = lib.refs()[0]
        api = ArchiveApi()
        api.citations = p.cit
        audit = _marked({**ROOTS, "id": mine["key"], "volume": "41"})
        state = verify.state_of(audit)
        hand = lambda who: verify.with_state(audit, {**state, "mark": {**state["mark"], "how": "audit+hand", "by": who}})   # noqa: E731
        assert p.archive.carried_mark(audit) and p.archive.carried_mark(hand("Ana"), "Ana")
        assert not p.archive.carried_mark(hand("Ben"), "Ana") and not p.archive.carried_mark(hand("Ben"))
        pv = api.archive_update_preview(hand("Ben"), lib.id, mine["id"])
        assert pv["after"] != "verified" and pv["markLeftBy"] == "Ben"
        p.archive.update_library(hand("Ben"), lib.id, mine["id"], "Draft")
        ref = lib.get(mine["id"])
        assert ref["csl"]["volume"] == "41" and verify.status(ref) != "verified" and (verify.state_of(ref)["mark"] or {}).get("by") != "Ben"
        # (a mark made under older checking rules is no mark: never carried into your library)
        older = verify.with_state(audit, {**state, "mark": {**state["mark"], "tool": f"labapp verify {verify.RULES - 1}"}})
        assert p.archive.updated(dict(ROOTS), older, "Ana")[1] is None
        assert p.archive.updated(dict(ROOTS), audit, "Ana")[1] is not None


# A DOI an app found (labapp doifound, 8833510; merge check M2 of 22 Dec 2026) ------------------------

def _found(doi, confirmed=None):
    """How a DOI came, as archive keeps it: found by the paper's title, the pages filled in from its record."""
    rec = {"doi": doi, "by": "title", "when": "2026-12-01T09:00:00Z", "filled": {"page": "1-10"}}
    if confirmed is not None:
        rec["confirmed"] = confirmed
    return rec


def test_a_found_doi_keeps_its_record_on_every_route(scratch, monkeypatch, tmp_path):
    """The record of how a found DOI came goes with the reference: cited from the library (from either
    place archive keeps it), a document saved and opened, Add to Library, Update My Library, Combine, a
    .bib read and Export References; a confirmation that travels in a file or a copy reads as made
    elsewhere ("confirmed": true: confirms nothing), never with who or when."""
    from prose import bibtexin, refexport
    from prose._labapp.references import doifound
    from prose.app.api import Api
    ben = {"by": "Ben", "when": "2026-12-02T10:00:00Z"}
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [({**ROOTS, "_archive_doi_found": _found(ROOTS["DOI"])}, None), (GENOME, None)])
        genome = next(r for r in lib.refs() if r["csl"]["DOI"] == GENOME["DOI"])
        lib.change(genome["id"], health={"doi_found": _found(GENOME["DOI"])})   # (where archive's earlier versions keep it)
        refs = []
        roots = p.cite(refs, "Lee root hydraulics")
        gen = p.cite(refs, "Kim chromosome genome birch")
        assert roots["_archive_doi_found"] == _found(ROOTS["DOI"]) and gen["_archive_doi_found"] == _found(GENOME["DOI"])
        # (a document saved and opened: kept; a confirmation in it never says who or when, and reads as made elsewhere)
        doc = scratch / "draft.pwf"
        confirmed = {**roots, "_archive_doi_found": _found(ROOTS["DOI"], ben)}
        save(doc, [confirmed, gen], [roots["id"], gen["id"]], {"id": "d1"})
        import zipfile
        held = json.loads(zipfile.ZipFile(doc).read("references.json"))
        assert held[0]["_archive_doi_found"] == _found(ROOTS["DOI"], True) and "Ben" not in json.dumps(held)
        got = docfile.load(str(doc), None)["references"]
        assert got[0]["_archive_doi_found"]["confirmed"] is True and doifound.unconfirmed(got[0])
        assert got[1]["_archive_doi_found"] == _found(GENOME["DOI"])
        # (Add to Library: the paper arrives with its record, a confirmation from elsewhere read as nothing)
        leaves = {**LEAVES, "id": "Okafor2022-xx", "_archive_doi_found": _found(LEAVES["DOI"], ben)}
        added = p.archive.add_missing([leaves], ["Okafor2022-xx"], {"id": "d1"}, "Draft")
        new = lib.get(added["added"][0]["id"])
        assert new["csl"]["_archive_doi_found"] == _found(LEAVES["DOI"], True) and doifound.unconfirmed(new)
        # (Update My Library: the library's own record while the DOI stays; a document's other DOI brings its own)
        mine = lib.by_key(roots["id"]) or next(r for r in lib.refs() if r["csl"]["DOI"] == ROOTS["DOI"])
        out, mark = p.archive.updated(mine["csl"], {**roots, "_archive_doi_found": _found(ROOTS["DOI"], ben), "volume": "41"}, "Ana")
        assert out["_archive_doi_found"] == _found(ROOTS["DOI"]) and out["volume"] == "41" and mark is None
        other = {**roots, "DOI": "10.1000/roots.v2", "_archive_doi_found": _found("10.1000/roots.v2")}
        out, _ = p.archive.updated(mine["csl"], other, "Ana")
        assert out["DOI"] == "10.1000/roots.v2" and out["_archive_doi_found"] == _found("10.1000/roots.v2")
        out, _ = p.archive.updated(mine["csl"], {**roots, "DOI": "10.1000/roots.v3", "_archive_doi_found": None}, "Ana")
        assert "_archive_doi_found" not in out   # (a DOI the document gives: no record of another DOI)
    # (Combine: their copy's record comes in with the paper, their confirmation confirming nothing here)
    theirs = scratch / "their copy.pwf"
    save(theirs, [leaves], ["Okafor2022-xx"], {"id": "x"})
    api = Api()
    ws = api._new_workspace()
    comb = api.combine_read(ws.id, str(theirs), [{**ROOTS, "id": "Lee2020-ab"}])
    assert comb["references"][0]["_archive_doi_found"] == _found(LEAVES["DOI"], True)
    api.close_document(ws.id)
    # (a .bib, Export References in each format, and back: the record kept, never printed, never who or when)
    for fmt in ("bib", "ris", "json"):
        out = tmp_path / f"refs.{fmt}"
        refexport.write([confirmed], fmt, str(out))
        text = out.read_text()
        assert "Ben" not in text and ("archive-doi-found" in text or "_archive_doi_found" in text), fmt
    back = bibtexin.read((tmp_path / "refs.bib").read_text())[0]
    assert back["_archive_doi_found"] == _found(ROOTS["DOI"], True) and doifound.unconfirmed(back)
    # (the LaTeX package's references.bib too: a co-author may import it into their library; cross-app
    # check S4. Never who or when; longwords leaves the encoded record whole)
    from prose.longwords import breakable_bib
    tex = breakable_bib(refexport.for_latex([confirmed]))
    assert "Ben" not in tex and "allowbreak" not in tex.split("archive-doi-found")[1].split("}")[0]
    (back_tex,) = bibtexin.read(tex)
    assert back_tex["_archive_doi_found"] == _found(ROOTS["DOI"], True) and doifound.unconfirmed(back_tex)
    # (CSL JSON: under the item's "custom", as labapp writes it; read back by labapp's reader)
    from prose._labapp.references import exchange
    js = json.loads((tmp_path / "refs.json").read_text())
    assert "_archive_doi_found" not in js[0] and "archive-doi-found" in js[0]["custom"]
    assert doifound.unconfirmed(exchange.from_csljson((tmp_path / "refs.json").read_text())[0])
    assert bibtexin.READER >= 3   # (Paperpile's cached items read again with it; 4: a hold from the PDF or the page too)


def test_a_found_doi_counts_as_confirmed_only_where_your_library_keeps_it(scratch, monkeypatch):
    """prose offers no confirm of its own: before each check and export check, a reference your library
    holds with the same DOI takes that library's record (confirmed by you there, not yet, or none); any
    other confirmation (a document's, a co-author's) reads as made elsewhere. Only that note changes."""
    from prose._labapp.references import doifound, verify
    from prose.app.api_archive import ArchiveApi
    ben = {"by": "Ben", "when": "2026-12-02T10:00:00Z"}
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        # (no library on this computer: a document's confirmation reads as made elsewhere all the same)
        copy_ = {**ROOTS, "id": "Lee2020-ab", "_archive_doi_found": _found(ROOTS["DOI"], ben)}
        assert p.archive.found_records([copy_]) == {"Lee2020-ab": _found(ROOTS["DOI"], True)}
        lib = make_library(p.home, "Ana's library", [({**ROOTS, "_archive_doi_found": _found(ROOTS["DOI"])}, None), (GENOME, None)])
        api = ArchiveApi()
        api.citations = p.cit
        ref = next(r for r in lib.refs() if r["csl"]["DOI"] == ROOTS["DOI"])
        # 1. A co-author's confirmation in the document: your library hasn't confirmed it, so it isn't
        got = api.archive_found([copy_])
        assert got == {"Lee2020-ab": _found(ROOTS["DOI"])}
        assert p.archive.document_opened([copy_], {"id": "d1"}, "Draft")["found"] == got
        # 2. Confirmed in your library app (labapp's confirm, as archive writes it): the copy takes it
        lib.change(ref["id"], csl=verify.confirm_found_doi(ref, "Ana", "2026-12-03T08:00:00Z")["csl"])
        lib.checkpoint("Confirmed the DOI")
        plain = {**ROOTS, "id": "Lee2020-ab", "_archive_doi_found": _found(ROOTS["DOI"])}
        got = api.archive_found([plain])["Lee2020-ab"]
        assert got["confirmed"] == {"by": "Ana", "when": "2026-12-03T08:00:00Z"} and not doifound.unconfirmed({**plain, "_archive_doi_found": got})
        # 3. A DOI your library holds without a record (typed there): the document's record stays (cross-app
        # check S2: a DOI without a record can't be told from one typed, and no block is cleared without a
        # person); nothing for a copy already as your library has it, or one whose DOI isn't the library's
        typed = {**GENOME, "id": "Kim2019-qq", "_archive_doi_found": _found(GENOME["DOI"])}
        assert api.archive_found([typed]) == {}
        assert api.archive_found([{**GENOME, "id": "Kim2019-qq"}]) == {}
        moved = {**ROOTS, "id": "Lee2020-ab", "DOI": "10.1000/roots.v2", "_archive_doi_found": _found("10.1000/roots.v2")}
        assert api.archive_found([moved]) == {}
        assert len(lib.refs()) == 2   # (nothing written)


def test_another_reference_with_the_same_doi_never_clears_a_found_doi_and_add_to_my_library_is_the_way_out(scratch, monkeypatch):
    """Cross-app check S2 of 22 Dec 2026: a document copy's found-DOI record is never removed because
    another reference of yours holds that DOI without one (another library, a typed duplicate, another
    paper): unconfirmed wins, as archive's merges. Only your confirmation on this same reference clears
    it: the reference the copy is linked to, or (unlinked) the same paper by its own title, year and first
    author. The way out when your library can't confirm it yet: Add to My Library (found_add) puts the
    record where archive's Review DOIs Found by Title lists it, and links the copy."""
    from prose._labapp.references import doifound, verify
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        # L3: the same DOI typed (no record), on this paper and on a duplicate; L4: the paper, unconfirmed
        l3 = make_library(p.home, "Typed library", [(GENOME, None), ({**GENOME, "title": "A chromosome-level genome of birch (copy)"}, None)])
        l4 = make_library(p.home, "Found library", [({**GENOME, "_archive_doi_found": _found(GENOME["DOI"])}, None)])
        copy_ = {**GENOME, "id": "Kim2019-qq", "_archive_doi_found": _found(GENOME["DOI"])}
        for order in ((l3, l4), (l4, l3)):
            monkeypatch.setattr(p.archive, "libraries", lambda o=order: [({"id": x.id}, x) for x in o])
            assert p.archive.found_records([copy_]) == {}, "the document's record stays"
            # (a copy without one takes the library's unconfirmed record of this same paper)
            got = p.archive.found_records([{**GENOME, "id": "Kim2019-qq"}])
            assert doifound.unconfirmed({**GENOME, "_archive_doi_found": got["Kim2019-qq"]})
        monkeypatch.setattr(p.archive, "libraries", lambda: [({"id": x.id}, x) for x in (l3, l4)])
        # (linked to L3's reference, which holds the DOI with no record: still blocked)
        ref3 = next(r for r in l3.refs() if r["csl"]["title"] == GENOME["title"])
        linked = {**copy_, "_archive": {"library": l3.id, "id": ref3["id"]}}
        assert p.archive.found_records([linked]) == {}
        # (another paper holding that DOI, confirmed there, clears nothing: the DOI is what is in question)
        other = make_library(p.home, "Other library", [({**GENOME, "title": "Bark beetles in an invented birch forest",
                                                         "_archive_doi_found": _found(GENOME["DOI"])}, None)])
        oref = other.refs()[0]
        other.change(oref["id"], csl=verify.confirm_found_doi(oref, "Ana", "2026-12-03T08:00:00Z")["csl"])
        monkeypatch.setattr(p.archive, "libraries", lambda: [({"id": x.id}, x) for x in (other, l3)])
        assert p.archive.found_records([copy_]) == {}
        # (another paper holding that DOI unconfirmed can only block: a copy with none takes it)
        monkeypatch.setattr(p.archive, "libraries", lambda: [({"id": x.id}, x) for x in (l4, l3)])
        bare = {**GENOME, "id": "Kim2019-qq", "title": "A chromosome-level genome of birch, as a co-author typed it"}
        got = p.archive.found_records([bare])["Kim2019-qq"]
        assert got == _found(GENOME["DOI"])
        # The way out, unlinked, L3 first: its reference of this same paper takes the record (one
        # checkpoint, Undo), and the copy is linked to it; confirmed there by you, cleared
        monkeypatch.setattr(p.archive, "libraries", lambda: [({"id": x.id}, x) for x in (l3,)])
        got = p.archive.found_add(copy_, {"id": "d1"}, "Draft")
        assert got["how"] == "took" and got["id"] == ref3["id"] and got["link"] == {"library": l3.id, "id": ref3["id"]} and got["undo"]
        held = l3.get(ref3["id"])
        assert doifound.unconfirmed(held) == _found(GENOME["DOI"])
        assert held["health"]["doi_found"] == _found(GENOME["DOI"])   # (both places, as archive writes it: re-check S-b)
        assert p.archive.found_add(copy_, {"id": "d1"}, "Draft")["how"] == "waiting"
        # (Undo puts the library back; asked again, it takes it again)
        p.archive.undo(got["undo"])
        assert not doifound.of(l3.get(ref3["id"]))
        assert p.archive.found_add(copy_, {"id": "d1"}, "Draft")["how"] == "took"
        held = l3.get(ref3["id"])
        ok = verify.confirm_found_doi(held, "Ana", "2026-12-03T08:00:00Z", legacy=held["health"]["doi_found"])["csl"]
        l3.change(ref3["id"], csl=ok, health={"doi_found": ok[doifound.DOI_FOUND]})   # (both places, as archive's confirm writes them)
        cleared = p.archive.found_records([{**copy_, "_archive": got["link"]}])["Kim2019-qq"]
        assert doifound.is_confirmed(cleared) and cleared["confirmed"]["by"] == "Ana"
        assert p.archive.found_add({**copy_, "_archive": got["link"]}, {"id": "d1"}, "Draft")["how"] == "confirmed"
        # Not in your library at all: added with its record, to confirm there
        fresh = make_library(p.home, "Empty library", [])
        monkeypatch.setattr(p.archive, "libraries", lambda: [({"id": fresh.id}, fresh)])
        monkeypatch.setattr(p.archive, "target", lambda settings, name: {"library": fresh.id, "folder": None})
        leaves = {**LEAVES, "id": "Okafor2022-xx", "_archive_doi_found": _found(LEAVES["DOI"])}
        got = p.archive.found_add(leaves, {"id": "d1"}, "Draft")
        assert got["how"] == "added" and doifound.unconfirmed(fresh.get(got["id"])) == _found(LEAVES["DOI"])
        assert fresh.get(got["id"])["health"]["doi_found"] == _found(LEAVES["DOI"])
        assert p.archive.found_records([leaves]) == {}   # (still waiting for you there)
        assert p.archive.found_add({**LEAVES, "id": "Okafor2022-xx"}, {"id": "d1"}, "Draft")["how"] == "waiting"
        # (nothing to confirm anywhere: said, nothing written)
        assert p.archive.found_add({**ROOTS, "id": "Lee2020-zz"}, {"id": "d1"}, "Draft").get("error") and len(fresh.refs()) == 1


def test_add_to_my_library_answers_waiting_when_any_library_holds_it_unconfirmed(scratch, monkeypatch):
    """Re-check m-a: the same paper confirmed in one library and not yet in another: found_records keeps
    it blocked, and Add to My Library says it is waiting (the unconfirmed one answers), not "confirmed"."""
    from prose._labapp.references import verify
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        ok = make_library(p.home, "Confirmed library", [({**GENOME, "_archive_doi_found": _found(GENOME["DOI"])}, None)])
        ref = ok.refs()[0]
        ok.change(ref["id"], csl=verify.confirm_found_doi(ref, "Ana", "2026-12-03T08:00:00Z")["csl"])
        waiting = make_library(p.home, "Waiting library", [({**GENOME, "_archive_doi_found": _found(GENOME["DOI"])}, None)])
        copy_ = {**GENOME, "id": "Kim2019-qq", "_archive_doi_found": _found(GENOME["DOI"])}
        monkeypatch.setattr(p.archive, "libraries", lambda: [({"id": x.id}, x) for x in (ok, waiting)])
        assert p.archive.found_records([copy_]) == {}
        got = p.archive.found_add(copy_, {"id": "d1"}, "Draft")
        assert got["how"] == "waiting" and got["library"] == waiting.id


def test_update_my_library_never_carries_a_mark_for_a_found_doi(scratch, monkeypatch):
    """No mark goes into your library for a DOI an app found that nobody confirmed: not from a document's
    copy that holds such a record, nor onto a library reference whose own record is unconfirmed (a
    co-author's confirmation in the document notwithstanding)."""
    from prose._labapp.references import verify
    from prose.app.api_archive import ArchiveApi
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [({**ROOTS, "_archive_doi_found": _found(ROOTS["DOI"])}, None)])
        mine = lib.refs()[0]
        api = ArchiveApi()
        api.citations = p.cit
        audit = _marked({**ROOTS, "id": mine["key"], "volume": "41"})
        assert p.archive.updated(mine["csl"], audit, "Ana")[1] is None   # (the library's own record: unconfirmed)
        held = {**audit, "_archive_doi_found": _found(ROOTS["DOI"])}
        assert verify.status(held) == "doi-unconfirmed" and p.archive.updated(dict(ROOTS), held, "Ana")[1] is None
        theirs = {**audit, "_archive_doi_found": _found(ROOTS["DOI"], {"by": "Ben", "when": "2026-12-02T10:00:00Z"})}
        assert verify.status(theirs) == "verified"   # (in the document: never counted there, found_records reads it again)
        pv = api.archive_update_preview(theirs, lib.id, mine["id"])
        assert pv["after"] != "verified"
        p.archive.update_library(theirs, lib.id, mine["id"], "Draft")
        ref = lib.get(mine["id"])
        assert ref["csl"]["volume"] == "41" and verify.state_of(ref)["mark"] is None and ref["csl"]["_archive_doi_found"] == _found(ROOTS["DOI"])


def test_add_on_open_asks_by_default_and_never_brings_back_a_trashed_paper(scratch, monkeypatch):
    """21 Dec 2026: papers a document cites that aren't in the library are asked about first (the
    setting starts off); a paper in the library's Trash is said, never added again unasked; restored or
    added as new only when chosen."""
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [(ROOTS, None), (LEAVES, None)])
        assert p.archive.auto_add() is False
        # (the paper by its DOI: refs() lists references in id order, and ids are random)
        trashed = next(r for r in lib.refs() if r["csl"].get("DOI") == LEAVES["DOI"])
        lib.trash(trashed["id"])
        assert all(r["id"] != trashed["id"] for r in lib.refs())
        doc_refs = [{**GENOME, "id": "Kim2019-qq"}, {**LEAVES, "id": "Okafor2022-xx"}]
        opened = p.archive.document_opened(doc_refs, {"id": "d"}, "Draft")
        assert opened["added"] == [] and opened["missing"] == ["Kim2019-qq"]
        assert [(t["key"], t["id"]) for t in opened["trashed"]] == [("Okafor2022-xx", trashed["id"])]
        # (even asked to add every one: the trashed paper stays in the Trash, and is said)
        got = p.archive.add_missing(doc_refs, ["Kim2019-qq", "Okafor2022-xx"], {"id": "d"}, "Draft")
        assert [a["key"] for a in got["added"]] == ["Kim2019-qq"] and [t["key"] for t in got["trashed"]] == ["Okafor2022-xx"]
        assert sum(1 for r in lib.refs() if r["csl"].get("DOI") == LEAVES["DOI"]) == 0
        # (Restore from Trash: the same reference back, not a copy)
        back = p.archive.add_missing(doc_refs, ["Okafor2022-xx"], {"id": "d"}, "Draft", "restore")
        assert [a["id"] for a in back["added"]] == [trashed["id"]] and back["trashed"] == []
        assert sum(1 for r in lib.refs() if r["csl"].get("DOI") == LEAVES["DOI"]) == 1


def test_opening_a_document_writes_nothing_to_the_library_until_asked(scratch, monkeypatch):
    """Review M3: with "add without asking" off (the default), opening a co-author's document writes
    nothing: not the paper it cites that you lack, nor the key it cites a paper you have by. Add Them
    writes both; a document with only keys to add asks too (Add Their Keys)."""
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [(ROOTS, None), (GENOME, None)])
        genome = next(r for r in lib.refs() if r["csl"].get("DOI") == GENOME["DOI"])
        history = len(lib.history())
        doc_refs = [{**GENOME, "id": "Kim2019-genome"}, {**LEAVES, "id": "Okafor2022-xx"}]
        opened = p.archive.document_opened(doc_refs, {"id": "d"}, "Draft")
        assert opened["missing"] == ["Okafor2022-xx"] and opened["added"] == [] and opened["aliased"] == 0
        assert opened["aliases"] == [{"library": lib.id, "id": genome["id"], "key": "Kim2019-genome"}]
        assert lib.by_key("Kim2019-genome") is None and len(lib.history()) == history   # (nothing written)
        # (Add Them: the API writes the paper and the key, as the notice asks)
        from prose.app.api_archive import ArchiveApi
        api = ArchiveApi()
        api.citations = p.cit
        got = api.archive_add_missing(doc_refs, opened["missing"], {"id": "d"}, "Draft", None, opened["aliases"])
        assert [a["key"] for a in got["added"]] == ["Okafor2022-xx"] and got["aliased"] == 1
        assert lib.by_key("Kim2019-genome")["id"] == genome["id"]
        # (only a key to add: asked too, Add Their Keys)
        roots = next(r for r in lib.refs() if r["csl"].get("DOI") == ROOTS["DOI"])
        only = p.archive.document_opened([{**ROOTS, "id": "lee2020-ours"}], {"id": "d2"}, "Other")
        assert only["missing"] == [] and only["aliased"] == 0 and lib.by_key("lee2020-ours") is None
        assert only["aliases"] == [{"library": lib.id, "id": roots["id"], "key": "lee2020-ours"}]
        assert api.archive_add_aliases(only["aliases"], "Other") == 1 and lib.by_key("lee2020-ours")["id"] == roots["id"]
        # (chosen in Settings: written on opening, as before)
        p.prefs["archive_add_auto"] = True
        auto = p.archive.document_opened([{**GENOME, "id": "Kim2019-other"}], {"id": "d3"}, "Third")
        assert auto["aliased"] == 1 and auto["aliases"] == [] and lib.by_key("Kim2019-other")["id"] == genome["id"]


def test_the_trash_is_read_once_per_library_however_many_references(scratch, monkeypatch):
    """Review S5: a document's references set beside a library with papers in its Trash read the Trash
    once, not once per reference."""
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [(ROOTS, None), (LEAVES, None)])
        lib.trash(next(r for r in lib.refs() if r["csl"].get("DOI") == LEAVES["DOI"])["id"])
        reads = []
        real = Library.refs

        def counted(self, *a, **kw):
            if kw.get("deleted"):
                reads.append(self.id)
            return real(self, *a, **kw)
        monkeypatch.setattr(Library, "refs", counted)
        doc_refs = [{"type": "article-journal", "title": f"An imaginary paper number {i}", "DOI": f"10.5555/imaginary.{i}",
                     "author": [{"family": "Quill"}], "issued": {"date-parts": [[2020]]}, "id": f"Quill2020-{i}"} for i in range(25)]
        doc_refs.append({**LEAVES, "id": "Okafor2022-xx"})
        opened = p.archive.document_opened(doc_refs, {"id": "d"}, "Draft")
        assert len(opened["missing"]) == 25 and [t["key"] for t in opened["trashed"]] == ["Okafor2022-xx"]
        assert reads == [lib.id]
        reads.clear()
        got = p.archive.add_missing(doc_refs, [r["id"] for r in doc_refs], {"id": "d"}, "Draft")
        assert len(got["added"]) == 25 and [t["key"] for t in got["trashed"]] == ["Okafor2022-xx"]
        assert reads == [lib.id]


def test_differences_in_markup_are_said(scratch, monkeypatch):
    """A co-author's italics or capitals print: a copy differing only there is said to differ."""
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [(ROOTS, None)])
        mine = lib.refs()[0]
        theirs = {**ROOTS, "id": mine["key"], "title": ROOTS["title"].replace("birch", "<i>Betula</i>")}
        opened = p.archive.document_opened([theirs], {"id": "d"}, "Draft")
        assert [(d["key"], d["fields"]) for d in opened["differs"]] == [(mine["key"], ["title"])]


def test_close_title_is_asked_about(scratch, monkeypatch):
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [({**ROOTS, "DOI": None}, None)])
        near = {**ROOTS, "DOI": None, "title": "Root hydraulic of birch under drought", "id": "lee2020rooth"}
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


def test_combine_never_repoints_a_citation_through_a_lookalike_doi(scratch, monkeypatch):
    """Final review S1 (the reviewer's merge_kelvin probe): their copy cites another paper whose DOI holds
    the Kelvin sign where this document's has a "K". It is another paper: brought in under its own key,
    its citations left on it, never made this document's key; and the same with any letter outside
    ASCII that folds to a plain one."""
    from prose.app.api import Api
    ours = [{"id": "Smith2019-cd", "type": "article-journal", "title": "Leaf shape in coastal grasses", "DOI": "10.5555/kcb.2019.101",
             "author": [{"family": "Smith", "given": "Jane"}], "issued": {"date-parts": [[2019]]}}]
    api = Api()
    ws = api._new_workspace()
    for look in ("\u212acb.2019.101", "\u212aCB.2019.101", "\u0138cb.2019.101"):
        theirs = [{"id": "Okafor2020-ab", "type": "article-journal", "title": "Root growth in tidal marshes", "DOI": f"10.5555/{look}",
                   "author": [{"family": "Okafor", "given": "Ada"}], "issued": {"date-parts": [[2020]]}}]
        copy = scratch / "their copy.pwf"
        save(copy, theirs, ["Okafor2020-ab"], {"id": "x"})
        got = api.combine_read(ws.id, str(copy), ours)
        assert [e["id"] for e in got["references"]] == ["Okafor2020-ab"] and got["renamed"] == [] and not got["differs"], look
        cites = [c["citationId"] for b in got["pandoc"]["blocks"] for x in b["c"] if x.get("t") == "Cite" for c in x["c"][0]]
        assert cites == ["Okafor2020-ab"], look
    # (the same DOI in other capitals is the same paper: cited by this document's key)
    theirs = [{**ours[0], "id": "smith2019leaf", "DOI": "10.5555/KCB.2019.101"}]
    save(copy, theirs, ["smith2019leaf"], {"id": "x"})
    got = api.combine_read(ws.id, str(copy), ours)
    cites = [c["citationId"] for b in got["pandoc"]["blocks"] for x in b["c"] if x.get("t") == "Cite" for c in x["c"][0]]
    assert got["references"] == [] and cites == ["Smith2019-cd"]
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
    got = archivelink.make_shared_library("lfcs draft", ["livia"])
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
