"""References ▸ Export References: the references a document cites, as a file anyone's reference
manager imports (18 Nov 2026: reviewers should be able to see and have the references even
when they're not in their own Zotero or Paperpile).

The references themselves are already in the document (references.json in the .pwf: citations.py),
as CSL JSON; this writes them out for others:

  BibTeX    .bib   Zotero, Paperpile, Mendeley, JabRef, LaTeX
  RIS       .ris   EndNote, Zotero, Mendeley, Papers and most others
  CSL JSON  .json  Zotero, and the tools that format citations with CSL (citeproc), losslessly

BibTeX and RIS are written here rather than by pandoc: pandoc's BibTeX puts titles into title case
("Helianthus Annuus") and leaves out PubMed IDs, and it doesn't write RIS. Titles are kept exactly as
they are, in double braces, so a manager or a style that changes case leaves them alone.
"""
from __future__ import annotations

import html
import json
import os
import re

FORMATS = {
    "bib": ("BibTeX", "bib"),
    "ris": ("RIS", "ris"),
    "json": ("CSL JSON", "json"),
}

MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]


def clean(items: list, found: bool = False) -> list[dict]:
    """The references as they go out: prose's own notes on them (keys starting "_", such as where in
    Zotero one came from) left out. found: but the record of how a DOI an app found came (labapp
    doifound), as it leaves the app (doifound.outside: a confirmation as "confirmed": true, never who or
    when), so a library that imports the file knows the DOI wasn't given with the paper (merge check M2
    of 22 Dec 2026): Export References, Add to Zotero and the LaTeX package's references.bib (a
    co-author may import that into their library: cross-app check of 22 Dec 2026, S4; BibTeX and biber
    ignore a field they don't know, and longwords leaves it whole). A hold a check of the paper's PDF or
    the publisher's page found (labapp evidencehold, audit rules 11) goes out with it the same way, as it
    is (evidencehold.outside: only the hold's own keys, never who or when), so the library or document
    that takes the file in holds the mark too."""
    from ._labapp.references import doifound, evidencehold
    out = []
    for r in items or []:
        if not isinstance(r, dict):
            continue
        rec = doifound.outside(r).get(doifound.DOI_FOUND) if found and doifound.DOI_FOUND in r else None
        held = evidencehold.outside(r).get(evidencehold.KEY) if found and evidencehold.KEY in r else None
        c = {k: v for k, v in r.items() if not str(k).startswith("_")}
        if rec:
            c[doifound.DOI_FOUND] = rec
        if held:
            c[evidencehold.KEY] = held
        out.append(c)
    return out


def found_field(r: dict) -> str:
    """The record of how the reference's DOI came, encoded as an export carries it (labapp doifound:
    BibTeX's "archive-doi-found", RIS's C8 line, CSL JSON's custom "archive-doi-found"), or ""."""
    from ._labapp.references import doifound
    rec = r.get(doifound.DOI_FOUND)
    return doifound.encode(rec) if isinstance(rec, dict) and rec else ""


def held_field(r: dict) -> str:
    """The holds a check of the PDF or the page found, encoded as an export carries them (labapp
    evidencehold: BibTeX's "archive-evidence-held", RIS's C8 line, CSL JSON's custom
    "archive-evidence-held"), or ""."""
    from ._labapp.references import doifound, evidencehold
    rec = r.get(evidencehold.KEY)
    return doifound.encode(rec) if isinstance(rec, dict) and rec else ""


# 1. Pieces shared by both

def _date_parts(r: dict) -> list:
    issued = r.get("issued")
    if isinstance(issued, dict):
        parts = issued.get("date-parts")
        if parts and isinstance(parts, list) and parts[0]:
            return [p for p in parts[0] if p not in (None, "")]
        lit = str(issued.get("literal") or issued.get("raw") or "")
        m = re.search(r"\b(1[5-9]\d\d|20\d\d)\b", lit)
        if m:
            return [int(m.group(1))]
    return []


def _pages(page) -> tuple[str, str]:
    """A page range ("737-738", "1–10", "e1002") as its first and last pages."""
    text = str(page or "").strip()
    m = re.match(r"^\s*([^\s\-–—]+)\s*[-–—]+\s*([^\s\-–—]+)\s*$", text)
    return (m.group(1), m.group(2)) if m else (text, "")


def _plain(text) -> str:
    """CSL's rich text (<i>Betula</i>, <sup>2+</sup>, a nocase span) as plain text."""
    return html.unescape(re.sub(r"<[^>]+>", "", str(text or ""))).strip()


