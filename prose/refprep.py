"""What a reference style reads: each reference as the document stores it, with known faults in the record
kept out of the printed list. Applied to the copy written for pandoc's citeproc (the pages, PDF, Word,
LaTeX with a CSL style, the References pane), never to the document's own records, which stay exactly
as they are, so a check can still find and report the fault.

    for_style(items, csl, names) copies of the items, corrected for the style in the file csl; names:
                                 "full" (journals' full names) or "abbreviated" (journal_names(settings))
    journal_names(settings, j)   a document's choice of journal names, or its style's default
    looks_like_software(item)    a version, a Zenodo DOI, or a CRAN, Bioconductor, GitHub, GitLab or
                                 PyPI address (also used when BibTeX comes in: bibtexin.py)
    is_preprint(item)            an arXiv eprint, a preprint server's name or DOI

The corrections (prose's notes of 21 Dec 2026, on a co-author's list of errors in a reference list):
  1. Journal names. A short journal name with no capital letter in it is a publisher's code, not an
     abbreviation (Crossref's "aos" for The Annals of Statistics, "cels" for Cell Systems): it is
     ignored, and the NLM Catalog's abbreviation (labapp's journalabbr) used instead (none found: the
     journal's name). A style that prints abbreviations one way (STYLE_FORMS) gets them all that way,
     whichever form the record holds them in ("Nat Methods", "Nat. Methods", or the abbreviation as the
     journal's title), and the NLM's for a journal article with no short name: Nature's "Nat. Methods",
     "Proc. Natl Acad. Sci. USA" (_abbreviate: the record's own, then the NLM's by ISSN, title and the
     title's variants; never an undotted or half-written one), one form for each journal in a list
     (journal_shorts); a journal with no abbreviation known prints its full name, and the audit says
     so (unabbreviated). In other styles only a junk short name is replaced.
  2. Authors. A list cut short (BibTeX's "and others", read as {"literal": "others"}, "Others" in any
     capitals, or "et al." typed as a name) prints "et al." (decided 21 Dec 2026: the list is
     incomplete and says so; the audit asks for the missing names, "author-others"). Never left out.
  3. Software. A record that looks like software (looks_like_software) but is typed as a preprint
     ("article", which a style prints as "Preprint at"), as nothing, or as a report, is printed as
     software, with its version ("R package version 2.1.0" in its note is a version too, as is a "v" in
     front of it) and its repository (GitHub, CRAN, Zenodo …: from its address) when the record has none.
  4. Article numbers. A journal article with no pages and an article number prints the number where
     the pages go, exactly as stored: its hyphen is not a page range's ("e00123-16" printed "e00123–16").
     A page value is a range only when both its sides are page-like and the record has no article
     number equal to it (is_range: "12.7.1-12.7.20" and "201-209.e5" are ranges, "e00123-16" in the
     pages is an identifier and prints as stored); the exports write it the same way (refexport).
  6. Software in Nature's form (STYLE_FORMS "nature"): a repository (GitHub, CRAN, Zenodo …) in italics
     where a journal's name goes, as Nature prints code; any other publisher (an organisation: "R
     Foundation for Statistical Computing") in brackets with the place and year, as for a book.
  7. A protocols.io protocol typed as a preprint ("article", which a style prints "Preprint at"), or as
     nothing, prints as an item of a repository: "Title. protocols.io https://doi.org/10.17504/… (2025).",
     the form Nature gives data and code (the audit reports the type: "protocol-typed-preprint").
  5. Journal names in full (a document's choice: settings.journalNames, "full" by default for prose's
     own house styles, the style's own form for a journal's): no short names, so a style's "short"
     form prints the full name exactly as stored ("eLife", "Proceedings of the National Academy of
     Sciences"). A record whose full name is an abbreviation ("Nat. Methods") gets the name the list
     itself gives the same journal, when it gives exactly one (labapp verify.full_journal_names);
     else it prints as stored, never a guess, and the audit reports it ("journal-full-missing").
  8. DOIs. A DOI stored as an address or with a label ("https://doi.org/10.…", "doi:10.…", "DOI: 10.…")
     or with a full stop after it reaches the style bare (bare_doi), so it prints once and as itself
     ("https://doi.org/10.…" in Nature's list, not "https://doi.org/https://doi.org/10.…"); the exports
     write it the same way (refexport), and the audit offers to store it bare.
  9. A registry's markup (rich_text). A text that prints (title, journal, series, publisher …) holding a
     registry's tags (Crossref's JATS "<jats:italic>", a publisher's "<em>", "<scp>", MathML) reaches the
     style in citeproc's own markup (<i>, <b>, <sub>, <sup>, small capitals as a span), so it prints
     as italics and the rest, never as tags; any other tag (MathML's, JATS's named content) goes and
     its text stays, once (an alttext, a formula's TeX given beside its MathML, never doubles it), the
     spaces collapsed. The audit compares the same text (labapp verify._registry_title) and notes a
     stored title whose markup differs from the registry's ("form-only", "italics or other markup").
  10. Names. A name's switches (comma-suffix, static-ordering, parse-names: true/false or a number)
     reach the style as they are ("John Doe, Jr."); a number in a name's text part (NAME_TEXT, where
     citeproc refuses one) becomes its text.
"""
from __future__ import annotations

import copy
import gzip
import os
import re
import threading
import urllib.parse

from ._labapp.references import format as _fmt
from ._labapp.references import ids as _idmod
from ._labapp.references import journalabbr
from ._labapp.references import verify as _verify

