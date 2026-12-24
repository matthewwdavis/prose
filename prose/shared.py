"""A document several people save: whether its file has changed since prose read or wrote it, whether
what's there is all there, and the version both sides started from, so a save can combine the two (the
editor's side: editor/src/sharing.js; who has it open: presence.py).

Nothing here knows how the file travels (a sync service, a server's folder, another window): it looks at
the file beside it and nothing else, and never uses the network.

Each file prose saves says which version it is, in its settings.json: "saved": {"id" (new with each save),
"line" (the ids of the versions it was made from, newest first), "t" (when), "by" (who, the name from Your
Details, left out while Settings ▸ Shared documents ▸ who has it open is off)}. An earlier prose ignores it
and saves without it. It's taken out of the settings as the file is read (docfile.load) and never reaches
the editor or History. A save that changes nothing in the file is no new version: the file goes on saying what
it said (docfile.save, same_version), and nobody is told of a change. Which Layout version shows is no
change either.

The version both sides started from ("base"): the document as this prose opened it, last saved it or last
combined it, kept in its working folder (Track), and with its recovery copy, so it's there after a crash.
Each is written with its own checksum: one that's missing or damaged is no base, and prose asks.
It isn't always the version this prose saw last: when two saves met in a sync service, the co-author's was made
from an earlier one, and comparing it with yours would show your own changes as deleted by them. The ids
tell: the base is the newest version that's behind both (Track.line and the file's own line).

Two people who write together (live.py) have more in common than the last save: when one is cut off and saves
what they have, all that both had by then is in both. So "saved" says how far a file has it, too: "both", {"s"
(which session: the start of its public id, never its key), "v" (up to which change of its log)}. It goes on
from version to version, and a prose that still has the session's text at that change combines from there
(writetogether.js).
"""
from __future__ import annotations

import contextlib
import hashlib
import json
import os
import re
import shutil
import sys
import threading
import time
import unicodedata
import uuid
import zipfile
import zlib

from ._labapp import kept as _kept
from . import constants   # (its folders read when they're used: tests give each its own)
from .constants import DOC_EXTS, doc_stem
from .datalinks import stamp

LINE_MOST = 60    # ids of earlier versions a file carries
KEEP_MOST = 12    # versions kept in a working folder


# 1. What's at a path ------------------------------------------------------------------------------

SF_DATALESS = 0x40000000                             # macOS: the file's contents are still in the cloud
WINDOWS_AWAY = 0x1000 | 0x40000 | 0x400000           # Windows: offline, or fetched when opened or read

_fetching: set[str] = set()
_fetch_lock = threading.Lock()


def away(path: str) -> bool:
    """Whether the file is listed here but its contents aren't on this computer yet (iCloud Drive,
    OneDrive, Google Drive, Dropbox's online-only files): reading it would wait for the service."""
    try:
        st = os.stat(path)
    except OSError:
        folder, name = os.path.split(path)
        return os.path.exists(os.path.join(folder, f".{name}.icloud"))   # (iCloud's stand-in, before macOS 14)
    return bool(getattr(st, "st_flags", 0) & SF_DATALESS or getattr(st, "st_file_attributes", 0) & WINDOWS_AWAY)


def fetch(path: str) -> None:
    """The service asked for a file that's away, by reading it, on a thread of its own (it can take as long
    as the connection does)."""
    with _fetch_lock:
        if path in _fetching:
            return
        _fetching.add(path)

    def run():
        try:
            with open(path, "rb") as fh:
                while fh.read(1 << 20):
                    pass
        except OSError:
            pass
        finally:
            with _fetch_lock:
                _fetching.discard(path)
    threading.Thread(target=run, name="fetch-document", daemon=True).start()


def mark_of(z: zipfile.ZipFile) -> str:
    """A document file's contents in a few letters: the same for the same contents, whatever the
    file's time says (a sync service can set another), whichever Layout version shows in it, and whichever
    save it says it is."""
    names = sorted((i.filename, i.CRC, i.file_size) for i in z.infolist() if i.filename != "settings.json")
    try:
        own = settings_of_work(json.loads(z.read("settings.json")))
    except (KeyError, ValueError):   # (none, or not as prose writes them: as they are)
        own = [(i.CRC, i.file_size) for i in z.infolist() if i.filename == "settings.json"]
    return hashlib.sha256(json.dumps([names, own], sort_keys=True).encode()).hexdigest()[:24]


