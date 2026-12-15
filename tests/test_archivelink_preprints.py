"""Preprints that have since been published, in prose (prose/archivelink.py: published, not_now,
replace, cite_rule, and the picker's list): a preprint folded into its paper in archive's library, one
linked to its paper, and one whose paper archive found and kept as a finding. Scratch libraries only
(ARCHIVE_HOME in the test's folder); the one paper looked up answers from a recording, never the network."""
import json
import os
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from prose import archivelink  # noqa: E402
from prose._labapp.references import documents, lookup, preprints  # noqa: E402
from test_archivelink import ROOTS, Person, make_library, scratch  # noqa: E402,F401 (the fixture)

# A preprint and its paper, three times: A is folded into P, B is linked to C, D's paper (E) is a finding
PRE_A = {"type": "article", "title": "Leaf mass and canopy shape in bushy top trees (preprint)", "author": [{"family": "Okafor", "given": "Chidi"}],
         "issued": {"date-parts": [[2023]]}, "container-title": "bioRxiv", "DOI": "10.1101/2023.01.01.000001"}
PAPER_P = {"type": "article-journal", "title": "Leaf mass and canopy shape in bushy top trees", "author": [{"family": "Okafor", "given": "Chidi"}],
           "issued": {"date-parts": [[2025]]}, "container-title": "Genetics", "volume": "229", "DOI": "10.1000/genetics.p"}
PRE_B = {"type": "article", "title": "Somatic mutations in long-lived pistachio", "author": [{"family": "Ruiz", "given": "Mar"}],
         "issued": {"date-parts": [[2022]]}, "container-title": "bioRxiv", "DOI": "10.1101/2022.05.05.000002"}
PAPER_C = {"type": "article-journal", "title": "Somatic mutations in long-lived pistachio trees", "author": [{"family": "Ruiz", "given": "Mar"}],
           "issued": {"date-parts": [[2024]]}, "container-title": "Plant Cell", "DOI": "10.1000/plantcell.c"}
PRE_D = {"type": "article", "title": "Chromoanagenesis in a clonal orchard", "author": [{"family": "Ito", "given": "Ken"}],
         "issued": {"date-parts": [[2023]]}, "container-title": "bioRxiv", "DOI": "10.1101/2023.07.07.000003"}
E_DOI = "10.1000/pj.e"
E_RECORD = {"type": "journal-article", "title": ["Chromoanagenesis in a clonal pistachio orchard"], "author": [{"family": "Ito", "given": "Ken"}],
            "issued": {"date-parts": [[2025, 3]]}, "container-title": ["The Plant Journal"], "DOI": E_DOI}


@pytest.fixture()
def world(scratch, monkeypatch):
    """Ana, her library (the three pairs and an ordinary paper) and a document citing the three
    preprints as they were cited before archive knew of the papers."""
    monkeypatch.setattr(archivelink, "LOOKUP_STANDIN", {f"{lookup.CROSSREF}/works/{E_DOI}": {"json": {"message": E_RECORD}}})
    p = Person(scratch, "Ana", monkeypatch)
    p.__enter__()
    lib = make_library(p.home, "Ana's library", [(ROOTS, None), (PRE_A, "Okafor2023-pre"), (PAPER_P, None), (PRE_B, "Ruiz2022-pre"),
                                                 (PAPER_C, None), (PRE_D, "Ito2023-pre")])
    a, b, d = lib.by_key("Okafor2023-pre"), lib.by_key("Ruiz2022-pre"), lib.by_key("Ito2023-pre")
    roots = next(x for x in lib.refs() if x["csl"]["title"] == ROOTS["title"])
    doc_refs = [documents.carried(r, lib.id) for r in (a, b, d, roots)]
    paper_p = next(r for r in lib.refs() if r["csl"].get("DOI") == PAPER_P["DOI"])
    paper_c = next(r for r in lib.refs() if r["csl"].get("DOI") == PAPER_C["DOI"])
    with lib.lock():
        preprints.link(lib, a["id"], paper=paper_p)
        preprints.fold(lib, a["id"], paper_p["id"])
        preprints.link(lib, b["id"], paper=paper_c)
        lib.checkpoint("Folded A, linked B")
    # (archive's kept finding for D: health.json beside the index, as archive writes it)
    d = lib.get(d["id"])
    path = preprints.health_path(lib)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump({"refs": {d["id"]: {"checked": "2026-12-01T00:00:00Z", "modified": d.get("modified"),
                                      "issues": [{"kind": "published", "doi": E_DOI, "journal": "The Plant Journal", "date": "2025-03-01"}]}},
                   "dismissed": {}}, fh)
    settings = {"id": "doc-1", "journal": "nature"}
    yield {"p": p, "lib": lib, "refs": doc_refs, "settings": settings, "paper_p": paper_p, "paper_c": paper_c, "a": a, "b": b, "d": d}
    p.__exit__(None, None, None)


