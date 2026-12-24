"""The pages on screen: the editor's document typeset by Typst, and where each page starts.

Each render: pandoc writes Typst (with an invisible marker before every block), Typst compiles it
in this process (keeping its caches, so a small edit recompiles in tens of milliseconds), and the
markers say on which page and how far down each block landed. A page that starts partway through
a paragraph is pinned to its first word by matching the page's first words in that paragraph.
Figures and tables carry markers of their own (at their top and their end), so a figure moved to
the top of a page is known to be printed first there, and a click on a page finds what's under the
pointer (spot): the figure, or the line, matched in its paragraph by its words.
Pictures of pages are drawn only when the editor asks for them (the ones in view).
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import shutil
import re
import threading
import time
from collections import OrderedDict

from . import pandoc_io, placing
from .journals import current_key, journal
from . import pdf as _pdf
from .workspace import MM_PER_PT

WORD = re.compile(r"[A-Za-z][A-Za-z'’\-]{2,}")


def word_matches(words: list[str], text: str, start: int = 0) -> list[tuple]:
    """Every place from `start` where some words read off a page (a page's first words, or a line's)
    may be in a block's text, earliest first: (start, end, how many of the words, good). Forgiving,
    since the page and the text don't say quite the same thing: a citation, a cross-reference or a
    symbol prints words that aren't in the text (they're single objects there), and a word hyphenated
    across lines prints as two. Good: most of the words follow one another there, or all the text's
    words to the block's end do (the rest of the page's printed by citations, or the next block)."""
    norm = lambda w: w.lower().strip("-'’")   # noqa: E731
    want = [norm(w) for w in words[:12] if norm(w)]
    if not want:
        return []
    tokens = [(norm(m.group(0)), m.start(), m.end()) for m in WORD.finditer(text) if m.start() >= start]
    need = 1 if len(want) == 1 else 2 if len(want) <= 3 else 3
    out = []
    for i, (tok, _, _) in enumerate(tokens):
        skip = next((k for k in range(min(3, len(want))) if tok == want[k]), None)
        if skip is None:
            continue
        # (the rest followed along, a word of the page's or of the text's passed over now and then)
        j, k, got, last = i + 1, skip + 1, 1, i
        while k < len(want) and j < len(tokens) and j - i <= len(want) + 6:
            if tokens[j][0] == want[k]:
                got, last, j, k = got + 1, j, j + 1, k + 1
            elif k + 1 < len(want) and tokens[j][0] == want[k + 1]:
                k += 1
            elif j + 1 < len(tokens) and tokens[j + 1][0] == want[k]:
                j += 1
            else:
                k += 1
        whole = j >= len(tokens) and got == len(tokens) - i and got >= min(2, len(want))
        good = (got >= need and got * 2 >= len(want) - skip) or whole
        begin = tokens[i][1]
        # (the page's first word the end of one hyphenated across lines: that word's start)
        if skip and i > 0 and tokens[i - 1][0].endswith(want[0]) and tokens[i - 1][0] != want[0]:
            begin = tokens[i - 1][1]
        out.append((begin, tokens[last][2], got, good))
    return out


def match_words(words: list[str], text: str, start: int = 0) -> tuple[int, int] | None:
    """Where some words read off a page are in a block's text (word_matches): (start, end), or None.
    The place that has the most of them; the earliest, when the same words are there again later."""
    found = [m for m in word_matches(words, text, start) if m[3]]
    if not found:
        return None
    m = max(found, key=lambda m: (m[2], -m[0]))
    return m[0], m[1]


def back_over(lead: str, text: str, offset: int) -> int:
    """A match's start moved back over the short words printed before its first word (lead: "in a",
    too short to be matched themselves) when the text has them there too."""
    lead = re.sub(r"\s+", " ", lead).strip()
    if not lead or not re.search(r"[A-Za-z]", lead):
        return offset
    before = re.sub(r"\s+", " ", text[:offset]).rstrip()
    if not before.endswith(lead) or len(before) != len(text[:offset].rstrip()):
        return offset   # (not there, or spaced differently: left as it is)
    return len(before) - len(lead)


def lead_of(printed: str) -> str:
    """What's printed before the first word long enough to match (back_over)."""
    m = WORD.search(printed)
    return printed[:m.start()] if m else ""


def column(m: dict, half: float | None) -> int:
    """Which column a marker is in (0, or 1 for the right-hand one): half, the page's middle (points)
    on two-column pages, else None (one column)."""
    return 1 if half and float(m.get("x", 0)) > half else 0


def moved_figures(markers: list[dict], landed: list[dict], top: float, half: float | None = None) -> list[dict]:
    """The figures that print away from where they sit in the text, having gone to the top or
    bottom of a page so the text fills it: [{"id" (the figure's place in the document), "page",
    "where": "top" | "bottom"}]. markers: where each block's place in the text landed ({id, page,
    x, y}; a figure's own is where the text had reached); landed: where each figure itself is.
    half: the page's middle on two-column pages (a figure is compared within its column; one across
    both columns, at a page's top or bottom, counts as moved)."""
    at = {m["id"]: m for m in markers}
    ids = sorted(at)
    out = []
    for f in landed:
        anchor = at.get(f["id"])
        if anchor is None:
            continue
        after = next((at[i] for i in ids if i > f["id"]), None)   # (the text that follows it in the document)
        same = lambda m: m["page"] == f["page"] and column(m, half) == column(f, half)   # noqa: E731
        if same(anchor) and f["y"] >= anchor["y"] - 2 and not (after and same(after) and after["y"] < f["y"]):
            continue   # (it's where it was placed: the text before it above, the text after it below)
        up = (f["page"], column(f, half), f["y"]) < (anchor["page"], column(anchor, half), anchor["y"])
        where = "top" if f["y"] <= top + 30 or up else "bottom"
        out.append({"id": f["id"], "page": f["page"], "where": where})
    return out


def block_places(markers: list[dict], moved: set, half: float | None = None, cols: dict | None = None) -> list[list]:
    """Where the text of each block starts on the pages, for a figure to be dropped between two (figuredrag.js):
    [[id, page, column (0, 1; None: across the page), y (points from its top)]]. Not the figures and tables
    moved elsewhere (moved): their marks are where the text was. cols: where the columns start and end
    ({"start": (page, y), "end": (page, y)}), on two-column pages."""
    start, end = (cols or {}).get("start"), (cols or {}).get("end")
    out = []
    for m in markers:
        if m["id"] in moved:
            continue
        at = (m["page"], float(m["y"]))
        # (what follows the columns starts a page of its own: templates/screen.typ prose-columns)
        inside = bool(half and start and at >= (start[0], start[1] - 2) and (not end or at[0] <= end[0]))
        out.append([m["id"], m["page"], column(m, half) if inside else None, round(at[1], 1)])
    return out


