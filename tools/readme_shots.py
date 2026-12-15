"""The README's pictures, light and dark, taken in the real Mac window (glass and all).

    python tools/readme_shots.py [light|dark] [window|cite|history]   (Mac only; writes docs/images/readme-<picture>-<theme>.png)

    window   the sample document prose opens the first time (a short made-up paper), in Pages Beside
    cite     Insert Citation over a made-up manuscript, searching a made-up archive library, two papers
             gathered to be cited together
    history  File ▸ History… on the same manuscript: checkpoints over twelve days, some with notes

With no picture named, all three are taken; with no theme named, both.

Each picture is a run of prose itself (in a process of its own), with a scratch PROSE_HOME,
PROSE_CACHE and ARCHIVE_HOME: your own settings, documents, History and archive libraries are never
read or touched, Zotero is never asked (its address is pointed at a closed port), and the manuscript,
its references and its history are made up here. The window is taken as the screen shows it over a
soft backdrop, its shadow included. Only prose's own windows are in the picture (other apps' windows
and the desktop never are), but the window comes to the front for a few seconds while each picture
is taken, and the screen must be on and unlocked. The window is 1440 x 880 points: the screen needs
to be at least 1500 x 950 points. A picture that came back blank is named at the end: take that one
again.
"""
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "images")
PAD = 30                     # points of backdrop around the window
FRAME = (36, 34, 1440, 880)  # the window's place and size on the screen, in points
WIDTH = 1600                 # the saved picture's width in pixels
SETTLE = 14.0                # seconds for the pages to be typeset beside the text
KINDS = ("window", "cite", "history")
BACKDROP = {
    "light": "linear-gradient(135deg, #d9e6f6 0%, #eef1f6 50%, #f3e3ec 100%)",
    "dark": "linear-gradient(135deg, #1c2638 0%, #23232b 50%, #33222e 100%)",
}
DOC_NAME = "Shade and sunflower growth"
DAY = 24 * 3600


def _capture(window, path: str, behind: str) -> bool:
    """The window and a backdrop window of our own just behind it, PAD points around, as a PNG."""
    import AppKit
    import Quartz
    import WebKit
    from prose._labapp.mac import glass as macglass, on_main
    nswindow, _ = macglass._views(window)
    made = {}

    def put_behind():
        f = nswindow.frame()
        back = AppKit.NSWindow.alloc().initWithContentRect_styleMask_backing_defer_(
            AppKit.NSMakeRect(f.origin.x - 2 * PAD, f.origin.y - 2 * PAD, f.size.width + 4 * PAD, f.size.height + 4 * PAD),
            0, AppKit.NSBackingStoreBuffered, False)
        back.setReleasedWhenClosed_(False)
        view = WebKit.WKWebView.alloc().initWithFrame_configuration_(back.contentView().bounds(), WebKit.WKWebViewConfiguration.alloc().init())
        view.loadHTMLString_baseURL_(f"<body style='margin:0;height:100vh;background:{behind}'></body>", None)
        back.setContentView_(view)
        back.orderWindow_relativeTo_(AppKit.NSWindowBelow, nswindow.windowNumber())
        made["back"] = back

    def shoot():
        f = nswindow.frame()
        top = AppKit.NSScreen.screens()[0].frame().size.height
        rect = Quartz.CGRectMake(f.origin.x - PAD, top - f.origin.y - f.size.height - PAD, f.size.width + 2 * PAD, f.size.height + 2 * PAD)
        image = Quartz.CGWindowListCreateImageFromArray(rect, [nswindow.windowNumber(), made["back"].windowNumber()],
                                                        Quartz.kCGWindowImageBestResolution)
        made["ok"] = image is not None and bool(AppKit.NSBitmapImageRep.alloc().initWithCGImage_(image)
                                                .representationUsingType_properties_(AppKit.NSBitmapImageFileTypePNG, None)
                                                .writeToFile_atomically_(path, True))
        made["back"].orderOut_(None)

    on_main(put_behind)
    time.sleep(2.0)
    on_main(shoot)
    return bool(made.get("ok"))


# The made-up manuscript, library and history ------------------------------------------------------

