"""What the editor asks about a document co-authors save too (editor/src/sharing.js): whether its file
has changed, their version and the one both started from for a combine, the "conflicted copy" files a
sync service made, and who has it open. The parts: prose/shared.py and prose/presence.py."""
from __future__ import annotations

import os
import threading
import time

from .. import __version__, constants, datalinks, docfile, pandoc_io, shared
from .. import history as doc_history
from ..presence import Presence, notes_beside


class SharedApi:
    _presence: Presence | None = None
    _presence_lock = threading.Lock()

    @property
    def presence(self) -> Presence:
        with self._presence_lock:
            if self._presence is None:
                self._presence = Presence(os.path.join(constants.SETTINGS_DIR, "open-notes"), __version__)
                # (notes this computer left when prose or it stopped: taken away, once a start)
                threading.Thread(target=self._presence.tidy, name="open-notes-tidy", daemon=True).start()
        return self._presence

    @staticmethod
    def _track(ws) -> shared.Track:
        if getattr(ws, "track", None) is None:
            ws.track = shared.Track(os.path.join(ws.dir, "shared"))
        return ws.track

    def _notes_on(self, doc_uid: str | None) -> bool:
        """Whether "who has it open" is said for a document: Settings ▸ Shared documents, on unless switched
        off for every document or for this one (kept on this computer: a co-author's choice is theirs)."""
        prefs = self.prefs_get()
        return prefs.get("openNotes") is not False and not (doc_uid and doc_uid in (prefs.get("openNotesOff") or []))

    def _saved_by(self, doc_uid: str | None) -> str | None:
        """The name a saved file carries as who saved it: the notes' (off with them)."""
        return self._history_author() if self._notes_on(doc_uid) else None

    def shared_present(self, doc_id: str, path: str | None, doc_uid: str | None) -> bool:
        """The document open here, as it is now (opened, saved, renamed, the switch or your name changed):
        its note written beside the file, or taken away. Whether there is one."""
        if doc_id not in self.workspaces:
            return False
        if not path or not self._notes_on(doc_uid) or not os.path.isdir(os.path.dirname(os.path.abspath(path))):
            if self._presence is not None:
                self._presence.leave(doc_id)
            return False
        return self.presence.enter(doc_id, path, self._history_author() or "")

    def shared_look(self, doc_id: str, path: str, seen: str | None, base: str | None = None,
                    doc_uid: str | None = None) -> dict:
        """A look at the file beside the one the editor has (every few seconds, so it costs one stat and
        one listing of the folder while nothing changes): {"state": "same" | "changed" | "arriving" |
        "gone", "stamp", "by", "t", "others": who else has it open, "copies": conflicted copies beside it}.
        "same" with another stamp: the file was only touched, its contents are those seen before."""
        ws = self.workspaces.get(doc_id)
        if ws is None or not path:
            return {"state": "closed"}
        path = os.path.abspath(path)
        out = self._state(ws, path, seen, base)
        folder = os.path.dirname(path)
        # (a folder that's slow to list, a server's with thousands of files, is listed once a minute: one that
        # was slow twice running, as any is once while the computer is busy)
        slow = getattr(ws, "folder_slow", None)
        if slow and slow["times"] > 1 and time.monotonic() - slow["at"] < 60:
            names = slow["names"]
        else:
            began = time.monotonic()
            try:
                names = os.listdir(folder)
            except OSError:
                names = []
            ws.folder_slow = ({"at": time.monotonic(), "names": names, "times": (slow["times"] if slow else 0) + 1}
                              if time.monotonic() - began > 0.3 else None)
        out["others"] = self.presence.others(path, names) if self._presence is not None or any(n.endswith(".prose-open") for n in names) else []
        track = self._track(ws)
        ws.copies_known = known = getattr(ws, "copies_known", None) or {}
        out["copies"] = [{k: c[k] for k in ("path", "name", "by", "t", "mark")} for c in shared.copies_beside(path, doc_uid, names, known)
                         if c["mark"] != base and shared.ident(c["saved"], c["mark"])["id"] not in track.line]
        return out

    def _state(self, ws, path: str, seen: str | None, base: str | None) -> dict:
        """The file at `path` beside the one seen (its stamp) with these contents (base, its mark)."""
        now = datalinks.stamp(path)
        if now is not None and now == seen:
            return {"state": "same", "stamp": now}
        track = self._track(ws)
        look = track.looked.get(now) if now else None
        if look is None:
            look = shared.examine(path)
            if look["state"] == "whole":
                track.looked = {look["stamp"]: look}
        if look["state"] != "whole":
            return {k: look.get(k) for k in ("state", "stamp", "why")}
        if base and look["mark"] == base:
            track.awaited = None
            return {"state": "same", "stamp": look["stamp"]}
        if track.awaited and track.awaited == base and shared.ident(look["saved"], look["mark"])["id"] in track.line:
            # (the version before one the other's prose saved while you wrote together, which is on its way: all
            # that's in this one is in the document here)
            return {"state": "same", "stamp": look["stamp"]}
        return {"state": "changed", "stamp": look["stamp"], **self._who(track, look)}

    @staticmethod
    def _who(track: shared.Track, look: dict) -> dict:
        """Who saved a version of the file, and when. The name in a file whose version is one already known
        here is that version's: something else (another program) has changed the file since, so none. how: "prose" (saved
        by a prose, with its name or without) or "program" (or a prose too old to say)."""
        saved = look["saved"]
        if not saved or saved["id"] in track.line:
            return {"by": "", "how": "program", "t": look["t"]}
        return {"by": saved.get("by") or "", "how": "prose", "t": min(saved.get("t") or look["t"], time.time())}

    def shared_read(self, doc_id: str, payload: dict, path: str, name: str = "", base: str | None = None,
                    copy: str | None = None, asked: bool = False) -> dict:
        """What the editor combines: a co-author's version (the document's own file as it is now, or `copy`, a
        conflicted copy beside it) and the version both started from. {"state": "ok", "base", "theirs": each
        {"pandoc", "review", "references", "settings"}, "renamed", "stamp", "token" (theirs, as the base of the
        next combine), "by", "t"}, their figures put among the document's. Their references are matched with
        this document's by paper, as Review ▸ Combine does. First the document as it is in the editor, then
        their version, are kept in History (theirs with History off too: Replace It keeps it the same way).
        Else {"state"}: "arriving" (not all there yet), "gone", "other" (another document's file now),
        "nobase" (which version both started from isn't known: nothing is guessed), "had" (all of it's here
        already). asked: you said to combine all the same: "base" None then, and you're asked which it was."""
        ws = self.workspace(doc_id)
        track = self._track(ws)
        uid = (payload.get("settings") or {}).get("id")
        src = os.path.abspath(copy or path)
        for _ in range(5):   # (saved again between the two looks: both once more)
            look = shared.examine(src)
            if look["state"] != "whole":
                return {"state": look["state"], "why": look.get("why")}
            try:
                got = docfile.load(src, ws.assets)
            except (docfile.DocumentError, OSError, ValueError) as exc:
                return {"state": "arriving", "why": str(exc)}
            if (got["mark"], got["saved"]) == (look["mark"], look["saved"]):
                break
        else:
            return {"state": "arriving", "why": "changing"}
        if uid and got["settings"].get("id") != uid:
            return {"state": "other"}
        saved = got["saved"]
        if copy and shared.ident(saved, got["mark"])["id"] in track.line:
            return {"state": "had", "mark": got["mark"]}
        pd = got["pandoc"] or pandoc_io.md_to_json(got["markdown"])
        was = self._base_of(ws, uid, saved, None if copy else base)
        if was is None and not asked:
            return {"state": "nobase", **self._who(track, look)}
        who = self._who(track, look)
        parts = {"pandoc": pd, "review": got["review"], "references": got["references"], "settings": got["settings"]}
        token = track.keep(parts, got["mark"], shared.ident(saved, got["mark"]))
        kept = self._keep_sides(doc_id, payload, parts, saved, os.path.abspath(path), name, who["by"])
        from ..archivelink import rename_cites
        from .._labapp.references import documents
        merged = documents.merge_entries(payload.get("references") or [], got["references"] or [])
        added = set(merged["added"])
        return {"state": "ok", "stamp": look["stamp"], "token": token, "mark": got["mark"], "kept": kept, **who, "renamed": merged["renamed"],
                "base": was and {k: was.get(k) for k in ("pandoc", "review", "references", "settings")},
                # (how far each has what two people wrote together; the base's, "?" where that isn't known)
                "both": (saved or {}).get("both"), "baseBoth": shared.both_of(was),
                "theirs": {**parts, "pandoc": rename_cites(pd, merged["renames"]),
                           "references": [e for e in merged["entries"] if e.get("id") in added],
                           # (all of theirs, named as here: the details they corrected are said)
                           "allReferences": [{**e, "id": merged["renames"].get(e.get("id"), e.get("id"))} for e in got["references"] or [] if isinstance(e, dict)]},
                **self._journals_brought(got)}

    def shared_combined(self, doc_id: str, token: str | None, forget: bool = False) -> list:
        """The document in the editor now has a co-author's version in it (or, `forget`: the combine was undone
        before it was saved). The ids of the versions it has in it are what its next save says."""
        track = self._track(self.workspace(doc_id))
        saved = (track.read(token) or {}).get("saved")
        if forget:
            line, track.both = getattr(track, "before", (track.line, track.both))
            track.line = list(line)
        else:
            track.before = (list(track.line), track.both)
            track.has(saved)
        return track.line

    def _base_of(self, ws, uid: str | None, saved: dict | None, base: str | None) -> dict | None:
        """The version a co-author's (saved: what it says of itself) and the document in the editor both came
        from: the newest that's behind both, from the working folder or else from History; None when it
        isn't known. base: the version of the document's file seen last (None for a conflicted copy)."""
        track = self._track(ws)
        last = track.read(base)
        if last is not None and (saved is None or saved["id"] in track.line):
            return last   # (saved by an earlier prose, or changed by another program: made from what was there)
        both = [x for x in (saved or {}).get("line", []) if x in track.line]
        if last is not None and both and (last.get("saved") or {}).get("id") == both[0]:
            return last
        here, history = track.by_id(), shared.checkpoints(uid)
        for x in both:   # (an older one does as well: what both have since is seen to be the same)
            if x in here:
                return here[x]
            if x in history:
                try:
                    return self._kept(uid, history[x], ws.assets)
                except Exception:   # noqa: BLE001 (deleted, or thinned since)
                    pass
        return None

    def _keep_sides(self, doc_id: str, payload: dict, theirs: dict, saved: dict | None, path: str, name: str, by: str) -> bool:
        """Both sides of a combine kept in History before it, whatever its setting: the document as it is in
        the editor, then the co-author's version, by name. Whether they were (the window says so only then).
        Never in the way of the combine: it loses neither side."""
        hist, uid = self.history_service, (payload.get("settings") or {}).get("id")
        try:
            if not uid or self.history_copy_unsaved(uid, path):
                return False
            if self.history_keep_unsaved(doc_id, payload, path, name) is None:   # (History off, and it has none yet)
                hist.keep_outside(uid, self._history_files(doc_id, payload)[1], "Your version, before prose combined it with a co-author’s", path=path, name=name or None,
                                  why="yours kept before a combine")
            settings = {k: v for k, v in (theirs["settings"] or {}).items() if k not in doc_history.FILE_ONLY}
            used = sorted(set(_assets_of(theirs["pandoc"], theirs["review"])))
            files = doc_history.files({**theirs, "assets": used}, settings, self.workspace(doc_id).assets)
            e = hist.keep_outside(uid, files, f"{f'{by}’s version' if by else 'The version saved elsewhere'}, before prose combined it with yours", path=path, name=name or None,
                                  why="a co-author's version kept before a combine")
            shared.remember(uid, (saved or {}).get("id"), (e or {}).get("id"))
            return True
        except Exception as exc:   # noqa: BLE001
            hist.note(f"the two sides of a combine not kept ({type(exc).__name__})")
            return False

    # The self-test's relay for writing together (editor/src/selftest-live.js): relay/relay.py, which a
    # checkout has and an installed prose doesn't; it stops with this prose, or when asked
    def selftest_live_relay(self, on: bool = True) -> dict:
        import json
        import subprocess
        import sys
        import tempfile
        was = getattr(self, "_selftest_relay", None)
        if was:
            was[0].communicate(timeout=30)
            was[1].cleanup()
            self._selftest_relay = None
        script = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "relay", "relay.py")
        if not on or not os.path.isfile(script):
            return {"relay": None}
        folder = tempfile.TemporaryDirectory(prefix="prose-relay-", ignore_cleanup_errors=True)
        p = subprocess.Popen([sys.executable, script, "--port", "0", "--data", folder.name, "--with-parent"], stdin=subprocess.PIPE,
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        self._selftest_relay = (p, folder)
        said = p.stdout.readline()
        if not said:   # (it stopped before it said where it listens)
            return {"relay": None, "why": f"the relay on this computer stopped as it started (exit code {p.wait(timeout=30)})"}
        return {"relay": f"ws://127.0.0.1:{json.loads(said)['port']}"}

    # Something listening on this computer that isn't a relay, for the self-test to show what the editor can't
    # reach: "open" gives its address, "seen" the paths asked of it (a connection that asked nothing: ""), "close"
    # stops it. Every connection counts, whatever the web view says became of it
    def selftest_live_listener(self, what: str = "open") -> dict:
        import socket
        import threading
        was = getattr(self, "_selftest_listener", None)
        if what == "seen":
            return {"seen": list(was[1]) if was else None}
        if was:
            try:
                was[0].shutdown(socket.SHUT_RDWR)   # (Linux: a thread waiting in accept() isn't woken by close alone)
            except OSError:
                pass
            was[0].close()
            self._selftest_listener = None
        if what != "open":
            return {}
        at, seen = socket.create_server(("127.0.0.1", 0)), []

        def hear(c, n):
            with c:
                c.settimeout(5)
                try:
                    seen[n] = (c.recv(4096).split(b"\r\n")[0].split(b" ") + [b"", b""])[1].decode("latin-1")
                    c.sendall(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                except OSError:
                    pass

        def listen():
            while True:
                try:
                    c, _ = at.accept()
                except OSError:   # (closed)
                    return
                seen.append("")
                threading.Thread(target=hear, args=(c, len(seen) - 1), daemon=True).start()
        threading.Thread(target=listen, daemon=True).start()
        self._selftest_listener = (at, seen)
        return {"address": f"ws://127.0.0.1:{at.getsockname()[1]}"}

    # The self-test's second window (editor/src/selftest-live.js: two people writing together, each in a window of
    # their own): "open" opens a blank document in one, "run" runs a script in it and gives back what it says,
    # "close" closes it
    def selftest_second(self, what: str, script: str = ""):
        mine = self._caller_win()
        if what == "open":
            was = set(self._windows)
            self.open_window()
            self._selftest_second = None
            for _ in range(600):
                new = next((k for k in list(self._windows) if k not in was and k != mine), None)
                if new:
                    self._selftest_second = new
                    return {"window": new}
                time.sleep(0.05)
            return {"window": None}
        w = self._windows.get(getattr(self, "_selftest_second", None) or "")
        if w is None:
            return None
        if what == "run":
            return w.evaluate_js(script)
        w.confirm_close = False
        w.destroy()
        for _ in range(200):
            if self._selftest_second not in self._windows:
                break
            time.sleep(0.05)
        self._selftest_second = None
        return True

    # The self-test's co-author (editor/src/selftest-sharing.js): another person's prose saving the same
    # file, or its note, as a second copy of prose on another computer would leave them
    def selftest_shared(self, what: str, path: str, given: dict | None = None) -> dict:
        given = given or {}
        name = given.get("name", "Dana")
        if what == "note":
            other = getattr(self, "_selftest_presence", None)
            if other is None:
                other = self._selftest_presence = Presence(os.path.join(self.selftest_dir(), "open-notes"), "0.4.0", beat=None)
            if given.get("ago") is not None:
                other.clock = lambda: time.time() - given["ago"]
            if given.get("leave"):
                other.leave("dana")
            else:
                other.enter("dana", path, name)
                other.refresh()
            return {"ok": True}
        if what == "notes":
            return {"notes": [os.path.basename(n) for n in notes_beside(path)]}
        if what == "size":   # (half: the file still as "part" left it)
            size = os.path.getsize(path)
            return {"size": size, "half": os.path.exists(path + ".whole") and size == os.path.getsize(path + ".whole") // 2}
        if what == "read":   # (the file's words, and whether every figure it uses is in it)
            import json
            import zipfile
            with zipfile.ZipFile(path) as z:
                pd, names = json.loads(z.read("document.json")), set(z.namelist())
                texts = {n: z.read(n) for n in ("references.json", "review.json")}
            used = sorted(set(_assets_of(pd, None)))
            return {"text": " ".join(_words(pd["blocks"]) + _words(pd.get("meta") or {})), "assets": len(used),
                    "missing": [a for a in used if f"assets/{a}" not in names],
                    "keys": [r.get("id") for r in json.loads(texts["references.json"])],
                    "comments": [m.get("text") for c in json.loads(texts["review.json"])["comments"].values() for m in c.get("thread") or []]}
        if what == "part":   # (the file half here, as a service that writes it in place leaves it)
            with open(path, "rb") as fh:
                data = fh.read()
            with open(path + ".whole", "wb") as fh:
                fh.write(data)
            with open(path, "wb") as fh:
                fh.write(data[: len(data) // 2])
            return {"ok": True}
        if what == "rest":
            os.replace(path + ".whole", path)
            return {"ok": True}
        # "save": the text's words changed ([[from, to], …], in the readable JSON), saved under their name
        import json
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            got = docfile.load(path, tmp)
            text = json.dumps(got["pandoc"], ensure_ascii=False)
            for a, b in given.get("swap") or []:
                if json.dumps(a, ensure_ascii=False) not in text:
                    return {"ok": False, "missing": a}
                text = text.replace(json.dumps(a, ensure_ascii=False), json.dumps(b, ensure_ascii=False), 1)
            pd = json.loads(text)
            if what == "figure":   # (a figure of hers after the last paragraph, its file one nobody here has)
                import hashlib
                src = next(b for b in pd["blocks"] if b["t"] == "Figure")
                old = _assets_of(src, None)[0]
                with open(os.path.join(tmp, old), "rb") as fh:
                    data = fh.read() + b"hers"
                new = hashlib.sha256(data).hexdigest() + os.path.splitext(old)[1]
                with open(os.path.join(tmp, new), "wb") as fh:
                    fh.write(data)
                hers = json.loads(json.dumps(src).replace(old, new).replace("fig-s1", "fig-s2"))
                inlines = [x for word in given["caption"].split() for x in ({"t": "Str", "c": word}, {"t": "Space"})][:-1]
                hers["c"][1][1] = [{"t": "Plain", "c": inlines}]
                pd["blocks"].append(hers)
            if given.get("cite"):   # (a paper she cites at the end of the last paragraph)
                pd["blocks"][-1]["c"].append({"t": "Cite", "c": [[{"citationId": given["cite"], "citationPrefix": [], "citationSuffix": [],
                    "citationMode": {"t": "NormalCitation"}, "citationNoteNum": 1, "citationHash": 0}], [{"t": "Str", "c": "[@cite]"}]]})
            if given.get("references"):   # (their details as she has them)
                hers = {r["id"]: r for r in given["references"]}
                got["references"] = [r for r in got["references"] if r.get("id") not in hers] + list(hers.values())
            got["settings"] = {**(got["settings"] or {}), **(given.get("settings") or {})}
            if given.get("comment"):   # (one whose words are gone)
                got["review"] = {**got["review"], "comments": {**got["review"]["comments"], "c-hers": {
                    "thread": [{"author": name, "date": "2026-12-22T14:32:00Z", "text": given["comment"]}], "resolved": False}}}
            was = shared.ident(got["saved"], got["mark"])
            saved = {"id": "dana" + str(time.time_ns()), "line": [was["id"], *was["line"]], "by": name, "t": given.get("t") or time.time()}
            if given.get("program"):   # (something that isn't prose: what the file says of itself left as it was)
                saved = got["saved"]
            dest = given.get("to") or path
            docfile.save(dest, pandoc_io.json_to_md(pd), got["review"], got["references"], got["settings"], tmp,
                         os.listdir(tmp), pd, saved=saved)
        return {"ok": True, "path": dest}


def _words(x) -> list[str]:
    if isinstance(x, dict):
        return [x["c"]] if x.get("t") == "Str" else [w for v in x.values() for w in _words(v)]
    return [w for v in x for w in _words(v)] if isinstance(x, list) else []


def _assets_of(pd: dict, review: dict | None) -> list[str]:
    """The figures a version of the document uses, as named among its assets."""
    import json
    import re
    text = json.dumps(pd) + json.dumps(review or {})
    return re.findall(r"\b[0-9a-f]{64}\.[a-z0-9]{2,5}\b", text)