def with_boxes(floats: list[dict], boxes: dict) -> list[dict]:
    """The moved figures with where each printed on its page: "top" and "bottom" (points from the
    page's top, legend included) and "wide" (across both columns), from its box (float_boxes, by id),
    for Print Layout to mark the place on that page's sheet. A figure with no box is left as it is."""
    out = []
    for f in floats:
        b = boxes.get(f["id"])
        out.append({**f, "x": round(b["x"], 1), "top": round(b["top"], 1), "bottom": round(b["bottom"], 1), "wide": b["wide"]} if b else dict(f))
    return out


def text_under(pm: dict, f: dict, chars: list[tuple]) -> dict | None:
    """Where the text printed just under a moved figure carries on in the document, when text is
    printed above it too (a figure moved up to a page, under the text that starts it: the bioRxiv
    template's columns start above it): {"id", "offset"}, the start of the first line under it in its
    column (the left-hand one for a figure across both), as page_spot finds a line. None when the
    figure is at the page's top (nothing above it) or nothing is printed under it. pm: the page map
    (Renderer.maps); f: the figure (with_boxes); chars: its page's characters (pdf.chars)."""
    half, (top, bottom, left, _right) = pm["half"], pm["margins"]
    if f.get("top") is None or f["top"] <= top + 30:
        return None
    page = f["page"]
    _w, h = pm["sizes"][page - 1]
    col = 0 if not half or f.get("wide") else column(f, half)
    lines = page_lines(chars or [], half, [b for b in pm["boxes"] if b["page"] == page])
    under = [ln for ln in lines if ln["col"] == col and ln["top"] >= f["bottom"] - 1 and ln["bottom"] <= h - bottom + 2]
    if not under:
        return None
    ln = under[0]
    spot = page_spot(pm, page, (half + 20) if col else left + 20, (ln["top"] + ln["bottom"]) / 2, chars)
    return {"id": spot["id"], "offset": spot.get("offset") or 0} if spot.get("kind") == "text" and spot.get("id") is not None else None


def settle_under_text(pm: dict, f: dict, chars: list[tuple]) -> dict:
    """A moved figure printed under the text that starts its page (moved_figures calls it "top", as
    it moved up): with text printed under it too, "under" (text_under: where Print Layout marks it);
    down to the page's foot, "where": "bottom". f is changed and returned."""
    under = text_under(pm, f, chars)
    if under:
        f["under"] = under
    elif f.get("bottom") is not None and f["bottom"] >= pm["sizes"][f["page"] - 1][1] - pm["margins"][1] - 30:
        f["where"] = "bottom"
    return f


def block_box(pm: dict, mk: dict, chars: list[tuple]) -> list[float]:
    """Where a block that isn't a figure's or table's box printed (a heading, an equation; a table that
    runs on to the next page): [x0, top, x1, bottom], points from its page's top left, across its
    column. pm: the page map (Renderer.maps); mk: the block's mark in its flow ({id, page, x, y});
    chars: its page's characters (pdf.chars). It runs from its mark to the next block's mark in that
    column, or to the foot of the column; tightened to the lines printed there, when there are any."""
    half, (top, bottom, left, right) = pm["half"], pm["margins"]
    page, col = mk["page"], column(mk, half)
    w, h = pm["sizes"][page - 1]
    x0, x1 = ((half, w - right) if col else (left, half)) if half else (left, w - right)
    y0 = float(mk["y"])
    later = [m for m in pm["flow"] if m["page"] == page and column(m, half) == col and float(m["y"]) > y0 + 0.5]
    y1 = min((float(m["y"]) for m in later), default=h - bottom)
    lines = [ln for ln in page_lines(chars or [], half, [b for b in pm["boxes"] if b["page"] == page])
             if ln["col"] == col and ln["top"] >= y0 - 2 and ln["bottom"] <= y1 + 2]
    if lines:
        y0, y1 = min(ln["top"] for ln in lines), max(ln["bottom"] for ln in lines)
    return [round(x0, 1), round(y0, 1), round(x1, 1), round(max(y1, y0 + 1), 1)]


def float_boxes(landed: list[dict], ends: list[dict]) -> list[dict]:
    """Where each figure and table printed, as boxes: [{"id", "page", "x", "top", "bottom", "wide",
    "again"}]. landed: the marks at their tops (<flt>), ends: at their ends (<fle>, with "pad", the
    room below the mark its last line takes). A table that runs on to the next page has no box (it's
    in the text, and its rows are found as text are). A figure shown again at the end ("again": a
    house template's copy) has a box of its own. A List of Figures prints the legends again, marks
    and all: each top is paired with the end nearest below it on its own page."""
    by_end: dict = {}
    for e in ends:
        by_end.setdefault((e.get("id"), bool(e.get("again"))), []).append(e)
    out: dict = {}
    for f in landed:
        k = (f.get("id"), bool(f.get("again")))
        for e in by_end.get(k, []):
            if e["page"] != f["page"] or e["y"] < f["y"] - 1:
                continue
            box = {"id": k[0], "page": f["page"], "x": float(f.get("x", 0)), "top": float(f["y"]),
                   "bottom": float(e["y"]) + float(e.get("pad") or 0), "wide": bool(f.get("wide")), "again": k[1]}
            have = out.get(k)
            if have is None or box["bottom"] - box["top"] < have["bottom"] - have["top"]:
                out[k] = box
    return list(out.values())


def in_box(b: dict, x: float, y: float, half: float | None) -> bool:
    """Whether a point (points from the page's top left) is on a figure's or table's box: across the
    text (or its column, on two-column pages; across both for a wide one)."""
    if not (b["top"] - 2 <= y <= b["bottom"] + 2):
        return False
    return not half or b["wide"] or column(b, half) == (1 if x > half else 0)


def _fold(ch: str) -> str:
    """A character as legend_part compares it: nothing for spaces and hyphens (a word hyphenated
    across lines, a dash typeset another way), ligatures opened out, in lower case."""
    import unicodedata
    if ch.isspace() or ch in "-\u00ad\u2010\u2011\u2012\u2013\u2014\u2212":
        return ""
    return unicodedata.normalize("NFKC", ch).lower()


