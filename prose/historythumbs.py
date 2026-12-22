"""History's pictures: the first typeset page of a checkpoint, small, for its row in File ▸ History….

Nothing is made when a document is saved or edited. The panel asks for a picture as a checkpoint's row
comes into view (api.history_thumbnail, one at a time), so checkpoints kept before prose had pictures
get theirs the same way. One takes about a third of a second to draw, then it's kept:
- in prose's cache (history-thumbs/), so it can always go: the least recently used do, past ROOM_MB;
- under what the page is made from (`page_one` and `key`: the first stretch of text, its figures, the
  references it cites, the settings that shape the pages), so all the checkpoints whose first page is
  the same, a paper being edited on page 9, say, share one;
- for as long as a checkpoint has it: deleted or cleaned up, its picture goes at once, unless one that's
  left shares it. With Settings ▸ History ▸ Show a picture of each checkpoint off, none is drawn or kept
  (all of this in _labapp/historypictures.py, the History service's `pictures`).

Only that first stretch is typeset (a page holds far less than FIRST_CHARS), as the pages are
(render.py), in a working folder of its own that goes straight after; only the figures in it are read
from History. What's left out (Format ▸ Leave Out), or isn't in the version shown (View ▸ Version), isn't
in it. A checkpoint holds the document, not the window's own workings, so what the editor alone decides
for the pages (a heading the journal doesn't print, say) can differ in the picture. A page that can't be typeset or drawn gives None: the row keeps its empty box.
"""
from __future__ import annotations

import hashlib
import json
import os
import threading

from . import constants
from ._labapp.kept import safe_name
from .workspace import Workspace

FIRST_CHARS = 12000   # the characters typeset for page 1 (the fullest journal page holds about 8000)
LONG_SIDE = 144       # px, a picture's longer side (the panel's box is 48 px tall: sharp at 2x and 3x)
FORMAT = 1            # (goes into the name: a change in how the pictures are drawn makes new ones)
# The settings that shape the pages (as the editor's renderSettings sends them)
SHAPING = ("journal", "submission", "styles", "font", "numberedHeadings", "raggedRight", "hyphenate", "look")


ROOM_MB = (30, 20)    # past 30 MB of pictures, the least recently used go until 20 are left
_one = threading.Lock()   # (one drawn at a time, whichever window asks)


def folder() -> str:
    return os.path.join(constants.CACHE_DIR, "history-thumbs")


# What page 1 is made from ----------------------------------------------------------------------------

def _shown(settings: dict):
    """The version (View ▸ Version) a checkpoint was kept with: its name, or None for all of them."""
    if "sentVersion" in settings:   # (a copy kept when sending says which was sent)
        return settings["sentVersion"]
    return (settings.get("versions") or {}).get("shown")


def _out(el: dict, version) -> bool:
    """Whether an element isn't printed: left out, or in other versions than the one shown."""
    if el.get("t") not in ("Span", "Div"):
        return False
    _, classes, pairs = el["c"][0]
    if "leftout" in classes:
        return True
    if version is None or "version" not in classes:
        return False
    try:
        names = json.loads(dict(pairs).get("versions") or "null")
    except ValueError:
        return False
    return isinstance(names, list) and version not in names


def _printed(x, version):
    """A copy with what's in other versions only marked left out (the filter drops it, and the space
    it leaves: prose.lua drop_left_out)."""
    if isinstance(x, list):
        return [_printed(y, version) for y in x]
    if not isinstance(x, dict):
        return x
    if _out(x, version):
        ident, _, pairs = x["c"][0]
        return {"t": x["t"], "c": [[ident, ["leftout"], pairs], x["c"][1]]}
    return {k: _printed(v, version) for k, v in x.items()}


def _chars(x) -> int:
    """How much text there is in a piece of the document (what's left out counts for nothing)."""
    if isinstance(x, list):
        return sum(_chars(y) for y in x)
    if not isinstance(x, dict):
        return 0
    t = x.get("t")
    if t == "Str":
        return len(x["c"])
    if t in ("Code", "CodeBlock", "Math"):
        return len(x["c"][1])
    if t in ("Space", "SoftBreak", "LineBreak"):
        return 1
    if t == "Image":   # (its description is the legend again)
        return 0
    return 0 if _out(x, None) else sum(_chars(v) for v in x.values())


