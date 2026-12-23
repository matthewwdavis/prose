"""Paperpile's citations in a Word file from Google Docs, made into prose's own citations.

In Google Docs, Paperpile keeps each citation as ordinary text, "(Smith et al. 2020; Jones 2019)",
linked to paperpile.com/c/<document>/<paper>+<paper>: one short code per paper, in the order the
text names them. Its reference list is ordinary text linked to paperpile.com/b/<document>/<paper>.
A code belongs to the Google document the citation was made in (one copied from another document
keeps that one's codes), so a paper can have several codes. To prose, all of it is just text.

So each paper is looked up in your libraries (Paperpile's BibTeX link and .bib files): by its entry
in the document's reference list when it has one (its DOI or title; the only way for a numbered
citation, "disease1,5,6", whose text says nothing about the paper), else by its first authors and
year, or by its title for one cited by title (a web page), and the linked text becomes a citation
of those references. A citation is converted only when every paper in it is found, and
only when it is nothing but names and years (words like "e.g." would be lost). A paper matching
several entries (two Lindqvist et al. 2015 papers) waits for you to choose; one matching none stays
as the text it was. Reference-list entries for papers now cited properly go (prose makes the list),
except one a citation left as text still cites.
"""
from __future__ import annotations

import re
import unicodedata

from ._labapp.references import preprintrule

CITE = re.compile(r"^https?://paperpile\.com/c/([^/?#]+)/([^?#/]+)/?$")
BIB = re.compile(r"^https?://paperpile\.com/b/([^/?#]+)/([^?#/]+)/?$")
COMMENT_MARKERS = ("comment-start", "comment-end")
INLINES = {"Str", "Emph", "Underline", "Strong", "Strikeout", "Superscript", "Subscript", "SmallCaps", "Quoted", "Cite",
           "Code", "Space", "SoftBreak", "LineBreak", "Math", "RawInline", "Link", "Image", "Note", "Span"}
LABEL = re.compile(r"^(?P<names>[^\d;]+?),?\s+(?P<year>(?:1[5-9]|20)\d\d)(?P<letter>[a-z])?$")


def _ascii(s: str) -> str:
    return unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", _ascii(s).lower()).strip()


def _text(inlines, accepted: bool = False, link_ends: dict | None = None) -> str:
    """stringify(), and where each of Paperpile's citation links ends in that text (link_ends:
    {id(link): offset}; a link in a suggested deletion ends where the deletion was)."""
    out = []
    size = [0]

    def add(s):
        out.append(s)
        size[0] += len(s)

    def walk(x, skipped=False):
        if isinstance(x, list):
            for v in x:
                walk(v, skipped)
        elif isinstance(x, dict):
            t, c = x.get("t"), x.get("c")
            if t == "Str":
                if not skipped:
                    add(c)
            elif t in ("Space", "SoftBreak", "LineBreak"):
                if not skipped:
                    add(" ")
            elif t in ("Code", "Math"):
                if not skipped:
                    add(c[1])
            elif t == "Span":
                if any(k in COMMENT_MARKERS for k in c[0][1]):
                    return
                walk(c[1], skipped or (accepted and "deletion" in c[0][1]))
            elif t in ("Link", "Image"):
                walk(c[1], skipped)
                if link_ends is not None and t == "Link" and CITE.match(c[2][0]):
                    link_ends[id(x)] = size[0]
            elif t in ("Quoted", "Cite"):
                walk(c[1], skipped)
            elif t in ("Emph", "Underline", "Strong", "Strikeout", "Superscript", "Subscript", "SmallCaps"):
                walk(c, skipped)
            elif link_ends is not None and isinstance(c, (list, dict)):
                walk(c, skipped)   # (a block's inlines: Para, Header, a list's items)
    walk(inlines)
    return "".join(out)


def stringify(inlines, accepted: bool = False) -> str:
    """The text of some pandoc inlines (a comment's own text left out); accepted: as if every
    tracked change were accepted (suggested deletions left out too)."""
    return _text(inlines, accepted)