# The abbreviation form of a style, by its CSL id (the same for every copy of the style: prose's own,
# a re-download, a journal of your own made with it). "nature": a full stop after a shortened word
# ("Nat." for Nature), none after a contraction ("Natl" for National) or a whole word ("Methods"),
# "USA" and "UK" closed up, as Nature's own reference lists print them. Styles not listed keep the
# abbreviation each record has (only a junk one is replaced, by the NLM's).
STYLE_FORMS = {"http://www.zotero.org/styles/nature": "nature"}

SOFTWARE_HOSTS = {"github.com": "GitHub", "gitlab.com": "GitLab", "bitbucket.org": "Bitbucket", "codeberg.org": "Codeberg",
                  "cran.r-project.org": "CRAN", "bioconductor.org": "Bioconductor", "pypi.org": "PyPI"}
REPOSITORY_DOIS = {"10.5281/zenodo.": "Zenodo", "10.6084/m9.figshare.": "figshare"}
_RETYPE = {"", "article", "document", "manuscript", "webpage", "post", "report"}
_NOTE_VERSION = re.compile(r"(?i)\b(?:R|Python|Bioconductor)?\s*package\s+version\s+(\S+?)\.?$|^\s*version\s+(\S+?)\.?\s*$")
_NOT_SOFTWARE = re.compile(r"(?i)\bdata(?: ?sets?)?\b|\bpreprint\b|\bposter\b|\bpresentation\b|\bslides\b|\bthesis\b|\bdissertation\b")
_PACKAGE_NOTE = re.compile(r"(?i)\bpackage\s+version\b")
NAMES = ("full", "abbreviated")
HOUSE_KINDS = ("house", "thesis", "letter", "general")   # (prose's own styles: full journal names unless chosen otherwise)
_PREPRINT_WORDS = re.compile(r"(?i)\b(preprint|arxiv|biorxiv|medrxiv|chemrxiv|research square|ssrn|osf preprints)\b")
_PREPRINT_DOIS = ("10.1101/", "10.48550/", "10.21203/", "10.64898/", "10.2139/ssrn")
REPOSITORIES = {"github", "gitlab", "bitbucket", "codeberg", "sourceforge", "cran", "bioconductor", "pypi", "conda-forge", "bioconda",
                "zenodo", "figshare", "software heritage", "docker hub", "npm", "dryad", "osf"}
PROTOCOL_DOI = "10.17504/"   # (protocols.io)


def _host(url: str) -> str:
    try:
        host = urllib.parse.urlsplit(str(url or "").strip()).hostname or ""
    except ValueError:
        return ""
    return re.sub(r"^www\.", "", host.lower())


def _repository(item: dict) -> str | None:
    """The repository a software record's address or DOI names: GitHub, CRAN, Zenodo …"""
    doi = _idmod.ascii_lower(item.get("DOI"))   # (a DOI's ASCII letters only: never a lookalike folded in)
    for prefix, name in REPOSITORY_DOIS.items():
        if doi.startswith(prefix):
            return name
    host = _host(item.get("URL"))
    for h, name in SOFTWARE_HOSTS.items():
        if host == h or host.endswith("." + h):
            return name
    return None


def _note_version(item: dict) -> str:
    m = _NOTE_VERSION.search(str(item.get("note") or "").strip())
    return (m.group(1) or m.group(2)) if m else ""


def is_preprint(item: dict) -> bool:
    """An arXiv eprint, or a record naming a preprint server (or with one's DOI)."""
    if str(item.get("number") or "").lower().startswith("arxiv:"):
        return True
    where = " ".join(str(item.get(k) or "") for k in ("container-title", "publisher", "genre", "note", "URL"))
    return bool(_PREPRINT_WORDS.search(where)) or _idmod.ascii_lower(item.get("DOI")).startswith(_PREPRINT_DOIS)


def looks_like_software(item: dict, strict: bool = False) -> bool:
    """A CRAN, Bioconductor, GitHub, GitLab or PyPI address, or "R package version …" in the note; or a
    Zenodo DOI (strict, for a record typed as a report: with a version). A version alone ("Version 2" in
    the note, a version field) is a document's revision as often as a program's: not enough. Never a
    record that calls itself data, a dataset, preprint, poster, presentation or thesis, or a preprint's
    (first review's minor: a Zenodo "Data for leaves" and a note "Version 2" were typed as software)."""
    words = " ".join(str(item.get(k) or "") for k in ("genre", "title", "note", "medium"))
    if _NOT_SOFTWARE.search(words) or is_preprint(item):
        return False
    if _repository(item) not in (None, "Zenodo", "figshare") or _PACKAGE_NOTE.search(str(item.get("note") or "")):
        return True
    zenodo = _idmod.ascii_lower(item.get("DOI")).startswith("10.5281/zenodo.")
    version = bool(str(item.get("version") or "").strip() or _note_version(item))
    return (zenodo and version) if strict else zenodo


def _version(item: dict) -> str:
    v = str(item.get("version") or "").strip() or _note_version(item)
    return re.sub(r"(?i)^(?:version\s*|v\.?\s*)(?=\d)", "", v).strip()


def _in_title(version: str, title: str) -> bool:
    if not version:
        return False
    if "." in version or len(version) > 2:
        return bool(re.search(rf"(?<![\d.]){re.escape(version)}(?![\d])", title))
    return bool(re.search(rf"(?i)\b(?:v\.?\s?|version\s){re.escape(version)}\b", title))


