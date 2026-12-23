"""Reference lists printed exactly: each record of a corpus, formatted with its document's style as
prose formats it (pandoc_io.bibliography_html: the corrected style and the prepared copy of the
record), must print the line the corpus expects, character for character.

A corpus is a JSON file:

    {"style": "biorxiv_house",          (the journal whose reference style prints these; per entry too)
     "journalNames": "full",            (optional, per entry too: "full" or "abbreviated", the document's
                                         choice; else the style's default, refprep.journal_names)
     "entries": [
        {"case": "what this checks",
         "csl": {…a CSL JSON record…}   (or "bibtex": "@article{…}": read as BibTeX comes in, bibtexin)
         "expected": "Alder, A. Title. _Journal_ *12*, 1–9 (2020)."}]}

"expected" is the printed line without its number: _…_ around italics, *…* around bold, ~…~ around a
subscript and ^…^ around a superscript (each a switch, so a word set upright inside an italic title
reads "_Leaf curl in _Betula_ leaves_"), and the text as printed (curly quotes, en dashes). An entry
may say more about itself in other fields ("status": whether its record has been checked).

The corpus here (tests/data/reference_corpus) is made up, in the shapes of real references that once
printed wrongly. Real ones, checked by hand against the published papers, are kept out of the public
tree: set PROSE_REFERENCE_CORPUS to a corpus file or a folder of them (several: separated as in PATH),
or keep them beside the checkout in ../labapp/docs/reference-corpus/*.json; without them that test is
skipped."""
import glob
import html
import json
import os
import re
import subprocess

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUBLIC = os.path.join(ROOT, "tests", "data", "reference_corpus")


def private_corpora() -> list[str]:
    named = os.environ.get("PROSE_REFERENCE_CORPUS")
    places = [p for p in (named or "").split(os.pathsep) if p]
    if not named:
        beside = [os.path.dirname(ROOT)]
        try:   # (a worktree: beside the main checkout)
            common = subprocess.run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=ROOT,
                                    capture_output=True, text=True, check=True).stdout.strip()
            beside.append(os.path.dirname(os.path.dirname(common)))
        except (OSError, subprocess.CalledProcessError):
            pass
        places = [os.path.join(b, "labapp", "docs", "reference-corpus") for b in beside]
    out = []
    for place in places:
        if os.path.isdir(place):
            out += sorted(glob.glob(os.path.join(place, "*.json")))
        elif os.path.isfile(place):
            out.append(place)
    return list(dict.fromkeys(out))


def plain(fragment: str) -> str:
    """An entry's HTML as one line of text, italics as _…_ and bold as *…*."""
    s = re.sub(r'<div class="csl-left-margin">.*?</div>', "", fragment, flags=re.S)
    s = re.sub(r'<span style="font-style:normal;">(.*?)</span>', r"_\1_", s, flags=re.S)
    s = re.sub(r'<span style="font-weight:normal;">(.*?)</span>', r"*\1*", s, flags=re.S)
    s = re.sub(r"</?(?:i|em)>", "_", s)
    s = re.sub(r"</?(?:b|strong)>", "*", s)
    s = re.sub(r"</?sub>", "~", s)
    s = re.sub(r"</?sup>", "^", s)
    s = re.sub(r"<[^>]+>", "", s)
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def load(path: str) -> list[dict]:
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    entries = data["entries"] if isinstance(data, dict) else data
    style = data.get("style") if isinstance(data, dict) else None
    names = data.get("journalNames") if isinstance(data, dict) else None
    out = []
    for n, e in enumerate(entries, 1):
        out.append({**e, "style": e.get("style") or style or "biorxiv_house", "journalNames": e.get("journalNames") or names,
                    "where": f"{os.path.basename(path)} #{n}"})
    return out


def printed(entries: list[dict]) -> dict:
    """{where: the printed line} for the entries, each style's in one run."""
    from prose import bibtexin, journals, pandoc_io, refprep
    got = {}
    for style, choice in sorted({(e["style"], e.get("journalNames") or "") for e in entries}):
        refs, ids = [], {}
        for e in (e for e in entries if e["style"] == style and (e.get("journalNames") or "") == choice):
            if "bibtex" in e:
                items = bibtexin.read(e["bibtex"])
                assert len(items) == 1, f"{e['where']}: one BibTeX entry, not {len(items)}"
                item = items[0]
            else:
                item = dict(e["csl"])
            item["id"] = f"c{len(refs) + 1}"
            ids[item["id"]] = e["where"]
            refs.append(item)
        names = refprep.journal_names({"journalNames": choice or None}, journals.journal(style))
        for entry in pandoc_io.bibliography_html(list(ids), refs, journals.journal(style)["csl"], names):
            got[ids[entry["id"]]] = plain(entry["html"])
    return got


def check(entries: list[dict]) -> None:
    got = printed(entries)
    wrong = [f"{e['where']} ({e.get('case', '')})\n  expected: {e['expected']}\n  printed:  {got.get(e['where'])}"
             for e in entries if got.get(e["where"]) != e["expected"]]
    assert not wrong, f"{len(wrong)} of {len(entries)} print differently:\n" + "\n".join(wrong)


def test_the_corpus_prints_as_expected():
    entries = [e for path in sorted(glob.glob(os.path.join(PUBLIC, "*.json"))) for e in load(path)]
    assert len(entries) >= 20
    check(entries)


def test_the_private_corpus_prints_as_expected():
    paths = private_corpora()
    if not paths:
        pytest.skip("no private reference corpus (set PROSE_REFERENCE_CORPUS, or keep labapp beside the checkout)")
    check([e for path in paths for e in load(path)])


def test_the_plain_form():
    frag = ('<div class="csl-left-margin">3. </div><div class="csl-right-inline">Alder, A. <em>Leaf curl in '
            '<span style="font-style:normal;">Betula</span> leaves</em> <strong>12</strong>, 1–9 (2020).</div>')
    assert plain(frag) == "Alder, A. _Leaf curl in _Betula_ leaves_ *12*, 1–9 (2020)."
    assert plain("CO<sub>2</sub> and <sup>13</sup>C") == "CO~2~ and ^13^C"
