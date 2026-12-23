"""prose's windows (pywebview: WebKit on macOS), its menu bar, and the smoke test.

Each document has a window of its own, all in one process sharing one Api (server.py): New and
Open open another window unless the one in front is blank and untouched (app.js), a document
open already comes to the front, and closing the last window quits. Documents double-clicked in
the Finder come as Apple events (macopen.py).

PROSE_SMOKE=1 opens a hidden window, runs the editor's self-test (editor/src/selftest.js) and
prints its results, for testing without anyone at the keyboard.
"""
from __future__ import annotations

import json
import os
import sys
import threading
import time
from urllib.parse import quote, urlencode

from ..constants import APP_NAME
from . import closing
from .api import Api
from .server import start_server


def _sweep_work() -> None:
    try:
        from ..workspace import sweep
        sweep()
    except Exception as exc:   # noqa: BLE001 (only tidying)
        print(f"Couldn't tidy the working folders: {exc}", file=sys.stderr, flush=True)


def _from_elsewhere(api, paths: list[str]) -> None:
    """Documents another prose was started with, handed over (Windows, Linux: singleinstance.py):
    one open already comes forward, the rest open as the Finder's do on a Mac (openFromSystem)."""
    rest = api._system_open(paths) if paths else []
    ready = [w for win, w in list(api._windows.items()) if win in api._ready]
    if not ready:
        return
    w = ready[-1]   # (which window is in front isn't known off the Mac: the newest)
    for step in ("restore", "show"):
        try:
            getattr(w, step)()
        except Exception:   # noqa: BLE001 (not every window kind has each)
            pass
    if rest:
        w.evaluate_js(f"window.PR && window.PR.app.openFromSystem({json.dumps(rest)})")