def _software(item: dict) -> None:
    t = item.get("type") or ""
    if t in _RETYPE and looks_like_software(item, strict=t == "report"):
        item["type"] = "software"
    if item.get("type") != "software":
        return
    v = _version(item)
    if v and not _in_title(v, str(item.get("title") or "")):
        item["version"] = v
    else:
        item.pop("version", None)
    publisher = str(item.get("publisher") or "").strip()
    repo = _repository(item)
    if repo and (not publisher or _host("https://" + publisher) in SOFTWARE_HOSTS or publisher.lower() == "zenodo.org"):
        item["publisher"] = repo


# 8. DOIs ------------------------------------------------------------------------------------------
_DOI_LEAD = re.compile(r"(?i)^(?:(?:https?://)?(?:www\.|dx\.)?doi\.org/|urn:doi:|doi\s*[:=]\s*|doi\s+(?=10\.))")
_DOI_URL = re.compile(r"(?i)^(?:https?://)?(?:www\.|dx\.)?doi\.org/")   # (a doi.org address: its path %-coded)


def bare_doi(doi) -> str:
    """The DOI itself, as stored but without what was written round it: an address or label before it
    ("https://doi.org/", "https://dx.doi.org/", "doi:", "DOI: "), spaces, and a full stop, comma or
    semicolon after it (a closing bracket only when it has no opening one); then labapp's ids.bare_doi,
    the form its writers give (capitals as stored). %-codes are read only in a doi.org address's path
    ("https://doi.org/10.5555/a%2Fb" is 10.5555/a/b); a DOI written bare or after "doi:" keeps its "%"
    as written (last check n2). A value that isn't a DOI once that's taken off is given back as it came
    (trimmed)."""
    text = str(doi or "").strip()
    d = _DOI_LEAD.sub("", text).strip()
    if "%" in d and _DOI_URL.match(text):
        d = urllib.parse.unquote(d)   # (an address's %2F …)
    while d and (d[-1] in ".,;" or (d[-1] == ")" and d.count("(") < d.count(")"))):
        d = d[:-1].rstrip()
    if not (d.startswith("10.") and "/" in d):
        return text
    # (labapp's ids.bare_doi reads %-codes in anything: a "%" still here is the DOI's own, kept as it is)
    return _idmod.bare_doi(d.replace("%", "%25"))


def doi_key(doi) -> str:
    """The one rule for "the same DOI", here and in the editor (citesearch.js doiKey, the same cases:
    tests/data/doi_cases.json): the DOI as bare_doi gives it, its ASCII letters in lower case
    (labapp ids.ascii_lower: a character outside ASCII is never folded into a plain one); "" for
    anything that isn't a DOI (text, not starting "10." with a "/" once what's round it is taken off).
    Two values are the same DOI when their keys are equal and not "" (same_doi)."""
    if not isinstance(doi, str):
        return ""
    bare = bare_doi(doi)
    return _idmod.ascii_lower(bare) if bare.startswith("10.") and "/" in bare else ""


def same_doi(a, b) -> bool:
    """Two values name the same DOI (doi_key): never two values that aren't DOIs."""
    k = doi_key(a)
    return bool(k) and k == doi_key(b)


def _doi(item: dict) -> None:
    if isinstance(item.get("DOI"), str):
        bare = bare_doi(item["DOI"])
        if bare:
            item["DOI"] = bare
        else:
            item.pop("DOI")


def _cut_short(n) -> bool:
    """An entry that only says the list goes on: labapp's one test (format.is_et_al: "others", "and
    others", "et al.", any capitals, whole or split with the given part in lower case; "Other" or
    "Ann Others" is a person)."""
    return _fmt.is_et_al(n)


# A registry's markup, as citeproc reads it (correction 9) ---------------------------------------------

# citeproc's own markup in a CSL JSON text, exactly as it reads it (any other tag prints as text, "<em>")
_CSL_TAGS = frozenset(("<i>", "</i>", "<b>", "</b>", "<sub>", "</sub>", "<sup>", "</sup>", "<sc>", "</sc>", "<u>", "</u>",
                       '<span class="nocase">', '<span class="nodecor">', '<span style="font-variant:small-caps;">', "</span>"))
_SMALL_CAPS = '<span style="font-variant:small-caps;">'
# A registry's tag (JATS, HTML), its name in lower case, as one of citeproc's: (opening, closing)
_AS_CSL = {name: tags for names, tags in (
    (("i", "em", "italic", "jats:italic"), ("<i>", "</i>")),
    (("b", "strong", "bold", "jats:bold"), ("<b>", "</b>")),
    (("sub", "inf", "jats:sub", "jats:inf"), ("<sub>", "</sub>")),
    (("sup", "jats:sup"), ("<sup>", "</sup>")),
    (("sc", "scp", "smallcaps", "jats:sc", "jats:scp"), (_SMALL_CAPS, "</span>")),
    (("u",), ("<u>", "</u>"))) for name in names}
_TAG = re.compile(r"<(/?)([A-Za-z][\w:.-]*)((?:\s[^<>]*?)?)(/?)>")
# (JATS's alternatives: a formula as TeX beside its MathML, or a picture of it: the MathML's text only)
_ALTERNATIVES = re.compile(r"<((?:jats:)?alternatives)\b[^>]*>(.*?)</\1>", re.S | re.I)
_TEX_OR_PICTURE = re.compile(r"<((?:jats:)?tex-math)\b[^>]*>.*?</\1>|<(?:jats:)?inline-graphic\b[^>]*>(?:\s*</(?:jats:)?inline-graphic>)?", re.S | re.I)
# (left out with their text: MathML's annotations, a formula's TeX written beside it)
_SILENT = ("annotation", "annotation-xml")
# The texts that print, that may hold a registry's markup (not identifiers, addresses, an abstract)
_NOT_MARKUP = frozenset(("id", "type", "DOI", "URL", "ISBN", "ISSN", "PMID", "PMCID", "citation-key", "language", "abstract"))


