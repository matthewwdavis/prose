"""labapp audit rules 11 in prose (more sources of evidence, 23 Dec 2026): a hold a check of the paper's
PDF or the publisher's page found in archive travels with the reference through every path that reads,
writes, copies or merges a document's references, and holds its mark; Retraction Watch's list holds a
mark; the pre-ticked rows follow labapp's tick levels exactly; a pass a service refused part-way says
what it couldn't ask. Made-up papers, people and 10.5555/ DOIs only; nothing touches the network."""
import copy
import json
import os
import sys
import time

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from prose import refaudit  # noqa: E402
from prose._labapp.references import evidencehold, verify  # noqa: E402
from tests.test_refaudit import REG, fetch_of, fetched_now, record, run  # noqa: E402

KEY = evidencehold.KEY

# The hold archive's audit writes when the paper's PDF prints volume 13 where the record and the registry
# say 12 (verify.audit with a PDF's evidence; nothing in it says who or when)
HELD = {"v": 1, "holds": [{"id": "pdf-differs", "field": "volume", "kind": "pdf",
                           "values": {"label": "Volume", "source": "13", "stored": "12", "registry": "12"},
                           "stored": "12", "registry": {"registry": "12", "source": "13", "from": "a" * 64}}]}
HELD_PAGE = {"v": 1, "holds": [{"id": "page-differs", "field": "issue", "kind": "page",
                                "values": {"label": "Issue", "source": "4", "stored": "3", "registry": "3"},
                                "stored": "3", "registry": {"registry": "3", "source": "4", "from": "https://example.org/q"}}]}


def held(**over):
    return {**record(**over), KEY: copy.deepcopy(HELD)}


def marked(rec=None):
    """The reference marked verified by a clean pass (no hold yet)."""
    rec = rec or record()
    rep = run([rec])["reports"][0]
    got = refaudit.mark_clean([rec], [rep], "Tester")
    assert got, rep["findings"]
    return got[0]["record"]


# 1. A carried hold holds the mark, and is said ---------------------------------------------------

def test_the_hold_the_test_uses_is_what_labapp_writes():
    """(The hold above is the one labapp's audit writes from a PDF printing another volume.)"""
    from prose._labapp.references import pdfevidence
    ev = {"kind": "pdf", "source": "a" * 64, "how": "helper", "read": "2026-12-23T08:00:00Z", "parser": pdfevidence.PARSER_VERSION,
          "version": "published", "fit": "", "quality": "ok", "page": 1, "page_kind": "",
          "text": "Branching in an imaginary orchard\nAmara Quill, Bastian Ferrow\n2021",
          "record": {"title": "Branching in an imaginary orchard", "title_forms": ["Branching in an imaginary orchard"],
                     "authors": [{"family": "Quill", "given": "Amara", "initials": "A"}, {"family": "Ferrow", "given": "Bastian", "initials": "B"}],
                     "authors_complete": True, "year": 2021, "years": [2021], "volume": "13", "issue": "3", "page": "101-109",
                     "doi": "10.5555/quill.2021.1"}}
    rep = verify.audit(record(), {**copy.deepcopy(REG), "fetched": fetched_now()}, evidence=[ev])
    assert rep["held"] == HELD


def test_a_marked_reference_carrying_a_hold_reads_evidence_held_and_counts_as_needing_a_person():
    """Never verified, counted as needing a person in the pane's count, Check References, Check for
    Submission and the export gate (all read refaudit.state / mark_view), with words saying which source
    disagreed and that it's settled in archive."""
    rec = marked()
    assert refaudit.state([rec])["by_key"]["Quill2021"]["status"] == "verified"
    rec[KEY] = copy.deepcopy(HELD)
    st = refaudit.state([rec])
    one = st["by_key"]["Quill2021"]
    assert one["status"] == "evidence-held"
    assert st["summary"]["evidenceHeld"] == 1 and st["summary"]["need_checking"] == 1
    assert st["summary"]["lineText"] == "0 of 1 verified"
    (h,) = one["evidenceHeld"]
    assert h["id"] == "pdf-differs" and h["label"] == "Volume" and h["kind"] == "pdf"
    assert "13" in h["text"] and "archive" in h["text"] and "PDF" in h["text"]
    # (one that isn't marked, holding one: counted the same)
    st = refaudit.state([held()])
    assert st["summary"]["evidenceHeld"] == 1 and st["by_key"]["Quill2021"]["status"] != "verified"
    # (and none: nothing said)
    assert refaudit.state([record()])["summary"]["evidenceHeld"] == 0
    assert refaudit.mark_view(record())["evidenceHeld"] == []


