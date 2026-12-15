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
