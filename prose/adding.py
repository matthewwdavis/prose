"""Figure files added to a document as one job (Insert ▸ Figure, a drop of one file or many, a paste of
files copied in the Finder, Replace Picture, Replace Figure File): each file read into the document's
assets (a mosaic document drawn by mosaic first: mosaicdocs.py), its size and crop found and its
first pictures drawn, in the background, with how far it has got for the editor's progress bar
(file k of n, the file's name, the stage it's at) and a Cancel that stops it.

Cancel leaves nothing behind: the assets the job wrote are taken out again (Workspace.discard_fresh),
except one another add still running holds too, and never one that was there before. The editor
places the figures only once the job is done, in one step (editor/src/addfigs.js)."""
from __future__ import annotations

import os
import time

from . import exporting, mosaicdocs

STALE = "“{name}” is still being saved. Wait until it has finished saving, then add it again."
UNREADABLE = ("prose couldn't read “{name}”. Check that it opens in the program that made it, save it again there, "
              "and add it once more.")


class AddProgress(exporting.Progress):
    """An add's progress: the export's (a bar in stages, drifting while a program works, Cancel
    stopping a running program), with the file it's on (k of n, its name). slow: seconds each
    stage waits first (the self-test's slowed add, Api.selftest_slow_adds)."""

    def __init__(self, n: int, slow: float = 0.0):
        super().__init__()
        self.k, self.n, self.name = 0, n, ""
        self.slow = float(slow or 0)

    def file(self, k: int, name: str) -> exporting.Progress:
        """The k-th file (from 0) begun: its stages cover its share of the bar."""
        self.k, self.name = k, name
        return self.within(k / self.n, (k + 1) / self.n)

    def begin(self, step: str, lo: float, hi: float) -> None:
        super().begin(step, lo, hi)
        end = time.monotonic() + self.slow
        while time.monotonic() < end:
            self.check()
            time.sleep(0.03)
        self.check()


def plain_error(exc: BaseException, name: str) -> str:
    """What to tell someone when a file couldn't be added: prose's own words (a ValueError it
    raised: not a picture it places, no mosaic, a file that's gone), else what to do."""
    if isinstance(exc, mosaicdocs.NotReady):
        return STALE.format(name=name)
    if type(exc) is ValueError and str(exc):
        return str(exc)
    return UNREADABLE.format(name=name)


def run(ws, items: list[dict], progress: AddProgress, log=None) -> dict:
    """Each item ({"path", "name"?, "original": False to keep no link to the file (a pasted one)})
    added to ws: {"figures": [{"ok": True, "fresh": [assets this add wrote], ...add_figure's} or
    {"ok": False, "name", "error" (plain words)}], in order}. Cancelled (exporting.Cancelled):
    whatever it wrote taken out again. log: where the detail of a failure goes."""
    made_all: list[str] = []
    out = []
    try:
        for k, it in enumerate(items):
            path = it["path"]
            name = it.get("name") or os.path.basename(path)
            part = progress.file(k, name)
            made: list[str] = []
            try:
                info = ws.add_figure(path, 1, part, made=made)
            except exporting.Cancelled:
                made_all += made
                raise
            except Exception as exc:   # noqa: BLE001 (said in plain words; the detail logged)
                ws.discard_fresh(made)   # (a file read in before its preview failed: not left behind)
                if log is not None:   # (the file's name and folder left out, as a problem report leaves them out)
                    detail = str(exc).replace(path, "<file>").replace(os.path.dirname(path), "<folder>").replace(name, "<file>")
                    log(f"adding a figure ({os.path.splitext(name)[1].lower() or 'no extension'}) failed: {exc.__class__.__name__}: {detail}")
                out.append({"ok": False, "name": name, "error": plain_error(exc, name)})
                continue
            made_all += made
            if it.get("original") is False:
                info["original"] = None
            out.append({"ok": True, "name": name, "fresh": made, **info})
        progress.k = len(items) - 1
        progress.check()
    except exporting.Cancelled:
        ws.discard_fresh(made_all)
        raise
    return {"figures": out}