def test_a_page_hold_names_the_publishers_page():
    rec = {**record(), KEY: copy.deepcopy(HELD_PAGE)}
    (h,) = refaudit.mark_view(rec)["evidenceHeld"]
    assert h["kind"] == "page" and "publisher's page" in h["text"]


def test_a_hold_that_cant_be_read_is_one_hold():
    rec = {**marked(), KEY: "not a hold at all"}
    view = refaudit.mark_view(rec)
    assert view["status"] == "evidence-held" and view["evidenceHeld"]


def test_a_prose_audit_never_clears_a_hold_it_cant_check_again():
    """prose has no PDFs and asks no publisher's page: its pass keeps every hold, never marks the
    reference, and what it writes (Mark, Replace with the Registry's Record, Approve by Hand) keeps it."""
    rec = held()
    rep = run([rec])["reports"][0]
    assert rep["held"] == HELD
    assert not refaudit.mark_clean([rec], [rep], "Tester")   # (nothing to mark: it's held)
    ids = [f["id"] for f in rep["findings"]]
    assert "pdf-differs" in ids
    f = next(f for f in rep["findings"] if f["id"] == "pdf-differs")
    assert f.get("carried") and "archive" in f["text"]
    # (Replace with the Registry's Record for another field: the hold stays, the mark doesn't come)
    rec2 = held(page="101-190")
    rep2 = run([rec2])["reports"][0]
    page = next(r for r in refaudit.rows(rec2, rep2) if r["field"] == "page")
    got = refaudit.apply(rec2, rep2, {"page": page["proposed"]}, "Tester")["record"]
    assert got[KEY] == HELD and refaudit.status(got) != "verified"
    # (a report that doesn't hold it any more, as one made before archive's check: the hold is never dropped)
    assert refaudit._with_held(rec, {"held": None})[KEY] == HELD
    # (a report holding another: both kept)
    both = refaudit._with_held(rec, {"held": HELD_PAGE})
    assert {h["id"] for h in evidencehold.holds(both)} == {"pdf-differs", "page-differs"}
    # (a report without "held" (a failed audit's): nothing changes)
    assert refaudit._with_held(rec, {}) == rec


def test_setting_the_hold_aside_is_the_one_way_prose_clears_it():
    rec = held()
    rep = run([rec])["reports"][0]
    f = next(f for f in rep["findings"] if f["id"] == "pdf-differs")
    got = refaudit.dismiss(rec, rep, f["sig"], "Tester", "Checked the printed volume")
    assert "error" not in got, got
    assert KEY not in got["record"]
    assert refaudit.mark_view(got["record"])["evidenceHeld"] == []


# 2. Retraction Watch -----------------------------------------------------------------------------

WATCH = {"10.5555/quill.2021.1": {"nature": "Retraction", "date": "2025-02-03", "notice": "10.5555/quill.notice"}}