def _name(n: dict, bibtex: bool) -> str:
    """A name as "Family, Given" (particles kept: "van der Berg, Anke"; "Smith, Jr., John"), or an
    organisation's name, kept whole (in braces for BibTeX, so it isn't taken for a family name). An
    entry that isn't a name is written as it is held (refprep.printable_name), never dropped."""
    from . import refprep
    n = refprep.printable_name(n) or {}
    if n.get("literal"):
        return f"{{{n['literal']}}}" if bibtex else str(n["literal"])
    family = " ".join(p for p in (n.get("non-dropping-particle"), n.get("family")) if p)
    given = " ".join(p for p in (n.get("given"), n.get("dropping-particle")) if p)
    if n.get("suffix") and bibtex:
        return ", ".join(p for p in (family, n["suffix"], given) if p)
    if n.get("suffix"):
        return ", ".join(p for p in (family, given, n["suffix"]) if p)
    return ", ".join(p for p in (family, given) if p)


# 2. BibTeX

BIB_TYPES = {
    "article-journal": "article", "article": "article", "article-magazine": "article", "article-newspaper": "article",
    "review": "article", "book": "book", "chapter": "incollection", "paper-conference": "inproceedings",
    "report": "techreport", "manuscript": "unpublished",
}

_TEX = {"\\": r"\textbackslash{}", "{": r"\{", "}": r"\}", "&": r"\&", "%": r"\%", "$": r"\$", "#": r"\#",
        "_": r"\_", "~": r"\textasciitilde{}", "^": r"\textasciicircum{}"}
_TAGS = {"i": r"\textit{", "em": r"\emph{", "b": r"\textbf{", "strong": r"\textbf{", "sup": r"\textsuperscript{", "sub": r"\textsubscript{"}


def _tex(text) -> str:
    """Text for a BibTeX field: LaTeX's special characters escaped, CSL's rich text as LaTeX (italic,
    bold, super- and subscripts; a "nocase" span kept as it is, in braces), other characters as
    they are (UTF-8)."""
    out, depth = [], []
    for tok in re.split(r"(<[^>]+>)", str(text or "")):
        m = re.match(r"^<\s*(/)?\s*([a-zA-Z]+)([^>]*)>$", tok)
        if m:
            closing, tag = bool(m.group(1)), m.group(2).lower()
            if not closing:
                opener = _TAGS.get(tag) or ("{" if tag == "span" and "nocase" in m.group(3) else "")
                depth.append(opener)
                out.append(opener)
            elif depth:
                out.append("}" if depth.pop() else "")
            continue
        out.append("".join(_TEX.get(c, c) for c in html.unescape(tok)))
    out.extend("}" for o in depth if o)
    return "".join(out).strip()


def _bib_names(names: list) -> str:
    """Names for BibTeX's author or editor field: "Family, Given and ..." (an organisation's name in
    braces, whole)."""
    from ._labapp.references.format import is_et_al as is_others
    out, cut = [], False
    from . import refprep
    for a in names if isinstance(names, list) else [names]:
        a = refprep.printable_name(a)   # (an entry that isn't a name: as held, never dropped)
        if a is None:
            continue
        if is_others(a):
            cut = True   # (the list cut short, however and wherever it is written: BibTeX's own "and others", last)
        elif a.get("literal"):
            out.append("{" + _tex(a["literal"]) + "}")
        else:
            out.append(_tex(_name(a, True)))
    out = [n for n in out if n]
    if cut and out:
        out.append("others")   # (a list that is only the word: no names, so no field; the audit asks for them)
    return " and ".join(out)


def _bib_key(r: dict, n: int) -> str:
    key = re.sub(r"[\s,{}()\"#%'=\\~]", "", str(r.get("id") or ""))
    return key or f"ref{n}"


# An identifier's hyphen in BibTeX's pages (refprep.page_pieces decides which hyphens are an
# identifier's). Every BibTeX style's n.dashify turns "-" into "--", an en dash, braces or not:
#   - the LaTeX package's references.bib, which is typeset, writes \symbol{45}, which prints "-";
#   - Export References' .bib, an interchange file for reference managers (Zotero, Paperpile, pandoc
#     read \symbol{45} as nothing or as letters), writes the plain "-" (BibTeX run on that file prints
#     an en dash there: the guide says so). prose's own reader takes \symbol{45} back as "-" (bibtexin).
BIB_TYPESET_HYPHEN = r"\symbol{45}"


