"""The CSL processor test suite through pandoc's citeproc, as prose formats references (tests/csl_suite.py):
each fixture's result pinned by name (tests/data/csl_suite_baseline.json), plain and through prose's own
pipeline, so a new pandoc, or a change in prose's preparation of records or its citation filters, that
changes what prints shows here. The suite is read from the cache tools/fetch_csl_suite.py fills (it names
real people and works, so it is never copied into this tree); without it those tests are skipped.

The adapter itself (a fixture made into a pandoc document, pandoc's HTML put in the suite's form) is
tested here on hand-written fixtures in the suite's form, with made-up people and works
(tests/data/csl_suite)."""
import functools
import glob
import json
import os

import pytest

import csl_suite as cs

FETCH = cs.fetcher()


def made_up(name: str) -> dict:
    return cs.load(os.path.join(cs.MADE_UP, f"{name}.txt"))


# The adapter, on made-up fixtures ----------------------------------------------------------------------

def test_a_fixture_is_read_by_its_sections():
    text = ("comment\n>>===== MODE =====>>\ncitation\n<<===== MODE =====<<\nignored\n"
            ">>===== RESULT =====>>\n(Alder 2001)\n(Quill 1999)\n<<===== RESULT =====<<\n"
            ">>===== INPUT =====>>\n[{\"title\": \"Leaf curl\"}]\n<<===== INPUT =====<<\n"
            ">>===== CITATION-ITEMS =====>>\n[[{\"id\": \"ITEM-1\"}]]\n<<===== CITATION-ITEMS =====<<\n")
    fx = cs.parse(text, "made_up")
    assert fx["mode"] == "citation" and fx["result"] == "(Alder 2001)\n(Quill 1999)"
    assert fx["citation-items"] == [[{"id": "ITEM-1"}]]
    assert fx["input"] == [{"title": "Leaf curl", "id": "csl-suite-item-0"}]   # (a reference with no id gets one)
    assert cs.parse(text.replace('[[{"id"', '[[{id'), "x")["broken"].startswith("its CITATION-ITEMS isn't JSON")


def test_pandocs_html_in_the_suites_form():
    assert cs.suite_form('<span class="citation" data-cites="a">(<em>Leaf <em>Betula</em> curl</em> &amp; '
                         '<strong>3</strong>)</span>') == '(<i>Leaf <span style="font-style:normal;">Betula</span> curl</i> &#38; <b>3</b>)'
    assert cs.suite_form('<span class="smallcaps">Alder <span class="nodecoration">v.</span> Quill</span>') == \
        '<span style="font-variant:small-caps;">Alder <span style="font-variant:normal;">v.</span> Quill</span>'
    assert cs.suite_form('<a href="https://doi.org/10.5555/x">https://doi.org/10.5555/x</a> <u>u</u> x<sup>2</sup>') == \
        'https://doi.org/10.5555/x <span style="text-decoration:underline;">u</span> x<sup>2</sup>'
    assert cs.suite_form('<span class="nodecoration">plain</span>') == "plain"
    # (the reference list's layout and the suite's character references don't count)
    assert cs.canonical('<div class="csl-entry">\n  A &#38; B&#160;C</div>') == cs.canonical('<div class="csl-entry">A &amp; B\u00a0C\n</div>')


def test_an_affix_as_pandoc_reads_it():
    got = cs.affix('see <i>also</i> "Leaf curl"')
    assert [x["t"] for x in got] == ["Str", "Space", "Emph", "Space", "Quoted"]
    assert [w.get("c") for w in cs.citation({"id": "a", "locator": "3", "label": "chapter"})["citationSuffix"]] == [",", None, "{chapter", None, "3}"]
    assert [w.get("c") for w in cs.citation({"id": "a", "locator": "23"})["citationSuffix"]] == [",", None, "{page", None, "23}"]
    assert [w.get("c") for w in cs.citation({"id": "a", "locator": "23"}, english=False)["citationSuffix"]] == [",", None, "23"]
    assert [w.get("c") for w in cs.citation({"id": "a", "locator": "23"}, typed=True)["citationSuffix"]] == [",", None, "p.", None, "23"]


def test_what_pandocs_route_cant_say_is_skipped():
    assert cs.not_applicable(made_up("madeup_BibSection")).startswith("BIBSECTION")
    fx = made_up("madeup_CitationItems")
    fx["citation-items"][0][0]["author-only"] = True
    assert cs.not_applicable(fx).startswith("author-only")
    fx = made_up("madeup_CitationsInNotes")
    fx["citations"][1][0]["properties"]["noteIndex"] = 1   # (two citations in footnote 1 of a note style)
    assert cs.not_applicable(fx).startswith("two citations in one footnote")