def test_retraction_watch_holds_the_mark_in_every_pass(monkeypatch):
    monkeypatch.setattr(refaudit, "WATCH_INDEX", copy.deepcopy(WATCH))
    rec = record()
    assert refaudit.watch_of(rec) == WATCH["10.5555/quill.2021.1"]
    assert refaudit.watch_of(record(DOI="https://doi.org/10.5555/QUILL.2021.1")) == WATCH["10.5555/quill.2021.1"]
    # (the details pass, as start runs it)
    monkeypatch.setattr(verify, "registry_fetcher", lambda http, second=True: fetch_of(REG))
    job = refaudit.start([rec], online=True, http=None, second=False)
    for _ in range(200):
        st = refaudit.poll(job)
        if st["finished"]:
            break
        time.sleep(0.02)
    assert st["result"], st
    rep = st["result"]["reports"][0]
    assert "retracted-watch" in [f["id"] for f in rep["findings"]]
    assert not refaudit.mark_clean([rec], [rep], "Tester")
    # (quick, and an audit again after a change)
    assert "retracted-watch" in [f["id"] for f in refaudit.quick([rec])["reports"][0]["findings"]]
    assert "retracted-watch" in [f["id"] for f in refaudit.reaudit(rec, None)["findings"]]
    # (an expression of concern: said, and held too)
    monkeypatch.setattr(refaudit, "WATCH_INDEX", {"10.5555/quill.2021.1": {"nature": "Expression of concern", "date": "2025-02-03", "notice": ""}})
    rep = verify.audit(rec, {**copy.deepcopy(REG), "fetched": fetched_now()}, retraction=refaudit.watch_of(rec))
    assert "concern-watch" in [f["id"] for f in rep["findings"]]


def test_without_retraction_watch_the_audit_goes_on_and_says_so(monkeypatch):
    monkeypatch.setattr(refaudit, "WATCH_INDEX", None)
    from prose import refcheck
    monkeypatch.setattr(refcheck, "retractions_kept", lambda: ({}, None))
    assert refaudit.watch_index() == ({}, "unavailable")
    assert refaudit.watch_of(record()) is None


# 3. The rows follow labapp's tick levels ---------------------------------------------------------

CASES = {
    "volume": dict(volume="21"),
    "pages": dict(page="101-190"),
    "issue": dict(issue="7"),
    "initials": dict(author=[{"family": "Quill", "given": "A"}, {"family": "Ferrow", "given": "Bastian"}]),
    "title": dict(title="Branching in a imaginary orchard"),
    "year": dict(issued={"date-parts": [[2020]]}),
    "journal": dict(**{"container-title": "Journal of Imaginary Botanics"}),
    "doi-address": dict(DOI="https://doi.org/10.5555/quill.2021.1"),
    "no-issue": dict(issue=None),
    "capitals": dict(title="BRANCHING IN AN IMAGINARY ORCHARD"),
}


@pytest.mark.parametrize("case", sorted(CASES))
def test_rows_tick_exactly_as_labapp_says(case):
    """No row starts ticked that labapp's tick_level says is the person's; each row says labapp's level."""
    rec = record(**CASES[case])
    rep = run([rec])["reports"][0]
    raw = own_rows = None
    from prose.refaudit import own
    raw = verify.repair_proposal(rec, own(rep))
    own_rows = refaudit.rows(rec, rep)
    labapp_tick = {r["field"]: r.get("tick") for r in raw}
    assert own_rows, case
    for row in own_rows:
        if row.get("alt"):
            assert row["tick"] == "person" and not row["ticked"], (case, row)
            continue
        assert row["tick"] == labapp_tick[row["field"]], (case, row["field"])
        assert row["ticked"] == (labapp_tick[row["field"]] == "pre"), (case, row["field"], row["tick"])


def test_another_proposal_beside_a_pre_ticked_one_is_the_persons():
    """Every name as the registry gives it, beside a pre-ticked fix of one name: a row of its own, the
    person's (labapp gives that whole-list proposal no level of its own), never ticked."""
    r = record(author=[{"family": "Quill", "given": "Amara"}, {"family": "Ferrow", "given": "bastian"}])
    reg = {**REG, "author": [{"family": "Quill", "given": "Amara J."}, {"family": "Ferrow", "given": "Bastian"}], "fetched": fetched_now()}
    rows = [x for x in refaudit.rows(r, refaudit._render(verify.audit(r, reg))) if x["field"] == "author"]
    assert [(x["tick"], bool(x.get("alt")), x["ticked"]) for x in rows] == [("pre", False, True), ("person", True, False)]
    assert rows[1]["bulk"] is False