def settings_of_work(settings: dict) -> dict:
    """A document's settings without what's no change to it: which save it is, and which of its Layout
    versions shows (a view, saved so it opens as it was; the pages are then in that one's journal, the
    document's own kept as "all": editor/src/versions.js)."""
    out = {k: v for k, v in settings.items() if k not in ("saved", "journalName", "journalVersion")}
    v = out.get("versions")
    if isinstance(v, dict):
        if v.get("shown") and v.get("all"):
            out["journal"] = v["all"]
        out["versions"] = {k: x for k, x in v.items() if k not in ("shown", "all")}
    return out


def same_version(path: str, mark: str) -> dict | None:
    """What the file at `path` says of itself, when a save about to replace it changes nothing in it
    (mark: the new file's); else None. A save like that isn't a new version: nobody is told of it."""
    try:
        with zipfile.ZipFile(path) as z:
            return clean_saved(json.loads(z.read("settings.json")).get("saved")) if mark_of(z) == mark else None
    except (KeyError, OSError, ValueError, zipfile.BadZipFile, zlib.error, EOFError, NotImplementedError, RuntimeError):
        return None


def examine(path: str) -> dict:
    """What's at a path: {"state", ...}
        "whole"     a document, every part of it read and its checksums right: "stamp", "mark", "t" (when
                    it was saved), "saved" (its version, or None), "id" (the document's)
        "arriving"  not all there, not readable just now, or changing while it was read ("why")
        "gone"      no file"""
    before = stamp(path)
    if away(path):
        fetch(path)
        return {"state": "arriving", "why": "away", "stamp": before}
    if before is None:
        return {"state": "gone", "stamp": None}
    late = lambda why: {"state": "arriving", "why": why, "stamp": before}   # noqa: E731
    try:
        with open(path, "rb") as fh, zipfile.ZipFile(fh) as z:
            names = set(z.namelist())
            if "document.md" not in names or z.testzip() is not None:
                return late("part")
            settings = json.loads(z.read("settings.json")) if "settings.json" in names else {}
            mark = mark_of(z)
    except FileNotFoundError:
        return {"state": "gone", "stamp": None}
    except PermissionError:
        return late("held")
    except (zipfile.BadZipFile, zlib.error, OSError, ValueError, EOFError, NotImplementedError, RuntimeError):
        return late("part")
    if stamp(path) != before:
        return late("changing")
    saved = clean_saved(settings.get("saved"))
    mtime = int(before.split(":")[0]) / 1e9
    return {"state": "whole", "stamp": before, "mark": mark, "saved": saved, "id": settings.get("id"),
            "t": min(mtime, time.time())}


def clean_saved(given) -> dict | None:
    """A file's "saved" as prose writes it, or None."""
    if not isinstance(given, dict) or not isinstance(given.get("id"), str):
        return None
    line = [x for x in given.get("line") or [] if isinstance(x, str)][:LINE_MOST]
    out = {"id": given["id"][:40], "line": line}
    if isinstance(given.get("by"), str):
        out["by"] = "".join(c for c in given["by"] if c.isprintable()).strip()[:80]
    if isinstance(given.get("t"), (int, float)):
        out["t"] = float(given["t"])
    if both := clean_both(given.get("both")):
        out["both"] = both
    return out


def clean_both(given) -> dict | None:
    """How far a text has what two people wrote together ({"s", "v"}), or None."""
    if not isinstance(given, dict) or not isinstance(given.get("s"), str) or type(given.get("v")) is not int or given["v"] < 0:
        return None
    return {"s": given["s"][:16], "v": given["v"]}


def both_of(version: dict | None) -> dict | str | None:
    """How far a version kept (Track, or History) has it; "?" for one that doesn't say (History keeps no "saved")."""
    return "?" if version and not version.get("saved") else ((version or {}).get("saved") or {}).get("both")


def ident(saved: dict | None, mark: str) -> dict:
    """Which version of a document a file is: what it says, or, for one an earlier prose saved, an id made
    from its contents (the same on every computer that has it)."""
    return saved or {"id": "m" + mark[:16], "line": []}


@contextlib.contextmanager
def saving(path: str, wait: float = 10.0):
    """One save at a time to a file, among this computer's windows and copies of prose: between the last
    look at the file and the new one in its place, no other prose here can save. (Another computer's save
    arrives through its service, which keeps both when two meet: the "conflicted copy" files below.)"""
    from .oslock import try_lock
    key = hashlib.sha256(_kept.same_path(path).encode("utf-8", "surrogatepass")).hexdigest()[:24]
    with _saving_guard:
        lock = _saving_locks.setdefault(key, threading.Lock())
    with lock:
        fd = None
        try:
            folder = os.path.join(constants.CACHE_DIR, "saving")
            os.makedirs(folder, exist_ok=True)
            fd = os.open(os.path.join(folder, key), os.O_RDWR | os.O_CREAT, 0o600)
            until = time.monotonic() + wait
            while not try_lock(fd) and time.monotonic() < until:
                time.sleep(0.02)
        except OSError:
            pass   # (no lock to be had: the look just before the file goes in place still stands)
        try:
            yield
        finally:
            if fd is not None:
                os.close(fd)


