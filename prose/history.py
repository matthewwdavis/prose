"""History (File ▸ History…): checkpoints of each document, kept on this computer by the shared
History service (_labapp/historyservice.py; its store, a git repository, _labapp/history.py) in
SETTINGS_DIR/history. On unless the person turns it off in Settings ▸ History (since prose 0.3.0,
decided 9 Dec 2026, so the old code could go; it
was off until switched on before). With History off nothing new is kept, but for two copies kept
all the same, so nothing is lost: a file changed outside prose, kept before prose saves over it,
and the copy kept when a document is sent to Google Docs or as Word (Bring Back and Combine find
it again). What History has stays, to look at, restore or open as a copy.

The earlier versions prose kept before History (up to 0.2.0, versions.py's folder, now only read)
are brought in at each start, History on or off, whenever some aren't in yet (HistoryService's
resume_import, with their ids, times, names and words): they're never changed, moved or removed.

A checkpoint holds the document as a save writes it (_labapp/historyimport.py's layout, the same as
the versions brought in): document.json (the text, pandoc JSON), review.json, references.json,
settings.json (with the document's id) and assets/<name>, each figure once.

The document's id is its settings.json's "id" (docfile.py), kept by renames and moves: the store
follows the file. Save As starts a new id whose history starts with the original's; a copy made in
the Finder, the first time it's saved, gets one by the person's rule (Settings ▸ History).
"""
from __future__ import annotations

import os

from . import constants, docfile, historythumbs, pandoc_io
from ._labapp import historyimport
from ._labapp.history import MAIN, HistoryError, new_document_id   # noqa: F401 (the API's)
from ._labapp.history import settings as _settings
from ._labapp.historyservice import HistoryService
from ._labapp.kept import read_json, same_path

PARTS = ("pandoc", "review", "references", "settings", "assets")
# What docfile.save adds to a document's settings.json, left out of a checkpoint's (a save would
# change them; the versions brought in from before History don't have them)
FILE_ONLY = ("format", "markdown_sha256")


def root() -> str:
    return os.path.join(constants.SETTINGS_DIR, "history")


def versions_root() -> str:
    """Where prose kept its earlier versions (versions.py): read, never changed, by the import."""
    return os.path.join(constants.SETTINGS_DIR, "versions")


def make_service(prefs_get, prefs_set, author=None, notify=None, backup_target=None, backup_ready=None) -> HistoryService:
    """prose's one History service: its settings in prefs["history"], its log prose's. notify(notice):
    a quiet notice for the person (history passed the size set in Settings), from a background thread.
    backup_target(doc): where a document's history is backed up on GitHub, or None while prose isn't
    signed in (labapp's historybackup.Backups.target); backup_ready(): whether it's set up and signed
    in just now (Backups.ready): until it is, nothing about backing up is offered."""
    from . import diagnostics
    return HistoryService(
        root(), "prose",
        prefs_get=lambda: prefs_get().get("history"),
        prefs_set=lambda rules: prefs_set({"history": rules}),
        author=author, log=diagnostics.note, notify=notify, backup_target=backup_target, backup_ready=backup_ready,
        pictures=historythumbs.folder(), pictures_mb=historythumbs.ROOM_MB,
        importer=lambda store, progress: historyimport.import_prose(store, versions_root(), progress),
        # (how many of those versions aren't in History yet: resume_import brings them in at each start)
        waiting=lambda store_root: historyimport.prose_waiting(store_root, versions_root()))


def rules(given) -> dict:
    """History's settings whole, as the preferences' "history" holds them (None: never set): on
    unless the person turned it off (labapp's history.settings)."""
    return _settings(given)


def files(payload: dict, settings: dict, assets_dir: str) -> dict:
    """A checkpoint's files for the document as the editor sends it (what a save writes), with its
    settings (the id in them)."""
    parts = {k: payload.get(k) for k in PARTS}
    parts["settings"] = settings
    if "references" in parts:   # (kept as the file keeps them: docfile.saved_references)
        parts["references"] = docfile.saved_references(parts["references"])
    return historyimport.prose_files(parts, assets_dir)


def file_files(path: str, assets_dir: str) -> dict | None:
    """A document file's checkpoint files as it is on disk (its figures copied into assets_dir), or
    None when it can't be read: for a Finder copy's first save, to start its history at the
    checkpoint it's a copy of."""
    if not path or not os.path.isfile(path):
        return None
    try:
        got = docfile.load(path, assets_dir)
    except (docfile.DocumentError, OSError, ValueError):
        return None
    settings = {k: v for k, v in (got["settings"] or {}).items() if k not in FILE_ONLY}
    parts = {"pandoc": got["pandoc"] or pandoc_io.md_to_json(got["markdown"]), "review": got["review"],
             "references": got["references"], "settings": settings,
             "assets": sorted(os.listdir(assets_dir)) if os.path.isdir(assets_dir) else []}
    return historyimport.prose_files(parts, assets_dir)


def parts(service: HistoryService, doc: str, cid: str, assets_dir: str) -> dict:
    """A checkpoint's parts ({"pandoc", "review", "references", "settings", "assets"}), its figures
    put into assets_dir (those already there stay: they're named by their content)."""
    store = service.store
    blobs = store.files(doc, cid)
    data = lambda n: store.repo.object_store[blobs[n]].data   # noqa: E731
    for n in ("document.json", "review.json", "references.json", "settings.json"):
        if n not in blobs:
            raise HistoryError(f"That checkpoint has no {n}.")
    got = historyimport.prose_parts(data)
    if "references" in got:   # (read as a file gives them: docfile.read_references)
        got["references"] = docfile.read_references(got["references"])
    got["assets"] = []
    os.makedirs(assets_dir, exist_ok=True)
    for n in sorted(blobs):
        if not n.startswith("assets/"):
            continue
        name = n.split("/", 1)[1]
        got["assets"].append(name)
        dest = os.path.join(assets_dir, name)
        body = data(n)
        if os.path.isfile(dest) and os.path.getsize(dest) == len(body):
            continue   # (named by its content: the same figure)
        # (a new file put in place, never written into: the working copy's figures are hard links)
        tmp = f"{dest}.{os.getpid()}.tmp"
        with open(tmp, "wb") as fh:
            fh.write(body)
        os.replace(tmp, dest)
    return got


def unsaved_copy(service: HistoryService, doc: str, path: str | None) -> bool:
    """Whether the document open at `path` is a copy of another file (a Finder duplicate) not saved
    yet: the file its history was last saved as is still there, with the same id. Until its first
    save settles whose history it is (Settings ▸ History), nothing of it goes into the original's."""
    if not doc or not path or not service.exists():
        return False
    rec = service.store.record(doc)
    old = (rec or {}).get("path")
    if not old or same_path(old) == same_path(path) or not os.path.exists(old):
        return False
    return docfile.read_id(old) == doc


def earlier_versions() -> dict:
    """How many documents and versions prose kept before History (versions.py's folder):
    {"documents", "versions"}: whether someone used prose before History came on by default
    (its one notice, api.history_start)."""
    top = versions_root()
    docs = versions = 0
    for name in os.listdir(top) if os.path.isdir(top) else []:
        index = read_json(os.path.join(top, name, "index.json"), [])
        if isinstance(index, list) and index:
            docs += 1
            versions += len(index)
    return {"documents": docs, "versions": versions}


def new_id() -> str:
    return new_document_id()