# Made-up papers (authors, titles and DOIs all invented; 10.5555 is Crossref's prefix for examples),
# in the made-up archive library the cite picture searches
PAPERS = {
    "shade": ("Shade avoidance in sunflower seedlings: stem elongation under low red to far-red light",
              [("Moreno", "Lucía"), ("Halvorsen", "Erik")], 2021, "Plant, Cell & Environment"),
    "canopy": ("Canopy shade and the timing of flowering in annual sunflowers",
               [("Okafor", "Chidi"), ("Lindqvist", "Maja"), ("Tanaka", "Ren")], 2019, "New Phytologist"),
    "light": ("Light quality, not quantity, drives early height growth under partial shade",
              [("Haddad", "Rania"), ("Kim", "Su-jin")], 2023, "Journal of Experimental Botany"),
    "leaf": ("Leaf angle and shade tolerance across thirty sunflower lines",
             [("Novak", "Petra"), ("Mensah", "Kofi")], 2020, "Field Crops Research"),
    "phyb": ("Phytochrome B and the response of stems to neighbouring plants",
             [("Laurent", "Camille"), ("Ibrahim", "Yusuf"), ("Park", "Ji-ho")], 2018, "The Plant Cell"),
    "roots": ("Roots under shade: carbon allocation in light-limited sunflowers",
              [("Fischer", "Anna"), ("Silva", "Tiago")], 2022, "Annals of Botany"),
    "yield": ("Seed yield of sunflower hybrids grown beneath a tree canopy",
              [("Petrov", "Ivan"), ("Achebe", "Ngozi")], 2024, "Agronomy Journal"),
    "model": ("A simple growth model for plants in fluctuating shade",
              [("Russo", "Marco"), ("Chen", "Wei")], 2017, "Ecological Modelling"),
}

INTRO = """# Introduction

Plants grown in shade grow taller and thinner than plants in full sun, a response to the lower ratio
of red to far-red light under leaves [@{phyb}; @{shade}]. In sunflower the response is strong in the
first weeks after sowing [@{light}]."""
PARAS = [
    """Whether the taller stems of shaded seedlings carry on into taller plants is less clear. Most
studies measured seedlings for a few days only [@{shade}], or grew plants under a canopy where shade
and water could not be told apart [@{yield}].""",
    """# Results

Shaded plants were shorter after four weeks: 38 cm on average, against 52 cm in full sun
(@fig-heights). Their stems were thinner, and their leaves held more steeply [@{leaf}].

![Shoot height of sunflowers grown in shade and in full sun, four weeks after sowing (made-up data).
Each bar is the mean of 12 plants.](assets/FIGURE){{#fig-heights page="1" width="WIDTHmm" height="HEIGHTmm" alt="Bar chart: sunflowers grown in shade reached a mean of 38 cm, those in full sun 52 cm."}}""",
    """Roots grew less in shade than shoots did, as carbon went to the stem first [@{roots}].""",
    """# Discussion

Shade made sunflowers taller at first and shorter later. A growth model with light as its only
input reproduces both [@{model}].""",
]
# The Methods, a sentence more at each checkpoint of the history picture (so no two are the same)
METHODS = [
    "Seeds were sown in 2 L pots of a peat and sand mix.",
    "Half the pots stood under a frame of green shade cloth, half in full sun.",
    "The cloth let through 40% of the light and lowered its ratio of red to far-red.",
    "Pots were watered every second day and turned once a week.",
    "Twelve plants were grown in each treatment.",
    "Height was measured from the soil to the tip of the shoot.",
    "Each plant was measured once a week for four weeks.",
    "The means were compared with a two-sided t-test.",
]


def _manuscript(keys: dict, n: int, fig: dict, m: int = len(METHODS)) -> str:
    """The made-up manuscript with its first n paragraphs after the introduction and m sentences of
    its Methods (n and m: how far the draft has got)."""
    md = "\n\n".join([INTRO] + PARAS[:n] + (["# Methods\n\n" + " ".join(METHODS[:m])] if m else [])).format(**keys)
    return (f"---\ntitle: {DOC_NAME}\n---\n\n" + md.replace("FIGURE", fig["asset"])
            .replace("WIDTH", f"{fig['width']}").replace("HEIGHT", f"{fig['height']}") + "\n")