def _first(blocks: list, room: list) -> list:
    """The blocks until there are room[0] characters (inside a Div too: a thesis's chapter is one)."""
    out = []
    for b in blocks:
        if room[0] <= 0:
            break
        if b.get("t") == "Div" and not _out(b, None):
            out.append({"t": "Div", "c": [b["c"][0], _first(b["c"][1], room)]})
        else:
            room[0] -= _chars(b)
            out.append(b)
    return out


def _collect(x, figures: set, cited: set) -> None:
    if isinstance(x, list):
        for y in x:
            _collect(y, figures, cited)
    elif isinstance(x, dict):
        if x.get("t") == "Image":
            figures.add(x["c"][2][0])
        elif x.get("t") == "Cite":
            cited.update(c.get("citationId") for c in x["c"][0])
        for v in x.values():
            _collect(v, figures, cited)


def page_one(pandoc: dict, settings: dict, references: list) -> dict:
    """What page 1 is made from: {"pandoc", "settings", "references", "figures"} (its figures' names)."""
    settings = settings or {}
    doc = {**pandoc, "meta": _printed(pandoc.get("meta") or {}, _shown(settings)),
           "blocks": _first(_printed(pandoc.get("blocks") or [], _shown(settings)), [FIRST_CHARS])}
    figures, cited = set(), set()
    _collect([doc["meta"], doc["blocks"]], figures, cited)
    refs = [r for r in references or [] if isinstance(r, dict) and r.get("id") in cited]
    shaping = {k: settings[k] for k in SHAPING if settings.get(k) is not None}
    return {"pandoc": doc, "settings": {**shaping, "cites": bool(refs)}, "references": refs,
            "figures": sorted(os.path.basename(f) for f in figures)}


def key(page: dict) -> str:
    """The picture's name: a figure's file is named by its content, so the page's parts are all of it."""
    whole = json.dumps([FORMAT, page], sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(whole.encode("utf-8")).hexdigest()[:40]


# Drawing it ------------------------------------------------------------------------------------------

def draw(page: dict, read) -> bytes:
    """Page 1 typeset and drawn small: PNG bytes. read(name): a figure's bytes, or None."""
    import io

    import typst

    from . import pdf
    from .render import Renderer
    ws = Workspace()
    try:
        for name in page["figures"]:
            body = read(name) if safe_name(name) else None
            if body is not None:
                with open(os.path.join(ws.assets, name), "wb") as fh:
                    fh.write(body)
        renderer = Renderer(ws)
        path = os.path.join(ws.dir, "first-page.typ")
        source = renderer.typst_source(page["pandoc"], page["settings"], page["references"])
        source = renderer.placed_source(source, page["settings"], path)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(source)
        made = typst.Compiler(path, root=ws.dir).compile(format="pdf")
        # (drawn at twice the size, then made smaller: small text comes out as even grey lines)
        im = pdf.render_pil(made, 1, scale=2 * LONG_SIDE / max(pdf.page_size(made, 1)))
        im.thumbnail((LONG_SIDE, LONG_SIDE))
        buf = io.BytesIO()
        im.save(buf, "PNG", optimize=True)
        return buf.getvalue()
    finally:
        ws.close()


def thumbnail(service, doc: str, cid: str) -> str | None:
    """A checkpoint's picture: the PNG's path, drawn now if it isn't kept; None if History hasn't
    that checkpoint whole (or it went while its picture was drawn), or pictures are turned off. What
    stops it being typeset or drawn is raised (the caller's to note)."""
    store, pictures = service.store, service.pictures
    if not pictures.wanted():
        return None
    blobs = store.files(doc, cid)
    if "document.json" not in blobs:
        return None
    data = lambda name: store.repo.object_store[blobs[name]].data if name in blobs else None   # noqa: E731
    part = lambda name, none: json.loads(data(name) or b"null") or none   # noqa: E731
    page = page_one(part("document.json", {}), part("settings.json", {}), part("references.json", []))
    name, who = key(page) + ".png", pictures.of(doc, cid)
    with _one:
        return pictures.find(name, who) or pictures.keep(name, who, draw(page, lambda n: data("assets/" + n)))