def rich_text(text: str) -> str:
    """A text with a registry's markup in citeproc's own (correction 9): unchanged when it has none
    but citeproc's."""
    if "<" not in text:
        return text
    tags = [m.group(0) for m in _TAG.finditer(text)]
    if not tags or all(t in _CSL_TAGS for t in tags):
        return text

    def one_alternative(m):
        inner = m.group(2)
        return _TEX_OR_PICTURE.sub("", inner) if re.search(r"<(?:mml:)?math\b", inner, re.I) else inner
    text = _ALTERNATIVES.sub(one_alternative, text)
    out, open_, silent, at = [], [], 0, 0   # (open_: [(name, its closing tag or "")])
    for m in _TAG.finditer(text):
        if not silent:
            out.append(text[at:m.start()])
        at = m.end()
        closing, name, attrs, void = m.group(1) == "/", m.group(2).lower(), m.group(3), m.group(4) == "/"
        if void:
            continue
        if name.split(":")[-1] in _SILENT:
            silent = max(0, silent + (-1 if closing else 1))
            continue
        if closing:
            for j in range(len(open_) - 1, -1, -1):
                if open_[j][0] == name:
                    if not silent:
                        out.extend(close for _, close in reversed(open_[j:]) if close)
                    del open_[j:]
                    break
            continue
        if name == "span":
            whole = m.group(0)
            tags = (whole, "</span>") if whole in _CSL_TAGS else \
                (_SMALL_CAPS, "</span>") if re.search(r"font-variant\s*:\s*small-caps", attrs, re.I) else ("", "")
        else:
            tags = _AS_CSL.get(name, ("", ""))
        open_.append((name, tags[1]))
        if not silent:
            out.append(tags[0])
    if not silent:
        out.append(text[at:])
    out.extend(close for _, close in reversed(open_) if close)
    return re.sub(r"\s+", " ", "".join(out)).strip()


def _markup(item: dict) -> None:
    for k, v in list(item.items()):
        if isinstance(v, str) and k not in _NOT_MARKUP and "<" in v:
            item[k] = rich_text(v)


# A name's text parts in CSL: text only (citeproc refuses a number there); its other parts (comma-suffix,
# static-ordering, parse-names: true/false or a number, "John Doe, Jr."; a manager's own) as they are
NAME_TEXT = ("family", "given", "literal", "suffix", "dropping-particle", "non-dropping-particle")


def printable_name(n) -> dict | None:
    """A name entry as it can be printed, whatever it holds: a name with text parts as it is; a number
    in a text part as its text; its other parts' true/false and numbers as they are (NAME_TEXT); an
    entry that isn't a name (a string, a number) as written, whole (an organisation's way); nothing
    (None, an empty entry, one with no text) left out. The audit names such an entry (labapp's
    name-unreadable, never settled); until it is fixed the list still prints, and one odd record never
    stops the whole list from printing."""
    if isinstance(n, dict):
        out = {}
        for k, v in n.items():
            if isinstance(v, str):
                out[k] = v
            elif k in NAME_TEXT and isinstance(v, (int, float)) and not isinstance(v, bool):
                out[k] = str(v)
            elif k not in NAME_TEXT and isinstance(v, (bool, int, float)):
                out[k] = v
        return out if any(isinstance(v, str) for v in out.values()) else None
    if isinstance(n, str):
        return {"literal": n} if n.strip() else None
    if isinstance(n, (int, float)) and not isinstance(n, bool):
        return {"literal": str(n)}
    return None


def _authors(item: dict) -> None:
    for role in _verify.NAME_VARIABLES:
        names = item.get(role)
        if names is None:
            continue
        if not isinstance(names, list):
            names = [names]   # (one name held on its own, not in a list)
        kept, cut = [], False
        for n in names:
            n = printable_name(n)
            if n is None:
                continue
            # (the list cut short, in any capitals, "others", "Others", "et al.": "et al.", once, at its end;
            # never a person, never dropped unsaid: the audit reports it, "author-others")
            if _cut_short(n):
                cut = True
                continue
            kept.append(n)
        if cut and kept:
            kept.append({"literal": "others"})
        if kept != item.get(role):
            if kept:
                item[role] = kept
            else:
                item.pop(role, None)


# 4. Page ranges and article numbers ---------------------------------------------------------------
# The one rule for every route (page_pieces: the list, the pages, Word, BibTeX for both .bib files,
# RIS). A style prints a hyphen in "page" as a range's en dash. A page value is a range only when it is
# one piece, a hyphen, and one piece, both page-like (digits, dotted digits, a letter or two in front,
# a letter suffix: "1201-1209", "1201-09", "S1-S10", "12.7.1-12.7.20", "201-209.e5"; or roman
# numerals, "i-ii"), the last page (written out in full: "1201-09" is 1201-1209) not before the first,
# the first without a leading zero unless both are plain numbers padded alike ("0123-0130"), an
# e-locator's "e" not left off the last ("e12-3" is an identifier), and the record has no article
# number equal to it. Anything else with a hyphen is an identifier ("e00123-16": its last page,
# e00116, would come before its first, and 00123 has a leading zero) and prints exactly as stored.
# A label before the pages ("pp. 12-19", "p. 4") is the style's to print, not the record's: left off.
# Pages joined by commas are judged one by one; an en dash, "--" or several hyphens are left to the
# style, as they were.