_saving_locks: dict[str, threading.Lock] = {}
_saving_guard = threading.Lock()


# 2. The versions both sides started from ----------------------------------------------------------

class Track:
    """The versions of an open document's file that prose has read or written, kept in its working
    folder: each {"pandoc", "review", "references", "settings", "saved", "mark"} under its mark. The
    figures aren't kept again (they're in the working folder by their contents)."""

    def __init__(self, folder: str):
        self.folder = folder
        self.line: list[str] = []          # the ids of the versions the document in the editor has in it, newest first
        self.looked: dict[str, dict] = {}  # stamp -> what examine() said of it
        self.awaited: str | None = None    # writing together: the mark of a version saved elsewhere, not seen here yet
        self.both: dict | None = None      # how far the document has what two people wrote together (clean_both)

    def keep(self, parts: dict, mark: str, saved: dict | None) -> str | None:
        """A version kept; its token (its mark), or None when it couldn't be (then a save asks)."""
        body = json.dumps({**{k: parts.get(k) for k in ("pandoc", "review", "references", "settings")},
                           "saved": saved, "mark": mark}, ensure_ascii=False).encode("utf-8")
        try:
            os.makedirs(self.folder, exist_ok=True)
            dest = os.path.join(self.folder, mark + ".json")
            tmp = f"{dest}.{uuid.uuid4().hex[:6]}.tmp"
            with open(tmp, "wb") as fh:
                fh.write(hashlib.sha256(body).hexdigest().encode() + b"\n" + body)
            _kept.replace(tmp, dest)
            os.utime(dest)
        except OSError as exc:
            print(f"The version of the document just read or saved couldn't be kept: {exc!r}", file=sys.stderr)
            return None
        files = self._files()
        for name in files[KEEP_MOST:]:
            _kept.discard(os.path.join(self.folder, name), wait=0.2)
        return mark

    def _files(self) -> list[str]:
        try:
            names = [n for n in os.listdir(self.folder) if n.endswith(".json")]
            return sorted(names, key=lambda n: -os.stat(os.path.join(self.folder, n)).st_mtime_ns)
        except OSError:
            return []

    def read(self, token: str | None) -> dict | None:
        """A version kept, or None when it isn't there or isn't as it was written."""
        if not token or not _kept.safe_name(token):
            return None
        try:
            with open(os.path.join(self.folder, token + ".json"), "rb") as fh:
                digest, body = fh.readline().strip(), fh.read()
            if hashlib.sha256(body).hexdigest().encode() != digest:
                return None
            got = json.loads(body)
        except (OSError, ValueError):
            return None
        return got if isinstance(got, dict) and got.get("pandoc") else None

    def by_id(self) -> dict[str, dict]:
        """The versions kept, by their ids."""
        out: dict[str, dict] = {}
        for name in self._files():
            got = self.read(name[:-5])
            if got and got.get("saved"):
                out.setdefault(got["saved"]["id"], got)
        return out

    # After a read, a save or a combine: what the editor's document has in it
    def has(self, saved: dict | None) -> None:
        for x in reversed([saved["id"], *saved["line"]] if saved else []):
            if x in self.line:
                self.line.remove(x)
            self.line.insert(0, x)
        del self.line[LINE_MOST:]
        self.reaches((saved or {}).get("both"))

    def reaches(self, both: dict | None) -> None:
        """The document has a session's text up to there (of one session, the furthest it's been)."""
        if both and not (self.both and self.both["s"] == both["s"] and self.both["v"] >= both["v"]):
            self.both = both

    def next(self, by: str | None, now: float | None = None) -> dict:
        """What the file about to be saved says of itself."""
        return {"id": uuid.uuid4().hex[:12], "line": self.line[:LINE_MOST],
                "t": round(time.time() if now is None else now, 1), **({"by": by[:80]} if by else {}),
                **({"both": self.both} if self.both else {})}

    # With the recovery copy (recovery.py)
    def copy_to(self, folder: str, token: str | None) -> bool:
        """The version a recovery copy's edits were made on, put beside it (before the copy that names it)."""
        src = os.path.join(self.folder, f"{token}.json") if token else None
        if not src or not os.path.isfile(src):
            return False
        os.makedirs(folder, exist_ok=True)
        dest = os.path.join(folder, f"{token}.json")
        if not os.path.exists(dest):
            tmp = f"{dest}.{uuid.uuid4().hex[:6]}.tmp"
            shutil.copyfile(src, tmp)
            _kept.replace(tmp, dest)
        return True

    def take_from(self, folder: str) -> None:
        """The versions kept with a recovery copy, for the document it's opened as."""
        for name in os.listdir(folder) if os.path.isdir(folder) else []:
            if name.endswith(".json"):
                os.makedirs(self.folder, exist_ok=True)
                shutil.copyfile(os.path.join(folder, name), os.path.join(self.folder, name))