def _figure() -> dict:
    """The sample document's figure (samples/figure.typ, drawn by Typst) in a workspace of its own."""
    import typst
    from prose.workspace import Workspace
    ws = Workspace()
    pdf = os.path.join(ws.dir, "figure.pdf")
    with open(pdf, "wb") as fh:
        fh.write(typst.compile(os.path.join(ROOT, "prose", "samples", "figure.typ"), format="pdf"))
    info = ws.add_figure(pdf)
    os.remove(pdf)
    return {**info, "assets": ws.assets}


def _made(tmp: str, kind: str) -> str:
    """The made-up archive library (in the scratch ARCHIVE_HOME), the manuscript citing it, and for
    the history picture its checkpoints; the manuscript's path."""
    from prose import docfile, pandoc_io
    from prose._labapp.references import documents, locate
    from prose._labapp.references.store import Library
    home = os.environ["ARCHIVE_HOME"]
    if not os.path.realpath(home).startswith(os.path.realpath(tmp)):
        raise SystemExit("ARCHIVE_HOME isn't this run's scratch folder: nothing made")
    lib_id = str(uuid.uuid4())
    path = os.path.join(home, "libraries", lib_id, "repo")
    lib = Library.create(path, "My Library", library_id=lib_id)
    made = {}
    for i, (k, (title, authors, year, journal)) in enumerate(PAPERS.items()):
        csl = {"type": "article-journal", "title": title, "author": [{"family": f, "given": g} for f, g in authors],
               "issued": {"date-parts": [[year]]}, "container-title": journal, "volume": str(10 + i),
               "page": f"{100 + 17 * i}-{112 + 17 * i}", "DOI": f"10.5555/readme.{k}"}
        made[k] = lib.add(csl)
    lib.checkpoint("Added the papers")
    locate.register({"id": lib_id, "name": "My Library", "path": path, "remote": None, "sync": False, "kind": "personal"})
    keys = {k: v["key"] for k, v in made.items()}
    fig = _figure()
    cited = [k for k in PAPERS if k != "canopy"]   # (one left to find in the cite picture)
    refs = [documents.carried(lib.get(made[k]["id"]), lib_id) for k in cited]
    doc = os.path.join(tmp, "Manuscript", f"{DOC_NAME}.pwf")
    os.makedirs(os.path.dirname(doc), exist_ok=True)
    settings = {"id": uuid.uuid4().hex, "journal": "nature"}
    md = _manuscript(keys, len(PARAS), fig)
    docfile.save(doc, md, {"comments": {}}, refs, settings, fig["assets"], [fig["asset"]], pandoc_io.md_to_json(md))
    if kind == "history":
        _history(doc, settings, refs, keys, fig)
    return doc


def _history(doc: str, settings: dict, refs: list, keys: dict, fig: dict) -> None:
    """The manuscript's checkpoints over twelve days, as History keeps them (in the scratch PROSE_HOME)."""
    from prose import history, pandoc_io
    service = history.make_service(lambda: {}, lambda _changes: None)
    now = time.time()
    # (days ago, hour, paragraphs, Methods sentences, kind, note): one a day at most before today, as
    # History's thinning would leave them, each a little further on than the one before
    plan = [(12, 10.2, 0, 1, "save", None), (11, 16.5, 1, 1, "save", None), (9, 11.1, 2, 2, "named", "First full draft"),
            (8, 15.7, 2, 3, "save", None), (6, 9.4, 3, 3, "save", None), (5, 17.5, 3, 4, "named", "Sent to co-authors"),
            (3, 14.2, 4, 4, "combine", "Sam's changes combined"), (2, 10.8, 4, 5, "save", None),
            (1, 18.1, 4, 6, "save", None), (0, None, 4, 7, "editing", None), (0, None, 4, 8, "save", None)]
    today = time.localtime(now)
    for days, hour, n, m, kind, note in plan:
        if hour is None:   # (today: the last two hours)
            t = now - (5400 if kind == "editing" else 1200)
        else:
            midnight = time.mktime((today.tm_year, today.tm_mon, today.tm_mday, 0, 0, 0, 0, 0, -1))
            t = midnight - days * DAY + hour * 3600
        md = _manuscript(keys, n, fig, m)
        pandoc = pandoc_io.md_to_json(md)
        files = history.files({"pandoc": pandoc, "review": {"comments": {}}, "references": refs,
                               "assets": [fig["asset"]] if n >= 2 else []}, settings, fig["assets"])
        service.store.checkpoint(settings["id"], files, kind="named" if kind == "combine" else kind, note=note,
                                 named=bool(note), t=t, name=DOC_NAME, path=doc, words=len(md.split()))
    service.close()