_PAGE_SIDE = re.compile(r"^([A-Za-z]{0,3})(\d+(?:\.\d+)*)(\.?[A-Za-z]{1,3}\d*)?$")
_ROMAN = re.compile(r"^(?=[ivxlcdm]+$)m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$", re.I)
_ELOCATOR = re.compile(r"^e\d{5,}-\d{2}$")   # (an ASM journal's article number: e00123-16, the year after)


def _roman(s: str) -> int:
    vals = {"i": 1, "v": 5, "x": 10, "l": 50, "c": 100, "d": 500, "m": 1000}
    s = s.lower()
    return sum(-vals[c] if i + 1 < len(s) and vals[c] < vals[s[i + 1]] else vals[c] for i, c in enumerate(s))


def is_range(part: str, article_number: str = "") -> bool:
    """Whether one stored page value with a single hyphen ("1201-1209", "12.7.1-12.7.20",
    "201-209.e5", "i-ii") is a range of pages, by the rule above; False for an identifier
    ("e00123-16") or anything not page-like."""
    s = str(part or "").strip()
    if s.count("-") != 1 or (article_number and s == str(article_number).strip()) or _ELOCATOR.match(s):
        return False
    a, b = (x.strip() for x in s.split("-"))
    if _ROMAN.match(a) and _ROMAN.match(b) and a and b:
        return _roman(b) >= _roman(a)
    ma, mb = _PAGE_SIDE.match(a), _PAGE_SIDE.match(b)
    if not (ma and mb):
        return False
    pa, na, sa = ma.groups()
    pb, nb, sb = mb.groups()
    if pb and pb.lower() != pa.lower():
        return False
    if pa.lower() == "e" and not pb:
        return False   # ("e12-3": an e-locator's "e" isn't left off a range's last page)
    first = na.split(".")
    if len(first[0]) > 1 and first[0].startswith("0"):
        # (a leading zero: an identifier's digits, not a page's; unless both are plain numbers padded
        # to the same width, "0123-0130")
        padded = not (pa or pb or sa or sb) and "." not in na + nb and len(na) == len(nb) and nb.startswith("0")
        return padded and int(nb) >= int(na)
    last = nb.split(".")
    if len(last) < len(first):   # (the last written short: "12.7.1-20", "1201-09")
        last = first[: len(first) - len(last)] + last
    if len(last) == len(first) and len(last[-1]) < len(first[-1]) and not pb:
        last[-1] = first[-1][: len(first[-1]) - len(last[-1])] + last[-1]
    if len(last) != len(first):
        return False
    return tuple(int(x) for x in last) >= tuple(int(x) for x in first)


_PAGE_LABEL = re.compile(r"(?i)^(?:pp?|pages?)(?:\.\s*|\s+)(?=[A-Za-z]{0,3}\d|[ivxlcdm]+(?:\s*[-–,]|$))")   # ("pp. ", never "P12-P20"'s P)


def page_pieces(page, article_number="") -> list[tuple[str, str]]:
    """The stored page value by the rule above, in pieces: ("range", "201-209.e5"), ("identifier",
    "e00123-16"), ("page", "R123" or "1–10": anything else, as stored) and ("sep", ", ") between
    pages joined by commas. A label before them ("pp.") is left off. Every route reads it from here."""
    text = _PAGE_LABEL.sub("", str(page or "").strip(), count=1).strip()
    if not text:
        return []
    number = str(article_number or "").strip()
    if number and text == number:
        return [("identifier" if "-" in text else "page", text)]
    out = []
    for piece in re.split(r"(\s*[,;&]\s*)", text):
        if not piece:
            continue
        if re.fullmatch(r"\s*[,;&]\s*", piece):
            out.append(("sep", piece))
        elif piece.count("-") == 1 and "\\-" not in piece:
            out.append(("range" if is_range(piece, number) else "identifier", piece))
        else:
            out.append(("page", piece))
    return out


def page_hyphens(page: str, article_number: str = "") -> str:
    """The page value as a style should read it (page_pieces): each identifier's hyphen escaped
    (citeproc's "\\-", printed as a hyphen); a range as stored; a label before them left off."""
    return "".join(t.replace("-", "\\-") if kind == "identifier" else t for kind, t in page_pieces(page, article_number))


def page_is_identifier(item: dict) -> bool:
    """A record whose stored page has an article number or other identifier with a hyphen in it,
    not a page range (page_pieces)."""
    item = item or {}
    return any(kind == "identifier" for kind, _ in page_pieces(item.get("page"), item.get("article-number")))


def _article_number(item: dict) -> None:
    number = str(item.get("article-number") or "").strip()
    page = str(item.get("page") or "").strip()
    if item.get("type") == "article-journal" and number and not page:
        page = item["page"] = number
    if page:
        item["page"] = page_hyphens(page, number)   # (citeproc's escape: a hyphen, not a range's dash)


def is_protocol(item: dict) -> bool:
    """A protocols.io protocol: its DOI, or protocols.io as where it appeared."""
    where = " ".join(str(item.get(k) or "") for k in ("container-title", "publisher", "URL")).lower()
    return _idmod.ascii_lower(item.get("DOI")).startswith(PROTOCOL_DOI) or "protocols.io" in where


