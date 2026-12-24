"""Recovery copies: prose's protection against crashes, like Word's AutoRecover.

While a document has unsaved changes, the editor sends it here about every 30 seconds. Each open
document has a folder, SETTINGS_DIR/recovery/<session>/ (the session is its working copy's id):

    meta.json      the file it belongs to (or none, never saved), its name, and when
    copy.json      what a save would write: the text (pandoc JSON), comments, references, settings
    assets/        its figures, hard-linked to the working copy's (no extra space), else copied
    shared/        the version of its file the changes were made on (shared.py), for a co-author's save
    owner.lock     locked by the prose that has the document open, for as long as it runs

Saving the document, or closing it without saving, removes its folder. A folder whose lock is free
was left by a prose that stopped without closing it (a crash): its unsaved work, which prose offers
back when it next opens. The lock is the operating system's (flock), so it frees itself however
prose stops; process ids, which macOS reuses, aren't trusted.
"""
from __future__ import annotations

import json
import os
import shutil
import time

from ._labapp import kept as _shared
from .constants import SETTINGS_DIR
from .shared import clean_both

# The locks on the recovery folders this prose owns, and the files-kept-once helpers, are the
# shared library's (_labapp/kept.py)
_locks = _shared.OwnerLocks()
_held = _locks.held   # folder -> the open lock file of a folder this prose owns
_write_json = _shared.write_json


def _log(text: str) -> None:
    """A line in prose's log (Help ▸ Report a Problem takes its end): what recovery did and why.
    Sessions only, never a document's name or text."""
    try:
        from . import diagnostics
        diagnostics.note("recovery: " + text)
    except Exception:   # noqa: BLE001 (no log: nothing to say it in)
        pass


def root() -> str:
    return os.path.join(SETTINGS_DIR, "recovery")


def folder(session: str) -> str:
    if not _shared.safe_name(session or ""):
        raise ValueError(f"not a session: {session!r}")
    return os.path.join(root(), session)


def _lock(session: str) -> bool:
    """Take a folder's lock for this prose (kept until discard or exit). False if another
    running prose holds it."""
    return _locks.take(folder(session))


def _unlock(session: str) -> None:
    _locks.release(folder(session))


def link_assets(src_dir: str, names: list[str], dst_dir: str) -> None:
    """Figures from one folder into another, as hard links (no extra space; figures never change,
    as they're named by content), else copies. Ones already there are left."""
    _shared.link_all(src_dir, names, dst_dir)


def save_copy(session: str, payload: dict, path: str | None, name: str, assets_dir: str, track=None) -> None:
    """Keep a document's unsaved changes: what a save would write, beside the file it belongs to. track:
    the versions of its file (shared.py): the one these changes were made on (payload["shared"]: {"stamp",
    "base"}) goes with the copy, so a co-author's save is still combined after a crash, not written over."""
    d = folder(session)
    os.makedirs(d, exist_ok=True)
    if not _lock(session):
        raise RuntimeError("another prose has this recovery folder")
    used = payload.get("assets") or []
    link_assets(assets_dir, used, os.path.join(d, "assets"))
    for extra in set(os.listdir(os.path.join(d, "assets"))) - set(used):   # figures taken out since
        try:
            os.remove(os.path.join(d, "assets", extra))
        except OSError:
            pass
    seen = payload.get("shared") if track is not None else None
    if seen:   # (the version first, then the copy that names it: a crash between the two leaves the copy before)
        seen = {**seen, "line": track.line, **({"both": track.both} if track.both else {})}
        try:
            track.copy_to(os.path.join(d, "shared"), seen.get("base"))
        except OSError as exc:   # (your words are kept all the same: a co-author's save is then asked about)
            _log(f"{session}: the version its changes were made on not kept ({type(exc).__name__})")
    _write_json(os.path.join(d, "copy.json"), {**{k: payload.get(k) for k in ("pandoc", "review", "references", "settings", "assets")},
                                               **({"shared": seen} if seen else {}),
                                               # (written while people write together: how to go back to it. Not its key)
                                               **({"live": payload["live"]} if payload.get("live") else {})})
    if seen and os.path.isdir(os.path.join(d, "shared")):
        for old in set(os.listdir(os.path.join(d, "shared"))) - {f"{seen.get('base')}.json"}:
            _shared.discard(os.path.join(d, "shared", old), wait=0)
    _write_json(os.path.join(d, "meta.json"), {"path": path, "name": name, "updated": time.time(),
                                               "words": payload.get("words")})


def discard(session: str) -> None:
    """A document saved, or closed without saving: its recovery copy isn't needed."""
    if os.path.isdir(folder(session)):
        _log(f"{session} removed")
    _unlock(session)
    shutil.rmtree(folder(session), ignore_errors=True)


def discard_all_mine() -> None:
    """At a normal quit: every document was saved or closed without saving."""
    for held in list(_held):
        discard(os.path.basename(held))


def left_behind() -> list[dict]:
    """Recovery copies whose prose stopped without closing them, newest first:
    [{"session", "path", "name", "updated", "words"}]."""
    out = []
    if not os.path.isdir(root()):
        return out
    for session in os.listdir(root()):
        d = os.path.join(root(), session)
        if not os.path.isdir(d):
            continue
        if not os.path.isfile(os.path.join(d, "copy.json")):
            _log(f"{session} skipped: no copy in it")
            continue
        if _locks.mine(d):
            continue   # (this prose's own: a document open now)
        if not _locks.free(d):
            _log(f"{session} skipped: a running prose holds it (or one that stopped a moment ago)")
            continue
        _log(f"{session} left by a prose that stopped without closing it: offered")
        meta = _shared.read_json(os.path.join(d, "meta.json"), {})
        out.append({"session": session, "path": meta.get("path"), "name": meta.get("name") or "Untitled",
                    "updated": meta.get("updated") or os.path.getmtime(os.path.join(d, "copy.json")),
                    "words": meta.get("words")})
    return sorted(out, key=lambda e: e["updated"], reverse=True)


def restore(old: str, new: str, assets_dir: str, track=None) -> dict:
    """Take over a left-behind copy for a newly opened working copy (session `new`): its figures go
    into assets_dir, and the folder becomes the new session's, so it's still there if prose stops
    again before the next copy. {"pandoc", "review", "references", "settings", "path", "name", "updated",
    "shared"}."""
    src, dst = folder(old), folder(new)
    with open(os.path.join(src, "copy.json"), encoding="utf-8") as fh:
        copy = json.load(fh)
    meta = _shared.read_json(os.path.join(src, "meta.json"), {})
    link_assets(os.path.join(src, "assets"), copy.get("assets") or [], assets_dir)
    if track is not None and copy.get("shared"):
        track.take_from(os.path.join(src, "shared"))
        track.line = [x for x in copy["shared"].get("line") or [] if isinstance(x, str)]
        track.both = clean_both(copy["shared"].get("both"))
    # (tried again for a moment where Windows says a file in it is open: a virus scanner's reading it, or another
    # prose is looking whether its lock is free)
    _shared.rmtree(dst)
    _shared.replace(src, dst)
    _lock(new)
    _log(f"{old} restored (now {new})")
    return {**copy, "path": meta.get("path"), "name": meta.get("name") or "Untitled", "updated": meta.get("updated")}
