"""Long words in the LaTeX package's BibTeX file given places to break.

The pages, the PDF and LaTeX's own text get theirs from filters/longwords.lua. A journal's BibTeX
style writes the reference list from references.bib itself, so a long word in a reference's title (an
accession, a file name, a gene list run together) ran off the page there. Here each such word in a
field other than the URL, DOI and the like gets \\allowbreak{} after its punctuation (_ . - / :) and
every ten characters in a run without any: places the line may break, invisible unless it does. The
file stays readable, and a journal's own style typesets it as before.
"""
from __future__ import annotations

import re

LONG = 22   # (characters: as filters/longwords.lua; no ordinary word is that long)
BREAK = r"\allowbreak{}"
RUN = 10
# (fields that aren't printed as text, or that the style prints as a URL, which breaks of itself;
# archive-doi-found: how a DOI an app found came, encoded, read back by a library, never printed)
SKIP = {"url", "doi", "eprint", "file", "urldate", "isbn", "issn", "pmid", "pmcid", "keywords", "abstract", "archive-doi-found"}
_FIELD = re.compile(r"(^|\n)(\s*)([A-Za-z_-]+)(\s*=\s*)\{", re.S)


def _breakable_word(word: str) -> str:
    """A word with BREAK after its punctuation and every RUN plain characters; a control sequence
    (\\_, \\textit) is copied whole, and only plain characters count towards its length."""
    plain = len(re.sub(r"\\[A-Za-z]+|\\.|[{}]", "x", word))
    if plain < LONG:
        return word
    out, run, i = [], 0, 0
    while i < len(word):
        ch = word[i]
        if ch == "\\":
            m = re.match(r"\\[A-Za-z]+|\\.", word[i:])
            cs = m.group(0) if m else ch
            out.append(cs)
            i += len(cs)
            if cs == r"\_":
                out.append(BREAK)
                run = 0
            continue
        out.append(ch)
        i += 1
        if ch in "{}":
            run = 0
            continue
        run += 1
        if ch in ".-/:" or run >= RUN:
            if i < len(word) and word[i] not in "}":
                out.append(BREAK)
            run = 0
    return "".join(out)


def _breakable_text(text: str) -> str:
    return re.sub(r"[^\s]+", lambda m: _breakable_word(m.group(0)), text)


def breakable_bib(bib: str) -> str:
    """A BibTeX file with its long words breakable (see above)."""
    out, at = [], 0
    for m in _FIELD.finditer(bib):
        if m.start() < at:
            continue
        # (the field's value: to its matching brace)
        depth, j = 1, m.end()
        while j < len(bib) and depth:
            depth += {"{": 1, "}": -1}.get(bib[j], 0)
            j += 1
        value = bib[m.end():j - 1]
        out.append(bib[at:m.end()])
        out.append(value if m.group(3).lower() in SKIP else _breakable_text(value))
        out.append("}")
        at = j
    out.append(bib[at:])
    return "".join(out)