def test_the_new_tick_reasons_have_words():
    for why in ("evidence", "house-style"):
        assert refaudit.TICK_WHY.get(why), why


# 4. Earlier rules --------------------------------------------------------------------------------

def test_a_rules_10_mark_reads_earlier_rules_and_check_references_marks_it_again():
    rec = marked()
    st = verify.state_of(rec)
    st["mark"]["rules"] = 10
    st["mark"]["tool"] = "labapp verify 10"
    old = verify.with_state(rec, st) if hasattr(verify, "with_state") else None
    if old is None:   # (as a mark of rules 10 is kept)
        old = copy.deepcopy(rec)
        for k, v in old.items():
            if isinstance(v, dict) and isinstance(v.get("mark"), dict) and v["mark"].get("tool"):
                v["mark"]["rules"] = 10
                v["mark"]["tool"] = "labapp verify 10"
    assert refaudit.status(old) == "earlier-rules"
    assert refaudit.state([old])["summary"]["olderRules"] == 1
    rep = run([old])["reports"][0]
    again = refaudit.mark_clean([old], [rep], "Tester")[0]["record"]
    assert refaudit.status(again) == "verified" and verify.state_of(again)["mark"]["tool"] == "labapp verify 11"


# 5. A pass a service refused ---------------------------------------------------------------------

class RefusingHttp:
    standin = "test"

    def __init__(self, refused=()):
        self._refused = set(refused)

    def refused(self, service):
        return service in self._refused


def test_unasked_lists_what_a_refused_pass_couldnt_ask():
    reports = [{"key": "A", "registry": {"status": "unreachable"}, "second": {"status": "not-asked"}},
               {"key": "B", "registry": {"status": "agreed"}, "second": {"status": "unreachable"}},
               {"key": "C", "registry": {"status": "agreed"}, "second": {"status": "found"}},
               {"key": "D", "registry": {"status": "differs"}, "second": {"status": "not-asked"}}]
    got = refaudit.unasked(reports, RefusingHttp({"crossref"}), second=True)
    assert got["registry"] == ["A"] and got["second"] == ["B"] and got["refused"] == ["Crossref"]
    assert got["pause"] == 30
    # (the second index off: nothing said of it)
    assert refaudit.unasked(reports, RefusingHttp(), second=False)["second"] == []


def test_a_refused_pass_says_so_and_marks_nothing(monkeypatch):
    http = RefusingHttp({"crossref"})

    def fetcher(h, second=True):
        f = lambda doi: "unreachable"   # noqa: E731 (Crossref refused: labapp's _ask reads it "unreachable")
        f.http = http
        return f
    monkeypatch.setattr(verify, "registry_fetcher", fetcher)
    job = refaudit.start([record(), record(id="Other")], online=True, http=http, second=True)
    for _ in range(200):
        st = refaudit.poll(job)
        if st["finished"]:
            break
        time.sleep(0.02)
    res = st["result"]
    assert res["unasked"]["registry"] == ["Quill2021", "Other"] and res["unasked"]["refused"] == ["Crossref"]
    assert not refaudit.mark_clean([record(), record(id="Other")], res["reports"], "Tester")


# 6. The hold travels: files, exports, imports ---------------------------------------------------

def test_a_document_file_and_history_keep_the_hold(tmp_path):
    from prose import docfile
    rec = held()
    saved = docfile.saved_references([rec])
    assert saved[0][KEY] == HELD
    assert docfile.read_references(json.loads(json.dumps(saved)))[0][KEY] == HELD
    # (one that can't be read is one hold, never dropped: written as unreadable, labapp evidencehold.imported)
    back = docfile.read_references([{**record(), KEY: "garbled"}])[0]
    assert back[KEY].get("unreadable")
    assert refaudit.mark_view({**marked(), KEY: back[KEY]})["status"] == "evidence-held"
    # (only the hold's own keys are kept in the file: evidencehold.outside)
    extra = {**record(), KEY: {**copy.deepcopy(HELD), "by": "Tester"}}
    assert "by" not in docfile.saved_references([extra])[0][KEY]


