"""Tidying a Word file as it comes in (File ▸ Import Word Document), beyond what pandoc reads:

- Comment replies. Word keeps each reply as a comment of its own, tied to the one it answers in
  word/commentsExtended.xml (by the paragraph ids of their last paragraphs), and pandoc reads
  them as separate comments on the same words. Here they become replies in the first comment's
  thread, oldest first, and a thread Word marks done comes in resolved.
- Empty headings. Blank lines with a heading style, common in Google Docs, are dropped.
- Highlights, font colours and capitals. pandoc reads every highlight as yellow and no colours, so
  a copy of the file goes to pandoc with each such run marked (text pandoc keeps), and the marks
  become the document's own (mark_looks, looks_from_marks).
"""
from __future__ import annotations

import re
import zipfile

MARKERS = ("comment-start", "comment-end")


def _kv(span) -> dict:
    return dict(span["c"][0][2])


def _comment_id(span) -> str | None:
    kv = _kv(span)
    return kv.get("comment-id") or kv.get("id") or span["c"][0][0] or None


def comment_parents(docx_path: str) -> tuple[dict, set]:
    """({reply's comment id: the thread's first comment id}, ids of threads marked done)."""
    with zipfile.ZipFile(docx_path) as z:
        names = set(z.namelist())
        if "word/comments.xml" not in names or "word/commentsExtended.xml" not in names:
            return {}, set()
        comments = z.read("word/comments.xml").decode("utf-8", "replace")
        extended = z.read("word/commentsExtended.xml").decode("utf-8", "replace")
    by_para = {}
    for m in re.finditer(r'<w:comment\b([^>]*)>(.*?)</w:comment>', comments, re.S):
        cid = re.search(r'\bw:id="([^"]+)"', m.group(1))
        paras = re.findall(r'<w:p\b[^>]*\bw14:paraId="([0-9A-Fa-f]+)"', m.group(2))
        if cid and paras:
            by_para[paras[-1].upper()] = cid.group(1)   # (Word ties a comment to its last paragraph)
    parent, done = {}, set()
    for m in re.finditer(r"<w15:commentEx\b([^>]*?)/?>", extended):
        attrs = dict(re.findall(r'w15:(\w+)="([^"]*)"', m.group(1)))
        cid = by_para.get(attrs.get("paraId", "").upper())
        if cid is None:
            continue
        up = by_para.get(attrs.get("paraIdParent", "").upper())
        if up is not None and up != cid:
            parent[cid] = up
        if attrs.get("done") == "1":
            done.add(cid)

    def root(c: str) -> str:
        seen = set()
        while c in parent and c not in seen:
            seen.add(c)
            c = parent[c]
        return c
    return {c: root(c) for c in parent}, done


def _walk_lists(node, visit) -> None:
    if isinstance(node, list):
        visit(node)
        for v in node:
            _walk_lists(v, visit)
    elif isinstance(node, dict):
        for v in node.values():
            if isinstance(v, (list, dict)):
                _walk_lists(v, visit)


def thread_replies(docx_path: str, pandoc: dict, stringify) -> dict:
    """Replies into their threads: their markers come out of the text (in place), and the threads
    come back as the document's comments ({id: {"thread": [...], "resolved"}}) for those with
    replies or marked done. stringify: pandoc inlines -> text (as the editor reads comments)."""
    parents, done = comment_parents(docx_path)
    if not parents and not done:
        return {}
    said: dict[str, dict] = {}

    def collect(lst):
        for el in lst:
            if isinstance(el, dict) and el.get("t") == "Span" and "comment-start" in el["c"][0][1]:
                cid = _comment_id(el)
                if cid is not None:
                    kv = _kv(el)
                    said[cid] = {"author": kv.get("author") or "", "date": kv.get("date") or "", "text": stringify(el["c"][1])}
    _walk_lists(pandoc.get("blocks", []), collect)

    def strip(lst):
        lst[:] = [el for el in lst if not (isinstance(el, dict) and el.get("t") == "Span"
                                           and any(k in MARKERS for k in el["c"][0][1]) and _comment_id(el) in parents)]
    _walk_lists(pandoc.get("blocks", []), strip)
    threads: dict[str, dict] = {}
    for child, first in sorted(parents.items(), key=lambda kv: said.get(kv[0], {}).get("date", "")):
        if first in said and child in said:
            t = threads.setdefault(first, {"thread": [said[first]], "resolved": first in done})
            t["thread"].append(said[child])
    for cid in done:
        if cid in said and cid not in parents:
            threads.setdefault(cid, {"thread": [said[cid]], "resolved": True})
    return threads