@pytest.mark.parametrize("name, plain, pipeline", [
    ("madeup_CitationItems", "pass", "pass"),          # (a prefix, a locator, an author suppressed)
    ("madeup_BibliographyMarkup", "pass", "pass"),     # (numbers in the margin, small capitals, an italic in an italic, &)
    ("madeup_CitationsInNotes", "pass", "pass"),       # (a note style: footnotes 1, 2 and 4, "Ibid.")
    ("madeup_Abbreviations", "pass", "pass"),          # (a journal's short name from the fixture's list)
    ("madeup_WrongResult", "fail", "fail"),            # (a RESULT that is wrong on purpose)
    ("madeup_BibSection", "skip", "skip"),             # (a list filtered by field)
    ("madeup_DoiStoredAsAddress", "pass", "fail"),     # (refprep gives the style the bare DOI: printed once)
])
def test_the_adapter_on_made_up_fixtures(name, plain, pipeline):
    fx = made_up(name)
    got = cs.run(fx), cs.run(fx, pipeline=True)
    assert (got[0]["status"], got[1]["status"]) == (plain, pipeline), got
    assert cs.pipeline_differs({"plain": got[0], "pipeline": got[1]}) == (name == "madeup_DoiStoredAsAddress")
    # (and no stand-in of the citation filter's printed: the whole output, a skipped fixture's built anyway)
    out = got[1]["output"] if got[1]["status"] != "skip" else cs.pipeline_output_anyway(fx)
    assert out and not any(s in out for s in cs.STAND_INS)


def test_the_made_up_fixtures_are_all_here():
    names = {os.path.splitext(os.path.basename(p))[0] for p in glob.glob(os.path.join(cs.MADE_UP, "*.txt"))}
    assert names == {"madeup_CitationItems", "madeup_BibliographyMarkup", "madeup_CitationsInNotes", "madeup_Abbreviations",
                     "madeup_WrongResult", "madeup_BibSection", "madeup_DoiStoredAsAddress"}


def test_the_baseline_names_fixtures_only():
    with open(cs.BASELINE, encoding="utf-8") as fh:
        data = json.load(fh)
    assert set(data) == {"about", "suite", "pandoc", "counts", "citeproc_known_failures", "citeproc_corrected", "plain", "pipeline"}
    for name, v in data["plain"].items():
        assert v == "pass" or (set(v) == {"result", "cause"} and v["result"] in ("fail", "skip")), name
    for name, v in data["pipeline"].items():
        assert set(v) == {"plain", "pipeline", "reason"}, name


# The suite, from the cache -----------------------------------------------------------------------------

@functools.lru_cache(maxsize=None)
def suite_run():
    paths = FETCH.suite_fixtures()
    if not paths:
        pytest.skip("the CSL processor suite isn't in the cache (python tools/fetch_csl_suite.py)")
    baseline = cs.read_baseline()
    if (baseline.get("suite") or {}).get("commit") != FETCH.PINS["suite"]["commit"]:
        pytest.fail(f"the baseline is for another copy of the suite ({(baseline.get('suite') or {}).get('commit')}, the cache "
                    f"holds {FETCH.PINS['suite']['commit']}): python tests/csl_suite.py --write, then review its diff")
    return cs.run_all(paths), baseline


def changed(what: str, lines: list) -> str:
    return (f"{len(lines)} {what} differ from tests/data/csl_suite_baseline.json (python tests/csl_suite.py --show NAME "
            f"shows one; --write pins this run once each is understood):\n  " + "\n  ".join(lines))


@pytest.mark.slow
def test_each_fixture_prints_as_pinned():
    results, baseline = suite_run()
    lines = cs.differences(results, baseline)["plain"]
    note = f" (pandoc {cs.pandoc_version()} here, {baseline.get('pandoc')} in the baseline)" if lines else ""
    assert not lines, changed("fixtures' results", lines) + note


@pytest.mark.slow
def test_prose_prints_differently_only_where_pinned():
    """Where prose's pipeline (refprep.for_style, the style patches, the citation filters) prints a fixture
    otherwise than plain citeproc: exactly the fixtures the baseline lists, each with its reason."""
    results, baseline = suite_run()
    lines = cs.differences(results, baseline)["pipeline"]
    assert not lines, changed("fixtures through prose's pipeline", lines)


@pytest.mark.slow
def test_no_stand_in_prints_for_any_fixture():
    """The last line of defence, over the whole suite: prose's pipeline never prints the citation
    filter's stand-ins (PROSECITEDELIMX, PROSECITESFX…) or its classes, in any fixture's whole output,
    the fixtures the adapter skips included (their documents built as far as it can; test_citeforms.py:
    the same over every shipped style and the made-up corpus)."""
    import concurrent.futures
    results, _ = suite_run()
    by_name = {cs.load(p)["name"]: p for p in FETCH.suite_fixtures()}
    skipped = [by_name[n] for n, r in results.items() if r["pipeline"]["status"] == "skip"]
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(16, os.cpu_count() or 2)) as pool:
        extra = dict(zip(skipped, pool.map(lambda p: cs.pipeline_output_anyway(cs.load(p)), skipped)))
    outputs = {n: r["pipeline"]["output"] for n, r in results.items()}
    outputs.update({cs.load(p)["name"]: out for p, out in extra.items() if out})
    assert sum(1 for o in outputs.values() if o) >= 800
    bad = sorted(n for n, o in outputs.items() if o and any(s in o for s in cs.STAND_INS))
    assert not bad, f"{len(bad)} fixtures print a stand-in through prose's pipeline: " + ", ".join(bad)