def legend_part(box: dict, chars: list[tuple], half: float | None, parts: list[str], which: int, upto: int | None = None) -> list[list[float]]:
    """Where one part of a figure's legend printed on its page: its lines' rectangles [[x0, top, x1,
    bottom], ...] (points from the page's top left), [] when it isn't found. box: the figure's box
    (float_boxes), its picture and legend; chars: its page's characters (pdf.chars); parts: the
    legend's text cut at its panel labels, as the editor has it (parts[0] before the first label,
    parts[i] the words after label i, the label itself left out: it prints in the journal's way,
    "(b)", "b", "B"); which: the part wanted (upto: through that later part too, for "Fig. 2b–d").
    Its rectangles run from just after the part before it (so its label is in them) to the last
    character of the last part. Found in order, part by part, by its first and
    last characters (spaces and hyphens aside; an object such as a citation, sent as U+FFFC, prints
    as something else, so only the text either side of it is looked for)."""
    upto = which if upto is None else max(which, min(int(upto), len(parts) - 1))
    if not 0 <= which < len(parts):
        return []
    col = None if not half or box.get("wide") else column(box, half)
    inside = [c for c in chars if c[0] not in "\r\n" and box["top"] - 1 <= c[5] <= box["bottom"] + 1
              and (col is None or (1 if c[4] > half else 0) == col)]
    # (the legend's lines in reading order: a baseline within a third of the letters' size is a line)
    inside.sort(key=lambda c: (c[5], c[4]))
    lines: list[list[tuple]] = []
    for c in inside:
        if lines and abs(c[5] - lines[-1][0][5]) <= max(1.5, c[2] / 3):
            lines[-1].append(c)
        else:
            lines.append([c])
    stream: list[str] = []   # (one folded character each, with the line and the character it came from)
    where: list[tuple] = []
    for li, ln in enumerate(lines):
        ln.sort(key=lambda c: c[4])
        for k, c in enumerate(ln):
            # (where the character ends: the next one's start on its line, at most about its width)
            right = c[4] + c[2] * 0.55
            if k + 1 < len(ln):
                right = min(right, ln[k + 1][4] - 0.2)
            for f in _fold(c[0]):
                stream.append(f)
                where.append((li, c, max(right, c[4] + 0.5)))
    text = "".join(stream)

    def pieces(part: str) -> list[str]:
        return [x for x in ("".join(_fold(ch) for ch in seg) for seg in part.split("\ufffc")) if x]

    def find(part: str, start: int) -> tuple | None:
        """(first, last) of a part's characters in the stream from start, or None."""
        ps = pieces(part)
        if not ps:
            return None
        head, tail = ps[0][:24], ps[-1][-24:]
        a = text.find(head, start)
        if a < 0 or (len(head) < 3 and a > start + 4):   # (a word or two this short: only just after the part before)
            return None
        b = text.find(tail, a + len(head) - len(tail) if len(ps) == 1 else a + len(head))
        if b < 0 or (len(ps) == 1 and b - a > len(ps[0]) * 1.5 + 40):
            b = a + len(head) - len(tail)
        return a, b + len(tail) - 1

    at, spans = 0, []
    for part in parts[:upto + 1]:
        got = find(part, at)
        spans.append(got)
        if got:
            at = got[1] + 1
    got = spans[which]
    if not got:
        return []
    end = next((s for s in reversed(spans[which:upto + 1]) if s), got)[1]
    prev = next((s for s in reversed(spans[:which]) if s), None)
    first = prev[1] + 1 if prev and which else got[0]
    if which and not prev:   # (the part before it not found: its label is the few characters before it)
        first = max(0, got[0] - 4)
    rects: dict[int, list[float]] = {}
    for k in range(first, end + 1):
        li, c, x1 = where[k]
        r = rects.get(li)
        x0 = c[4]
        top, bottom = c[5] - c[2] * 0.8, c[5] + c[2] * 0.25
        rects[li] = [min(r[0], x0), min(r[1], top), max(r[2], x1), max(r[3], bottom)] if r else [x0, top, x1, bottom]
    return [[round(v, 1) for v in rects[li]] for li in sorted(rects)]


def page_lines(chars: list[tuple], half: float | None, boxes: list[dict] = ()) -> list[dict]:
    """The lines of text printed on a page, in reading order (the left-hand column first, on two-column
    pages), leaving out the figures and tables (boxes): [{"col", "top", "bottom", "left", "right" (about: its last character's
    left edge and 0.6 of its size), "text"}]. chars: the
    page's characters ((char, font, size, weight, x, y of its baseline), as pdf.chars gives them)."""
    cols: dict[int, list] = {}
    for c in chars:
        if c[0] in "\r\n":
            continue
        col = 1 if half and c[4] > half else 0
        if any(b["top"] - 1 <= c[5] <= b["bottom"] + 1 and (not half or b["wide"] or column(b, half) == col) for b in boxes):
            continue
        cols.setdefault(col, []).append(c)
    out = []
    for col in sorted(cols):
        # (by baseline; then a superscript or subscript, smaller and a little off it, put on its line)
        groups: list[list] = []
        for c in sorted(cols[col], key=lambda c: (c[5], c[4])):
            if groups and c[5] - groups[-1][-1][5] <= 0.35 * max(c[2], 4):
                groups[-1].append(c)
            else:
                groups.append([c])
        size = lambda g: max(c[2] for c in g)   # noqa: E731
        base = lambda g: max(c[5] for c in g if c[2] >= 0.85 * size(g))   # noqa: E731
        lines = [g for g in groups if not any(size(o) * 0.85 > size(g) and abs(base(o) - base(g)) <= 0.8 * size(o) for o in groups)]
        for g in groups:
            if not any(g is ln for ln in lines):
                host = min((ln for ln in lines if abs(base(ln) - base(g)) <= 0.8 * size(ln)), key=lambda ln: abs(base(ln) - base(g)), default=None)
                if host is not None:
                    host.extend(g)
                else:
                    lines.append(g)
        lines.sort(key=base)
        for ln in lines:
            b, sz = base(ln), size(ln)
            out.append({"col": col, "top": b - 0.85 * sz, "bottom": b + 0.3 * sz, "left": min(c[4] for c in ln),
                        "right": max(c[4] + 0.6 * c[2] for c in ln if c[0].strip()) if any(c[0].strip() for c in ln) else min(c[4] for c in ln),
                        "text": "".join(c[0] for c in sorted(ln, key=lambda c: c[4]))})
    return out


