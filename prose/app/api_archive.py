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
