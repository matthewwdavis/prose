"""Check References under labapp's audit rules 7 and 8 (22 Dec 2026, after a measured comparison of a
real library): a reference is marked from the indexes alone only when the DOI's registry and a second,
independent index both agree with it; the second index can be switched off (Settings ▸ References), and
then nothing is marked from the indexes alone; a row the app doubts never starts ticked and says why; a
DOI whose registry record looks like another item can't be set aside or approved past. Every paper and
person here is made up; nothing reaches the network (stand-ins)."""
import copy
import json
import time
import urllib.parse

import pytest

from prose import refaudit
from tests.test_refaudit import REG, fetched_now, record, run

DOI = "10.5555/quill.2021.1"
CROSSREF = {"DOI": DOI, "type": "journal-article", "title": ["Branching in an imaginary orchard"],
            "author": [{"family": "Quill", "given": "Amara", "sequence": "first"}, {"family": "Ferrow", "given": "Bastian", "sequence": "additional"}],
            "container-title": ["Journal of Imaginary Botany"], "short-container-title": ["J. Imag. Bot."],
            "volume": "12", "issue": "3", "page": "101-109", "published-print": {"date-parts": [[2021, 5, 1]]},
            "issued": {"date-parts": [[2021, 5, 1]]}, "publisher": "Imaginary Press", "member": "9999"}


def _answer(asked, europepmc=True):
    """A stand-in for every address the pass asks: Crossref's record of DOI, Europe PMC's search by it
    (agreeing with that record, or knowing nothing), PubMed knowing nothing."""
    from prose._labapp.references import lookup, secondindex

    def answer(url):
        asked.append(url)
        if url.startswith(f"{lookup.CROSSREF}/works/") and DOI in urllib.parse.unquote(url).lower():
            return {"json": {"status": "ok", "message": copy.deepcopy(CROSSREF)}}
        if url.startswith(lookup.EUROPEPMC):
            got = secondindex.standin_answer(url, lambda doi: copy.deepcopy(CROSSREF) if doi == DOI else None) if europepmc else None
            return {"json": got or {"resultList": {"result": []}}}
        if "esearch" in url:
            return {"json": {"esearchresult": {"idlist": []}}}
        return None
    return answer


def _pass(answer, **kw):
    from prose._labapp.references import lookup
    job = refaudit.start([record()], online=True, http=lookup.Http("prose-test (writing app)", standin=answer), **kw)
    for _ in range(500):
        st = refaudit.poll(job)
        if st["finished"]:
            break
        time.sleep(0.02)
    assert st["finished"] and not st["error"], st
    return st["result"]["reports"][0]


@pytest.mark.real_second
def test_check_references_asks_the_second_index_with_nothing_about_you_and_needs_both():
    asked = []
    rep = _pass(_answer(asked))
    second = [u for u in asked if "europepmc" in u or "eutils" in u]
    assert second and all("email" not in u and "tool=" not in u and "@" not in u for u in second), second
    assert rep["can_mark"] and rep["indexes_agree"]
    assert rep["second"] == {"status": "found", "source": "europepmc", "index": "MED", "name": "Europe PMC (PubMed)"}
    assert "Europe PMC (PubMed)" in rep["second_label"]
    # The second index doesn't know it: one index only, never marked from the indexes
    rep = _pass(_answer([], europepmc=False))
    assert rep["second"]["status"] == "not-indexed" and not rep["can_mark"] and not rep["indexes_agree"]
    assert any(f["id"] == "registry-cannot-confirm" for f in rep["findings"]), "a person confirms it against the source"


@pytest.mark.real_second
def test_switched_off_nothing_is_marked_from_the_indexes_alone():
    asked = []
    rep = _pass(_answer(asked), second=False)
    assert not [u for u in asked if "europepmc" in u or "eutils" in u], "nothing sent to a second index while it is off"
    assert rep["second"]["status"] == "off" and not rep["can_mark"] and not rep["indexes_agree"]
    assert "switched off" in rep["second_label"]


def test_the_setting_reaches_the_pass(monkeypatch, tmp_path):
    """Settings ▸ References' "Check references against a second index" (prefs secondIndex) is what the
    pass is started with."""
    from prose.app.api import Api
    got = {}
    monkeypatch.setattr(refaudit, "start", lambda records, online, http, notes, second=True: got.setdefault("second", second) and "job")
    api = Api.__new__(Api)
    for prefs, want in (({}, True), ({"secondIndex": False}, False), ({"secondIndex": True}, True)):
        got.clear()
        monkeypatch.setattr(Api, "prefs_get", lambda self, p=prefs: dict(p))
        Api.refaudit_start(api, [record()], True, None)
        assert got["second"] is want, prefs


def test_a_journal_that_is_not_the_same_name_never_starts_ticked_and_says_why():
    """A measured case: the registry's journal was another journal's (a back file under today's title)."""
    r = record(**{"container-title": "Orchard Bulletin", "container-title-short": None})
    rep = run([r], {**REG, "container": ["Pomology Today"], "container_short": ["Pomol. Today"]})["reports"][0]
    rows = [x for x in refaudit.rows(r, rep) if x["field"] == "container-title"]
    assert rows and not any(x["ticked"] for x in rows)
    assert rows[0]["whyText"], rows[0]


def test_a_doi_of_another_item_is_never_set_aside_or_approved_past():
    """A measured case: the DOI's registry record is an erratum's (Crossref's update-to): it can't be marked, set
    aside or approved by hand past while the record reads as another item."""
    reg = {**REG, "title": "Erratum: Branching in an imaginary orchard", "update_to": [{"doi": "10.5555/quill.2021.0", "type": "erratum"}],
           "fetched": fetched_now()}
    r = record()
    from prose._labapp.references import verify
    rep = refaudit._render(verify.audit(r, reg))
    other = [f for f in rep["findings"] if f["id"] == "doi-other-work"]
    assert other and not rep["can_mark"]
    assert "error" in refaudit.dismiss(r, rep, other[0]["sig"], "Ana")
    got = refaudit.approve(r, rep, "Ana", "the PDF")
    assert "error" in got or refaudit.status(got["record"]) != "verified"