def by_key(items):
    return {it["key"]: it for it in items}


def test_the_notice_lists_cited_preprints_now_published(world):
    p, refs = world["p"], world["refs"]
    got = p.archive.published(refs, world["settings"])
    assert got["notice"] is True
    items = by_key(got["items"])
    assert set(items) == {"Okafor2023-pre", "Ruiz2022-pre", "Ito2023-pre"}   # (not the ordinary paper)
    assert items["Okafor2023-pre"]["kind"] == "folded" and items["Okafor2023-pre"]["journal"] == "Genetics" and items["Okafor2023-pre"]["year"] == "2025"
    assert items["Ruiz2022-pre"]["kind"] == "linked" and items["Ruiz2022-pre"]["journal"] == "Plant Cell"
    assert items["Ito2023-pre"]["kind"] == "finding" and items["Ito2023-pre"]["journal"] == "The Plant Journal" and items["Ito2023-pre"]["year"] == "2025"
    assert all(it["server"] == "bioRxiv" and not it["notNow"] for it in got["items"])
    # (the switch for the notice, and archive off altogether)
    p.prefs["archive_published_notice"] = False
    assert p.archive.published(refs, world["settings"])["notice"] is False
    p.prefs["archive_source"] = False
    assert p.archive.published(refs, world["settings"])["items"] == []


def test_a_folded_preprint_keeps_its_own_details(world):
    """Nothing in the reference list changes by itself: the document's copy of the folded preprint is set
    beside the preprint's kept details (not the paper's), and Use Mine gives those."""
    p, refs, lib = world["p"], world["refs"], world["lib"]
    got = p.archive.document_opened(refs, world["settings"], "Draft")
    assert got["known"]["Okafor2023-pre"]["folded"] == "Okafor2023-pre"
    assert got["known"]["Okafor2023-pre"]["id"] == world["paper_p"]["id"]
    assert got["differs"] == [] and got["missing"] == [] and got["added"] == []
    # (a co-author's copy with a typo in the preprint's title: it differs from the preprint, and Use Mine is the preprint)
    theirs = [{**refs[0], "title": "Leaf mass and canopy shape in bushy-top tree (preprint)"}]
    got = p.archive.document_opened(theirs, world["settings"], "Draft")
    d = got["differs"][0]
    assert d["fields"] == ["title"] and d["preprint"] == world["a"]["id"] and d["mine"]["title"] == PRE_A["title"]
    mine = p.archive.use_mine("Okafor2023-pre", lib.id, world["paper_p"]["id"], d["preprint"])["entry"]
    assert mine["title"] == PRE_A["title"] and mine["DOI"] == PRE_A["DOI"] and mine["id"] == "Okafor2023-pre"
    # (dropped or pasted by the preprint's key: the preprint, with its own details)
    e = p.archive.entries_for(keys=["Okafor2023-pre"])["entries"][0]
    assert e["key"] == "Okafor2023-pre" and e["csl"]["title"] == PRE_A["title"] and e["preprint"] is True
    assert e["csl"]["_archive"] == {"library": lib.id, "id": world["a"]["id"]}