def _protocol(item: dict) -> None:
    if item.get("type") in ("", None, "article", "document") and is_protocol(item):
        item["type"] = "webpage"
        if not str(item.get("container-title") or "").strip():
            item["container-title"] = "protocols.io"


def _repository_where(item: dict, form: str | None) -> None:
    """Nature's software: a repository's name where a journal's goes (in italics), an organisation's
    left as the publisher (in brackets, with the year)."""
    if form != "nature" or item.get("type") != "software":
        return
    publisher = str(item.get("publisher") or "").strip()
    if publisher and publisher.lower() in REPOSITORIES and not str(item.get("container-title") or "").strip():
        item["container-title"] = publisher
        item.pop("publisher", None)


# 1. Journal names ---------------------------------------------------------------------------------

_STOP = {"of", "the", "and", "for", "in", "on", "at", "to", "a", "an", "de", "der", "die", "das", "und", "la", "le", "les",
         "des", "et", "du", "di", "y", "e", "und", "fur", "für"}
_titles: dict | None = None
_lock = threading.Lock()


def _squash(s) -> str:
    return re.sub(r"[^0-9a-z]+", "", journalabbr.normal(s))


# Crossref's names of journals the NLM lists under another title (the Royal Society's journals: a
# series letter and a subtitle where the NLM has "Proceedings. Biological sciences"): the NLM's title
_NLM_ALIASES = {
    "proceedings of the royal society b biological sciences": "Proceedings. Biological sciences",
    "proceedings of the royal society a mathematical physical and engineering sciences": "Proceedings. Mathematical, physical, and engineering sciences",
    "philosophical transactions of the royal society b biological sciences":
        "Philosophical transactions of the Royal Society of London. Series B, Biological sciences",
    "philosophical transactions of the royal society a mathematical physical and engineering sciences":
        "Philosophical transactions. Series A, Mathematical, physical, and engineering sciences",
}
_COUNTRY_TAIL = re.compile(r"\s+(?:of\s+)?(?:the\s+)?(?:united states(?: of america)?|usa|united kingdom|uk)$")
_variants: dict | None = None


def _load_nlm() -> None:
    """The NLM list read once: each abbreviation's title, and the titles a journal is also known by
    (its title without "of the United States of America", each part of a title of several parts with
    three words or more: "Theoretical and applied genetics" of "TAG. Theoretical and applied genetics.
    Theoretische und angewandte Genetik"), kept only where one abbreviation has them."""
    global _titles, _variants
    with _lock:
        if _titles is not None:
            return
        got: dict = {}
        var: dict = {}
        try:
            with gzip.open(journalabbr.DATA, "rt", encoding="utf-8") as fh:
                for line in fh:
                    if line.startswith("#"):
                        continue
                    parts = line.rstrip("\n").split("\t") + ["", "", ""]
                    title, a, current = parts[0].strip('"'), parts[1], bool(parts[3].strip())
                    if not a:
                        continue
                    k = _squash(a)
                    if k not in got or (current and not got[k][1]):
                        got[k] = (title, current)
                    names = set()
                    n = journalabbr.normal(title)
                    bare = _COUNTRY_TAIL.sub("", n)
                    if bare != n:
                        names.add(bare)
                    pieces = [journalabbr.normal(x) for x in re.split(r"\.\s+", title)]
                    if len(pieces) > 1:
                        names.update(x for x in pieces if len([w for w in x.split() if w not in _STOP]) >= 3)
                    for v in names:
                        var.setdefault(v, set()).add((a, current))
        except OSError:
            pass
        _titles = got
        out = {}
        for v, cands in var.items():
            now = {a for a, cur in cands if cur} or {a for a, _cur in cands}
            if len(now) == 1:
                out[v] = now.pop()
        _variants = out


def _nlm_title(abbr: str) -> str | None:
    """The journal title the NLM's list gives an abbreviation (the journal still published first)."""
    _load_nlm()
    hit = _titles.get(_squash(abbr))
    return hit[0] if hit else None


def nlm_abbreviation(item: dict) -> str | None:
    """The NLM's abbreviation of a record's journal, in this order: by its ISSN; by its title; by its
    title before a colon ("G3" of "G3: Genes|Genomes|Genetics"); by a name Crossref gives a journal the
    NLM lists under another title (_NLM_ALIASES); by a name the NLM's title is also known by (without
    its country: "Proceedings of the National Academy of Sciences"; one part of a title of several:
    "Theoretical and applied genetics"). None when none of these finds one."""
    got = journalabbr.abbreviation(item)
    if got:
        return got
    title = re.sub(r"<[^>]+>", "", str(item.get("container-title") or "")).strip()
    if not title:
        return None
    head = re.split(r"\s*[:|]\s*", title)[0].strip()
    if head and head != title:
        got = journalabbr.lookup(head)
        if got:
            return got
    n = journalabbr.normal(title)
    if n in _NLM_ALIASES:
        return journalabbr.lookup(_NLM_ALIASES[n])
    _load_nlm()
    return _variants.get(n) or (_variants.get(journalabbr.normal(head)) if head else None)


def _words(title: str) -> list[str]:
    plain = re.sub(r"<[^>]+>", "", str(title or ""))
    return re.findall(r"[^\W_]+", plain)


def _contraction(t: str, w: str) -> bool:
    """t is w with letters left out of its middle ("natl" for "national"), not just its end."""
    if len(t) < 2 or t[0] != w[0] or t[-1] != w[-1] or w.startswith(t):
        return False
    it = iter(w)
    return all(c in it for c in t)


