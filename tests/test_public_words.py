"""prose's tree is public: its examples, test data and self-test data use made-up or neutral subjects
(birch, alder, leaf curl, Escherichia coli K-12 …), never names from the author's own research. The
colour themes' names (Crops: Pistachio, Walnut) and the italics list's species are the exceptions."""
import os
import re
import subprocess

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRIVATE = re.compile(r"pistachio|pistacia|bushy.?top|leaf mass|\bucb|pbts|juglans|walnut", re.I)
SKIP = {
    "prose/ui/js/editor.js",                 # (built from editor/src, which is checked)
    "editor/src/italics.js",                 # (the species italicised: a list of real names)
    "prose/templates/pnas/jabbrv-ltwa-en.ldf",   # (the journal word list's own entries)
    "tests/test_public_words.py",
}
THEME = re.compile(r"theme|Crops|_t\(\"(pistachio|walnut)\"", re.I)   # (a colour theme's name)


def tracked():
    try:
        out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True).stdout
    except (OSError, subprocess.CalledProcessError):
        pytest.skip("not a git checkout")
    return [p for p in out.decode().split("\0") if p and p not in SKIP]


def test_no_private_research_names_in_the_public_tree():
    found = []
    for rel in tracked():
        try:
            with open(os.path.join(ROOT, rel), encoding="utf-8") as fh:
                lines = fh.read().splitlines()
        except (UnicodeDecodeError, OSError):   # (pictures, fonts, compressed lists)
            continue
        for n, line in enumerate(lines, 1):
            if PRIVATE.search(line) and not THEME.search(line):
                found.append(f"{rel}:{n}: {line.strip()[:120]}")
    assert not found, "names from the author's research in public files:\n" + "\n".join(found)


# The author's own name, his lab, colleagues, places and research, and his computer's paths: none in
# examples, fixtures, comments or developer notes. What may stay, at most this many lines a file: the
# credit (licence, citation files, the README's How to cite and their test), the maintainer listed on
# the journal files (tools/convert_journals.py), the self-test's letterhead scenes (his choice,
# 2026-12-15: "keep my name"), the sample document's author, and the journal snapshot (made from
# labapp's journal files, whose notes are labapp's to clean).
PERSONAL = {
    "the author's name": (re.compile(r"\bmatthew\b(?!wdavis)|mwdavis|\bDavis et al\b", re.I), {
        ".zenodo.json": 1, "CITATION.cff": 1, "prose/data/CITATION.cff": 1, "LICENSE": 1, "LICENSE-docs": 2, "README.md": 1,
        "tests/test_citation.py": 2, "tools/convert_journals.py": 1, "editor/src/selftest.js": 4,
        "prose/samples/welcome.md": 1, "prose/samples/welcome.json": 1, "tests/test_sample.py": 1}),
    "the author's ORCID iD": (re.compile(r"0009-0004-8933-349X"), {
        ".zenodo.json": 1, "CITATION.cff": 1, "prose/data/CITATION.cff": 1, "tests/test_citation.py": 2}),
    "a real address": (re.compile(r"one shields avenue|\b95616\b", re.I), {"editor/src/selftest.js": 1}),
    "colleagues' names": (re.compile(r"\bgiulia\b|\bortiz\b|chaehee|yinxin|franklin'?s data", re.I), {}),
    "his department and lab": (re.compile(r"department of plant sciences, (uc|university of california,?) davis|monroe|"
                                          r"the lab's bioRxiv|\b(his|matthew's) (draft|figures|library|mac)\b", re.I),
                               # (the in-house bioRxiv template's id before 2026-12-15: in the rename's tests only)
                               {"tests/test_journal_rename.py": 1}),
    "places and cultivars from his research": (re.compile(r"zelora|golden hills|lost hills|fresno|orchard at davis|"
                                                          r"davis orchard|central valley", re.I), {}),
    "his manuscript's words": (re.compile(r"etiolat|\bstamler\b|\bsavory\b|\briely\b|recurrent shoot elongation|"
                                          r"contested for over a decade|nuclei were typed", re.I), {}),
    "his computer's paths and name": (re.compile(r"/Users/davismw|~/Projects/|GM-Davis", re.I), {}),
}


def test_no_personal_mentions_in_the_public_tree():
    found = []
    for rel in tracked():
        if rel.startswith("prose/_labapp/"):    # (labapp's own copy: cleaned in labapp)
            continue
        try:
            with open(os.path.join(ROOT, rel), encoding="utf-8") as fh:
                lines = fh.read().splitlines()
        except (UnicodeDecodeError, OSError):
            continue
        for what, (pattern, allowed) in PERSONAL.items():
            hits = [f"{rel}:{n}: {line.strip()[:120]}" for n, line in enumerate(lines, 1) if pattern.search(line)]
            if len(hits) > allowed.get(rel, 0):
                found.append(f"{what} ({len(hits)} lines, {allowed.get(rel, 0)} allowed):\n  " + "\n  ".join(hits))
    assert not found, "personal mentions in public files:\n" + "\n".join(found)
