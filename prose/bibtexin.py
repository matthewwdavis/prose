r"""BibTeX in: Paperpile's link, the .bib files in References ▸ Sources, and a LaTeX project's .bib files,
as CSL JSON, with every title kept exactly as the file has it.

Read with labapp's own reader (references/exchange.from_bibtex), not pandoc's: pandoc's BibTeX reader
sentence-cases every word of an English title that isn't in braces, so a place, a person's or a genus'
name came in lower case ("first report from california"); it also turned the opening quote of
'{ABC}-1' into a closing one and "von Neumann" into "Neumann, J. von".

What prose adds to labapp's reader (which writes maths as text, "$\sim$100 Mb" as "~100 Mb", and
reads "and others" as {"literal": "others"}, printed "et al.", since 21 Dec 2026; and keeps the record of a
DOI an app found, its "archive-doi-found" field, as an import takes it: labapp doifound.imported, so a
file's "confirmed" confirms nothing here, since 22 Dec 2026; and, since 23 Dec 2026, a hold a check of the
paper's PDF or the publisher's page found, its "archive-evidence-held" field: labapp evidencehold.imported,
which only ever holds):
  - @misc is read as "article", which a style prints as "Preprint at …". Here a @misc is a preprint only
    when it says so (an arXiv eprint, a preprint server); one that looks like software (a version, a
    Zenodo DOI, a CRAN, Bioconductor, GitHub, GitLab or PyPI address, "R package version" in its note)
    is "software", and any other is "document" (what pandoc's reader made of it: its title and year).
    @manual and @techreport that look like software are "software" too.
"""
from __future__ import annotations

import re

from ._labapp.references import exchange
from . import refprep

READER = 4   # (Paperpile's cached items made by an older reader are read again from the saved text; 3: a DOI an
#              app found keeps its record, labapp's "archive-doi-found" field: doifound; 4: a hold a check of
#              the PDF or the page found, its "archive-evidence-held" field: evidencehold, audit rules 11)

_KIND = re.compile(r"@\s*([A-Za-z]+)\s*[{(]\s*([^,\s]+)\s*,")


def _kinds(text: str) -> dict:
    """Each entry's key and its BibTeX entry type (lower case), as the file writes them."""
    out: dict = {}
    for m in _KIND.finditer(text or ""):
        kind = m.group(1).lower()
        if kind not in ("comment", "preamble", "string"):
            out.setdefault(m.group(2).strip(), kind)
    return out


# An identifier's hyphen as prose's LaTeX package writes it (refexport.BIB_TYPESET_HYPHEN, so BibTeX
# doesn't make it a range's dash), and TeX's other ways of writing character 45: a hyphen again
_HYPHEN_45 = re.compile(r"\\symbol\s*\{\s*45\s*\}|\{\\char\s*45\}|\\char\s*45(?![0-9])")


def read(text: str) -> list[dict]:
    """The entries of BibTeX text as CSL items ("id": each entry's key), titles as written."""
    items = exchange.from_bibtex(_HYPHEN_45.sub("-", text or ""))
    kinds = _kinds(text)
    for item in items:
        kind = kinds.get(item.get("id"), "")
        if kind in ("misc", "manual", "techreport", "report", "online", "electronic", "www") and refprep.looks_like_software(item, strict=kind != "misc"):
            item["type"] = "software"
        elif kind == "misc" and item.get("type") == "article" and not refprep.is_preprint(item):
            item["type"] = "document"
    return items