# 3. Versions in History: which checkpoint is which version of the file, for a conflicted copy found
# in a later session. {document id: [[version id, checkpoint id], …]}, newest first --------------------

_ledger_lock = threading.Lock()


def _ledger() -> str:
    return os.path.join(constants.SETTINGS_DIR, "history-saved.json")


def remember(doc_uid: str, saved_id: str | None, checkpoint: str | None) -> None:
    if not doc_uid or not saved_id or not checkpoint:
        return
    with _ledger_lock:
        all_ = _kept.read_json(_ledger(), {}) or {}
        rows = [r for r in all_.pop(doc_uid, []) if r and r[0] != saved_id]
        all_[doc_uid] = [[saved_id, checkpoint], *rows][:LINE_MOST]
        while len(all_) > 200:
            all_.pop(next(iter(all_)))
        try:
            _kept.write_json(_ledger(), all_)
        except OSError:
            pass


def checkpoints(doc_uid: str | None) -> dict[str, str]:
    """The versions of a document History has: {version id: checkpoint id}."""
    rows = (_kept.read_json(_ledger(), {}) or {}).get(doc_uid or "", [])
    return {r[0]: r[1] for r in rows if isinstance(r, list) and len(r) == 2}


# 4. The files a sync service makes when two people's saves meet --------------------------------------
# Dropbox and Nextcloud "Paper (Dana's conflicted copy 2026-12-22).pwf", in the computer's language; iCloud
# Drive "Paper 2.pwf"; OneDrive "Paper-LAPTOP.pwf"; Google Drive "Paper (1).pwf"; Syncthing
# "Paper.sync-conflict-20261222-143200-ABC.pwf". A name like these isn't enough: the file must be this
# same document (its id), so a paper that happens to be called "Paper 2" is left alone. A copy made in
# the Finder ("Paper copy", "Paper - Copy") is its owner's doing, and isn't one of these.

_COPY = re.compile(r"^(?: \([^()]*(?:\([^()]*\))?[^()]*\)| \d{1,3}|-[^\s].{0,60}|\.sync-conflict-.+|_conflict-.+)$")
_WHOSE = re.compile(r"\((.{1,60}?)['’]s conflicted copy", re.IGNORECASE)


def copies_beside(path: str, doc_uid: str | None, names=None, known: dict | None = None) -> list[dict]:
    """The conflicted copies of a document beside it: [{"path", "name", "stamp", "saved", "mark", "by", "t"}].
    known: what was found before, by path and stamp, so a file is read once."""
    if not doc_uid:
        return []
    folder, own = os.path.split(path)
    nfc = lambda s: unicodedata.normalize("NFC", s)   # noqa: E731
    stem = nfc(doc_stem(own))
    if names is None:
        try:
            names = os.listdir(folder or ".")
        except OSError:
            return []
    out = []
    known = {} if known is None else known
    for n in names:
        if n == own or n.startswith(".") or not n.lower().endswith(DOC_EXTS):
            continue
        other = nfc(doc_stem(n))
        if not other.startswith(stem) or not _COPY.match(other[len(stem):]):
            continue
        p = os.path.join(folder, n)
        key = (p, stamp(p))
        look = known.get(key)
        if look is None:
            look = examine(p)
            if look["state"] == "whole":
                known[key] = look
        if look["state"] != "whole" or look["id"] != doc_uid:
            continue
        whose = _WHOSE.search(n)
        saved = look["saved"] or {}
        out.append({"path": p, "name": n, "stamp": look["stamp"], "saved": look["saved"], "mark": look["mark"],
                    "by": saved.get("by") or (whose.group(1).strip() if whose else ""), "t": saved.get("t") or look["t"]})
    return sorted(out, key=lambda c: c["t"])
