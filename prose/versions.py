"""The earlier versions prose kept of each document before History (up to prose 0.2.0), read only.

Up to 0.2.0, while History was off, every save kept a version in SETTINGS_DIR/versions/<document id>/:

    <version>.json.gz   what was saved: the text (pandoc JSON), comments, references, settings
    assets/             each figure once, by content (sha256), shared by the versions using it
    index.json          each version's time, word count, and the file's name and path then

Since History is on by default (prose 0.3.0, Matthew's decision of 9 Dec 2026: "Lets make history on
by default so we can remove old code"), prose keeps none of these any more, and File ▸ Browse Versions
and File ▸ Name This Version are gone: History brings these versions in at each start, History on or
off, with their ids, times, names and words (_labapp/historyimport.py: import_prose), and its panel
(File ▸ History…) is where they're looked at, restored or opened as a copy.

What's left here only reads them, where they are: nothing is written, thinned, moved or removed,
so a document opened again in an earlier prose finds its versions as it left them. Readers:
  - the import, which reads the folder itself (prose/history.py versions_root);
  - a copy sent to Google Docs or as Word before History, whose id the Word file carries
    ("<document id>/<version id>"): found in History once brought in, read from here until then
    (api._kept, api.versions_list);
  - a copy of a file made in the Finder, told by the file its versions were last saved as
    (api._copied_before_history, last_path).
"""
from __future__ import annotations

import gzip
import json
import os

from ._labapp import kept as _shared
from .constants import SETTINGS_DIR
from .recovery import link_assets


def folder(doc_id: str) -> str:
    if not _shared.safe_name(doc_id or ""):
        raise ValueError(f"not a document id: {doc_id!r}")
    return os.path.join(SETTINGS_DIR, "versions", doc_id)


def _index(d: str) -> list[dict]:
    got = _shared.read_json(os.path.join(d, "index.json"), [])
    return got if isinstance(got, list) else []


def last_path(doc_id: str) -> str | None:
    """The file the document was last saved as (its newest version's)."""
    items = [e for e in _index(folder(doc_id)) if isinstance(e, dict) and isinstance(e.get("t"), (int, float))]
    return max(items, key=lambda e: e["t"]).get("path") if items else None


def listing(doc_id: str) -> dict:
    """A document's versions, newest first, and the space they take: {"versions", "bytes"}."""
    d = folder(doc_id)
    items = sorted((e for e in _index(d) if isinstance(e, dict) and isinstance(e.get("t"), (int, float))),
                   key=lambda e: e["t"], reverse=True)
    total = _shared.tree_bytes(d) if os.path.isdir(d) else 0
    return {"versions": [{k: e.get(k) for k in ("id", "t", "words", "name", "path", "label")} for e in items], "bytes": total}


def load(doc_id: str, vid: str, assets_dir: str) -> dict:
    """One version's parts, its figures copied into assets_dir (the version's own stay as they are):
    {"pandoc", "review", "references", "settings", "assets"}."""
    d = folder(doc_id)
    if not _shared.safe_name(vid or ""):
        raise ValueError(f"not a version: {vid!r}")
    with gzip.open(os.path.join(d, vid + ".json.gz"), "rt", encoding="utf-8") as fh:
        data = json.load(fh)
    link_assets(os.path.join(d, "assets"), data.get("assets") or [], assets_dir)
    return data