def _match(core: str, words: list[str], i: int):
    """(index, kind) of the title word core stands for, at i or after: "word" (the whole word),
    "short" (its start) or "contraction"; None if none does."""
    c = core.lower()
    for j in range(i, len(words)):
        w = words[j].lower()
        if c == w:
            return j, "word"
        if w in _STOP:
            continue
        if w.startswith(c):
            return j, "short"
        if _contraction(c, w):
            return j, "contraction"
    return None


def _form_abbreviation(abbr: str, title: str, form: str) -> str | None:
    """abbr (with or without full stops) written in form, each word matched in order to the journal's
    title; None when a word can't be matched (then nothing is changed)."""
    words = _words(title)
    if not words:
        return None
    out, i = [], 0   # (each word of the abbreviation: [what's before it, it, a full stop after it?, what's after])
    toks = abbr.replace(".", " ").split()
    for at, tok in enumerate(toks):
        rest = "".join(re.sub(r"[^A-Za-z]", "", t) for t in toks[at:])
        if i >= len(words) or _match(re.sub(r"[^\w]", "", tok) or tok, words, i) is None:
            # (a country's initials after the title's own words, "USA", "U S A", "UK": as the title
            # names it, or not at all, as Crossref names the Proceedings of the National Academy of
            # Sciences): closed up in Nature's form
            if rest.upper() in ("USA", "UK") and (len(toks) - at == 1 or all(len(re.sub(r"[^A-Za-z]", "", t)) == 1 for t in toks[at:])):
                out.append(["", rest.upper() if form == "nature" else ". ".join(rest.upper()), form != "nature", ""])
                break
        lead = re.match(r"^[(\[]*", tok).group(0)
        trail = re.search(r"[)\],;:]*$", tok).group(0)
        core = tok[len(lead):len(tok) - len(trail)]
        if not core:
            out.append([lead, "", False, trail])
            continue
        built, kind = "", "word"
        for part in re.split(r"([/\-–&+])", core):
            if not part or re.fullmatch(r"[/\-–&+]", part):
                built += part
                continue
            m = _match(part, words, i)
            if m is None:
                return None
            j, kind = m
            w = words[j]
            if kind == "word" and any(ch.isupper() for ch in w[1:]) and not any(ch.isupper() for ch in part[1:]):
                part = w   # (the journal's own capitals: eLife, GigaScience)
            built += part
            i = j + 1
        out.append([lead, built, kind == "short" or (kind == "contraction" and form != "nature"), trail])
    if form == "nature":   # ("U. S. A." as "USA", "U. K." as "UK")
        for country in ("USA", "UK"):
            n = len(country)
            for k in range(len(out) - n + 1):
                run = out[k:k + n]
                if [x[1] for x in run] == list(country) and all(not x[0] for x in run[1:]) and all(not x[3] for x in run[:-1]):
                    out[k:k + n] = [[run[0][0], country, False, run[-1][3]]]
                    break
    return " ".join(f"{lead}{core}{'.' if dot else ''}{trail}" for lead, core, dot, trail in out)


def _formed(abbr: str, item: dict, form: str) -> str | None:
    """abbr in the style's form, its words matched to the record's own journal title (when that isn't
    the abbreviation itself), else to the title the NLM gives it; None when neither fits."""
    title = str(item.get("container-title") or "").strip()
    candidates = []
    if title and _squash(title) != _squash(abbr):
        candidates.append(title)
    nlm_title = _nlm_title(abbr)
    if nlm_title:
        candidates.append(nlm_title)
    for full in candidates:
        got = _form_abbreviation(abbr, full, form)
        if got:
            return got
    return None


def _half_written(short: str) -> bool:
    """A short name that keeps a title's small words ("Journal of Exp. Bot."): written out in part,
    not an abbreviation, which leaves them out."""
    return any(w.lower() in _STOP - {"e", "y", "a"} for w in re.findall(r"[^\W\d_]+", short))


def _abbreviate(item: dict, form: str | None) -> tuple:
    """(what the style should print as the journal's short name, how it was found) for one record:
    (a string, "own" | "nlm"), (None, "none": no abbreviation known, the journal's name prints in
    full), or (..., "kept": the record's own left as it is). In a style with a form, in this order:
      1. the record's own short name, in the style's form (its words matched to the title), or as
         it is when it already has full stops or is one word; never one written out in part;
      2. the NLM's abbreviation (nlm_abbreviation: ISSN, title, the title's variants), in the
         style's form;
      3. none: the journal's full name (the audit says so: unabbreviated()).
    A style whose form isn't known: only a junk short name is replaced (by the NLM's as it is)."""
    if item.get("type") != "article-journal":
        return ..., "kept"
    title = str(item.get("container-title") or "").strip()
    short = str(item.get("container-title-short") or "").strip()
    junk = bool(short) and bool(re.search(r"[^\W\d_]", short)) and short == short.lower()
    if junk:
        short = ""
    if not short and not title and not item.get("ISSN"):
        return ..., "kept"
    if not form:
        if not junk:
            return ..., "kept"
        nlm = nlm_abbreviation(item)
        return (nlm, "nlm") if nlm else (None, "none")
    # 1. the record's own (with its own capitals, "PLoS ONE", not the NLM's "PLoS One")
    if short and not _half_written(short):
        got = _formed(short, item, form)
        if got:
            return got, "own"
        if "." in short or " " not in short:
            return short, "own"
    # 2. the NLM's
    nlm = nlm_abbreviation(item)
    if nlm:
        got = _formed(nlm, item, form)
        if got:
            return got, "nlm"
    # 3. none known
    return None, "none"