# 1. A citation's text: one label per paper
def split_labels(text: str) -> list[str]:
    """'(Smith et al. 2020; Jones 2019)' -> ['Smith et al. 2020', 'Jones 2019']."""
    t = text.strip()
    if (t[:1], t[-1:]) in (("(", ")"), ("[", "]")):
        t = t[1:-1]
    return [p.strip() for p in t.split(";") if p.strip()]


def parse_label(label: str) -> dict:
    """'Lindqvist et al. 2015' -> {"names": ["Lindqvist"], "et_al": True, "year": "2015", "letter": ""};
    'Marsh and Ibarra 1984' -> two names; a title ('Sunflower Leaf Area Approved for USDA...')
    -> {"title": ...}."""
    m = LABEL.match(label.strip())
    if not m:
        return {"title": re.sub(r"\s*(\.\.\.|…)$", "", label.strip())}
    names = m.group("names").strip()
    et_al = bool(re.search(r"\bet al\.?$", names))
    names = re.sub(r",?\s*\bet al\.?$", "", names).strip()
    people = [n.strip(" ,") for n in re.split(r"\s+(?:and|&)\s+|,\s+", names) if n.strip(" ,")]
    return {"names": people, "et_al": et_al, "year": m.group("year"), "letter": (m.group("letter") or "").lower()}


def numbered_label(label: str) -> bool:
    """'2', '1,5,6', '12–14', '[3]': a numbered citation, which says nothing about the paper."""
    return bool(re.fullmatch(r"[\[(]?\s*\d+(?:\s*[,–—-]\s*\d+)*\s*[\])]?", label.strip()))


def plain_label(label: str) -> bool:
    """Nothing but names and a year (or a title): no "e.g.", "see", page numbers."""
    p = parse_label(label)
    if "title" in p:
        return not re.match(r"^(e\.g\.|i\.e\.|see|cf\.)", label.strip(), re.I)
    return not any(re.match(r"^(e\.g\.|i\.e\.|see|cf\.)", n, re.I) for n in p["names"])


# 2. Finding a paper in the libraries
def _year(item: dict) -> str:
    issued = item.get("issued")
    if isinstance(issued, dict):
        parts = issued.get("date-parts")
        if parts and parts[0] and parts[0][0]:
            return str(parts[0][0])
        for k in ("raw", "literal"):
            m = re.search(r"\d{4}", str(issued.get(k, "")))
            if m:
                return m.group(0)
    return ""


def _families(item: dict) -> list[str]:
    out = []
    for a in item.get("author") or item.get("editor") or []:
        family = a.get("family") or a.get("literal") or ""
        particle = a.get("non-dropping-particle") or ""
        out.append(_norm(f"{particle} {family}" if particle else family))
    return out


def _same(name: str, family: str) -> bool:
    """A label's name and an entry's family name: 'berg' ~ 'van der berg'."""
    return bool(name) and (name == family or family.endswith(" " + name) or name.endswith(" " + family))


def candidates(parsed: dict, items: list[dict]) -> list[dict]:
    """The library entries a label could be."""
    if "title" in parsed:
        want = _norm(parsed["title"])
        if len(want) < 8:
            return []
        return [it for it in items if _norm(it.get("title", "")).startswith(want)]
    names = [_norm(n) for n in parsed["names"]]
    out = []
    for it in items:
        if _year(it) != parsed["year"]:
            continue
        fams = _families(it)
        if not fams or not _same(names[0], fams[0]):
            continue
        if len(names) >= 2 and not parsed["et_al"] and (len(fams) < 2 or not _same(names[1], fams[1])):
            continue
        out.append(it)
    return out


def is_preprint(item: dict) -> bool:
    """A preprint (bioRxiv, arXiv...), which a library often has beside the published paper: the rule
    archive uses too (labapp preprintrule; Genome Research's 10.1101/gr. DOIs are a journal's)."""
    return preprintrule.is_preprint(item or {})