def line_at(lines: list[dict], col: int, y: float, reach: float = 4.0) -> int | None:
    """Which of a page's lines (page_lines) is printed at height y in a column: its index, or None
    when none is within `reach` points (between paragraphs, say)."""
    best, gap = None, reach
    for i, ln in enumerate(lines):
        if ln["col"] != col:
            continue
        d = 0.0 if ln["top"] <= y <= ln["bottom"] else min(abs(y - ln["top"]), abs(y - ln["bottom"]))
        if d <= gap:
            best, gap = i, d
    return best


def page_spot(pm: dict, page: int, x: float, y: float, chars: list[tuple] | None) -> dict:
    """What's printed at a point on a page (points from its top left), as a place in the document:
    {"id" (a block's or a figure's or table's place, as the render was sent), "offset" (in the block's
    text, for a line), "end" (the line's end, or None), "kind": "float" (a figure or table), "text"
    (a line of a paragraph, heading, cell...), "block" (the block, the line not found) or "top" (the
    page's top: a click in its margins)}. pm: the page map a render keeps (Renderer.maps)."""
    half, (top, bottom, left, right) = pm["half"], pm["margins"]
    w, h = pm["sizes"][page - 1]
    boxes = [b for b in pm["boxes"] if b["page"] == page]
    start = next((s for s in pm["starts"] if s["page"] == page), {"page": page, "id": None, "offset": 0})

    def page_top() -> dict:
        if start.get("float") is not None:
            return {"id": start["float"], "offset": 0, "end": None, "kind": "float"}
        return {"id": start.get("id"), "offset": start.get("offset") or 0, "end": None, "kind": "top"}

    # (the margins, or above or below the text: the page's top)
    if x < left - 2 or x > w - right + 2 or y < top - 2 or y > h - bottom + 2:
        return page_top()
    for b in sorted(boxes, key=lambda b: b["top"]):
        if in_box(b, x, y, half):
            return {"id": b["id"], "offset": 0, "end": None, "kind": "float"}
    col = 1 if half and x > half else 0
    lines = page_lines(chars or [], half, boxes)
    li = line_at(lines, col, y)
    line = lines[li] if li is not None else None
    line_top = line["top"] if line else y
    # The blocks the line may be in: the one begun last before it in reading order (the same column
    # first), then the one begun last above it on the page (a line across both columns), then the
    # one the page starts in, and the next one (its first line, clicked just above its mark)
    flow = pm["flow"]
    key = lambda m: (m["page"], column(m, half), m["y"])   # noqa: E731
    here = (page, col, line_top + 3)
    before = [m for m in flow if key(m) <= here]
    above = [m for m in flow if m["page"] == page and m["y"] <= line_top + 3]
    after = [m for m in flow if key(m) > here]
    marks = {}
    for m in ([max(before, key=key)] if before else []) + ([max(above, key=lambda m: (m["y"], column(m, half)))] if above else []):
        marks.setdefault(m["id"], m)
    cands = list(marks)
    if start.get("id") is not None and start["id"] not in marks:
        cands.append(start["id"])
    if after:
        cands.append(min(after, key=key)["id"])
    # (above the page's first block: the title, the authors; unless the line is that block's first)
    above_all = not before or (not above and start.get("id") is None)
    texts = pm["texts"]

    def guess(bid) -> int:
        """Where in the block the line should be: its lines on this page before the clicked one, counted
        from the block's mark (or from the page's top, for the block the page starts partway through)."""
        lo = (start.get("offset") or 0) if bid == start.get("id") else 0
        if bid not in marks and bid != start.get("id"):
            return 0   # (the next block: its first line)
        m = marks.get(bid)
        at = (column(m, half), m["y"]) if m and m["page"] == page else (0, top)
        return lo + sum(len(ln["text"]) for k, ln in enumerate(lines) if k != li and (ln["col"], ln["top"] + 3) >= at and (ln["col"], ln["top"]) < (col, line_top))

    if line:
        words = WORD.findall(line["text"])
        lead = lead_of(line["text"])
        for bid in cands:
            text = texts.get(bid, "")
            # (in the block the page starts partway through: after where the page starts)
            lo = (start.get("offset") or 0) if bid == start.get("id") else 0
            good = [m for m in word_matches(words, text, lo) if m[3]] or ([m for m in word_matches(words, text) if m[3]] if lo else [])
            # (the places with the most of its words; the same words more than once in a block: the
            # place the lines count to)
            good = [m for m in good if m[2] == max(o[2] for o in good)]
            if good:
                g = guess(bid)
                m = min(good, key=lambda m: (abs(m[0] - g), m[0]))
                return {"id": bid, "offset": back_over(lead, text, m[0]), "end": m[1], "kind": "text"}
        # (a line of mostly citations: some of its words, nearest where the line should be; or that
        # place itself, at a word's start)
        if not above_all:
            bid = next(iter(marks), cands[0])
            text, g = texts.get(bid, ""), guess(bid)
            lo = (start.get("offset") or 0) if bid == start.get("id") else 0
            seen = word_matches(words, text, lo)
            weak = [m for m in seen if m[2] >= min(2, len(words))] or seen
            if weak:
                m = min(weak, key=lambda m: abs(m[0] - g))
                return {"id": bid, "offset": back_over(lead, text, m[0]), "end": m[1], "kind": "text"}
            if lo < g < len(text):
                while g > lo and text[g - 1].isalnum():
                    g -= 1
                return {"id": bid, "offset": g, "end": None, "kind": "text"}
    if above_all or not cands:
        return page_top()
    bid = cands[0]
    off = (start.get("offset") or 0) if bid == start.get("id") else 0
    return {"id": bid, "offset": off, "end": None, "kind": "block"}


def two_column_half(j: dict) -> float | None:
    """The page's middle (points) for a template in two columns (look.columns), else None."""
    if int(((j.get("look") or {}).get("columns") or {}).get("count") or 1) < 2:
        return None
    return j["page"]["width_mm"] / MM_PER_PT / 2


FIGURE_AWAY = "This picture isn’t in this copy"   # (as the editor says it: nodeviews.js)