def test_replace_folds_first_then_gives_the_papers(world):
    p, refs, lib = world["p"], world["refs"], world["lib"]
    before = len(lib.refs())
    got = p.archive.replace(["Okafor2023-pre", "Ruiz2022-pre", "Ito2023-pre"], refs, world["settings"], "Draft")
    assert got["failed"] == []
    swaps = {s["from"]: s for s in got["swaps"]}
    assert swaps["Okafor2023-pre"]["entry"]["id"] == world["paper_p"]["key"] and swaps["Okafor2023-pre"]["entry"]["title"] == PAPER_P["title"]
    assert swaps["Ruiz2022-pre"]["entry"]["DOI"] == PAPER_C["DOI"] and swaps["Ruiz2022-pre"]["journal"] == "Plant Cell"
    assert swaps["Ito2023-pre"]["entry"]["DOI"] == E_DOI and swaps["Ito2023-pre"]["year"] == "2025"
    # (the library: B folded into C; E added (looked up) and D folded into it; one checkpoint, one Undo)
    assert lib.get(world["b"]["id"]) is None and lib.get(world["d"]["id"]) is None
    assert [x["key"] for x in preprints.folded(lib.get(world["paper_c"]["id"]))] == ["Ruiz2022-pre"]
    e = lib.by_key("Ito2023-pre")
    assert e["csl"]["DOI"] == E_DOI and [x["key"] for x in preprints.folded(e)] == ["Ito2023-pre"]
    assert len(lib.refs()) == before - 1   # (two preprints gone, one paper added)
    assert "Replaced 2 preprints with their published papers" in lib.history(1)[0]["message"]
    assert len(got["undo"]) == 1
    # (now the document still cites the preprints' keys: each still resolves, and is still listed until swapped)
    assert by_key(p.archive.published(refs, world["settings"])["items"])["Ruiz2022-pre"]["kind"] == "folded"
    # Undo: the library as it was
    assert p.archive.undo(got["undo"][0])["ok"]
    lib2 = p.archive.library(lib.id)
    assert lib2.get(world["b"]["id"]) is not None and lib2.get(world["d"]["id"]) is not None
    assert not any(r["csl"].get("DOI") == E_DOI for r in lib2.refs())


def test_replace_says_what_it_could_not(world, monkeypatch):
    p, refs = world["p"], world["refs"]
    monkeypatch.setattr(archivelink, "LOOKUP_STANDIN", {})   # (the paper can't be looked up)
    got = p.archive.replace(["Ito2023-pre", "Okafor2023-pre"], refs, world["settings"], "Draft")
    assert [f["key"] for f in got["failed"]] == ["Ito2023-pre"] and "couldn't be looked up" in got["failed"][0]["error"]
    assert [s["from"] for s in got["swaps"]] == ["Okafor2023-pre"] and got["undo"] == []   # (already folded: the library unchanged)
    assert world["lib"].get(world["d"]["id"]) is not None
    assert p.archive.replace(["Lee2020"], refs, world["settings"])["swaps"] == []


def test_not_now_is_remembered_for_the_document_and_the_preprint(world):
    p, refs, st = world["p"], world["refs"], world["settings"]
    assert p.archive.not_now(st, ["Ruiz2022-pre"])["notNow"] == ["Ruiz2022-pre"]
    items = by_key(p.archive.published(refs, st)["items"])
    assert items["Ruiz2022-pre"]["notNow"] and not items["Okafor2023-pre"]["notNow"]
    assert not any(it["notNow"] for it in p.archive.published(refs, {"id": "doc-2"})["items"])   # (another document)
    assert p.prefs["archive_not_now"] == {"doc-1": ["Ruiz2022-pre"]}
    p.archive.not_now(st, ["Ruiz2022-pre"], later=False)
    assert p.prefs["archive_not_now"] == {}
    assert p.archive.not_now({}, ["Ruiz2022-pre"]) == {"ok": False}   # (a document without an id: not remembered)