def drop_empty_headings(pandoc: dict, stringify) -> int:
    """Headings with no text (and no comment on them) come out. Returns how many."""
    def empty(b) -> bool:
        if b.get("t") != "Header" or stringify(b["c"][2]).strip():
            return False
        has_marker = []
        _walk_lists(b["c"][2], lambda lst: has_marker.extend(
            el for el in lst if isinstance(el, dict) and el.get("t") == "Span" and any(k in MARKERS for k in el["c"][0][1])))
        return not has_marker
    before = len(pandoc.get("blocks", []))
    pandoc["blocks"] = [b for b in pandoc.get("blocks", []) if not empty(b)]
    return before - len(pandoc["blocks"])


# Highlights, font colours and capitals ------------------------------------------------------------
LOOK_START, LOOK_MID, LOOK_END = "\ue020", "\ue021", "\ue022"
HIGHLIGHT_HEX = {"yellow": "FFFF00", "green": "00FF00", "cyan": "00FFFF", "magenta": "FF00FF", "blue": "0000FF", "red": "FF0000",
                 "darkBlue": "000080", "darkCyan": "008080", "darkGreen": "008000", "darkMagenta": "800080", "darkRed": "800000",
                 "darkYellow": "808000", "darkGray": "808080", "lightGray": "C0C0C0", "black": "000000"}


def nearest_highlight(hex6: str) -> str | None:
    """Word's highlight colour nearest a shading (Google Docs' highlights are shadings), by hue as the
    editor takes them (colors.js highlightForHex), or None for white."""
    import colorsys
    r, g, b = (int(hex6[i:i + 2], 16) / 255 for i in (0, 2, 4))
    h, l, sat = colorsys.rgb_to_hls(r, g, b)
    if sat < 0.15:
        return None if l > 0.93 else "lightGray" if l > 0.6 else "darkGray" if l > 0.3 else "black"
    hues = [(0, "red", "darkRed"), (60, "yellow", "darkYellow"), (120, "green", "darkGreen"), (180, "cyan", "darkCyan"),
            (240, "blue", "darkBlue"), (300, "magenta", "darkMagenta")]
    deg = h * 360
    _, bright, dark = min(hues, key=lambda c: min(abs(c[0] - deg), 360 - abs(c[0] - deg)))
    return dark if l < 0.3 else bright


def _look_of(rpr: str) -> str:
    parts = []
    h = re.search(r'<w:highlight w:val="(\w+)"', rpr)
    shd = re.search(r'<w:shd\b[^>]*w:fill="([0-9A-Fa-f]{6})"', rpr)
    if h and h.group(1) in HIGHLIGHT_HEX:
        parts.append(f"highlight={h.group(1)}")
    elif shd and nearest_highlight(shd.group(1)):
        parts.append(f"highlight={nearest_highlight(shd.group(1))}")
    c = re.search(r'<w:color w:val="([0-9A-Fa-f]{6})"', rpr)
    if c and c.group(1).upper() != "000000":
        parts.append(f"color={c.group(1).upper()}")
    if re.search(r'<w:caps(?:\s*/>|\s+w:val="(?:1|true|on)"\s*/>)', rpr):
        parts.append("caps=true")
    return ";".join(parts)


def _mark_runs(xml: str) -> tuple[str, int]:
    n = 0

    def fix(m):
        nonlocal n
        run = m.group(0)
        rpr = re.search(r"<w:rPr>(.*?)</w:rPr>", run, re.S)
        look = _look_of(rpr.group(1)) if rpr else ""
        if not look or "<w:t" not in run:
            return run
        n += 1
        return (f'<w:r><w:t xml:space="preserve">{LOOK_START}{look}{LOOK_MID}</w:t></w:r>{run}'
                f'<w:r><w:t xml:space="preserve">{LOOK_END}</w:t></w:r>')
    return re.sub(r"<w:r\b(?:\s[^>]*)?>.*?</w:r>", fix, xml, flags=re.S), n


