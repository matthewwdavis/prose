"""Versions as prose 0.2.0 kept them (its versions.keep, without the thinning), for tests of what a
newer prose does with them: History brings them in, prose reads them where they are, and never
changes, moves or removes them. The format is 0.2.0's own, in SETTINGS_DIR/versions/<document id>/:
<version>.json.gz, assets/ (each figure once, by content) and index.json."""
from __future__ import annotations

import datetime as _dt
import gzip
import hashlib
import json
import os
import shutil
import time


def keep(doc_id: str, payload: dict, path: str, name: str, assets_dir: str, now: float | None = None,
         label: str | None = None) -> dict:
    """One version kept as prose 0.2.0 kept it when a document was saved (label: a named one). Its
    index entry. (The figures are copied, not hard-linked as 0.2.0 did: a test never shares them.)"""
    from prose.constants import SETTINGS_DIR
    now = time.time() if now is None else now
    d = os.path.join(SETTINGS_DIR, "versions", doc_id)
    os.makedirs(os.path.join(d, "assets"), exist_ok=True)
    vid = _dt.datetime.fromtimestamp(now).strftime("%Y%m%d-%H%M%S-") + f"{int(now * 1000) % 1000:03d}"
    data = {k: payload.get(k) for k in ("pandoc", "review", "references", "settings", "assets")}
    with gzip.open(os.path.join(d, vid + ".json.gz"), "wt", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False)
    for a in data.get("assets") or []:
        src = os.path.join(assets_dir, a)
        if os.path.isfile(src) and not os.path.exists(os.path.join(d, "assets", a)):
            shutil.copyfile(src, os.path.join(d, "assets", a))
    entry = {"id": vid, "t": now, "words": payload.get("words"), "name": name, "path": path,
             "size": os.path.getsize(os.path.join(d, vid + ".json.gz")), "assets": data.get("assets") or []}
    if label:
        entry["label"] = label
    index_path = os.path.join(d, "index.json")
    try:
        with open(index_path, encoding="utf-8") as fh:
            items = json.load(fh)
    except (OSError, ValueError):
        items = []
    items = [e for e in items if e.get("id") != vid] + [entry]
    with open(index_path, "w", encoding="utf-8") as fh:
        json.dump(items, fh, indent=1)
    return entry


def fingerprint(root: str) -> dict:
    """Every file under `root` with its size, time and content's sha256: to show nothing changed."""
    out = {}
    for folder, _dirs, names in os.walk(root):
        for n in names:
            p = os.path.join(folder, n)
            st = os.stat(p)
            with open(p, "rb") as fh:
                out[os.path.relpath(p, root)] = (st.st_size, st.st_mtime_ns, hashlib.sha256(fh.read()).hexdigest())
    return out
