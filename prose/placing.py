"""Figures given a place on the page (right-click a figure ▸ Position on Page): the top or bottom of
a page, a page by its number, a column; and Here in a chosen column.

Typst floats a figure in the page and column that its place in the text falls in. So a figure is put
where it's wanted by moving that place: the filter (prose.lua, section 9b) marks places all through
the text, and a layout of the pages says on which page and in which column each is; the figure goes in
with a place in the column wanted, and Typst floats it to that column's top or bottom.

What goes in on one page moves the text after it, never the text before it. So the figures are placed
one at a time, in the order of the pages they go on, each from a layout holding those before it: every
place chosen stays right, no two layouts can go back and forth, and the same document always gives the
same pages, on screen, in the PDF and for Word. A layout is a few tens of milliseconds (Typst keeps
what didn't change); a document with no figure placed takes none (settle returns its source as it is).

A page that can't be had (before the figure is first referred to, past the last page, no room left)
gives the nearest one that can, and says why ("note"); the page asked for is kept in the document, so
it's honoured again as soon as it can be.
"""
from __future__ import annotations

import json
import re

HEAD = re.compile(r"/\*prose-placing (\{.*?\})\*/.*?/\*prose-placing-end\*/", re.S)
FIGURE = re.compile(r"/\*prose-figure (\{.*?\})\*/(.*?)/\*prose-figure-end\*/", re.S)

# The places marked in the text (prose-at), the figures' own (prose-home) and what each landed as,
# gathered by the first mark: one question to Typst for them all. A figure put in between two words
# (kind 1) parts the paragraph there, which Typst sets as two: put at a line's end (mark_for), with
# that line still justified, the lines the usual distance apart and no indent, it reads on as one
_DEFS = """#let prose-spot(m) = {{ let p = m.location().position(); (p.page, p.x.pt(), p.y.pt()) }}
{figures}
#let prose-float(id, where, wide) = place(center + where, float: true, scope: if wide {{ "parent" }} else {{ "column" }},
  block(width: 100%)[#metadata(id)<prose-landed>#prose-figs.at(id)])
#let prose-put = ({put})
#let prose-inline = ({inline})
#let prose-out = ({out})
#let prose-at(n, part, kind) = {{
  if kind == 0 or (n > {words[0]} and n < {words[1]}) [#metadata((n, part, kind))<prose-mark>]
  if n == 1 {{ context [#metadata((
    marks: query(<prose-mark>).map(m => m.value + prose-spot(m)),
    homes: query(<prose-home-mark>).map(m => (m.value,) + prose-spot(m)),
    refs: query(<prose-ref-mark>).map(m => (m.value,) + prose-spot(m)),
    landed: query(<prose-landed>).map(m => (m.value,) + prose-spot(m)),
    chapters: query(heading.where(level: 1)).map(m => prose-spot(m).at(0)),
  ))<prose-spots>] }}
  let floats = prose-put.at(str(n), default: ())
  if floats.len() > 0 and kind == 1 {{ linebreak(justify: true) }}
  for f in floats {{ prose-float(..f) }}
  if floats.len() > 0 and kind == 1 {{ context v(par.leading - par.spacing); context h(-par.first-line-indent.amount) }}
}}
#let prose-home(id, where, wide, body, stand: none) = {{
  [#metadata(id)<prose-home-mark>]
  if id in prose-inline [#metadata(id)<prose-landed>#prose-figs.at(id)] else if id in prose-out {{ place(hide(stand)) }}
}}"""


class Placed:
    """A document's source with its figures given places: which mark in the text each goes in with."""

    def __init__(self, source: str):
        self.head = json.loads(HEAD.search(source).group(1))
        self.figs: list[dict] = []
        self.bodies: dict[str, str] = {}

        def cut(m):
            f = json.loads(m.group(1))
            self.figs.append({**f, "order": len(self.figs)})
            self.bodies[f["id"]] = m.group(2)
            return "none"
        self.source = FIGURE.sub(cut, source)
        self.put: dict[str, tuple] = {}      # figure -> (mark, "top" | "bottom")
        self.inline: set[str] = set()        # figures printed where they're typed (Here)
        self.words = (0, 0)                  # the marks after words wanted: those between these two

    def text(self) -> str:
        wide = {f["id"]: "true" if f["wide"] else "false" for f in self.figs}
        at: dict[int, list] = {}
        for fid, (mark, where) in self.put.items():
            at.setdefault(mark, []).append(f'("{fid}", {where}, {wide[fid]})')
        figures = "#let prose-figs = (\n" + "".join(f'  "{fid}": {body},\n' for fid, body in self.bodies.items()) + ")"
        put = "".join(f'"{n}": ({", ".join(v)},), ' for n, v in sorted(at.items())) or ":"
        inline = "".join(f'"{fid}", ' for fid in sorted(self.inline))
        out = "".join(f'"{fid}", ' for fid in self.bodies if fid not in self.put and fid not in self.inline)
        defs = _DEFS.format(figures=figures, put=put, inline=inline, out=out, words=self.words)
        return HEAD.sub(lambda _m: defs, self.source, count=1)