def mark_looks(src: str, dst: str) -> int:
    """A copy of a Word file with each run that has a highlight, a font colour or capitals marked
    (deleted text left alone). Returns how many runs; with none, nothing is written."""
    with zipfile.ZipFile(src) as z:
        infos = z.infolist()
        files = {i.filename: z.read(i.filename) for i in infos}
    total = 0
    for name in ("word/document.xml", "word/footnotes.xml", "word/endnotes.xml"):
        if name not in files:
            continue
        parts = re.split(r"(<w:del\b.*?</w:del>)", files[name].decode("utf-8"), flags=re.S)
        for i in range(0, len(parts), 2):
            parts[i], k = _mark_runs(parts[i])
            total += k
        files[name] = "".join(parts).encode("utf-8")
    if total:
        with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
            for i in infos:
                z.writestr(i, files[i.filename])
    return total


_INLINE = {"Str", "Emph", "Underline", "Strong", "Strikeout", "Superscript", "Subscript", "SmallCaps", "Quoted", "Cite",
           "Code", "Space", "SoftBreak", "LineBreak", "Math", "RawInline", "Link", "Image", "Note", "Span"}
_MARK = re.compile(f"({LOOK_START}[^{LOOK_MID}]*{LOOK_MID}|{LOOK_END})")


def _looks_in(inlines: list) -> list:
    tokens = []
    for el in inlines:
        if isinstance(el, dict) and el.get("t") == "Str" and (LOOK_START in el["c"] or LOOK_END in el["c"]):
            for piece in _MARK.split(el["c"]):
                if piece.startswith(LOOK_START):
                    tokens.append(("start", piece[1:-1]))
                elif piece == LOOK_END:
                    tokens.append(("end", None))
                elif piece:
                    tokens.append(("el", {"t": "Str", "c": piece}))
        else:
            tokens.append(("el", el))
    out, stack = [], []
    for kind, value in tokens:
        if kind == "start":
            stack.append((value, []))
        elif kind == "end":
            if not stack:
                continue
            look, items = stack.pop()
            kv = [kv.split("=", 1) for kv in look.split(";") if "=" in kv]
            # (pandoc's own "mark" for the highlight, inside: the colour here is the one)
            content = []
            for it in items:
                if isinstance(it, dict) and it.get("t") == "Span" and it["c"][0][1] == ["mark"] and not it["c"][0][2]:
                    content.extend(it["c"][1])
                else:
                    content.append(it)
            span = {"t": "Span", "c": [["", [], kv], content]}
            (stack[-1][1] if stack else out).append(span)
        else:
            (stack[-1][1] if stack else out).append(value)
    while stack:   # (a mark with no end: its text as it was)
        _, items = stack.pop()
        (stack[-1][1] if stack else out).extend(items)
    return out


def looks_from_marks(node) -> None:
    """The marked runs (mark_looks) in pandoc's reading of the copy as Spans the editor reads
    (highlight, color, caps), in place."""
    if isinstance(node, dict):
        for v in node.values():
            looks_from_marks(v)
    elif isinstance(node, list):
        for v in node:
            looks_from_marks(v)
        if node and all(isinstance(x, dict) and x.get("t") in _INLINE for x in node) and \
                any(x.get("t") == "Str" and (LOOK_START in x["c"] or LOOK_END in x["c"]) for x in node):
            node[:] = _looks_in(node)


# The citation carrier (labapp references/carrier.py; exporting.word_carrier writes it): a Word file
# from prose, from archive's Word add-in, or such a file through Google Docs, comes back with its
# citations. Each carrier link becomes a citation of the same papers, found in the libraries by key,
# archive id, DOI, PubMed id, PMCID or arXiv id, else of the paper as the file describes it (its
# custom XML part), added to the document's references. The reference list archive or prose wrote
# (its control) goes: prose makes the list.