# In the app --------------------------------------------------------------------------------------

def _js(w, code: str):
    try:
        return w.evaluate_js(code)
    except Exception:   # noqa: BLE001 (the page is busy or still loading)
        return None


def _until(w, code: str, seconds: float = 60) -> bool:
    end = time.time() + seconds
    while time.time() < end:
        if _js(w, code):
            return True
        time.sleep(0.25)
    raise RuntimeError(f"waited {seconds:.0f} s for: {code}")


def _drive(raw: str, behind: str, kind: str, doc: str | None) -> None:
    """In the app (a thread beside its main loop): wait for it, open the manuscript, place the window,
    open what the picture shows, take it."""
    import AppKit
    import webview
    from PIL import Image
    from prose._labapp.mac import glass as macglass, on_main
    ok = False
    try:
        while not webview.windows:
            time.sleep(0.2)
        w = webview.windows[0]
        _until(w, "!!(window.PR && PR.app && document.body.classList.contains('ready'))", 120)
        if doc:
            time.sleep(2.0)
            threading.Thread(target=_js, args=(w, f"PR.app.dirty = false; PR.app.openPath({json.dumps(doc)})"), daemon=True).start()
            _until(w, f"PR.app.name === {json.dumps(DOC_NAME)}", 60)
        nsw, _ = macglass._views(w)
        on_main(lambda: (nsw.setFrame_display_(AppKit.NSMakeRect(*FRAME), True),
                         AppKit.NSApp.activateIgnoringOtherApps_(True), nsw.makeKeyAndOrderFront_(None)))
        time.sleep(SETTLE)   # (the pages typeset for the new width, the figures drawn)
        if kind == "cite":
            threading.Thread(target=_js, args=(w, "PR.app.insertCitation()"), daemon=True).start()
            _until(w, "!!document.querySelector('dialog[open] .cite-picker input')")
            _js(w, "const i = document.querySelector('dialog[open] .cite-picker input'); i.value = 'shade'; "
                   "i.dispatchEvent(new Event('input', { bubbles: true }))")
            _until(w, "document.querySelectorAll('dialog[open] .cite-row').length >= 5", 30)
            time.sleep(1.5)
            # (two papers gathered, as two clicks do: the paper not yet cited, then one more)
            _js(w, "const rows = [...document.querySelectorAll('dialog[open] .cite-row')]; "
                   "const pick = (r) => r && r.dispatchEvent(new MouseEvent('mousedown', { button: 0, detail: 1, bubbles: true })); "
                   "pick(rows.find((r) => /timing of flowering/.test(r.textContent))); "
                   "pick(rows.find((r) => /Light quality/.test(r.textContent)))")
            _until(w, "document.querySelectorAll('dialog[open] .cite-row.chosen').length === 2", 10)
            time.sleep(1.5)
        elif kind == "history":
            threading.Thread(target=_js, args=(w, "PR.app.openHistory()"), daemon=True).start()
            _until(w, "document.querySelectorAll('dialog[open] .labapp-history-row').length >= 8", 30)
            time.sleep(1.0)
            _js(w, "[...document.querySelectorAll('dialog[open] .labapp-history-row')]"
                   ".find((r) => /Sent to co-authors/.test(r.textContent))?.click()")
            time.sleep(2.0)
        for _ in range(3):   # (a capture can come back empty while the screen redraws: tried again)
            ok = _capture(w, raw, behind) and Image.open(raw).getextrema()[3][1] > 0
            if ok:
                break
            time.sleep(3)
    except Exception:   # noqa: BLE001 (said, then the app closes)
        import traceback
        traceback.print_exc(file=sys.stdout)   # (prose may keep stderr for its log)
    finally:
        print("SHOT", "ok" if ok else "failed", flush=True)
        os._exit(0)


