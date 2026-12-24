"""What the editor can ask of Python (each method is a call from editor/src/rpc.js): documents,
figures, the typeset pages, citations, exports, settings and the window."""
from __future__ import annotations

import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid

from .. import __version__, datalinks, docfile, exporting, journalfigs, journals, languagetool, launchclock, libsync, mathpaste, pandoc_io, paperpile, recovery, refcheck, tools, versions, wordimport
from .. import latexin, latexout, shared
from .. import backup as doc_backup
from .. import history as doc_history
from .. import themes
# (AI agents' switch, Settings ▸ AI agents, on by default since 8 Dec 2026: _labapp/agentchat.py imports
# no agent code; the chat itself, _labapp/agents/cli, is imported on the first call made while it's
# on, the page's first look at the start; switched off, never)
from .._labapp import agentchat
from .. import pictures as picture_files
from ..citations import Citations
from . import awake
from .api_archive import ArchiveApi
from .api_live import LiveApi
from .api_shared import SharedApi
from .. import archivelink
from ..constants import APP_NAME, DOC_EXT, DOC_EXTS, DOC_KIND, MOSAIC_EXT, MOSAIC_EXTS, SETTINGS_DIR, doc_stem, with_doc_ext
from ..render import Renderer
from ..workspace import Workspace

PREFS_FILE = os.path.join(SETTINGS_DIR, "prefs.json")
KEY_AGENTS = agentchat.KEY   # ("agents": Settings ▸ AI agents)
AGENTS_SAVE_FIRST = "Save the document first: the agent works in the document’s folder, and this one isn’t saved yet."
# The view: "beside" (Pages Beside, the default: a clean column to type in, the typeset pages large
# beside it, pagesFraction of the window, or hidden: pagesHidden) or "print" (Print Layout).
# layoutVersion 2: prefs written since Pages Beside came; older ones are moved to it once
# (_view_moved). Draft is no more: a view saved as "draft" is Pages Beside with the pages hidden.
DEFAULT_PREFS = {"user_name": "", "paperpile_url": "", "bib_files": [], "recent": [],
                 "view": {"layout": "beside", "layoutVersion": 2, "pagesFraction": 0.45, "pagesHidden": False, "pages": True,
                          "navigation": True, "comments": True, "breakMarks": True, "zoom": 1.0, "markup": "all"},
                 # How small a narrow window's or pane's words may get, percent of their usual size (100: never smaller)
                 "paneTextLeast": 75,
                 # Writing together (Settings; prose/live.py): off, with the relay's address (its starting code is in
                 # the credential store; relaysJoined: other relays, of sessions joined, each asked about once)
                 "together": False, "relay": "", "relaysJoined": [],
                 # (AI agents: the switch, "agents", on by default, "agentsChosen" (the person set it), and the
                 # pane's own settings; read only by it)
                 **agentchat.PREFS}


def _archive_ask_moved(prefs: dict, saved: dict) -> bool:
    """Settings ▸ Citation Sources' "add a document's papers to my library without asking"
    (archive_add_auto) was on by default before 21 Dec 2026, and Settings wrote it with every other
    setting, so a saved true alone isn't a choice: read once as off (a notice asks first), with
    archiveAskMoved for the window to say so once. One set since (archiveAddAutoChosen: prefs_set)
    is kept. Whether the settings file needs writing back (so the next start reads it the same)."""
    if isinstance(saved, dict) and saved.get("archive_add_auto") is True and saved.get("archiveAddAutoChosen") is not True:
        prefs["archive_add_auto"] = False
        prefs["archiveAskMoved"] = True
        prefs["archiveAddAutoChosen"] = False
        return True
    return False


def _view_moved(view: dict, saved: dict) -> dict:
    """The view from prefs saved before Pages Beside came (no layoutVersion): moved to Pages Beside
    once, the view it had kept as layoutBefore (the first-time hint names it); Print Layout chosen
    since is kept. Draft, saved before or since: Pages Beside with the pages hidden, the clean column
    Draft gave (draftMoved: the status bar says so once)."""
    before = view.get("layout")
    if not (isinstance(saved, dict) and saved.get("layoutVersion", 1) >= 2):
        if before in ("print", "draft"):
            view["layoutBefore"] = before
        view["layout"] = "beside"
        view["layoutVersion"] = 2
    if before == "draft":
        view["layout"] = "beside"
        view["layoutBefore"] = "draft"
        view["pagesHidden"] = True
        view["draftMoved"] = True
    return view
def _theme_moved(prefs: dict) -> dict:
    """The theme as saved before the suite's themes came, carried over: prose's Light, Dark and Use
    System Setting are the themes "light" and "dark" and Match the system (by day Light, at night
    Dark, unless chosen otherwise); a theme no longer known is Match the system (themes.py setting)."""
    if "theme" in prefs:
        prefs["theme"] = themes.setting(prefs["theme"])
    for key, default in (("theme_day", "light"), ("theme_night", "dark")):
        if key in prefs and prefs[key] not in themes.BY_ID:
            prefs[key] = default
    return prefs


# The open and save boxes' file types: any prose document opens (.pwf, an older .prose); a new
# one, and Save As, is saved as .pwf (constants.py has the one list)
OPEN_PATTERN = ";".join(f"*{ext}" for ext in DOC_EXTS)
OPEN_TYPES = (f"{DOC_KIND}s ({OPEN_PATTERN})",)
SAVE_TYPES = (f"{DOC_KIND}s (*{DOC_EXT})",)
RESTORED_PATHS = "historyRestoredPaths"   # (a document written by Restore from Backup and not saved since: where)
UNIT_MM = {"mm": 1.0, "cm": 10.0, "in": 25.4, "pt": 25.4 / 72, "px": 25.4 / 96}


def _length_mm(value: str | None) -> float:
    m = re.match(r"^\s*([0-9.]+)\s*(mm|cm|in|pt|px)?\s*$", value or "")
    return round(float(m.group(1)) * UNIT_MM[m.group(2) or "px"], 2) if m else 0.0


# Opening a file in its own app or showing it in its folder is the shared library's
# (_labapp/platform.py): a file that would run as a program is shown, never opened
from .._labapp.platform import RUNNABLE, open_path as _open_path   # noqa: E402,F401



def double_click_time() -> float:
    """The longest gap between a double-click's two clicks, in seconds, as the system has it (System
    Settings ▸ Mouse/Accessibility on a Mac, the Mouse control panel in Windows); 0.5 elsewhere."""
    try:
        if sys.platform == "darwin":
            import AppKit
            t = float(AppKit.NSEvent.doubleClickInterval())
        elif sys.platform == "win32":
            import ctypes
            t = ctypes.windll.user32.GetDoubleClickTime() / 1000
        else:
            t = 0.5
    except Exception:
        t = 0.5
    return t if 0.05 <= t <= 10 else 0.5