def _narrow(pool: list[dict], keep) -> list[dict]:
    """The entries keep() is true for, unless that's none of them."""
    kept = [it for it in pool if keep(it)]
    return kept or pool


def from_entry(entry: str, items: list[dict]) -> list[dict]:
    """The library entries a reference-list entry could be ('1. Lindqvist, R. A. et al. First
    report of ... Plant Dis. 99, 1468–1475 (2015).', in any journal's style): by its DOI, else
    by the longest title in it; several narrowed by year, then by the journal the entry names,
    then to the published paper when the entry doesn't name a preprint server."""
    lower = entry.lower()
    words = f" {_norm(entry)} "
    from ._labapp.references import ids
    from .refprep import doi_key
    folded = ids.ascii_lower(entry)   # (a DOI's ASCII letters only: a lookalike character is never matched)
    pool = [it for it in items if doi_key(it.get("DOI"))
            and re.search(re.escape(doi_key(it["DOI"])) + r"(?![0-9a-z])(?!\.[0-9a-z])", folded)]
    if not pool:
        hits = []
        for it in items:
            title = _norm(re.sub(r"<[^>]+>", " ", it.get("title", "")))
            if len(title) >= 12 and f" {title} " in words:
                hits.append((len(title), it))
        if not hits:
            return []
        longest = max(n for n, _ in hits)
        pool = [it for n, it in hits if n == longest]
    pool = _narrow(pool, lambda it: bool(_year(it)) and f" {_year(it)} " in words)
    pool = _narrow(pool, lambda it: bool(_norm(it.get("container-title", ""))) and f" {_norm(it['container-title'])} " in words)
    if not re.search(r"rxiv|preprint|research square|ssrn", entry, re.I):
        pool = _narrow(pool, lambda it: not is_preprint(it))
    return pool


def _entry_label(entry: str) -> str:
    """A reference-list entry, short enough to show: 'Lindqvist, R. A. et al. First report of ...'."""
    entry = re.sub(r"\s+", " ", entry).strip()
    return entry if len(entry) <= 110 else entry[:109].rstrip() + "…"


def describe(item: dict) -> dict:
    """An entry, for choosing between candidates (HTML in titles, as bioRxiv's has, taken out)."""
    fams = [a.get("family") or a.get("literal") or "" for a in item.get("author") or []]
    who = fams[0] + (" et al." if len(fams) > 2 else f" and {fams[1]}" if len(fams) == 2 else "") if fams else ""
    title = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", item.get("title", ""))).strip()
    return {"id": item.get("id"), "title": title, "authors": who, "year": _year(item),
            "journal": item.get("container-title", ""), "preprint": is_preprint(item)}


# 3. The document: finding Paperpile's citations, and turning them into citations
def _inline_lists(node, visit) -> None:
    """visit(list) for every list of inlines in a pandoc document, innermost last."""
    if isinstance(node, list):
        if node and all(isinstance(e, dict) and e.get("t") in INLINES for e in node):
            visit(node)
        for v in node:
            _inline_lists(v, visit)
    elif isinstance(node, dict):
        for v in node.values():
            if isinstance(v, (list, dict)):
                _inline_lists(v, visit)


def _merge_split(inlines: list) -> None:
    """A citation that comment markers cut into pieces (the same link several times, with only
    markers between): one link, then the markers. In place."""
    i = 0
    while i < len(inlines):
        el = inlines[i]
        if el.get("t") == "Link" and CITE.match(el["c"][2][0]):
            j, markers, merged = i + 1, [], False
            while j < len(inlines):
                nxt = inlines[j]
                if nxt.get("t") == "Span" and any(k in COMMENT_MARKERS for k in nxt["c"][0][1]):
                    j += 1
                    continue
                if nxt.get("t") == "Link" and nxt["c"][2][0] == el["c"][2][0]:
                    markers += [m for m in inlines[i + 1:j] if m.get("t") == "Span"]
                    el["c"][1] = el["c"][1] + nxt["c"][1]
                    del inlines[i + 1:j + 1]
                    j, merged = i + 1, True
                    continue
                break
            if merged and markers:
                inlines[i + 1:i + 1] = markers
        i += 1


