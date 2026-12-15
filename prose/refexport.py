"""References ▸ Export References: the references a document cites, as a file anyone's reference
manager imports (Matthew, 18 Nov 2026: reviewers should be able to see and have the references even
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


def clean(items: list) -> list[dict]:
    """The references as they go out: prose's own notes on them (keys starting "_", such as where in
    Zotero one came from) left out."""
    return [{k: v for k, v in r.items() if not str(k).startswith("_")} for r in items or [] if isinstance(r, dict)]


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
    organisation's name, kept whole (in braces for BibTeX, so it isn't taken for a family name)."""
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
    out = []
    for a in names:
        if a.get("literal"):
            out.append("{" + _tex(a["literal"]) + "}")
        else:
            out.append(_tex(_name(a, True)))
    return " and ".join(n for n in out if n)


def _bib_key(r: dict, n: int) -> str:
    key = re.sub(r"[\s,{}()\"#%'=\\~]", "", str(r.get("id") or ""))
    return key or f"ref{n}"


def bibtex_entry(r: dict, n: int = 1) -> str:
    kind = BIB_TYPES.get(r.get("type", ""), "misc")
    genre = str(r.get("genre") or "").lower()
    if r.get("type") == "thesis":
        kind = "mastersthesis" if "master" in genre or "msc" in genre else "phdthesis"
    fields: list[tuple[str, str]] = []

    def add(k: str, v, raw: bool = False) -> None:
        text = str(v if v is not None else "").strip()
        if text:
            fields.append((k, text if raw else _tex(text)))
    if r.get("author"):
        fields.append(("author", _bib_names(r["author"])))
    if r.get("editor"):
        fields.append(("editor", _bib_names(r["editor"])))
    if r.get("title"):
        fields.append(("title", "{" + _tex(r["title"]) + "}"))   # (as it is: double braces)
    container = r.get("container-title")
    publisher = r.get("publisher")
    if kind == "article" and not container and publisher:
        container, publisher = publisher, None   # (a preprint: bioRxiv as where it's published)
    if container and kind in ("incollection", "inproceedings"):
        fields.append(("booktitle", "{" + _tex(container) + "}"))   # (a book's title as it is, as the title's)
    elif container:
        add("journal", container)
    parts = _date_parts(r)
    if parts:
        add("year", parts[0], raw=True)
        if len(parts) > 1 and str(parts[1]).isdigit() and 1 <= int(parts[1]) <= 12:
            fields.append(("month", MONTHS[int(parts[1]) - 1]))   # (BibTeX's month names, unbraced)
    add("volume", r.get("volume"))
    add("number", r.get("issue") or (r.get("number") if kind == "techreport" else None))
    first, last = _pages(r.get("page"))
    add("pages", f"{first}--{last}" if last else first)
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
    add("doi", r.get("DOI"), raw=True)
    add("pmid", r.get("PMID"), raw=True)
    add("pmcid", r.get("PMCID"), raw=True)
    add("url", r.get("URL"), raw=True)
    add("abstract", r.get("abstract"))
    add("keywords", r.get("keyword"))
    add("language", r.get("language"))
    add("note", r.get("note"))
    body = ",\n".join(f"  {k} = {v}" if k == "month" else f"  {k} = {{{v}}}" for k, v in fields)
    return f"@{kind}{{{_bib_key(r, n)},\n{body}\n}}\n"


def to_bibtex(items: list) -> str:
    return "\n".join(bibtex_entry(r, i + 1) for i, r in enumerate(clean(items)))


# 3. RIS (Research Information Systems: "TY  - JOUR" ... "ER  - ", one tag a line)

RIS_TYPES = {
    "article-journal": "JOUR", "article": "JOUR", "review": "JOUR", "article-magazine": "MGZN", "article-newspaper": "NEWS",
    "book": "BOOK", "chapter": "CHAP", "paper-conference": "CPAPER", "thesis": "THES", "report": "RPRT",
    "webpage": "ELEC", "post": "ELEC", "post-weblog": "BLOG", "dataset": "DATA", "patent": "PAT", "software": "COMP",
    "manuscript": "UNPB", "entry-encyclopedia": "ENCYC", "entry-dictionary": "DICT", "speech": "CONF", "motion_picture": "VIDEO",
}


def ris_entry(r: dict) -> str:
    lines: list[tuple[str, str]] = [("TY", RIS_TYPES.get(r.get("type", ""), "GEN"))]

    def add(tag: str, v) -> None:
        text = re.sub(r"\s+", " ", _plain(v))
        if text:
            lines.append((tag, text))
    if r.get("id"):
        add("ID", r["id"])
    for a in r.get("author") or []:
        add("AU", _name(a, False))
    for a in r.get("editor") or []:
        add("ED", _name(a, False))
    add("TI", r.get("title"))
    preprint = r.get("type") == "article" and not r.get("container-title") and r.get("publisher")
    add("T2", r.get("container-title") or (r.get("publisher") if preprint else None))   # (a preprint: bioRxiv, as BibTeX's journal)
    add("J2", r.get("container-title-short") or r.get("journalAbbreviation"))
    parts = _date_parts(r)
    if parts:
        add("PY", parts[0])
        if len(parts) > 1 and str(parts[1]).isdigit():   # (YYYY/MM/DD/: the day left empty if it isn't known)
            day = f"{int(parts[2]):02d}" if len(parts) > 2 and str(parts[2]).isdigit() else ""
            add("DA", f"{parts[0]}/{int(parts[1]):02d}/{day}/")
    add("VL", r.get("volume"))
    add("IS", r.get("issue"))
    first, last = _pages(r.get("page"))
    add("SP", first)
    add("EP", last)
    add("PB", None if preprint else r.get("publisher"))
    add("CY", r.get("publisher-place"))
    add("ET", r.get("edition"))
    add("SN", r.get("ISSN") or r.get("ISBN"))
    add("DO", r.get("DOI"))
    add("AN", r.get("PMID"))
    add("UR", r.get("URL"))
    add("AB", r.get("abstract"))
    for kw in re.split(r"[;,]\s*", str(r.get("keyword") or "")):
        add("KW", kw)
    add("LA", r.get("language"))
    add("N1", r.get("note"))
    lines.append(("ER", ""))
    return "".join(f"{tag}  - {value}\r\n" for tag, value in lines)


def to_ris(items: list) -> str:
    return "\r\n".join(ris_entry(r) for r in clean(items))


# 4. Writing the file

def to_csljson(items: list) -> str:
    return json.dumps(clean(items), indent=2, ensure_ascii=False) + "\n"


def render(items: list, fmt: str) -> str:
    if fmt == "ris":
        return to_ris(items)
    if fmt == "json":
        return to_csljson(items)
    return to_bibtex(items)


def write(items: list, fmt: str, path: str) -> int:
    """The references written to path (in place, never half written); how many."""
    text = render(items, fmt)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="") as fh:
        fh.write(text)
    os.replace(tmp, path)
    return len(clean(items))