def _app(theme: str, kind: str, raw: str, tmp: str) -> None:
    """One run of prose (in a process of its own) for one picture in one theme."""
    sys.path.insert(0, ROOT)
    from prose import citations
    citations.ZOTERO = "http://127.0.0.1:9/api"   # (Zotero's own library is never asked)
    doc = _made(tmp, kind) if kind in ("cite", "history") else None
    from prose.app import window
    threading.Thread(target=_drive, args=(raw, BACKDROP[theme], kind, doc), daemon=True).start()
    window.run_app()


def main() -> int:
    if sys.platform != "darwin":
        print("The README's pictures are taken on a Mac.")
        return 1
    if len(sys.argv) == 6 and sys.argv[1] == "--app":   # (the child process)
        _app(sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5])
        return 0
    from PIL import Image
    failed = []
    # (the Python the installed app runs: on macOS 26 and later a copy marked as made for this macOS,
    # packaging.app_python's, so the picture has today's window buttons and title bar)
    marked = os.path.realpath(sys.executable) + "-app"
    python = marked if os.access(marked, os.X_OK) else sys.executable
    themes = [t for t in ("light", "dark") if t in sys.argv[1:]] or ["light", "dark"]
    kinds = [k for k in KINDS if k in sys.argv[1:]] or list(KINDS)
    with tempfile.TemporaryDirectory(prefix="prose-readme-shots-") as tmp:
        for kind in kinds:
            for theme in themes:
                run_dir = os.path.join(tmp, f"{kind}-{theme}")
                home, cache, archive = (os.path.join(run_dir, x) for x in ("home", "cache", "archive"))
                raw = os.path.join(run_dir, "shot.png")
                for d in (home, cache, archive):
                    os.makedirs(d)
                # A first start, as anyone's (the window picture: the sample document opens by
                # itself); a name is set so it doesn't ask, and Pages Beside's first-time hint is
                # taken as seen. The other pictures open the made-up manuscript instead. (The settings
                # file written here would make prose take it for an earlier user's and say History is
                # on now: that notice is taken as given.)
                with open(os.path.join(home, "prefs.json"), "w", encoding="utf-8") as fh:
                    json.dump({"user_name": "Example Author", "theme": theme, "besideHint": True,
                               "history": {"told_default": True},
                               **({} if kind == "window" else {"sample_shown": True})}, fh)
                env = dict(os.environ, PROSE_HOME=home, PROSE_CACHE=cache, ARCHIVE_HOME=archive,
                           PROSE_NO_UPDATES="1", PROSE_LIBRARY_OFF="1")
                try:
                    run = subprocess.run([python, os.path.abspath(__file__), "--app", theme, kind, raw, run_dir], env=env,
                                         capture_output=True, text=True, timeout=300)
                    out, err = run.stdout, run.stderr
                except subprocess.TimeoutExpired as exc:
                    out, err = str(exc.stdout or ""), str(exc.stderr or "")
                if "SHOT ok" not in out:
                    print(f"{kind} {theme}: no picture\n{out[-3000:]}\n{err[-2000:]}")
                    failed.append(f"{theme} {kind}")
                    continue
                im = Image.open(raw).convert("RGB")   # (the backdrop fills it: no see-through parts)
                im = im.resize((WIDTH, round(im.height * WIDTH / im.width)), Image.LANCZOS)
                dest = os.path.join(OUT, f"readme-{kind}-{theme}.png")
                im.save(dest, optimize=True)
                print(f"{kind} {theme}: {os.path.relpath(dest, ROOT)}")
    if failed:
        print("Take these again: " + "; ".join(f"python tools/readme_shots.py {f}" for f in failed))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