def strip_carrier_bibliography(src: str, dst: str) -> bool:
    """A copy of a Word file without archive's bibliography control (and its paragraphs). False,
    and nothing written, when it has none."""
    with zipfile.ZipFile(src) as z:
        infos = z.infolist()
        files = {i.filename: z.read(i.filename) for i in infos}
    xml = files.get("word/document.xml", b"").decode("utf-8")
    m = re.search(r'<w:tag w:val="archive-bibliography"\s*/>', xml)
    if not m:
        return False
    start = max(xml.rfind("<w:sdt>", 0, m.start()), xml.rfind("<w:sdt ", 0, m.start()))
    if start < 0:
        return False
    depth, end = 0, -1
    for t in re.finditer(r"<w:sdt[ >]|</w:sdt>", xml[start:]):
        depth += -1 if t.group(0) == "</w:sdt>" else 1
        if depth == 0:
            end = start + t.end()
            break
    if end < 0:
        return False
    files["word/document.xml"] = (xml[:start] + xml[end:]).encode("utf-8")
    with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
        for i in infos:
            z.writestr(i, files[i.filename])
    return True


def _para_text(p: str) -> str:
    import html
    import unicodedata
    parts = re.findall(r"<w:t(?:\s[^>]*)?>([^<]*)</w:t>|<w:tab\s*/>", p)
    text = "".join(html.unescape(x) if x else " " for x in parts)
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", text)).strip()


def strip_paragraphs(src: str, dst: str, texts: list) -> bool:
    """A copy of a Word file without the paragraphs, one after another, whose text is texts (archive's
    Google Docs bibliography, which Google's Word file keeps as ordinary paragraphs:
    gdrive.bibliography_texts). False, and nothing written, when they aren't there together."""
    import unicodedata
    want = [re.sub(r"\s+", " ", unicodedata.normalize("NFC", str(t))).strip() for t in texts]
    want = [w for w in want if w]
    if not want:
        return False
    with zipfile.ZipFile(src) as z:
        infos = z.infolist()
        files = {i.filename: z.read(i.filename) for i in infos}
    xml = files.get("word/document.xml", b"").decode("utf-8")
    paras = [m for m in re.finditer(r"<w:p(?:\s[^>]*)?/>|<w:p(?:\s[^>]*)?>.*?</w:p>", xml, re.S)]
    texts_of = [_para_text(m.group(0)) for m in paras]
    found = -1
    for i in range(len(paras) - len(want) + 1):
        if texts_of[i:i + len(want)] == want:
            found = i
    if found < 0:
        return False
    for m in reversed(paras[found:found + len(want)]):
        xml = xml[:m.start()] + xml[m.end():]
    files["word/document.xml"] = xml.encode("utf-8")
    with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
        for i in infos:
            z.writestr(i, files[i.filename])
    return True


def _norm_id(v) -> str:
    s = str(v or "").strip().lower()
    return re.sub(r"^https?://(dx\.)?doi\.org/", "", s)


def _carrier_inlines(text: str) -> list:
    out: list = []
    for w in re.split(r"\s+", text.strip()):
        if not w:
            continue
        if out:
            out.append({"t": "Space"})
        out.append({"t": "Str", "c": w})
    return out


_TERMS = {"page": "p.", "chapter": "chap.", "section": "sec.", "figure": "fig.", "table": "tab.", "paragraph": "para.",
          "line": "l.", "note": "n.", "volume": "vol.", "column": "col."}