def _bib_pages(r: dict, latex: bool = False) -> str:
    """BibTeX's pages, by refprep.page_pieces (the rule every route uses): a range as first--last; an
    article number or other identifier with a hyphen ("e00123-16") as one piece, its hyphen kept
    (latex: written BIB_TYPESET_HYPHEN); the article number where the pages go when there are none;
    pages joined by commas each by itself."""
    from . import refprep
    page = str(r.get("page") or "").strip()
    number = str(r.get("article-number") or "").strip()
    if not page and number:
        page = number
    out = []
    for kind, text in refprep.page_pieces(page, number):
        if kind == "range":
            first, last = text.split("-")
            out.append(f"{_tex(first.strip())}--{_tex(last.strip())}")
        elif kind == "identifier":
            out.append(_tex(text).replace("-", BIB_TYPESET_HYPHEN) if latex else _tex(text))
        elif kind == "sep":
            out.append(text)
        else:
            first, last = _pages(text)   # (an en dash or "--" as stored: BibTeX's own "--")
            out.append(f"{_tex(first)}--{_tex(last)}" if last else _tex(first))
    return "".join(out)


def bibtex_entry(r: dict, n: int = 1, latex: bool = False, names: str | None = None) -> str:
    """One record as a BibTeX entry. The journal: names "abbreviated", its short name in journal and
    the full name in fjournal (the convention of MathSciNet's BibTeX, which styles ignore); otherwise
    the full name in journal and the short one in shortjournal (biblatex's field)."""
    from . import refprep
    kind = BIB_TYPES.get(r.get("type", ""), "misc")
    genre = str(r.get("genre") or "").lower()
    if r.get("type") == "thesis":
        kind = "mastersthesis" if "master" in genre or "msc" in genre else "phdthesis"
    fields: list[tuple[str, str]] = []

    def add(k: str, v, raw: bool = False) -> None:
        text = str(v if v is not None else "").strip()
        if text:
            fields.append((k, text if raw else _tex(text)))
    for role in ("author", "editor"):
        people = _bib_names(r.get(role) or [])
        if people:
            fields.append((role, people))
    if r.get("title"):
        fields.append(("title", "{" + _tex(r["title"]) + "}"))   # (as it is: double braces)
    container = r.get("container-title")
    publisher = r.get("publisher")
    if kind == "article" and not container and publisher:
        container, publisher = publisher, None   # (a preprint: bioRxiv as where it's published)
    if container and kind in ("incollection", "inproceedings"):
        fields.append(("booktitle", "{" + _tex(container) + "}"))   # (a book's title as it is, as the title's)
    elif container:
        short = r.get("container-title-short") or r.get("journalAbbreviation")
        other = kind == "article" and short and _plain(short) != _plain(container)
        if other and names == "abbreviated":
            add("journal", short)
            add("fjournal", container)
        else:
            add("journal", container)
            if other:
                add("shortjournal", short)   # (biblatex's field; BibTeX's styles read journal only)
    parts = _date_parts(r)
    if parts:
        add("year", parts[0], raw=True)
        if len(parts) > 1 and str(parts[1]).isdigit() and 1 <= int(parts[1]) <= 12:
            fields.append(("month", MONTHS[int(parts[1]) - 1]))   # (BibTeX's month names, unbraced)
    add("volume", r.get("volume"))
    add("number", r.get("issue") or (r.get("number") if kind == "techreport" else None))
    pages = _bib_pages(r, latex)
    if pages:
        fields.append(("pages", pages))
    if kind in ("phdthesis", "mastersthesis"):
        add("school", publisher)
    elif kind == "techreport":
        add("institution", publisher)
    else:
        add("publisher", publisher)
    add("address", r.get("publisher-place"))
    add("edition", r.get("edition"))
    add("isbn", r.get("ISBN"))
    add("issn", r.get("ISSN"))
    add("doi", refprep.bare_doi(r.get("DOI")), raw=True)   # (the DOI itself, however it was stored: refprep 8)
    add("pmid", r.get("PMID"), raw=True)
    add("pmcid", r.get("PMCID"), raw=True)
    add("url", r.get("URL"), raw=True)
    add("abstract", r.get("abstract"))
    add("keywords", r.get("keyword"))
    add("language", r.get("language"))
    add("note", r.get("note"))
    add("archive-doi-found", found_field(r), raw=True)   # (how a DOI an app found came: clean(found=True))
    add("archive-evidence-held", held_field(r), raw=True)   # (a hold from the PDF or the page: clean(found=True))
    body = ",\n".join(f"  {k} = {v}" if k == "month" else f"  {k} = {{{v}}}" for k, v in fields)
    return f"@{kind}{{{_bib_key(r, n)},\n{body}\n}}\n"


