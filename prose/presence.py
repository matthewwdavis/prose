"""Who has a shared document open: a small note beside the file, one for each person who has it open.

The note is a hidden file next to the document, ".<document's file name>.<8 random letters>.prose-open",
of under 200 bytes, written when the document is opened, written again every two minutes while it's open
and removed when it closes. It holds four things: the name from Your Details (none when there is none),
since when, when it was last written, and prose's version. Nothing about the computer or the person besides.

Why a file for each person, beside the document, and not something inside it or one list for all:
  - the document is never touched, so a note can't damage it, make it bigger or make a sync service
    bring it round again;
  - no two people ever write the same file, so a sync service never has two versions of a note to
    keep apart ("conflicted copy"), and two people who open the document at one moment each write
    their own and then see each other's;
  - whatever carries the document (Dropbox, iCloud Drive, OneDrive, Google Drive, a server's folder)
    carries the note, and with no such service nothing breaks.
Its name isn't one the services are known to leave out ("~$…", ".~…", "….tmp"); a service that leaves out
names starting with a full stop (Box) carries no notes, and then nothing is said.

A note only informs: nobody is ever kept out. It can be late (the service brings it when it can) and it
can be left behind (prose or the computer stopped). So it goes stale: not written again for ten minutes,
it "may still have it open"; for a day, it isn't mentioned. Clocks differ between computers, so how long ago
a note was written is taken from the two clocks only when it's first seen; from then on it's this
computer's own clock, counting from the last time the note was seen to change. A note left by this
computer's own prose is removed when prose next starts (each prose keeps a list of its notes, under a lock
that frees itself however prose stops). Another person's note is never removed or changed.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import sys
import threading
import time
import unicodedata
import uuid

from ._labapp import kept as _kept

SUFFIX = ".prose-open"
BEAT = 120.0            # s between two writings of a note while the document is open
STALE = 600.0           # s without one: "may still have it open"
GONE = 86400.0          # s without one: left behind, not mentioned
MOST = 4096             # bytes read of a note (a real one has under 200)
NAME_MOST = 80


def note_name(doc_path: str, sid: str) -> str:
    """A note's file name for a document: hidden, naming the document (cut, for a very long name)."""
    return f".{_short(os.path.basename(doc_path))}.{sid}{SUFFIX}"


def _short(name: str) -> str:
    # (a file name has 255 bytes at most, 143 on some encrypted folders)
    while len(name.encode("utf-8")) > 100:
        name = name[:-1]
    return name


def _same_name(a: str, b: str) -> bool:
    # (a Mac may write "é" as two characters where Windows and Linux write one)
    return unicodedata.normalize("NFC", a).casefold() == unicodedata.normalize("NFC", b).casefold()


_NOTE = re.compile(r"^\.(?P<doc>.+)\.(?P<sid>[0-9a-f]{8})" + re.escape(SUFFIX) + "$")


def notes_beside(doc_path: str, names=None) -> dict[str, str]:
    """The notes beside a document, by their file names: {path: sid}. names: the folder's files, when
    they've been listed already."""
    folder = os.path.dirname(doc_path) or "."
    if names is None:
        try:
            names = os.listdir(folder)
        except OSError:
            return {}
    want = _short(os.path.basename(doc_path))
    out = {}
    for n in names:
        m = _NOTE.match(n) if n.endswith(SUFFIX) else None
        if m and _same_name(m["doc"], want):
            out[os.path.join(folder, n)] = m["sid"]
    return out


def read_note(path: str) -> dict | None:
    """What a note says: {"name", "since", "at", "version"}; None when it can't be read just now (not
    all here yet, held by the service that brings it) or isn't one."""
    try:
        with open(path, "rb") as fh:
            got = json.loads(fh.read(MOST).decode("utf-8"))
        since, at = float(got["since"]), float(got["at"])
    except (OSError, ValueError, KeyError, TypeError):
        return None
    if not (0 < since < 1e11 and 0 < at < 1e11):
        return None
    clean = lambda v, n: "".join(c for c in str(v or "") if c.isprintable()).strip()[:n]   # noqa: E731
    return {"name": clean(got.get("name"), NAME_MOST), "since": since, "at": at, "version": clean(got.get("version"), 20)}