class Renderer:
    def __init__(self, workspace):
        self.ws = workspace
        self.main = os.path.join(workspace.dir, "main.typ")
        self.compiler = None
        self.lock = threading.Lock()
        self.rev = 0
        self.pdf: bytes | None = None
        self.sizes: list[tuple[float, float]] = []
        self.keys: dict[int, str] = {}
        self.pngs: OrderedDict = OrderedDict()   # (page key, scale) -> PNG bytes, newest last
        self.last_source = None
        self.placed: list[dict] = []   # (how each figure given a place came out: placing.settle)
        self.last_refs = None
        self.maps: dict[int, dict] = {}   # rev -> what's where on its pages (spot)
        self.closed = False   # (its document closed: no more renders, close)

    def close(self) -> None:
        """Its document closed (Workspace.close, before its folder goes): a render under way finishes
        first, and none starts after (render answers {"closed": True}), so closing or switching
        documents quickly never leaves a render writing into a folder that's gone."""
        with self.lock:
            self.closed = True

    def _references(self, references: list, cites: bool, csl: str | None = None, names: str | None = None) -> str | None:
        """The reference list as a file pandoc's citeproc reads, when the document cites anything: as
        the style csl should read it (pandoc_io.style_references; the document's records unchanged)."""
        if not cites or not references:
            return None
        path = os.path.join(self.ws.dir, "references.json")
        text = json.dumps([references, csl, names])
        if text != self.last_refs:
            pandoc_io.write_style_references(path, references, csl, names)
            self.last_refs = text
        return path

    def typst_source(self, pandoc_doc: dict, settings: dict, references: list) -> str:
        from .journals import document_styles, heading_numbering, running_head, typst_variables
        key = current_key(settings.get("journal")) or "nature"
        j = journal(key)
        from .refprep import journal_names
        refs = self._references(references, bool(settings.get("cites")), j["csl"], journal_names(settings, j))
        look = j.get("look") or {}
        head = running_head(pandoc_doc.get("meta", {})) if look.get("running-head") else None
        logo = self._template_file(j, look["header-logo"]) if look.get("header-logo") else None
        variables = typst_variables(key, bool(settings.get("submission")), document_styles(settings, key), head, logo, settings.get("look"))
        variables["hyphenate"] = bool(settings.get("hyphenate"))   # (Layout ▸ Hyphenate: no word broken with a hyphen unless it's on)
        numbered, _ = heading_numbering(settings)
        return self._figures_away(pandoc_doc, pandoc_io.json_to_typst(pandoc_doc, key, variables, refs, j["csl"] if refs else None, cwd=self.ws.dir,
                                                                      numbering="on" if numbered else "off", ragged=bool(settings.get("raggedRight"))))

    def _figures_away(self, pandoc_doc: dict, source: str) -> str:
        """The source with a frame of each picture's size, which says so, where the picture isn't in this copy of the
        document: a co-author's figures aren't sent to someone who joined by a link (editor/src/writetogether.js)."""
        lacks = {n for n in re.findall(r'truesize\("assets/([^"]+)"', source) if not os.path.isfile(os.path.join(self.ws.assets, n))}
        if not lacks:
            return source
        from .exporting import _images, _mm
        images: list = []
        _images(pandoc_doc, images)
        folder = os.path.join(self.ws.dir, "figures-away")
        os.makedirs(folder, exist_ok=True)
        for name in sorted(lacks):
            kv = next((dict(img["c"][0][2]) for img in images if img["c"][2][0] == f"assets/{name}"), {})
            w = _mm(kv.get("width")) or 80.0
            h = _mm(kv.get("height")) or w * 0.6
            file = re.sub(r"\W+", "-", name) + f"-{w:.0f}x{h:.0f}.svg"
            size = min(3.2, w / 17)
            with open(os.path.join(folder, file), "w", encoding="utf-8") as fh:
                fh.write(f'<svg xmlns="http://www.w3.org/2000/svg" width="{w:.3f}mm" height="{h:.3f}mm" viewBox="0 0 {w:.3f} {h:.3f}">'
                         f'<rect x="0.2" y="0.2" width="{w - 0.4:.3f}" height="{h - 0.4:.3f}" fill="#f4f4f4" stroke="#999" stroke-width="0.25" stroke-dasharray="1.5 1"/>'
                         f'<text x="{w / 2:.3f}" y="{h / 2:.3f}" text-anchor="middle" font-family="Helvetica, Arial, Liberation Sans, sans-serif" font-size="{size:.2f}" fill="#555">'
                         f"{FIGURE_AWAY}</text></svg>\n")
            source = source.replace(f'truesize("assets/{name}"', f'truesize("figures-away/{file}"')
        return source

    def _template_file(self, j: dict, name: str) -> str | None:
        """A file from a template's folder (a logo), copied into the document's folder, where
        Typst can read it: its path there."""
        src = os.path.join(j["latex"], name)
        if not os.path.isfile(src):
            return None
        folder = os.path.join(self.ws.dir, "template-assets")
        os.makedirs(folder, exist_ok=True)
        dst = os.path.join(folder, name)
        if not os.path.exists(dst):
            shutil.copyfile(src, dst)
        return f"template-assets/{name}"

    def render(self, pandoc_doc: dict, blocks: list[dict], settings: dict, references: list) -> dict:
        import typst
        with self.lock:
            if self.closed:
                return {"closed": True}
            t0 = time.perf_counter()
            try:
                source = self.typst_source(pandoc_doc, settings, references)
            except pandoc_io.PandocError as exc:
                return {"error": f"Couldn't prepare the pages: {exc}"}
            t1 = time.perf_counter()
            if source != self.last_source:
                with open(self.main, "w", encoding="utf-8") as fh:
                    fh.write(source)
                self.last_source = source
                self.placed = []
            else:
                source = None   # (the same again: the file has it, its figures placed)
            if self.compiler is None:
                self.compiler = typst.Compiler(self.main, root=self.ws.dir)
            try:
                if source is not None and placing.is_placed(source):   # (figures given a place on the page: placing.py)
                    self.placed = self._settle(source, settings)
                pdf = self.compiler.compile(format="pdf")
            except Exception as exc:   # typst.TypstError: the message says what and where
                source, self.last_source = self.last_source, None   # (tried again next time, whatever the file holds)
                # Kept outside the document's folder, for finding out what went wrong
                from .constants import CACHE_DIR
                try:
                    with open(os.path.join(CACHE_DIR, "last-typst-error.typ"), "w", encoding="utf-8") as fh:
                        fh.write(f"// {exc}\n" + source)
                except OSError:
                    pass
                return {"error": f"Couldn't typeset the pages: {exc}"}
            t2 = time.perf_counter()
            try:
                markers = json.loads(self.compiler.query("<blk>", field="value") or "[]")
            except Exception:   # noqa: BLE001 (no markers: page starts unknown, pages still shown)
                markers = []
            try:   # (where each figure and table landed: the filter's <flt> markers at their tops, <fle> at their ends)
                landed = json.loads(self.compiler.query("<flt>", field="value") or "[]")
                ends = json.loads(self.compiler.query("<fle>", field="value") or "[]")
            except Exception:   # noqa: BLE001 (not known: no notes on the figures)
                landed, ends = [], []
            j = journal(settings.get("journal"))
            half = two_column_half(j)
            boxes = float_boxes(landed, ends)
            # (each once, at its box's top: a List of Figures prints the legends again, marks and all;
            # a copy at the end isn't the figure)
            first = {b["id"]: b for b in boxes if not b["again"]}
            once: dict = {}
            for f in landed:
                if f.get("again"):
                    continue
                b = first.get(f["id"])
                once.setdefault(f["id"], {**f, "page": b["page"], "y": b["top"], "x": b["x"]} if b else f)
            top = j["page"]["margin_mm"]["top"] / MM_PER_PT
            floats = with_boxes(moved_figures(markers, list(once.values()), top, half), first)
            # (one given a position is at its top or bottom, wherever that is from its place in the text; one
            # that landed as it would have been typed there isn't away from it)
            asked = {p["pos"]: p["where"] for p in self.placed if p["where"] != "here"}
            floats = [{**f, "where": asked.get(f["id"], f["where"])} for f in floats]
            moved = {f["id"] for f in floats}
            try:   # (where the two columns start and end, on a two-column template's pages)
                cols = {c["at"]: (c["page"], float(c["y"])) for c in json.loads(self.compiler.query("<pcol>", field="value") or "[]")}
            except Exception:   # noqa: BLE001 (not known: no second columns marked)
                cols = {}
            pages, starts, seconds = self._layout(pdf, markers, blocks, j, half, boxes, moved, cols)
            t3 = time.perf_counter()
            self.rev += 1
            self.pdf = pdf
            self.keys = {}
            # (what's where on the pages, for a click on one: spot; the one before kept too, for a click
            # on its pictures while these are on their way to the window)
            m = j["page"]["margin_mm"]
            self.maps[self.rev] = {"flow": [mk for mk in markers if mk["id"] not in moved], "boxes": boxes, "starts": starts,
                                   "texts": {b["id"]: b["text"] for b in blocks}, "half": half, "sizes": list(self.sizes), "pdf": pdf,
                                   "margins": (top, m["bottom"] / MM_PER_PT, m["left"] / MM_PER_PT, m["right"] / MM_PER_PT)}
            for old in [r for r in self.maps if r < self.rev - 1]:
                del self.maps[old]
            # (a figure moved up under the text that starts its page: where it really sits, for Print Layout)
            for f in floats:
                if f["where"] == "top" and f["id"] not in asked and f.get("top") is not None and f["top"] > top + 30:
                    try:
                        settle_under_text(self.maps[self.rev], f, _pdf.chars(pdf, f["page"]))
                    except Exception:   # noqa: BLE001 (not known: the mark goes at the page's top)
                        pass
            return {"rev": self.rev, "pages": pages, "starts": starts, "floats": floats, "columns": seconds, "placed": self.placed,
                    # (each figure and table on its page, and the pages' margins, in points: dragging a figure
                    # on the typeset pages, figuredrag.js)
                    "figures": [{k: round(b[k], 1) if isinstance(b[k], float) else b[k] for k in ("id", "page", "x", "top", "bottom", "wide")}
                                for b in boxes if not b["again"]],
                    "sheet": {"margins": [round(x, 1) for x in self.maps[self.rev]["margins"]], "half": half,
                              "sizes": [[round(w, 1), round(h, 1)] for w, h in self.sizes]},
                    "places": block_places(markers, moved, half, cols),
                    "ms": {"pandoc": round((t1 - t0) * 1000), "typst": round((t2 - t1) * 1000),
                           "map": round((t3 - t2) * 1000)}}

    def _settle(self, source: str, settings: dict) -> list[dict]:
        """The figures given a place put there (placing.settle), the pages' file written with them."""
        text, placed = placing.settle_or_leave(source, placing.layout_with(self.compiler, self.main), two_column_half(journal(settings.get("journal"))))
        with open(self.main, "w", encoding="utf-8") as fh:
            fh.write(text)
        return placed

    def placed_source(self, source: str, settings: dict, path: str) -> str:
        """A source for another file than the pages' own (the PDF, Word's places, a numbered copy), its
        figures put where they're asked to be, as on the pages; as it is when none has a place."""
        if not placing.is_placed(source):
            return source
        import typst
        with open(path, "w", encoding="utf-8") as fh:   # (there before the compiler reads it)
            fh.write(source)
        layout = placing.layout_with(typst.Compiler(path, root=self.ws.dir), path)
        return placing.settle_or_leave(source, layout, two_column_half(journal(settings.get("journal"))))[0]

    def _layout(self, pdf: bytes, markers: list[dict], blocks: list[dict], j: dict, half: float | None = None,
                boxes: list | None = None, moved: set | frozenset = frozenset(), cols: dict | None = None):
        """Page sizes, where each page starts and where each two-column page's second column starts:
        (pages, starts, seconds). A start: {"page", "id" (block), "offset" (in its text), "float" (the
        figure or table printed first, at its top, when one was moved there), "after" (true: after the
        block, for pages of what the editor doesn't show: the references, the figures repeated at
        the end)}; a second column's: {"page", "id", "offset"}. cols: where the two-column part starts
        and ends ({"start": (page, y), "end": (page, y)}, the filter's <pcol> marks), else None.
        half: the page's middle on two-column pages (the left-hand column read first). boxes: where
        the figures and tables printed (float_boxes); moved: the ones moved away from where they are
        in the text (their marks say where the text was, not where they are, and are left out). A
        figure's copy at the end (a house template's) counts as moved there."""
        m = j["page"]["margin_mm"]
        top, bottom = m["top"] / MM_PER_PT, m["bottom"] / MM_PER_PT
        left, right = m["left"] / MM_PER_PT, m["right"] / MM_PER_PT
        texts = {b["id"]: b["text"] for b in blocks}
        flow = [mk for mk in markers if mk["id"] not in moved]
        by_page: dict[int, list] = {}
        for mk in flow:
            by_page.setdefault(mk["page"], []).append(mk)
        self.sizes = _pdf.sizes(pdf)
        n = len(self.sizes)
        pages = [{"w": round(w * MM_PER_PT, 2), "h": round(h * MM_PER_PT, 2)} for w, h in self.sizes]
        # (figures and tables moved to the top of a page, across it or in its first column: printed
        # first there, and the page's text starts under them)
        ups: dict[int, list] = {}
        ups_all: dict[int, list] = {}   # (and those at the top of the second column, for it)
        for b in boxes or []:
            if (b["again"] or b["id"] in moved) and b["top"] <= top + 30:
                ups_all.setdefault(b["page"], []).append(b)
                if b["wide"] or column(b, half) == 0:
                    ups.setdefault(b["page"], []).append(b)
        # The text at the top of each page (its first column), above its first block's mark, under any
        # figure at its top: the end of a block begun on an earlier page, whose first words say where
        inside, plan = {}, []
        for p in range(2, n + 1):
            here = sorted(by_page.get(p, []), key=lambda x: (column(x, half), x["y"]))
            earlier = [x for x in flow if x["page"] < p]
            first = sorted(ups.get(p, []), key=lambda b: b["top"])
            text_top = max([top] + [b["bottom"] for b in first])
            w, h = self.sizes[p - 1]
            lead = next((x for x in here if column(x, half) == 0), None)
            low = lead["y"] - 1 if lead else h - bottom
            plan.append((p, here, earlier, first))
            if earlier and low > text_top + 2:
                inside[p] = (left - 1, h - low, half if half else w - right + 1, h - text_top + 2)
        texts_on = _pdf.text_bounded(pdf, inside) if inside else {}
        last_page = max((x["page"] for x in flow), default=0)
        starts = [{"page": 1, "id": None, "offset": 0}]
        prev = starts[0]
        for p, here, earlier, first in plan:
            words = WORD.findall(texts_on.get(p, ""))[:12]
            up = first[0]["id"] if first else None
            if words and earlier:
                last = max(earlier, key=lambda x: (x["page"], column(x, half), x["y"]))
                after = prev["offset"] if prev.get("id") == last["id"] and prev.get("offset") else 0
                text = texts.get(last["id"], "")
                found = match_words(words, text, after + 1 if after else 0)
                off = back_over(lead_of(texts_on.get(p, "")), text, found[0]) if found else after
                start = {"page": p, "id": last["id"], "offset": off, "exact": found is not None}
                if not found and p > last_page:
                    start.update(offset=0, after=True)   # (past the last block: the references, say)
            elif here:
                start = {"page": p, "id": here[0]["id"], "offset": 0}
            elif up is not None:
                start = {"page": p, "id": up, "offset": 0, "empty": True}   # (a page of figures: below)
            elif earlier:
                last = max(earlier, key=lambda x: (x["page"], column(x, half), x["y"]))
                start = {"page": p, "id": last["id"], "offset": prev["offset"] if prev.get("id") == last["id"] else 0, "exact": False}
            else:
                start = {"page": p, "id": None, "offset": 0}
            if up is not None:
                start["float"] = up
            starts.append(start)
            prev = start if not start.get("empty") else prev
        # A page of figures and no text: its break before its first figure, when that's between the
        # pages' around it in the text; else (the figure printed away from there) where the next
        # page's is. (A place in the text, roughly: its block's place and the offset in it.)
        at = lambda s: -1 if s.get("id") is None else s["id"] + 1 + (s.get("offset") or 0)   # noqa: E731
        for i, s in enumerate(starts):
            if not s.get("empty"):
                continue
            before = next((t for t in reversed(starts[:i]) if not t.get("empty")), starts[0])
            nxt = next((t for t in starts[i + 1:] if not t.get("empty")), None)
            if nxt is None and s["page"] > last_page and flow:   # (the figures repeated at the end)
                s.update(id=max(flow, key=lambda x: (x["page"], column(x, half), x["y"]))["id"], offset=0, after=True, exact=False)
            elif not (at(before) < s["id"] and (nxt is None or s["id"] < at(nxt))):
                use = nxt or before
                s.update(id=use["id"], offset=use["offset"], exact=use.get("exact", True), **({"after": True} if use.get("after") else {}))
        for s in starts:
            s.pop("empty", None)
        return pages, starts, self._second_columns(pdf, flow, texts, ups_all, starts, cols, half, (top, bottom, left, right))

    def _second_columns(self, pdf, flow, texts, ups, starts, cols, half, margins) -> list[dict]:
        """Where the second column starts on each two-column page: [{"page", "id", "offset", "exact"}],
        found as a page's start is (_layout): the first block begun in it, or the words at its top
        matched in the block carried on from the first column."""
        if not half or not cols or "start" not in cols:
            return []
        top, bottom, left, right = margins
        (p0, y0), (p1, _) = cols["start"], cols.get("end", (len(self.sizes), 0))
        key = lambda x: (x["page"], column(x, half), x["y"])   # noqa: E731
        inside, plan = {}, []
        for p in range(p0, min(p1, len(self.sizes)) + 1):
            w, h = self.sizes[p - 1]
            col_top = y0 if p == p0 else top
            col_top = max([col_top] + [b["bottom"] for b in ups.get(p, []) if b["wide"] or column(b, half) == 1])
            here = sorted([x for x in flow if x["page"] == p and column(x, half) == 1], key=lambda x: x["y"])
            low = here[0]["y"] - 1 if here else h - bottom
            before = [x for x in flow if key(x) < (p, 1, col_top)]
            plan.append((p, here, before))
            if before and low > col_top + 2:
                inside[p] = (half + 1, h - low, w - right + 1, h - col_top + 2)
        texts_on = _pdf.text_bounded(pdf, inside) if inside else {}
        out = []
        for p, here, before in plan:
            words = WORD.findall(texts_on.get(p, ""))[:12]
            if words and before:
                last = max(before, key=key)
                start = next((s for s in starts if s["page"] == p), {})
                lo = (start.get("offset") or 0) + 1 if start.get("id") == last["id"] else 0
                text = texts.get(last["id"], "")
                found = match_words(words, text, lo)
                if found:
                    out.append({"page": p, "id": last["id"], "offset": back_over(lead_of(texts_on.get(p, "")), text, found[0]), "exact": True})
                    continue
            if here:
                out.append({"page": p, "id": here[0]["id"], "offset": 0, "exact": True})
        return out

    def figure_place(self, rev: int | None, ids: list, parts: list[str] | None = None, which=0) -> dict | None:
        """Where a figure printed in the pages' render `rev` (None: the latest), to show it there (a
        cross-reference followed: panelrefs.js); a table, or (block_box) an equation or a heading, too: ids, the places it may have had when those pages were
        sent (the editor carries its place back through the changes since), the first with a box wins;
        parts and which: its legend cut at its panel labels and the part to mark (legend_part), or
        [first, last] the parts to mark.
        {"rev", "id", "page" (1 = first), "box": [x0, top, x1, bottom], "rects": [...] (the part's lines;
        [] when not found or not asked for), "w", "h" (the page's size, points)}; None when that
        render's map is gone or the figure isn't on its pages."""
        maps = self.maps
        pm = maps.get(rev) if rev is not None else (maps[max(maps)] if maps else None)
        if pm is None:
            return None
        want = list(ids or [])
        box = next((b for i in want for b in pm["boxes"] if b["id"] == i and not b["again"]), None)
        if box is None:
            # (an equation, a heading, a table that runs on to the next page: where its block printed)
            mk = next((m for i in want for m in pm["flow"] if m["id"] == i), None)
            if mk is None:
                return None
            try:
                chars = _pdf.chars(pm["pdf"], mk["page"])
            except Exception:   # noqa: BLE001 (its lines not known: from its mark to the next)
                chars = []
            w, h = pm["sizes"][mk["page"] - 1]
            return {"rev": rev if rev is not None else max(maps), "id": mk["id"], "page": mk["page"], "w": w, "h": h,
                    "box": block_box(pm, mk, chars), "rects": []}
        page = box["page"]
        w, h = pm["sizes"][page - 1]
        half, (_top, _bottom, left, right) = pm["half"], pm["margins"]
        if half and not box["wide"]:
            x0, x1 = (half, w - right) if column(box, half) else (left, half)
        else:
            x0, x1 = left, w - right
        rects: list = []
        if parts:
            try:
                a, b = (which[0], which[-1]) if isinstance(which, (list, tuple)) and which else (which, which)
                rects = legend_part(box, _pdf.chars(pm["pdf"], page), half, list(parts), int(a), int(b))
            except Exception:   # noqa: BLE001 (the part isn't known: the figure is)
                rects = []
        return {"rev": rev if rev is not None else max(maps), "id": box["id"], "page": page, "w": w, "h": h,
                "box": [round(x0, 1), round(box["top"], 1), round(x1, 1), round(box["bottom"], 1)], "rects": rects}

    def spot(self, rev: int | None, index: int, fx: float, fy: float) -> dict | None:
        """What's at a point clicked on a page of the pages' render `rev` (None: the latest): index, the
        page (0 = first); fx, fy, the point as a share of the page's width and height from its top
        left. page_spot's answer with "rev", or None when that render's map is gone."""
        maps = self.maps
        pm = maps.get(rev) if rev is not None else (maps[max(maps)] if maps else None)
        if pm is None or not 0 <= index < len(pm["sizes"]):
            return None
        w, h = pm["sizes"][index]
        try:
            chars = _pdf.chars(pm["pdf"], index + 1)
        except Exception:   # noqa: BLE001 (the line isn't known: the block is)
            chars = None
        return {**page_spot(pm, index + 1, fx * w, fy * h, chars), "rev": rev if rev is not None else max(maps)}

    # Pictures of pages, drawn on request and reused while a page doesn't change
    def _page_key(self, index: int) -> str:
        if index in self.keys:
            return self.keys[index]
        import pikepdf
        h = hashlib.sha1()
        with pikepdf.open(io.BytesIO(self.pdf)) as pdf:
            page = pdf.pages[index]
            h.update(repr(page.mediabox).encode())
            contents = page.obj.get("/Contents")
            items = contents if isinstance(contents, pikepdf.Array) else [contents] if contents is not None else []
            for c in items:
                h.update(c.read_raw_bytes())
            xobjects = page.obj.get("/Resources", {}).get("/XObject", {})
            for name in sorted(xobjects.keys()):
                x = xobjects[name]
                raw = x.read_raw_bytes()
                h.update(f"{name}:{len(raw)}:".encode() + raw[:4096])
        self.keys[index] = h.hexdigest()
        return self.keys[index]

    def page_png(self, rev: int, index: int, scale: float) -> bytes | None:
        with self.lock:
            if self.pdf is None or index < 0 or index >= len(self.sizes):
                return None
            scale = min(max(scale, 0.2), 6.0)
            key = (self._page_key(index), round(scale, 2))
            if key in self.pngs:
                self.pngs.move_to_end(key)
                return self.pngs[key]
            data = _pdf.render_png(self.pdf, index + 1, scale=scale)
            self.pngs[key] = data
            while len(self.pngs) > 240:
                self.pngs.popitem(last=False)
            return data