def journal_short(item: dict, form: str | None):
    """The short journal name the style should print for a journal article: a string, None (print the
    journal's name as it is: no short name), or ... (leave the record's own as it is)."""
    return _abbreviate(item, form)[0]


def _journal_key(item: dict) -> str:
    return journalabbr.normal(item.get("container-title") or "") or ("short " + journalabbr.normal(item.get("container-title-short") or ""))


def journal_shorts(items: list, form: str | None) -> list:
    """_abbreviate for each record of a list, one form for each journal: records of one journal
    (the same title) all print the form most of its records' own short names give, else the NLM's
    ("Proc. R. Soc. B" from one record's own short name, never "Proc. Biol. Sci." beside it)."""
    got = [_abbreviate(it, form) if isinstance(it, dict) else (..., "kept") for it in items]
    if not form:
        return got
    groups: dict = {}
    for i, it in enumerate(items):
        if isinstance(it, dict) and got[i][1] != "kept":
            groups.setdefault(_journal_key(it), []).append(i)
    for idx in groups.values():
        forms = [got[i] for i in idx if isinstance(got[i][0], str)]
        if len({f[0] for f in forms}) < 1 or (len({f[0] for f in forms}) == 1 and len(forms) == len(idx)):
            continue
        own = [f[0] for f in forms if f[1] == "own"]
        pool = own or [f[0] for f in forms]
        pick = max(dict.fromkeys(pool), key=pool.count)
        how = "own" if own else "nlm"
        for i in idx:
            got[i] = (pick, how)
    return got


def unabbreviated(items: list, csl: str | None, names: str | None) -> list:
    """The journal articles whose journal has no abbreviation known, printing in full among
    abbreviated names: [{"key", "journal"}] (a name of one word, "Genetics", is its own)."""
    if names == "full":
        return []
    form = STYLE_FORMS.get(style_id(csl))
    if not form:
        return []
    items = list(items or [])
    out = []
    for it, (_v, how) in zip(items, journal_shorts(items, form)):
        title = re.sub(r"<[^>]+>", "", str((it or {}).get("container-title") or "")).strip()
        if how == "none" and len([w for w in re.findall(r"[^\W_]+", title) if w.lower() not in _STOP]) > 1:
            out.append({"key": it.get("id"), "journal": title})
    return out


# --------------------------------------------------------------------------------------------------

_ids: dict = {}


def style_id(csl: str | None) -> str:
    """A CSL file's <id> ("http://www.zotero.org/styles/nature"), "" if it can't be read."""
    if not csl:
        return ""
    try:
        stamp = (os.path.getmtime(csl), os.path.getsize(csl))
    except OSError:
        return ""
    hit = _ids.get(csl)
    if hit and hit[0] == stamp:
        return hit[1]
    try:
        with open(csl, encoding="utf-8") as fh:
            head = fh.read(8192)
    except OSError:
        return ""
    m = re.search(r"<id>\s*([^<\s]+)\s*</id>", head)
    sid = m.group(1) if m else ""
    _ids[csl] = (stamp, sid)
    return sid


def journal_names(settings: dict | None, journal: dict | None = None) -> str:
    """A document's journal names: its own choice (settings["journalNames"]: "full" or "abbreviated"),
    else "full" for prose's own styles (house, thesis, letter, General) and
    "abbreviated" for a journal's (its style's own form)."""
    choice = (settings or {}).get("journalNames")
    if choice in NAMES:
        return choice
    j = journal or {}
    own = j.get("kind") in HOUSE_KINDS or j.get("key") == "general" or any(j.get(k) is True for k in ("house", "thesis", "letter"))
    return "full" if own else "abbreviated"


def _full_name(out: dict, full: str | None) -> None:
    """A copy printing its journal's full name: no short name, the list's full name for one stored
    as an abbreviation (full)."""
    out.pop("container-title-short", None)
    out.pop("journalAbbreviation", None)
    if full:
        out["container-title"] = full


_UNSET = object()


def prepare(item: dict, form: str | None = None, names: str | None = None, full: str | None = None, short=_UNSET) -> dict:
    """One reference as the style should read it (a copy; the item itself isn't changed). names
    "full": its journal's full name (full: the list's, for a name stored as an abbreviation); else
    short: its short journal name as journal_shorts gave it for the list (by itself when not given)."""
    out = copy.deepcopy(item)
    if not isinstance(out, dict):
        return out
    _markup(out)
    _doi(out)
    _authors(out)
    _software(out)
    _protocol(out)
    _article_number(out)
    _repository_where(out, form)
    if names == "full":
        _full_name(out, full)
        return out
    if short is _UNSET:
        short = journal_short(out, form)
    if short is not ...:
        out.pop("journalAbbreviation", None)   # (Zotero's name for the same field)
        if short is None:
            out.pop("container-title-short", None)
        else:
            out["container-title-short"] = short
    return out


def for_style(items: list, csl: str | None, names: str | None = None) -> list:
    """Copies of the items as the style in the file csl should read them; names "full": journals'
    full names (journal_names), else the style's own form, one form for each journal."""
    form = STYLE_FORMS.get(style_id(csl))
    items = list(items or [])
    if names == "full":
        full = _verify.full_journal_names(items)
        return [prepare(it, form, names, full.get(i)) for i, it in enumerate(items)]
    shorts = journal_shorts(items, form)
    return [prepare(it, form, names, None, shorts[i][0]) for i, it in enumerate(items)]