def to_bibtex(items: list, latex: bool = False, names: str | None = None) -> str:
    bib = "\n".join(bibtex_entry(r, i + 1, latex, names) for i, r in enumerate(clean(items, found=True)))
    return re.sub(r" and \{others\}(?=\}|,)", " and others", bib)   # (a list cut short: BibTeX's own et al.)


def journal_forms(items: list, csl: str | None = None, names: str | None = None) -> list[dict]:
    """Copies of the records whose journal articles hold their journal's two names as the document
    prints them: container-title the full name (the list's own, for one stored as an abbreviation:
    refprep, full names), container-title-short the abbreviation in the form of the document's style
    (csl; refprep.journal_shorts, one form for each journal; none when none is known)."""
    from . import refprep
    recs = clean(items, found=True)   # (the writers decide whether the found DOI's record goes: to_bibtex)
    form = refprep.STYLE_FORMS.get(refprep.style_id(csl))   # (None: the style's own, as its pages print it)
    full = refprep._verify.full_journal_names(recs)
    shorts = refprep.journal_shorts(recs, form)
    out = []
    for i, r in enumerate(recs):
        c = dict(r)
        if c.get("type") == "article-journal":
            if full.get(i):
                c["container-title"] = full[i]
            c.pop("journalAbbreviation", None)
            if isinstance(shorts[i][0], str):
                c["container-title-short"] = shorts[i][0]
            elif shorts[i][0] is None:
                c.pop("container-title-short", None)
        out.append(c)
    return out


def for_latex(items: list, csl: str | None = None, names: str | None = None) -> str:
    """The LaTeX package's references.bib: each record with prose's corrections for printing
    (refprep, as the pages and the Word file get them: a list cut short ends "and others", BibTeX's
    own "et al."; software typed as software; an article number where the pages go, its hyphen one
    no BibTeX style makes a range of), the journal's name as the document chose (names "full" or
    "abbreviated": refprep.journal_names) in journal, the other in shortjournal or fjournal
    (journal_forms), and its title exactly as stored, in double braces, so the journal's BibTeX style
    doesn't change its capitals ("Arabidopsis thaliana" in italics stays so: pandoc's writer made it
    "\\emph{{Arabidopsis} Thaliana}")."""
    from . import refprep
    form = refprep.STYLE_FORMS.get(refprep.style_id(csl))
    out = []
    for c in journal_forms(items, csl, names):
        short = c.get("container-title-short")
        c = refprep.prepare(c, form, None, None, short if short else None)
        if isinstance(c.get("page"), str):
            c["page"] = c["page"].replace("\\-", "-")   # (citeproc's escape: _bib_pages writes BibTeX's own)
        out.append(c)
    return to_bibtex(out, latex=True, names=names)


# 3. RIS (Research Information Systems: "TY  - JOUR" ... "ER  - ", one tag a line)

RIS_TYPES = {
    "article-journal": "JOUR", "article": "JOUR", "review": "JOUR", "article-magazine": "MGZN", "article-newspaper": "NEWS",
    "book": "BOOK", "chapter": "CHAP", "paper-conference": "CPAPER", "thesis": "THES", "report": "RPRT",
    "webpage": "ELEC", "post": "ELEC", "post-weblog": "BLOG", "dataset": "DATA", "patent": "PAT", "software": "COMP",
    "manuscript": "UNPB", "entry-encyclopedia": "ENCYC", "entry-dictionary": "DICT", "speech": "CONF", "motion_picture": "VIDEO",
}