# Line numbers for a Response to Reviewers (editor/src/app.js): where each passage it refers to lands
# in the manuscript's line-numbered copy, typeset on its own (lines numbered and double-spaced, as
# the Submission Package's copy is; the supplement, a file of its own, left out)
def line_numbers(ws, pandoc_doc: dict, settings: dict, references: list) -> dict:
    """{passage id: {"from", "to" (line numbers), "page"}} in the line-numbered copy."""
    import copy

    import typst
    doc = copy.deepcopy(pandoc_doc)
    doc.setdefault("meta", {})["prose-linerefs"] = {"t": "MetaString", "c": "true"}
    doc["blocks"] = [b for b in doc.get("blocks", []) if not (b.get("t") == "Div" and "supplement" in (b["c"][0][1] or []))]
    s = {**settings, "submission": True}
    if ws.renderer is None:
        ws.renderer = Renderer(ws)
    with ws.renderer.lock:   # (typst_source writes the document's references file, shared with the pages)
        source = ws.renderer.typst_source(doc, s, references)
    path = os.path.join(ws.dir, "lines.typ")
    source = ws.renderer.placed_source(source, s, path)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(source)
    compiler = typst.Compiler(path, root=ws.dir)   # (a compiler of its own: the pages' is left alone)
    pdf = compiler.compile(format="pdf")
    marks = json.loads(compiler.query("<lr>", field="value") or "[]")
    j = journal(settings.get("journal"))
    left = j["page"]["margin_mm"]["left"] / MM_PER_PT
    found: dict[str, dict] = {}
    want = sorted({int(mk["page"]) for mk in marks})
    pages = _pdf.margin_numbers(pdf, want, left)
    # (two columns: the right-hand column's numbers are down the right margin)
    half = two_column_half(j)
    right = _pdf.margin_numbers(pdf, want, left, j["page"]["width_mm"] / MM_PER_PT - j["page"]["margin_mm"]["right"] / MM_PER_PT) if half else {}
    for mk in marks:
        p = int(mk["page"])
        nums = right[p] if half and column(mk, half) else pages[p]
        if not nums:
            continue
        # (the line whose middle is nearest: a marker sits within a few points of it)
        y = float(mk["y"])
        n = min(nums, key=lambda x: abs(x[1] - y))[0]
        e = found.setdefault(mk["id"], {"page": p})
        if mk.get("at") == "start":
            e["from"], e["page"] = n, p
        else:
            e["to"] = n
    for e in found.values():
        e.setdefault("from", e.get("to"))
        e.setdefault("to", e.get("from"))
    return found
