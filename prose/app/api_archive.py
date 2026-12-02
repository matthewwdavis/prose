"""archive and prose (the build plan's sections 4.5 and 4.7): what the editor asks of archive's
libraries (prose/archivelink.py does the work, through labapp.references), and archive's messages to
prose (Cite in prose) through the suite's channel between running apps (labapp.applink).

The editor's side is editor/src/archivelink.js."""
from __future__ import annotations

import json
import sys
import threading

from .. import archivelink


class ArchiveApi:
    """Mixed into Api: self.citations.archive is the archive source (archivelink.Archive)."""

    @property
    def archive(self) -> archivelink.Archive:
        return self.citations.archive

    # The libraries
    def archive_status(self) -> dict:
        return self.archive.status()

    def archive_folders(self) -> list:
        return self.archive.folders()

    def archive_new_folder(self, library: str, name: str, parent: str | None = None) -> dict:
        return self.archive.new_folder(library, name, parent)

    def archive_tie(self, settings: dict) -> dict | None:
        """The folder this document's references go in, for this person (None: none yet)."""
        return self.archive.describe_tie(settings)

    # A document opened, and what it cites
    def archive_document_opened(self, references: list, settings: dict, name: str = "") -> dict:
        return self.archive.document_opened(references or [], settings or {}, name)

    def archive_add_missing(self, references: list, keys: list, settings: dict, name: str = "") -> dict:
        return self.archive.add_missing(references or [], keys or [], settings or {}, name)

    def archive_undo(self, token: str) -> dict:
        return self.archive.undo(token)

    def archive_use_mine(self, key: str, library: str, ref_id: str) -> dict:
        return self.archive.use_mine(key, library, ref_id)

    def archive_keep_theirs(self, entry: dict, library: str, ref_id: str) -> dict:
        return self.archive.keep_theirs(entry, library, ref_id)

    def archive_update_library(self, entry: dict, library: str, ref_id: str, name: str = "") -> dict:
        return self.archive.update_library(entry, library, ref_id, name)

    def archive_confirm(self, entry: dict, library: str, ref_id: str, same: bool, settings: dict, name: str = "") -> dict:
        return self.archive.confirm_close(entry, library, ref_id, bool(same), settings or {}, name)

    def archive_cited(self, entries: list, settings: dict, name: str = "") -> dict:
        return self.archive.cited(entries or [], settings or {}, name)

    def archive_entries_for(self, keys: list | None = None, urls: list | None = None) -> dict:
        return self.archive.entries_for(keys or [], urls or [])

    def archive_show(self, library: str, ref_id: str) -> dict:
        return self.archive.show(library, ref_id)

    def archive_shared_library(self, name: str, members: list | None = None) -> dict:
        """References ▸ Shared Library for This Paper: archive's sync part makes it (not built yet:
        archivelink.make_shared_library says so)."""
        return archivelink.make_shared_library(name, members)

    # archive's messages (labapp.applink): Cite in prose
    def _applink_message(self, msg: dict) -> dict:
        if msg.get("action") == "cite":
            items = [it for it in msg.get("items") or [] if isinstance(it, dict) and it.get("id")]
            if not items:
                return {"ok": False, "error": "Nothing to cite"}
            if not self._to_front_editor(f"archiveCite({json.dumps(items)})"):
                return {"ok": False, "error": "No document is open in prose"}
            return {"ok": True}
        return {"ok": False, "error": f"prose doesn't know “{msg.get('action')}”"}

    def _to_front_editor(self, call: str) -> bool:
        """A call to the editor in front (window.PR.app.<call>), that window brought forward."""
        uids = self._ready_uids()
        if not uids:
            return False
        if sys.platform == "darwin" and not self.hidden_windows:
            try:
                from .._labapp.mac import menu, on_main

                def run():
                    import AppKit
                    view = menu.front_view(uids)
                    if view is None:
                        return False
                    view.window().makeKeyAndOrderFront_(None)
                    AppKit.NSApp.activateIgnoringOtherApps_(True)
                    view.evaluateJavaScript_completionHandler_(f"window.PR && window.PR.app.{call}", None)
                    return True
                return bool(on_main(run))
            except Exception as exc:   # noqa: BLE001 (pywebview's own way, below)
                print(f"The window in front couldn't be reached: {exc}", flush=True)
        ready = [w for win, w in list(self._windows.items()) if w.uid in uids]
        w = ready[-1]
        for step in ("restore", "show"):
            try:
                getattr(w, step)()
            except Exception:   # noqa: BLE001 (not every window kind has each)
                pass
        threading.Thread(target=lambda: w.evaluate_js(f"window.PR && window.PR.app.{call}"), daemon=True).start()
        return True

    # The self-test's (selftest_*: only while it runs; editor/src/selftest.js, "archive: …")
    def selftest_archive_setup(self) -> dict:
        """A scratch archive library (in the self-test's own ARCHIVE_HOME, under prose's cache: never the
        person's) with two papers, and a co-author's document citing a paper it lacks and one it has under
        another key. {"library", "doc", "rootsKey", "rootsId", "genomeKey"}"""
        import os
        import uuid as _uuid

        from .. import docfile, pandoc_io
        from .._labapp.references import locate
        from .._labapp.references.store import Library
        from ..constants import CACHE_DIR
        home = os.environ.get("ARCHIVE_HOME") or ""
        if not home or not os.path.abspath(home).startswith(os.path.abspath(CACHE_DIR)):
            raise RuntimeError("The self-test's archive libraries go in prose's cache (ARCHIVE_HOME there)")
        roots = {"type": "article-journal", "title": "Root hydraulics of pistachio under drought", "author": [{"family": "Lee", "given": "Ana"}],
                 "issued": {"date-parts": [[2020]]}, "container-title": "Tree Physiology", "DOI": "10.1000/selftest-roots"}
        genome = {"type": "article-journal", "title": "A chromosome-level genome of pistachio", "author": [{"family": "Kim", "given": "Su"}],
                  "issued": {"date-parts": [[2019]]}, "container-title": "Genome Research", "DOI": "10.1000/selftest-genome"}
        leaves = {"type": "article-journal", "title": "Leaf mass and canopy shape in bushy top trees", "author": [{"family": "Okafor", "given": "Chidi"}],
                  "issued": {"date-parts": [[2022]]}, "container-title": "Plant Cell", "DOI": "10.1000/selftest-leaves"}
        lib_id = str(_uuid.uuid4())
        path = os.path.join(home, "libraries", lib_id, "repo")
        lib = Library.create(path, "Selftest library", library_id=lib_id)
        r = lib.add(dict(roots))
        lib.add(dict(genome))
        lib.checkpoint("Added two papers")
        locate.save([{"id": lib_id, "name": "Selftest library", "path": path, "remote": None, "sync": False, "kind": "personal"}])
        self.archive._index.clear()
        refs = [{**leaves, "id": "Okafor2022-co", "_cited_by": "Giulia"}, {**genome, "id": "Kim2019-genome", "_cited_by": "Giulia"}]
        md = "Leaves [@Okafor2022-co] and the genome [@Kim2019-genome].\n"
        doc = os.path.join(self.selftest_dir(), f"from giulia {lib_id[:6]}.pwf")
        pd = pandoc_io.md_to_json(md)
        docfile.save(doc, md, {"comments": {}}, refs, {"id": _uuid.uuid4().hex, "journal": "nature"}, os.path.dirname(doc), [], pd)
        return {"library": lib_id, "doc": doc, "rootsKey": r["key"], "rootsId": r["id"], "genomeKey": "Kim2019-genome"}

    def selftest_archive_refs(self, library: str) -> list:
        lib = self.archive.library(library)
        return [{"id": r["id"], "key": r["key"], "aliases": r.get("aliases") or [], "title": (r.get("csl") or {}).get("title", ""),
                 "folders": r.get("folders") or []} for r in (lib.refs() if lib else [])]
