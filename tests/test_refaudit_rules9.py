"""Check References under labapp's audit rules 9 (23 Dec 2026, after an independent review of rules 7 and
8): a second index counts only when it is independent of the registry (Europe PMC's PubMed or PubMed
Central record, or PubMed's own: NLM's reviewed citation, rules 10). A copy of the registry's own deposit (Europe PMC's AGRICOLA record, a
preprint server's own record) is named with its source and leaves the reference to a person; the words
say what is sent. Every paper and person here is made up; nothing reaches the network (stand-ins)."""
import os

import pytest

from prose import refaudit
from tests.test_refaudit_rules8 import _answer, _pass

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _agricola(asked):
    """Europe PMC's only record of the DOI is AGRICOLA's (a copy of the publisher's deposit)."""
    plain = _answer(asked)

    def answer(url):
        got = plain(url)
        for hit in (((got or {}).get("json") or {}).get("resultList") or {}).get("result") or []:
            hit["source"] = "AGR"
        return got
    return answer


@pytest.mark.real_second
def test_a_copy_of_the_registrys_deposit_is_named_and_never_counted():
    asked = []
    rep = _pass(_agricola(asked))
    assert rep["second"] == {"status": "not-independent", "source": "europepmc", "index": "AGR", "name": "Europe PMC (AGRICOLA)"}
    assert not rep["can_mark"] and not rep["indexes_agree"]
    assert "Europe PMC (AGRICOLA)" in rep["second_label"] and "only a copy of the registry's record" in rep["second_label"]
    assert any("esearch" in u for u in asked), "PubMed asked when Europe PMC has only a copy"
    assert any(f["id"] == "registry-cannot-confirm" for f in rep["findings"]), "a person confirms it against the source"


def test_a_preprint_servers_own_record_is_said_to_be_the_registrys_again():
    words = refaudit.second_words({"status": "not-independent", "source": "biorxiv", "index": "server", "name": "bioRxiv"})
    assert words.startswith("Only the preprint's own server, bioRxiv, has it") and "a person confirms it" in words


def test_the_words_say_the_title_is_sent_too():
    """The second index is asked for the DOI with the work's title (for a correction or retraction notice
    under that title), not the DOI alone (review S5)."""
    with open(os.path.join(ROOT, "editor", "src", "app.js"), encoding="utf-8") as fh:
        app = fh.read()
    with open(os.path.join(ROOT, "docs", "guide.md"), encoding="utf-8") as fh:
        guide = fh.read()
    assert "It sends the DOI, or the title when the DOI finds nothing" not in app
    assert "It sends the DOI with the work's title" in app
    assert "Only the DOI, or the title when the DOI finds nothing, is sent" not in guide
    assert "The DOI is sent with the work's title" in guide