def test_citing_anew_cites_the_published_paper(world):
    p, refs, lib = world["p"], world["refs"], world["lib"]
    a_drop = p.archive.entries_for(keys=["Okafor2023-pre"])["entries"][0]["csl"]
    entries = [refs[1], a_drop, refs[2], refs[3]]   # (B linked, A folded, D a finding, an ordinary paper)
    got = p.archive.cite_rule(entries, [], "Draft")
    keys = [e["id"] for e in got["entries"]]
    assert keys[0] == world["paper_c"]["key"] and keys[1] == world["paper_p"]["key"] and keys[3] == refs[3]["id"]
    assert got["entries"][2]["DOI"] == E_DOI
    sw = {s["index"]: s for s in got["swaps"]}
    assert set(sw) == {0, 1, 2} and sw[0]["paper"]["journal"] == "Plant Cell" and sw[0]["preprint"]["key"] == "Ruiz2022-pre"
    assert sw[2]["added"] is True and sw[0]["added"] is False
    # (D's paper added and linked, not folded: D stays; one checkpoint, with Undo)
    e = next(r for r in lib.refs() if r["csl"].get("DOI") == E_DOI)
    assert lib.get(world["d"]["id"])["related"]["published_as"] == e["id"]
    assert got["undo"] and lib.history(1)[0]["message"] == "Added and linked the published paper of Ito 2023"
    # Picked as the preprint on purpose (its row under the paper), and the switch off: as picked
    assert p.archive.cite_rule([refs[1]], [0])["swaps"] == []
    p.prefs["archive_cite_published"] = False
    got = p.archive.cite_rule(entries, [])
    assert got["swaps"] == [] and [e["id"] for e in got["entries"]] == [e["id"] for e in entries]


def test_the_picker_lists_the_paper_in_the_preprints_place(world):
    p = world["p"]
    found = p.cit.search("Ruiz somatic pistachio")
    first = found[0]
    assert first["key"] == world["paper_c"]["key"] and first["inPlaceOf"] == "Ruiz2022-pre"
    assert [x["key"] for x in first["preprints"]] == ["Ruiz2022-pre"] and first["preprints"][0]["preprint"] is True
    assert sum(1 for f in found if f["key"] in (world["paper_c"]["key"], "Ruiz2022-pre")) == 1   # (once, the preprint under it)
    # (a paper with a preprint folded in lists it under it, with the preprint's own details)
    hit = next(f for f in p.cit.search("Okafor canopy") if f["key"] == world["paper_p"]["key"])
    assert hit["preprints"][0]["key"] == "Okafor2023-pre" and hit["preprints"][0]["csl"]["title"] == PRE_A["title"]
    # (a preprint whose paper archive found: listed as itself, saying the paper is cited)
    d = next(f for f in p.cit.search("Ito chromoanagenesis") if f["key"] == "Ito2023-pre")
    assert d["published"] == {"journal": "The Plant Journal", "year": "2025", "doi": E_DOI}
    # The switch off: the preprint as itself, saying it's published
    p.prefs["archive_cite_published"] = False
    found = p.cit.search("Ruiz somatic pistachio")
    b = next(f for f in found if f["key"] == "Ruiz2022-pre")
    assert b["published"]["journal"] == "Plant Cell" and b["published"]["linked"] and "inPlaceOf" not in b


def test_archive_cite_the_preprint_instead_replaces(scratch, monkeypatch):
    """archive's Cite the Preprint Instead: the message says which citation it stands in for."""
    from prose.app.api import Api
    api = Api()
    calls = []
    monkeypatch.setattr(api, "_to_front_editor", lambda call: calls.append(call) or True)
    item = {**PRE_B, "id": "Ruiz2022-pre", "_archive": {"library": "L", "id": "r000000000bb"}}
    assert api._applink_message({"action": "cite", "items": [item], "replaces": ["Ruiz2024-ab"]}) == {"ok": True}
    assert calls[0].startswith("archiveCite(") and calls[0].endswith(', ["Ruiz2024-ab"])')
    api._applink_message({"action": "cite", "items": [item], "replaces": [7, None]})   # (nothing usable: a plain citation)
    assert calls[1].endswith("}])")