def _links_in_order(node, out: list) -> None:
    """Paperpile's citation links in reading order (inside suggestions and comments too)."""
    if isinstance(node, dict):
        if node.get("t") == "Link" and CITE.match(node["c"][2][0]):
            out.append(node)
            return
        if node.get("t") == "Span" and any(k in COMMENT_MARKERS for k in node["c"][0][1]):
            return   # (a comment's own text)
        for v in node.values():
            if isinstance(v, (list, dict)):
                _links_in_order(v, out)
    elif isinstance(node, list):
        for v in node:
            _links_in_order(v, out)


def entries(pandoc: dict) -> dict[str, str]:
    """The document's old reference list: {"document/paper": the entry's text} (its number left out)."""
    out: dict[str, str] = {}

    def visit(node):
        if isinstance(node, dict):
            if node.get("t") in ("Para", "Plain"):
                hits = []
                _inline_lists([node], lambda lst: hits.extend(BIB.match(e["c"][2][0]) for e in lst if e.get("t") == "Link"))
                codes = [f"{h.group(1)}/{h.group(2)}" for h in hits if h]
                if codes:
                    text = re.sub(r"^\s*(?:\[\d+\]|\d+\.)\s*", "", stringify(node["c"], accepted=True)).strip()
                    for code in codes:
                        out.setdefault(code, text)
                    return
            for v in node.values():
                if isinstance(v, (list, dict)):
                    visit(v)
        elif isinstance(node, list):
            for v in node:
                visit(v)
    visit(pandoc.get("blocks", []))
    return out


def find(pandoc: dict) -> list[dict]:
    """Paperpile's citations, in order: {"url", "codes" ("document/paper"), "labels" (one per
    code, or [] when the text doesn't pair up), "entries" (each code's old reference-list entry,
    or ""), "text", "context" (the sentence up to it)}."""
    found = []
    _inline_lists(pandoc.get("blocks", []), _merge_split)
    listed = entries(pandoc)
    for block in pandoc.get("blocks", []):
        ends: dict = {}
        text = _text(block.get("c"), accepted=True, link_ends=ends)
        hits: list = []
        _links_in_order(block, hits)
        for link in hits:
            m = CITE.match(link["c"][2][0])
            codes = [f"{m.group(1)}/{c}" for c in m.group(2).split("+") if c]
            label_text = stringify(link["c"][1], accepted=True).strip()
            labels = split_labels(label_text)
            end = ends.get(id(link))
            context = text[max(0, end - len(label_text) - 140):end].strip() if end is not None else label_text
            found.append({"url": link["c"][2][0], "codes": codes, "labels": labels if len(labels) == len(codes) else [],
                          "entries": [listed.get(c, "") for c in codes], "text": label_text, "context": context or label_text})
    return found