def ris_entry(r: dict) -> str:
    from . import refprep
    lines: list[tuple[str, str]] = [("TY", RIS_TYPES.get(r.get("type", ""), "GEN"))]

    def add(tag: str, v) -> None:
        text = re.sub(r"\s+", " ", _plain(v))
        if text:
            lines.append((tag, text))
    from ._labapp.references import exchange
    from ._labapp.references.format import is_et_al as is_others
    if r.get("id"):
        add("ID", r["id"])
    cut = []   # (a list cut short: its names, and one note line, as labapp's RIS writes it: no author "others")
    for role, tag in (("author", "AU"), ("editor", "ED")):
        people = r.get(role)
        for a in people if isinstance(people, list) else ([people] if people else []):
            if is_others(a):
                cut.append(role)
            elif refprep.printable_name(a):   # (an entry that isn't a name: as held, never dropped)
                add(tag, _name(a, False))
    add("TI", r.get("title"))
    preprint = r.get("type") == "article" and not r.get("container-title") and r.get("publisher")
    add("T2", r.get("container-title") or (r.get("publisher") if preprint else None))   # (a preprint: bioRxiv, as BibTeX's journal)
    j2 = r.get("container-title-short") or r.get("journalAbbreviation")
    add("J2", j2 if _plain(j2) != _plain(r.get("container-title")) else None)
    parts = _date_parts(r)
    if parts:
        add("PY", parts[0])
        if len(parts) > 1 and str(parts[1]).isdigit():   # (YYYY/MM/DD/: the day left empty if it isn't known)
            day = f"{int(parts[2]):02d}" if len(parts) > 2 and str(parts[2]).isdigit() else ""
            add("DA", f"{parts[0]}/{int(parts[1]):02d}/{day}/")
    add("VL", r.get("volume"))
    add("IS", r.get("issue"))
    number = str(r.get("article-number") or "").strip()
    pieces = refprep.page_pieces(str(r.get("page") or "").strip() or number, number)
    if len(pieces) == 1 and pieces[0][0] in ("range", "page"):
        first, last = _pages(pieces[0][1])
        add("SP", first)
        add("EP", last)
    else:   # (an article number with a hyphen, or several pieces: one value, as stored)
        add("SP", "".join(text for _, text in pieces))
    add("PB", None if preprint else r.get("publisher"))
    add("CY", r.get("publisher-place"))
    add("ET", r.get("edition"))
    add("SN", r.get("ISSN") or r.get("ISBN"))
    add("DO", refprep.bare_doi(r.get("DOI")))
    add("AN", r.get("PMID"))
    add("UR", r.get("URL"))
    add("AB", r.get("abstract"))
    for kw in re.split(r"[;,]\s*", str(r.get("keyword") or "")):
        add("KW", kw)
    add("LA", r.get("language"))
    add("N1", r.get("note"))
    for role in dict.fromkeys(cut):
        add("N1", exchange.RIS_CUT_SHORT[role])
    if found_field(r):   # (how a DOI an app found came, as labapp's RIS writes it)
        lines.append(("C8", f"archive-doi-found {found_field(r)}"))
    if held_field(r):   # (a hold from the PDF or the page, as labapp's RIS writes it)
        lines.append(("C8", f"archive-evidence-held {held_field(r)}"))
    lines.append(("ER", ""))
    return "".join(f"{tag}  - {value}\r\n" for tag, value in lines)


def to_ris(items: list) -> str:
    return "\r\n".join(ris_entry(r) for r in clean(items, found=True))


# 4. Writing the file

def to_csljson(items: list) -> str:
    """The records as stored, each DOI as the DOI itself (refprep 8: "https://doi.org/…" or "doi:…"
    in the field would be printed twice by whatever reads the file)."""
    from . import refprep
    from ._labapp.references import doifound, evidencehold
    out = clean(items, found=True)
    for r in out:
        if isinstance(r.get("DOI"), str) and refprep.bare_doi(r["DOI"]) != r["DOI"]:
            r["DOI"] = refprep.bare_doi(r["DOI"])
    # (how a DOI an app found came, as labapp's CSL JSON writes it: under the item's "custom", the one
    # place the CSL schema allows it; cross-app check of 22 Dec 2026, minor b)
    out = [evidencehold.json_out(doifound.json_out(r)) for r in out]   # (and a hold from the PDF or the page, beside it)
    return json.dumps(out, indent=2, ensure_ascii=False) + "\n"


def render(items: list, fmt: str, csl: str | None = None, names: str | None = None) -> str:
    """The file's text. CSL JSON: the document's own records, as stored (lossless; both journal
    names where they have both). BibTeX and RIS: each journal's two names as the document prints
    them (journal_forms: csl, the document's style; names, its choice), the chosen one in BibTeX's
    journal and the other beside it; RIS keeps both (T2 and J2)."""
    if fmt == "json":
        return to_csljson(items)
    if csl is not None or names is not None:
        items = journal_forms(items, csl, names)
    if fmt == "ris":
        return to_ris(items)
    return to_bibtex(items, names=names)


def write(items: list, fmt: str, path: str, csl: str | None = None, names: str | None = None) -> int:
    """The references written to path (in place, never half written); how many."""
    text = render(items, fmt, csl, names)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="") as fh:
        fh.write(text)
    os.replace(tmp, path)
    return len(clean(items))