@pytest.mark.parametrize("fmt", ["bib", "ris", "json"])
def test_exports_carry_the_hold_and_imports_keep_it(fmt):
    from prose import bibtexin, refexport
    from prose._labapp.references import exchange
    text = refexport.render([held()], fmt)
    assert "archive-evidence-held" in text
    if fmt == "bib":
        back = bibtexin.read(text)[0]
    elif fmt == "ris":
        back = exchange.from_ris(text)[0]
    else:
        back = exchange.from_csljson(text)[0]
    assert evidencehold.holds(back) == HELD["holds"], fmt
    # (who or when never leaves the app: the hold has neither)
    assert "Tester" not in text


def test_the_word_carrier_keeps_the_files_hold_on_the_library_copy():
    """A Word file's carrier copy holding one: the library's copy it is matched to takes it in; one it
    can't match keeps the file's copy, hold and all."""
    from prose import wordimport
    from prose._labapp.references import carrier
    lib = [{**record(), "id": "Quill2021"}]
    data = {"items": {"Quill2021": held(), "Nobody2020": {**held(), "id": "Nobody2020", "DOI": "10.5555/nobody", "title": "Nothing"}},
            "citations": {}}
    link = lambda k, doi: {"t": "Link", "c": [["", ["archive-citation"], []], [{"t": "Str", "c": "(x)"}],   # noqa: E731
                                              [carrier.link({"i": [{"k": k, "doi": doi}]}), ""]]}
    pd = {"blocks": [{"t": "Para", "c": [link("Quill2021", "10.5555/quill.2021.1"), link("Nobody2020", "10.5555/nobody")]}]}
    refs, _report = wordimport.carrier_citations(pd, data, lib)
    by = {r["id"]: r for r in refs}
    assert by["Quill2021"][KEY] == HELD and by["Quill2021"]["volume"] == "12"
    assert by["Nobody2020"][KEY] == HELD


# 7. archive's library and the document --------------------------------------------------------------

from test_archivelink import Person, make_library, scratch  # noqa: E402,F401 (the fixture)

PAPER = {"type": "article-journal", "title": "Branching in an imaginary orchard",
         "author": [{"family": "Quill", "given": "Amara"}, {"family": "Ferrow", "given": "Bastian"}],
         "container-title": "Journal of Imaginary Botany", "volume": "12", "issue": "3", "page": "101-109",
         "issued": {"date-parts": [[2021]]}, "DOI": "10.5555/quill.2021.1"}


def test_your_librarys_hold_is_joined_into_the_document_and_never_taken_off(scratch, monkeypatch):
    from prose.app.api_archive import ArchiveApi
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        make_library(p.home, "Ana's library", [({**PAPER, KEY: copy.deepcopy(HELD)}, "Quill2021")])
        api = ArchiveApi()
        api.citations = p.cit
        copy_ = {**PAPER, "id": "Quill2021"}
        got = api.archive_held([copy_])
        assert evidencehold.holds({KEY: got["Quill2021"]}) == HELD["holds"]
        # (already held: nothing to join)
        assert api.archive_held([{**copy_, KEY: copy.deepcopy(HELD)}]) == {}
        # (a hold the document holds that the library doesn't: kept, the library's joined)
        both = api.archive_held([{**copy_, KEY: copy.deepcopy(HELD_PAGE)}])["Quill2021"]
        assert {h["id"] for h in evidencehold.holds({KEY: both})} == {"pdf-differs", "page-differs"}
        # (set aside on this copy by its person: not brought back)
        rec = {**copy_, KEY: copy.deepcopy(HELD)}
        rep = run([rec])["reports"][0]
        f = next(f for f in rep["findings"] if f["id"] == "pdf-differs")
        aside = refaudit.dismiss(rec, rep, f["sig"], "Ana", "Checked it")["record"]
        assert KEY not in aside
        assert api.archive_held([aside]) == {}


