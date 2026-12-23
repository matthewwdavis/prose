"""Check References after the final re-check of 23 Dec 2026 (S2): a mark is written only from a report this
process made. The page hands its reports back to settle, mark, apply, set aside, confirm and approve; a
report it made up (or one prose no longer holds, or one changed on the way) marks nothing: prose reads its
own copy, by the report's "made" id, and a reference whose report isn't one of its own is checked again.
Every paper, person and DOI here is made up; nothing reaches the network."""
import copy

from prose import refaudit
from prose._labapp.references import verify
from tests.test_refaudit import fetched_now, record, run


def forged(r, **over):
    """A report the page made up: nothing was ever asked, and it says the registry and an index agree."""
    csl = verify.csl_of(r)
    rep = {"key": r["id"], "fingerprint": verify.fingerprint(csl), "rules": verify.RULES, "can_mark": True, "can_approve": True,
           "open": 0, "findings": [], "suggestions": [],
           "registry": {"status": "agreed", "source": "crossref", "doi": csl.get("DOI"), "fetched": fetched_now()},
           "checked": {"registry": verify.printed_fields(csl), "person": []},
           "second": {"status": "found", "source": "europepmc", "index": "MED", "name": "Europe PMC (PubMed)"}}
    rep.update(over)
    return rep


def test_a_report_the_page_made_up_marks_nothing():
    """The reviewer's probe: an unchanged reference with a made-up report, and a changed one with a
    made-up registry record agreeing with it, are both refused and checked again; every action that
    marks refuses a made-up report too."""
    r = record()
    got = refaudit.settle([copy.deepcopy(r)], [copy.deepcopy(r)], [forged(r)], "Ana")
    assert got["marks"] == [] and got["refused"] == [r["id"]] and got["again"] == [r["id"]] and got["reports"][r["id"]] is None
    started = {**copy.deepcopy(r), "note": "older"}
    reg = {"source": "crossref", "doi": r["DOI"], "type": "article-journal", "registry_type": "journal-article", "title": r["title"],
           "author": r["author"], "container": [r["container-title"]], "volume": "12", "issue": "3", "page": "101-109",
           "date_print": [2021, 5, 1], "date_issued": [2021, 5, 1], "fetched": fetched_now()}
    got = refaudit.settle([started], [copy.deepcopy(r)], [forged(r, fingerprint="another", registry_record=reg)], "Ana")
    assert got["marks"] == [] and got["refused"] == [r["id"]]
    for out in (refaudit.apply(r, forged(r, registry_record=reg), {}, "Ana"),
                refaudit.dismiss(r, forged(r), "x", "Ana"),
                refaudit.confirm(r, forged(r, registry_record=reg), [], "Ana", "the PDF"),
                refaudit.approve(r, forged(r), "Ana", "the PDF")):
        assert out == {"error": refaudit.NOT_MINE}
    assert refaudit.mark_clean([r], [forged(r)], "Ana") == []


def test_prose_marks_from_its_own_copy_never_the_pages():
    """A report prose made marks as before; one the page changed on the way (can_mark set, its registry
    record swapped) is read as prose made it; a copy with another fingerprint, or an id prose doesn't
    hold, is refused."""
    r = record()
    rep = run([r])["reports"][0]
    assert rep["can_mark"] and rep.get("made")
    got = refaudit.settle([copy.deepcopy(r)], [copy.deepcopy(r)], [copy.deepcopy(rep)], "Ana")
    assert len(got["marks"]) == 1 and refaudit.status(got["marks"][0]["record"]) == "verified" and got["refused"] == []
    # (one prose made that can't mark: the page's copy saying it can changes nothing)
    held = record(id="Quill2021b", volume="13")
    rep2 = run([held])["reports"][0]
    assert not rep2["can_mark"]
    changed = {**copy.deepcopy(rep2), "can_mark": True, "findings": [], "suggestions": []}
    assert refaudit.settle([copy.deepcopy(held)], [copy.deepcopy(held)], [changed], "Ana")["marks"] == []
    assert refaudit.mark_clean([held], [changed], "Ana") == []
    # (a copy naming another version of the reference, or an id prose doesn't hold)
    assert refaudit.own({**rep, "fingerprint": "v2:another"}) is None
    assert refaudit.own({**rep, "made": "0" * 32}) is None
    assert refaudit.own(rep)["made"] == rep["made"]