class Api(ArchiveApi, SharedApi, LiveApi, agentchat.AgentChatApi):   # (archive's libraries: api_archive.py; the AI agents tab: _labapp/agentchat.py)
    def __init__(self):
        # The app's windows, a document in each, by number (pywebview's Window objects), and what
        # each has open: {path, dirty, doc_id, title}. Each editor sends its window's number with
        # every request (server.py), so `window` is the one asking (as mosaic does)
        self._windows: dict[str, object] = {}
        self._win_state: dict[str, dict] = {}
        self._snapshots: dict[str, dict] = {}   # (a manuscript's copies for its response's line numbers, by its id)
        self._messages: dict[str, list] = {}    # (messages for a document's window, by its file)
        self._line_ws: dict[str, object] = {}   # (a manuscript read from its file for line numbers, by path)
        self._caller = threading.local()
        self._next_win = 1
        self._win_lock = threading.Lock()
        self._prefs_lock = threading.RLock()
        self._new_window = None                # window.py's: opens a window (path, kind)
        self.hidden_windows = False            # the smoke test's: windows are never shown
        # Documents the Finder opened prose with (macopen.py) wait for the first editor
        self._launched = threading.Event()
        self._launched.set()
        self._launch_docs: list[str] = []
        self._launch_taken = False
        self._ready: set[str] = set()          # windows whose editor has started
        self.jobs: dict[str, dict] = {}   # exports running in the background (export_start)
        self.workspaces: dict[str, Workspace] = {}
        self.lock = threading.Lock()
        self._prefs = None
        self.citations = Citations(self.prefs_get, self.prefs_set)
        # History (File ▸ History…): each document's checkpoints, kept on this computer unless it's
        # switched off in Settings (prose/history.py; on by default since 0.3.0, when prose stopped
        # keeping its own versions, versions.py, now only read), and backed up to GitHub once you
        # sign in there and turn it on (backup.py: labapp's)
        self.backups = doc_backup.backups(self.prefs_get, self.prefs_set, doc_name=self._history_doc_name,
                                          last_ok=self._history_backed_up)
        self.history_service = doc_history.make_service(self.prefs_get, self.prefs_set, author=self._history_author,
                                                        notify=self._history_notify, backup_target=self.backups.target,
                                                        backup_ready=self.backups.ready)
        self._history_starting = None          # (history_start's thread: the import, then the one notice)
        self._history_quitting = False         # (history_close: the start begins nothing more)
        self._updater = None                   # updates.Updater, made when first needed
        self.restart_asked = False             # Restart Now: closing keeps the recovery copies
        self._recovered_at: dict[str, float] = {}   # (when each document's recovery copy was last kept)
        # AI agents (the ribbon's AI Agents tab, on unless Settings ▸ AI agents is off): the one method
        # the page calls is agentchat(action, payload), labapp's; off, it answers only that it's off.
        # The page's first look starts the search for the programs in the background (never holding
        # up the window). The self-test never looks for them on this computer: only a stand-in it names
        smoke = bool(os.environ.get("PROSE_SMOKE"))
        self._agentchat_gate = agentchat.Gate(self.prefs_get, self.prefs_set, app="prose", folder=SETTINGS_DIR,
                                              **({"search": False, "shell": False} if smoke else {}))
        self._agentchat_convs: dict[str, set] = {}   # (each window's conversations: closing it stops them)

    # 0. Windows: one per document
    @property
    def window(self):
        """The window the current request came from (outside a request, the first one)."""
        win = getattr(self._caller, "win", None)
        windows = dict(self._windows)   # (a window can close meanwhile)
        if win in windows:
            return windows[win]
        return next(iter(windows.values()), None)

    @window.setter
    def window(self, w) -> None:
        """One window, as window 1 (or none)."""
        self._windows.clear()
        if w is not None:
            self._windows["1"] = w

    @property
    def current_path(self) -> str | None:
        """The calling window's document file (None: never saved)."""
        return self._win_state.get(self._caller_win() or "", {}).get("path")

    def _caller_win(self) -> str | None:
        win, windows = getattr(self._caller, "win", None), list(self._windows)
        return win if win in windows else next(iter(windows), None)

    def _reserve_window(self) -> str:
        """The number for a window about to open (its editor's address carries it)."""
        with self._win_lock:
            win = str(self._next_win)
            self._next_win += 1
            return win

    def _add_window(self, win: str, w) -> None:
        self._windows[win] = w

    def _remove_window(self, win: str) -> None:
        """A window closed: its document's working folder and recovery copy go (it was saved,
        or closed without saving when asked)."""
        self._windows.pop(win, None)
        awake.awake(win, False)
        state = self._win_state.pop(win, {})
        self._ready.discard(win)
        self._stop_agents(win)
        if state.get("doc_id"):
            self.close_document(state["doc_id"])

    def path_of_uid(self, uid: str) -> str | None:
        """The file open in the window with this pywebview id (the title bar's menu)."""
        for win, w in list(self._windows.items()):
            if getattr(w, "uid", None) == uid:
                return self._win_state.get(win, {}).get("path")
        return None

    def _show(self, w) -> None:
        if not self.hidden_windows:
            w.show()
        if sys.platform == "darwin":
            from . import macmenu
            macmenu.note_front(w.uid)   # the menu bar's commands go to it

    def show_document(self, path: str) -> bool:
        """Bring the window that has this document open to the front; False if none has."""
        key = os.path.realpath(path)
        for win, state in list(self._win_state.items()):
            w = self._windows.get(win)
            if w is not None and state.get("path") == key:
                self._show(w)
                return True
        return False

    def open_window(self, path: str | None = None, kind: str = "open") -> dict:
        """A new window: with this document (kind "open"; one open already comes to the front
        instead), importing this Word file ("import"), a new document ("new"), or the sample
        document ("sample")."""
        if self._new_window is None or not self._windows:
            return {"opened": False}
        if kind == "open" and path and self.show_document(path):
            return {"shown": True}
        self._new_window(os.path.abspath(os.path.expanduser(path)) if path else None, kind)
        return {"opened": True}

    def close_window(self) -> bool:
        """Close the calling window, unless it's the last."""
        win = self._caller_win()
        if win is None or len(self._windows) < 2:
            return False
        w = self._windows[win]
        w.confirm_close = False
        threading.Timer(0.1, w.destroy).start()   # once this answer is back with the editor
        return True

    def launch_documents(self) -> list[str]:
        """The documents prose was opened with from the Finder, for the first editor to open; []
        for the others. Waits for the app to finish launching, when macOS has handed them over."""
        self._launched.wait(5)
        with self._win_lock:
            win = self._caller_win()
            if win is not None:
                self._ready.add(win)
            if self._launch_taken:
                return []
            self._launch_taken = True
            docs, self._launch_docs = self._launch_docs, []
        return docs

    def _system_open(self, paths: list[str]) -> list[str]:
        """Documents macOS asks prose to open while it runs: one open already comes to the front,
        and before any editor has started they wait for the first. Returns the rest, for the
        editor in front to open (macopen.py)."""
        rest = [p for p in paths if not self.show_document(p)]
        with self._win_lock:
            if rest and not self._launch_taken:
                self._launch_docs.extend(rest)
                return []
        return rest

    def _ready_uids(self) -> list[str]:
        return [w.uid for win, w in list(self._windows.items()) if win in self._ready]

    # 1. The app and its settings
    def hello(self) -> dict:
        from .. import fonts
        if not getattr(self, "_library_started", False) and not self._library_offline():
            self._library_started = True   # (the journal library's list, read at most once a day, in the background)
            from .. import journallibrary
            journallibrary.refresh_in_background(self._library())
        listed = journals.lists(refresh=True)
        return {"version": __version__, "app": APP_NAME, "docExt": DOC_EXT, "docExts": list(DOC_EXTS), "mosaicExts": list(MOSAIC_EXTS), "journals": listed["journals"],   # (your own journals read again: one added in mosaic since)
                "journalsAway": listed["away"],   # (known, and not on this computer yet: listed, marked, and fetched when chosen)
                "placeholders": journals.placeholders(),
                "renamedJournals": dict(journals.RENAMED),   # (old journal ids, as they are now: editor/src/journalids.js)
                "fonts": fonts.available(), "fontFallbacks": fonts.FALLBACKS, "sizes": fonts.SIZES, "prefs": self.prefs_get(), "platform": sys.platform,
                "themes": themes.catalog(),   # (View ▸ Theme and Settings' gallery: themes.py)
                # (archive's menu items, buttons and settings only when it has a library here: archivelink.py)
                "archive": self.archive.present(), "archiveShared": archivelink.shared_ready(),
                # (the system's double-click time, seconds: a click on a cross-reference waits that long
                # before following it, so a double-click can still open its dialog)
                "doubleClick": double_click_time(),
                # (the menus in the window: Windows and Linux; on a Mac with PROSE_HTML_MENUS, to try them)
                "html_menus": sys.platform != "darwin" or bool(os.environ.get("PROSE_HTML_MENUS")),
                # documents open in windows of their own; whether this is the window prose opened with
                "windows": self._new_window is not None, "firstWindow": self._caller_win() in (None, "1"),
                # (when prose started, for the first window: how long its document took to open, launchclock.py)
                "launch": launchclock.take() if self._caller_win() in (None, "1") else None}

    def prefs_get(self) -> dict:
        # (read once, by whichever thread asks first, the others waiting: History's start asks from a
        # thread of its own while the window's start sets the self-test's name. Two reads at once each
        # made settings of their own, and the slower replaced the other's, losing what was set meanwhile)
        if self._prefs is None:
            with self._prefs_lock:
                if self._prefs is None:
                    prefs = json.loads(json.dumps(DEFAULT_PREFS))
                    saved = {}
                    try:
                        with open(PREFS_FILE, encoding="utf-8") as fh:
                            saved = json.load(fh)
                        prefs.update({k: v for k, v in saved.items() if k != "view"})
                        saved_view = saved.get("view") if isinstance(saved.get("view"), dict) else {}
                        prefs["view"].update(saved_view)
                        _view_moved(prefs["view"], saved_view)
                    except (OSError, ValueError, AttributeError):
                        saved = {}
                    # (whether prose ran here before: History's one notice that it's on now, history_start)
                    self._prefs_existed = bool(saved)
                    # (History's settings whole, on unless the person turned it off: prose/history.py rules.
                    # historyOffered, the one-time offer to turn it on while it was off by default, is retired)
                    prefs["history"] = doc_history.rules(saved.get("history"))
                    prefs.pop("historyOffered", None)
                    # (AI agents: on unless the person turned it off. prose saved "agents": false with every
                    # other setting while off was the default, so that alone isn't a choice: _labapp/agentchat.py)
                    agentchat.settle(prefs, saved, SETTINGS_DIR)
                    ask_moved = _archive_ask_moved(prefs, saved)
                    _theme_moved(prefs)
                    # (the journal last chosen, saved under an id it had before: its id now, journals.current_key)
                    if isinstance(prefs.get("last_journal"), str):
                        prefs["last_journal"] = journals.current_key(prefs["last_journal"])
                    self._prefs = prefs
                    if agentchat.settled(prefs, saved) or ask_moved:
                        # (that old false read once: written back as settled, so the tab used from now on
                        # can't make it a choice at a later start)
                        self._write_prefs_file(prefs)
        return self._prefs

    @staticmethod
    def _write_prefs_file(prefs: dict) -> None:
        os.makedirs(SETTINGS_DIR, exist_ok=True)
        tmp = f"{PREFS_FILE}.{uuid.uuid4().hex[:8]}.tmp"
        try:
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump(prefs, fh, indent=1)
            os.replace(tmp, PREFS_FILE)
        except OSError as exc:   # (read-only settings folder: kept in memory for this run)
            print(f"Couldn't write the settings: {exc}", file=sys.stderr, flush=True)
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)

    def prefs_set(self, changes: dict) -> dict:
        # (one change at a time: each window's requests come on threads of their own; and a temporary
        # file of its own, so another prose running at once can't write over it half-way)
        changes = agentchat.chosen(changes)   # (Settings ▸ AI agents' switch: the person's own, kept at every start)
        if isinstance(changes, dict) and "archive_add_auto" in changes and "archiveAddAutoChosen" not in changes:
            changes = {**changes, "archiveAddAutoChosen": True}   # (likewise archive's "add without asking": _archive_ask_moved)
        with self._prefs_lock:
            prefs = self.prefs_get()
            for k, v in changes.items():
                if k == "view" and isinstance(v, dict):
                    prefs["view"].update(v)
                else:
                    prefs[k] = v
            self._write_prefs_file(prefs)
            if "holdMenu" in changes and sys.platform == "darwin":   # (the Mac's accent menu: macpresshold.py)
                from . import macpresshold
                macpresshold.apply(changes["holdMenu"] is not False)
        if "macWritingHelp" in changes and sys.platform == "darwin":   # (Settings' switch: every window now, macwriting.py)
            try:
                from . import macwriting
                macwriting.apply(self)
            except Exception as exc:   # noqa: BLE001 (the next start has it)
                print(f"Couldn't change the Mac's writing help: {exc}", file=sys.stderr, flush=True)
        if KEY_AGENTS in changes and getattr(self, "_agentchat_gate", None) is not None:
            # (Settings ▸ AI agents off: every agent stopped now; on: the programs looked for, in the background)
            self._agentchat_gate.switched(bool(changes[KEY_AGENTS]))
        return prefs

    def mac_accent_menu(self) -> bool | None:
        """Whether the Mac's own press-and-hold accent menu is on in prose (None off the Mac): off
        while prose's hold menu is (macpresshold.py; the self-test checks it)."""
        if sys.platform != "darwin":
            return None
        from . import macpresshold
        return macpresshold.mac_menu_on()

    def _remember(self, path: str) -> None:
        recent = [p for p in self.prefs_get().get("recent", []) if p != path]
        self.prefs_set({"recent": [path] + recent[:9]})
        if sys.platform == "darwin":
            try:
                from PyObjCTools import AppHelper

                from . import macmenu
                AppHelper.callAfter(macmenu.set_recent, self.prefs_get()["recent"])
            except Exception:   # noqa: BLE001 (the menu just isn't updated)
                pass

    # 2. Documents
    def workspace(self, doc_id: str) -> Workspace:
        return self.workspaces[doc_id]

    def _new_workspace(self) -> Workspace:
        ws = Workspace()
        ws.renderer = Renderer(ws)
        with self.lock:
            self.workspaces[ws.id] = ws
        return ws

    def new_document(self) -> dict:
        return {"docId": self._new_workspace().id}

    def sample_document(self) -> dict:
        """Help ▸ Sample Document (and the first time prose opens): a short made-up paper showing what
        prose does (samples/welcome.md; its references and comments in welcome.json), its figure
        drawn by Typst (samples/figure.typ), as a new document that isn't saved anywhere."""
        import typst
        here = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "samples")
        ws = self._new_workspace()
        fig = os.path.join(ws.dir, "sample-figure.pdf")
        with open(fig, "wb") as fh:
            fh.write(typst.compile(os.path.join(here, "figure.typ"), format="pdf"))
        try:
            info = ws.add_figure(fig)
        finally:
            os.remove(fig)
        with open(os.path.join(here, "welcome.md"), encoding="utf-8") as fh:
            md = (fh.read().replace("assets/SAMPLE_FIGURE", f"assets/{info['asset']}")
                  .replace("SAMPLE_W", f"{info['width']}mm").replace("SAMPLE_H", f"{info['height']}mm"))
        with open(os.path.join(here, "welcome.json"), encoding="utf-8") as fh:
            extra = json.load(fh)
        return {"docId": ws.id, "path": None, "name": "Welcome to prose", "pandoc": pandoc_io.md_to_json(md),
                "review": extra.get("review") or {"comments": {}}, "references": extra.get("references") or [],
                "settings": extra.get("settings") or {}}

    def journal_starter(self, key: str) -> dict | None:
        """A template's starter document (a house template's sections), as pandoc JSON."""
        path = journals.journal(key).get("starter")
        if not path or not os.path.isfile(path):
            return None
        with open(path, encoding="utf-8") as fh:
            return pandoc_io.md_to_json(fh.read())

    def close_document(self, doc_id: str) -> bool:
        """A document closed: saved, or its changes thrown away when asked (its recovery copy too).
        Closing to install an update (Restart Now) keeps the copy: it's offered back when the new
        version opens."""
        ws = self.workspaces.pop(doc_id, None)
        if self._presence is not None:
            self._presence.leave(doc_id)   # (the note that it's open here: presence.py)
        self.live_uninvite(doc_id, keep=self.restart_asked)   # (writing together: the invitation, but for an update's restart)
        if ws:
            ws.close()
        if not self.restart_asked:
            recovery.discard(doc_id)
        return True

    def _dialog_open(self, types: tuple, title: str = "") -> str | None:
        import webview
        res = self.window.create_file_dialog(webview.FileDialog.OPEN, allow_multiple=False, file_types=types)
        return res[0] if res else None

    def _dialog_save(self, name: str, types: tuple) -> str | None:
        answer = getattr(self, "_selftest_save", None)
        if answer is not None:   # (the self-test's stand-in for the save box: selftest_next_save)
            self._selftest_save, self._selftest_offered = None, name
            return os.path.join(answer, name) if os.path.isdir(answer) else answer
        import webview
        res = self.window.create_file_dialog(webview.FileDialog.SAVE, save_filename=name, file_types=types)
        if not res:
            return None
        return res if isinstance(res, str) else res[0]

    def choose_file(self, kind: str = "document") -> str | None:
        """Ask which file to open: a prose document, a Word file or LaTeX (File ▸ Open: a Word file or a
        LaTeX manuscript opens as a new prose document), just a Word file, either to compare, or a PDF."""
        if kind == "word":
            return self._dialog_open(("Word documents (*.docx)",))
        if kind == "document":   # (and LaTeX: a .tex, an Overleaf zip, latexin.py)
            return self._dialog_open((f"{DOC_KIND}s, Word documents and LaTeX ({OPEN_PATTERN};*.docx;*.tex;*.zip)",))
        if kind == "compare":
            return self._dialog_open((f"{DOC_KIND}s and Word documents ({OPEN_PATTERN};*.docx)",))
        if kind == "pdf":
            return self._dialog_open(("PDFs (*.pdf)",))
        return self._dialog_open(OPEN_TYPES)

    # Compare (editor/src/compare.js): this document and another version of it, the differences
    # tracked, in a window of its own
    def compare_author(self, path: str) -> str:
        """Who made a version: a Word file's last author (its own record), else the file's name."""
        if path.lower().endswith(".docx"):
            try:
                import zipfile
                xml = zipfile.ZipFile(path).read("docProps/core.xml").decode("utf-8", "replace")
                for tag in ("cp:lastModifiedBy", "dc:creator"):
                    m = re.search(rf"<{tag}>([^<]+)</{tag}>", xml)
                    if m and m.group(1).strip():
                        return m.group(1).strip()
            except (KeyError, OSError, ValueError):
                pass
        return os.path.splitext(os.path.basename(path))[0]

    def compare_start(self, doc_id: str, pandoc: dict, references: list, settings: dict, name: str,
                      other: str, other_is_revised: bool = True, author: str = "", here: bool = False,
                      view: str = "tracked") -> dict:
        """Load the other version (a Word file or a prose document) into a new document's folder,
        with this document's figures, and open a window that compares them (or, with one window,
        hand the versions back): {"opened": True} or the versions for the editor to compare. view:
        how that window shows them, "tracked" (changes to accept or reject) or "beside" (the two
        versions side by side, editor/src/sidebyside.js)."""
        ws = self._new_workspace()
        try:
            got = self._word_into(other, ws) if other.lower().endswith(".docx") else self._prose_into(other, ws)
        except Exception:
            self.close_document(ws.id)
            raise
        mine = self.workspaces.get(doc_id)
        if mine is not None:   # (this document's figures, for its side of the comparison)
            for f in os.listdir(mine.assets):
                if not os.path.exists(os.path.join(ws.assets, f)):
                    shutil.copyfile(os.path.join(mine.assets, f), os.path.join(ws.assets, f))
        refs = {r.get("id"): r for r in [*(references or []), *(got.get("references") or [])] if r.get("id")}
        other_name = os.path.splitext(os.path.basename(other))[0]
        job = {"docId": ws.id, "original": got["pandoc"] if not other_is_revised else pandoc,
               "revised": got["pandoc"] if other_is_revised else pandoc, "references": list(refs.values()),
               "settings": settings, "author": author or self.compare_author(other),
               # (a Word file: what Word has for prose's own is set aside when comparing, compare.js)
               "wordSide": ("revised" if other_is_revised else "original") if other.lower().endswith(".docx") else None,
               "name": f"{name} compared with {other_name}" if other_is_revised else f"{other_name} compared with {name}",
               # (what each side is called, side by side)
               "oldName": name if other_is_revised else other_name, "newName": other_name if other_is_revised else name,
               "view": "beside" if view == "beside" else "tracked"}
        return self._compare_open(job, here)

    def _compare_open(self, job: dict, here: bool) -> dict:
        """A comparison's versions to a window of its own ({"opened": True}), or handed back (one
        window, or here) for the editor to compare."""
        if here or self._new_window is None or not self._windows:
            return job
        token = uuid.uuid4().hex
        self._compares = getattr(self, "_compares", {})
        self._compares[token] = job
        self._new_window(None, f"compare:{token}")
        return {"opened": True}

    def history_compare(self, doc_id: str, doc_uid: str, older: str, newer: str | None, pandoc: dict, references: list,
                        settings: dict, names: dict, author: str = "", here: bool = False, view: str = "tracked") -> dict:
        """File ▸ History… ▸ Compare…: two of a document's checkpoints (or versions kept before
        History), the older one's differences from the newer; newer None: from the document as it
        is (its pandoc JSON and references). names: {"old", "new"}, what each is called. As
        compare_start: {"opened": True}, or the versions for the editor to compare."""
        ws = self._new_workspace()
        try:
            was = self._kept(doc_uid, older, ws.assets)
            now = self._kept(doc_uid, newer, ws.assets) if newer else None
        except Exception:
            self.close_document(ws.id)
            raise
        mine = self.workspaces.get(doc_id)
        if mine is not None and now is None:   # (the document as it is: its figures)
            for f in os.listdir(mine.assets):
                if not os.path.exists(os.path.join(ws.assets, f)):
                    shutil.copyfile(os.path.join(mine.assets, f), os.path.join(ws.assets, f))
        newest = (now.get("references") if now else references) or []
        refs = {r.get("id"): r for r in [*(was.get("references") or []), *newest] if r.get("id")}
        names = names or {}
        job = {"docId": ws.id, "original": was["pandoc"], "revised": now["pandoc"] if now else pandoc,
               "references": list(refs.values()), "settings": (now.get("settings") if now else settings) or settings,
               "author": author or "Compared", "wordSide": None,
               "name": f"{names.get('new') or 'Newer'} compared with {names.get('old') or 'older'}",
               "oldName": names.get("old") or "", "newName": names.get("new") or "",
               "view": "beside" if view == "beside" else "tracked"}
        return self._compare_open(job, here)

    def window_with(self, pandoc: dict, settings: dict, name: str, here: bool = False) -> dict:
        """A new document (the Response to Reviewers, say) in a window of its own: {"opened": True},
        or (one window, or here) the document for the editor to load."""
        ws = self._new_workspace()
        job = {"docId": ws.id, "path": None, "pandoc": pandoc, "settings": settings, "name": name,
               "references": [], "review": {"comments": {}}}
        if here or self._new_window is None or not self._windows:
            return job
        token = uuid.uuid4().hex
        self._compares = getattr(self, "_compares", {})
        self._compares[token] = job
        self._new_window(None, f"job:{token}")
        return {"opened": True}

    def window_job_take(self, token: str) -> dict | None:
        return getattr(self, "_compares", {}).pop(token, None)

    def compare_take(self, token: str) -> dict | None:
        """The versions a new window compares (compare_start)."""
        return getattr(self, "_compares", {}).pop(token, None)

    def _prose_into(self, path: str, ws) -> dict:
        got = docfile.load(path, ws.assets)
        return {"pandoc": got["pandoc"] or pandoc_io.md_to_json(got["markdown"]), "references": got["references"]}

    def open_document(self, path: str | None = None) -> dict | None:
        """Open a prose document (.pwf, or an older .prose; asking which, if no path): its text as
        pandoc JSON and the rest. Its path stays as it is, so Save saves it under its own name."""
        path = path or self._dialog_open(OPEN_TYPES)
        if not path:
            return None
        ws = self._new_workspace()
        seen = datalinks.stamp(path)   # (before it's read: a co-author's save meanwhile is then noticed as a change)
        try:
            got = docfile.load(path, ws.assets)
        except docfile.DocumentError:
            self.close_document(ws.id)
            raise
        pd = got["pandoc"] or pandoc_io.md_to_json(got["markdown"])
        # (the version a co-author's save is combined against: shared.py)
        track = self._track(ws)
        version = shared.ident(got["saved"], got["mark"])
        base = track.keep({**got, "pandoc": pd}, got["mark"], version)
        track.has(version)
        self._remember(os.path.abspath(path))
        # (an Export with History: the history it carries taken in, or with History off, offered: history_import)
        history = self._history_on_open(path)
        return {"docId": ws.id, "path": os.path.abspath(path), "name": os.path.splitext(os.path.basename(path))[0],
                "pandoc": pd, "review": got["review"],
                "references": got["references"], "settings": got["settings"], "stamp": seen, "base": base,
                **self._journals_brought(got), **({"history": history} if history else {})}

    def _journals_brought(self, got: dict) -> dict:
        """A document opened that brought its journal to a computer without it: every journal, for the
        editor's lists. The library's own copy takes its place in the background, when it can be read."""
        if not got.get("journals"):
            return {}
        if not self._library_offline():
            from .. import journallibrary
            journallibrary.refresh_in_background(self._library(), force=True)
        return {"journals": journals.public()}

    def import_word(self, path: str | None = None) -> dict | None:
        """A Word file as a new prose document: its text, comments, tracked changes and pictures."""
        path = path or self._dialog_open(("Word documents (*.docx)",))
        if not path:
            return None
        ws = self._new_workspace()
        got = self._word_into(path, ws)
        # (a CRediT statement prose wrote stays text: a new document has no ticks to make it from)
        got["pandoc"]["blocks"] = pandoc_io.credit_as_text(got["pandoc"].get("blocks", []))
        return got

    def _word_into(self, path: str, ws) -> dict:
        """A Word file converted into this workspace: the document as import_word gives it."""
        media = os.path.join(ws.dir, "media")
        # (the reference list archive or prose wrote out of a copy: prose makes the list; wordimport.py)
        src = path
        unlisted = os.path.join(ws.dir, "import-carrier.docx")
        if wordimport.strip_carrier_bibliography(path, unlisted):
            src = unlisted
        # (highlights, font colours and capitals marked for pandoc in a copy: wordimport.py)
        marked = os.path.join(ws.dir, "import-marked.docx")
        looks = wordimport.mark_looks(src, marked)
        pd = pandoc_io.docx_to_json(marked if looks else src, media)
        if looks:
            wordimport.looks_from_marks(pd)
            os.remove(marked)
        if src != path:
            os.remove(src)
        # Pictures become the document's figures, at the size Word showed them
        images: list = []
        exporting._images(pd, images)
        for img in images:
            src = img["c"][2][0]
            full = src if os.path.isabs(src) else os.path.join(ws.dir, src)
            if not os.path.isfile(full):
                full = os.path.join(media, os.path.basename(src))
            try:
                info = ws.add_figure(full)
            except (ValueError, OSError):
                continue
            kv = dict(img["c"][0][2])
            width = _length_mm(kv.get("width")) or info["width"]
            img["c"][0][2] = [["page", "1"], ["width", f"{width}mm"]]
            img["c"][2][0] = f"assets/{info['asset']}"
        # Tidying (wordimport.py): replies into their threads, empty headings out
        threads = wordimport.thread_replies(path, pd, paperpile.stringify)
        dropped = wordimport.drop_empty_headings(pd, paperpile.stringify)
        # Paperpile's citations from Google Docs (paperpile.py): into citations, where the library has them
        refs, report = [], None
        if paperpile.find(pd):
            pd, refs, report = self._link_paperpile(pd, {})
        # Citations linked to their papers (archive's Word add-in, prose's own Word files: the citation
        # carrier): citations again, of the libraries' papers or as the file describes them
        carried = None
        if wordimport.has_carrier_links(pd):
            from .._labapp.references import carrier
            try:
                data = carrier.read_docx(path).get("data")
            except Exception:   # noqa: BLE001 (an unreadable part: the links alone)
                data = None
            more, carried = wordimport.carrier_citations(pd, data, self.citations.library())
            have = {r.get("id") for r in refs}
            refs = refs + [r for r in more if r.get("id") not in have]
        return {"docId": ws.id, "path": None, "name": os.path.splitext(os.path.basename(path))[0], "pandoc": pd,
                "review": {"comments": threads}, "references": refs, "paperpile": report, "carrier": carried,
                "tidied": {"emptyHeadings": dropped, "replies": sum(len(t["thread"]) - 1 for t in threads.values())},
                "settings": {"journal": self.prefs_get().get("last_journal") or journals.DEFAULT}}

    def _link_paperpile(self, pd: dict, choices: dict, force: bool = False) -> tuple[dict, list, dict]:
        """Paperpile's citations into citations of the libraries' references: (pandoc, the
        references now cited, report)."""
        items = self.citations.library(force=force)
        found = paperpile.find(pd)
        mapping, report = paperpile.resolve(found, items, choices)
        report["converted"] = paperpile.convert(pd, mapping)
        report["sources"] = self.citations.status()
        index = {it.get("id"): it for it in items}
        refs = [index[k] for k in dict.fromkeys(mapping.values()) if k in index]
        return pd, refs, report

    def paperpile_link(self, pandoc: dict, choices: dict | None = None) -> dict:
        """References ▸ Link Paperpile Citations, and the choices after an import: the document
        with Paperpile's citations made into citations, the references they cite, and a report."""
        if not paperpile.find(pandoc):
            return {"pandoc": None, "references": [], "paperpile": {"links": 0}}
        pd, refs, report = self._link_paperpile(pandoc, choices or {}, force=True)
        return {"pandoc": pd, "references": refs, "paperpile": report}

    # LaTeX in and out (latexin.py, latexout.py; the editor's side: editor/src/latexio.js)
    def import_latex(self, path: str | None = None) -> dict | None:
        """A LaTeX manuscript (a .tex, its project folder, or an Overleaf "Download Source" zip) as a
        new document, as import_word gives a Word file, with "latex": what came in and what couldn't.
        The LaTeX files are only read."""
        path = path or self._dialog_open(("LaTeX manuscripts and Overleaf zips (*.tex;*.zip)",))
        if not path:
            return None
        ws = self._new_workspace()
        try:
            got = latexin.open_project(path, ws, self.citations.library)
        except Exception:
            self.close_document(ws.id)
            raise
        return {"docId": ws.id, "path": None, "name": got["name"], "pandoc": got["pandoc"], "review": {"comments": {}},
                "references": got["references"], "latex": got["report"],
                "settings": {"journal": self.prefs_get().get("last_journal") or journals.DEFAULT}}

    def latex_sources(self, paths: list) -> list:
        """Of files dropped on a window, the LaTeX manuscripts: a .tex, a folder with one, an Overleaf zip."""
        return [p for p in paths if isinstance(p, str) and latexin.is_source(p)]

    def paste_latex(self, text: str, doc_ids: list | None = None, known: list | None = None) -> dict:
        """LaTeX source pasted as text: {"pandoc", "references" (from the libraries, for keys the
        document doesn't have), "report"}."""
        return latexin.from_text(text, doc_ids or [], known or [], self.citations.library)

    def copy_latex(self, pandoc: dict) -> str:
        """Edit ▸ Copy as LaTeX: the selection (pandoc JSON) as LaTeX source."""
        return latexout.latex_of(pandoc)

    def selftest_latex_project(self, check: str | None = None) -> dict:
        """The self-test's LaTeX manuscript: a project folder (main.tex with an \\input, refs.bib, a
        two-page figure) and the same as an Overleaf zip, with a fingerprint of the folder's files;
        check: a folder, its fingerprint now (to see that opening it wrote nothing)."""
        import hashlib

        def print_of(folder: str) -> str:
            h = hashlib.sha256()
            for root, dirs, files in sorted(os.walk(folder)):
                dirs.sort()
                for f in sorted(files):
                    full = os.path.join(root, f)
                    h.update(os.path.relpath(full, folder).encode() + b"\0" + str(os.path.getmtime(full)).encode() + b"\0")
                    with open(full, "rb") as fh:
                        h.update(fh.read())
            return h.hexdigest()
        if check:
            return {"hash": print_of(check)}
        import zipfile

        import typst
        top = os.path.join(self.selftest_dir(), "latex")
        folder = os.path.join(top, "Leaf paper")
        shutil.rmtree(top, ignore_errors=True)
        os.makedirs(os.path.join(folder, "figures"))
        os.makedirs(os.path.join(folder, "sections"))
        files = {
            "main.tex": "\\documentclass{article}\n\\usepackage{graphicx,booktabs,natbib}\n\\graphicspath{{figures/}}\n"
                        "\\title{Leaf shape in \\emph{Betula}}\n\\author{Jane Doe \\and John Roe}\n\\begin{document}\n\\maketitle\n"
                        "\\begin{abstract}\nLeaves vary.\n\\end{abstract}\n\\section{Introduction}\\label{sec:intro}\n"
                        "Leaves differ \\citep{smith2020, doe2019}; \\citet{smith2020} measured them (Figure~\\ref{fig:leaf}, "
                        "Table~\\ref{tab:n}, equation~\\eqref{eq:area}).\n\\input{sections/methods}\n"
                        "\\begin{figure}[tbp]\n\\centering\n\\includegraphics[page=2]{leaf}\n\\caption{Leaf outlines.}\\label{fig:leaf}\n\\end{figure}\n"
                        "\\begin{table}\n\\caption{Trees measured.}\\label{tab:n}\n\\begin{tabular}{lr}\n\\toprule\nTree & Leaves\\\\\n"
                        "\\midrule\nA & 12\\\\\n\\bottomrule\n\\end{tabular}\n\\end{table}\n"
                        "\\begin{equation}\\label{eq:area}\nA = \\pi r^2\n\\end{equation}\n"
                        "\\begin{tikzpicture}\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}\n\\todo{measure more trees}\n"
                        "\\bibliographystyle{plainnat}\n\\bibliography{refs}\n\\end{document}\n",
            "sections/methods.tex": "\\section{Methods}\nWe counted\\footnote{By hand.} the leaves of \\textbf{twelve} trees.\n",
            "refs.bib": "@article{smith2020, author={Smith, A.}, title={Leaf shapes}, journal={Nature}, year={2020}}\n"
                        "@article{doe2019, author={Doe, J.}, title={Old leaves}, journal={Science}, year={2019}}\n",
        }
        for name, text in files.items():
            with open(os.path.join(folder, name), "w", encoding="utf-8") as fh:
                fh.write(text)
        src = os.path.join(top, "leaf.typ")
        with open(src, "w") as fh:
            fh.write("#set page(width: 90mm, height: 60mm, margin: 0mm)\n#rect(width: 100%, height: 100%, fill: green)\n"
                     "#pagebreak()\n#rect(width: 100%, height: 50%, fill: olive)\n")
        typst.compile(src, output=os.path.join(folder, "figures", "leaf.pdf"))
        zpath = os.path.join(top, "Leaf paper.zip")
        with zipfile.ZipFile(zpath, "w") as z:
            for root, _, names in os.walk(folder):
                for f in names:
                    full = os.path.join(root, f)
                    z.write(full, os.path.relpath(full, folder))
        return {"folder": folder, "zip": zpath, "tex": os.path.join(folder, "main.tex"), "hash": print_of(folder)}

    def selftest_latex_clipboard(self, text: str | None) -> bool:
        """The Mac's clipboard with plain text on it (what was there kept), or put back (None), for
        the self-test's paste of LaTeX as the web view gets it. False off the Mac."""
        if sys.platform != "darwin":
            return False
        if text is None:
            return self.selftest_clipboard("restore")
        self.selftest_clipboard("save")
        import AppKit

        from .._labapp.mac import on_main

        def go():
            pb = AppKit.NSPasteboard.generalPasteboard()
            pb.clearContents()
            pb.setString_forType_(text, AppKit.NSPasteboardTypeString)
            return True
        return on_main(go)

    def save_document(self, doc_id: str, payload: dict, path: str | None = None, save_as: bool = False,
                      expected: str | None = None, force: bool = False, history_choice: str | None = None,
                      base: str | None = None) -> dict | None:
        """Save a document (asking where, for one never saved or for Save As). Each save is also kept
        as a checkpoint in History (File ▸ History…), unless History is off (since prose 0.3.0 nothing
        else keeps it: before, a version for File ▸ Browse Versions); and the recovery copy goes.
        {"path", "name", "id", "stamp"}. expected: the file's stamp when it was opened or last saved
        here; when the file has changed since (synced from another computer, saved from another
        window, an AI agent), nothing is written and {"conflict": True, "state", "changed", "by",
        "why"} comes back, for the editor to combine the two or ask (editor/src/sharing.js). Its state:
        "changed", or "arriving" (not all of it is there yet: never written over, even with force). base:
        the contents seen last (shared.py's mark): a file only touched since, its contents the same, is no
        change. The file is looked at once more straight before the new one goes in its place, so a save
        that comes in while this one is being made isn't written over either. With force that version of the file is kept first, a named checkpoint in History whether
        it's on or off (_keep_outside), so Replace It never loses it. The first save with History of
        a file History doesn't have as it is (saved by an earlier prose, or a copy given its own id
        now) keeps the file as it was first (HistoryService.keep_first). A Finder copy's first save with History on, when
        Settings ▸ History says to ask whose history it takes: nothing is written, {"ask":
        "duplicate", "path", "name"} comes back, and the editor saves again with history_choice
        ("own", "share" or "empty")."""
        ws = self.workspace(doc_id)
        old = os.path.abspath(path) if path else None
        outside = False   # (the file changed since prose read or wrote it, saved over all the same: force)
        track = self._track(ws)
        seen = None   # (the file as it was looked at for this save: what it's looked at against at the end)
        if path and not save_as and expected:
            now = self._state(ws, os.path.abspath(path), expected, base)
            if now["state"] == "arriving" or (now["state"] == "changed" and not force):
                return self._conflict(path, now)
            outside = now["state"] == "changed"
            seen = now.get("stamp")
        if not path or save_as:
            name = (payload.get("suggestedName") or "Untitled").strip() or "Untitled"
            # (Save As takes .pwf, an older .prose too; one typed with .prose keeps it)
            path = self._dialog_save(doc_stem(name) + DOC_EXT, SAVE_TYPES)
            if not path:
                return None
            path = with_doc_ext(path)
        path = os.path.abspath(path)
        name = os.path.splitext(os.path.basename(path))[0]
        # The document's id, for its versions or its History: kept by renames and moves; new for a new file
        # (a journal id that has changed since it was opened is saved as it is now: journals.current_settings)
        settings = dict(journals.current_settings(payload.get("settings") or {}))
        hist = self.history_service
        on = hist.enabled()
        history_error = None
        first = False   # (the first save with History of a file it doesn't have as it is: keep_first)
        carry = None   # (Save As with History on: the new document's history starts with the original's)
        if not settings.get("id") or (save_as and path != old):
            if on and save_as and settings.get("id"):
                carry = settings["id"]
            settings["id"] = uuid.uuid4().hex
        elif on:
            # (History says which id the file carries: the same, or for a Finder copy's first save a
            # new one by Settings ▸ History's rule, its history starting at the checkpoint it's a copy of)
            got = None
            try:
                with tempfile.TemporaryDirectory(prefix="prose-history-") as tmp:
                    got = hist.prepare_save(settings["id"], path, lambda: doc_history.file_files(path, tmp),
                                            id_at=docfile.read_id, choice=history_choice)
            except Exception as exc:   # noqa: BLE001 (saving goes on; the editor says History couldn't keep it)
                history_error = str(exc) or type(exc).__name__
                hist.note(f"no id from History ({type(exc).__name__}): the file's kept")
            if got and got["ask"]:
                return {"ask": "duplicate", "path": path, "name": name}
            if got:
                settings["id"] = got["doc"]
                first = bool(got.get("changed") or got.get("status") == "new")
            if (not got or got["status"] == "new") and self._copied_before_history(settings["id"], path):
                settings["id"] = uuid.uuid4().hex   # (History doesn't know it yet: the versions' rule, below)
                first = True
        elif self._copied_before_history(settings["id"], path):
            # (a copy of the file, a Finder duplicate, starts a history of its own the first time it's
            # saved: its id's last save was as another file, still there with this id)
            settings["id"] = uuid.uuid4().hex
        if settings["id"] != (payload.get("settings") or {}).get("id"):
            track.line, track.both = [], None   # (a document of its own from here: Save As, a Finder copy's first save)
        else:
            track.reaches(shared.clean_both(payload.get("both")))
        # What the file holds now, kept before it's saved over (never in the way of the save)
        if outside:
            self._keep_outside(settings["id"], path, name)
        elif first and on:
            self._keep_first(settings["id"], path, name)
        markdown = pandoc_io.json_to_md(payload["pandoc"])
        by = self._saved_by(settings["id"])
        saved = track.next(by)

        def still() -> None:
            if datalinks.stamp(path) != seen:
                raise docfile.Changed()
        guarded = bool(expected) and not save_as
        for last in (False, False, True):
            try:
                with shared.saving(path):
                    wrote = docfile.save(path, markdown, payload.get("review") or {"comments": {}}, payload.get("references") or [],
                                         settings, ws.assets, payload.get("assets") or [], payload["pandoc"], saved=saved,
                                         check=still if guarded else None, nameless=None if by else self._history_author())
                break
            except docfile.Changed:   # (a co-author's save came in while this one was being made: theirs is left as it is)
                now = self._state(ws, path, None, None if outside else base)
                if now["state"] == "same" and not last:   # (only touched, by the service that carries it)
                    seen = now["stamp"]
                    continue
                if now["state"] in ("same", "gone"):   # (it won't hold still, or it was moved just then)
                    now = {"state": "arriving", "why": "changing"}
                return self._conflict(path, now)
        saved = wrote["saved"]   # (the file's own from before, when nothing in it changed)
        track.has(saved)
        kept = track.keep({**payload, "settings": settings}, wrote["mark"], saved)
        self._remember(path)
        if on:
            if carry:
                try:
                    if hist.store.record(carry):
                        hist.store.fork(carry, settings["id"], path=path, name=name)
                except Exception as exc:   # noqa: BLE001 (its history then starts with this save)
                    hist.note(f"Save As: the original's history not carried ({type(exc).__name__})")
            try:
                with self._written_by(hist, payload.get("together")):
                    made = hist.saved(settings["id"], path, doc_history.files(payload, settings, ws.assets),
                                      words=payload.get("words"), name=name)
                shared.remember(settings["id"], saved["id"], (made or {}).get("id"))
            except Exception as exc:   # noqa: BLE001 (the save itself worked: the editor says it couldn't keep a checkpoint)
                history_error = str(exc) or type(exc).__name__
                hist.note(f"no checkpoint of a save ({type(exc).__name__})")
        recovery.discard(doc_id)
        return {"path": path, "name": name, "id": settings["id"], "stamp": wrote["stamp"], "base": kept, "saved": saved,
                **({"outside": True} if outside else {}),
                **({"historyError": history_error} if history_error else {})}

    @staticmethod
    def _conflict(path: str, now: dict) -> dict:
        """A save not made, as the file isn't the one it was made from: what the editor says of it."""
        try:
            changed = os.path.getmtime(path)
        except OSError:
            changed = time.time()
        return {"conflict": True, "path": os.path.abspath(path), "changed": now.get("t") or changed, "state": now["state"], "how": now.get("how"),
                "why": now.get("why"), "by": now.get("by") or ""}

    OUTSIDE_NOTE = "Its file as changed outside prose, before prose saved over it"

    def _keep_outside(self, doc_uid: str, path: str, name: str) -> None:
        """The file at `path` as something else left it (another computer through a sync, another
        window, an AI agent), kept before prose saves over it (the conflict's Replace It), History on
        or off: a named checkpoint of the document (labapp's HistoryService.keep_outside; with History
        off it's the one thing kept, History's store made for it if need be, so the panel can look at
        it, restore it or open it as a copy). Never in the way of the save."""
        hist = self.history_service
        try:
            with tempfile.TemporaryDirectory(prefix="prose-history-") as tmp:
                files = doc_history.file_files(path, tmp)
                if not files:
                    raise ValueError("not a prose document any more")
                hist.keep_outside(doc_uid, files, self.OUTSIDE_NOTE, path=path, name=name)
        except Exception as exc:   # noqa: BLE001 (the save goes ahead)
            hist.note(f"a file changed outside prose not kept ({type(exc).__name__})")

    def _keep_first(self, doc_uid: str, path: str, name: str) -> None:
        """History on, the document's first save at `path` with History (an id History doesn't know
        yet, or one given or taken up now): the file as it is kept first, at its own time, unless
        History's newest checkpoint is the same (labapp's HistoryService.keep_first). A document an
        earlier prose saved has its versions brought in by the import, but that may not have reached
        it yet, and a file saved elsewhere since isn't among them. Never in the way of the save."""
        hist = self.history_service
        try:
            with tempfile.TemporaryDirectory(prefix="prose-history-") as tmp:
                hist.keep_first(doc_uid, path, lambda: doc_history.file_files(path, tmp), name=name)
        except Exception as exc:   # noqa: BLE001 (the save goes ahead)
            hist.note(f"the file before its first save with History not kept ({type(exc).__name__})")

    @staticmethod
    def _copied_before_history(doc_uid: str, path: str) -> bool:
        """Whether a document is a Finder copy by the versions an earlier prose kept (versions.py,
        read only): its id's last save was as another file, still there with the same id."""
        try:
            last = versions.last_path(doc_uid)
        except ValueError:
            last = None
        return bool(last and os.path.abspath(last) != path and os.path.isfile(last) and docfile.read_id(last) == doc_uid)

    # A manuscript and its Supplementary Information in files of their own, linked to each other
    # (editor/src/supplement.js)
    def write_linked_document(self, doc_id: str, folder: str | None, suggested: str, payload: dict, path: str | None = None) -> dict | None:
        """Save a new document made from this one (its supplement, or the supplement's manuscript):
        asks where, beside this one; its figures and data files from this document's. {"path",
        "name", "id"}."""
        import webview
        ws = self.workspace(doc_id)
        kwargs = {"save_filename": (suggested or "Untitled") + DOC_EXT, "file_types": SAVE_TYPES}
        if folder and os.path.isdir(folder):
            kwargs["directory"] = folder
        if not path:   # (given by the self-test, so there's no save box)
            res = self.window.create_file_dialog(webview.FileDialog.SAVE, **kwargs)
            if not res:
                return None
            path = res if isinstance(res, str) else res[0]
        path = os.path.abspath(with_doc_ext(path))
        settings = {**(payload.get("settings") or {}), "id": uuid.uuid4().hex}
        docfile.save(path, pandoc_io.json_to_md(payload["pandoc"]), payload.get("review") or {"comments": {}},
                     payload.get("references") or [], settings, ws.assets, payload.get("assets") or [], payload["pandoc"])
        self._remember(path)
        return {"path": path, "name": os.path.splitext(os.path.basename(path))[0], "id": settings["id"]}

    def read_linked_document(self, doc_id: str, path: str, with_assets: bool = True) -> dict:
        """Read the other file of a manuscript and its supplement (without opening it): its text
        (pandoc JSON), settings, references and comments, its figures and data files copied into this
        document's assets (with_assets) for exports and Bring It Back In. {"pandoc", "settings",
        "references", "review", "path", "stamp"} or {"error"}."""
        if not path or not os.path.isfile(path):
            return {"error": f"“{os.path.basename(path or '')}” isn't where it was: it may have been moved or renamed."}
        try:
            got = docfile.load(path, self.workspace(doc_id).assets if with_assets else None)
        except docfile.DocumentError as exc:
            return {"error": str(exc)}
        return {"pandoc": got["pandoc"] or pandoc_io.md_to_json(got["markdown"]), "settings": got["settings"],
                "references": got["references"], "review": got["review"], "path": os.path.abspath(path),
                "stamp": os.path.getmtime(path)}

    # A Response to Reviewers' line numbers (render.line_numbers): the manuscript's latest copies,
    # sent by its window while it's open (else read from its file), typeset line-numbered on their own
    def manuscript_snapshot(self, key: str, doc_id: str, variants: dict, settings: dict, references: list) -> int:
        """The manuscript's latest clean copy and copy with its changes shown; returns its revision."""
        rev = self._snapshots.get(key, {}).get("rev", 0) + 1
        self._snapshots[key] = {"doc_id": doc_id, "variants": variants, "settings": settings, "references": references, "rev": rev}
        return rev

    def manuscript_rev(self, key: str, path: str | None) -> str:
        """What the line numbers would be worked out from, as a token: the open window's copy, or the
        file as last saved."""
        snap = self._snapshots.get(key)
        if snap and snap["doc_id"] in self.workspaces:
            return f"live:{snap['rev']}"
        return f"file:{os.path.getmtime(path)}" if path and os.path.isfile(path) else "none"

    def line_numbers(self, key: str, path: str | None, copy: str = "clean") -> dict:
        """{"anchors": {passage id: {"from", "to", "page"}}, "rev"} in the manuscript's line-numbered
        copy (copy "marked": the one with its changes shown), or {"error"}."""
        from .. import render
        rev = self.manuscript_rev(key, path)
        snap = self._snapshots.get(key)
        try:
            if snap and snap["doc_id"] in self.workspaces:
                ws = self.workspaces[snap["doc_id"]]
                pd = snap["variants"].get(copy) or snap["variants"].get("clean")
                settings, refs = snap["settings"], snap["references"]
            elif path and os.path.isfile(path):
                ws = self._line_ws.get(path)
                if ws is None:
                    ws = self._line_ws[path] = Workspace()
                got = docfile.load(path, ws.assets)
                pd = got["pandoc"] or pandoc_io.md_to_json(got["markdown"])
                if copy == "marked":
                    pd.setdefault("meta", {})["prose-markup"] = {"t": "MetaString", "c": "show"}
                settings = {**got["settings"], "cites": True}
                refs = got["references"]
            else:
                return {"error": "The manuscript isn't where it was: it may have been moved or renamed.", "rev": rev}
            return {"anchors": render.line_numbers(ws, pd, settings, refs), "rev": rev}
        except Exception as exc:   # noqa: BLE001 (said in the response's status)
            return {"error": str(exc), "rev": rev}

    # Messages from one document's window to another's (a line reference sent to its response; the
    # response asking its manuscript to show a passage): kept until that window takes them, the window
    # nudged if it's open, opened if it isn't
    def send_to_document(self, path: str, payload: dict, open_it: bool = True) -> dict:
        key = os.path.realpath(path)
        self._messages.setdefault(key, []).append(payload)
        for win, state in list(self._win_state.items()):
            w = self._windows.get(win)
            if w is not None and state.get("path") == key:
                self._show(w)
                try:
                    w.evaluate_js("window.PR && PR.app && PR.app.takeMessages && PR.app.takeMessages()")
                except Exception:   # noqa: BLE001 (it takes them when it next looks)
                    pass
                return {"delivered": "open"}
        if open_it and os.path.isfile(key):
            return {"delivered": "opening", **self.open_window(key)}
        return {"delivered": "queued"}

    def take_messages(self, path: str | None) -> list:
        return self._messages.pop(os.path.realpath(path), []) if path else []

    def file_stamp(self, path: str) -> float | None:
        """When a file last changed (None: it isn't there)."""
        return os.path.getmtime(path) if path and os.path.isfile(path) else None

    def rename_document(self, path: str, name: str) -> dict:
        """Rename a saved document's file, in its folder: {"path", "name"} or {"error"}. Its
        extension stays: .pwf, or an older document's .prose."""
        ext = os.path.splitext(path or "")[1] if path and path.lower().endswith(DOC_EXTS) else DOC_EXT
        name = doc_stem((name or "").strip()).strip()
        if not name:
            return {"error": "Type a name for the file."}
        if any(c in name for c in "/\\:") or name.startswith("."):
            return {"error": "A file name can't start with a full stop or contain / \\ or :."}
        if not path or not os.path.isfile(path):
            return {"error": "The file isn't where it was: it may have been moved or deleted."}
        new = os.path.join(os.path.dirname(os.path.abspath(path)), name + ext)
        if os.path.exists(new) and not os.path.samefile(new, path):   # (same file: only the case changes)
            return {"error": f"There's already a file called “{name}{ext}” there."}
        if new != os.path.abspath(path):
            os.rename(path, new)
            try:   # (its History follows it, with History on or off: HistoryService.moved)
                self.history_service.moved(os.path.abspath(path), new)
            except Exception as exc:   # noqa: BLE001 (the file is renamed all the same; the next save finds it)
                self.history_service.note(f"a renamed file's history not moved ({type(exc).__name__})")
        recent =[new if p == os.path.abspath(path) else p for p in self.prefs_get().get("recent", [])]
        self.prefs_set({"recent": recent})
        self._remember(new)
        win = self._caller_win()
        if win in self._win_state:   # (its window's document, for the title bar and Open)
            self._win_state[win]["path"] = os.path.realpath(new)
        return {"path": new, "name": name}

    # Recovery copies (recovery.py): unsaved changes kept about every 30 seconds
    def recovery_save(self, doc_id: str, payload: dict, path: str | None, name: str) -> bool:
        """A recovery copy kept; False (and said in the log) when it couldn't be: the editor tries again."""
        ws = self.workspaces.get(doc_id)
        if ws is None:
            recovery._log(f"{doc_id}: no copy kept, its working folder isn't open")
            return False
        try:
            recovery.save_copy(doc_id, payload, path, name, ws.assets, **({"track": self._track(ws)} if payload.get("shared") else {}))
        except Exception as exc:
            recovery._log(f"{doc_id}: no copy kept ({type(exc).__name__}: {exc})")
            raise
        self._recovered_at[doc_id] = time.time()
        self._history_while_editing(ws, payload, path, name)
        return True

    def _history_while_editing(self, ws, payload: dict, path: str | None, name: str) -> dict | None:
        """With History on, unsaved editing also kept as a checkpoint every few minutes (Settings ▸
        History): asked each time a recovery copy is written. Its entry, or None."""
        hist = self.history_service
        uid = (payload.get("settings") or {}).get("id")
        try:
            if not uid or not hist.editing_due(uid) or doc_history.unsaved_copy(hist, uid, path):
                return None
            with self._written_by(hist, payload.get("together")):
                return hist.editing(uid, doc_history.files(payload, payload["settings"], ws.assets),
                                    words=payload.get("words"), name=name or None)
        except Exception as exc:   # noqa: BLE001 (the recovery copy is kept all the same)
            hist.note(f"no checkpoint while editing ({type(exc).__name__})")
            return None

    def recovery_discard(self, doc_id: str) -> bool:
        recovery.discard(doc_id)
        return True

    def recovery_left(self, new_only: bool = False) -> list:
        """Recovery copies left by a prose that stopped without closing them. new_only: only those
        not offered yet in this prose (start-up, and the checks again after it), which are then
        counted as offered; File ▸ Recover Unsaved Changes… lists them all."""
        left = recovery.left_behind()
        if new_only:
            offered = self.__dict__.setdefault("_recovery_offered", set())
            left = [e for e in left if e["session"] not in offered]
            offered.update(e["session"] for e in left)
        return left

    def recovery_restore(self, session: str) -> dict:
        """A left-behind recovery copy, opened as a document with unsaved changes."""
        ws = self._new_workspace()
        got = recovery.restore(session, ws.id, ws.assets, track=self._track(ws))
        seen = got.get("shared") or {}
        path, stamp = got.get("path"), seen.get("stamp")
        if path and not seen:
            # (a copy an earlier prose kept doesn't say which version of the file it was made from: the file
            # is taken to be that one only if nothing has saved it since the copy was made; else a save asks)
            try:
                stamp = datalinks.stamp(path) if os.path.getmtime(path) <= (got.get("updated") or 0) else "unknown"
            except OSError:
                stamp = None
        return {"docId": ws.id, "stamp": stamp, "base": seen.get("base"), "path": got.get("path"), "name": got.get("name"), "pandoc": got["pandoc"],
                "review": got.get("review") or {"comments": {}}, "references": got.get("references") or [],
                "settings": got.get("settings") or {}, "updated": got.get("updated"), "undone": seen.get("undone") or [],
                **({"live": got["live"]} if isinstance(got.get("live"), dict) else {})}

    def recovery_delete(self, session: str) -> bool:
        recovery.discard(session)
        return True

    # What the editor keeps by name when it sends a document (Sent to Google Docs, Sent as Word) and
    # finds again by its id: a named checkpoint in History, with History on or off. The versions an
    # earlier prose kept (versions.py, read only) keep their ids in History once brought in, and are
    # read where they are until then
    def versions_list(self, doc_uid: str) -> dict:
        """A document's kept copies, newest first, for Review ▸ Combine's "which version was it made
        from": {"versions": [{"id", "t", "words", "name", "path", "label"}], "bytes"}. Its checkpoints in
        History (on or off), the named ones' names as labels, with any versions an earlier prose kept
        that the import hasn't brought in yet."""
        hist = self.history_service
        out: list[dict] = []
        if doc_uid and hist.exists() and hist.store.record(doc_uid):
            out = [{"id": e["id"], "t": e["t"], "words": e.get("words"), "name": e.get("name"), "path": None,
                    "label": e["note"] if e.get("named") else None} for e in hist.store.entries(doc_uid)]
        try:
            old = versions.listing(doc_uid)["versions"] if doc_uid else []
        except ValueError:
            old = []
        have = {e["id"] for e in out}
        out += [v for v in old if v.get("id") not in have]
        out.sort(key=lambda e: -(e.get("t") or 0))
        return {"versions": out, "bytes": 0, "history": True}

    def keep_version(self, doc_id: str, doc_uid: str, payload: dict, label: str, path: str | None = None, name: str = "") -> str | None:
        """The document as it is now kept by name ("Sent as Word", "Sent to Google Docs"), so Review ▸
        Combine and Bring Back from Google Docs find what was sent: a named checkpoint in History, with
        History on or off (off, it's kept all the same, as a file changed outside prose is: labapp's
        keep_outside). Its id."""
        if not doc_uid:
            return None
        ws = self.workspace(doc_id)
        hist = self.history_service
        settings = {**(payload.get("settings") or {}), "id": doc_uid}
        files = doc_history.files(payload, settings, ws.assets)
        if hist.enabled():
            # (a Finder copy not saved yet: the editor saves it first, so this is its own history)
            if self.history_copy_unsaved(doc_uid, path):
                raise doc_history.HistoryError("This document is a copy of another, made outside prose: save it first, so it has a history of its own.")
            entry = hist.checkpoint(doc_uid, files, note=label, words=payload.get("words"), name=name or None)
            return entry["id"]
        entry = hist.keep_outside(doc_uid, files, label, path=path, words=payload.get("words"), name=name or None,
                                  why=f"a copy kept when sending it ({label})")
        return entry["id"]

    def version_pandoc(self, doc_id: str, doc_uid: str, vid: str) -> dict:
        """A version's text (pandoc JSON) and comments, its figures copied into this document's; for
        a copy kept when sending, "sentVersion": the Layout version that was sent (None: all), when
        it was kept with it (Review ▸ Combine takes the text not in it out of the base)."""
        got = self._kept(doc_uid, vid, self.workspace(doc_id).assets)
        settings = got.get("settings") or {}
        out = {"pandoc": got["pandoc"], "review": got.get("review") or {"comments": {}},
               # (what else a co-author may have changed since: combinerest.js)
               "references": got.get("references") or [], "settings": settings}
        if "sentVersion" in settings:
            out["sentVersion"] = settings["sentVersion"]
        return out

    def _kept(self, doc_uid: str, vid: str, assets_dir: str) -> dict:
        """What was kept under an id, its figures put into assets_dir: a checkpoint in History (on or
        off), else a version an earlier prose kept that isn't brought in yet (versions.py, read only)."""
        hist = self.history_service
        from_history = lambda: doc_history.parts(hist, doc_uid, vid, assets_dir)   # noqa: E731
        from_versions = lambda: versions.load(doc_uid, vid, assets_dir)   # noqa: E731
        ways = ([from_history] if hist.exists() else []) + [from_versions]
        for i, way in enumerate(ways):
            try:
                return way()
            except (doc_history.HistoryError, OSError, ValueError, KeyError):
                if i == len(ways) - 1:
                    raise
        raise ValueError("not kept")

    # Google Docs, automatically (gdrive.py; the editor's side, googledocs.js): your own Google key,
    # signed in once. The ones that go on for a while are jobs (export_status, export_cancel) whose
    # result is what they made, or {"problem", "message", "link"}: Google's no, in plain words
    def google_status(self) -> dict:
        from .. import gdrive
        return gdrive.status()

    def google_set_client(self, text: str | None = None) -> dict:
        """The key file Google gave: its text, else asked for as a file."""
        from .. import gdrive
        if not text:
            text = self._dialog_open(("JSON files (*.json)",))
            if not text:
                return gdrive.status()
        return gdrive.set_client(text)

    def google_forget_client(self) -> dict:
        from .. import gdrive
        return gdrive.forget_client()

    def google_sign_out(self) -> dict:
        from .. import gdrive
        return gdrive.sign_out()

    def _google(self, work) -> dict:
        from .. import gdrive

        def run(progress):
            try:
                return work(progress)
            except gdrive.GoogleError as exc:
                return exc.told()
        return self._background(run)

    def google_sign_in_start(self) -> dict:
        """Google's sign-in, in the browser, as a job: its result google_status()."""
        from .. import gdrive
        return self._google(lambda progress: gdrive.sign_in(progress=progress))

    def google_look(self, file_id: str) -> dict:
        """What a Google Doc sent before holds now (gdrive.look), before its text is replaced."""
        from .. import gdrive
        try:
            return gdrive.look(file_id)
        except gdrive.GoogleError as exc:
            return exc.told()

    def google_send_start(self, *args) -> dict:
        """google_send as a job."""
        return self._google(lambda progress: self.google_send(*args, progress=progress))

    def google_send(self, doc_id: str, pandoc: dict, settings: dict, references: list, name: str, stamp: str | None = None,
                    update: str | None = None, progress=None) -> dict:
        """The document as a Word file made for Google Docs (no floating figures: exporting.word_for_google;
        its version stamped), into your Drive as a Google Doc, or in place of what the Google Doc `update`
        holds: {"id", "name", "link", "modified"}."""
        from .. import gdrive
        progress = progress or exporting.Progress()
        ws = self.workspace(doc_id)
        path = os.path.join(ws.dir, "for-google.docx")
        exporting.export_docx(ws, pandoc, {**settings, exporting.FOR_GOOGLE: True}, references, path, progress=progress.within(0.0, 0.4))
        if stamp:
            exporting.word_stamp(path, stamp)
        progress.begin("Sending it to Google", 0.4, 0.95)
        return gdrive.upload_docx(path, name, update=update, progress=progress)

    def google_fetch_start(self, doc_id: str, file_id: str) -> dict:
        """google_fetch as a job."""
        return self._google(lambda progress: self.google_fetch(doc_id, file_id, progress))

    def google_fetch(self, doc_id: str, file_id: str, progress=None) -> dict:
        """The Google Doc back, as a Word file in this document's working folder: {"path", "modified", "by"}."""
        from .. import gdrive
        ws = self.workspace(doc_id)
        got = gdrive.fetch_docx(file_id, os.path.join(ws.dir, f"from-google-{int(time.time())}.docx"), progress=progress)
        # (the reference list archive's Google Docs add-on made: left out, as prose makes its own)
        texts = gdrive.bibliography_texts(file_id)
        if texts:
            from .. import wordimport
            tmp = got["path"] + ".tmp"
            if wordimport.strip_paragraphs(got["path"], tmp, texts):
                os.replace(tmp, got["path"])
        return got

    # Review ▸ Combine (editor/src/combine.js): co-authors' copies, each with the version it was made from
    def choose_combine_files(self) -> list:
        import webview
        res = self.window.create_file_dialog(webview.FileDialog.OPEN, allow_multiple=True,
                                             file_types=(f"Word documents and {DOC_KIND}s (*.docx;{OPEN_PATTERN})",))
        return list(res) if res else []

    def combine_read(self, doc_id: str, path: str, references: list | None = None) -> dict:
        """A co-author's copy: its text (pandoc JSON) and comments, who made it, and the version it was
        made from (its stamp: "<document id>/<version id>", or None). Given this document's references,
        a prose copy's are merged with them by paper, not by key (archivelink.py, 4.7 rule 7): its
        citations of a paper this document cites under another key are made this document's key, a
        different paper under one of this document's keys is renamed key-2 ("renamed"), and the
        references it brings ("references") are the new ones."""
        ws = self.workspace(doc_id)
        if path.lower().endswith(".docx"):
            got = self._word_into(path, ws)
            return {"pandoc": got["pandoc"], "review": got.get("review") or {"comments": {}}, "author": self.compare_author(path),
                    "stamp": exporting.word_stamp_of(path), "name": os.path.basename(path),
                    # (the Supplementary Information's own file: only that part is combined)
                    "part": exporting.word_part_of(path)}
        got = docfile.load(path, ws.assets)
        pd = got["pandoc"] or pandoc_io.md_to_json(got["markdown"])
        out = {"review": got.get("review") or {"comments": {}},
               "author": os.path.splitext(os.path.basename(path))[0], "stamp": (got.get("settings") or {}).get("sentFrom"),
               "name": os.path.basename(path),
               # (a prose copy: what's left out and every Layout version are in it, unlike a Word file)
               "prose": True, "versions": (got.get("settings") or {}).get("versions"),
               # (what they set, and the details of the references both have: in the report)
               "settings": got.get("settings") or {}, "allReferences": got.get("references") or [],
               # (and the journals of those versions this computer didn't have: listed from here on)
               **self._journals_brought(got)}
        if references is not None:
            from ..archivelink import rename_cites
            from .._labapp.references import documents
            merged = documents.merge_entries(references, got.get("references") or [])
            out["allReferences"] = [{**e, "id": merged["renames"].get(e.get("id"), e.get("id"))} for e in out["allReferences"] if isinstance(e, dict)]
            pd = rename_cites(pd, merged["renames"])
            added = set(merged["added"])
            out.update(references=[e for e in merged["entries"] if e.get("id") in added], renamed=merged["renamed"],
                       differs=merged.get("differs") or [])   # (the same paper with other details: offered, never dropped)
        return {"pandoc": pd, **out}

    # History (prose/history.py): File ▸ History…, File ▸ Save Checkpoint…, Settings ▸ History. The
    # panel and its settings are labapp's (web/history.js), shared with mosaic; its calls come here
    def history(self, action: str, payload: dict | None = None):
        """The History panel's and Settings' calls (_labapp/historyservice.py's handle). Backing up
        is offered (Settings' switches, the panel's line and Back Up Now) only once prose is set up
        and signed in to GitHub (the service's backup_ready: Backups.ready): else nothing about it shows."""
        return self.history_service.handle(action, payload or {})

    def _history_doc_name(self, doc_uid: str) -> str | None:
        """A document's name as its history has it (for its backup's name on GitHub)."""
        try:
            return (self.history_service.store.record(doc_uid) or {}).get("name")
        except Exception:   # noqa: BLE001
            return None

    def _history_backed_up(self, doc_uid: str) -> float | None:
        """When the document was last backed up (None: never)."""
        try:
            return self.history_service.backup_state(doc_uid).get("last_ok")
        except Exception:   # noqa: BLE001
            return None

    def _history_notify(self, notice: dict) -> None:
        """A notice from History (it passed the size set in Settings), from a background thread: a
        window fetches it (history("notices")) and shows it in its status bar."""
        w = self.window
        if w is None:
            return   # (no window yet: the next one asks after its first save)
        try:
            w.evaluate_js("window.PR && PR.app && PR.app.takeHistoryNotices && PR.app.takeHistoryNotices()")
        except Exception:   # noqa: BLE001 (it's fetched with the next save's)
            pass

    def _history_author(self) -> str | None:
        """Who checkpoints are made by: your name from File ▸ Your Details…, else Settings'."""
        prefs = self.prefs_get()
        return ((prefs.get("letterhead") or {}).get("name") or prefs.get("user_name") or "").strip() or None

    def _history_files(self, doc_id: str, payload: dict) -> tuple[str | None, dict]:
        settings = dict(payload.get("settings") or {})
        return settings.get("id"), doc_history.files(payload, settings, self.workspace(doc_id).assets)

    def history_copy_unsaved(self, doc_uid: str | None, path: str | None) -> bool:
        """Whether the document open at `path` is a Finder copy not saved yet whose first save gives it
        a history of its own (Settings ▸ History's rule for copies isn't "share"): until it's saved,
        History ▸ Restore, drafts, Save Checkpoint and a copy kept when sending it would change the
        original's history. With History on the editor saves it first; with it off (nothing to give
        the copy its own history) the panel is opened from the original instead."""
        hist = self.history_service
        if not doc_uid or not path or not hist.exists() or hist.rules()["duplicates"] == "share":
            return False
        try:
            return doc_history.unsaved_copy(hist, doc_uid, os.path.abspath(path))
        except Exception:   # noqa: BLE001 (an unreadable record: as for any document)
            return False

    def history_checkpoint(self, doc_id: str, payload: dict, note: str | None, path: str | None = None, name: str = "") -> dict:
        """File ▸ Save Checkpoint…: the document as it is now, with a note (kept until deleted). Its entry.
        A Finder copy not saved yet isn't kept in the original's history (and the original's record
        isn't moved to the copy's file): the editor saves it first (history_copy_unsaved)."""
        uid, files = self._history_files(doc_id, payload)
        if not uid:
            raise doc_history.HistoryError("Save the document first: History keeps checkpoints of saved documents.")
        if self.history_copy_unsaved(uid, path):
            raise doc_history.HistoryError("This document is a copy of another, made outside prose: save it first, so it has a history of its own.")
        return self.history_service.checkpoint(uid, files, (note or "").strip() or None, path=path,
                                               words=payload.get("words"), name=name or None)

    def history_keep_unsaved(self, doc_id: str, payload: dict, path: str | None = None, name: str = "") -> dict | None:
        """Before the History panel changes what's open (Restore, Undo Restore, another draft): the
        document as it is in the editor (unsaved work too) kept first, with History off too for a
        document that has a history, so the restore can be undone (HistoryService.keep_current; one
        identical to the newest isn't kept twice). Not a Finder copy's never saved: that would go
        into the original's history. Its entry, or None."""
        hist = self.history_service
        uid, files = self._history_files(doc_id, payload)
        if not uid or self.history_copy_unsaved(uid, path):
            return None
        return hist.keep_current(uid, files, words=payload.get("words"), name=name or None)

    def history_draft(self, doc_uid: str | None) -> dict | None:
        """The draft of the document that's open, when it isn't its first ("Main"): {"name"}, for the
        status bar. None otherwise, or with no history (no store is made for asking)."""
        hist = self.history_service
        if not doc_uid or not hist.exists():
            return None
        try:
            rec = hist.store.record(doc_uid)
        except Exception:   # noqa: BLE001 (an unreadable record: nothing shown)
            return None
        cur = (rec or {}).get("current")
        if not rec or not cur or cur == doc_history.MAIN:
            return None
        return {"name": ((rec.get("versions") or {}).get(cur) or {}).get("name") or "Draft", "id": cur}

    def history_thumbnail(self, doc_uid: str | None, cid: str) -> str | None:
        """A checkpoint's first page, small, for its row in the History panel: a PNG data URL (drawn
        once, then kept in the cache while the checkpoint is: prose/historythumbs.py). None when
        there's none to show, or pictures are turned off (Settings ▸ History): the row keeps its empty
        box, and nothing is said (a line in the log)."""
        hist = self.history_service
        if not doc_uid or self._history_quitting or not hist.exists():
            return None
        from .. import historythumbs
        try:
            path = historythumbs.thumbnail(hist, doc_uid, cid)
            if not path:
                return None
            with open(path, "rb") as fh:
                return "data:image/png;base64," + base64.b64encode(fh.read()).decode("ascii")
        except Exception as exc:   # noqa: BLE001 (a row without its picture)
            hist.note(f"a checkpoint's picture not drawn ({type(exc).__name__})")
            return None

    def history_load(self, doc_id: str, doc_uid: str, cid: str) -> dict:
        """A checkpoint to put in the editor in place of the document (after Restore, or a switch of
        draft): {"pandoc", "review", "references", "settings", "assets"}, its figures in
        the working copy. The document keeps its own id (a checkpoint from before a Save As or a
        copy has the original's)."""
        got = doc_history.parts(self.history_service, doc_uid, cid, self.workspace(doc_id).assets)
        got["settings"] = {**(got.get("settings") or {}), "id": doc_uid}
        return got

    def history_open_copy(self, doc_uid: str, cid: str, suggested: str, path: str | None = None) -> dict | None:
        """History ▸ Open as Copy…: a checkpoint saved as a document of its own (asking where), with
        a new id and the original's history up to that checkpoint. {"path", "name", "id", "whole"
        (a copy kept when sending, kept with the Layout version sent: nothing left out of it)}, or
        None when cancelled."""
        path = path or self._dialog_save(doc_stem(suggested or "Copy") + DOC_EXT, SAVE_TYPES)
        if not path:
            return None
        path = os.path.abspath(with_doc_ext(path))
        name = os.path.splitext(os.path.basename(path))[0]
        hist = self.history_service
        new = doc_history.new_id()
        kept = self._write_checkpoint(doc_uid, cid, path, new)
        try:
            hist.store.fork(doc_uid, new, at=cid, path=path, name=name)
        except doc_history.HistoryError as exc:   # (the copy is saved all the same; its history starts with it)
            hist.note(f"a copy's history not carried ({type(exc).__name__})")
        self._remember(path)
        # (whole: kept with the Layout version sent, so nothing left out is missing from it)
        return {"path": path, "name": name, "id": new, "whole": "sentVersion" in kept}

    def _write_checkpoint(self, doc_uid: str, cid: str, path: str, file_id: str) -> dict:
        """A checkpoint written out as a document file, with that id in it; its settings."""
        tmp = Workspace()
        try:
            got = doc_history.parts(self.history_service, doc_uid, cid, tmp.assets)
            settings = {**(got.get("settings") or {}), "id": file_id}
            docfile.save(path, pandoc_io.json_to_md(got["pandoc"]), got.get("review") or {"comments": {}},
                         got.get("references") or [], settings, tmp.assets, got["assets"], got["pandoc"])
        finally:
            tmp.close()
        return settings

    # Combine (phase 5): another draft of the document (File ▸ History… ▸ Combine…), or a copy of it
    # made with Save As, Open as Copy or in the Finder (File ▸ Combine with a Copy…), into the draft
    # that's open, three ways from the checkpoint both came from (editor/src/combine.js)
    def history_combine(self, doc_id: str, doc_uid: str, theirs: str | None = None, other: str | None = None,
                        version: str | None = None) -> dict:
        """What the editor combines: {"base", "theirs"}, each a checkpoint's {"pandoc", "review",
        "references", "settings", "entry"} (base None when the two share no checkpoint), their figures
        put into the open document's working copy; "mine": the open draft's newest checkpoint's entry;
        "name": the other draft's or the copy's name, its changes are tracked under. theirs: a
        checkpoint (of `other`, the copy's document id, when given); version: the other draft (its
        newest when theirs isn't given). History must be on."""
        hist = self.history_service
        if not hist.enabled():
            raise doc_history.HistoryError("History is off, so a combine can't be kept. Turn it on in Settings ▸ History.")
        sides = hist.combine_base(doc_uid, theirs=theirs, other=other, version=version)
        ws = self.workspace(doc_id)
        out = {"mine": sides["mine"]}
        for k in ("base", "theirs"):
            e = sides[k]
            if e is None:
                out[k] = None
                continue
            got = doc_history.parts(hist, e["doc"], e["id"], ws.assets)
            out[k] = {"pandoc": got["pandoc"], "review": got.get("review") or {"comments": {}},
                      "references": got.get("references") or [], "settings": got.get("settings") or {}, "entry": e}
        rec = hist.store.record(doc_uid) or {}
        if other and other != doc_uid:
            out["name"] = (hist.store.record(other) or {}).get("name") or "Copy"
        else:
            v = version or (sides["theirs"] or {}).get("version")
            out["name"] = ((rec.get("versions") or {}).get(v) or {}).get("name") or "Draft"
        return out

    def history_combined(self, doc_id: str, payload: dict, theirs: str, other: str | None = None,
                         path: str | None = None, name: str = "") -> dict:
        """The combined document (as the editor has it now) kept as a "combine" checkpoint on the open
        draft, joined to both sides, so Undo Combine brings back the document as it was before (kept
        first: history_keep_unsaved). Its entry; the editor saves after it."""
        uid, files = self._history_files(doc_id, payload)
        if not uid:
            raise doc_history.HistoryError("Save the document first: History keeps checkpoints of saved documents.")
        return self.history_service.combined(uid, files, theirs, other=other or None, words=payload.get("words"),
                                             name=name or None, path=path)

    def history_combine_copy(self, doc_uid: str | None, path: str | None = None) -> dict | None:
        """File ▸ Combine with a Copy…: the copy chosen (a document file asked for): {"other" (its id),
        "theirs" (its newest checkpoint), "name", "path"}; None when cancelled. HistoryError, in words to
        show, when it isn't a copy of this document History knows."""
        hist = self.history_service
        if not hist.enabled():
            raise doc_history.HistoryError("History is off, so a combine can't be kept. Turn it on in Settings ▸ History.")
        if not doc_uid:
            raise doc_history.HistoryError("Save the document first: History keeps checkpoints of saved documents.")
        path = path or self._dialog_open(OPEN_TYPES, "Combine with a Copy")
        if not path:
            return None
        path = os.path.abspath(path)
        shown = os.path.basename(path)
        other = docfile.read_id(path)
        if other == doc_uid:
            raise doc_history.HistoryError(f"“{shown}” is this document, or a copy of it made outside prose and never saved "
                                           "(it has the same history until it's saved). Open it and save it first, then combine.")
        rec = hist.store.record(other) if other and hist.exists() else None
        if not rec:
            raise doc_history.HistoryError(f"prose keeps no history of “{shown}”, so it can't tell what changed in it. "
                                           "Review ▸ Combine… compares it with a checkpoint you choose instead.")
        sides = hist.combine_base(doc_uid, other=other)
        if sides["base"] is None:
            raise doc_history.HistoryError(f"“{shown}” and this document share no checkpoint: it wasn't copied from this one. "
                                           "Review ▸ Combine… compares it with a checkpoint you choose instead.")
        return {"other": other, "theirs": sides["theirs"]["id"], "name": rec.get("name") or os.path.splitext(shown)[0], "path": path}

    # Export with History (phase 6): the document's file with its whole history inside; opening one
    # takes the history in (open_document)
    def history_export(self, doc_uid: str, path: str, suggested: str = "", dest: str | None = None) -> dict | None:
        """File ▸ Export with History…: (the editor saved the document first) a copy of its file at a
        place asked for, its whole history inside (all drafts and names). {"path", "name", "bytes"},
        None when cancelled; HistoryError ("This document has no history yet.")."""
        hist = self.history_service
        if not doc_uid or not path or not os.path.isfile(path):
            raise doc_history.HistoryError("Save the document first: History keeps checkpoints of saved documents.")
        if not hist.exists() or hist.store.record(doc_uid) is None:
            raise doc_history.HistoryError("This document has no history yet.")
        dest = dest or self._dialog_save(doc_stem(f"{suggested or 'Document'} with history") + DOC_EXT, SAVE_TYPES)
        if not dest:
            return None
        dest = os.path.abspath(with_doc_ext(dest))
        if os.path.exists(dest) and os.path.samefile(dest, path):
            raise doc_history.HistoryError("Choose another name: that's the document itself.")
        got = hist.export_history(doc_uid, os.path.abspath(path), dest)
        return {"path": dest, "name": os.path.splitext(os.path.basename(dest))[0], "bytes": got.get("bytes")}

    def history_import(self, path: str) -> dict | None:
        """The history a document file carries (an Export with History), taken in: None when it carries
        none; {"status": "off"} with History off (nothing written); else the store's answer ({"doc",
        "status", "added", "moved", "reload"}), with "drafts": the names of drafts that came in, and
        "latest": the newest checkpoint of the open draft, to put in the editor when "reload"."""
        hist = self.history_service
        got = hist.import_history(os.path.abspath(path))
        if not got or got.get("status") == "off":
            return got
        try:
            names = (hist.store.record(got["doc"]) or {}).get("versions") or {}
            added = [v for v in got.get("added") or [] if not (got.get("status") == "new" and v == doc_history.MAIN)]
            got["drafts"] = [(names.get(v) or {}).get("name") or "Draft" for v in added]
            if got.get("reload"):
                got["latest"] = (hist.store.latest(got["doc"]) or {}).get("id")
        except Exception:   # noqa: BLE001 (taken in: only the words about it are missing)
            pass
        return got

    def _history_on_open(self, path: str) -> dict | None:
        """open_document: the history the file carries taken in (history_import), or what went wrong."""
        try:
            return self.history_import(path)
        except Exception as exc:   # noqa: BLE001 (the document opens all the same)
            self.history_service.note(f"a file's history not taken in ({type(exc).__name__})")
            return {"status": "error", "error": str(exc) or type(exc).__name__}

    # GitHub backup (phase 6, backup.py): signing in (Settings ▸ History), and File ▸ Restore from Backup…
    def history_backup(self, action: str, payload: dict | None = None):
        """Settings ▸ History's sign-in line (labapp's historyAccount): "status", "check", "sign_in",
        "sign_in_cancel", "sign_out", "list" (historybackup.Backups.handle)."""
        try:
            return self.backups.handle(action, payload or {})
        except doc_history.HistoryError as exc:
            raise RuntimeError(str(exc)) from None

    def backup_list(self) -> list:
        """Restore from Backup…: the backups prose made on the GitHub account signed in, newest first."""
        try:
            return self.backups.list()
        except doc_history.HistoryError as exc:
            raise RuntimeError(str(exc)) from None

    def backup_restore(self, owner: str, name: str, repo_id=None, dest: str | None = None) -> dict | None:
        """A document's backup brought in from GitHub (History must be on): its history joined with what's
        here (HistoryService.restore_backup). The document's file: where it's kept already, else written
        where you choose (asked; None when cancelled), keeping its id. {"path", "doc", "status", "drafts",
        "reload", "latest", "existing"}."""
        hist = self.history_service
        if not hist.enabled():
            raise doc_history.HistoryError("History is off. Turn it on in Settings ▸ History to bring a backup in.")
        src = self.backups.source(owner, name)
        got = hist.restore_backup(src["url"], src["token"], username=src["username"])
        doc = got["doc"]
        self.backups.restored(doc, owner, name, repo_id)
        rec = hist.store.record(doc) or {}
        latest = (hist.store.latest(doc) or {}).get("id")
        names = rec.get("versions") or {}
        out = {"doc": doc, "status": got.get("status"), "reload": bool(got.get("reload")), "latest": latest,
               "drafts": [(names.get(v) or {}).get("name") or "Draft" for v in got.get("added") or [] if got.get("status") != "new"]}
        old = rec.get("path") or (self.prefs_get().get(RESTORED_PATHS) or {}).get(doc)   # (written by an earlier restore, not saved since)
        if old and os.path.isfile(old) and docfile.read_id(old) == doc:
            return {**out, "path": old, "existing": True}
        dest = dest or self._dialog_save(doc_stem(rec.get("name") or name) + DOC_EXT, SAVE_TYPES)
        if not dest:
            return {**out, "path": None, "existing": False}
        dest = os.path.abspath(with_doc_ext(dest))
        self._write_checkpoint(doc, latest, dest, doc)
        try:
            if old:
                hist.moved(old, dest)
        except Exception:   # noqa: BLE001 (its first save finds it)
            pass
        self.prefs_set({RESTORED_PATHS: {**(self.prefs_get().get(RESTORED_PATHS) or {}), doc: dest}})
        self._remember(dest)
        return {**out, "path": dest, "existing": False, "reload": False}

    def history_start(self, existing: bool | None = None) -> threading.Thread:
        """At prose's start, in the background (never in the way of opening the app or a document:
        counting thousands of earlier versions takes a second or so): History brings in the versions
        an earlier prose kept (versions.py's folder), History on or off, whenever some aren't in yet
        (never brought in, an import prose quit during, or versions an earlier prose kept since);
        then, once, the notice for someone who used prose before History came on by default that
        it's on now (or stays off, as they set it). A window shows it when it asks (takeHistoryNotices),
        and is told when there is one (_history_notify). existing: whether prose was used here before
        (None: its settings file was there when read, or it kept versions). First, pictures of
        checkpoints that have gone are removed. The thread."""
        hist = self.history_service

        def start():
            try:
                hist.tidy_pictures()   # (what an earlier prose, or one that was stopped, left of checkpoints gone)
                hist.resume_import(go_on=lambda: not self._history_quitting)
                if self._history_quitting:
                    return
                was = existing
                if was is None:
                    self.prefs_get()
                    was = bool(getattr(self, "_prefs_existed", False)) or doc_history.earlier_versions()["versions"] > 0
                hist.welcome(existing=was)
            except Exception as exc:   # noqa: BLE001 (the next start tries again)
                hist.note(f"History's start didn't finish ({type(exc).__name__})")
                print(f"History's import didn't go on: {exc}", file=sys.stderr, flush=True)
        self._history_starting = threading.Thread(target=start, name="history-start", daemon=True)
        self._history_starting.start()
        return self._history_starting

    def history_close(self) -> bool:
        """prose quitting: History's start begins nothing more (an import it began is stopped between
        versions, and goes on at the next start), its background work stops where it safely can and
        its store is closed (HistoryService.close, at most about 5 s). False: something still going."""
        self._history_quitting = True
        starting = self._history_starting
        if starting is not None:
            starting.join(5)
        return self.history_service.close()

    # 3. The typeset pages
    def render(self, doc_id: str, pandoc: dict, blocks: list, settings: dict, references: list) -> dict:
        """The typeset pages; {"closed": True} for a document closed meanwhile (a render the editor
        asked for just before switching to another document or closing it: nothing to show)."""
        ws = self.workspaces.get(doc_id)
        if ws is None or getattr(ws, "renderer", None) is None:
            return {"closed": True}
        return ws.renderer.render(pandoc, blocks, settings, references)

    def page_spot(self, doc_id: str, rev: int | None, index: int, fx: float, fy: float) -> dict | None:
        """What's under a click on a page in Typeset Pages (render.Renderer.spot): a figure, a line, or
        the page's top; None when that render's pages are gone."""
        r = self.workspace(doc_id).renderer
        return r.spot(rev, int(index), float(fx), float(fy)) if r else None

    def figure_place(self, doc_id: str, rev: int | None, ids: list, parts: list | None = None, which=0) -> dict | None:
        """Where a figure printed in Typeset Pages, and one part of its legend there (a cross-reference
        followed; render.Renderer.figure_place); None when that render's pages are gone."""
        r = self.workspace(doc_id).renderer
        return r.figure_place(rev, list(ids or []), parts, which) if r else None

    # 4. Figures
    def add_figure(self, doc_id: str, path: str | None = None) -> dict | None:
        """A figure file placed (Insert ▸ Picture, a drop, Replace Picture): what Workspace.add_figure
        gives. A mosaic document is drawn by mosaic in the background: {"job", "mosaic" (its name)},
        whose result (export_status) is add_figure's (mosaicdocs.py)."""
        path = path or self._dialog_open(("Pictures and mosaic documents (*.pdf;*.svg;*.png;*.jpg;*.jpeg;*.tif;*.tiff;*.gif;*.webp;*.bmp;*.heic;"
                                          + ";".join(f"*{e}" for e in MOSAIC_EXTS) + ")",))
        if not path:
            return None
        ws = self.workspace(doc_id)
        from .. import mosaicdocs
        if mosaicdocs.is_document(path):
            if not journalfigs.find_mosaic():
                raise ValueError(mosaicdocs.NEEDS_MOSAIC)
            return {**self._background(lambda progress: ws.add_mosaic(path, 1, progress)), "mosaic": os.path.basename(path)}
        return ws.add_figure(path)

    # Adding figure files as a job with progress and Cancel (adding.py; editor/src/addfigs.js)
    FIGURE_FILTER = ("Pictures and mosaic documents (*.pdf;*.svg;*.png;*.jpg;*.jpeg;*.tif;*.tiff;*.gif;*.webp;*.bmp;*.heic;"
                     + ";".join(f"*{e}" for e in MOSAIC_EXTS) + ")",)

    def add_figures_start(self, doc_id: str, paths: list | None = None) -> dict | None:
        """Figure files added to the document in the background (Insert ▸ Figure: chosen first when
        paths is empty; a drop; a paste of files; Replace Picture, Replace Figure File): {"job",
        "names", "n"}, or None when nothing was chosen. add_figures_status says how far it has got;
        export_cancel stops it (what it wrote taken out again)."""
        if not paths:
            path = self._dialog_open(self.FIGURE_FILTER)
            if not path:
                return None
            paths = [path]
        from .. import adding, diagnostics
        ws = self.workspace(doc_id)
        items = [{"path": str(p)} for p in paths]
        progress = adding.AddProgress(len(items), getattr(self, "_selftest_slow_adds", 0.0))
        job = uuid.uuid4().hex[:12]
        entry = {"progress": progress, "done": False, "result": None, "error": None, "cancelled": False, "ws": ws}
        self.jobs[job] = entry

        def run():
            try:
                entry["result"] = adding.run(ws, items, progress, log=diagnostics.note)
            except exporting.Cancelled:
                entry["cancelled"] = True
            except Exception as exc:   # noqa: BLE001 (said in plain words; the detail logged)
                diagnostics.note(f"adding figures failed: {exc.__class__.__name__}: {exc}")
                entry["error"] = "prose couldn't add the figure. Try adding it again; if it keeps failing, Help ▸ Report a Problem sends what went wrong."
            finally:
                entry["done"] = True
        threading.Thread(target=run, daemon=True).start()
        return {"job": job, "names": [os.path.basename(p) for p in paths], "n": len(items)}

    def add_figures_status(self, job: str) -> dict:
        """export_status of an add, with the file it's on: "k" (from 0), "n", "name"."""
        entry = self.jobs.get(job)
        p = entry["progress"] if entry else None
        out = self.export_status(job)
        if p is not None:
            out.update({"k": p.k, "n": p.n, "name": p.name})
        return out

    def add_figures_discard(self, doc_id: str, names: list) -> int:
        """Assets an add wrote, taken out again: its figures not placed after all (Cancel once it had
        finished, a page picker closed). Only ones an add wrote, and once no other add holds them."""
        return self.workspace(doc_id).discard_fresh([str(n) for n in names or []])

    def selftest_slow_adds(self, seconds: float = 0) -> bool:
        """Each stage of adding a figure waits this long first (0: none again): the self-test's slow add."""
        if not os.environ.get("PROSE_SMOKE"):
            raise PermissionError("only while testing")
        self._selftest_slow_adds = float(seconds or 0)
        return True

    def selftest_add_assets(self, doc_id: str) -> list:
        """The document's assets as they are in its working folder (the self-test's: none left behind)."""
        if not os.environ.get("PROSE_SMOKE"):
            raise PermissionError("only while testing")
        ws = self.workspace(doc_id)
        return sorted(n for n in os.listdir(ws.assets) if not n.endswith(".tmp"))

    # Pasting (editor/src/paste.js; the Mac's clipboard in macpaste.py)
    def copied_for_word(self, html: str, text: str) -> bool:
        """After a copy or cut in the editor (copyword.js): the Mac's clipboard HTML for other apps
        made prose's own, so text with no colour chosen pastes into Word as its Automatic colour
        (maccopy.py). Windows and Linux: the editor's HTML is on the clipboard as it is."""
        if sys.platform != "darwin":
            return False
        from . import maccopy
        return maccopy.fix_copy(html, text)

    def paste_data(self, doc_id: str, pictures: bool = False) -> dict:
        """The clipboard for a paste: its HTML as Word or the browser left it, and (pictures: the
        editor found no HTML) pictures on their own, placed in the document: figure files copied
        in Finder (linked to their files, so they update), else a PDF, PNG or TIFF."""
        out: dict = {"html": None, "pictures": []}
        if sys.platform != "darwin":
            return out
        from . import macpaste
        snap = macpaste.current()
        out["html"] = snap.get("html")
        if not pictures:
            return out
        ws = self.workspace(doc_id)
        errors = []
        from .. import mosaicdocs
        for path in snap.get("files") or []:
            # (figure files and mosaic documents copied in the Finder: added by the editor as a drop is,
            # with progress, linked to their files: add_figures_start)
            if mosaicdocs.is_document(path) or os.path.splitext(path)[1].lower() in macpaste.FIGURE_FILES:
                out.setdefault("files", []).append(path)
            else:
                errors.append(f"prose can place PDF, PNG and JPEG figures, not “{os.path.basename(path)}”")
        pic = snap.get("picture")
        if not out["pictures"] and not out.get("files") and pic:
            try:
                out["pictures"].append(ws.add_picture_bytes(pic["data"], size_pt=pic.get("size_pt"), crop=True))
            except picture_files.PictureError as exc:
                errors.append(f"The picture couldn't be pasted: {exc}")
        if errors and not out["pictures"] and not out.get("files"):
            out["error"] = errors[0]
        return out

    # (the types of picture a paste can hand the page, for files it gives no name to)
    PASTE_TYPES = {"image/png": ".png", "image/jpeg": ".jpg", "application/pdf": ".pdf", "image/svg+xml": ".svg", "image/tiff": ".tiff",
                   "image/gif": ".gif", "image/webp": ".webp", "image/bmp": ".bmp", "image/heic": ".heic"}

    def paste_files(self, doc_id: str, files: list) -> dict:
        """Pictures the page itself was handed by a paste, where prose reads no clipboard of its own
        (Windows and Linux): figure files copied in Explorer or the file manager, placed at their true
        size (but not linked to their files: the page isn't told where they are), and a screenshot's
        picture (the page names it image.png), cropped as a pasted picture is. As paste_data:
        {"pictures", "error"?}. files: [{"name", "type", "data" (a data: URL)}]."""
        from ..workspace import PICTURE_TYPES
        ws = self.workspace(doc_id)
        out: dict = {"pictures": []}
        errors = []
        for f in files or []:
            name = os.path.basename(str(f.get("name") or "").replace("\\", "/")) or "picture"
            ext = os.path.splitext(name)[1].lower() or self.PASTE_TYPES.get(str(f.get("type") or ""), "")
            if ext not in PICTURE_TYPES:
                errors.append(f"prose places PDF, SVG, PNG, JPEG, TIFF, GIF, WebP, BMP and HEIC pictures, not “{name}”")
                continue
            try:
                data = base64.b64decode(str(f.get("data") or "").split(",", 1)[-1])
                if name == "image.png" or not os.path.splitext(name)[1]:
                    out["pictures"].append(ws.add_picture_bytes(data, crop=True))
                    continue
                tmp = os.path.join(ws.dir, f"paste-{uuid.uuid4().hex[:8]}{ext}")
                with open(tmp, "wb") as fh:
                    fh.write(data)
                try:
                    info = ws.add_figure(tmp)
                finally:
                    os.remove(tmp)
                out["pictures"].append({**info, "original": None})
            except Exception as exc:  # noqa: BLE001 (said in the editor)
                errors.append(f"“{name}” couldn't be placed: {exc}")
        if errors and not out["pictures"]:
            out["error"] = errors[0]
        return out

    def paste_pictures(self, doc_id: str, items: list) -> list:
        """The pictures in pasted HTML (paste.js's placeholders: src, width, height in mm), each
        fetched and placed at the size it was shown at: [{"ok": True, "asset", ...} or
        {"ok": False, "error"}], in order."""
        from concurrent.futures import ThreadPoolExecutor
        ws = self.workspace(doc_id)

        def one(it: dict) -> dict:
            try:
                data = picture_files.fetch(it.get("src") or "")
                info = ws.add_picture_bytes(data, width=float(it.get("width") or 0) or None,
                                            height=float(it.get("height") or 0) or None)
                return {"ok": True, **info}
            except picture_files.PictureError as exc:
                return {"ok": False, "error": str(exc)}
            except Exception as exc:  # noqa: BLE001 (said in the editor)
                return {"ok": False, "error": f"it couldn't be read ({exc})"}
        with ThreadPoolExecutor(max_workers=4) as pool:
            return list(pool.map(one, items or []))

    def share_assets(self, doc_id: str, names: list) -> list:
        """Figures pasted from another window's document: their pictures copied into this one's
        (pictures are named by their content, so a name is the same picture everywhere). Returns
        the names copied."""
        ws = self.workspace(doc_id)
        copied = []
        for name in names or []:
            if not isinstance(name, str) or "/" in name or name.startswith(".") or os.path.exists(os.path.join(ws.assets, name)):
                continue
            for other in list(self.workspaces.values()):
                src = os.path.join(other.assets, name)
                if other is not ws and os.path.isfile(src):
                    shutil.copyfile(src, os.path.join(ws.assets, name + ".tmp"))
                    os.replace(os.path.join(ws.assets, name + ".tmp"), os.path.join(ws.assets, name))
                    copied.append(name)
                    break
        return copied

    def figure_crop(self, doc_id: str, asset: str, page: int = 1) -> dict:
        return self.workspace(doc_id).crop_of(asset, page)

    def figure_pages(self, doc_id: str, asset: str, pages: list | None = None) -> dict:
        """A placed PDF's pages: {"count", "pages": [{"page", "width", "height", "crop_top",
        "crop_bottom"}]} for the ones asked for (Insert ▸ Picture and Choose Page… place them)."""
        from ..workspace import crop_rows, measure
        ws = self.workspace(doc_id)
        path = ws.asset_path(asset)
        count = measure(path, 1)["pages"]
        out = []
        for page in pages or []:
            page = min(max(int(page), 1), count)
            info = measure(path, page)
            rows = crop_rows(path, page) or {"top": 0.0, "bottom": 0.0}
            out.append({"page": page, "width": info["width"], "height": info["height"], "crop_top": rows["top"], "crop_bottom": rows["bottom"]})
        return {"count": count, "pages": out}

    def citation_texts(self, citations: list, references: list, journal_key: str) -> list:
        """The citations (each its keys, in order) as author and year, for the editor: in the journal's
        own style when it gives author and year, else APA's (View ▸ Citations While Writing)."""
        j = journals.journal(journal_key)
        csl = j.get("csl") if journals.citation_format(j.get("csl")) == "author-date" else journals.APA_CSL
        key = json.dumps([citations, references, csl], sort_keys=True)
        cache = self.__dict__.setdefault("_cite_cache", {})
        if key not in cache:
            if len(cache) > 20:
                cache.clear()
            cache[key] = pandoc_io.citation_texts(citations, references, csl)
        return cache[key]

    # Grammar & Spelling ▸ Check Thoroughly: LanguageTool on this Mac (languagetool.py), each long step
    # a job that export_status reports on and export_cancel stops
    def _background(self, work, path: str = "") -> dict:
        job = uuid.uuid4().hex[:12]
        entry = {"progress": exporting.Progress(), "done": False, "result": None, "error": None, "cancelled": False}
        self.jobs[job] = entry

        def run():
            try:
                entry["result"] = work(entry["progress"])
            except (exporting.Cancelled, languagetool.Cancelled):
                entry["cancelled"] = True
            except Exception as exc:   # noqa: BLE001 (said in the editor)
                entry["error"] = str(exc) or exc.__class__.__name__
            finally:
                entry["done"] = True
        threading.Thread(target=run, daemon=True).start()
        return {"job": job, "path": path}

    def grammar_lt_status(self) -> dict:
        return languagetool.status()

    def grammar_lt_install_start(self, ngrams: bool = False) -> dict:
        """LanguageTool and its Java downloaded into prose's folder (ngrams: its n-gram data)."""
        return self._background(lambda progress: languagetool.install(progress, bool(ngrams)), languagetool.folder())

    def grammar_lt_check_start(self, texts: list, language: str = "en-US", disabled_rules: list | None = None,
                               disabled_categories: list | None = None) -> dict:
        """Each paragraph (texts, each once) checked by LanguageTool: its result {"results": [matches
        per text], "ngrams"} (languagetool.check)."""
        return self._background(lambda progress: languagetool.check(texts, language, disabled_rules or [], disabled_categories or [], progress))

    def grammar_lt_stop(self) -> bool:
        languagetool.SERVER.stop()
        return True

    def bibliography(self, keys: list, references: list, journal_key: str, author_year: bool = False,
                     journal_names: str | None = None) -> list:
        """The reference list as the journal formats it, for the editor (under References, and the
        References pane): [{"id", "html"}] in its order (keys: as they're cited). author_year: as the
        text reads while writing (View ▸ Citations While Writing), APA's for a journal that numbers.
        journal_names: the document's choice ("full" / "abbreviated"; None: its style's default,
        refprep.journal_names)."""
        from ..refprep import journal_names as names_for
        j = journals.journal(journal_key)
        csl = j.get("csl")
        if author_year and journals.citation_format(csl) != "author-date":
            csl = journals.APA_CSL
        names = names_for({"journalNames": journal_names}, j)
        key = json.dumps([keys, references, csl, names], sort_keys=True)
        cache = self.__dict__.setdefault("_bib_cache", {})
        if key not in cache:
            if len(cache) > 20:
                cache.clear()
            cache[key] = pandoc_io.bibliography_html(keys, references, csl, names)
        return cache[key]

    # The Supplementary Information's data files (editor/src/supplement.js)
    def add_data_files(self, doc_id: str, multiple: bool = True) -> list:
        """Ask for one or more data files and copy them into the document: [{"asset", "name",
        "bytes", "original"}] (empty when none were chosen)."""
        import webview
        res = self.window.create_file_dialog(webview.FileDialog.OPEN, allow_multiple=multiple, file_types=("All files (*.*)",))
        if not res:
            return []
        ws = self.workspace(doc_id)
        return [ws.add_data_file(p) for p in (res if isinstance(res, (list, tuple)) else [res])]

    def open_data_file(self, doc_id: str, asset: str, original: str = "") -> bool:
        """A data file opened in its own app: the file it came from, else the document's copy."""
        path = original if original and os.path.isfile(original) else self.workspace(doc_id).asset_path(asset)
        _open_path(path)
        return True

    def show_data_file(self, doc_id: str, asset: str, original: str = "") -> bool:
        """A data file shown in its folder (Finder, Explorer, or the file manager)."""
        path = original if original and os.path.isfile(original) else self.workspace(doc_id).asset_path(asset)
        _open_path(path, reveal=True)
        return True

    def check_data_files(self, doc_id: str, files: list) -> list:
        """Data files whose original has changed since it was added: each with its new asset."""
        ws = self.workspaces.get(doc_id)
        return ws.check_data_links(files) if ws else []

    # An annotated PDF's notes (pdfnotes.py): read with the words they're on, their pictures
    # (handwriting, drawings) into the document's figures folder
    def read_pdf_notes(self, doc_id: str, path: str) -> dict:
        from .. import pdfnotes
        try:
            return pdfnotes.read(path, self.workspace(doc_id).assets)
        except Exception as exc:   # noqa: BLE001 (said in the dialog)
            return {"error": f"prose couldn't read that PDF's notes: {exc}"}

    def handwriting_reader(self) -> bool:
        """Whether handwriting can be read on this computer (macOS's Vision): built now if need be."""
        from .. import pdfnotes
        return pdfnotes.ocr_tool() is not None

    # Equations pasted from Word (their OMML) or a web page (MathML), as LaTeX (mathpaste.py)
    def math_to_tex(self, kind: str, items: list) -> list:
        return mathpaste.omml_to_tex(items) if kind == "omml" else mathpaste.mathml_to_tex(items)

    # The theme's colours (View ▸ Theme, Settings: themes.py), for the page's <style id="theme-vars">:
    # written in by the server as the window loads, and asked for again when the theme changes
    def theme_css(self, theme: str | None = None, day: str | None = None, night: str | None = None) -> str:
        p = self.prefs_get()
        return themes.css(theme or p.get("theme", "system"), day or p.get("theme_day", "light"), night or p.get("theme_night", "dark"))

    # The appearance (the theme's light or dark): the window's own parts follow it on macOS (title
    # bar, menus, scroll bars); on Windows and Linux the window frame follows the system's
    def set_appearance(self, mode: str) -> bool:
        """"dark", "light" or "system"."""
        if sys.platform != "darwin":
            return False
        try:
            import AppKit
            from PyObjCTools import AppHelper
        except ImportError:
            return False
        name = {"dark": "NSAppearanceNameDarkAqua", "light": "NSAppearanceNameAqua"}.get(mode)

        def apply():
            look = AppKit.NSAppearance.appearanceNamed_(getattr(AppKit, name)) if name else None
            AppKit.NSApplication.sharedApplication().setAppearance_(look)
        AppHelper.callAfter(apply)
        return True

    # Liquid Glass (View ▸ Glass: _labapp/glass.py, editor/src/glass.js)
    def set_glass(self, level: str, titlebar: list | None = None) -> dict:
        """The calling window's glass at a level (off, subtle, standard, clear), the Mac's title bar
        tinted [r, g, b, a] to match the ribbon: what the window got (Off when the system reduces
        transparency), for the page to paint itself to match."""
        from .._labapp import glass
        self._watch_glass()
        w = self.window
        try:
            return glass.apply(w, level, titlebar) if w is not None else glass.state(level, kind="css")
        except Exception as exc:   # noqa: BLE001 (the window stays solid; the page imitates the glass)
            print(f"Glass unavailable: {exc}", file=sys.stderr, flush=True)
            return {**glass.state(level), "material": "css"}

    def glass_describe(self) -> dict:
        """The calling window's glass as the Mac has it (the self-test's check), {} elsewhere."""
        if sys.platform != "darwin" or self.window is None:
            return {}
        from .._labapp.mac import glass as macglass
        return macglass.describe(self.window)

    def _watch_glass(self) -> None:
        """Reduce Transparency or Increase Contrast switched in System Settings: each window told."""
        if getattr(self, "_glass_watched", False):
            return
        self._glass_watched = True
        from .._labapp import glass

        def changed(settings: dict) -> None:
            script = f"window.PR && PR.app.glass && PR.app.glass.systemChanged({json.dumps(settings)})"
            for w in list(self._windows.values()):   # (off the main thread: evaluate_js waits for it)
                threading.Thread(target=lambda w=w: w.evaluate_js(script), daemon=True).start()
        glass.watch(changed)

    # References: Add by DOI/PMID, and Check References (refcheck.py)
    def lookup_reference(self, text: str, existing: list | None = None) -> dict:
        """The paper a DOI, PMID or PMCID names, as a reference with a citation key of its own
        (li2009fast; a letter added when this document has the key already): the item, or {"error"}."""
        from ..citations import make_key
        try:
            item = refcheck.lookup(text)
        except refcheck.LookupError_ as exc:
            return {"error": f"prose couldn't find that paper: {exc}"}
        keys = set(existing or [])
        base = make_key(item)
        key, n = base, 0
        while key in keys:
            n += 1
            key = base + "abcdefghijklmnopqrstuvwxyz"[(n - 1) % 26] * (1 + (n - 1) // 26)
        return {**item, "id": key}

    def zotero_open(self) -> str | None:
        """Where Zotero would put a paper (its selected collection), or None when it isn't open."""
        return libsync.zotero_target()

    def add_references_to_zotero(self, items: list) -> dict:
        """References into Zotero (open on this computer), as Zotero's own import takes them."""
        if libsync.zotero_target() is None:
            return {"error": "Zotero isn't open: open it, then try again."}
        from ..refexport import to_bibtex
        bib = to_bibtex(items)   # (titles as stored: pandoc's writer puts them into title case)
        entries = list(libsync.bibtex_entries(bib).values())
        return libsync.add_to_zotero(entries)

    def export_references(self, items: list, fmt: str = "bib", name: str = "References", settings: dict | None = None) -> dict | None:
        """References ▸ Export References: the references cited (CSL JSON, the document's own copies)
        as a BibTeX, RIS or CSL JSON file for anyone's reference manager, where the save box says:
        {"path", "count"}, or None if it was cancelled (refexport.py). settings: the document's, for
        its journal names as it prints them (BibTeX's journal the chosen one, the other beside it)."""
        from .. import refexport
        csl, names = self._journal_names_of(settings)
        label, ext = refexport.FORMATS.get(fmt, refexport.FORMATS["bib"])
        fmt = fmt if fmt in refexport.FORMATS else "bib"
        stem = re.sub(r'[/:\\*?"<>|]+', "-", str(name or "References")).strip(" .-") or "References"
        path = self._dialog_save(f"{stem}.{ext}", (f"{label} (*.{ext})",))
        if not path:
            return None
        if not path.lower().endswith(f".{ext}"):
            path += f".{ext}"
        return {"path": path, "count": refexport.write(items or [], fmt, path, csl, names)}

    @staticmethod
    def _journal_names_of(settings: dict | None) -> tuple:
        """(the document's reference style file, its journal names: "full" or "abbreviated")."""
        from ..refprep import journal_names
        if not isinstance(settings, dict):
            return None, None
        try:
            j = journals.journal(journals.current_key(settings.get("journal") or "biorxiv_house"))
        except Exception:   # noqa: BLE001 (a journal no longer known: the house style's way)
            j = journals.journal("biorxiv_house")
        return j.get("csl"), journal_names(settings, j)

    # References ▸ Check References' details pass, the References pane's count, the export check and
    # Archive's comparisons (refaudit.py, on labapp's citation audit)
    def refaudit_start(self, records: list, online: bool = True, settings: dict | None = None) -> str:
        """A details pass on the document's references (the rules, and each DOI's registry record when
        online): its job id, for refaudit_poll and refaudit_stop. settings: the document's, for how its
        list prints (a journal with no abbreviation known: refaudit.print_notes)."""
        from .. import refaudit
        from ..archivelink import http
        notes = refaudit.print_notes(records, *self._journal_names_of(settings)) if settings else []
        # (Settings ▸ References: the second index asked too, on to start with; off, nothing is marked
        # verified from the indexes alone: labapp audit rules 8)
        second = self.prefs_get().get("secondIndex", True) is not False
        return refaudit.start(records, online, http() if online else None, notes, second=second)

    def refaudit_settle(self, started: list, current: list, reports: list, by: str, online: bool = True) -> dict:
        """A finished pass written as the document's references are now (refaudit.settle)."""
        from .. import refaudit
        return refaudit.settle(started, current, reports, by, online)

    def refaudit_poll(self, job: str) -> dict:
        from .. import refaudit
        return refaudit.poll(job)

    def refaudit_stop(self, job: str) -> bool:
        from .. import refaudit
        return refaudit.stop(job)

    def refaudit_quick(self, records: list) -> dict:
        """The rules only (no network): references as they arrive (import, paste)."""
        from .. import refaudit
        return refaudit.quick(records)

    def refaudit_state(self, records: list) -> dict:
        from .. import refaudit
        return refaudit.state(records)

    def refaudit_mark(self, records: list, reports: list, by: str) -> list:
        from .. import refaudit
        return refaudit.mark_clean(records, reports, by)

    def refaudit_rows(self, record: dict, report: dict) -> list:
        from .. import refaudit
        return refaudit.rows(record, report)

    def refaudit_apply(self, record: dict, report: dict, fields: dict, by: str) -> dict:
        from .. import refaudit
        return refaudit.apply(record, report, fields, by)

    def refaudit_dismiss(self, record: dict, report: dict, sig: str, by: str, note: str = "") -> dict:
        from .. import refaudit
        return refaudit.dismiss(record, report, sig, by, note)

    def refaudit_confirm(self, record: dict, report: dict, fields: list, by: str, note: str = "") -> dict:
        from .. import refaudit
        return refaudit.confirm(record, report, fields, by, note)

    def refaudit_approve(self, record: dict, report: dict, by: str, note: str = "") -> dict:
        from .. import refaudit
        return refaudit.approve(record, report, by, note)

    def refaudit_compare(self, before: dict | None, after: dict | None) -> dict:
        from .. import refaudit
        return refaudit.compare(before, after)

    def check_references_start(self, items: list, online: bool = True) -> bool:
        """References ▸ Check References, in the background: see check_references_poll."""
        state = {"done": False, "progress": "Starting", "result": None, "error": None}
        self._refcheck = state

        def run():
            try:
                state["result"] = refcheck.health(items, online=online, progress=lambda m: state.__setitem__("progress", m))
            except Exception as exc:   # noqa: BLE001 (said in the dialog)
                state["error"] = str(exc)
            state["done"] = True
        threading.Thread(target=run, daemon=True).start()
        return True

    def check_references_poll(self) -> dict:
        return dict(getattr(self, "_refcheck", None) or {"done": True, "result": None, "error": "Not started"})

    def reference_by_doi(self, doi: str, key: str) -> dict:
        """A DOI's record as a reference with the given key (a preprint's published version, kept
        under the preprint's key so its citations follow), or {"error"}."""
        try:
            return {**refcheck.by_doi(doi), "id": key}
        except refcheck.LookupError_ as exc:
            return {"error": str(exc)}

    # Tables and numbers linked to the files R writes (datalinks.py)
    def choose_linked_file(self, kind: str = "table") -> str | None:
        """A table (CSV, TSV, Excel) or a values file (those, or JSON) to link to."""
        import webview
        kinds = ("Tables (*.csv;*.tsv;*.txt;*.tab;*.xlsx)",) if kind == "table" else ("Values files (*.csv;*.tsv;*.txt;*.tab;*.xlsx;*.json)",)
        res = self.window.create_file_dialog(webview.FileDialog.OPEN, allow_multiple=False, file_types=kinds + ("All files (*.*)",))
        if not res:
            return None
        return res[0] if isinstance(res, (list, tuple)) else res

    def read_linked_table(self, path: str, sheet=None, doc_path: str | None = None) -> dict:
        """A table's rows, its sheets (Excel), stamp, and its path from the document's folder."""
        return {**datalinks.read_table(path, sheet), "path": path, "rel": datalinks.relative(path, doc_path)}

    def read_linked_values(self, path: str, doc_path: str | None = None) -> dict:
        """A values file's numbers by name, its stamp, and its path from the document's folder."""
        return {**datalinks.read_values(path), "path": path, "rel": datalinks.relative(path, doc_path)}

    def check_linked_data(self, links: list, doc_path: str | None = None) -> list:
        """Linked files that changed (or moved, or are gone) since they were last read."""
        return datalinks.check(links, os.path.dirname(os.path.abspath(doc_path)) if doc_path else None)

    def choose_paper(self) -> str | None:
        """A paper (a prose document) to make a chapter of."""
        import webview
        res = self.window.create_file_dialog(webview.FileDialog.OPEN, allow_multiple=False, file_types=OPEN_TYPES)
        if not res:
            return None
        return res[0] if isinstance(res, (list, tuple)) else res

    def read_paper(self, doc_id: str, path: str, thesis_path: str | None = None) -> dict:
        """A paper for a dissertation's chapter: its text, settings and references, its figures copied
        into the dissertation's assets; its stamp, and its path from the dissertation's folder."""
        got = self.read_linked_document(doc_id, path, True)
        if got.get("error"):
            return got
        return {**got, "stamp": datalinks.stamp(path), "rel": datalinks.relative(path, thesis_path), "name": os.path.basename(path)}

    def show_linked_file(self, path: str) -> bool:
        """A linked file shown in its folder (Finder, Explorer, or the file manager)."""
        if path and os.path.exists(path):
            _open_path(path, reveal=True)
            return True
        return False

    def selftest_annotate_pdf(self, src: str, out: str) -> str:
        """For the self-test: a PDF of the document annotated as a co-author would (a highlight with a
        note on "apical dominance", a strike-through on "very", a sticky note on "Affected", a drawing
        over "sandy soil")."""
        from .. import pdf
        return pdf.run("prose.pdfnotes:annotate_for_selftest", src, out)   # (in the PDF helper)

    def selftest_linked_files(self, table: list, values: dict) -> dict:
        """For the self-test: a table and a values file as R would write them (written again on each
        call, a second later on the clock, so their stamps change)."""
        import csv
        import time
        d = self.selftest_dir()
        tpath, vpath = os.path.join(d, "summary_table.csv"), os.path.join(d, "values.csv")
        with open(tpath, "w", encoding="utf-8", newline="") as fh:
            csv.writer(fh).writerows(table)
        with open(vpath, "w", encoding="utf-8", newline="") as fh:
            csv.writer(fh).writerows([["NAME", "VALUE"], *[[k, v] for k, v in values.items()]])
        # (each write a second on from the last, so its stamp changes even where the disk keeps whole seconds)
        self._selftest_clock = max(time.time(), getattr(self, "_selftest_clock", 0) + 1)
        for p in (tpath, vpath):
            os.utime(p, (self._selftest_clock, self._selftest_clock))
        return {"table": tpath, "values": vpath}

    def check_figures(self, doc_id: str, figures: list) -> list:
        """Figures whose file has changed (re-exported): each with its new asset. A figure showing a
        journal's copy of its mosaic document follows the copy's file; one whose author has exported
        their own figure again since the copy was made comes back as {"relabel": True, "id"}: the
        copy is to be made again (journalfigs.py)."""
        ws = self.workspaces.get(doc_id)
        if not ws:
            return []
        updates = ws.check_links([{**f, "original": f.get("journalCopy") or f.get("original")} for f in figures])
        stale = journalfigs.stale_copies([f for f in figures if f.get("journalCopy")])
        # (a copy changed in mosaic while its document was saved too: left as it is, and said once)
        told = ws.__dict__.setdefault("_told_edited", set())
        notes = []
        for e in journalfigs.edited_copies([f for f in figures if f.get("journalCopy")]):
            if (e["copy"], e["sig"]) not in told:
                told.add((e["copy"], e["sig"]))
                notes.append({"note": e["note"], "id": e["id"]})
        return updates + [{"relabel": True, "id": i} for i in stale] + notes

    # Figures from mosaic in the journal's look (journalfigs.py): the journal's copy of each figure's
    # mosaic document, its panel labels as the journal draws them, saved beside it
    def figure_alts(self, items: list) -> list:
        """Alt text from each figure's file (figalt.py: mosaic's description of its page), for those
        with one: [{"id", "alt"}]. items: [{"id", "original", "page"}]."""
        from .. import figalt
        out = []
        for it in items or []:
            try:
                text = figalt.alt_texts(str(it.get("original") or "")).get(int(it.get("page") or 1), "")
            except Exception:   # noqa: BLE001 (no alt text from it, that's all)
                text = ""
            if text:
                out.append({"id": it.get("id"), "alt": text})
        return out

    def figure_panels(self, doc_id: str, items: list) -> list:
        """The panels each figure's file prints (panels.py: mosaic's labels, a PDF's text, a picture
        read by the Mac): [{"id", "panels": [{panel, sub}] or None, "source", "ask"}]. items: [{"id",
        "original", "page", "asset"}]."""
        from .. import panels
        ws = self.workspaces.get(doc_id)
        out = []
        for it in items or []:
            asset = os.path.join(ws.assets, str(it.get("asset") or "")) if ws and it.get("asset") else None
            try:
                got = panels.figure_panels(str(it.get("original") or "") or None, asset, int(it.get("page") or 1))
            except Exception:   # noqa: BLE001 (its panels unknown: the legend is left as it is)
                got = {"panels": None, "source": None, "ask": False}
            out.append({"id": it.get("id"), **got})
        return out

    def open_in_mosaic(self, original: str) -> bool:
        """A figure's mosaic document (the one beside the file it was exported as) opened in
        mosaic, to make the figure again at another journal's size."""
        source = journalfigs.source_of(original)
        if not source or not os.path.isfile(source):
            raise ValueError("There's no mosaic document beside this figure's file.")
        from .._labapp import platform
        if not platform.open_path(source):
            raise ValueError("The mosaic document couldn't be opened.")
        return True

    def mosaic_page_id(self, doc_id: str, path: str, sig: str, page: int) -> str:
        """The id of a page of a mosaic document as a figure shows it (drawn at sig): Choose Page… on a
        figure from one, so it follows that page as the document changes ("" when unknown)."""
        from .. import mosaicdocs
        ws = self.workspaces.get(doc_id)
        rec = ws._drawn.get(sig) if ws else None
        ids = (rec or {}).get("pageIds")
        if ids is None and path and os.path.isfile(path) and journalfigs.signature(path) == sig:
            try:
                ids = [p["id"] for p in mosaicdocs.read(path)["pages"]]
            except (mosaicdocs.NotReady, ValueError):
                ids = None
        n = int(page or 1)
        return ids[n - 1] if ids and 1 <= n <= len(ids) else ""

    def figure_sources(self, originals: list) -> list:
        """The mosaic document each figure file was exported from (beside it), or None."""
        return [journalfigs.source_of(o) for o in originals]

    def journal_label_states(self, figures: list, key: str) -> dict:
        """For Check for Submission: whether each figure from mosaic needs the journal's copy, and
        that copy's state (journalfigs.label_states)."""
        name = journals.mosaic_name(key)
        return journalfigs.label_states(figures, key, name) if name else {"mosaic": True, "figures": []}

    def relabel_figures_start(self, doc_id: str, figures: list, key: str) -> dict:
        """The figures ({"id", "asset", "original", "page", "journalCopy"}) as they should show in the
        journal, in the background (export_status reports how far it has got): from the journal's
        copy of their mosaic document, made where needed, or from their own file (a journal mosaic
        doesn't know: a house template, a thesis). Its result: {"updates": [{"id", "asset", "width",
        "height", "crop_top", "crop_bottom", "journalCopy"}], "made", "notes"}."""
        job = uuid.uuid4().hex[:12]
        entry = {"progress": exporting.Progress(), "done": False, "result": None, "error": None, "cancelled": False}
        self.jobs[job] = entry
        ws = self.workspace(doc_id)
        name = journals.mosaic_name(key)

        def work():
            try:
                if name:
                    res = journalfigs.prepare(figures, key, name, entry["progress"])
                else:
                    res = {"figures": [{"id": f.get("id"), "show": f.get("original"), "journalCopy": ""}
                                       for f in figures if f.get("journalCopy")], "made": [], "notes": []}
                current = {f.get("id"): f for f in figures}
                updates = []
                from .. import mosaicdocs
                for f in res["figures"]:
                    cur = current.get(f["id"]) or {}
                    if not f.get("show") or not os.path.isfile(f["show"]):
                        continue
                    if mosaicdocs.is_document(f["show"]):
                        # (a figure placed from its mosaic document shows the copy itself, drawn from the
                        # PDF mosaic made with it while that's as prose made it; its page followed by id)
                        made = f.get("pdf") if f.get("journalCopy") and name and \
                            journalfigs.state(journalfigs.source_of(cur.get("original")), key, cur.get("original")) == "current" else None
                        rec = ws.drawn(f["show"], entry["progress"] if not made else None, made)
                        page = mosaicdocs.page_for(rec["pageIds"], cur.get("pageId"), cur.get("page")) or int(cur.get("page") or 1)
                        info = ws.add_mosaic(f["show"], page)
                        info["page"] = page
                    else:
                        info = ws.add_figure(f["show"], int(cur.get("page") or 1))
                    if info["asset"] != cur.get("asset") or f["journalCopy"] != (cur.get("journalCopy") or ""):
                        updates.append({"id": f["id"], "journalCopy": f["journalCopy"], **info})
                entry["result"] = {"updates": updates, "made": res["made"], "notes": res["notes"]}
            except exporting.Cancelled:
                entry["cancelled"] = True
            except Exception as exc:   # noqa: BLE001 (said in the editor)
                entry["error"] = str(exc) or exc.__class__.__name__
            finally:
                entry["done"] = True
        threading.Thread(target=work, daemon=True).start()
        return {"job": job, "path": ""}

    # 5. Citations
    # Zotero and Paperpile kept in step (libsync.py): each gets the papers it lacks, nothing removed
    def library_compare(self) -> dict:
        """What References ▸ Sync Zotero and Paperpile would do: how many papers each lacks, a few of
        their titles, and where Zotero would put the ones it gets."""
        zotero = self.citations.zotero_status()
        out = {"zotero": zotero, "paperpile": bool((self.prefs_get().get("paperpile_url") or "").strip())}
        if zotero != "connected" or not out["paperpile"]:
            return out
        pp = self.citations._paperpile_items(force=True)
        if self.citations.paperpile.get("error"):
            return {**out, "paperpileError": self.citations.paperpile["error"]}
        d = libsync.compare(pp, self.citations.zotero_items())

        def name(it):
            who = ((it.get("author") or [{}])[0].get("family") or "").strip()
            return " ".join(x for x in (who, libsync._year(it), "·", (it.get("title") or "")[:90]) if x)
        return {**out, "both": d["both"], "toZotero": len(d["to_zotero"]), "toPaperpile": len(d["to_paperpile"]),
                "skipped": d["skipped"], "target": libsync.zotero_target(),
                "someToZotero": [name(i) for i in d["to_zotero"][:4]], "someToPaperpile": [name(i) for i in d["to_paperpile"][:4]]}

    def library_sync_start(self, path: str | None = None) -> dict | None:
        """Sync: the file for Paperpile first (asking where, if it lacks any papers), then the papers
        Zotero lacks into Zotero, in the background; export_status reports how far it has got."""
        import datetime
        pp = self.citations._paperpile_items(force=True)
        d = libsync.compare(pp, self.citations.zotero_items())
        if d["to_paperpile"] and not path:
            path = self._dialog_save(f"For Paperpile, from Zotero ({datetime.date.today().isoformat()}).bib", ("BibTeX (*.bib)",))
            if not path:
                return None
        entries = libsync.bibtex_entries(self.citations.paperpile.get("text") or "")
        to_add = [entries[i["id"]] for i in d["to_zotero"] if i.get("id") in entries]
        job = uuid.uuid4().hex[:12]
        entry = {"progress": exporting.Progress(), "done": False, "result": None, "error": None, "cancelled": False}
        self.jobs[job] = entry

        def work():
            prog = entry["progress"]
            result = {"both": d["both"], "addedToZotero": 0, "failed": [], "file": None, "toPaperpile": len(d["to_paperpile"]),
                      "target": libsync.zotero_target(), "notFound": len(d["to_zotero"]) - len(to_add)}
            try:
                if d["to_paperpile"] and path:
                    prog.begin("Writing the file for Paperpile", 0.0, 0.1)
                    text = libsync.zotero_bibtex(self.citations._zotero_text, [i["_zotero_key"] for i in d["to_paperpile"]])
                    with open(path + ".tmp", "w", encoding="utf-8") as fh:
                        fh.write(text)
                    os.replace(path + ".tmp", path)
                    result["file"] = path
                if to_add:
                    prog.begin("Adding papers to Zotero", 0.1, 1.0)
                    got = libsync.add_to_zotero(to_add, prog)
                    result.update(addedToZotero=got["added"], failed=got["failed"])
                entry["result"] = result
            except exporting.Cancelled:
                entry["cancelled"] = True
                entry["result"] = None
            except Exception as exc:   # noqa: BLE001 (shown in the panel)
                entry["error"] = str(exc) or exc.__class__.__name__
            finally:
                entry["done"] = True
        threading.Thread(target=work, daemon=True).start()
        return {"job": job, "path": path, "toZotero": len(to_add), "toPaperpile": len(d["to_paperpile"])}

    def citations_refresh(self) -> dict:
        """References ▸ Sources ▸ Update Now: the BibTeX link downloaded again, now."""
        return self.citations.refresh()

    def citations_search(self, query: str) -> list:
        return self.citations.search(query)

    def citations_status(self) -> dict:
        if getattr(self, "_selftest_slow_libraries", 0):   # (the self-test: libraries slow to answer, selftest_slow_libraries)
            time.sleep(self._selftest_slow_libraries)
        return self.citations.status()

    def add_bib_file(self) -> dict:
        path = self._dialog_open(("BibTeX files (*.bib)",))
        if path:
            files = [p for p in self.prefs_get().get("bib_files", []) if p != path] + [path]
            self.prefs_set({"bib_files": files})
        return self.citations.status()

    # Journals of your own (myjournals.py; Layout ▸ Journal ▸ My Journals…): one list with mosaic's,
    # each with prose's own part (page, reference style, sections, limits, LaTeX)
    def _my_journals_now(self, **more) -> dict:
        from .. import myjournals
        from ..journalcreate import summary
        mine = [{**e, "key": myjournals.key_of(e), "manuscript": myjournals.manuscript_of(e),
                 "layout": summary(((myjournals.journal_of(e).get("word") or {}).get("layout")))}   # (the Word layout measured)
                for e in myjournals.entries()]
        return {"mine": mine, "journals": journals.refresh_user(), **more}

    def my_journals(self) -> dict:
        try:
            return self._my_journals_now()
        except ValueError:   # (one whose part prose can't read: listed by the others' rules)
            from .. import myjournals
            return {"mine": [{**e, "key": myjournals.key_of(e), "manuscript": myjournals.clean_manuscript(None)}
                             for e in myjournals.entries()], "journals": journals.refresh_user()}

    def my_journal_save(self, entry: dict, csl_file: str | None = None, latex_source: str | None = None, again: bool = False) -> dict:
        """Keep a journal of your own (ValueError says what's wrong with it). With its publisher's
        LaTeX files, a sample is set in them straight away: "tried" says how that went."""
        from .. import myjournals
        got = myjournals.save(entry, csl_file or None, latex_source or None, bool(again))
        return self._my_journals_now(key=got["key"], tried=got["tried"], notes=got["notes"])

    def my_journal_delete(self, ident: str) -> dict:
        from .. import myjournals
        myjournals.delete(ident)
        return self._my_journals_now()

    def my_journal_choose(self, what: str) -> str | None:
        """A file for the form: the journal's reference style ("csl"), or its publisher's LaTeX
        package or class ("latex")."""
        types = {"csl": ("Reference style (*.csl)",), "latex": ("LaTeX package or class (*.zip;*.cls)", "All files (*.*)")}[what]
        return self._dialog_open(types)

    # Making one easily (journalcreate.py): from its reference style, from its author guidelines, and
    # its Word layout measured from the publisher's class
    def journal_styles_find(self, query: str) -> list:
        from .. import journalcreate
        return journalcreate.find_styles(query)

    def journal_style_start(self, name: str) -> dict:
        from .. import journalcreate
        return journalcreate.start_from_style(name)

    def journal_draft(self, ident: str) -> dict:
        from .. import journalcreate
        return journalcreate.journal_draft(ident)

    def journal_guidelines_choose(self) -> str | None:
        """A guidelines page or PDF saved from the browser."""
        return self._dialog_open(("Saved page or PDF (*.html;*.htm;*.pdf;*.txt;*.webarchive)", "All files (*.*)"))

    def journal_guidelines_read(self, source: str) -> dict:
        """The guidelines read by prose's rules (a web address is read now, as the person asked)."""
        from .. import journalcreate
        return journalcreate.read_guidelines(source)

    def journal_guidelines_apply(self, draft: dict | None, accepted: list, source: str = "") -> dict:
        from .. import journalcreate
        return journalcreate.apply_guidelines(draft, accepted, source)

    def my_journal_measure_check(self, ident: str) -> dict:
        from .. import journalcreate
        return journalcreate.can_measure(ident)

    def my_journal_measure_start(self, ident: str) -> dict:
        """Measure a journal of your own's Word layout from its publisher's class, in the background:
        export_status follows it, export_cancel stops it; its result {"name", "class", "summary"}."""
        from .. import journalcreate
        return self._background(lambda progress: journalcreate.measure_layout(ident, progress))

    def my_journal_export(self, ident: str, name: str) -> str | None:
        """A journal as one file to pass on (its publisher's LaTeX files stay out)."""
        from .. import myjournals
        path = self._dialog_save(f"{name}.prosejournal", ("prose journal (*.prosejournal)",))
        if not path:
            return None
        return myjournals.export(ident, path if path.endswith(".prosejournal") else path + ".prosejournal")

    def my_journal_import(self) -> dict | None:
        from .. import myjournals
        path = self._dialog_open(("prose journal (*.prosejournal)", "All files (*.*)"))
        if not path:
            return None
        got = myjournals.import_(path)
        return self._my_journals_now(key=got["key"], notes=got["notes"])

    # The library of shared journals (journallibrary.py): a GitHub repository, a folder or a web address
    def _library(self) -> str:
        from .. import journallibrary
        return str(self.prefs_get().get("journal_library") or journallibrary.DEFAULT)

    def journal_library(self) -> dict:
        """{"source", "where", "journals": [...]}; "error" in place of the journals when it can't be read."""
        from .. import journallibrary
        source = self._library()
        try:
            return {"source": source, "where": journallibrary.describe(source), "journals": journallibrary.listing(source)}
        except ValueError as exc:
            return {"source": source, "where": source, "journals": [], "error": str(exc)}

    def journal_library_add(self, ident: str) -> dict:
        from .. import journallibrary
        got = journallibrary.add(self._library(), ident)
        return self._my_journals_now(key=got["key"], notes=got["notes"])

    def journal_library_share(self, ident: str) -> dict:
        from .. import journallibrary
        return journallibrary.share(self._library(), ident)

    def journal_library_set(self, source: str | None = None, choose: bool = False) -> dict:
        """The library changed: to what's typed (github:owner/repository, a folder, an https
        address; empty: prose's own), or to a folder chosen in the folder box."""
        import webview

        from .. import journallibrary
        if choose:
            res = self.window.create_file_dialog(webview.FileDialog.FOLDER)
            if not res:
                return self.journal_library()
            source = res[0]
        source = (source or "").strip()
        if source:
            journallibrary.kind_of(source)   # (says what's wrong with it)
        self.prefs_set({"journal_library": source or None})
        return self.journal_library()

    # Find a Journal… (journallibrary.find): built-in journals, your own and the library's; a
    # library journal fetched the first time it's chosen, from the cache prose and mosaic share after
    def _library_offline(self) -> bool:
        """A scratch prose (PROSE_HOME: tests, the self-test) never reads a GitHub library: only a
        folder or web address set for it."""
        from .. import journallibrary
        return journallibrary.closed(self._library())

    def _library_read(self, force: bool = False) -> dict:
        from .. import journallibrary
        if self._library_offline():
            return {"read": False, "offline": True, "message": "", "updated": []}
        return journallibrary.refresh(self._library(), force=force)

    def find_journals(self, query: str = "", refresh: bool = False) -> dict:
        """{"results": [...] (journallibrary.find), "offline": the library couldn't be read just now,
        "where": the library, in words}."""
        from .. import journallibrary
        source = self._library()
        read = {"offline": False}
        if refresh:
            try:
                read = self._library_read()
            except ValueError as exc:
                read = {"offline": True, "message": str(exc)}
        return {"results": journallibrary.find(source, str(query or "")), "offline": bool(read.get("offline")),
                "where": journallibrary.describe(source)}

    def use_library_journal(self, ident: str, version: str | None = None) -> dict:
        """A journal from the library made ready to use (fetched the first time): {"key", "name",
        "version", "update", "badge", "notes", "journals": every journal, for the lists}. A sentence
        (ValueError) when it can't be had: offline the first time, or the library refused it."""
        from .. import journallibrary
        got = journallibrary.use(self._library(), str(ident), version or None)
        return {**got, "journals": journals.public()}

    def journals_get_start(self, idents: list | None = None) -> dict:
        """Journals fetched from the library in the background (idents; None: every one that isn't on
        this computer): export_status follows it, export_cancel stops it (what has come stays). Its
        result: journallibrary.get's, with "journals" and "away" as they are now."""
        from .. import journallibrary

        def work(progress):
            got = journallibrary.get(self._library(), None if idents is None else [str(i) for i in idents], progress)
            return {**got, **journals.lists()}
        return self._background(work)

    def journals_now(self) -> dict:
        """{"journals", "away"} as they are now (after a stopped download, or one in another window)."""
        return journals.lists(refresh=True)

    def document_journal(self, ident: str, version: str | None = None) -> dict:
        """A document set for a journal this computer doesn't list yet, as it opens: fetched from the
        library when it can be ({"key", "version", "update", "journals"}), else {"key": None,
        "missing": a sentence for the bar}."""
        from .. import journallibrary
        try:
            got = journallibrary.resolve_document(self._library(), str(ident), version or None,
                                                  online=not self._library_offline())
        except ValueError as exc:
            return {"key": None, "missing": str(exc)}
        now = journals.lists()
        return {**got, "journals": now["journals"] if got["key"] else None, "away": now["away"]}

    def my_journal_folder(self, ident: str) -> bool:
        """A journal's folder shown (its wrapper, journal.latex, is a text file you may edit)."""
        from .. import myjournals
        d = myjournals.folder(ident)
        wrap = os.path.join(d, "journal.latex")
        self.reveal(wrap if os.path.isfile(wrap) else d)
        return True

    # The publisher's LaTeX files a journal's template needs, which prose doesn't include
    # (templatefiles.py): got the first time a LaTeX export needs them, and kept on this computer
    def template_files(self, key: str) -> dict:
        from .. import templatefiles
        return templatefiles.status(key)

    def template_files_download(self, key: str) -> dict:
        """From the publisher's own site (where it lets programs download)."""
        from .. import templatefiles
        return templatefiles.download(key)

    def template_files_choose(self, key: str) -> dict | None:
        """From the publisher's package the person downloaded: a .zip, or one of the files."""
        from .. import templatefiles
        path = self._dialog_open(("Publisher's package or file (*.zip;*.cls;*.bst;*.sty)", "All files (*.*)"))
        return templatefiles.install_from(key, path) if path else None

    # 6. Exports
    def _export_path(self, kind: str, name: str, path: str | None) -> str | None:
        """Where an export goes: asked with the save box, unless given."""
        ext, label = {"pdf": (".pdf", "PDF (*.pdf)"), "docx": (".docx", "Word document (*.docx)"),
                      "latex": (".zip", "LaTeX package (*.zip)")}[kind]
        suffix = " (LaTeX)" if kind == "latex" else ""
        path = path or self._dialog_save(f"{name or 'Untitled'}{suffix}{ext}", (label,))
        if not path:
            return None
        return path if path.endswith(ext) else path + ext

    def _export_now(self, doc_id: str, kind: str, pandoc: dict, settings: dict, references: list, path: str,
                    progress=None, supplement: dict | None = None, stamp: str | None = None) -> dict:
        """An export, made in a private folder (exporting.Staging): the file, its version stamp (a
        Word file) and its Supplementary Information (beside it, or in the LaTeX zip), each put in
        place only when all of it is finished, so nothing half-made or temporary shows beside it
        and Cancel or a failure leaves nothing there."""
        ws = self.workspace(doc_id)
        progress = progress or exporting.Progress()
        what = {"pdf": "PDF", "docx": "Word file", "latex": "LaTeX package"}[kind]
        info: dict = {}
        exporting.sweep_export_leftovers(os.path.dirname(os.path.abspath(path)))
        with exporting.Staging(ws) as stage:
            work = stage.path(path)
            main = progress.within(0.0, 0.75 if supplement else 0.97)
            if kind == "pdf":
                info = exporting.export_pdf(ws, pandoc, settings, references, work, progress=main) or {}
            elif kind == "docx":
                exporting.export_docx(ws, pandoc, settings, references, work, progress=main)
                if stamp:   # (the version it was made from: Review ▸ Combine compares with it)
                    exporting.word_stamp(work, stamp)
            else:
                info = exporting.export_latex(ws, pandoc, settings, references, work, progress=main)
            supp = None
            if supplement:   # (the Supplementary Information: a file of its own beside it, or in the LaTeX zip)
                supp = exporting.export_supplement(ws, kind, supplement, settings, references, work, progress.within(0.75, 0.97))
                if kind == "docx" and stamp:   # (co-authors edit it too: stamped the same, as that part)
                    exporting.word_stamp(supp, stamp, "supplement")
            progress.begin(f"Saving the {what}", 0.97, 1.0)
            if getattr(self, "_selftest_hold", 0):   # (the self-test: an export that takes a while to finish)
                end = time.monotonic() + self._selftest_hold
                while time.monotonic() < end:
                    progress.check()
                    time.sleep(0.05)
            progress.check()
            exporting.place(work, path)
            if supp and supp != work:
                final = os.path.join(os.path.dirname(path), os.path.basename(supp))
                exporting.place(supp, final)
                info["supplement"] = final
            elif supp:
                info["supplement"] = path
        progress.part(1)
        return {"path": path, **info}

    def export(self, doc_id: str, kind: str, pandoc: dict, settings: dict, references: list, name: str,
               path: str | None = None) -> dict | None:
        """An export in one call (no panel): asks where, exports, returns {"path", ...}."""
        path = self._export_path(kind, name, path)
        return self._export_now(doc_id, kind, pandoc, settings, references, path) if path else None

    # Exports with the panel: where to (the save box) first, then the export runs in the background
    # while the panel asks how far it has got (export_status) and can stop it (export_cancel)
    def export_start(self, doc_id: str, kind: str, pandoc: dict, settings: dict, references: list, name: str,
                     path: str | None = None, supplement: dict | None = None, stamp: str | None = None) -> dict | None:
        path = self._export_path(kind, name, path)
        if not path:
            return None
        job = uuid.uuid4().hex[:12]
        entry = {"progress": exporting.Progress(), "done": False, "result": None, "error": None, "cancelled": False}
        self.jobs[job] = entry

        def work():
            # (made privately and put in place whole, the stamp in it: stopped part-way, nothing is
            # left beside it; "done" only once it's there: _export_now)
            try:
                entry["result"] = self._export_now(doc_id, kind, pandoc, settings, references, path, entry["progress"],
                                                   supplement, stamp if kind == "docx" else None)
            except exporting.Cancelled:
                entry["cancelled"] = True
            except Exception as exc:   # noqa: BLE001 (shown in the panel)
                entry["error"] = str(exc) or exc.__class__.__name__
            finally:
                entry["done"] = True
        threading.Thread(target=work, daemon=True).start()
        return {"job": job, "path": path}

    def package_inventory(self, variants: dict) -> dict:
        """What the Submission Package's file names depend on in the document's versions (its figures'
        file types, the supplement's figures): exporting.package_inventory, asked once by its dialog."""
        return exporting.package_inventory(variants)

    def package_preview(self, plan: dict, inventory: dict) -> list:
        """The Submission Package's files, named as it would make them (exporting.package_manifest):
        the dialog's list, [{"name", "what", "group"}]."""
        return exporting.package_preview(plan, inventory)

    def submission_package_start(self, doc_id: str, variants: dict, settings: dict, references: list, name: str,
                                 doc_path: str | None, plan: dict, folder: str | None = None) -> dict | None:
        """The Submission Package (exporting.submission_package) in the background, as an export is:
        a folder "<name> – <Journal> submission (first submission)" beside the document (asked where
        when it hasn't been saved), numbered rather than writing over one already there."""
        stage = "first submission" if plan.get("stage") == "first" else "revision"
        base = f"{name or 'Untitled'} – {plan.get('journal', 'Journal')} submission ({stage})"
        if not folder:
            if doc_path:
                parent = os.path.dirname(doc_path)
            else:
                chosen = self._dialog_save(base, ("Folder",))
                if not chosen:
                    return None
                parent, base = os.path.dirname(chosen), os.path.basename(chosen)
            folder = os.path.join(parent, base)
            k = 2
            while os.path.exists(folder):
                folder = os.path.join(parent, f"{base} {k}")
                k += 1
        job = uuid.uuid4().hex[:12]
        entry = {"progress": exporting.Progress(), "done": False, "result": None, "error": None, "cancelled": False}
        self.jobs[job] = entry
        ws = self.workspace(doc_id)

        def work():
            try:
                entry["result"] = exporting.submission_package(ws, variants, settings, references, folder, plan, entry["progress"])
            except exporting.Cancelled:
                entry["cancelled"] = True
            except Exception as exc:   # noqa: BLE001 (shown in the panel)
                entry["error"] = str(exc) or exc.__class__.__name__
            finally:
                entry["done"] = True
        threading.Thread(target=work, daemon=True).start()
        return {"job": job, "path": folder}

    def export_status(self, job: str) -> dict:
        """How far an export has got: {"done", "fraction", "step"}, and once done "result",
        "error" or "cancelled"."""
        entry = self.jobs.get(job)
        if entry is None:
            return {"done": True, "error": "That export isn't running any more."}
        p = entry["progress"]
        done = entry["done"]
        if done:
            self.jobs.pop(job, None)
        # (100% only once it's finished and in place: until then the bar stops short of the end)
        return {"done": done, "fraction": round(1.0 if done and entry["result"] else min(0.99, p.shown()), 4), "step": p.step,
                "result": entry["result"], "error": entry["error"], "cancelled": entry["cancelled"]}

    def export_cancel(self, job: str) -> bool:
        entry = self.jobs.get(job)
        if entry is not None:
            entry["progress"].cancel()
        return True

    # 7. The self-test's helpers (PROSE_SMOKE=1): a scratch folder, a figure and a Word file
    def selftest_view_moved(self, saved: dict) -> dict:
        """The view prefs saved as `saved` would open as (nothing read or written)"""
        view = json.loads(json.dumps(DEFAULT_PREFS["view"]))
        view.update(saved)
        return _view_moved(view, saved)

    def selftest_mac_writing(self) -> dict:
        """The Mac's own writing help in the calling window now: {"proofreading": bool, WebKit's
        typing settings: bool}; {} off the Mac (macwriting.py)."""
        if sys.platform != "darwin" or self.window is None:
            return {}
        from . import macwriting
        return macwriting.state(self.window)

    def selftest_refaudit_setup(self) -> dict:
        """The citation audit's self-test (editor/src/selftest.js, "citation audit: …"): made-up papers,
        one with a wrong volume and pages, one right but for a short journal name its registry record
        doesn't give (a person confirms it), one report no registry knows, and their registry records as
        recorded answers (archivelink.LOOKUP_STANDIN: never the network). {"records"}"""
        from .. import archivelink as al
        from .._labapp.references import lookup
        au = lambda f, g: {"family": f, "given": g}   # noqa: E731

        def crossref(doi, title, authors, volume, page, year, short=True):
            return {"json": {"message": {"type": "journal-article", "DOI": doi, "title": [title], "author": authors,
                                         "container-title": ["Journal of Imaginary Botany"], **({"short-container-title": ["J. Imag. Bot."]} if short else {}),
                                         "volume": volume, "issue": "3", "page": page, "issued": {"date-parts": [[year, 5, 1]]},
                                         "published-print": {"date-parts": [[year, 5, 1]]}}}}
        quill = {"id": "Quill2021", "type": "article-journal", "title": "Branching in an imaginary orchard",
                 "author": [au("Quill", "Amara"), au("Ferrow", "Bastian")], "container-title": "Journal of Imaginary Botany",
                 "container-title-short": "J. Imag. Bot.", "volume": "21", "issue": "3", "page": "110-119",
                 "issued": {"date-parts": [[2021]]}, "DOI": "10.5555/selftest.quill"}
        alder = {"id": "Alder2020", "type": "article-journal", "title": "Leaves of an imaginary alder",
                 "author": [au("Alder", "Ines")], "container-title": "Journal of Imaginary Botany", "container-title-short": "J. Imag. Bot.",
                 "volume": "11", "issue": "3", "page": "5-9", "issued": {"date-parts": [[2020]]}, "DOI": "10.5555/selftest.alder"}
        board = {"id": "Board2018", "type": "report", "title": "Notes for growers on imaginary blight",
                 "author": [{"literal": "Imaginary Growers Board"}], "issued": {"date-parts": [[2018]]},
                 "publisher": "Imaginary Growers Board", "URL": "https://example.org/blight-notes.pdf"}
        al.LOOKUP_STANDIN = {**(al.LOOKUP_STANDIN or {}),
                             f"{lookup.CROSSREF}/works/{quill['DOI']}": crossref(quill["DOI"], quill["title"], quill["author"], "12", "101-109", 2021),
                             f"{lookup.CROSSREF}/works/{alder['DOI']}": crossref(alder["DOI"], alder["title"], alder["author"], "11", "5-9", 2020, short=False),
                             # (a DOI Crossref refuses to answer for, "too many requests": the refused-pass step)
                             f"{lookup.CROSSREF}/works/10.5555/selftest.refused": {"status": 429}}
        return {"records": [quill, alder, board]}

    def selftest_dir(self) -> str:
        from ..constants import CACHE_DIR
        path = os.path.join(CACHE_DIR, f"selftest-{os.getpid()}")
        os.makedirs(path, exist_ok=True)
        return path

    def selftest_agent(self, edits: bool = False, name: str = "myagent") -> dict:
        """A stand-in agent program for the AI agents pane's self-check, in the scratch folder, as its
        custom command: labapp's fake agent (tests/data/fake_agent.py, run as "myagent": it says the
        message back in capitals), or (edits) one that changes the open document's file, named at the
        top of the message, as an agent editing it would (a part added that prose doesn't read: the text stays). No real
        agent is ever run. name: the stand-in's name ("codex": it speaks as Codex, for a path given to
        Codex in Settings). {"command", "path", "imported"}: imported, whether any agent code is imported yet."""
        folder = self.selftest_dir()
        shebang = f"#!{sys.executable}\n"
        if edits:
            path = os.path.join(folder, "editagent")
            body = ("import os, re, sys, time, zipfile\ntext = sys.stdin.read()\n"
                    "m = re.search(r'the open document is (.+?\\.(?:pwf|prose))\\.', text)\n"
                    "if m and os.path.isfile(m.group(1)):\n    t = time.time() + 5\n"
                    "    with zipfile.ZipFile(m.group(1), 'a') as z:\n        z.writestr(f'agent-{time.time_ns()}.txt', 'changed')\n"
                    "    os.utime(m.group(1), (t, t))\n"
                    "    print('CHANGED ' + os.path.basename(m.group(1)))\nelse:\n    print('NO DOCUMENT')\n")
        else:
            path = os.path.join(folder, name if name in ("myagent", "claude", "codex", "gemini") else "myagent")
            src = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "tests", "data", "fake_agent.py")
            with open(src, encoding="utf-8") as fh:
                body = fh.read()
        if os.name == "nt":
            # (Windows runs no #! script: the stand-in as name.py and a name.cmd that runs it with this
            # Python, as npm's launchers for Codex and Gemini CLI are; the command line as Windows
            # quotes one, which labapp splits Windows' way. The extensionless copy failed to start)
            with open(path + ".py", "w", encoding="utf-8") as fh:
                fh.write(body)
            with open(path + ".cmd", "w", encoding="utf-8", newline="\r\n") as fh:
                fh.write(f'@"{sys.executable}" "{path}.py" %*\n')
            path += ".cmd"
            return {"command": subprocess.list2cmdline([path]), "path": path, "imported": self.selftest_agents_imported()}
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(shebang + body)
        os.chmod(path, 0o755)
        import shlex
        return {"command": shlex.quote(path), "path": path, "imported": self.selftest_agents_imported()}

    def selftest_agents_imported(self) -> bool:
        """Whether any of the AI agents' code is imported (on, from the page's first look at the start;
        switched off, none)."""
        return any(m.endswith("_labapp.agents") or "_labapp.agents." in m for m in sys.modules)

    def selftest_guidelines_page(self, html: str) -> str:
        """An author-guidelines page (its HTML) saved in the scratch folder, as one saved from a browser."""
        path = os.path.join(self.selftest_dir(), "guidelines.html")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(f"<html><body>{html}</body></html>")
        return path

    def selftest_import_journal(self, text: str) -> dict:
        """A journal file (its text) saved in the scratch folder and imported, as My Journals ▸
        Import… does with the file chosen."""
        from .. import myjournals
        path = os.path.join(self.selftest_dir(), "selftest.prosejournal")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(text)
        got = myjournals.import_(path)
        return self._my_journals_now(key=got["key"], notes=got["notes"])

    def selftest_journal_library(self, on: bool = True) -> dict:
        """A journal library in the scratch folder (Tree Genetics & Genomes, Community), set as the
        library (on), or the library setting put back (off). {"source"}"""
        from .._labapp import fakelibrary
        if not os.environ.get("PROSE_HOME"):
            raise PermissionError("only in a scratch prose (PROSE_HOME)")
        if not on:   # (the setting back, and what it fetched gone from the scratch cache)
            from .. import journallibrary
            self.prefs_set({"journal_library": None})
            cache = journallibrary.cache() or ""
            folder = os.path.join(cache, "journals")
            for name in os.listdir(folder) if os.path.isdir(folder) else []:
                if name.startswith("tree_genetics_genomes@"):
                    os.remove(os.path.join(folder, name))
                    shutil.rmtree(journallibrary.folder("tree_genetics_genomes", name.split("@")[1][:-5]), ignore_errors=True)
            if os.path.isfile(os.path.join(cache, "index.json")):
                os.remove(os.path.join(cache, "index.json"))
            return {"source": None, "journals": journals.refresh_user()}
        folder = os.path.join(self.selftest_dir(), "journal-library")
        shutil.rmtree(folder, ignore_errors=True)   # (the self-test's own scratch folder)
        fakelibrary.make(folder)
        self.prefs_set({"journal_library": folder})
        return {"source": folder}

    def selftest_small_core(self, on: bool = True) -> dict:
        """prose as its download is (on): only the starter set's journals on this computer, and a library
        in the scratch folder holding Genetics; or as it was (off). {"journals", "away"}"""
        from .. import journallibrary
        from .._labapp import fakelibrary, journalfile
        if not os.environ.get("PROSE_HOME"):
            raise PermissionError("only in a scratch prose (PROSE_HOME)")
        cached = os.path.join(journallibrary.cache() or "", "journals")
        for name in os.listdir(cached) if os.path.isdir(cached) else []:
            if name.startswith("genetics@"):
                os.remove(os.path.join(cached, name))
        folder = os.path.join(self.selftest_dir(), "small-core-library")
        shutil.rmtree(folder, ignore_errors=True)   # (the self-test's own scratch folder)
        if on:
            with open(os.path.join(journalfile.BUILTIN_DIR, "genetics.json"), encoding="utf-8") as fh:
                fakelibrary.make(folder, [json.load(fh)])
            os.environ["LABAPP_CORE_ONLY"] = "1"
        else:
            os.environ.pop("LABAPP_CORE_ONLY", None)
        self.prefs_set({"journal_library": folder if on else None})
        return self.journals_now()

    def selftest_click(self, x: float, y: float, command: bool = False, clicks: int = 1,
                       to_x: float | None = None, to_y: float | None = None, shift: bool = False, held: bool = False,
                       series: bool = False) -> dict:
        """The self-test's real click (on a Mac): a press and release at (x, y), CSS pixels from the
        window's page's top left, handed to WebKit as AppKit hands it a click, so WebKit's own
        handling runs (its selection, then the page's mousedown, mouseup and click), not events made
        in JavaScript. command: ⌘ held; shift: ⇧ held; clicks: the click's count (2: a double-click's
        second click). With to_x, to_y: a drag, pressed at (x, y) and moved in steps to (to_x, to_y)
        before the release. held: ⌘ already down (selftest_keys), not pressed for this click. series: a
        double- or triple-click as a hand makes it, each of its clicks (counted 1, 2, 3) one after the
        other at once, not one call apart (on a busy Mac, calls can come further apart than a
        double-click's time, and the page counts them apart). Nothing reaches the screen's pointer or
        other apps."""
        if sys.platform != "darwin":
            raise RuntimeError("a real click is made on a Mac only")
        import AppKit
        from webview.platforms.cocoa import BrowserView

        from .._labapp.mac import on_main
        inst = BrowserView.instances[self.window.uid]

        def go():
            wv = inst.webview
            h = wv.frame().size.height
            at = lambda cx, cy: wv.convertPoint_toView_(AppKit.NSMakePoint(cx, cy if wv.isFlipped() else h - cy), None)   # noqa: E731
            p = at(x, y)
            flags = (AppKit.NSEventModifierFlagCommand if command else 0) | (AppKit.NSEventModifierFlagShift if shift else 0)
            down, up, drag = AppKit.NSEventTypeLeftMouseDown, AppKit.NSEventTypeLeftMouseUp, AppKit.NSEventTypeLeftMouseDragged
            steps = [(down, p)]
            if to_x is not None and to_y is not None:
                steps += [(drag, at(x + (to_x - x) * i / 8, y + (to_y - y) * i / 8)) for i in range(1, 9)]
                steps.append((up, at(to_x, to_y)))
            else:
                steps.append((up, p))
            counts = [int(clicks)] * len(steps)
            if series and int(clicks) > 1 and to_x is None:
                steps = [st for _ in range(int(clicks)) for st in ((down, p), (up, p))]
                counts = [k // 2 + 1 for k in range(len(steps))]
            # (⌘ pressed before the click and let go after it, as a person does: the page sees it go down)
            if command and not held:
                self._selftest_flags(wv, inst, AppKit.NSEventModifierFlagCommand)
            for (kind, where), count in zip(steps, counts):
                ev = AppKit.NSEvent.mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure_(
                    kind, where, flags, AppKit.NSProcessInfo.processInfo().systemUptime(), inst.window.windowNumber(), None, 0, count,
                    0.0 if kind == up else 1.0)
                {down: wv.mouseDown_, up: wv.mouseUp_, drag: wv.mouseDragged_}[kind](ev)
            if command and not held:
                self._selftest_flags(wv, inst, 0)
            self._selftest_pointer_away(wv, inst)
            return {"x": p.x, "y": p.y}
        return on_main(go)

    @staticmethod
    def _selftest_pointer_away(wv, inst) -> None:
        """After a self-test click, WebKit's idea of the pointer taken off the page, as no real pointer
        is there (on the main thread). WebKit keeps the last click's spot as the pointer's, and
        whenever the page changes under it, it tells what is there now that the pointer came over
        it: a context menu later opened over that spot took it for the pointer moving onto another
        item and shut its Synonyms submenu. A move to a spot off the page and the pointer leaving,
        through WebKit's own testing calls (a window that isn't in front ignores real moves)."""
        import AppKit
        away = wv.convertPoint_toView_(AppKit.NSMakePoint(-10000, -10000), None)
        now = AppKit.NSProcessInfo.processInfo().systemUptime()
        try:
            wv._simulateMouseMove_(AppKit.NSEvent.mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure_(
                AppKit.NSEventTypeMouseMoved, away, 0, now, inst.window.windowNumber(), None, 0, 0, 0.0))
            wv._simulateMouseExit_(AppKit.NSEvent.enterExitEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_trackingNumber_userData_(
                AppKit.NSEventTypeMouseExited, away, 0, now, inst.window.windowNumber(), None, 0, 0, None))
        except AttributeError:   # (a WebKit without them: the pointer stays where the click was)
            pass

    @staticmethod
    def _selftest_flags(wv, inst, flags: int) -> None:
        """The modifier keys held changing (⌘ pressed or let go), as AppKit tells a view."""
        import AppKit
        ev = AppKit.NSEvent.keyEventWithType_location_modifierFlags_timestamp_windowNumber_context_characters_charactersIgnoringModifiers_isARepeat_keyCode_(
            AppKit.NSEventTypeFlagsChanged, AppKit.NSMakePoint(0, 0), flags, AppKit.NSProcessInfo.processInfo().systemUptime(),
            inst.window.windowNumber(), None, "", "", False, 55)
        wv.flagsChanged_(ev)

    def selftest_keys(self, steps: list) -> bool:
        """The self-test's real keys (on a Mac), handed to WebKit as AppKit hands them: each step
        ["cmd", true/false] presses or lets go of ⌘ (["shift", …] of ⇧); ["key", name] presses and
        lets go of a key ("left", "right", "up", "down", "backspace", "delete" (forward), "return" or
        one character) with ⌘ (⇧) if it's held, a ⌘ key going first to the web view as a key equivalent (⌘C: the page's keydown,
        then the copy)."""
        if sys.platform != "darwin":
            raise RuntimeError("real keys are made on a Mac only")
        import AppKit
        from webview.platforms.cocoa import BrowserView

        from .._labapp.mac import on_main
        inst = BrowserView.instances[self._windows.get(self._caller_win() or "", self.window).uid]   # (the window that asks: two write at once in selftest-live.js)
        named = {"left": ("\uf702", 123), "right": ("\uf703", 124), "up": ("\uf700", 126), "down": ("\uf701", 125),
                 "backspace": ("\x7f", 51), "delete": ("\uf728", 117), "return": ("\r", 36)}
        arrows = AppKit.NSEventModifierFlagFunction | AppKit.NSEventModifierFlagNumericPad

        def go():
            wv, held, cmd = inst.webview, 0, AppKit.NSEventModifierFlagCommand
            for step in steps:
                if step[0] in ("cmd", "shift"):
                    bit = cmd if step[0] == "cmd" else AppKit.NSEventModifierFlagShift
                    held = held | bit if step[1] else held & ~bit
                    self._selftest_flags(wv, inst, held)
                    continue
                chars, code = named.get(step[1], (step[1], 0))
                flags = held | (arrows if step[1] in ("left", "right", "up", "down") else 0)
                for kind in (AppKit.NSEventTypeKeyDown, AppKit.NSEventTypeKeyUp):
                    ev = AppKit.NSEvent.keyEventWithType_location_modifierFlags_timestamp_windowNumber_context_characters_charactersIgnoringModifiers_isARepeat_keyCode_(
                        kind, AppKit.NSMakePoint(0, 0), flags, AppKit.NSProcessInfo.processInfo().systemUptime(), inst.window.windowNumber(),
                        None, chars, chars, False, code)
                    if kind == AppKit.NSEventTypeKeyDown and held & cmd:
                        wv.performKeyEquivalent_(ev)
                    elif kind == AppKit.NSEventTypeKeyDown:
                        wv.keyDown_(ev)
                    elif not held & cmd:   # (AppKit sends no key-up for a key typed with ⌘ held)
                        wv.keyUp_(ev)
            return True
        return on_main(go)

    def selftest_edit(self, action: str) -> bool:
        """The self-test's Edit ▸ Copy, Cut or Paste, as the menu sends it: to the window's web view,
        so WebKit's own copy (and its clipboard events) runs (on a Mac)."""
        if sys.platform != "darwin" or action not in ("copy", "cut", "paste"):
            raise RuntimeError("Edit ▸ Copy, Cut and Paste are sent this way on a Mac only")
        from webview.platforms.cocoa import BrowserView

        from .._labapp.mac import on_main
        inst = BrowserView.instances[self.window.uid]
        on_main(lambda: getattr(inst.webview, f"{action}_")(None))
        return True

    def selftest_clipboard(self, op: str):
        """The self-test's look at the Mac's clipboard: "save" keeps what's on it, "restore" puts that
        back (the self-test copies for real: whatever was copied before stays), "read" gives its
        types, HTML and plain text."""
        if sys.platform != "darwin":
            raise RuntimeError("the Mac's clipboard only")
        import AppKit

        from .._labapp.mac import on_main

        def go():
            pb = AppKit.NSPasteboard.generalPasteboard()
            if op == "save":
                self._clip_saved = [{str(t): it.dataForType_(t) for t in it.types()} for it in pb.pasteboardItems() or []]
                return True
            if op == "restore":
                saved = getattr(self, "_clip_saved", None)
                if saved is None:
                    return False
                pb.clearContents()
                items = []
                for d in saved:
                    it = AppKit.NSPasteboardItem.alloc().init()
                    for t, v in d.items():
                        if v is not None:
                            it.setData_forType_(v, t)
                    items.append(it)
                if items:
                    pb.writeObjects_(items)
                self._clip_saved = None
                return True
            data = pb.dataForType_("public.html")
            return {"types": [str(t) for t in pb.types() or []], "html": bytes(data).decode("utf-8", "replace") if data is not None else None,
                    "text": pb.stringForType_("public.utf8-plain-text")}
        return on_main(go)

    def selftest_figure(self, doc_id: str, space: bool = False, drawing_mm: float = 50) -> dict:
        """A 120 x 80 mm figure; with space, its drawing fills only the top drawing_mm (50 mm).
        Called again with another height, it is the same file re-exported."""
        import typst
        folder = self.selftest_dir()
        src = os.path.join(folder, "figure.typ")
        drawing = f"#rect(width: 100%, height: {float(drawing_mm)}mm, fill: luma(225))[Drawing]" if space else \
            "#rect(width: 100%, height: 100%, fill: luma(225))[#align(center + horizon)[Self-test figure]]"
        with open(src, "w") as fh:
            fh.write(f'#set page(width: 120mm, height: 80mm, margin: 0pt)\n{drawing}')
        pdf = os.path.join(folder, "figure-space.pdf" if space else "figure.pdf")
        with open(pdf, "wb") as fh:
            fh.write(typst.compile(src, format="pdf"))
        return self.workspace(doc_id).add_figure(pdf)

    def selftest_page_lines(self, doc_id: str, rev: int, index: int) -> dict:
        """For the self-test: what's printed on a page of the pages' render `rev` (render.page_lines and
        the figures' boxes), as shares of the page's width and height, to click on: {"lines": [{"text",
        "col", "across", "x", "right" (its edges, in points), "fx", "fy"}] (the text's, in reading order), "boxes": [{"id", "fx", "fy"}]} (each at its middle)."""
        from .. import pdf as _pdf
        from ..render import page_lines
        pm = self.workspace(doc_id).renderer.maps.get(rev)
        if pm is None:
            return {"lines": [], "boxes": []}
        w, h = pm["sizes"][index]
        boxes = [b for b in pm["boxes"] if b["page"] == index + 1]
        chars = _pdf.chars(pm["pdf"], index + 1)
        lines = page_lines(chars, pm["half"], boxes)
        top, bottom, left = pm["margins"][:3]
        lines = [ln for ln in lines if ln["bottom"] > top and ln["top"] < h - bottom]   # (not the running head or page number)
        # (across: a line printed across the page's middle, one column there, halved by page_lines)
        mid = pm["half"]
        across = lambda ln: bool(mid) and any(abs(c[4] - mid) < 3 and ln["top"] <= c[5] <= ln["bottom"] and c[0].strip() for c in chars)   # noqa: E731
        return {"lines": [{"text": ln["text"], "col": ln["col"], "across": across(ln), "x": ln["left"], "right": ln["right"], "fx": ((pm["half"] or 0) + 20 if ln["col"] else left + 20) / w,
                           "fy": (ln["top"] + ln["bottom"]) / 2 / h} for ln in lines],
                "boxes": [{"id": b["id"], "fx": (b["x"] + 30) / w, "fy": (b["top"] + b["bottom"]) / 2 / h} for b in boxes],
                "textRight": w - pm["margins"][3]}

    def selftest_unreadable_figure(self, doc_id: str) -> str:
        """For the self-test: a figure file in the document that isn't a readable PDF (a damaged
        download); its asset name."""
        ws = self.workspace(doc_id)
        name = "f" * 64 + ".pdf"
        with open(os.path.join(ws.assets, name), "wb") as fh:
            fh.write(b"%PDF-1.7\n% damaged: nothing more\n")
        return name

    def selftest_pdf_helper(self, stop: bool = False) -> int | None:
        """For the self-test: the PDF helper's process id (prose/pdf.py); with stop, the helper is
        killed (SIGKILL, as a crash inside PDFium would end it), whatever it's drawing."""
        from .. import pdf
        pid, proc = pdf.helper_pid(), pdf.HELPER.proc
        if stop and proc is not None:
            proc.kill()
        return pid

    def selftest_pdf_pages(self, n: int = 3, name: str = "main_figures.pdf") -> str:
        """A PDF of n figures, one a page, as main figures printed together; each a different height."""
        import typst
        folder = self.selftest_dir()
        src = os.path.join(folder, "pages.typ")
        fills = ["rgb(214, 228, 206)", "rgb(206, 220, 238)", "rgb(238, 222, 206)", "luma(220)"]
        with open(src, "w") as fh:
            fh.write("\n".join(f'#page(width: 180mm, height: {90 + 15 * i}mm, margin: 0pt)[#rect(width: 100%, height: 70%, fill: {fills[i % 4]})'
                               f'[#align(center + horizon)[#text(size: 28pt)[Figure {i + 1}]]]]' for i in range(n)))
        pdf = os.path.join(folder, os.path.basename(name))
        with open(pdf, "wb") as fh:
            fh.write(typst.compile(src, format="pdf"))
        return pdf

    def selftest_svg(self) -> str:
        """An SVG figure, as R's svglite or mosaic would save one: 120 × 50 mm, a box and a label."""
        out = os.path.join(self.selftest_dir(), "plot.svg")
        with open(out, "w", encoding="utf-8") as fh:
            fh.write('<svg xmlns="http://www.w3.org/2000/svg" width="120mm" height="50mm" viewBox="0 0 120 50">'
                     '<rect x="5" y="5" width="110" height="40" fill="#cfe0f0" stroke="#336" stroke-width="0.5"/>'
                     '<text x="60" y="28" font-size="6" text-anchor="middle" font-family="Helvetica">SVG figure</text></svg>')
        return out

    def selftest_panel_figure(self, letters: str = "abcd", name: str = "panels") -> str:
        """A PDF figure with a bold 8 pt panel label at each panel's corner (as R or mosaic print
        them) and plot text beside each: its path."""
        import typst
        folder = self.selftest_dir()
        src = os.path.join(folder, f"{name}.typ")
        with open(src, "w", encoding="utf-8") as fh:
            fh.write('#set page(width: 180mm, height: 90mm, margin: 0pt)\n#set text(font: "Helvetica", size: 6pt)\n'
                     + "".join(f'#place(top + left, dx: {2 + 90 * (i % 2)}mm, dy: {2 + 45 * (i // 2)}mm)[#text(size: 8pt, weight: "bold")[{c}]]\n'
                               f'#place(top + left, dx: {8 + 90 * (i % 2)}mm, dy: {3 + 45 * (i // 2)}mm)[Height of the trees (cm)]\n'
                               for i, c in enumerate(letters)))
        pdf = os.path.join(folder, f"{name}.pdf")
        with open(pdf, "wb") as fh:
            fh.write(typst.compile(src, format="pdf"))
        return pdf

    def selftest_drop_docx(self) -> str:
        """A Word file to drop on the window: a heading and a paragraph."""
        out = os.path.join(self.selftest_dir(), "dropped.docx")
        pandoc_io.run(["-f", "markdown", "-t", "docx", "-o", out], "# Dropped heading\n\nA paragraph from a dropped Word file.\n")
        return out

    def selftest_mosaic_figure(self, doc_id: str) -> dict:
        """A figure exported from a mosaic document (two panels labelled a and b in Nature's look):
        main_figures_v1.mff and .pdf in a folder of their own. {"skip": why} without mosaic."""
        mosaic = journalfigs.find_mosaic()
        if not mosaic:
            return {"skip": "mosaic's command line (with --journal) isn't installed"}
        folder = os.path.join(self.selftest_dir(), f"mosaic-{uuid.uuid4().hex[:6]}")
        os.makedirs(folder)
        src = os.path.join(folder, "main_figures_v1" + MOSAIC_EXT)
        script = r"""
import sys
from mosaic import docfile, model
from mosaic.assets import new_id
from mosaic.journals import MM
doc = model.new_document("Self-test")
page = doc["pages"][0]
page["name"], page["width"], page["height"] = "Figure 1", 180 * MM, 60 * MM
page["preset"] = {"journal": "Nature", "type": "Double column"}
page["alt"] = "Two panels, a green box and a blue one."
items = []
for k, (x, colour) in enumerate(((4, "#dbe8d0"), (94, "#d6e4f0"))):
    items.append({"id": new_id("it"), "type": "shape", "name": "Panel", "geom": "rect", "frame": [(x + 4) * MM, 6 * MM, 78 * MM, 50 * MM],
                  "rot": 0.0, "stroke": {"color": "#55606e", "width": 0.5}, "fill": {"color": colour, "opacity": 1.0}})
    lab = model.text_item("ab"[k], x * MM, 1 * MM, size=8.0, bold=True, font="Helvetica")
    lab["panel_label"] = True
    items.append(lab)
page["items"] = items
docfile.save(doc, sys.argv[1])
"""
        env = journalfigs._env()
        subprocess.run([tools.env_python(mosaic), "-c", script, src], check=True, capture_output=True, env=env, timeout=120, **tools.HIDDEN)
        subprocess.run([mosaic, "export", src, "-f", "pdf"], check=True, capture_output=True, env=env, timeout=300, **tools.HIDDEN)
        return self.workspace(doc_id).add_figure(os.path.splitext(src)[0] + ".pdf")

    def selftest_mosaic_document(self, pages: list, path: str | None = None, autosave: bool | None = None) -> dict:
        """A mosaic document to place as figures itself (mosaicdocs.py), or one saved again over path: a
        page for each of pages ({"id", "letters" (its panel labels, in Nature's look), "height_mm",
        "alt"}), main_figures.mff in a folder of its own. {"path"}; {"skip": why} without mosaic."""
        mosaic = journalfigs.find_mosaic()
        if not mosaic:
            return {"skip": "mosaic's command line (with --journal) isn't installed"}
        if not path:
            folder = os.path.join(self.selftest_dir(), f"mosaicdoc-{uuid.uuid4().hex[:6]}")
            os.makedirs(folder)
            path = os.path.join(folder, "main_figures" + MOSAIC_EXT)
        script = r"""
import json, sys
from mosaic import docfile, model
from mosaic.journals import MM
out, spec = sys.argv[1], json.loads(sys.argv[2])
doc = model.new_document("Self-test")
doc["pages"] = []
for i, pg in enumerate(spec["pages"]):
    h = float(pg.get("height_mm") or 60)
    p = model.new_page(f"Figure {i + 1}", 180 * MM, h * MM)
    p["id"], p["alt"] = pg["id"], pg.get("alt") or ""
    p["preset"] = {"journal": "Nature", "type": "Double column"}
    items = [{"id": f"box{i}", "type": "shape", "name": "Panel", "geom": "rect", "frame": [12 * MM, 8 * MM, 150 * MM, (h - 16) * MM],
              "rot": 0.0, "stroke": {"color": "#55606e", "width": 0.5}, "fill": {"color": ["#dbe8d0", "#d6e4f0", "#f0e0d0"][i % 3], "opacity": 1.0}}]
    for k, ch in enumerate(pg.get("letters") or "ab"):
        lab = model.text_item(ch, 10 + 80 * k, 4, size=8.0, bold=True, font="Helvetica")
        lab["panel_label"] = True
        items.append(lab)
    p["items"] = items
    doc["pages"].append(p)
if spec.get("autosave") is not None:
    doc["meta"]["autosave"] = spec["autosave"]
docfile.save(doc, out)
"""
        subprocess.run([tools.env_python(mosaic), "-c", script, path, json.dumps({"pages": pages, "autosave": autosave})], check=True,
                       capture_output=True, env=journalfigs._env(), timeout=120, **tools.HIDDEN)
        return {"path": path}

    def selftest_orphan_recovery(self, doc_id: str) -> str:
        """A copy of this document's recovery folder as if a prose that crashed had left it."""
        src = recovery.folder(doc_id)
        session = "selftest-" + uuid.uuid4().hex[:8]
        shutil.copytree(src, recovery.folder(session), ignore=shutil.ignore_patterns("owner.lock"))
        return session

    def selftest_settings_dir(self) -> str:
        """The self-test's settings folder (PROSE_HOME's): where prose keeps History, and where an
        earlier prose kept its versions."""
        return SETTINGS_DIR

    def selftest_old_versions(self, doc_uid: str, path: str, check: bool = False) -> dict:
        """Two versions of this document as prose 0.2.0 kept them (versions.py's folder, its own
        format: <version>.json.gz and index.json; the second named "Sent to Sam"), for History to
        bring in at its start: {"versions": [{"id", "t"}]}. check: whether they're still exactly as
        written ({"same"}). Only inside the self-test (PROSE_SMOKE)."""
        import datetime as _dt
        import gzip
        import hashlib
        if not os.environ.get("PROSE_SMOKE"):
            raise RuntimeError("only in the self-test")
        d = versions.folder(doc_uid)

        def fingerprint():
            out = {}
            for folder, _dirs, names in os.walk(d):
                for n in names:
                    with open(os.path.join(folder, n), "rb") as fh:
                        out[os.path.relpath(os.path.join(folder, n), d)] = hashlib.sha256(fh.read()).hexdigest()
            return out
        if check:
            return {"same": bool(getattr(self, "_selftest_old_print", None)) and fingerprint() == self._selftest_old_print}
        os.makedirs(os.path.join(d, "assets"), exist_ok=True)
        index, out = [], []
        for i, (text, label) in enumerate((("An early draft, kept by an earlier prose.", None),
                                           ("The draft sent to Sam, kept by an earlier prose.", "Sent to Sam"))):
            t = time.time() - 5 * 86400 + i * 3600
            vid = _dt.datetime.fromtimestamp(t).strftime("%Y%m%d-%H%M%S-") + f"{int(t * 1000) % 1000:03d}"
            pd = {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [{"t": "Para", "c": [{"t": "Str", "c": text}]}]}
            with gzip.open(os.path.join(d, vid + ".json.gz"), "wt", encoding="utf-8") as fh:
                json.dump({"pandoc": pd, "review": {"comments": {}}, "references": [], "settings": {"journal": "nature", "id": doc_uid},
                           "assets": []}, fh)
            e = {"id": vid, "t": t, "words": len(text.split()), "name": os.path.splitext(os.path.basename(path))[0], "path": path,
                 "size": os.path.getsize(os.path.join(d, vid + ".json.gz")), "assets": []}
            if label:
                e["label"] = label
            index.append(e)
            out.append({"id": vid, "t": t})
        with open(os.path.join(d, "index.json"), "w", encoding="utf-8") as fh:
            json.dump(index, fh, indent=1)
        self._selftest_old_print = fingerprint()
        return {"versions": out}

    def selftest_history_start(self, existing: bool = True) -> dict:
        """prose's start for History again (history_start), as for someone who used prose before
        (its one notice not given yet): the import of what waits, then the notice. Waits for it."""
        if not os.environ.get("PROSE_SMOKE"):
            raise RuntimeError("only in the self-test")
        hist = self.history_service
        r = hist.rules()   # (History on as by default, never switched: the self-test's own switching forgotten)
        hist._prefs_set(doc_history.rules({**r, "told_default": False, "chosen": r["chosen"] and not r["enabled"]}))
        th = self.history_start(existing=existing)
        th.join(30)
        return {"waited": not th.is_alive()}

    def selftest_github(self, on: bool = True) -> dict:
        """The self-test's GitHub for History's backups: labapp's stand-in (fakegithub.py) in this
        process, in the self-test's own folder, its sign-in kept in a file there; off: stopped, signed
        out, and GitHub itself again. Only inside the self-test (PROSE_SMOKE)."""
        if not os.environ.get("PROSE_SMOKE"):
            raise RuntimeError("only for the self-test")
        gh = getattr(self, "_selftest_gh", None)
        if not on:
            self.backups.account.signout()
            if gh is not None:
                gh.stop()
                self._selftest_gh = None
            for k in ("PROSE_GITHUB_API", "PROSE_GITHUB_WEB", "PROSE_BACKUP_CLIENT_ID", "PROSE_KEYSTORE"):
                os.environ.pop(k, None)
            return {"on": False}
        if gh is None:
            from .._labapp.fakegithub import FakeGitHubSync
            folder = os.path.join(self.selftest_dir(), "github")
            shutil.rmtree(folder, ignore_errors=True)
            gh = FakeGitHubSync(folder, client_id="Iv1.selftest", signin_login="selftest").start()
            gh.install("selftest")   # (the suite's GitHub App on the account, as GitHub has it)
            self._selftest_gh = gh
            os.environ.update(PROSE_GITHUB_API=gh.api, PROSE_GITHUB_WEB=gh.web, PROSE_BACKUP_CLIENT_ID="Iv1.selftest", PROSE_KEYSTORE="file")
            self.backups.account.signout()   # (started signed out; asked again, it only says what's there)
        return {"on": True, "repos": [f"{o}/{n}" for o, n in gh.repos()]}

    def selftest_google(self, act: str = "on", kw: dict | None = None) -> dict:
        """The self-test's Google (tools/fake_google.py) in this process: "on" (its key given and signed
        in), "edit" (a co-author's change there: kw), "trouble" (kw), "off". Only inside the self-test,
        whose settings folder is its own (so the key goes in a file there, never the Keychain)."""
        if not os.environ.get("PROSE_SMOKE") or not os.environ.get("PROSE_HOME"):
            raise RuntimeError("only for the self-test")
        from .. import gdrive
        kw = dict(kw or {})
        fake = getattr(self, "_selftest_google", None)
        if act == "on" and fake is None:
            sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "tools"))
            try:
                from fake_google import CLIENT, FakeGoogle
            finally:
                sys.path.pop(0)
            fake = self._selftest_google = FakeGoogle().start()
            self._selftest_google_back = fake.use(gdrive)
            gdrive.set_client(json.dumps(CLIENT))
            gdrive.sign_in(timeout=20, open_browser=fake.browser)
        elif act == "edit":
            fake.edit(kw["id"], by=kw.get("by", "Ana"), comments=kw.get("comments", 0))
        elif act == "trouble":
            gdrive._pass.clear()
            fake.export_limit = kw.pop("export_limit", fake.export_limit)
            fake.trouble = kw
        elif act == "off" and fake is not None:
            gdrive.forget_client()
            self._selftest_google_back()
            fake.stop()
            self._selftest_google = None
            return {}
        return {"files": {k: {"name": f["name"], "bytes": len(f["data"]), "comments": f["comments"]} for k, f in fake.files.items()}}

    def selftest_next_save(self, answer: str) -> bool:
        """The next save box stood in for: it answers `answer` (a folder: the name it offered, in
        that folder), only inside the self-test's own folder; selftest_last_offered says what it offered."""
        if not os.path.abspath(answer).startswith(self.selftest_dir()):
            return False
        self._selftest_save = answer
        return True

    def selftest_last_offered(self) -> str:
        return getattr(self, "_selftest_offered", "")

    def selftest_exists(self, path: str) -> bool:
        return os.path.isfile(path)

    def selftest_text(self, path: str) -> str:
        """A text file of the self-test's own, as written (Export References' file)."""
        if not os.path.abspath(path).startswith(self.selftest_dir()) or not os.path.isfile(path):
            return ""
        with open(path, encoding="utf-8", newline="") as fh:
            return fh.read()

    def selftest_pdf_text(self, path: str) -> str:
        """A PDF of the self-test's own, as its text (Leave Out: what's left out isn't in it)."""
        if not os.path.abspath(path).startswith(self.selftest_dir()) or not os.path.isfile(path):
            return ""
        from .. import pdf
        got = pdf.text_bounded(path, {p: (0, 0, 100000, 100000) for p in range(1, pdf.page_count(path) + 1)})
        return " ".join(got[p] for p in sorted(got))

    def selftest_export_hold(self, seconds: float) -> bool:
        """Exports wait this long before putting the finished file in place (0: not at all)."""
        self._selftest_hold = float(seconds or 0)
        return True

    def selftest_list(self, folder: str) -> list:
        """What a folder of the self-test's holds (none if it isn't there)."""
        if not folder.startswith(self.selftest_dir()) or not os.path.isdir(folder):
            return []
        return sorted(os.listdir(folder))

    def selftest_touch(self, path: str) -> bool:
        if not path.startswith(self.selftest_dir()):
            return False
        open(path, "a").close()
        return True

    def selftest_recovery_exists(self, doc_id: str) -> bool:
        return os.path.isfile(os.path.join(recovery.folder(doc_id), "copy.json"))

    def selftest_slow_libraries(self, seconds: float = 0) -> bool:
        """References ▸ Sources' state answered only after this many seconds (0: at once again), as
        Windows took a second or two to find Zotero wasn't running."""
        self._selftest_slow_libraries = float(seconds or 0)
        return True

    def selftest_paperpile_docx(self) -> dict:
        """A Word file as Google Docs writes one with Paperpile's citations (text linked to
        paperpile.com), a comment with a reply, an empty heading and a one-entry reference list;
        and a .bib library with two Lindqvist et al. 2015 papers (to choose between), no Darwin, and
        the rest once. {"docx", "bib"}."""
        import zipfile
        folder = self.selftest_dir()
        docx, bib = os.path.join(folder, "from-google-docs.docx"), os.path.join(folder, "library.bib")
        W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
        R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
        run = lambda t: f'<w:r><w:t xml:space="preserve">{t}</w:t></w:r>'   # noqa: E731
        link = lambda rid, t: f'<w:hyperlink r:id="{rid}">{run(t)}</w:hyperlink>'   # noqa: E731
        heading = lambda t: f'<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>{run(t) if t else ""}</w:p>'   # noqa: E731
        body = (heading("Introduction") + heading("")
                + "<w:p>" + run("Leaf area ") + '<w:commentRangeStart w:id="0"/><w:commentRangeStart w:id="1"/>' + run("spreads")
                + '<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r><w:commentRangeEnd w:id="1"/>'
                + '<w:r><w:commentReference w:id="1"/></w:r>' + run(" ") + link("L1", "(Lindqvist et al. 2015)") + run(" and widely ")
                + link("L2", "(Lindqvist et al. 2015; Lindqvist et al. 2015; Okafor et al. 2020)") + run(".") + "</w:p>"
                + "<w:p>" + run("Evolution ") + link("L3", "(Darwin, 1859)") + run(" and tissue culture ")
                + link("L4", "(Brandt 2019; Marsh and Ibarra 1984)") + run(".") + "</w:p>"
                + heading("References") + "<w:p>" + link("B1", "Brandt, A. (2019). Growing sunflowers. Tree Journal.") + "</w:p>")
        hyper = {"L1": "https://paperpile.com/c/DocA/AAAA", "L2": "https://paperpile.com/c/DocA/AAAA+BBBB+CCCC",
                 "L3": "https://paperpile.com/c/DocA/DDDD", "L4": "https://paperpile.com/c/DocA/EEEE+FFFF",
                 "B1": "http://paperpile.com/b/DocA/EEEE"}
        rels = "".join(f'<Relationship Id="{k}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" '
                       f'Target="{v}" TargetMode="External"/>' for k, v in hyper.items())
        rels += ('<Relationship Id="C1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>'
                 '<Relationship Id="C2" Type="http://schemas.microsoft.com/office/2011/relationships/commentsExtended" Target="commentsExtended.xml"/>'
                 '<Relationship Id="S1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>')
        ct = "application/vnd.openxmlformats-officedocument.wordprocessingml"
        parts = {
            "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                '<Default Extension="xml" ContentType="application/xml"/>'
                f'<Override PartName="/word/document.xml" ContentType="{ct}.document.main+xml"/>'
                f'<Override PartName="/word/comments.xml" ContentType="{ct}.comments+xml"/>'
                f'<Override PartName="/word/commentsExtended.xml" ContentType="{ct}.commentsExtended+xml"/>'
                f'<Override PartName="/word/styles.xml" ContentType="{ct}.styles+xml"/></Types>',
            "_rels/.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="D" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
            "word/_rels/document.xml.rels": f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{rels}</Relationships>',
            "word/document.xml": f"<w:document {W} {R}><w:body>{body}</w:body></w:document>",
            "word/styles.xml": f'<w:styles {W}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>',
            "word/comments.xml": f'<w:comments {W} xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml">'
                '<w:comment w:id="0" w:author="Ada" w:date="2026-11-01T10:00:00Z"><w:p w14:paraId="00000001">' + run("Cite more here") + "</w:p></w:comment>"
                '<w:comment w:id="1" w:author="Ben" w:date="2026-11-02T10:00:00Z"><w:p w14:paraId="00000002">' + run("Agreed, adding two") + "</w:p></w:comment></w:comments>",
            "word/commentsExtended.xml": '<w15:commentsEx xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml">'
                '<w15:commentEx w15:paraId="00000001" w15:done="0"/><w15:commentEx w15:paraId="00000002" w15:paraIdParent="00000001" w15:done="0"/></w15:commentsEx>',
        }
        with zipfile.ZipFile(docx, "w") as z:
            for name, xml in parts.items():
                z.writestr(name, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + xml)
        with open(bib, "w", encoding="utf-8") as fh:
            fh.write("@article{lindqvistA, author={Lindqvist, R. and Other, B. and Third, C.}, title={Leaf area in sunflower orchards}, journal={Plant Disease}, year={2015}}\n"
                     "@article{lindqvistB, author={Lindqvist, R. and Fourth, D. and Fifth, E.}, title={Light quality and sunflower seedlings}, journal={Phytopathology}, year={2015}}\n"
                     "@article{okafor2020, author={Okafor, D. and Other, B. and Third, C.}, title={Light and plant growth}, journal={Microbes}, year={2020}}\n"
                     "@article{brandt2019, author={Brandt, A.}, title={Growing sunflowers}, journal={Tree Journal}, year={2019}}\n"
                     "@article{marsh1984, author={Marsh, P. and Ibarra, W.}, title={Variation in shoot cultures}, journal={Theor Appl Genet}, year={1984}}\n")
        return {"docx": docx, "bib": bib}

    def selftest_docx(self) -> str:
        path = os.path.join(self.selftest_dir(), "imported.docx")
        md = ('A [commented]{.comment-start id="3" author="Ada" date="2026-11-13T10:00:00Z"}phrase[]{.comment-end id="3"} '
              'and [inserted words]{.insertion author="Ben" date="2026-11-13T11:00:00Z"} in a Word file.')
        pandoc_io.run(["-f", "markdown", "-o", path], md)
        return path

    def selftest_coauthor(self, path: str, find: str, replace: str, name: str = "coauthor.docx") -> str:
        """A co-author's copy of an exported Word file: one phrase changed (untracked, as an editor
        would), the file's stamp kept, as Word keeps it. name: the copy's file name (several
        co-authors' copies side by side)."""
        md = pandoc_io.run(["-f", "docx", "-t", "markdown", path], "").decode("utf-8")
        out = os.path.join(self.selftest_dir(), os.path.basename(name) or "coauthor.docx")
        pandoc_io.run(["-f", "markdown", "-o", out], md.replace(find, replace, 1))
        stamp = exporting.word_stamp_of(path)
        if stamp:
            exporting.word_stamp(out, stamp, exporting.word_part_of(path))
        return out

    def selftest_word_part(self, path: str, name: str) -> str:
        """One part of a Word file (word/document.xml, a header…) as text, or "" if it hasn't it."""
        import zipfile
        try:
            with zipfile.ZipFile(path) as z:
                return z.read(name).decode("utf-8") if name in z.namelist() else ""
        except (OSError, zipfile.BadZipFile):
            return ""

    def selftest_page_head(self, doc_id: str, journal_key: str, page: int = 1) -> str:
        """The text in a typeset page's top margin (its running head), as the last render printed it."""
        from .. import pdf as _pdf
        from ..workspace import MM_PER_PT
        r = self.workspace(doc_id).renderer
        if not getattr(r, "pdf", None) or not getattr(r, "sizes", None) or page > len(r.sizes):
            return ""
        w, h = r.sizes[page - 1]
        top = journals.journal(journal_key)["page"]["margin_mm"]["top"] / MM_PER_PT
        return " ".join(_pdf.text_bounded(r.pdf, {page: (0, h - top, w, h)}).get(page, "").split())

    # 8. The window
    def set_window(self, title: str, dirty: bool, path: str | None = None, doc_id: str | None = None) -> bool:
        """What the calling window has open (opening that file again brings this window to the
        front; closing the window closes the document's working folder) and its title."""
        win = self._caller_win()
        if win is not None:
            self._win_state[win] = {"path": os.path.realpath(path) if path else None, "dirty": bool(dirty),
                                    "doc_id": doc_id, "title": title}
        w = self.window
        if w is not None:
            w.set_title(f"{title}{' (edited)' if dirty else ''}")
            w.confirm_close = bool(dirty)
        return True

    # The Window menu off the Mac (the Mac's own lists the windows itself)
    def windows_list(self) -> list:
        """The open windows: [{"win", "title", "front"}] (front: the one asking)."""
        me = self._caller_win()
        return [{"win": w, "title": (self._win_state.get(w) or {}).get("title") or "Untitled", "front": w == me} for w in list(self._windows)]

    def window_show(self, win: str) -> bool:
        """A window brought back and to the front."""
        w = self._windows.get(str(win))
        if w is None:
            return False
        for step in ("restore", "show"):
            try:
                getattr(w, step)()
            except Exception:   # noqa: BLE001 (not every window kind has each)
                pass
        return True

    def window_minimize(self) -> bool:
        w = self.window
        if w is not None:
            w.minimize()
        return True

    def build_menus(self, spec: list) -> bool:
        if sys.platform != "darwin":
            return False
        from PyObjCTools import AppHelper

        from . import macmenu
        AppHelper.callAfter(macmenu.build, self.window, self, spec, self.prefs_get().get("recent", []))
        return True

    def set_menu_checks(self, checks: dict) -> bool:
        if sys.platform != "darwin":
            return False
        from PyObjCTools import AppHelper

        from . import macmenu
        AppHelper.callAfter(macmenu.set_checks, checks)
        return True

    # The right-click menu: spelling, and the web view's own Cut, Copy and Paste (macspell.py)
    def spelling(self, word: str, language: str | None = None, parts: list | None = None, prev: str | None = None) -> dict:
        """{"misspelled", "guesses"} for one word: the Mac's answer in the document's English, with
        the scientific dictionary's (scidict.py, its parts that are on): a word it has isn't
        misspelled; its nearest words join the guesses, one letter off before the Mac's own, two
        after them. (Off the Mac: the dictionary's guesses only.)"""
        if not word:
            return {"misspelled": False, "guesses": []}
        from .. import scidict
        if parts is not None and scidict.known([[word, prev or ""]], parts)[0]:
            return {"misspelled": False, "guesses": []}
        if sys.platform == "darwin":
            from . import macspell
            got = macspell.spelling(word, language)
        else:
            got = {"misspelled": False, "guesses": []}
        if parts is not None and (got["misspelled"] or sys.platform != "darwin"):
            sci = scidict.suggest(word, parts)
            near = [s["text"] for s in sci if s["distance"] <= 1]
            far = [s["text"] for s in sci if s["distance"] > 1]
            got["guesses"] = list(dict.fromkeys(near + got["guesses"] + far))[:6]
        return got

    # The scientific dictionary (scidict.py): Grammar & Spelling ▸ Dictionary…
    def scidict_status(self) -> dict:
        from .. import scidict
        return scidict.status()

    def scidict_install_start(self) -> dict:
        """The dictionary downloaded and built (with the person's go-ahead), then your own words."""
        from .. import scidict

        def work(progress):
            scidict.install(progress)
            try:
                self._scidict_mine()
            except Exception as exc:   # noqa: BLE001 (the rest is there: Rebuild tries again)
                self._log_note(f"scidict: your own words not gathered: {exc}")
            return scidict.status()
        return self._background(work, scidict.folder())

    def scidict_known(self, items: list, parts: list | None = None) -> list:
        """For each [word, previous word], whether the dictionary has it (its parts that are on)."""
        from .. import scidict
        return scidict.known(items, parts)

    def scidict_completions(self, parts: list | None = None) -> dict:
        """Tab completion's words from the dictionary, read once by each window (completion.js)."""
        from .. import scidict
        return scidict.completions(parts)

    def scidict_mine_start(self) -> dict:
        """Your own words (part 4) gathered again from your documents and your library."""
        from .. import scidict
        return self._background(lambda progress: self._scidict_mine(progress), scidict.folder())

    def selftest_scidict(self) -> dict:
        """For the self-test: a small scientific dictionary built from a sample of each source (in
        the self-test's own settings folder; one already there is used as it is)."""
        from .. import scidict
        if not os.environ.get("PROSE_SMOKE"):
            raise RuntimeError("only for the self-test")
        if not scidict.available():
            scidict.build(scidict.sample_sources(os.path.join(self.selftest_dir(), "scidict-sources")), scidict.db_path(), keep_floor=1)
        return scidict.status()

    def _scidict_mine(self, progress=None) -> dict:
        from .. import docfile, scidict
        texts, docs = [], 0
        for path in list(dict.fromkeys(self.prefs_get().get("recent") or []))[:60]:
            try:
                texts.append(docfile.load(path, None)["markdown"])
                docs += 1
            except Exception:   # noqa: BLE001 (moved, damaged, newer: skipped)
                continue
        try:
            refs = scidict.reference_texts(self.citations.library())
        except Exception:   # noqa: BLE001 (no library reachable: the documents alone)
            refs = []
        return scidict.build_mine(texts, refs, docs)

    def _log_note(self, text: str) -> None:
        from .. import diagnostics
        diagnostics.note(text)

    def spelling_check(self, texts: list, language: str | None = None):
        """Each paragraph's misspelled words, by the Mac's checker ([[start, end], ...] each); None
        where there's no Mac checker (Windows, Linux: Harper's spelling there)."""
        if sys.platform != "darwin":
            return None
        from . import macspell
        return macspell.check([str(t) for t in texts], language)

    def learn_spelling(self, word: str) -> bool:
        if sys.platform != "darwin" or not word:
            return False
        from . import macspell
        return macspell.learn(word)

    def edit_action(self, action: str) -> bool:
        if sys.platform != "darwin" or self.window is None:
            return False
        from . import macspell
        return macspell.edit_action(self.window, action)

    # The thesaurus (thesaurus.py: the Mac's own, offline; literature.py: Europe PMC and the
    # Ontology Lookup Service, sent only the word, its neighbours and the field words)
    def thesaurus_install_start(self) -> dict:
        """Open English WordNet downloaded and made the thesaurus (Windows, Linux: wordnet.py)."""
        from .. import wordnet
        return self._background(lambda progress: wordnet.install(progress), wordnet.folder())

    def thesaurus(self, word: str, left: str | None = None, right: str | None = None) -> dict:
        from .. import thesaurus
        return thesaurus.lookup(word, left, right)

    def thesaurus_usage(self, left: str | None, candidates: list, right: str | None, field: list | None = None) -> dict:
        from .. import literature
        if os.environ.get("PROSE_SMOKE") and not os.environ.get("PROSE_LIVE"):   # (the self-test doesn't depend on the network: a fixed stand-in)
            ctx = " ".join(x for x in (left, "___", right) if x)
            return {"context": ctx, "counts": [{"word": c, "phrase": " ".join(x for x in (left, c, right) if x), "count": 1000 // (i + 1)}
                                               for i, c in enumerate(candidates)]}
        try:
            return literature.usage(left, candidates, right, field or [])
        except literature.ServiceError as exc:
            return {"error": str(exc)}

    def thesaurus_examples(self, phrase: str, field: list | None = None, word: str | None = None) -> dict:
        from .. import literature
        if os.environ.get("PROSE_SMOKE") and not os.environ.get("PROSE_LIVE"):
            return {"examples": [{"sentence": f"Roots showed {phrase} under drought.", "who": "Test et al.", "year": "2024",
                                  "journal": "A Journal", "url": "https://europepmc.org/"}]}
        try:
            return {"examples": literature.examples(phrase, field or [], word=word)}
        except literature.ServiceError as exc:
            return {"error": str(exc)}

    def thesaurus_terms(self, term: str) -> dict:
        from .. import literature
        if os.environ.get("PROSE_SMOKE") and not os.environ.get("PROSE_LIVE"):
            return {"terms": [{"vocabulary": "MeSH", "id": "mesh:D000000", "label": term, "definition": "A stand-in entry.",
                               "synonyms": [f"{term} (other name)"]}]}
        try:
            return {"terms": literature.terms(term)}
        except literature.ServiceError as exc:
            return {"error": str(exc)}

    def reveal(self, path: str) -> bool:
        """A file shown in its folder (Finder, Explorer, or the file manager)."""
        if path and os.path.exists(path):
            _open_path(path, reveal=True)
        return True

    def open_url(self, url: str) -> bool:
        """A web address in the browser (only http and https)."""
        from .._labapp import platform
        platform.open_url(url, http=True)
        return True

    # Help ▸ Report a Problem (diagnostics.py): a report file to send, the log's end in it
    def problem_report(self, notes: str = "") -> dict:
        """The report file (versions, system, switches and choices, the log's end; nothing of the
        documents), saved on the Desktop (else the home folder) and shown there. {"path", "name",
        "folder"}. (PROSE_REPORT_DIR: somewhere else, for the self-test.)"""
        from .. import diagnostics
        home = os.path.expanduser("~")
        desktop = os.path.join(home, "Desktop")
        dest = os.environ.get("PROSE_REPORT_DIR") or (desktop if os.path.isdir(desktop) else home)
        extra = {"window": "app" if self._windows else "none", "windows": len(self._windows)}
        try:
            extra["updates"] = f"{self.updater.kind()}, {self.updater.mode()}"
        except Exception:   # noqa: BLE001 (the report without it)
            pass
        path = diagnostics.report(dest, self.prefs_get(), extra, str(notes or ""))
        if not os.environ.get("PROSE_REPORT_DIR"):
            try:
                self.reveal(path)
            except Exception:   # noqa: BLE001 (it's saved all the same)
                pass
        folder = "Desktop" if dest == desktop else "home folder" if dest == home else os.path.basename(dest)
        return {"path": path, "name": os.path.basename(path), "folder": folder}

    # Help ▸ Cite prose (editor/src/citeprose.js): prose's CITATION.cff as APA, BibTeX and RIS
    def citation(self) -> dict:
        from .._labapp import citation
        return citation.load(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "CITATION.cff"))

    def copy_text(self, text: str, html: str | None = None) -> bool:
        """Text (and the same as HTML, so Word keeps the italics) put on the clipboard by prose itself:
        a menu bar command isn't a click in the page, which the page's own way needs. False: the page
        copies it (Windows, Linux). The self-test's copy stays in prose (PROSE_SMOKE: copied_text)."""
        if os.environ.get("PROSE_SMOKE"):
            self._copied = {"text": text, "html": html}
            return True
        if sys.platform != "darwin":
            return False
        import AppKit
        pb = AppKit.NSPasteboard.generalPasteboard()
        pb.clearContents()
        if html:
            pb.setString_forType_(html, AppKit.NSPasteboardTypeHTML)
        pb.setString_forType_(text, AppKit.NSPasteboardTypeString)
        return True

    def copied_text(self) -> dict | None:
        """What copy_text last copied (the self-test's, PROSE_SMOKE only)."""
        if not os.environ.get("PROSE_SMOKE"):
            raise PermissionError("only while testing")
        return getattr(self, "_copied", None)

    # File ▸ Copy Co-author Emails ▸ New Email (editor/src/coauthoremails.js)
    def open_mail(self, url: str) -> bool:
        """A new email in the person's own mail app: a mailto: address with the co-authors in To and
        the manuscript's title as the subject, for them to write, attach the manuscript and send.
        False: it couldn't be opened. The self-test's stays in prose (PROSE_SMOKE: mailed_url)."""
        from .._labapp import platform
        if not platform.MAILTO.fullmatch(url or ""):
            return False
        if os.environ.get("PROSE_SMOKE"):
            self._mailed = url
            return True
        return platform.open_url(url, mail=True)

    def mailed_url(self) -> str | None:
        """What open_mail last had to open (the self-test's, PROSE_SMOKE only)."""
        if not os.environ.get("PROSE_SMOKE"):
            raise PermissionError("only while testing")
        return getattr(self, "_mailed", None)

    def log_error(self, text: str) -> bool:
        """An error in the editor's page, for the log a problem report takes along."""
        from .. import diagnostics
        diagnostics.note("editor: " + str(text))
        return True

    def close_all(self) -> None:
        """Every working folder removed (prose quitting): the documents' and the manuscripts read for
        their responses' line numbers."""
        if self._presence is not None:
            self._presence.leave_all()
        if self._invitations is not None and not self.restart_asked:
            self._invitations.remove_all()
        for ws in [*self.workspaces.values(), *self._line_ws.values()]:
            ws.close()
        self.workspaces.clear()
        self._line_ws.clear()

    def quit(self) -> bool:
        """Close every window (each asked about already)."""
        for w in list(self._windows.values()):
            w.confirm_close = False
            w.destroy()
        return True

    # AI agents (editor/src/agentspane.js; only while Settings ▸ AI agents is on): the chat is labapp's
    # (_labapp/agentchat.py and agents/cli); prose keeps which window started which conversation, so
    # closing a window stops its agent, and quitting stops them all (window.py's leaving())
    def agentchat(self, action: str, payload: dict | None = None) -> dict:
        # (prose's agent works in the open document's folder: a document never saved has none, and
        # the chat's own default, the home folder, isn't used: the pane says to save it first)
        context = (payload or {}).get("context") if isinstance(payload, dict) else None
        if action == "send" and self._agentchat_gate.on() and not (isinstance(context, dict) and context.get("path")):
            return {"error": AGENTS_SAVE_FIRST}
        got = agentchat.AgentChatApi.agentchat(self, action, payload)
        if action == "send" and isinstance(got, dict) and got.get("conversation"):
            win = self._caller_win()
            if win is not None:
                self._agentchat_convs.setdefault(win, set()).add(got["conversation"])
        return got

    def _stop_agents(self, win: str | None = None) -> None:
        """This window's agents stopped (it closed); None: every agent (prose quitting). Nothing is
        imported or started when none ran."""
        if win is None:
            self._agentchat_convs.clear()
            self._agentchat_gate.shutdown()
            return
        for conv in self._agentchat_convs.pop(win, ()):
            if self._agentchat_gate.on():
                self._agentchat_gate.handle("new", {"conversation": conv})
            else:
                self._agentchat_gate.shutdown()

    def document_stamp(self, path: str) -> str | None:
        """The open document's file as a stamp (its time and size, as open and save give it): the AI
        agents pane compares it with the one the editor has, to say when an agent changed the file."""
        return datalinks.stamp(path) if path else None

    # 9. Updates (updates.py): looked for in the background; the editor asks how it's going
    # (editor/src/updates.js)
    @property
    def updater(self):
        if self._updater is None:
            from ..updates import Updater
            self._updater = Updater(self.prefs_get)
        return self._updater

    def update_status(self) -> dict:
        return self.updater.status()

    def update_check(self) -> dict:
        """Check Now (it looks even with updates switched off)."""
        return self.updater.check(manual=True)

    def update_get(self, which: str = "update") -> dict:
        """Download the update ("update") or the version before this one ("previous"), checked
        and ready to install; then update_restart."""
        from ..updates import UpdateError
        try:
            self.updater.get("previous" if which == "previous" else "update")
        except UpdateError as exc:
            raise RuntimeError(str(exc)) from None
        return self.updater.status()

    def update_restart(self) -> bool:
        """Close prose, install the downloaded update and open it again. The calling window's
        editor has dealt with its document first (saved, or its copy kept); every window's
        unsaved changes are kept as recovery copies, offered back when prose opens again."""
        if not self.updater.restart_now():
            return False
        self.restart_asked = True
        if os.environ.get("PROSE_SMOKE"):
            return True   # (the self-test's windows stay open)
        self._keep_copies()
        windows = list(self._windows.values())
        for w in windows:
            w.confirm_close = False
        threading.Timer(0.3, lambda: [w.destroy() for w in windows]).start()   # once this answer is back with the editor
        return True

    def _keep_copies(self, wait: float = 10.0) -> None:
        """Each window with unsaved changes keeps a recovery copy of them now (the editor's
        writeRecovery), before the windows close without asking."""
        asked = {}
        for win, w in list(self._windows.items()):
            state = self._win_state.get(win, {})
            if state.get("dirty") and state.get("doc_id"):
                asked[state["doc_id"]] = time.time()
                # (in the background: a window busy elsewhere doesn't hold up the others)
                threading.Thread(target=self._eval_quietly, args=(w, "window.PR && window.PR.app.writeRecovery()"),
                                 daemon=True).start()
        end = time.time() + wait
        while asked and time.time() < end:
            asked = {d: t for d, t in asked.items() if self._recovered_at.get(d, 0) < t}
            time.sleep(0.05)
        if asked:
            recovery._log(f"{len(asked)} cop{'y' if len(asked) == 1 else 'ies'} not kept again before the update "
                          "(the last ones kept stay)")

    @staticmethod
    def _eval_quietly(w, script: str) -> None:
        try:
            w.evaluate_js(script)
        except Exception:   # noqa: BLE001 (a window closing meanwhile)
            pass

    def update_skip(self, version: str | None) -> dict:
        """Skip this version (None: install the one skipped after all)."""
        return self.updater.skip(version)

    def update_seen(self) -> dict:
        """What's new was read."""
        return self.updater.seen()

    def update_log(self) -> bool:
        """Show the last update's installer log in the Finder (Explorer, the file manager)."""
        path = self.updater.status().get("log")
        return bool(path) and self.reveal(path)

    def selftest_update(self, fake: dict | None) -> dict:
        """Have the updater say what the editor self-test needs (PROSE_SMOKE only); None puts it back."""
        if not os.environ.get("PROSE_SMOKE"):
            raise PermissionError("only for the editor self-test")
        self.updater.fake = fake
        self.updater.restart = False
        self.restart_asked = False
        return self.updater.status()