def test_use_mine_and_update_my_library_join_the_holds(scratch, monkeypatch):
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [({**PAPER, "page": "101-110"}, "Quill2021")])
        ref = lib.refs()[0]
        mine = {**PAPER, "id": "Quill2021", KEY: copy.deepcopy(HELD)}
        got = p.archive.use_mine("Quill2021", lib.id, ref["id"], None, mine)["entry"]
        assert got["page"] == "101-110" and got[KEY] == HELD
        # (without the document's copy, as before)
        assert KEY not in p.archive.use_mine("Quill2021", lib.id, ref["id"])["entry"]


def test_combine_joins_their_holds_into_ours():
    from prose import archivelink
    ours = [{**PAPER, "id": "Quill2021"}, {**PAPER, "id": "Other", "title": "Something else"}]
    theirs = [{**PAPER, "id": "Quill2021", KEY: copy.deepcopy(HELD)}, {**PAPER, "id": "Nobody", KEY: copy.deepcopy(HELD)}]
    got = archivelink.Archive.held_joined(ours, theirs)
    assert list(got) == ["Quill2021"] and got["Quill2021"][KEY] == HELD and got["Quill2021"]["id"] == "Quill2021"
    # (two of theirs, as in a duplicates merge: both joined)
    two = archivelink.Archive.held_joined([ours[0]], [{**PAPER, "id": "Quill2021", KEY: copy.deepcopy(HELD)},
                                                     {**PAPER, "id": "Quill2021", KEY: copy.deepcopy(HELD_PAGE)}])
    assert {h["id"] for h in evidencehold.holds(two["Quill2021"])} == {"pdf-differs", "page-differs"}
    # (ours holding one, theirs none: nothing changes, never dropped)
    assert archivelink.Archive.held_joined([{**ours[0], KEY: copy.deepcopy(HELD)}], [ours[0]]) == {}


def test_add_them_never_adds_a_second_copy_of_a_paper_the_library_has(scratch, monkeypatch):
    p = Person(scratch, "Ana", monkeypatch)
    with p:
        lib = make_library(p.home, "Ana's library", [(PAPER, "Quill2021")])
        settings = {"id": "d1"}
        # (the same key, the title written otherwise and no DOI: offered as that paper, not added)
        other = {"type": "article-journal", "id": "Quill2021", "title": "Branches of a made-up orchard",
                 "author": [{"family": "Quill", "given": "Amara"}], "issued": {"date-parts": [[2021]]}}
        got = p.archive.add_missing([other], ["Quill2021"], settings, "Draft")
        assert got["added"] == [] and [m["key"] for m in got["matched"]] == ["Quill2021"]
        assert got["matched"][0]["how"] in ("key", "close")
        assert len(lib.refs()) == 1
        # (Different Paper: the person's word, added)
        got = p.archive.add_missing([other], ["Quill2021"], settings, "Draft", confirmed=True)
        assert len(got["added"]) == 1 and len(lib.refs()) == 2


def test_the_kept_list_is_read_again_only_when_it_changes(tmp_path, monkeypatch):
    """An audit asks the kept Retraction Watch list once per reference: it is read from disk again only
    when the file changed (a new download), never stale."""
    import gzip
    from prose import refcheck
    path = tmp_path / "retraction_watch.json.gz"
    monkeypatch.setattr(refcheck, "_rw_path", lambda: str(path))
    assert refcheck.retractions_kept() == ({}, None)

    def write(dois, when):
        with gzip.open(path, "wt", encoding="utf-8") as fh:
            json.dump({"fetched": when, "dois": dois}, fh)
    write(WATCH, 1.0)
    assert refcheck.retractions_kept() == (WATCH, 1.0)
    assert refcheck.retractions_kept()[0] is refcheck.retractions_kept()[0]   # (read once)
    time.sleep(0.01)
    write({}, 2.0)
    os.utime(path, ns=(time.time_ns() + 10**9, time.time_ns() + 10**9))
    assert refcheck.retractions_kept() == ({}, 2.0)