def resolve(found: list[dict], items: list[dict], choices: dict | None = None) -> tuple[dict, dict]:
    """Which reference each paper is: ({"document/paper": reference id}, report). choices: the
    reference chosen for papers that matched several ("" leaves one as text)."""
    choices = choices or {}
    papers: dict[str, dict] = {}
    for occ in found:
        numbered = numbered_label(occ["text"])
        for i, code in enumerate(occ["codes"]):
            p = papers.setdefault(code, {"label": None, "entry": "", "numbered": False, "alone": [], "with": []})
            if occ["labels"] and not numbered and not p["label"]:
                p["label"] = occ["labels"][i]
            p["entry"] = p["entry"] or (occ.get("entries") or [""] * len(occ["codes"]))[i]
            p["numbered"] = p["numbered"] or numbered
            (p["alone"] if len(occ["codes"]) == 1 else p["with"]).append(occ["context"])
    ids = {it.get("id") for it in items}
    mapping, ambiguous, missing = {}, {}, {}
    for code, p in papers.items():
        context = (p["alone"] or p["with"] or [""])[0]
        if code in choices:
            if choices[code] in ids:
                mapping[code] = choices[code]
            continue
        # The old reference list's entry for it first (all a numbered citation has), then its
        # names and year
        label = p["label"] or (_entry_label(p["entry"]) if p["entry"] else None)
        found_items = from_entry(p["entry"], items) if p["entry"] else []
        if not found_items and p["label"]:
            found_items = candidates(parse_label(p["label"]), items)
        if not label:
            why = ("(a numbered citation the document's reference list doesn't have)" if p["numbered"]
                   else "(couldn't read the citation's text)")
            missing.setdefault(code, {"label": why, "codes": [code], "context": context})
            continue
        if len(found_items) == 1:
            mapping[code] = found_items[0]["id"]
        elif found_items:
            # (a published paper before its preprint, so it's the one offered first)
            found_items = sorted(found_items, key=is_preprint)
            g = ambiguous.setdefault(_norm(label), {"label": label, "codes": [], "candidates": [describe(it) for it in found_items]})
            g["codes"].append({"code": code, "context": context})
        else:
            m = missing.setdefault(_norm(label), {"label": label, "codes": [], "context": context})
            m["codes"].append(code)
    report = {
        "links": len(found),
        "papers": len(set(mapping.values())) + len(ambiguous) + len(missing),
        "found": len(set(mapping.values())),
        "library": len(items),
        "ambiguous": list(ambiguous.values()),
        "missing": list(missing.values()),
    }
    return mapping, report


def convert(pandoc: dict, mapping: dict, plain_only: bool = True) -> int:
    """Paperpile's linked citations whose papers all have a reference become citations (in place);
    reference-list entries for papers now cited properly go. Returns how many were converted."""
    count = [0]

    def visit(inlines: list) -> None:
        for i, el in enumerate(inlines):
            if el.get("t") != "Link":
                continue
            m = CITE.match(el["c"][2][0])
            if not m:
                continue
            codes = [f"{m.group(1)}/{c}" for c in m.group(2).split("+") if c]
            keys = [mapping.get(c) for c in codes]
            labels = split_labels(stringify(el["c"][1]))
            if not keys or not all(keys) or (plain_only and not all(plain_label(lb) for lb in labels)):
                continue
            keys = list(dict.fromkeys(keys))
            inlines[i] = {"t": "Cite", "c": [[{"citationId": k, "citationPrefix": [], "citationSuffix": [],
                                               "citationMode": {"t": "NormalCitation"}, "citationNoteNum": 0,
                                               "citationHash": 0} for k in keys], el["c"][1]]}
            count[0] += 1
    _inline_lists(pandoc.get("blocks", []), visit)
    # The old reference list: entries for papers now cited properly. One a citation left as text
    # still cites stays: the text needs it, and a numbered citation is found by it next time
    left: list = []
    _links_in_order(pandoc.get("blocks", []), left)
    still = {f"{m.group(1)}/{c}" for m in (CITE.match(link["c"][2][0]) for link in left) for c in m.group(2).split("+") if c}
    cited = set(mapping) - still

    def is_cited_entry(block) -> bool:
        if block.get("t") not in ("Para", "Plain"):
            return False
        hits = []
        _inline_lists([block], lambda lst: hits.extend(BIB.match(e["c"][2][0]) for e in lst if e.get("t") == "Link"))
        codes = {f"{h.group(1)}/{h.group(2)}" for h in hits if h}
        return bool(codes) and codes <= cited
    pandoc["blocks"] = [b for b in pandoc.get("blocks", []) if not is_cited_entry(b)]
    return count[0]