def is_placed(source: str) -> bool:
    return "/*prose-placing " in source


def settle(source: str, layout, half: float | None = None) -> tuple[str, list[dict]]:
    """The source with each figure given a place put there, and how each came out: [{"id", "pos"
    (its place in the document, for the pages), "page", "where" ("top" | "bottom" | "here"), "col" ("left" | "right" | None), "asked": {"page", "where",
    "col"}, "note": None or why it isn't as asked: {"why", "page"}}]. layout: a function that has Typst
    lay a source out and gives the value of its <prose-spots>. half: the page's middle on two-column
    pages (points)."""
    if not is_placed(source):
        return source, []
    doc = Placed(source)
    two = doc.head["two"] and half is not None
    column = lambda x: 1 if two and x > half else 0   # noqa: E731
    left = {f["id"]: f for f in doc.figs}
    went: dict[str, dict] = {}
    spots = layout(doc.text())

    def marks(region):
        # (each place in the part's text, in order; two columns only in the body)
        return [{"n": n, "key": (p, column(x) if region == 2 else 0), "x": x, "y": y, "kind": kind}
                for n, r, kind, p, x, y in spots["marks"] if r == region]

    def target(f: dict) -> dict | None:
        """Where a figure goes, on these pages: {"key": (page, column), "where", "note"}."""
        here = marks(f["region"])
        home = next(((p, column(x) if f["region"] == 2 else 0) for i, p, x, _y in spots["homes"] if i == f["id"]), None)
        if not here or home is None:
            return None
        first, last = here[0]["key"][0], max(m["key"][0] for m in here)
        page, note, where = home[0], None, f["where"]
        want_col = {"left": 0, "right": 1}.get(f["col"]) if two and f["region"] == 2 and not f["wide"] else None
        if f["page"]:
            page = f["page"]
            ref = next((p for i, p, _x, _y in spots["refs"] if i == f["id"]), None)
            if ref is not None and page < ref:
                page, note = ref, {"why": "reference", "page": ref}
            if page < first:
                page, note = first, {"why": "part", "page": first}
            if page > last:
                page, note = last, {"why": "pages", "page": last}
        col = want_col if want_col is not None else (home[1] if page == home[0] and not f["wide"] else 0)
        if where == "here":
            if col == home[1]:
                return {"key": home, "where": "here", "note": None}
            where, note = "top", {"why": "column", "page": page}
        # (a page's top that a title has: the paper's, the supplement's, a chapter's, a part's heading)
        if where == "top" and page == first and (f["region"] in (3, 4) or f["region"] == 1 and doc.head["title"]):
            where, note = "bottom", note or {"why": "title", "page": page}
        elif where == "top" and doc.head["thesis"] and page in spots["chapters"]:
            where, note = "bottom", note or {"why": "chapter", "page": page}
        return {"key": (page, col), "where": where, "note": note}

    def mark_for(f: dict, key: tuple) -> int | None:
        """The place in the text a figure goes in with, to print in a column; None: no text there."""
        nonlocal spots
        here = marks(f["region"])
        i = next((i for i, m in enumerate(here) if m["key"] >= key), None)
        if i is None:
            return None
        # (between two blocks, when the column has such a place: nothing there changes)
        if here[i]["key"] == key:
            return here[i]["n"]
        if i == 0:
            return None
        # (else inside the paragraph that fills it, at the end of a line: the marks after its words are
        # asked for now, one more layout. The second line or a later one, for Typst keeps a paragraph's
        # first two and last two lines together. A line whose last mark is short of the right edge ends
        # in part of a word, or in bold: left alone if another will do)
        doc.words = (here[i - 1]["n"], here[i]["n"])
        spots = layout(doc.text())
        doc.words = (0, 0)
        here = marks(f["region"])
        inside = [j for j, m in enumerate(here) if m["key"] == key]
        ends = [j for j in inside if here[j]["kind"] == 1 and j + 1 < len(here) and here[j + 1]["key"] == key
                and here[j + 1]["kind"] != 0 and here[j + 1]["y"] > here[j]["y"] + 3]
        if ends:
            edge = max(here[j]["x"] for j in ends)
            full = [j for j in ends if here[j]["x"] > edge - 1]
            return here[next((j for j in full if j != ends[0]), full[0])]["n"]
        inside = [j for j in inside if here[j]["kind"] == 1]
        return here[inside[0]]["n"] if inside else None

    def before(f: dict, key: tuple) -> tuple:
        """The column before one."""
        if two and f["region"] == 2 and not f["wide"]:
            return (key[0], 0) if key[1] else (key[0] - 1, 1)
        return (key[0] - 1, 0)

    def landed(f: dict) -> dict | None:
        at = next(((p, x, y) for i, p, x, y in spots["landed"] if i == f["id"]), None)
        return at and {"page": at[0], "col": column(at[1]) if f["region"] == 2 and not f["wide"] else 0, "y": at[2]}

    def at(f: dict) -> tuple | None:
        got = landed(f)
        return got and (got["page"], got["col"])

    while left:
        goes = [(t["key"], f["order"], f, t) for f in left.values() if (t := target(f))]
        if not goes:
            break
        key, _order, f, t = min(goes, key=lambda g: g[:2])
        fid = f["id"]
        del left[fid]
        went[fid] = t
        if t["where"] == "here":
            doc.inline.add(fid)
            without = spots
            spots = layout(doc.text())
            if not f["col"] or at(f) == key or not at(f):
                continue
            # (it didn't fit in what was left of the column chosen: the top of that column on the page it went to)
            doc.inline.discard(fid)
            key = max((at(f)[0], key[1]), at(f))
            key = key if key[1] == t["key"][1] else (key[0] + 1, t["key"][1])
            spots = without
            t = went[fid] = {"key": key, "where": "top", "note": {"why": "column", "page": key[0]}}
        # (no text in that column, as when a table fills it: the next place that there is)
        mark = mark_for(f, key) or next((m["n"] for m in marks(f["region"]) if m["key"] >= key), marks(f["region"])[-1]["n"])
        doc.put[fid] = (mark, t["where"])
        without = spots
        spots = layout(doc.text())
        if (at(f) or key) > key:
            # (as tall as the column, it didn't fit with its text and went to the next one: put in with
            # the text of the column before, it's the first thing in this one)
            late, spots = spots, without
            other = mark_for(f, before(f, key))
            if other is not None:
                doc.put[fid] = (other, t["where"])
                spots = layout(doc.text())
            if other is None or at(f) != key:
                doc.put[fid], spots = (mark, t["where"]), late
    for fid in left:   # (nowhere marked in its part: where it's typed)
        doc.inline.add(fid)
    out = []
    for f in doc.figs:
        got, t = landed(f), went.get(f["id"])
        if not got:
            continue
        narrow = two and f["region"] == 2 and not f["wide"]
        where = "here" if f["id"] in doc.inline else t["where"]
        note = t["note"] if t else {"why": "part", "page": got["page"]}
        if t and t["where"] != "here" and at(f) != t["key"]:
            note = note or {"why": "room", "page": got["page"]}
        out.append({"id": f["id"], "pos": f["pos"], "page": got["page"], "where": where, "col": ("right" if got["col"] else "left") if narrow else None,
                    "asked": {"page": f["page"], "where": f["where"], "col": f["col"]}, "note": note})
    return doc.text(), out


def settle_or_leave(source: str, layout, half: float | None = None) -> tuple[str, list[dict]]:
    """settle, or the source as it is when that can't be done: each figure then floats to the top or
    bottom from where it's typed, and what's wrong with the text itself is said when it's typeset."""
    try:
        return settle(source, layout, half)
    except Exception:   # noqa: BLE001
        return source, []


def layout_with(compiler, path: str):
    """settle's layout, by a Typst compiler of the file at path (written each time)."""
    def layout(source: str) -> dict:
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(source)
        return json.loads(compiler.query("<prose-spots>", field="value"))[0]
    return layout