def test_a_paper_cited_is_never_listed_as_a_preprint(world):
    """14 Dec: the published paper itself, cited, was listed as a preprint now published. A Paperpile
    import had merged the paper into its preprint by title (bioRxiv's DOI with the journal's volume and
    pages, the paper's Paperpile key an alias of it), and archive later folded that into the paper; a
    Genome Research paper (10.1101/gr.…) taken for a preprint and linked to another paper. The entry's
    own details decide (labapp preprintrule, the rule archive uses): a journal paper is never listed,
    replaced or swapped when cited."""
    p, lib = world["p"], world["lib"]
    goel = {"type": "article-journal", "title": "Pan-genome of a clonal crop", "author": [{"family": "Goel", "given": "Manish"}],
            "issued": {"date-parts": [[2024]]}, "container-title": "Genome Biology", "DOI": "10.1186/s13059-024-00001-0"}
    mixed = {**goel, "DOI": "10.1101/2023.03.03.000004", "container-title": "Genome Biol.", "volume": "25", "page": "194"}
    gr = {"type": "article-journal", "title": "Somatic variants in long-lived trees", "author": [{"family": "Smith", "given": "Ann"}],
          "issued": {"date-parts": [[2017]]}, "container-title": "Genome Research", "volume": "27", "page": "1-10", "DOI": "10.1101/gr.000001.116"}
    with lib.lock():
        g = lib.add(dict(goel), key="Goel2024-wo")
        h = lib.add(dict(mixed), key="Goel2024-lr")
        lib.change(h["id"], aliases=["Goel2024-xc"])
        preprints.link(lib, h["id"], paper=g)
        preprints.fold(lib, h["id"], g["id"])
        s = lib.add(dict(gr), key="Smith2017-xb")
        other = lib.add({**gr, "title": "Somatic variants in old orchards", "DOI": "10.1000/other.paper"})
        lib.change(s["id"], related={"published_as": other["id"]})
        lib.checkpoint("A paper merged into its preprint by title, folded; a Genome Research paper linked wrongly")
    p.archive._index.clear()
    cited = [{"id": "Goel2024-xc", "type": "article-journal", "title": goel["title"], "author": goel["author"], "issued": goel["issued"],
              "container-title": "Genome Biol.", "volume": "25", "page": "194"},
             {"id": "Smith2017-xb", **gr}]
    got = p.archive.published(cited + world["refs"], world["settings"])
    assert set(by_key(got["items"])) == {"Okafor2023-pre", "Ruiz2022-pre", "Ito2023-pre"}
    assert p.archive.replace(["Goel2024-xc", "Smith2017-xb"], cited, world["settings"])["swaps"] == []
    assert p.archive.cite_rule(cited, [])["swaps"] == []
    # (opened: set beside the paper, never the merged preprint's details, which Use Mine would have put in)
    opened = p.archive.document_opened(cited, world["settings"], "Draft")
    assert "folded" not in opened["known"]["Goel2024-xc"] and opened["known"]["Goel2024-xc"]["id"] == g["id"]
    assert not any(d.get("preprint") or d["mine"].get("DOI") == mixed["DOI"] for d in opened["differs"])
    # (the same folded preprint cited by its own bioRxiv details is still listed: it is one)
    pre = [{"id": "Goel2024-lr", "type": "article", "title": goel["title"], "author": goel["author"], "issued": {"date-parts": [[2023]]},
            "container-title": "bioRxiv", "DOI": mixed["DOI"]}]
    assert [it["key"] for it in p.archive.published(pre, world["settings"])["items"]] == ["Goel2024-lr"]
    # (marked a paper by hand in archive: never listed)
    with lib.lock():
        lib.change(s["id"], related={}, health={"kind": {"is": "paper", "by": "hand"}})
        lib.checkpoint("Smith marked a paper")
    p.archive._index.clear()
    assert p.archive.published([cited[1]], world["settings"])["items"] == []
