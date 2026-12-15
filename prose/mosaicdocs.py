"""mosaic documents placed as figures (Insert ▸ Picture, a drop or a paste of main_figures.mff). prose
draws the document with mosaic's command line (`mosaic export DOC -f pdf`) into the document's own
figures; each page chosen is a figure of its own, whose file is the .mff itself and whose page is
that page. The figures follow the .mff: when it's saved again (by hand, or by mosaic's AutoSave after
it read a changed R plot again), prose draws it again and the figures update by themselves
(Workspace.check_links). Each figure follows its page by the page's id in the document, so pages
added or moved in mosaic don't swap figures; by its number when the id isn't there.

prose never writes to the .mff: it draws a copy of it, taken whole. A file still being written (its
zip not complete yet, or changing while it's copied) isn't read: it's tried again on the next look.
prose itself doesn't read the R plots again: what mosaic saved is what's shown."""
from __future__ import annotations

import json
import os
import shutil
import uuid
import zipfile

from .constants import MOSAIC_EXTS

NEEDS_MOSAIC = "prose needs mosaic installed to place a mosaic document; place its exported PDF instead."
DOC_NAME = "document.json"   # (mosaic's docfile.py: the document's JSON, beside its placed files)


class NotReady(Exception):
    """A mosaic document still being written (or changed while it was read): read it again later."""


def is_document(path: str | None) -> bool:
    """Whether a file's name is a mosaic document's (.mff, or an older .mosaic or .figasm)."""
    return bool(path) and os.path.splitext(str(path))[1].lower() in MOSAIC_EXTS


def read(path: str) -> dict:
    """What prose needs from a mosaic document, read from its document.json: {"pages": [{"id",
    "name", "width_pt", "height_pt"}], "autosave": whether its AutoSave is on}. NotReady when the
    file can't be read whole yet; ValueError when it isn't a mosaic document."""
    try:
        with zipfile.ZipFile(path) as z:
            if DOC_NAME not in z.namelist():
                raise ValueError(f"“{os.path.basename(path)}” isn't a mosaic document")
            doc = json.loads(z.read(DOC_NAME).decode("utf-8"))
    except (OSError, zipfile.BadZipFile, EOFError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise NotReady(f"“{os.path.basename(path)}” couldn't be read whole ({exc})") from exc
    pages = []
    for pg in doc.get("pages") or []:
        try:
            w, h = float(pg.get("width") or 0), float(pg.get("height") or 0)
        except (TypeError, ValueError):
            w = h = 0.0
        pages.append({"id": str(pg.get("id") or ""), "name": str(pg.get("name") or ""), "width_pt": w, "height_pt": h})
    return {"pages": pages, "autosave": bool((doc.get("meta") or {}).get("autosave"))}


def snapshot(path: str, folder: str) -> tuple[str, dict]:
    """A copy of a mosaic document taken whole, in folder: (its path, read() of it). NotReady when the
    document changed while it was copied, or isn't complete."""
    os.makedirs(folder, exist_ok=True)
    before = os.stat(path)
    dst = os.path.join(folder, f"draw-{uuid.uuid4().hex[:10]}{os.path.splitext(path)[1].lower()}")
    try:
        shutil.copyfile(path, dst)
        after = os.stat(path)
        if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns) or os.path.getsize(dst) != after.st_size:
            raise NotReady(f"“{os.path.basename(path)}” changed while it was read")
        return dst, read(dst)
    except BaseException:
        try:
            os.remove(dst)
        except OSError:
            pass
        raise


def render(path: str, folder: str, progress=None) -> dict:
    """A mosaic document drawn as a PDF, every page, by mosaic's command line, from a copy of it
    taken whole: {"pdf" (in folder: the caller moves it), "sig" (the document's sha256, as drawn),
    "pages", "autosave", "warnings"}. ValueError (NEEDS_MOSAIC) without mosaic; NotReady while it's
    being written; RuntimeError when mosaic can't draw it."""
    from . import journalfigs
    from .workspace import sha256_of
    mosaic = journalfigs.find_mosaic()
    if not mosaic:
        raise ValueError(NEEDS_MOSAIC)
    snap, info = snapshot(path, folder)
    try:
        sig = sha256_of(snap)
        base = os.path.splitext(snap)[0]
        pdf = base + ".pdf"
        try:
            rep = journalfigs._run(mosaic, [snap, "-f", "pdf", "-o", base], progress, timeout=900)
        except BaseException:
            try:
                os.remove(pdf)   # (half written when mosaic was stopped: Cancel)
            except OSError:
                pass
            raise
        if not os.path.isfile(pdf):
            raise RuntimeError(f"mosaic didn't draw {os.path.basename(path)}")
    finally:
        try:
            os.remove(snap)
        except OSError:
            pass
    return {"pdf": pdf, "sig": sig, **info, "warnings": list(rep.get("warnings") or [])}


def page_for(page_ids: list[str], page_id: str | None, page: int | None) -> int | None:
    """The page a figure shows now that its document has these pages (ids, in order): the page with
    its id; else its page number, when the document has that page (an id-less page, or one from a
    document drawn before ids were followed); None when its page is gone."""
    if page_id and page_id in page_ids:
        return page_ids.index(page_id) + 1
    if page_id and all(page_ids):
        return None   # (its page was taken out of the document: the figure is left as it is)
    n = int(page or 1)
    return n if 1 <= n <= len(page_ids) else None