class Presence:
    """This prose's own notes, and what the others beside a document say. clock: the computer's clock
    (what notes are dated by); steady: one that only goes forward (what staleness is counted by)."""

    def __init__(self, folder: str, version: str, clock=time.time, steady=time.monotonic, beat: float | None = BEAT):
        self.folder = folder          # (the settings folder's open-notes/: each prose's list of its notes)
        self.version = version
        self.clock, self.steady, self.beat = clock, steady, beat
        self._mine: dict[str, dict] = {}     # key (a working folder's id) -> {"path", "note", "sid", "name", "since"}
        self._seen: dict[str, dict] = {}     # another's note -> {"at", "from": steady time, "age": then}
        self._lock = threading.RLock()
        self._thread: threading.Thread | None = None
        self._stop = threading.Event()
        self._session = os.path.join(folder, uuid.uuid4().hex[:12])
        self._owner = _kept.OwnerLocks()

    # 1. This prose's notes
    def enter(self, key: str, path: str, name: str) -> bool:
        """The document open as `key` is at `path`: its note written (moved with the document, when it was
        renamed or saved as another). Whether there's a note now: False in a folder that can't be
        written to, which stops nothing."""
        path = os.path.abspath(path)
        with self._lock:
            mine = self._mine.get(key)
            if mine and mine["path"] == path and mine["name"] == name and os.path.exists(mine["note"]):
                return True
            since = mine["since"] if mine and mine["path"] == path else self.clock()
            if mine and mine["path"] != path:
                self.leave(key)
                mine = None
            sid = mine["sid"] if mine else uuid.uuid4().hex[:8]
            self._mine[key] = {"path": path, "note": os.path.join(os.path.dirname(path), note_name(path, sid)),
                               "sid": sid, "name": name, "since": since}
            self._list()   # (on the list first: one left by a crash straight after is still found)
            ok = self._write(self._mine[key])
            if not ok:
                self._mine.pop(key)
                self._list()
            elif self.beat:
                self._begin()
            return ok

    def leave(self, key: str) -> None:
        """The document closed, or the notes switched off: its note removed."""
        with self._lock:
            mine = self._mine.pop(key, None)
            if mine:
                _kept.discard(mine["note"], wait=0.5)
                self._list(also=[mine["note"]] if os.path.lexists(mine["note"]) else [])

    def leave_all(self) -> None:
        """prose is closing: every note of its removed, and its list."""
        self._stop.set()
        with self._lock:
            for key in list(self._mine):
                self.leave(key)
            left = _kept.read_json(os.path.join(self._session, "notes.json"), [])
            self._owner.release(self._session)
            if not left:
                shutil.rmtree(self._session, ignore_errors=True)

    def refresh(self) -> None:
        """Every note written again (each `beat`), so others can tell it from one left behind."""
        with self._lock:
            for mine in self._mine.values():
                self._write(mine)

    def _write(self, mine: dict) -> bool:
        note = {**({"name": mine["name"][:NAME_MOST]} if mine["name"] else {}), "since": round(mine["since"], 1),
                "at": round(self.clock(), 1), "version": self.version}
        data = json.dumps(note, ensure_ascii=False).encode("utf-8")
        try:
            try:
                # (written into, not replaced: Windows refuses to make a hidden file anew over itself)
                with open(mine["note"], "r+b") as fh:
                    fh.write(data)
                    fh.truncate()
            except FileNotFoundError:
                with open(mine["note"], "xb") as fh:
                    fh.write(data)
                _hide(mine["note"])
            return True
        except OSError:
            return os.path.exists(mine["note"])   # (held by the service just now: at the next beat)

    def _list(self, also=()) -> None:
        """The list of this prose's notes on the disk, for its next start (tidy)."""
        try:
            os.makedirs(self._session, exist_ok=True)
            self._owner.take(self._session)
            _kept.write_json(os.path.join(self._session, "notes.json"), [m["note"] for m in self._mine.values()] + list(also))
        except OSError:
            pass

    def _begin(self) -> None:
        if self._thread is None or not self._thread.is_alive():
            self._stop.clear()
            self._thread = threading.Thread(target=self._run, name="open-notes", daemon=True)
            self._thread.start()

    def _run(self) -> None:
        while not self._stop.wait(self.beat):
            try:
                self.refresh()
            except Exception as exc:   # noqa: BLE001 (a note is never in the way)
                print(f"The note that a document is open couldn't be written: {exc!r}", file=sys.stderr)

    def tidy(self) -> int:
        """Notes this computer's prose left when it stopped without closing its documents, removed (at
        prose's start); how many. Only those on a list whose prose is gone, and only files named and
        written as notes are."""
        gone = 0
        for name in os.listdir(self.folder) if os.path.isdir(self.folder) else []:
            d = os.path.join(self.folder, name)
            if d == self._session or not os.path.isdir(d) or not self._owner.free(d):
                continue
            left = []
            for note in _kept.read_json(os.path.join(d, "notes.json"), []) or []:
                if not isinstance(note, str) or not _NOTE.match(os.path.basename(note)) or not os.path.lexists(note):
                    continue
                if read_note(note) is None or not _kept.discard(note, wait=0.5):
                    left.append(note)
                else:
                    gone += 1
            if not left:
                shutil.rmtree(d, ignore_errors=True)
        return gone

    # 2. The others'
    def others(self, path: str, names=None) -> list[dict]:
        """Who else has the document open, longest first: [{"name" ("" : not given), "since", "maybe"
        (True: not heard from for a while, perhaps left behind)}]. since is never later than now."""
        now, steady = self.clock(), self.steady()
        with self._lock:
            mine = {m["note"] for m in self._mine.values()}
        beside = [p for p in notes_beside(path, names) if p not in mine]
        out = []
        for p in beside:
            note = read_note(p)
            seen = self._seen.get(p)
            if note is None:
                if seen is None or not os.path.lexists(p):   # (gone since the folder was listed: she closed it)
                    self._seen.pop(p, None)
                    continue
                note = seen["note"]   # (being written, or not all here: as it was)
            if seen is None:
                # (how old it is by the two clocks; one from the future was written by a clock that's ahead)
                seen = self._seen[p] = {"at": note["at"], "from": steady, "age": max(0.0, now - note["at"]), "note": note}
            elif seen["at"] != note["at"]:   # (written again since: its prose is running, whatever its clock says)
                seen.update(at=note["at"], **{"from": steady}, age=0.0, note=note)
            quiet = seen["age"] + steady - seen["from"]
            if quiet < GONE:
                out.append({"name": note["name"], "since": min(note["since"], now), "maybe": quiet >= STALE})
        for p in [p for p in self._seen if os.path.dirname(p) == os.path.dirname(path) and p not in beside]:
            self._seen.pop(p, None)
        return sorted(out, key=lambda o: (o["maybe"], o["since"]))


def _hide(path: str) -> None:
    """Windows shows names that start with a full stop: the note marked hidden there."""
    if os.name != "nt":
        return
    try:
        import ctypes
        ctypes.windll.kernel32.SetFileAttributesW(path, 0x2)
    except Exception:   # noqa: BLE001 (seen, then)
        pass