def run_app(document: str | None = None) -> int:
    smoke = os.environ.get("PROSE_SMOKE", "")
    if smoke:   # (self-tests on one computer wait their turn, before their time limit starts: _labapp/selftestqueue.py)
        from .._labapp import selftestqueue
        selftestqueue.wait_turn("prose", only=os.environ.get("PROSE_SELFTEST_ONLY", ""))
    if not smoke:   # opened again straight after quitting, while an update installs: it waits for it
        from ..updates import wait_for_install
        wait_for_install()
    # Windows and Linux: one prose at a time, as on a Mac. One started while another runs hands that
    # one its document and closes (singleinstance.py)
    instance = None
    if sys.platform != "darwin" and not smoke:
        from . import singleinstance
        if singleinstance.hand_over([document] if document else []):
            return 0
    # (Windows: the window needs Microsoft Edge WebView2; a PC without it is told so and offered
    # the download, rather than shown a blank window: _labapp/winruntime.py)
    if sys.platform == "win32":
        from .._labapp import winruntime
        if not winruntime.ensure(APP_NAME):
            return 1
    # (Linux: the window through Qt, which the installer puts in prose's environment, when it's there)
    if sys.platform.startswith("linux") and not os.environ.get("PYWEBVIEW_GUI"):
        try:
            import PySide6   # noqa: F401
            os.environ["PYWEBVIEW_GUI"] = "qt"
        except ImportError:
            pass
    import webview

    from .. import diagnostics
    diagnostics.start_log()   # what prose prints is kept too, for Help ▸ Report a Problem
    api = Api()
    left = threading.Lock()

    def leaving():
        """prose is closing (once, however it closes: ⌘Q, the last window, Restart Now): a
        downloaded update starts installing (updates.py)."""
        if not left.acquire(blocking=False):
            return
        try:   # (AI agents still working, if Settings ▸ AI agents is on: stopped, with whatever they started)
            api._stop_agents()
        except Exception as exc:   # noqa: BLE001 (the update still starts)
            print(f"The AI agents couldn't all be stopped: {exc}", file=sys.stderr, flush=True)
        try:
            api.updater.stop()
            api.updater.on_quit()
        except Exception as exc:   # noqa: BLE001 (it tries again at the next quit)
            print(f"The update couldn't start installing: {exc}", file=sys.stderr, flush=True)
    if sys.platform != "darwin" and not smoke:
        instance = singleinstance.listen(lambda paths: _from_elsewhere(api, paths))
    # archive's messages to prose (Cite in prose: labapp's applink, every system; api_archive.py)
    from .._labapp import applink
    link = applink.listen("prose", api._applink_message)
    srv = start_server(api)
    # Updates: this prose is open (the last one to close installs a downloaded update), and it
    # looks shortly after starting and every 6 hours (updates.py; not in the self-test)
    api.updater.register()
    if not smoke and not os.environ.get("PROSE_NO_UPDATES"):
        api.updater.start()
    base = srv.url + "ui/index.html"
    # (working folders a prose that crashed left behind, removed in the background: workspace.sweep)
    threading.Thread(target=_sweep_work, daemon=True).start()
    # (History: the versions an earlier prose kept brought in, History on or off, whenever some
    # aren't in yet, then its one notice that it's on now: in the background, api.history_start)
    api.history_start()
    # (PROSE_SMOKE_SHOW=1: the smoke test's windows shown, as mosaic's MOSAIC_SMOKE_SHOW, for a screen
    # nobody looks at, Xvfb's: a hidden Chromium page, Qt's or WebView2's, gets its timers held back)
    api.hidden_windows = bool(smoke) and not os.environ.get("PROSE_SMOKE_SHOW")
    if smoke:   # (mosaic, run to relabel the self-test's figures, keeps its caches out of ~/.mosaic)
        from ..constants import CACHE_DIR
        os.environ.setdefault("MOSAIC_HOME", os.path.join(CACHE_DIR, "selftest-mosaic-home"))
        # (and archive's libraries are the self-test's own, never the person's: archivelink.py)
        os.environ.setdefault("ARCHIVE_HOME", os.path.join(CACHE_DIR, "selftest-archive-home"))
        # (and the self-test's problem report goes in a scratch folder, not on the Desktop)
        os.environ.setdefault("PROSE_REPORT_DIR", os.path.join(CACHE_DIR, f"selftest-reports-{os.getpid()}"))
    if smoke:   # (not slowed as a hidden window's app and page are: _labapp/mac/fullspeed.py)
        from .._labapp.mac import fullspeed
        fullspeed.hold("prose's self-test")
    if smoke and not api.prefs_get().get("user_name"):
        # (the self-test's comments and changes are by "Self-test": a fresh settings folder has no name)
        api.prefs_set({"user_name": "Self-test"})
    if sys.platform == "darwin":
        try:
            from . import macmenu
            macmenu.name_app()
        except Exception as exc:   # noqa: BLE001 (macOS then calls it Python)
            print(f"Couldn't name the app: {exc}", file=sys.stderr, flush=True)
        try:   # documents double-clicked in the Finder (Apple events, from the start)
            from . import macopen
            macopen.install(api)
        except Exception as exc:   # noqa: BLE001 (File ▸ Open still works)
            print(f"Documents from the Finder unavailable: {exc}", file=sys.stderr, flush=True)
        try:   # the Mac's own writing help off unless Settings turns it on, before the first window (macwriting.py)
            from . import macwriting
            macwriting.start(api)
        except Exception as exc:   # noqa: BLE001 (the Mac's own then)
            print(f"Couldn't set the Mac's writing help: {exc}", file=sys.stderr, flush=True)
        try:   # quitting asks about each unsaved document in turn (closing.py); then leaving()
            closing.install_quit(api, leaving)
        except Exception as exc:   # noqa: BLE001 (pywebview's own question asks instead)
            print(f"The quit question is unavailable: {exc}", file=sys.stderr, flush=True)
        try:   # prose's hold-a-key symbol menu in place of the Mac's accent menu (macpresshold.py)
            from . import macpresshold
            macpresshold.apply(api.prefs_get().get("holdMenu") is not False)
        except Exception as exc:   # noqa: BLE001 (the Mac's accent menu then opens too)
            print(f"The Mac's accent menu stays on: {exc}", file=sys.stderr, flush=True)

    # The file's name in the title bar: double-click to rename, right-click for its menu (mactitle.py;
    # one watcher for every window)
    def install_title():
        if sys.platform != "darwin":
            return
        from PyObjCTools import AppHelper

        def install():
            try:
                from . import mactitle
                mactitle.install(api)
            except Exception as exc:   # noqa: BLE001 (the title bar just stays macOS's own)
                print(f"Title bar renaming unavailable: {exc}", file=sys.stderr, flush=True)
            try:   # the Dock icon in the system's appearance: light, or dark in Dark mode
                from .. import icon
                from .._labapp.mac import dockicon
                if "light" not in dockicon._state:
                    dockicon.follow(icon.png(512, "light"), icon.png(512, "dark"))
            except Exception as exc:   # noqa: BLE001 (the icon just stays the app's own)
                print(f"The Dock icon couldn't follow the system's appearance: {exc}", file=sys.stderr, flush=True)
        AppHelper.callAfter(install)

    def watch_drops(w):
        """Files dragged from the Finder onto a window: the editor opens or places them (app.js
        dropFiles). The page itself only learns their names; pywebview gives a handler set up here
        their paths."""
        from webview.dom import DOMEventHandler

        def dropped(e):
            files = (e.get("dataTransfer") or {}).get("files") or []
            paths = [f["pywebviewFullPath"] for f in files if f.get("pywebviewFullPath")]
            if paths:
                w.evaluate_js(f"PR.app.dropFiles({json.dumps(paths)})")
        try:
            if not getattr(w, "_prose_drops", False):
                w.dom.document.events.drop += DOMEventHandler(dropped, prevent_default=True)
                w._prose_drops = True
        except Exception as exc:   # noqa: BLE001 (no drops: File ▸ Open and Insert ▸ Picture still work)
            print(f"Dropping files unavailable: {exc}", file=sys.stderr, flush=True)

    def mac_writing(w):
        try:
            from . import macwriting
            macwriting.window_loaded(api, w)
        except Exception as exc:   # noqa: BLE001 (the Mac's own then)
            print(f"Couldn't set the Mac's writing help in a window: {exc}", file=sys.stderr, flush=True)

    def watch_returns(w):
        """A window back on screen (another space left, uncovered) redraws all of itself, checks it
        did and says so in the log, with its captures in logs/returns (_labapp/mac/redraw.py)."""
        try:
            from .. import diagnostics
            from .._labapp.mac import redraw
            redraw.install(w, os.path.dirname(diagnostics.log_path()))
        except Exception as exc:   # noqa: BLE001 (it then comes back as WebKit draws it)
            print(f"Windows coming back on screen aren't redrawn: {exc}", file=sys.stderr, flush=True)

    def make_window(path: str | None = None, kind: str = "open", first: bool = False):
        """A window with its editor: this document (kind "open"), this Word file imported
        ("import"), this LaTeX manuscript ("latex"), a new document with its journal to choose ("new"), else a blank document.
        Its number goes with the editor's every request."""
        win = api._reserve_window()
        query = {"win": win}
        if path and kind == "import":
            query["import"] = path
        elif path and kind == "latex":   # (a LaTeX manuscript opened as a new document: latexio.js)
            query["latex"] = path
        elif path:
            query["open"] = path
        elif kind == "new":
            query["new"] = "1"
        elif kind == "sample":
            query["sample"] = "1"
        elif kind.startswith("compare:"):
            query["compare"] = kind.split(":", 1)[1]
        elif kind.startswith("job:"):
            query["job"] = kind.split(":", 1)[1]
        if first and smoke:
            query["selftest"] = "1"
            # (PROSE_SELFTEST_ONLY=<words>: only the checks whose names have these words in them, for a quick run)
            if os.environ.get("PROSE_SELFTEST_ONLY"):
                query["only"] = os.environ["PROSE_SELFTEST_ONLY"]
            # (PROSE_SELFTEST_SLOW=render=1500,figure_place=400: those calls answered so many ms later, as on
            # a slow machine: selftest-wait.js slowAnswers)
            if os.environ.get("PROSE_SELFTEST_SLOW"):
                query["slow"] = os.environ["PROSE_SELFTEST_SLOW"]
            # (PROSE_SELFTEST_KEYS=page: on a Mac too, two windows writing together get their keys as on the
            # other systems, as the page's events: selftest-live.js)
            if os.environ.get("PROSE_SELFTEST_KEYS"):
                query["keys"] = os.environ["PROSE_SELFTEST_KEYS"]
        url = base + "?" + urlencode(query, quote_via=quote)
        w = webview.create_window(APP_NAME, url, width=1480, height=940, min_size=(980, 640),
                                  background_color="#E9E9EB", text_select=True, hidden=api.hidden_windows)
        api._add_window(win, w)
        w.events.loaded += install_title
        w.events.loaded += lambda: watch_drops(w)
        if sys.platform == "darwin":   # (its own Always-On Proofreading as Settings has it: macwriting.py)
            w.events.loaded += lambda: mac_writing(w)
            w.events.loaded += lambda: watch_returns(w)
        w.events.closing += lambda: closing.on_closing(api, w)   # unsaved changes: Save, Don't Save or Cancel
        w.events.closed += lambda: api._remove_window(win)
        return w

    api._new_window = lambda path, kind: make_window(path, kind)
    window = make_window(os.path.abspath(document) if document else None, first=True)
    from .. import launchclock, pdf
    launchclock.mark("window")
    pdf.warm()   # (the PDF helper started while the window loads: the first pages don't wait for it)
    wording = {"global.quitConfirmation": "This document has unsaved changes. Close without saving?",
               "global.quit": "Close without saving"}

    def snapshot(path: str, timeout: float = 20.0) -> str | None:
        """A picture of the window's page (WebKit's own snapshot, so no screen recording)."""
        import threading

        import AppKit
        import WebKit
        from PyObjCTools import AppHelper
        from webview.platforms.cocoa import BrowserView
        done = threading.Event()
        err = []

        def handler(image, error):
            if image is None:
                err.append(str(error))
            else:
                rep = AppKit.NSBitmapImageRep.imageRepWithData_(image.TIFFRepresentation())
                rep.representationUsingType_properties_(AppKit.NSBitmapImageFileTypePNG, None).writeToFile_atomically_(path, True)
            done.set()

        def take():
            view = BrowserView.instances[window.uid].webview
            view.takeSnapshotWithConfiguration_completionHandler_(WebKit.WKSnapshotConfiguration.alloc().init(), handler)
        AppHelper.callAfter(take)
        done.wait(timeout)
        return err[0] if err else None

    def show_states(folder: str) -> None:
        """Pictures of the editor in its main states, for checking the layout by eye."""
        def js_wait(script: str, flag: str, seconds: float = 30.0):
            window.evaluate_js(f"window.{flag} = false; ({script}).then(() => window.{flag} = true)")
            for _ in range(int(seconds * 10)):
                time.sleep(0.1)
                if window.evaluate_js(f"!!window.{flag}"):
                    return
        only = [s for s in os.environ.get("PROSE_SNAPSHOT_ONLY", "").split(",") if s]
        if only:   # (just these scenes: PROSE_SNAPSHOT_ONLY=linked-table,supplement-nature)
            window.evaluate_js("PR.app.singleWindow = true")
            # (PROSE_SNAPSHOT_SIZE=980x700: the window at this size first, for narrow-window pictures)
            size = os.environ.get("PROSE_SNAPSHOT_SIZE", "")
            if size:
                width, height = (int(x) for x in size.lower().split("x"))
                window.resize(width, height)
                time.sleep(1.0)
            for name in only:
                js_wait(f"(async () => {{ await PR.scene('{name}'); }})()", f"__shotScene{name.replace('-', '_')}", 60)
                time.sleep(1.2)
                print(f"SNAPSHOT {name}", snapshot(os.path.join(folder, f"shot-{name}.png")) or "ok",
                      f"ribbon {window.evaluate_js('document.getElementById(\"ribbon\")?.offsetHeight')} px",
                      f"over {window.evaluate_js('(() => { const b = document.querySelector(\".ribbon-body\"); return b ? b.scrollWidth - b.clientWidth : 0; })()')} px", flush=True)
                window.evaluate_js("document.querySelector('dialog[open] .dialog-buttons button')?.click(); PR.app.setJournal('nature');"
                                   " PR.app.setTheme({ theme: 'light', pageWhite: false, accent: 'blue' }); PR.app.dirty = false")
            return
        doc = os.path.join(folder, "selftest.prose")
        window.evaluate_js("PR.app.singleWindow = true")   # (every picture is of this window)
        js_wait(f"(async () => {{ PR.app.dirty = false; await PR.app.openPath({json.dumps(doc)}); await PR.app.render(); }})()", "__shot1")
        time.sleep(1.5)
        print("SNAPSHOT print", snapshot(os.path.join(folder, "shot-print.png")) or "ok", flush=True)
        window.evaluate_js("document.querySelectorAll('.pb')[1].scrollIntoView({ block: 'center' })")
        time.sleep(1.0)
        print("SNAPSHOT page3", snapshot(os.path.join(folder, "shot-page3.png")) or "ok", flush=True)
        # Pages Beside with the pages hidden (what Draft was): the clean column alone, dotted page marks
        js_wait("PR.app.setView({ layout: 'beside', pagesHidden: true })", "__shot2")
        window.evaluate_js("document.querySelectorAll('.pb')[1].scrollIntoView({ block: 'center' })")
        time.sleep(1.0)
        print("SNAPSHOT pages-hidden", snapshot(os.path.join(folder, "shot-pages-hidden.png")) or "ok", flush=True)
        js_wait("PR.app.setView({ layout: 'print', pagesHidden: false })", "__shot3")
        # Cropping a figure by hand: the greyed edges, the handles and the bar of millimetres
        js_wait("""(async () => {
          document.querySelector('.ribbon-tab[data-tab="insert"]').click();
          const fig = document.querySelector('.prose-figure');
          fig.scrollIntoView({ block: 'center' });
          [...fig.querySelectorAll('.figure-meta a')].find((a) => a.textContent === 'crop by hand').click();
          await new Promise((r) => setTimeout(r, 100));
          const bar = fig.querySelector('.figure-crop-bar');
          for (const [k, v] of [['top', 8], ['bottom', 12], ['left', 15], ['right', 10]]) {
            const i = bar.querySelector(`input[data-edge="${k}"]`); i.value = String(v); i.dispatchEvent(new Event('input', { bubbles: true }));
          }
        })()""", "__shot4")
        time.sleep(0.5)
        print("SNAPSHOT crop", snapshot(os.path.join(folder, "shot-crop.png")) or "ok", flush=True)
        window.evaluate_js("document.querySelector('.figure-crop-bar [data-act=\"cancel\"]').click();"
                           "document.querySelector('.ribbon-tab[data-tab=\"home\"]').click()")
        # The Rename box, History, and unsaved changes offered back after a crash
        window.evaluate_js("(() => { const v = PR.app.view; v.dispatch(v.state.tr.insertText(' Unsaved words.', 2)); })()")
        time.sleep(0.3)
        js_wait("PR.app.writeRecovery()", "__shot5")
        api.selftest_orphan_recovery(window.evaluate_js("PR.app.docId"))
        for name, script in (("rename", "PR.app.rename()"), ("history", "PR.app.openHistory()"),
                             ("recovery", "PR.app.offerRecovery()")):
            window.evaluate_js(script)
            time.sleep(1.0)
            print(f"SNAPSHOT {name}", snapshot(os.path.join(folder, f"shot-{name}.png")) or "ok", flush=True)
            window.evaluate_js("document.querySelector('dialog[open]')?.dispatchEvent(new Event('cancel'))")
            time.sleep(0.3)
        # The right-click menu on a misspelled word: the spelling checker's suggestions on top
        window.evaluate_js("""(() => { const v = PR.app.view; let pos = null;
            v.state.doc.descendants((n, p) => { if (pos === null && n.type.name === "paragraph" && n.textContent.length > 40) pos = p + 1; return pos === null; });
            v.dispatch(v.state.tr.insertText("We recieve ", pos)); window.__cmPos = pos + 5;
            v.nodeDOM(pos - 1).scrollIntoView({ block: "center" }); })()""")
        time.sleep(0.6)
        where = window.evaluate_js("""(() => { const v = PR.app.view, c = v.coordsAtPos(window.__cmPos), x = c.left + 1, y = (c.top + c.bottom) / 2;
            (document.elementFromPoint(x, y) || v.dom).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }));
            return JSON.stringify({ x, y, w: innerWidth, h: innerHeight }); })()""")
        print("SNAPSHOT contextmenu at", where, flush=True)
        time.sleep(1.0)
        print("SNAPSHOT contextmenu", snapshot(os.path.join(folder, "shot-contextmenu.png")) or "ok", flush=True)
        window.evaluate_js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))")
        # The export panel: part-way (the compile check), then done
        window.evaluate_js(f"PR.app.exportAs('latex', {json.dumps(os.path.join(folder, 'shot-export.zip'))})")
        for _ in range(400):
            time.sleep(0.05)
            if window.evaluate_js("(document.querySelector('dialog.export-panel .export-step')?.textContent || '')"
                                  ".includes('pass')"):
                break
        time.sleep(0.3)
        print("SNAPSHOT export", snapshot(os.path.join(folder, "shot-export.png")) or "ok", flush=True)
        for _ in range(400):
            time.sleep(0.1)
            if window.evaluate_js("!!document.querySelector('dialog.export-panel.done')"):
                break
        print("SNAPSHOT exported", snapshot(os.path.join(folder, "shot-exported.png")) or "ok", flush=True)
        window.evaluate_js("document.querySelector('dialog.export-panel .export-ok')?.click()")
        # Numbered headings, on the page being written and the typeset pages
        js_wait(f"(async () => {{ PR.app.dirty = false; await PR.app.openPath({json.dumps(doc)}); PR.app.run('toggleNumbering'); await PR.app.render(); }})()", "__shotNum")
        window.evaluate_js("document.getElementById('scroller').scrollTop = 0")
        time.sleep(4.0)
        print("SNAPSHOT numbered state", window.evaluate_js("JSON.stringify({ rev: PR.app.preview.rev, src: (document.querySelector('.preview-page img') || {}).src, loaded: (document.querySelector('.preview-page') || {}).dataset?.loaded, own: PR.app.settings.numberedHeadings })"), flush=True)
        print("SNAPSHOT numbered", snapshot(os.path.join(folder, "shot-numbered.png")) or "ok", flush=True)
        # A Table of Contents (headings still numbered), in the editor and on the typeset page
        js_wait("(async () => { const v = PR.app.view; const t = v.state.doc.firstChild.type.name === 'title' ? v.state.doc.firstChild.nodeSize : 0;"
                " v.dispatch(v.state.tr.insert(t, v.state.schema.nodes.toc.create({ kind: 'contents' }))); await PR.app.render(); })()", "__shotToc")
        window.evaluate_js("document.getElementById('scroller').scrollTop = 0")
        time.sleep(3.0)
        print("SNAPSHOT toc", snapshot(os.path.join(folder, "shot-toc.png")) or "ok", flush=True)
        # Word Count against Nature's limits
        window.evaluate_js("PR.app.run('wordCount')")
        time.sleep(1.0)
        print("SNAPSHOT wordcount", snapshot(os.path.join(folder, "shot-wordcount.png")) or "ok", flush=True)
        window.evaluate_js("document.querySelector('dialog[open]')?.dispatchEvent(new Event('cancel'))")
        time.sleep(0.3)
        # Pasted from Word and from Google Docs (the self-test's samples)
        for which in ("word", "gdocs"):
            js_wait(f"PR.pasteSample('{which}')", "__shotPaste")
            window.evaluate_js("document.getElementById('scroller').scrollTop = 0")
            time.sleep(1.2)
            print(f"SNAPSHOT paste-{which}", snapshot(os.path.join(folder, f"shot-paste-{which}.png")) or "ok", flush=True)
        # Response to Reviewers, from a pasted letter
        window.evaluate_js("PR.app.dirty = false; PR.app.responseToReviewers()")
        time.sleep(0.6)
        letter = ("Reviewer #1 (Remarks to the Author):\\n\\nThe authors describe leaf area syndrome in sunflower.\\n\\n"
                  "1. The sampling in Figure 2 is unclear: how many trees per block were sampled?\\n\\n2. The statistics need more detail.\\n\\n"
                  "Reviewer #2 (Remarks to the Author):\\n\\nMajor comments:\\n1) The shade claim needs more plants.\\n\\n"
                  "Minor comments:\\n- line 45: Helianthus should be italic.")
        window.evaluate_js(f"(() => {{ const t = document.querySelector('dialog[open] .rsp-letter'); t.value = '{letter}'; t.dispatchEvent(new Event('input')); }})()")
        time.sleep(0.4)
        print("SNAPSHOT response-ask", snapshot(os.path.join(folder, "shot-response-ask.png")) or "ok", flush=True)
        window.evaluate_js("document.querySelector('dialog[open] .dialog-buttons button.primary').click()")
        time.sleep(1.5)
        window.evaluate_js("document.getElementById('scroller').scrollTop = 0")
        time.sleep(0.5)
        print("SNAPSHOT response", snapshot(os.path.join(folder, "shot-response.png")) or "ok", flush=True)
        # The Thesaurus pane (PROSE_LIVE=1: Europe PMC and the vocabularies themselves, else stand-ins)
        js_wait("(async () => { PR.app.dirty = false; await PR.app.newDocument(true); const v = PR.app.view; const N = v.state.schema.nodes;"
                " const t = v.state.doc.firstChild.type.name === 'title' ? v.state.doc.firstChild.nodeSize : 0;"
                " v.dispatch(v.state.tr.replaceWith(t, v.state.doc.content.size, N.paragraph.create(null, v.state.schema.text('Gene expression significantly increased in roots.'))));"
                " const P = window.PR; const sel = v.state.selection.constructor; })()", "__shotTh")
        window.evaluate_js("(() => { const v = PR.app.view; const t = v.state.doc.firstChild.type.name === 'title' ? v.state.doc.firstChild.nodeSize : 0;"
                           " const pos = t + 1 + 'Gene expression significantly incr'.length; const $p = v.state.doc.resolve(pos);"
                           " v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.near($p))); PR.app.thesaurus.open(); })()")
        time.sleep(9.0 if os.environ.get("PROSE_LIVE") else 1.5)
        window.evaluate_js("document.querySelector('#thesaurus .th-eg')?.click()")
        time.sleep(4.0 if os.environ.get("PROSE_LIVE") else 0.8)
        print("SNAPSHOT thesaurus", snapshot(os.path.join(folder, "shot-thesaurus.png")) or "ok", flush=True)
        window.evaluate_js("PR.app.thesaurus.close()")
        # Switching templates: bioRxiv's starter, its authors in Document Info and some own styles, to Nature
        js_wait("(async () => { PR.app.dirty = false; PR.app.prefs.last_journal = 'biorxiv_house'; await PR.app.newDocument(true);"
                " PR.app.meta.authors = [{ given: 'First', family: 'Author', affiliation: '1' }];"
                " PR.app.settings.styles = { normal: { size: 12 } }; })()", "__shotSw")
        window.evaluate_js("PR.app.changeJournal('nature')")
        time.sleep(0.8)
        print("SNAPSHOT switch", snapshot(os.path.join(folder, "shot-switch.png")) or "ok", flush=True)
        window.evaluate_js("document.querySelector('dialog[open] .dialog-buttons button')?.click(); PR.app.prefs.last_journal = 'nature'; PR.app.dirty = false")
        # Check for Submission, and the Submission Package's dialog, for bioRxiv's starter as Nature
        time.sleep(0.5)
        js_wait("(async () => { PR.app.dirty = false; PR.app.prefs.last_journal = 'biorxiv_house'; await PR.app.newDocument(true);"
                " PR.app.setJournal('nature'); PR.app.checkPane.open(); })()", "__shotCk")
        time.sleep(0.8)
        print("SNAPSHOT check", snapshot(os.path.join(folder, "shot-check.png")) or "ok", flush=True)
        window.evaluate_js("PR.app.checkPane.close(); PR.app.submissionPackage()")
        time.sleep(0.8)
        print("SNAPSHOT package", snapshot(os.path.join(folder, "shot-package.png")) or "ok", flush=True)
        window.evaluate_js("document.querySelector('dialog[open] .dialog-buttons button')?.click(); PR.app.prefs.last_journal = 'nature'; PR.app.dirty = false")
        # Figures from mosaic: the switch's item for their panel labels, then the figure relabelled for Cell
        js_wait("(async () => { PR.app.dirty = false; PR.app.prefs.last_journal = 'nature'; await PR.app.newDocument(true);"
                " await PR.mosaicFigure(); })()", "__shotLb", 120)
        window.evaluate_js("PR.app.changeJournal('cell')")
        time.sleep(1.5)
        print("SNAPSHOT switch-labels", snapshot(os.path.join(folder, "shot-switch-labels.png")) or "ok", flush=True)
        window.evaluate_js("document.querySelector('dialog[open] .dialog-buttons button.primary')?.click()")
        for _ in range(600):
            time.sleep(0.1)
            if window.evaluate_js("(() => { let c = ''; PR.app.view.state.doc.descendants((n) => { if (n.type.name === 'figure') c = n.attrs.journalCopy; }); return !!c; })()"):
                break
        time.sleep(1.5)
        print("SNAPSHOT relabelled", snapshot(os.path.join(folder, "shot-relabelled.png")) or "ok", flush=True)
        window.evaluate_js("PR.app.setJournal('nature'); PR.app.prefs.last_journal = 'nature'; PR.app.dirty = false")
        # The mini toolbar over two selected words, its highlighter's palette open
        js_wait("(async () => { PR.app.dirty = false; PR.app.prefs.last_journal = 'nature'; await PR.app.newDocument(true); await PR.miniSample(); })()", "__shotMb")
        time.sleep(0.8)
        print("SNAPSHOT minibar", snapshot(os.path.join(folder, "shot-minibar.png")) or "ok", flush=True)
        window.evaluate_js("document.querySelector('.color-palette')?.remove(); PR.app.minibar.hide(); PR.app.dirty = false")
        # A blank prose; a PDF's pages to choose from; the references cited; Print Preview; the grammar
        # pane; the ribbon's Picture, Table and Equation tabs (a figure, a table, an equation clicked)
        for name in ("blank", "pages", "refs", "authoryear", "preview", "grammar", "ribbon-picture", "ribbon-table", "ribbon-equation",
                     "supplement-nature", "supplement-plos", "linked-table", "thesis-chapter", "refcheck", "dark", "dark-white", "theme-modern", "letter", "pdfnotes"):
            js_wait(f"(async () => {{ await PR.scene('{name}'); }})()", f"__shotScene{name.replace('-', '_')}", 60)
            time.sleep(1.2)
            print(f"SNAPSHOT {name}", snapshot(os.path.join(folder, f"shot-{name}.png")) or "ok", flush=True)
            window.evaluate_js("document.querySelector('dialog[open] .dialog-buttons button')?.click(); PR.app.printPreview.close();"
                               " document.body.classList.remove('show-refs'); PR.app.grammarPane.close(); PR.app.ribbon.select('home');"
                               " if (PR.app.prefs.citeView === 'author-year') PR.app.setCiteView('journal');"
                               " PR.app.setJournal('nature'); PR.app.setTheme({ theme: 'light', pageWhite: false, accent: 'blue' });"
                               " PR.app.dirty = false")
        # PROSE_SNAPSHOT_IMPORT=<a .docx> (and _BIB=<a .bib>): importing it, and the report on its citations
        imported = os.environ.get("PROSE_SNAPSHOT_IMPORT")
        if imported:
            if os.environ.get("PROSE_SNAPSHOT_IMPORT_BIB"):
                api.prefs_set({"bib_files": [os.environ["PROSE_SNAPSHOT_IMPORT_BIB"]]})
            window.evaluate_js(f"PR.app.dirty = false; PR.app.importWord({json.dumps(imported)})")
            for _ in range(200):
                time.sleep(0.1)
                if window.evaluate_js("!!document.querySelector('dialog[open] .paperpile-report')"):
                    break
                # (bold lines offered as headings first: left as they are)
                window.evaluate_js("[...document.querySelectorAll('dialog[open] .dialog-buttons button')]"
                                   ".find((b) => b.textContent === 'Leave Them')?.click()")
            time.sleep(0.5)
            print("SNAPSHOT import", snapshot(os.path.join(folder, "shot-import.png")) or "ok", flush=True)

    def threads_now() -> str:
        """Where each of Python's threads is, as tracebacks (for a self-test check that seems stuck)."""
        import traceback
        names = {t.ident: t.name for t in threading.enumerate()}
        return "\n".join(f"-- {names.get(ident, ident)}\n" + "".join(traceback.format_stack(frame)).rstrip()
                         for ident, frame in sys._current_frames().items())

    focuser = []   # (the Qt object that gives the focus, kept while prose runs)

    def focus_window() -> None:
        """Linux (Qt): the window activated and its page given the keyboard focus, as a person's click
        gives them. On the CI's Xvfb screen there's no window manager to do it, and Chromium sends a
        page without the focus no focus or blur events, which the zoom box and font box act on (9 Dec
        2026). Done on Qt's own thread: an object moved there, its signal queued to it (Qt's widgets
        touched from this thread crash it). Said in the output when it can't be."""
        if not sys.platform.startswith("linux") or window.native is None:
            return
        try:
            from qtpy import QtCore, QtWidgets

            class Focuser(QtCore.QObject):
                asked = QtCore.Signal()

                def __init__(self, native):
                    super().__init__()
                    self.native = native
                    self.asked.connect(self.give, QtCore.Qt.ConnectionType.QueuedConnection)

                @QtCore.Slot()
                def give(self):
                    self.native.activateWindow()
                    self.native.raise_()
                    self.native.webview.setFocus()

            f = Focuser(window.native)
            f.moveToThread(QtWidgets.QApplication.instance().thread())
            focuser.append(f)
            f.asked.emit()
        except Exception as exc:   # noqa: BLE001 (the self-test goes on; checks that need the focus say so)
            print(f"SELFTEST couldn't give the window the keyboard focus: {exc!r}", flush=True)

    def smoke_check():
        ready = False
        if sys.platform == "darwin":
            from webview.platforms.cocoa import BrowserView
            from .._labapp.mac import fullspeed, on_main
            on_main(lambda: fullspeed.page(BrowserView.instances[window.uid].webview), 60)
        focused, asked = None, False   # (the focus asked for 2 s in, once the window is there; whether the page has it, said 2 s later)
        limit = int(os.environ.get("PROSE_SMOKE_LIMIT", "120"))   # seconds
        # (PROSE_SMOKE_PROGRESS=1: the check running printed as each starts, for a slow machine's log, the CI's)
        progress, at = bool(os.environ.get("PROSE_SMOKE_PROGRESS")), None
        started = time.monotonic()
        report = started + 30
        dumped = None   # (the check whose Python threads were printed, once, when it was first seen stuck)
        for _ in range(limit * 5):
            time.sleep(0.2)
            try:
                if window.evaluate_js("document.body.dataset.selftest || ''"):
                    ready = True
                    break
                if not asked and time.monotonic() - started > 2:
                    asked = True
                    focus_window()
                if focused is None and time.monotonic() - started > 4:
                    focused = bool(window.evaluate_js("document.hasFocus()"))
                    print(f"SELFTEST the page has the keyboard focus: {'yes' if focused else 'no'}", flush=True)
                if progress:
                    now = window.evaluate_js("document.body.dataset.selftestAt || ''")
                    if now and now != at:
                        at, report = now, time.monotonic() + 60
                        print(f"SELFTEST {time.monotonic() - started:5.0f} s: {now[:110]}", flush=True)
                    elif time.monotonic() > report:   # (no check started, or one still going: how the page is, every 30 s)
                        report += 30
                        print(f"SELFTEST {time.monotonic() - started:5.0f} s: {'still in that check' if now else 'not started'}; " + str(window.evaluate_js(
                            "JSON.stringify({ PR: typeof window.PR, state: document.readyState, errors: (window.__proseErrors || []).slice(-3),"
                            " dialog: (document.querySelector('dialog[open]')?.textContent || '').slice(0, 160) })")), flush=True)
                        if now and now != dumped:   # (what each of Python's threads is doing: a call that never answers shows where)
                            dumped = now
                            print("SELFTEST Python's threads:\n" + threads_now(), flush=True)
            except Exception:   # noqa: BLE001 (still loading)
                pass
        result = window.evaluate_js("JSON.stringify(window.__selftest || null)") if ready else "null"
        errors = window.evaluate_js("JSON.stringify(window.__proseErrors || [])")
        if not ready:
            at = window.evaluate_js("document.body.dataset.selftestAt || '(no check started)'")
            state = window.evaluate_js("JSON.stringify({ loaded: typeof window.PR, ready: document.readyState, "
                                       "url: location.href.split('?')[0], body: document.body.innerText.slice(0, 300) })")
            print(f"SELFTEST still running after {limit} s, at: {at}; {state}", flush=True)
        print("SELFTEST " + str(result), flush=True)
        print("ERRORS " + str(errors), flush=True)
        # (PROSE_SMOKE_CHECKS_ONLY=1: the editor's checks alone, not the Mac's window checks after them:
        # tools/selftest_alone.py, a launch per check)
        if os.environ.get("PROSE_SMOKE_CHECKS_ONLY"):
            ready = False
        if ready and sys.platform == "darwin":
            try:   # the title bar's name: double-click to rename, right-click for its menu
                import tempfile

                from . import mactitle
                with tempfile.TemporaryDirectory() as folder:
                    got = mactitle.smoke(window, folder)
                print("TITLEBAR " + json.dumps(got), flush=True)
            except Exception as exc:   # noqa: BLE001 (reported, not raised)
                print(f"TITLEBAR failed: {exc}", flush=True)
        if ready and sys.platform == "darwin":
            try:   # Liquid Glass: the system's glass behind the page at each level, Off solid again
                from .._labapp.mac import glass as macglass
                print("GLASS " + json.dumps(macglass.smoke(window, window.evaluate_js("PR.app.glass?.state?.effective || 'standard'"))), flush=True)
                window.evaluate_js("PR.app.glass?.apply()")   # (the page's own tint back on the title bar)
            except Exception as exc:   # noqa: BLE001 (reported, not raised)
                print(f"GLASS failed: {exc}", flush=True)
        if ready and sys.platform == "darwin":
            try:   # a window back on screen redraws itself and says so in the log (_labapp/mac/redraw.py)
                import tempfile

                from .._labapp.mac import redraw
                with tempfile.TemporaryDirectory() as folder:
                    print("RETURN " + json.dumps(redraw.smoke(window, folder)), flush=True)
            except Exception as exc:   # noqa: BLE001 (reported, not raised)
                print(f"RETURN failed: {exc}", flush=True)
        if ready and sys.platform == "darwin":
            try:   # several windows: one per document, Finder documents, closing one
                print("WINDOWS " + json.dumps(windows_smoke()), flush=True)
            except Exception as exc:   # noqa: BLE001 (reported, not raised)
                print(f"WINDOWS failed: {exc!r}", flush=True)
        if os.environ.get("PROSE_SNAPSHOT") and ready:
            try:
                show_states(api.selftest_dir())
            except Exception as exc:   # noqa: BLE001 (pictures are a convenience)
                print(f"SNAPSHOT failed: {exc}", flush=True)
        api.quit()

    def windows_smoke() -> dict:
        """Documents in windows of their own, from the first (hidden) window, left as it was: Open
        in another window; the same file again brings that window back; a document sent as the
        Finder sends it; File ▸ New; closing a window closes its document."""
        from . import macopen
        results = []

        def check(name, ok):
            results.append({"name": name, "ok": bool(ok)})

        def wait(cond, seconds=15.0):
            for _ in range(int(seconds * 10)):
                try:
                    if cond():
                        return True
                except Exception:   # noqa: BLE001 (a window still opening)
                    pass
                time.sleep(0.1)
            return False

        def others():
            return [w for k, w in sorted(api._windows.items(), key=lambda kv: int(kv[0])) if w is not window]

        api.prefs_set({"user_name": "Self-test"})   # (new windows would ask, with a fresh settings folder)
        folder = api.selftest_dir()
        doc_a = os.path.join(folder, "selftest.prose")
        doc_b = os.path.join(folder, "selftest-window-b.prose")
        if not os.path.exists(doc_a):
            # (some of the editor's checks run alone, PROSE_SELFTEST_ONLY: the save check that writes
            # it didn't run; a small document of its own instead)
            import tempfile

            from .. import docfile, journals
            with tempfile.TemporaryDirectory() as assets:
                docfile.save(doc_a, "# Introduction\n\nA document for the window checks.\n", {"comments": {}}, [],
                             {"journal": journals.DEFAULT}, assets, [])
        import shutil
        shutil.copyfile(doc_a, doc_b)
        window.evaluate_js("PR.app.touched = true")   # (the first window isn't blank)
        n_docs = len(api.workspaces)
        window.evaluate_js(f"PR.app.openPath({json.dumps(doc_a)})")
        ok = wait(lambda: len(others()) == 1 and others()[0].evaluate_js("PR.app.path || ''") == doc_a)
        check("Open: the document in a window of its own", ok)
        second = others()[0] if others() else None
        # (waited for: the editor says what it has open just after it has opened it)
        check("its window knows its document", ok and wait(lambda: api._win_state.get(
            next(k for k, w in api._windows.items() if w is second), {}).get("path") == os.path.realpath(doc_a), 5.0))
        window.evaluate_js(f"PR.app.openPath({json.dumps(doc_a)})")
        time.sleep(1.5)
        check("the same file again: that window, not another", len(others()) == 1)
        sent = macopen.send_open([doc_b])
        ok = sent and wait(lambda: any(w.evaluate_js("PR.app.path || ''") == doc_b for w in others()))
        check("a document sent as the Finder sends it opens in a window of its own", ok)
        window.evaluate_js("PR.app.run('new')")
        ok = wait(lambda: len(others()) == 3 and others()[-1].evaluate_js("document.querySelector('dialog[open] h2')?.textContent || ''") == "New Document")
        newest = others()[-1] if others() else None
        if newest is not None:
            newest.evaluate_js("document.querySelector('dialog[open]')?.dispatchEvent(new Event('cancel'))")
        check("File ▸ New: a window of its own, asking which journal", ok and wait(lambda: newest.evaluate_js("PR.app.name") == "Untitled"))
        # Compare: the comparison in a window of its own
        window.evaluate_js(f"PR.app.compareWith({json.dumps(doc_b)})")
        wait(lambda: window.evaluate_js("!!document.querySelector('dialog[open] .compare-ask')"))
        window.evaluate_js("document.querySelector('dialog[open] .dialog-buttons button.primary').click()")
        ok = wait(lambda: len(others()) == 4 and "compared with" in (others()[-1].evaluate_js("PR.app.name") or ""))
        check("Compare: the comparison in a window of its own", ok)
        # Response to Reviewers: in a window of its own (a saved manuscript's: a file beside it, linked;
        # where it goes given, so there's no save box)
        resp = os.path.join(api.selftest_dir(), f"windows-response-{os.getpid()}.prose")
        window.evaluate_js(f"PR.app.responsePathForTest = {json.dumps(resp)}; PR.app.responseToReviewers()")
        wait(lambda: window.evaluate_js("!!document.querySelector('dialog[open] .rsp-letter')"))
        window.evaluate_js("(() => { const t = document.querySelector('dialog[open] .rsp-letter'); t.value = 'Reviewer 1:\\n1. A point.'; "
                           "t.dispatchEvent(new Event('input')); document.querySelector('dialog[open] .dialog-buttons button.primary').click(); })()")
        ok = wait(lambda: len(others()) == 5 and "Response to Reviewers" in (others()[-1].evaluate_js("PR.app.name") or "")
                  or "windows-response" in (others()[-1].evaluate_js("PR.app.name") or "") if len(others()) == 5 else False)
        window.evaluate_js("delete PR.app.responsePathForTest")
        check("Response to Reviewers: in a window of its own", ok)
        # A document from the Finder that starts prose: opened straight away, no blank document made
        # (and typeset) before it (app.js start). A window as prose's first is, with the document waiting
        doc_c = os.path.join(folder, "selftest-window-c.prose")
        shutil.copyfile(doc_a, doc_c)
        asked = []
        for name in ("new_document", "journal_starter"):
            real = getattr(api, name)
            setattr(api, name, lambda *a, _real=real, _name=name, **k: (asked.append(_name), _real(*a, **k))[1])
        with api._win_lock:
            api._launch_docs, api._launch_taken = [doc_c], False
        try:
            make_window(None)
            ok = wait(lambda: others()[-1].evaluate_js("PR.app.path || ''") == doc_c, 30.0)
            # (and its window knows it, so closing the window closes it: the check after this one)
            ok = ok and wait(lambda: any(st.get("path") == os.path.realpath(doc_c) for st in list(api._win_state.values())), 10.0)
        finally:
            for name in ("new_document", "journal_starter"):
                api.__dict__.pop(name, None)
        check("a document from the Finder that starts prose opens with no blank document made first", ok and not asked)
        before = len(api.workspaces)
        for w in others():
            w.confirm_close = False
            w.destroy()
        ok = wait(lambda: not others())
        check("closing windows closes their documents", ok and wait(lambda: len(api.workspaces) == n_docs) and before > n_docs)
        check("the first window is as it was", window.evaluate_js("PR.app.path || ''") != doc_b)
        failed = [r["name"] for r in results if not r["ok"]]
        return {"passed": len(results) - len(failed), "total": len(results), "failed": failed}

    if smoke:
        webview.start(smoke_check, localization=wording)
    else:
        webview.start(debug=bool(os.environ.get("PROSE_DEBUG")), localization=wording)
    # Quitting: remove the working folders and leave without Python's own teardown. That teardown
    # closes the PDF library (pypdfium2's atexit) while a web server thread may still be drawing a
    # page picture or figure preview, which crashed prose on quit ("prose quit unexpectedly").
    # Nothing else needs it: documents are saved or discarded before the window closes, nothing
    # saves in the background, and the library's atexit only frees memory.
    # The recovery copies go too: the documents were saved, or closed without saving when asked
    # (Restart Now keeps them: they're offered back when the new version opens). First, a
    # downloaded update starts installing (os._exit skips anything left to run at exit).
    from .. import recovery
    leaving()
    api.close_all()
    # (History's background work, a save's checkpoint upkeep or a backup, stopped where it safely can
    # and its store closed, at most about 5 s; False, something still going, ends with prose)
    try:
        api.history_close()
    except Exception:   # noqa: BLE001 (quitting goes on)
        pass
    if not api.restart_asked:
        recovery.discard_all_mine()
    if instance is not None:
        singleinstance.release(instance)
    applink.release(link)
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(0)


if __name__ == "__main__":
    sys.exit(run_app(sys.argv[1] if len(sys.argv) > 1 else None))
