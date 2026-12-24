"""What the editor asks while people write together (editor/src/writetogether.js): the relay's settings, the
invitation beside a shared document, and the versions its writer saves, for the others' prose. The parts:
prose/live.py; what a session is and who saves: docs/design.md, section 3."""
from __future__ import annotations

import contextlib
import os
import threading
import uuid

from .. import docfile, live, pandoc_io, shared
from . import awake
from ..constants import DOC_EXT, DOC_KIND, doc_stem, with_doc_ext


class LiveApi:
    _invitations: live.Invitations | None = None
    _invitations_lock = threading.Lock()

    @property
    def invitations(self) -> live.Invitations:
        with self._invitations_lock:
            if self._invitations is None:
                self._invitations = live.Invitations()
        return self._invitations

    def _together(self) -> bool:
        return self.prefs_get().get("together") is True

    def live_awake(self, on: bool = True) -> bool:
        """This window's page kept awake while it's hidden, for as long as its session lasts (awake.py)."""
        win = self._caller_win()

        def webview():
            from webview.platforms.cocoa import BrowserView
            return BrowserView.instances[self._windows[win].uid].webview
        return awake.awake(win, bool(on) and self._together(), webview) if win else False

    # Settings ▸ Write together
    def live_settings(self) -> dict:
        """{"on", "relay" as it's used (None: none, or not an address), "code": whether one is kept}: the code
        itself never goes back to Settings."""
        prefs = self.prefs_get()
        return {"on": self._together(), "relay": live.relay_address(prefs.get("relay")), "code": bool(self._together() and live.code())}

    def live_code_set(self, code: str | None) -> bool:
        """The relay's starting code kept in the credential store ("" takes it away)."""
        live.keep_code(code)
        return True

    def live_code(self) -> str | None:
        """The starting code, for the session this window is about to start; None with "Write together" off."""
        return (live.code() or None) if self._together() else None

    def live_try(self, address: str | None, code: str | None = None, on: bool = False) -> dict:
        """Try the Connection, with the address and code as typed (code None: the one kept), and "Write together"
        as ticked."""
        if not (on or self._together()):
            return {"ok": False, "say": "Turn on Write together first."}
        return live.try_relay(address, code)

    # The invitation beside the shared document
    def live_invite(self, doc_id: str, path: str, text: str, sid: str | None = None) -> str | None:
        """The session's invitation written beside the document, or written again. Its file's letters; None when
        the folder can't be written to."""
        if doc_id not in self.workspaces or not self._together():
            return None
        return self.invitations.write(doc_id, path, text, sid)

    def live_uninvite(self, doc_id: str, keep: bool = False) -> bool:
        """The session over, or another's to keep up: this window's invitation taken away. keep: left there."""
        if self._invitations is None:
            return True
        if keep:
            self._invitations.let_go(doc_id)
            return True
        return self._invitations.remove(doc_id)

    def live_invitations(self, doc_id: str, path: str) -> list[dict]:
        """The invitations beside the document, not this window's own: [{"sid", "text", "quiet"}]."""
        return self.invitations.others(doc_id, os.path.abspath(path)) if path and self._together() else []

    def live_invitation_over(self, path: str, sid: str) -> bool:
        """One whose session is over (the relay says so) taken away."""
        return self._together() and self.invitations.drop(os.path.abspath(path), sid)

    # The file, saved by one of them for both
    def live_saved(self, doc_id: str, path: str | None, payload: dict, mark: str, saved: dict | None) -> dict:
        """The session's writer saved the document as `payload` has it (contents `mark`, a version named
        `saved`): kept here as a save of this window's own would be, so the next one, theirs or yours, starts
        from it. {"stamp": the file here, when it's that version already, else None}. A later look at the file
        that finds a version from before this one is waiting for this one (shared_look)."""
        ws = self.workspace(doc_id)
        track = self._track(ws)
        ident = shared.ident(saved, mark)
        track.keep(payload, mark, ident)
        track.has(ident)
        track.awaited = mark
        stamp = None
        if path:
            look = shared.examine(os.path.abspath(path))
            if look["state"] == "whole" and look["mark"] == mark:
                stamp, track.awaited = look["stamp"], None
            # (their save is a checkpoint here too, as one of your own would be)
            hist, uid = self.history_service, (payload.get("settings") or {}).get("id")
            if uid and hist.enabled() and not self.history_copy_unsaved(uid, os.path.abspath(path)):
                try:
                    with self._written_by(hist, payload.get("together")):
                        made = hist.saved(uid, os.path.abspath(path), self._history_files(doc_id, payload)[1], words=payload.get("words"))
                    shared.remember(uid, ident["id"], (made or {}).get("id"))
                except Exception as exc:   # noqa: BLE001 (the save is theirs, and made)
                    hist.note(f"no checkpoint of a save by the other person ({type(exc).__name__})")
        return {"stamp": stamp}

    def live_line(self, doc_id: str) -> list:
        """The names of the versions the document in this window has in it, newest first."""
        return list(self._track(self.workspace(doc_id)).line)

    def live_common(self, doc_id: str, doc_uid: str | None, line: list) -> dict:
        """This window's document beside a session whose last save has these versions behind it (newest first):
        {"ahead": whether the file here is a version the session doesn't have, "base": the newest version both
        have ({"pandoc", "review", …}), from the working folder or History, or None}."""
        ws = self.workspace(doc_id)
        track = self._track(ws)
        has = set(line or [])
        both = [x for x in track.line if x in has]
        here, history = track.by_id(), shared.checkpoints(doc_uid)
        base = None
        for x in both:   # (an older one does as well: what both have since is seen to be the same)
            if x in here:
                base = here[x]
            elif x in history:
                try:
                    base = self._kept(doc_uid, history[x], ws.assets)
                except Exception:   # noqa: BLE001 (deleted, or thinned since)
                    pass
            if base:
                break
        return {"ahead": bool(track.line) and track.line[0] not in has,
                "base": base and {k: base.get(k) for k in ("pandoc", "review", "references", "settings")}, "baseBoth": shared.both_of(base)}

    def live_copy(self, doc_id: str, payload: dict, path: str | None = None) -> dict | None:
        """Save As while writing together: a copy, a document of its own (settings' copyOf says of what, and
        when); this window stays with the shared one. {"path", "name"}, or None when cancelled."""
        name = (payload.get("suggestedName") or "Untitled").strip() or "Untitled"
        path = path or self._dialog_save(doc_stem(name) + DOC_EXT, (f"{DOC_KIND}s (*{DOC_EXT})",))
        if not path:
            return None
        path = os.path.abspath(with_doc_ext(path))
        ws = self.workspace(doc_id)
        settings = {**(payload.get("settings") or {}), "id": uuid.uuid4().hex}
        docfile.save(path, pandoc_io.json_to_md(payload["pandoc"]), payload.get("review") or {"comments": {}}, payload.get("references") or [],
                     settings, ws.assets, payload.get("assets") or [], payload["pandoc"])
        self._remember(path)
        return {"path": path, "name": os.path.splitext(os.path.basename(path))[0]}

    # Checkpoints made while two write are by both
    _written_lock = threading.Lock()

    @contextlib.contextmanager
    def _written_by(self, hist, other: str | None):
        """A checkpoint made in here is by you and `other` (nothing changes without one)."""
        store = hist.store if other else None
        if store is None:
            yield
            return
        with self._written_lock:
            was = store.author
            store.author = f"{was} and {str(other)[:80]}"
            try:
                yield
            finally:
                store.author = was