def carrier_citations(pandoc: dict, data: dict | None, library: list) -> tuple[list, dict]:
    """The carrier's links in pandoc's reading of a Word file made into citations (in place).
    library: the libraries' CSL items (prose's citations.library()). Returns (the references the
    document now cites that it must carry, {"citations", "found", "added"})."""
    from ._labapp.references import carrier
    data = data or {}
    items = data.get("items") or {}
    by = {"id": {}, "archive": {}, "doi": {}, "pmid": {}, "pmcid": {}, "arxiv": {}}
    for it in library or []:
        if not isinstance(it, dict) or not it.get("id"):
            continue
        by["id"].setdefault(it["id"], it)
        arch = it.get("_archive") if isinstance(it.get("_archive"), dict) else {}
        if arch.get("id"):
            by["archive"].setdefault(arch["id"], it)
        for k, name in (("doi", "DOI"), ("pmid", "PMID"), ("pmcid", "PMCID"), ("arxiv", "arxiv")):
            if it.get(name):
                by[k].setdefault(_norm_id(it[name]), it)
    report = {"citations": 0, "found": 0, "added": 0}
    refs: dict = {}
    from ._labapp.references import evidencehold

    def found(it: dict, item: dict) -> dict:
        # (the library's copy, with any hold a check of the PDF or the page found that the file's own copy
        # carries joined in: a hold only holds, so one is never dropped for the other's (evidencehold, rules 11))
        full = items.get(item.get("k") or "") if item.get("k") else None
        if not isinstance(full, dict) or not evidencehold.holds(full):
            return it
        return {**evidencehold.imported(dict(it), own=full), "id": it["id"]}

    def paper(item: dict) -> str:
        for kind, value in (("archive", item.get("a")), ("doi", _norm_id(item.get("doi"))), ("pmid", _norm_id(item.get("pmid"))),
                            ("pmcid", _norm_id(item.get("pmcid"))), ("arxiv", _norm_id(item.get("arxiv")))):
            if value and value in by[kind]:
                report["found"] += 1
                refs[by[kind][value]["id"]] = found(by[kind][value], item)
                return by[kind][value]["id"]
        if item.get("k") in by["id"]:
            report["found"] += 1
            refs[item["k"]] = found(by["id"][item["k"]], item)
            return item["k"]
        # (not in the libraries: the paper as the file describes it)
        csl = carrier.identity_csl(item, items)
        key = item.get("k") or f"cited{len(refs) + 1}"
        if key not in refs:
            report["added"] += 1
            refs[key] = {**csl, "id": key}
        return key

    def cite_of(link: dict) -> dict | None:
        c = carrier.decode(link["c"][2][0])
        if not c:
            return None
        cits = []
        for it in c["i"]:
            suffix = ""
            if it.get("loc"):
                suffix = f", {_TERMS.get(it.get('lb') or 'page', 'p.')} {it['loc']}"
            if it.get("suf"):
                suffix += it["suf"] if re.match(r"^[,;.]", it["suf"]) else f" {it['suf']}"
            mode = {"text": "AuthorInText", "year": "SuppressAuthor", "author": "AuthorInText"}.get(it.get("f") or "", "NormalCitation")
            cits.append({"citationId": paper(it), "citationPrefix": _carrier_inlines(it.get("pre") or ""),
                         "citationSuffix": ([{"t": "Str", "c": ","}, {"t": "Space"}] + _carrier_inlines(suffix.lstrip(", ")) if suffix.startswith(",")
                                            else _carrier_inlines(suffix)),
                         "citationMode": {"t": mode}, "citationNoteNum": 0, "citationHash": 0})
        report["citations"] += 1
        return {"t": "Cite", "c": [cits, link["c"][1]]}

    def walk(node) -> None:
        if isinstance(node, list):
            for i, x in enumerate(node):
                if isinstance(x, dict) and x.get("t") == "Link" and isinstance(x.get("c"), list) and len(x["c"]) == 3:
                    got = cite_of(x)
                    if got:
                        node[i] = got
                        continue
                walk(x)
        elif isinstance(node, dict):
            walk(node.get("c"))

    walk(pandoc.get("blocks") or [])
    return list(refs.values()), report


def has_carrier_links(pandoc: dict) -> bool:
    """Whether pandoc's reading of a Word file has any of the carrier's links."""
    from ._labapp.references import carrier
    found = [False]

    def walk(node) -> None:
        if found[0]:
            return
        if isinstance(node, list):
            for x in node:
                walk(x)
        elif isinstance(node, dict):
            if node.get("t") == "Link" and isinstance(node.get("c"), list) and len(node["c"]) == 3 and carrier.is_link(node["c"][2][0]):
                found[0] = True
                return
            walk(node.get("c"))
    walk(pandoc.get("blocks") or [])
    return found[0]
