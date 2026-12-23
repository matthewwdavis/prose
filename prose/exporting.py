"""Exports: PDF (Typst, exactly the pages on screen), Word (for co-authors and journals that want
it) and a LaTeX package in the journal's own template (for journals that take LaTeX).

PDF and LaTeX show the text as if every tracked change were accepted; Word keeps tracked
changes and comments as Word's own.
"""
from __future__ import annotations

import contextlib
import copy
import errno
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
import zipfile

from . import latexlook, pandoc_io, templatefiles, xlsx
from .journals import current_key, document_font, document_styles, heading_numbering, journal, latex_text, running_head, stated_font
from .longwords import breakable_bib


class Cancelled(Exception):
    """An export stopped with its panel's Cancel."""


class Progress:
    """How far an export has got, for its panel: the fraction of the bar and the step it's on.
    Each step covers part of the bar (begin) and moves within it as the work reports (part); while
    a program runs, the bar drifts slowly on towards its next mark, so it never looks stuck. Cancel
    is checked between steps, and stops a running program (Tectonic)."""

    def __init__(self, on_change=None):
        self.fraction, self.step = 0.0, ""
        self.cancelled = False
        self.proc = None                 # a program running for the export, stopped by cancel()
        self._lo, self._hi = 0.0, 0.0
        self._drift = None               # (fraction to drift towards, since when)
        self.on_change = on_change       # (tests) called with (fraction, step) at each change

    def begin(self, step: str, lo: float, hi: float) -> None:
        """A step, covering lo..hi of the bar."""
        self.check()
        self.step, self._lo, self._hi = step, lo, hi
        self._set(lo, None)

    def part(self, f: float, drift_to: float | None = None, step: str | None = None) -> None:
        """f of the way through the current step; drift_to: drift on towards that while waiting."""
        if step:
            self.step = step
        span = self._hi - self._lo
        self._set(self._lo + span * max(0.0, min(1.0, f)),
                  None if drift_to is None else self._lo + span * max(0.0, min(1.0, drift_to)))

    def _set(self, value: float, drift: float | None) -> None:
        self.fraction = max(self.fraction, self.shown(), value)   # never backwards
        self._drift = (drift, time.monotonic()) if drift is not None and drift > self.fraction else None
        if self.on_change:
            self.on_change(self.fraction, self.step)

    def shown(self) -> float:
        """The fraction to show now, drifting towards the next mark while a program works."""
        if self._drift is None:
            return self.fraction
        target, since = self._drift
        return self.fraction + (target - self.fraction) * (1 - math.exp(-(time.monotonic() - since) / 3.0))

    def check(self) -> None:
        if self.cancelled:
            raise Cancelled()

    def cancel(self) -> None:
        self.cancelled = True
        proc = self.proc
        if proc is not None and proc.poll() is None:
            proc.terminate()

    def within(self, lo: float, hi: float, prefix: str = "") -> "Progress":
        """A part of this export (its main file, then its supplement; one file of a package) as an
        export of its own: its steps cover lo..hi of this bar, named "<prefix><step>"; Cancel
        reaches it."""
        return _Within(self, lo, hi, prefix)


class _Within(Progress):
    """Progress.within: steps mapped into a part of the bar of the export it's part of."""

    def __init__(self, parent: Progress, lo: float, hi: float, prefix: str):
        self.parent, self.lo, self.hi, self.prefix = parent, lo, hi, prefix

    @property
    def cancelled(self) -> bool:
        return self.parent.cancelled

    @property
    def proc(self):
        return self.parent.proc

    @proc.setter
    def proc(self, value) -> None:
        self.parent.proc = value

    @property
    def step(self) -> str:
        return self.parent.step

    def begin(self, step: str, lo: float, hi: float) -> None:
        span = self.hi - self.lo
        self.parent.begin(self.prefix + step, self.lo + span * lo, self.lo + span * hi)

    def part(self, f: float, drift_to: float | None = None, step: str | None = None) -> None:
        self.parent.part(f, drift_to, step and self.prefix + step)

    def shown(self) -> float:
        return self.parent.shown()

    def check(self) -> None:
        self.parent.check()

    def cancel(self) -> None:
        self.parent.cancel()


# Where an export is made: never beside the file it makes. Each export works in a private folder of
# its own (Staging: in the document's working folder, which prose empties when the document closes
# and sweeps a day after a crash), and the finished file is put in place in one step (place), so
# the destination folder only ever shows the finished file, and a file already there stays whole
# until the new one replaces it. When the working folder is on another disk than the destination
# (a USB stick, a network folder), the file is first copied to a hidden name beside it,
# ".prose-export-<process>-<12 hex>.tmp", then renamed over the destination; one of those left by a
# crash is removed when the next export to that folder starts (sweep_export_leftovers), and nothing
# else is ever removed.
EXPORT_LEFTOVER = re.compile(r"\.prose-export-(\d+)-([0-9a-f]{12})\.tmp")
_placing: set[str] = set()   # (this process's hidden copies being made now: never swept)
# (Windows won't replace a file another program has open; antivirus, OneDrive or a preview usually
# lets go within a moment, so placing an export is tried again for about 2 s before it fails)
_RETRY_LOCKED = os.name == "nt"


def _pid_alive(pid: int) -> bool:
    from ._labapp.updates import pid_alive
    return pid_alive(pid)


def sweep_export_leftovers(folder: str) -> list[str]:
    """Hidden copies an export that crashed or was killed left in folder (their names exactly
    prose's pattern; never one a running export is making). Returns the names removed."""
    removed = []
    try:
        names = os.listdir(folder)
    except OSError:
        return removed
    for name in names:
        m = EXPORT_LEFTOVER.fullmatch(name)
        if not m or name in _placing:
            continue
        pid = int(m.group(1))
        if pid != os.getpid() and _pid_alive(pid):
            continue   # (another prose, exporting to the same folder now)
        full = os.path.join(folder, name)
        try:
            if os.path.isdir(full) and not os.path.islink(full):
                shutil.rmtree(full)
            else:
                os.remove(full)
            removed.append(name)
        except OSError:
            pass
    return removed


class Staging:
    """A private folder for one export's work, removed afterwards whatever happened (finished,
    cancelled, failed). path(out): where to make what goes to out, under the same name."""

    def __init__(self, ws=None):
        base = os.path.join(os.path.abspath(ws.dir), "exports") if ws is not None else None
        if base:
            os.makedirs(base, exist_ok=True)
        self.dir = tempfile.mkdtemp(prefix="export-", dir=base)

    def path(self, out: str) -> str:
        return os.path.join(self.dir, os.path.basename(out))

    def close(self) -> None:
        shutil.rmtree(self.dir, ignore_errors=True)

    def __enter__(self):
        return self

    def __exit__(self, *exc) -> None:
        self.close()


def place(src: str, dst: str) -> None:
    """The finished file (or folder) src put at dst in one step: renamed into place when they're on
    the same disk; otherwise copied to a hidden name beside dst first, then renamed over it. A
    file already at dst is replaced only then, whole (a folder already there gets src's files, each
    the same way). Raises as os.replace does (a locked file, a folder that can't be written)."""
    folder = os.path.dirname(os.path.abspath(dst))
    os.makedirs(folder, exist_ok=True)
    if os.path.isdir(src) and os.path.isdir(dst):
        for name in sorted(os.listdir(src)):
            place(os.path.join(src, name), os.path.join(dst, name))
        return
    try:
        _replace(src, dst)
        return
    except OSError as exc:
        if exc.errno != errno.EXDEV:
            raise
    hidden = os.path.join(folder, f".prose-export-{os.getpid()}-{uuid.uuid4().hex[:12]}.tmp")
    _placing.add(os.path.basename(hidden))
    try:
        # (on Windows a dot doesn't hide a file: it's marked hidden from the start, and shown again
        # just before it takes the destination's place)
        if os.path.isdir(src):
            os.mkdir(hidden)
            _hidden_attribute(hidden, True)
            shutil.copytree(src, hidden, dirs_exist_ok=True)
        else:
            with open(hidden, "wb"):
                pass
            _hidden_attribute(hidden, True)
            with open(src, "rb") as fin, open(hidden, "r+b") as fout:
                shutil.copyfileobj(fin, fout, 1 << 20)
        _hidden_attribute(hidden, False)
        _replace(hidden, dst)
    finally:
        _placing.discard(os.path.basename(hidden))
        if os.path.isdir(hidden) and not os.path.islink(hidden):
            shutil.rmtree(hidden, ignore_errors=True)
        elif os.path.lexists(hidden):
            os.remove(hidden)


def _replace(src: str, dst: str) -> None:
    """os.replace, tried again for about 2 s on Windows while another program has dst open (see
    _RETRY_LOCKED). A file still held after that (open in Word) fails as before."""
    for pause in (0.1, 0.2, 0.3, 0.4, 0.5, 0.5):
        try:
            os.replace(src, dst)
            return
        except PermissionError:
            if not _RETRY_LOCKED:
                raise
            time.sleep(pause)
    os.replace(src, dst)


def _hidden_attribute(path: str, on: bool) -> None:
    """Windows' Hidden attribute on or off (other systems hide a name that starts with a dot)."""
    if os.name != "nt":
        return
    import ctypes
    k32 = ctypes.windll.kernel32
    attrs = k32.GetFileAttributesW(path)
    if attrs == -1 or attrs == 0xFFFFFFFF:
        return
    k32.SetFileAttributesW(path, (attrs | 0x2) if on else (attrs & ~0x2))


@contextlib.contextmanager
def staged(ws, out: str, progress: Progress | None = None):
    """An export made privately, then put at out (place) when the work finishes: yields the path to
    write. Cancelled or failed, nothing reaches out; the private folder goes either way."""
    sweep_export_leftovers(os.path.dirname(os.path.abspath(out)))
    stage = Staging(ws)
    try:
        work = stage.path(out)
        yield work
        if progress is not None:
            progress.check()
        place(work, out)
    finally:
        stage.close()


def _images(node, found: list) -> None:
    """Every Image element in a pandoc document (in place, so callers can rewrite them)."""
    if isinstance(node, dict):
        if node.get("t") == "Image":
            found.append(node)
        for v in node.values():
            _images(v, found)
    elif isinstance(node, list):
        for v in node:
            _images(v, found)


# An export's own choices about its figures (asked each time, editor/src/exportchoices.js; never kept
# in the document), in its settings: the pictures left out, the legends left out
LEAVE_PICTURES, LEAVE_LEGENDS = "leavePictures", "leaveLegends"
# and a Word file for Google Docs (word_for_google)
FOR_GOOGLE = "forGoogle"


def with_figure_choices(pandoc_doc: dict, settings: dict) -> dict:
    """The document told what this export leaves out of its figures (prose.lua leave_out_figures):
    their pictures (LEAVE_PICTURES), their legends (LEAVE_LEGENDS), or both; unchanged with neither.
    With the pictures out, the legends go where the journal's manuscripts have them: together under
    "Figure legends" at the end for a journal whose structure lists them there, else each where its
    figure was."""
    pictures, legends = bool(settings.get(LEAVE_PICTURES)), bool(settings.get(LEAVE_LEGENDS))
    if not pictures and not legends:
        return pandoc_doc
    meta = dict(pandoc_doc.get("meta") or {})
    yes = {"t": "MetaString", "c": "true"}
    if pictures:
        meta["prose-leave-pictures"] = yes
        back = (journal(current_key(settings.get("journal")) or "nature").get("structure") or {}).get("back") or []
        if any(part[0] == "figure_legends" for part in back):
            meta["prose-legends-end"] = yes
    if legends:
        meta["prose-leave-legends"] = yes
    return {**pandoc_doc, "meta": meta}


def _export_images(doc: dict, settings: dict) -> list:
    """The pictures an export needs (Images from the document's assets, in place): all of them, or
    with the figures' pictures left out only those that aren't figures."""
    def loose(node, found: list) -> None:
        if isinstance(node, dict):
            if node.get("t") == "Figure":
                return
            if node.get("t") == "Image":
                found.append(node)
            for v in node.values():
                loose(v, found)
        elif isinstance(node, list):
            for v in node:
                loose(v, found)
    found: list = []
    (loose if settings.get(LEAVE_PICTURES) else _images)(doc, found)
    return [img for img in found if img["c"][2][0].startswith("assets/")]


def _figures_in_use(pandoc_doc: dict) -> list:
    """The document's figures (Images from its assets) in the parts the journal uses: not under a
    heading marked prose-unused (a section it leaves out of its pages), as the filter drops them."""
    found: list = []
    skip_below = None
    for block in pandoc_doc.get("blocks", []):
        if block.get("t") == "Header":
            level, classes = block["c"][0], block["c"][1][1]
            if skip_below is not None and level <= skip_below:
                skip_below = None
            if skip_below is None and "prose-unused" in classes:
                skip_below = level
        if skip_below is None:
            _images(block, found)
    return [img for img in found if img["c"][2][0].startswith("assets/")]


def _figures_without_alt(pandoc_doc: dict) -> int:
    found: list = []
    _images(pandoc_doc, found)
    return sum(1 for img in found if not dict(img["c"][0][2]).get("alt", "").strip())


def _accessibility_reason(message: str, pandoc_doc: dict) -> str:
    """Typst's PDF/UA-1 complaint, said as what to do."""
    if "alt text" in message:
        n = _figures_without_alt(pandoc_doc)
        return (f"{n} figure{'s' if n != 1 else ''} without alt text (click a figure, then “alt text” under it)" if n
                else "a picture without alt text")
    m = re.search(r"skipped from heading level (\d+) to (\d+)", message)
    if m:
        return f"a heading skips a level (Heading {m.group(1)} straight to Heading {m.group(2)})"
    if "document title" in message:
        return "the document has no title (Home ▸ Title)"
    return re.sub(r"^.*?PDF/UA-1 error:\s*", "", message).strip()[:300]


def _with_png_figures(ws, path: str) -> str:
    """The Typst source with each PDF figure as a 600 dpi PNG copy (written beside the assets)."""
    with open(path, encoding="utf-8") as fh:
        src = fh.read()

    def png(m):
        name, page = m.group(1), int(m.group(3) or 1)
        return f'truesize("assets/{ws.png_copy(name, page, 600)}"' + (m.group(2) or "").replace(f", page: {page}", "")
    src = re.sub(r'truesize\("assets/([^"]+\.pdf)"((?:[^)]*?, page: (\d+))?)', png, src)
    out = path.replace(".typ", "-ua.typ")
    with open(out, "w", encoding="utf-8") as fh:
        fh.write(src)
    return out


from .tools import HIDDEN, tool   # noqa: E402 (a program prose's environment carries: tools.py)


def export_letter_pdf(ws, pandoc_doc: dict, settings: dict, references: list, out: str, progress: Progress | None = None) -> dict:
    """A cover letter's PDF (the Cover Letter template): typeset in LaTeX by Tectonic, in the
    template's own design (journal.latex); with no Tectonic, by Typst in the same design (screen.typ).
    {"typeset": "latex" | "typst", "note"?}"""
    progress = progress or Progress()
    tectonic = tool("tectonic")
    if tectonic:
        progress.begin("Writing the letter in LaTeX", 0.0, 0.2)
        tex = pandoc_io.json_to_latex(pandoc_doc, "cover_letter", {"ragged": bool(settings.get("raggedRight")), "hyphenate": bool(settings.get("hyphenate"))},
                                      cwd=ws.dir)
        with open(os.path.join(ws.dir, "letter.tex"), "w", encoding="utf-8") as fh:
            fh.write(tex)
        progress.begin("Typesetting the letter (Tectonic)", 0.2, 0.95)
        progress.part(0, drift_to=0.9)
        proc = subprocess.run([tectonic, "-X", "compile", "letter.tex"], cwd=ws.dir, capture_output=True, text=True,
                              encoding="utf-8", errors="replace", **HIDDEN)   # (Tectonic writes UTF-8: not Windows' own code page)
        pdf = os.path.join(ws.dir, "letter.pdf")
        if proc.returncode == 0 and os.path.exists(pdf):
            progress.begin("Saving the PDF", 0.95, 1.0)
            with staged(ws, out, progress) as work:
                shutil.copyfile(pdf, work)
            progress.part(1)
            return {"typeset": "latex"}
        reason = (proc.stdout + proc.stderr).strip().splitlines()[-1:] or ["Tectonic stopped"]
        note = f"Tectonic couldn't typeset it ({reason[0][:160]}), so prose's own pages made the PDF"
    else:
        note = "Tectonic isn't here, so prose's own pages made the PDF"
    export_pdf(ws, pandoc_doc, {**settings, "_letter_typst": True}, references, out, progress)
    return {"typeset": "typst", "note": note}


def export_pdf(ws, pandoc_doc: dict, settings: dict, references: list, out: str, progress: Progress | None = None) -> dict:
    """A PDF of the pages, tagged for screen readers; checked against PDF/UA-1 (the accessibility
    standard UC Davis asks dissertations to meet): {"accessible": True}, or False with the reason
    (the PDF is still tagged). A cover letter's: typeset in LaTeX (export_letter_pdf)."""
    if journal(settings.get("journal") or "nature").get("letter") and not settings.get("_letter_typst"):
        return export_letter_pdf(ws, pandoc_doc, settings, references, out, progress)
    import typst
    pandoc_doc = with_figure_choices(pandoc_doc, settings)
    progress = progress or Progress()
    progress.begin("Preparing the text", 0.0, 0.3)
    progress.part(0, drift_to=0.9)
    if ws.renderer is None:
        from .render import Renderer
        ws.renderer = Renderer(ws)
    source = ws.renderer.typst_source(pandoc_doc, settings, references)
    path = os.path.join(ws.dir, "export.typ")
    source = ws.renderer.placed_source(source, settings, path)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(source)
    progress.begin("Typesetting the pages", 0.3, 0.95)
    progress.part(0, drift_to=0.9)
    note: dict = {"accessible": True}
    thesis = bool(journal(settings.get("journal") or "nature").get("thesis"))
    try:
        pdf = typst.compile(path, root=ws.dir, format="pdf", pdf_standards=["ua-1"])
    except Exception as exc:   # (not PDF/UA yet: tagged all the same, and why it isn't said)
        message = str(exc)
        pdf = None
        if "embedding PDFs" in message and thesis:
            # PDF/UA can't hold PDF figures yet: a dissertation's figures as 600 dpi pictures, so the
            # PDF to file is accessible
            progress.begin("Making the figures pictures, for an accessible PDF", 0.5, 0.95)
            try:
                pdf = typst.compile(_with_png_figures(ws, path), root=ws.dir, format="pdf", pdf_standards=["ua-1"])
                note = {"accessible": True, "figures": "pictures (600 dpi): an accessible PDF can't hold PDF figures yet"}
            except Exception as exc2:   # noqa: BLE001 (another reason: said, with the figures as they were)
                message = str(exc2)
        if pdf is None:
            reason = ("its figures are PDFs, which an accessible PDF can't hold yet" if "embedding PDFs" in message
                      else _accessibility_reason(message, pandoc_doc))
            note = {"accessible": False, "reason": reason}
            pdf = typst.compile(path, root=ws.dir, format="pdf")
    progress.begin("Saving the PDF", 0.95, 1.0)
    with staged(ws, out, progress) as work:
        with open(work, "wb") as fh:
            fh.write(pdf)
    progress.part(1)
    return note


def supplement_path(out: str, settings: dict, ext: str) -> str:
    """Where an export's Supplementary Information goes: beside it, "<name> – <the journal's name
    for it>" ("… – Supplementary Information.pdf")."""
    title = (journal(settings.get("journal") or "nature").get("supplement") or {}).get("title") or "Supplementary Information"
    stem = re.sub(r" \(LaTeX\)$", "", os.path.splitext(out)[0])
    return f"{stem} \u2013 {title}{ext}"


def export_supplement(ws, kind: str, pandoc_doc: dict, settings: dict, references: list, out: str,
                      progress: Progress | None = None) -> str:
    """An export's Supplementary Information, a file of its own: a PDF beside a PDF, a Word file
    beside a Word file, a PDF in a LaTeX zip (journals take it as one: added to the zip at out, so
    out is the export's private copy, not yet in place). Never line-numbered; its references are
    the ones it cites. Returns where it went."""
    progress = progress or Progress()
    s = {**settings, "submission": False}
    if kind == "docx":
        path = supplement_path(out, settings, ".docx")
        export_docx(ws, pandoc_doc, s, references, path, progress.within(0.0, 1.0, "The Supplementary Information: "))
        return path
    if kind == "pdf":
        path = supplement_path(out, settings, ".pdf")
        export_pdf(ws, pandoc_doc, s, references, path, progress.within(0.0, 1.0, "The Supplementary Information: "))
        return path
    # (LaTeX: its PDF added to the zip)
    title = (journal(settings.get("journal") or "nature").get("supplement") or {}).get("title") or "Supplementary Information"
    with Staging(ws) as stage:
        tmp = os.path.join(stage.dir, "supplement-export.pdf")
        export_pdf(ws, pandoc_doc, s, references, tmp, progress.within(0.0, 0.95, "The Supplementary Information: "))
        progress.begin("Adding the Supplementary Information to the zip", 0.95, 1.0)
        with zipfile.ZipFile(out, "a") as z:
            z.write(tmp, f"{title}.pdf")
    return out


CROP_KEYS = ("crop-top", "crop-bottom", "crop-left", "crop-right", "autocrop", "crop-pad")


def _mm(v) -> float:
    return float(str(v or "0").replace("mm", "") or 0)


def _crop_of(kv: dict) -> tuple:
    """A figure's crop from its attributes: millimetres off the top, bottom, left and right."""
    return tuple(_mm(kv.get(k)) for k in ("crop-top", "crop-bottom", "crop-left", "crop-right"))


def _shown_size(kv: dict, crop: tuple) -> None:
    """A figure's attributes once its picture is cropped to what shows: the shown width and height,
    and no crop left to apply."""
    top, bottom, left, right = crop
    if kv.get("width") and (left or right):
        kv["width"] = f"{max(0.1, _mm(kv['width']) - left - right):.2f}mm"
    if kv.get("height") and (top or bottom):
        kv["height"] = f"{max(0.1, _mm(kv['height']) - top - bottom):.2f}mm"
    for k in CROP_KEYS:
        kv.pop(k, None)


WORD_DPI = 600   # (figures in Word: PNG copies this sharp, at their printed width)

# Where Word's figures go: "latex" (where the journal's own class prints them: the LaTeX package
# compiled once, prose's pages if it can't be), "pages" (where prose's pages put them) or "off" (where
# they are in the text). PROSE_WORD_FIGURES: the tests' choice (conftest.py)
WORD_FIGURES = os.environ.get("PROSE_WORD_FIGURES", "latex")


def _savepos(mark: str) -> dict:
    """LaTeX that writes where it landed (its page, and x and y from the page's bottom left, in
    scaled points) to the .aux file when its page is printed: \\@gobblefour{mark}{x}{y}{page}."""
    return {"t": "RawInline", "c": ["latex", "\\pdfsavepos\\write\\csname @auxout\\endcsname{\\expandafter\\noexpand\\csname @gobblefour\\endcsname{"
                                    + mark + "}{\\the\\pdflastxpos}{\\the\\pdflastypos}{\\the\\count0}}"]}


def _two_columns(key: str, submission: bool) -> tuple[bool, float]:
    """Whether the journal's own class prints in two columns (as measured; a template's own,
    look.columns, in Submission Version too), and its page's width (mm): for reading where the class
    printed each paragraph (_latex_positions)."""
    layout = layout_for(key) or {}
    if layout:
        return (int((layout.get("columns") or {}).get("count") or 1) > 1 and not submission,
                float((layout.get("page") or {}).get("width_mm") or 210))
    return _typeset_two_columns(key)


def _typeset_two_columns(key: str) -> tuple[bool, float]:
    """Whether prose's Typeset Pages are in two columns (a template's own, look.columns, in Submission
    Version too), and their page's width (mm)."""
    j = journal(key)
    return int(((j.get("look") or {}).get("columns") or {}).get("count") or 1) > 1, float(j["page"]["width_mm"])


def _latex_positions(ws, doc: dict, settings: dict, references: list, progress: Progress) -> tuple[dict, dict] | None:
    """Where the journal's own class prints each top-level paragraph's start and each figure:
    ({paragraph index: (page, column, -y)}, {figure index: ...}), from the document's LaTeX package
    compiled once by Tectonic, or None (no Tectonic, no LaTeX template, the publisher's files not
    here, or it didn't compile)."""
    key = current_key(settings.get("journal")) or "nature"
    tectonic = tool("tectonic") or os.path.join(os.path.dirname(sys.executable), "tectonic")
    if not os.path.exists(tectonic) or not os.path.exists(pandoc_io.template(key, "journal.latex")):
        return None
    marked = copy.deepcopy(doc)
    for i, b in enumerate(marked["blocks"]):
        if b.get("t") in ("Para", "Plain"):
            b["c"].insert(0, _savepos(f"P{i}"))
        elif b.get("t") == "Figure":
            img = _first_image(b)
            if img is not None:
                img["c"][0][2] = [kv for kv in img["c"][0][2] if kv[0] != "word-mark"] + [["word-mark", f"F{i}"]]
    with Staging(ws) as stage:
        tmp = stage.dir
        out = os.path.join(tmp, "package.zip")
        try:
            export_latex(ws, marked, {**settings, "cites": settings.get("cites")}, references, out, build_pdf=False)
        except Cancelled:
            raise
        except Exception:   # noqa: BLE001 (the publisher's files not here, or another reason: prose's pages instead)
            return None
        with zipfile.ZipFile(out) as z:
            z.extractall(tmp)
        pkg = os.path.join(tmp, "manuscript")
        proc = subprocess.Popen([tectonic, "-X", "compile", "--keep-intermediates", "manuscript.tex"], cwd=pkg,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **HIDDEN)
        progress.proc = proc
        try:
            while proc.poll() is None:
                try:
                    proc.wait(timeout=0.5)
                except subprocess.TimeoutExpired:
                    progress.check()
        finally:
            progress.proc = None
        progress.check()
        aux = os.path.join(pkg, "manuscript.aux")
        if not os.path.exists(aux):
            return None
        with open(aux, encoding="utf-8", errors="replace") as fh:
            found = re.findall(r"\\@gobblefour \{([PF])(\d+)\}\{(-?\d+)\}\{(-?\d+)\}\{(-?\d+)\}", fh.read())
    if not found:
        return None
    two, width_mm = _two_columns(key, bool(settings.get("submission")))
    half = width_mm / 25.4 * 72.27 * 65536 / 2
    paras, figs = {}, {}
    for kind, i, x, y, page in found:
        k = (int(page), 1 if two and int(x) > half else 0, -int(y))
        (paras if kind == "P" else figs)[int(i)] = k
    return paras, figs


def _pages_positions(ws, doc: dict, settings: dict, references: list) -> tuple[dict, dict] | None:
    """The same from prose's own pages (Typst), y from the page's top in points; None if they can't
    be typeset."""
    import typst

    from .render import Renderer
    base = 10_000_000   # (ids of their own, apart from any the document's figures carry)
    marked = copy.deepcopy(doc)
    blocks = []
    for i, b in enumerate(marked["blocks"]):
        if b.get("t") in ("Para", "Plain", "Figure"):
            blocks.append({"t": "RawBlock", "c": ["typst", f"#context [#metadata((id: {base + i}, page: here().page(), x: here().position().x.pt(), y: here().position().y.pt())) <wblk>]"]})
        if b.get("t") == "Figure":
            img = _first_image(b)
            if img is not None:
                img["c"][0][2] = [kv for kv in img["c"][0][2] if kv[0] != "float-pos"] + [["float-pos", str(base + i)]]
        blocks.append(b)
    marked["blocks"] = blocks
    try:
        if ws.renderer is None:
            ws.renderer = Renderer(ws)
        src = ws.renderer.typst_source(marked, settings, references)
        path = os.path.join(ws.dir, f"word-figures-{os.getpid()}.typ")
        src = ws.renderer.placed_source(src, settings, path)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(src)
        try:
            compiler = typst.Compiler(path, root=ws.dir)
            compiler.compile(format="pdf")
            markers = [m for m in json.loads(compiler.query("<wblk>", field="value")) if m["id"] >= base]
            landed = [f for f in json.loads(compiler.query("<flt>", field="value")) if isinstance(f.get("id"), int) and f["id"] >= base]
        finally:
            os.remove(path)
    except Exception:   # noqa: BLE001 (the figures stay where they are in the text)
        return None
    # (two columns: the right-hand column after the left in reading order)
    two, width_mm = _typeset_two_columns(current_key(settings.get("journal")) or "nature")
    half = width_mm * 72 / 25.4 / 2 if two else None
    col = lambda m: 1 if half and float(m.get("x", 0)) > half else 0   # noqa: E731
    n = len(doc["blocks"])
    paras = {m["id"] - base: (m["page"], col(m), m["y"]) for m in markers if m["id"] - base < n and doc["blocks"][m["id"] - base].get("t") != "Figure"}
    figs = {f["id"] - base: (f["page"], col(f), f["y"]) for f in landed if f["id"] - base < n}
    return paras, figs


def _page_height(key: str, by: str = "latex") -> float:
    """The page height (points) of the pages the figures' places were read from: the journal's own
    class's (by "latex"), or prose's Typeset Pages' ("pages")."""
    layout = (layout_for(key) or {}) if by == "latex" else {}
    mm = (layout.get("page") or {}).get("height_mm") or (journal(key).get("page") or {}).get("height_mm") or 297
    return float(mm) * 72 / 25.4


def figure_targets(ws, doc: dict, settings: dict, references: list, progress: Progress, how: str = "latex") -> dict | None:
    """Where the journal's pages print each top-level figure and start each top-level paragraph, for
    Word's floating figures (word_float_figures): {"by": "latex" | "pages", "paras": {block index:
    (page, column, points from the page's top)}, "figs": {...}}, from the journal's own class
    (how "latex"), else prose's own pages; None if neither can be typeset."""
    got, by = None, ""
    if how == "latex":
        got, by = _latex_positions(ws, doc, settings, references, progress), "latex"
    if got is None:
        got, by = _pages_positions(ws, doc, settings, references), "pages"
    if got is None:
        return None
    paras, figs = got
    if by == "latex":
        # (LaTeX's: y up from the page's bottom, in scaled points)
        h = _page_height(current_key(settings.get("journal")) or "nature")
        top = lambda k: (k[0], k[1], h + k[2] / 65536 * 72 / 72.27)   # noqa: E731
        paras = {i: top(k) for i, k in paras.items()}
        figs = {i: top(k) for i, k in figs.items()}
    return {"by": by, "paras": paras, "figs": figs, "height": _page_height(current_key(settings.get("journal")) or "nature", by)}


# Word's floating figures: marks of where each top-level paragraph of the text is, put in for the
# Word file (empty bookmarks, prose-pb-<its index>) and taken out again by word_float_figures
BLOCK_MARK = "prose-pb-"


def with_block_marks(doc: dict) -> None:
    """Each top-level paragraph marked with its index (in place)."""
    for i, b in enumerate(doc.get("blocks", [])):
        if b.get("t") in ("Para", "Plain") and isinstance(b.get("c"), list):
            b["c"].insert(0, {"t": "Span", "c": [[f"{BLOCK_MARK}{i}", [], []], []]})


LABEL_PROP = "prose-label-"   # (a Word file's custom properties: each legend label set by hand, word_own_labels)


def word_own_labels(doc: dict) -> list[dict]:
    """The legend labels set by hand in a document (own-label: editor/src/legendlabels.js), in order:
    [{"label": its words ("" none), "legend": its legend's first 40 letters, spaces left out}], for a
    Word file's custom properties prose-label-<n>; read back by pandoc_io.own_labels_home."""
    from .pandoc_io import _plain_key
    out: list = []

    def walk(blocks):
        for b in blocks:
            t = b.get("t")
            if t == "Figure":
                img = _first_image(b)
                own = dict(img["c"][0][2]).get("own-label") if img else None
                if own is not None and "prose-again" not in (b["c"][0][1] or []):
                    out.append({"label": own, "legend": _plain_key(b["c"][1][1])[:40]})
            elif t == "Div":
                own = dict(b["c"][0][2]).get("own-label")
                tbl = next((x for x in b["c"][1] if x.get("t") == "Table"), None)
                if own is not None and tbl is not None:
                    out.append({"label": own, "legend": _plain_key(tbl["c"][1][1])[:40]})
                else:
                    walk(b["c"][1])
            elif t == "BlockQuote":
                walk(b["c"])
    walk(doc.get("blocks", []))
    return out


def word_figures_of(doc: dict) -> list[dict]:
    """The figures Word shows, in order: [{"block": its top-level index or None, "pin": kept where it
    is (Keep Here), "where": the end of the page asked for ("top", "bottom", None: its position is
    Automatic)}] (a copy repeated at the end isn't in Word)."""
    out: list = []

    def walk(blocks, top):
        for i, b in enumerate(blocks):
            t = b.get("t")
            here = i if top else None
            if t == "Figure":
                if "prose-again" in (b["c"][0][1] or []):
                    continue
                img = _first_image(b)
                kv = dict(img["c"][0][2]) if img is not None else {}
                asked = kv.get("place") or ("top" if kv.get("place-page") or kv.get("place-col") else None)
                out.append({"block": here, "pin": kv.get("pin") == "true", "where": None if kv.get("pin") == "true" else asked})
            elif t == "Div":
                walk(b["c"][1], False)
            elif t == "BlockQuote":
                walk(b["c"], False)
    walk(doc.get("blocks", []), True)
    return out


FIGURE_STYLES = ("CaptionedFigure", "Figure")
LEGEND_STYLES = ("ImageCaption",)
FRAME_SPACE = 240      # (twips between a floating figure and the text: 12 pt)
ERROR_PT = 20.0        # (how far Word's pages may run from those worked out: over a line)
MEET_PT = 60.0         # (the same, for two figures that could meet on one page, laid one over the other in
                       # Word: kept further apart, as Word's pages have run that far from the estimate there)
BEAM, BRANCHES = 6, 4  # (ways of placing the figures kept at each step, and places tried from each)
FIGURE_PROP = "prose-figure-"   # (a Word file's custom properties: where each figure was in the text)
_BOOKMARKISH = ("bookmarkStart", "bookmarkEnd", "commentRangeStart", "commentRangeEnd", "permStart", "permEnd",
                "proofErr", "moveFromRangeStart", "moveFromRangeEnd", "moveToRangeStart", "moveToRangeEnd")


def _p_style(x: str) -> str:
    m = re.search(r'<w:pStyle w:val="([^"]+)"', x)
    return m.group(1) if m else ""


def _p_text(x: str) -> str:
    """A paragraph's text, without spaces (a key that survives re-spacing): its first 60 letters."""
    import html as _html
    return re.sub(r"\s+", "", _html.unescape("".join(re.findall(r"<w:t(?:\s[^>]*)?>([^<]*)</w:t>", x))))[:60]


def _figure_spans(els: list) -> list[tuple[int, int]]:
    """Each figure in the body as (its picture paragraph, its legend's last paragraph) element indices."""
    out = []
    n = len(els)
    for i, (name, x) in enumerate(els):
        if name != "p" or _p_style(x) not in FIGURE_STYLES or "<w:drawing" not in x:
            continue
        last, k = i, i + 1
        while k < n and (els[k][0] in _BOOKMARKISH or (els[k][0] == "p" and _p_style(els[k][1]) in LEGEND_STYLES)):
            if els[k][0] == "p":
                last = k
            k += 1
        out.append((i, last))
    return out


def _section_mark(x: str) -> bool:
    """A paragraph that only ends a section (the small empty one prose.lua and word_layout put in)."""
    return "<w:sectPr" in x and not re.search(r"<w:t[\s>]|<w:drawing", x)


def _unwrap_wide(els: list, spans: list, floating: set) -> list:
    """A floating figure across two columns needs no section of its own: the one-column section
    breaks around it taken out (the section before it then runs on into the one after, which takes
    its start)."""
    drop: set = set()
    retype: dict = {}
    for n_, (a, b) in enumerate(spans):
        if n_ not in floating:
            continue
        i = a - 1
        while i >= 0 and els[i][0] in _BOOKMARKISH:
            i -= 1
        j = b + 1
        while j < len(els) and els[j][0] in _BOOKMARKISH:
            j += 1
        if not (i >= 0 and j < len(els) and els[i][0] == "p" and els[j][0] == "p" and _section_mark(els[i][1])
                and _section_mark(els[j][1]) and not re.search(r'<w:cols\b[^>]*w:num="[2-9]"', els[j][1])):
            continue
        nxt = next((k for k in range(j + 1, len(els)) if (els[k][0] == "p" and "<w:sectPr" in els[k][1]) or els[k][0] == "sectPr"), None)
        if nxt is None:
            continue
        before_type = re.search(r"<w:type\b[^>]*/>", els[i][1])
        retype[nxt] = before_type.group(0) if before_type else '<w:type w:val="nextPage"/>'
        drop.update((i, j))
    out = []
    for k, (name, x) in enumerate(els):
        if k in drop:
            continue
        if k in retype:
            x = re.sub(r"<w:type\b[^>]*/>", "", x)
            x = re.sub(r"(<w:sectPr\b[^>]*>)", r"\1" + retype[k], x, count=1)
        out.append((name, x))
    return out


def word_float_figures(path: str, figures: list, targets: dict | None) -> dict:
    """Word's figures floating as a typeset paper's do: each figure with its legend one floating
    block (Word's frame: the picture and legend paragraphs with the same w:framePr, kept in Word's
    Image Caption style, so references and the Caption style still work) at the top or bottom of a
    page, across the page, or of its column in two columns, the text running on above and below it.

    Each goes on the page the journal's pages put it on (targets: figure_targets), where Word will
    have room for it: Word puts a frame on the page where the paragraph after it (its anchor) starts,
    and if the text before the anchor doesn't fit there with the frame, Word ends that page early.
    So each figure's anchor is chosen with Word's own pages worked out (wordpages.py): the paragraph
    that puts it on the right page with no page ending short, the place nearest where it printed.
    Figures kept with Keep Here, in the front matter, or that can't be matched stay in the text.
    figures: word_figures_of() of the document converted. The marks of the paragraphs
    (with_block_marks) are taken out either way. Returns {"floated", "pages", "gaps": [(figure, page,
    points)]} for the estimate."""
    from . import wordpages
    infos, items = _zip_items(path)
    doc = items["word/document.xml"].decode("utf-8")
    els, b0, b1, root = wordpages.body_elements(doc)
    spans = _figure_spans(els)
    info: dict = {"floated": 0, "pages": 0, "gaps": [], "anchors": {}}
    front = max((i for i, (n, x) in enumerate(els) if n == "p" and _p_style(x) in FRONT_STYLE_IDS), default=-1)
    floating = ({n_ for n_, (a, _b) in enumerate(spans) if not figures[n_]["pin"] and a > front}
                if len(spans) == len(figures) else set())
    els = _unwrap_wide(els, spans, floating)
    # The paragraphs' marks: which element each top-level paragraph is in, then taken out
    mark = re.compile(r'<w:bookmarkStart\b[^>]*w:name="_*' + BLOCK_MARK + r'(\d+)"[^>]*/>')
    el_of: dict = {}
    clean = []
    for k, (name, x) in enumerate(els):
        for m in mark.finditer(x):
            el_of.setdefault(int(m.group(1)), k)
            bid = re.search(r'w:id="(\d+)"', m.group(0))
            x = x.replace(m.group(0), "")
            if bid:
                x = re.sub(rf'<w:bookmarkEnd\b[^>]*w:id="{bid.group(1)}"[^>]*/>', "", x)
        clean.append((name, x))
    els = clean
    spans = _figure_spans(els)

    def write(elements: list) -> None:
        items["word/document.xml"] = (doc[:b0] + "".join(x for _, x in elements) + doc[b1:]).encode("utf-8")
        _zip_write(path, infos, items, ".float")
    if not floating or len(spans) != len(figures):
        write(els)
        return info
    # Word's pages, worked out
    body = doc[:b0] + "".join(x for _, x in els) + doc[b1:]
    parts = {n: v for n, v in items.items() if n.startswith("word/") and n != "word/document.xml" and n.endswith((".xml", ".rels"))}
    d = wordpages.Doc(body, parts)
    pages = wordpages.Pages(d)
    skip_all = set()
    for n_ in floating:
        a, b = spans[n_]
        skip_all.update(range(a, b + 1))
    # (each element's region: a page break or a section starting a page ends one; frames stay in theirs)
    region, r_ = [], 0
    for k, (name, x) in enumerate(els):
        if name == "p" and k not in skip_all and k > front and d.blocks_of(k) and d.blocks_of(k)[0].look.page_break:
            r_ += 1
        region.append(r_)
        if name == "p" and '<w:br w:type="page"/>' in x:
            r_ += 1
        if k in d.section_at:
            nxt = next((d.section_at[j] for j in sorted(d.section_at) if j > k), d.final)
            if nxt.start != "continuous":
                r_ += 1
    flowing = [k for k, (name, x) in enumerate(els) if name in ("p", "tbl") and k not in skip_all and k > front
               and not (name == "p" and _section_mark(x))]
    # (never anchored to the paragraph a heading is kept with: where the figure didn't fit, Word would
    # leave the heading alone at the foot of a page)
    kept = {b for a_, b in zip(flowing, flowing[1:]) if els[a_][0] == "p" and d.blocks_of(a_) and d.blocks_of(a_)[-1].look.keep_next}
    # (nor to a displayed equation: Word shows a frame anchored to one on the next page, over whatever
    # floats there, and leaves its space empty at the top of the anchor's page; seen in Molecular Plant)
    kept |= {k for k in flowing if els[k][0] == "p" and "<m:oMath" in els[k][1]}
    first_el = next((k for k, (name, _x) in enumerate(els) if name == "p"), 0)
    from dataclasses import replace

    def options(n_: int, chosen: list) -> list:
        """Where figure n_ could be anchored, after the figures chosen: [(cost, Frame)], cheapest first."""
        a, b = spans[n_]
        sec = d.section_for(a)
        pic = re.search(r'<wp:extent cx="(\d+)"', els[a][1])
        pic_w = int(pic.group(1)) / 12700 if pic else sec.text_width
        narrow = sec.cols > 1 and pic_w <= sec.col_width() + 1.5
        width = sec.col_width() if narrow else max(sec.text_width, pic_w)
        group = tuple(k for k in range(a, b + 1) if els[k][0] == "p")
        height = d.frame_height(group, width) + FRAME_SPACE / 20
        typed = next((k for k in flowing if k > b), None)
        # (anchored in its own part: never into the front matter above the columns, say)
        cands = [k for k in flowing if region[k] == region[a] and k not in kept and d.section_for(k).cols == sec.cols
                 and (not chosen or k >= chosen[-1][1].anchor)]
        if typed is None or not cands:
            return []
        placed = [f for _m, f in chosen]
        base = pages.layout(placed, skip=skip_all)
        page_of = lambda k, r=base: r.at[k].page if k in r.at else None   # noqa: E731
        # Where it should go: the page holding the text the journal's page held, top or bottom
        want, align, near = page_of(typed) or 1, "top", typed
        t = (targets or {}).get("figs", {}).get(figures[n_]["block"]) if figures[n_]["block"] is not None else None
        asked, in_col = figures[n_]["where"], None
        if t:
            P, _col, y = t
            align = "bottom" if y > _page_height_guess(targets) * 0.55 or asked == "bottom" else "top"
            in_col = _col if asked and narrow else None
            on = sorted((k, i) for i, k in targets["paras"].items() if k[0] == P and i in el_of and el_of[i] in base.at)
            before = sorted((k, i) for i, k in targets["paras"].items() if k[0] < P and i in el_of and el_of[i] in base.at)
            after = sorted((k, i) for i, k in targets["paras"].items() if k > t and i in el_of and el_of[i] in base.at)
            if on:
                want = page_of(el_of[on[0][1]])
            elif before:
                want = page_of(el_of[before[-1][1]]) + (P - before[-1][0][0])
            if after:
                near = el_of[after[0][1]]
        rank = {k: r for r, k in enumerate(cands)}
        near_rank = rank.get(near, rank.get(typed, 0))
        title_page = page_of(first_el) or 1
        room = sec.height - sec.top - sec.bottom
        me = len(chosen)
        out = []
        for k in cands:
            pk = page_of(k)
            if pk is None or pk < want - 1 or pk > want + 2:
                continue
            for al in (align, "bottom" if align == "top" else "top"):
                fr = wordpages.Frame(k, group, height, al, not narrow)
                r = pages.layout(placed + [fr], skip=skip_all)
                fp = r.frame_page.get(me)
                if fp is None or (al == "top" and fp == title_page and front >= 0):
                    continue
                if any(r.frame_page.get(m_) != f.page_was for m_, (_n, f) in enumerate(chosen)):
                    continue   # (it would move a figure placed already)
                if any(r.frame_page.get(m_) == fp and f.align == al and (f.anchor != k or f.span != (not narrow))
                       for m_, (_n, f) in enumerate(chosen)):
                    continue   # (two at the top of one page: Word would lay one over the other)
                others = [f.height for m_, (_n, f) in enumerate(chosen) if r.frame_page.get(m_) == fp]
                if others and sum(others) + height > room:
                    continue   # (more figures than the page holds; one taller than the page is alone on it)
                gap = sum(g for m_, _p, g in r.gaps if m_ == me)
                # (and if Word's text before the anchor runs a line or so longer or shorter than worked
                # out here: the page that would then end short)
                worst = 0.0
                for delta in (-ERROR_PT, ERROR_PT):
                    rr = pages.layout(placed + [fr], skip=skip_all, pad={k: delta})
                    worst = max(worst, sum(g for m_, _p, g in rr.gaps if m_ == me))
                # (nor, if the figure before it lands a page later or this one a page earlier than worked
                # out, the two on one page at its top (or bottom): Word lays one frame over the other)
                if chosen and al == chosen[-1][1].align and _frames_may_meet(pages, placed + [fr], skip_all, chosen[-1][1].anchor, k, me):
                    continue
                cost = gap * 4 + worst * 2 + abs(fp - want) * 200 + (40 if al != align else 0) + abs(rank[k] - near_rank) * 2
                if asked:   # (its position chosen: Position on Page. Its end of the page and column, before a short page)
                    cost += (400 if al != align else 0) + (150 if in_col is not None and k in r.at and r.at[k].col != in_col else 0)
                out.append((cost, replace(fr, page_was=fp)))
        # (the better of top and bottom for each anchor)
        best: dict = {}
        for c, f in out:
            if f.anchor not in best or c < best[f.anchor][0]:
                best[f.anchor] = (c, f)
        return sorted(best.values(), key=lambda o: o[0])

    # The figures in order, a few of the best ways kept at each step (one figure's cheapest place can
    # leave the next none)
    beams = [(0.0, [])]
    order = sorted(floating)
    if any(f["where"] for f in figures):   # (given positions: in the order of the pages they print on)
        at = (targets or {}).get("figs", {})
        order.sort(key=lambda n_: at.get(figures[n_]["block"], (0,)))
    for n_ in order:
        grown = []
        for total, chosen in beams:
            opts = options(n_, chosen)
            if not opts:
                grown.append((total + 2000.0, chosen))   # (left in the text)
            grown += [(total + c, chosen + [(n_, f)]) for c, f in opts[:BRANCHES]]
        seen, beams = set(), []
        for g in sorted(grown, key=lambda g: g[0]):
            key = tuple(f.anchor for _m, f in g[1])
            if key not in seen:
                seen.add(key)
                beams.append(g)
        beams = beams[:BEAM]
    chosen = beams[0][1]
    final = pages.layout([f for _m, f in chosen], skip=skip_all - {k for n_ in floating if n_ not in [m for m, _f in chosen]
                                                                     for k in range(spans[n_][0], spans[n_][1] + 1)})
    info.update(floated=len(chosen), pages=final.pages, gaps=final.gaps, anchors={n_: f.anchor for n_, f in chosen})
    # The Word file: each chosen figure taken from where it's typed to just before its anchor, framed
    homes: dict = {}
    moving = {n_: f for n_, f in chosen}
    out_at: dict = {}
    for n_, f in chosen:
        a, b = spans[n_]
        fp = (f'<w:framePr w:w="{int(round(_frame_width(f, d, a) * 20))}" w:hSpace="0" w:vSpace="{FRAME_SPACE}" w:wrap="around" '
              f'w:vAnchor="margin" w:hAnchor="{"margin" if f.span else "text"}" w:xAlign="center" w:yAlign="{f.align}"/>')
        xml = "".join(_framed(x, fp, k == a) if name == "p" else x for k, (name, x) in enumerate(els[a:b + 1], start=a))
        out_at.setdefault(f.anchor, []).append(xml)
        prev = next((k for k in range(a - 1, -1, -1) if els[k][0] == "p" and _p_text(els[k][1]) and not any(
            s_[0] <= k <= s_[1] for s_ in spans)), None)
        if prev is not None:
            homes[n_ + 1] = json.dumps({"after": _p_text(els[prev][1]), "legend": _p_text(els[b][1])[:40]}, ensure_ascii=False)
    gone = {k for n_ in moving for k in range(spans[n_][0], spans[n_][1] + 1)}
    result = []
    for k, (name, x) in enumerate(els):
        for xml in out_at.get(k, []):
            result.append((name, xml))
        if k not in gone:
            result.append((name, x))
    write(result)
    if homes:
        word_custom_properties(path, {f"{FIGURE_PROP}{n}": v for n, v in homes.items()})
    return info


def _frames_may_meet(pages, frames: list, skip: set, before: int, anchor: int, me: int) -> bool:
    """Whether the last of these frames (index me) and the one before it could share a page if Word's
    text ran MEET_PT longer before the earlier one's anchor, or shorter before this one's."""
    for pad in ({before: MEET_PT}, {anchor: -MEET_PT}):
        r = pages.layout(frames, skip=skip, pad=pad)
        if r.frame_page.get(me) is not None and r.frame_page.get(me) == r.frame_page.get(me - 1):
            return True
    return False


def _page_height_guess(targets: dict) -> float:
    return targets.get("height") or 792.0


def _frame_width(f, d, a: int) -> float:
    sec = d.section_for(a)
    if not f.span:
        return sec.col_width()
    pic = re.search(r'<wp:extent cx="(\d+)"', d.elements[a][1]) if a < len(d.elements) else None
    return max(sec.text_width, int(pic.group(1)) / 12700 if pic else 0.0)


def _framed(p: str, frame: str, picture: bool) -> str:
    """A figure's paragraph in its frame (the picture's own indents, for centring over both margins
    in the text, taken off: the frame is centred)."""
    m = re.match(r"(<w:p\b[^>]*>)(\s*<w:pPr>(.*?)</w:pPr>)?", p, re.S)
    inner = m.group(3) or ""
    new = {"framePr": frame}
    if picture:
        new["ind"] = None
    ppr = "<w:pPr>" + _props_with(inner, new, PPR_ORDER) + "</w:pPr>"
    return m.group(1) + ppr + p[m.end():]


def _figures_after_text(els: list, d, figures: list) -> tuple[list, dict]:
    """The body's elements with each figure typed straight after a heading put after the paragraph
    under that heading (with its one-column section, if it has one): in the text there, not floating,
    it would leave the heading alone above it and its text below. Not one with Keep Here (figures:
    word_figures_of). Returns the elements, and where each moved one was, as word_float_figures keeps
    it, so a copy that comes back has it where it was typed."""
    spans = _figure_spans(els)
    pinned = [f["pin"] for f in figures] if len(figures) == len(spans) else [False] * len(spans)
    passed = lambda k: els[k][0] in _BOOKMARKISH or (els[k][0] == "p" and _section_mark(els[k][1]))   # noqa: E731
    moves, homes = {}, {}
    n = 0
    while n < len(spans):
        first, last = n, n
        while last + 1 < len(spans) and all(passed(k) for k in range(spans[last][1] + 1, spans[last + 1][0])):
            last += 1   # (figures one after another go together)
        n = last + 1
        i = spans[first][0] - 1
        while i >= 0 and passed(i):
            i -= 1
        j = spans[last][1] + 1
        while j < len(els) and passed(j):
            j += 1
        if (i < 0 or j >= len(els) or any(pinned[first:last + 1]) or els[i][0] != "p" or els[j][0] != "p"
                or not _p_style(els[i][1]).startswith("Heading") or _p_style(els[j][1]) not in BODY_STYLE_IDS
                or not _p_text(els[j][1]) or "<w:sectPr" in els[j][1]):
            continue
        a, b = d.section_for(i), d.section_for(j)
        if (a.cols, a.width) != (b.cols, b.width):
            continue
        # (a comment from the legend into the paragraph would end before it starts)
        ends = set(re.findall(r'<w:commentRangeEnd\b[^>]*w:id="(\d+)"', els[j][1]))
        if ends & set(re.findall(r'<w:commentRangeStart\b[^>]*w:id="(\d+)"', "".join(x for _, x in els[i + 1:j]))):
            continue
        moves[i] = j
        for k in range(first, last + 1):
            homes[f"{FIGURE_PROP}{k + 1}"] = json.dumps({"after": _p_text(els[i][1]), "legend": _p_text(els[spans[k][1]][1])[:40]}, ensure_ascii=False)
    gone = set(moves.values())
    out = []
    for k, e in enumerate(els):
        if k not in gone:
            out.append(e)
        if k in moves:
            out.append(els[moves[k]])
    return out, homes


def word_for_google(path: str, figures: list | None = None) -> None:
    """A Word file's figures as Google Docs can lay them out. Its importer drops w:framePr (Word's
    frames, which float a figure and its legend: word_float_figures), so a framed figure arrives as
    ordinary paragraphs where its anchor is: one as wide as the page inside a column half as wide,
    lying over the next column and its text, its legend centred down one narrow column. So a file for
    Google Docs (export_docx with FOR_GOOGLE) has no frames: each figure is in the text where it's
    typed, one wider than a column in a one-column section of its own (as the filter and word_layout
    write it before any figure floats), which Google Docs keeps. Here, each picture:
      - no wider than the text it's in (Word centres a wider one over both margins with negative
        indents; Google Docs would run it off to the right);
      - kept with its legend, said on the paragraph itself, as Google Docs has no such styles, and
        the legend whole where the page can hold both;
      - after its section's first paragraph where it was typed straight after the heading
        (_figures_after_text)."""
    from . import wordpages
    infos, items = _zip_items(path)
    doc = items["word/document.xml"].decode("utf-8")
    els, b0, b1, _root = wordpages.body_elements(doc)
    parts = {n: v for n, v in items.items() if n.startswith("word/") and n != "word/document.xml" and n.endswith((".xml", ".rels"))}
    d = wordpages.Doc(doc, parts)
    els, homes = _figures_after_text(els, d, figures or [])
    if homes:
        d = wordpages.Doc(doc[:b0] + "".join(x for _, x in els) + doc[b1:], parts)
    out = [x for _, x in els]
    for a, b in _figure_spans(els):
        sec = d.section_for(a)
        room = int(sec.col_width() * 12700)   # (EMU; a section of one column: the text's width)
        x = out[a]
        size = re.search(r'<wp:extent cx="(\d+)" cy="(\d+)"', x)
        if size and int(size.group(1)) > room:
            k = room / int(size.group(1))
            x = re.sub(r'(<(?:wp:extent|a:ext)\b[^>]*?)\bcx="(\d+)"([^>]*?)\bcy="(\d+)"',
                       lambda m: f'{m.group(1)}cx="{int(int(m.group(2)) * k)}"{m.group(3)}cy="{int(int(m.group(4)) * k)}"', x)
        m = re.match(r"(<w:p\b[^>]*>)(\s*<w:pPr>(.*?)</w:pPr>)?", x, re.S)
        new = {"ind": None, "keepNext": "<w:keepNext/>" if b > a else None}
        out[a] = m.group(1) + "<w:pPr>" + _props_with(m.group(3) or "", new, PPR_ORDER) + "</w:pPr>" + x[m.end():]
        # (taller together than a page holds: the legend may run on to the next, or all of it would
        # move there and leave the picture's page half empty)
        group = [k for k in range(a, b + 1) if els[k][0] == "p"]
        if d.frame_height(group, sec.col_width()) > sec.height - sec.top - sec.bottom:
            for k in group[1:]:
                m = re.match(r"(<w:p\b[^>]*>)(\s*<w:pPr>(.*?)</w:pPr>)?", out[k], re.S)
                split = _props_with(m.group(3) or "", {"keepLines": '<w:keepLines w:val="0"/>'}, PPR_ORDER)
                out[k] = m.group(1) + "<w:pPr>" + split + "</w:pPr>" + out[k][m.end():]
    items["word/document.xml"] = (doc[:b0] + "".join(out) + doc[b1:]).encode("utf-8")
    _zip_write(path, infos, items, ".google")
    if homes:
        word_custom_properties(path, homes)


def word_custom_properties(path: str, props: dict) -> None:
    """Custom properties set in a Word file (File ▸ Properties ▸ Custom), keeping the others."""
    from xml.sax.saxutils import escape
    infos, items = _zip_items(path)
    old = items.get("docProps/custom.xml", b"").decode("utf-8")
    keep = [m.group(0) for m in re.finditer(r"<property\b[^>]*>.*?</property>", old, re.S)
            if (re.search(r'name="([^"]*)"', m.group(0)) or [None, ""])[1] not in props]
    pid = 2
    out = []
    for p in keep:
        out.append(re.sub(r'pid="\d+"', f'pid="{pid}"', p, count=1))
        pid += 1
    for name, value in props.items():
        out.append(f'<property fmtid="{{D5CDD505-2E9C-101B-9397-08002B2CF9AE}}" pid="{pid}" name="{escape(name)}"><vt:lpwstr>{escape(value)}</vt:lpwstr></property>')
        pid += 1
    items["docProps/custom.xml"] = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="{_CUSTOM_NS}" xmlns:vt="{_VT_NS}">'
                                    + "".join(out) + "</Properties>").encode("utf-8")
    if "docProps/custom.xml" not in [i.filename for i in infos]:
        ct = items["[Content_Types].xml"]
        if b"/docProps/custom.xml" not in ct:
            items["[Content_Types].xml"] = ct.replace(b"</Types>", b'<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/></Types>')
        rels = items["_rels/.rels"]
        if b"docProps/custom.xml" not in rels:
            items["_rels/.rels"] = rels.replace(b"</Relationships>", b'<Relationship Id="rIdProseCustom" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/></Relationships>')
    _zip_write(path, infos, items, ".props")


def export_docx(ws, pandoc_doc: dict, settings: dict, references: list, out: str, progress: Progress | None = None,
                place_figures: bool = True) -> None:
    """A Word file on the Typeset Pages' page (word_page: the journal's paper, prose's margins), its
    styles as the journal's LaTeX class prints the paper (word_layout), with Submission Version's
    line numbers and spacing when it's on. Made in a private folder and put at out when finished
    (staged). For Google Docs (settings FOR_GOOGLE): its figures in the text, none floating, as
    word_for_google says."""
    progress = progress or Progress()
    key = current_key(settings.get("journal")) or "nature"
    google = bool(settings.get(FOR_GOOGLE))
    doc = copy.deepcopy(with_figure_choices(pandoc_doc, settings))
    # (each figure floating where the journal's pages print it, at the top or bottom of a page: Layout's
    # page filling, in Word; the paragraphs marked so Word's pages can be matched to the journal's)
    # (none floating with no pictures to float, nor for Google Docs, which has no frames)
    how = WORD_FIGURES if place_figures and not google and not settings.get(LEAVE_PICTURES) else "off"
    floating = how != "off" and any(not f["pin"] for f in word_figures_of(doc))
    if floating and any(f["where"] for f in word_figures_of(doc)):
        how = "pages"   # (figures given positions: prose's own pages have them there, placing.py)
    figures = _export_images(doc, settings)
    # (the bar's marks, from timings of a long paper: the journal's pages and Word's floating figures
    # take the longest; saving is quick)
    if floating:
        start, split, converted, styled, floated = 0.45, 0.6, 0.7, 0.77, 0.97
    else:
        start = 0.0
        split = 0.4 if figures else 0.0
        converted, styled, floated = split + (0.75 - split) / 2, 0.97, 0.97
    floats, targets = [], None
    if floating:
        progress.begin("Laying out the pages as the journal does, to place the figures", 0.0, start)
        progress.part(0, drift_to=0.9)
        targets = figure_targets(ws, doc, settings, references, progress, how)
        floats = word_figures_of(doc)
        with_block_marks(doc)
        figures = _export_images(doc, settings)
    for i, img in enumerate(figures):
        progress.begin(f"Preparing figure {i + 1} of {len(figures)}", start + (split - start) * i / len(figures),
                       start + (split - start) * (i + 1) / len(figures))
        src = img["c"][2][0]
        kv = dict(img["c"][0][2])
        crop = _crop_of(kv)
        if src.lower().endswith(".pdf") or any(crop):
            name = ws.png_copy(os.path.basename(src), int(kv.get("page", "1") or 1), WORD_DPI, *crop)
            img["c"][2][0] = f"assets/{name}"
            _shown_size(kv, crop)
            img["c"][0][2] = [[k, v] for k, v in kv.items()]
    j = journal(key)
    with staged(ws, out, progress) as tmp:
        refs = None
        if settings.get("cites") and references:
            from .refprep import journal_names
            refs = pandoc_io.write_style_references(os.path.join(os.path.dirname(tmp), "references-export.json"), references, j["csl"],
                                                    journal_names(settings, j))
        progress.begin("Converting to Word", split, converted)
        progress.part(0, drift_to=0.9)
        numbered, _ = heading_numbering(settings)
        ragged = bool(settings.get("raggedRight"))
        threads = word_comment_ids(doc)
        # (each citation linked to its papers, for archive's Word add-in and for co-authors: the carrier)
        carried = None
        if refs:
            doc, carried = carrier_links(doc, references)
            if carried:
                # (the style by its file's name, as archive's add-in finds it: "nature", "plos_genetics")
                carried["style"] = os.path.splitext(os.path.basename(j["csl"] or ""))[0] if j.get("csl") else ""
        pandoc_io.json_to_docx(doc, tmp, key, refs, j["csl"], cwd=ws.dir, numbering="on" if numbered else "off", ragged=ragged,
                               hyphenate=bool(settings.get("hyphenate")))
        progress.begin("Setting the journal's styles and fonts", converted, styled)
        layout = word_layout_of(settings, key)
        submission = bool(settings.get("submission"))
        # (the reference list on a new page: "page break before" on its heading, word_page_breaks)
        steps = [lambda: word_page_breaks(tmp), lambda: word_alignment(tmp, ragged), lambda: word_hyphenation(tmp, bool(settings.get("hyphenate"))),
                 lambda: word_comment_threads(tmp, threads)]
        if layout:
            # (the journal's printed layout, then the document's own choices of font and size over it)
            steps.append(lambda: word_layout(tmp, layout, submission=submission, page=word_page(key), columns=word_columns_for(key)))
            steps.append(lambda: word_fonts(tmp, settings.get("styles") or {}))
            # (headings the class runs into their paragraph: after the fonts, so the punctuation after
            # each takes its heading's)
            steps.append(lambda: word_run_in(tmp, layout, submission=submission))
        else:
            own = document_styles(settings, key)
            styles = {k: {**v, **own.get(k, {})} for k, v in j["styles"].items()}
            if not j.get("word"):
                # (no Word template of its own: the Typeset Pages' page, not prose's reference file's)
                steps.append(lambda: word_page_setup(tmp, word_page(key)))
            steps.append(lambda: word_caption_styles(tmp))
            if (j.get("look") or {}).get("paragraph-indent-mm"):
                # (each section's later paragraphs indented, the first flush: Body Text and First Paragraph)
                steps.append(lambda: word_paragraph_indent(tmp, j["look"]["paragraph-indent-mm"]))
            steps.append(lambda: word_fonts(tmp, styles))
            if (j.get("look") or {}).get("columns"):
                # (a two-column template's sections, as its own Word file has them)
                steps.append(lambda: word_columns(tmp))
        steps.append(lambda: word_equations(tmp))
        if submission:
            # (Submission Version: lines numbered; double-spaced, or as the class's review copy spaces them)
            steps.append(lambda: word_submission(tmp, spacing=not (layout and (layout.get("submission") or {}).get("line_pt"))))
        if j.get("thesis"):
            steps.append(lambda: word_without_title(tmp))
        if j.get("word_header_placeholder"):
            steps.append(lambda: word_running_head(tmp, j["word_header_placeholder"], running_head(pandoc_doc.get("meta", {}))))
        for n, run in enumerate(steps):
            progress.part(n / len(steps), drift_to=(n + 1) / len(steps))
            run()
        if carried:
            word_carrier(tmp, carried)
        # (legend labels set by hand: which they are, to be theirs again when the file comes back)
        owned = [] if settings.get(LEAVE_PICTURES) or settings.get(LEAVE_LEGENDS) else word_own_labels(doc)
        if owned:
            word_custom_properties(tmp, {f"{LABEL_PROP}{n}": json.dumps(v, ensure_ascii=False) for n, v in enumerate(owned, 1)})
        if floats:
            # (last, with the pages as they'll be: the figures floating, each where Word has room for it)
            progress.begin("Placing the figures on the pages", styled, floated)
            progress.part(0, drift_to=0.9)
            word_float_figures(tmp, floats, targets)
        if google:
            word_for_google(tmp, word_figures_of(doc))
        progress.begin("Saving the Word file", floated, 1.0)
        progress.part(0, drift_to=0.9)
    progress.part(1)


# A Word file's stamp: which version of which document it was made from, so that what comes back
# from a co-author is compared with what they were sent (Review ▸ Combine): a custom property,
# prose-version = "<document id>/<version id>", which Word keeps and Google Docs doesn't
_CUSTOM_NS = "http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"
_VT_NS = "http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"


def word_stamp(path: str, value: str, part: str | None = None) -> None:
    """The Word file stamped with the version it was made from (prose-version), its other custom
    properties kept (where its figures were in the text: word_float_figures). part "supplement": it's
    the Supplementary Information's own file (prose-part), so Review ▸ Combine compares only that."""
    word_custom_properties(path, {"prose-version": value, **({"prose-part": part} if part else {})})


def _custom_property(path: str, name: str) -> str | None:
    try:
        with zipfile.ZipFile(path) as z:
            if "docProps/custom.xml" not in z.namelist():
                return None
            m = re.search(rb'name="' + name.encode() + rb'"[^>]*><vt:lpwstr>([^<]*)</vt:lpwstr>', z.read("docProps/custom.xml"))
            return m.group(1).decode("utf-8") if m else None
    except (OSError, zipfile.BadZipFile):
        return None


def word_part_of(path: str) -> str | None:
    """Which part of the document a Word file is ("supplement"), or None: the document's text."""
    return _custom_property(path, "prose-part")


def word_stamp_of(path: str) -> str | None:
    """A Word file's prose-version stamp, or None (another app made it, or Google Docs dropped it)."""
    return _custom_property(path, "prose-version")


def word_running_head(path: str, placeholder: str, text: str) -> None:
    """A template's running head in a Word file: its placeholder ("Author et al. Short Title") in
    the headers replaced by the document's own (the placeholder can be split across runs)."""
    import html
    import re
    with zipfile.ZipFile(path) as z:
        infos = z.infolist()
        parts = {i.filename: z.read(i.filename) for i in infos}
    changed = False
    for name in [n for n in parts if re.match(r"word/header\d*\.xml$", n)]:
        xml = parts[name].decode("utf-8")

        def fix(m):
            para = m.group(0)
            texts = re.findall(r"(<w:t(?: [^>]*)?>)([^<]*)(</w:t>)", para)
            joined = "".join(html.unescape(t[1]) for t in texts)
            if placeholder not in joined:
                return para
            new = html.escape(joined.replace(placeholder, text or "").rstrip(), quote=False)
            first = [True]

            def put(t):
                if first[0]:
                    first[0] = False
                    return f'<w:t xml:space="preserve">{new}</w:t>'
                return "<w:t></w:t>"
            return re.sub(r"<w:t(?: [^>]*)?>[^<]*</w:t>", put, para)
        fixed = re.sub(r"<w:p[ >].*?</w:p>", fix, xml, flags=re.S)
        if fixed != xml:
            parts[name] = fixed.encode("utf-8")
            changed = True
    if not changed:
        return
    tmp = path + ".rh"
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
        for i in infos:
            z.writestr(i, parts[i.filename])
    os.replace(tmp, path)


# Word's styles, by id, and the document's style (Home ▸ Styles) whose font and size each takes; the
# authors and affiliations under the title (prose.lua word_front) take the normal text's; figure
# legends and table captions the Legend style's
WORD_STYLE_IDS = {"Normal": "normal", "Title": "title", "Heading1": "h1", "Heading2": "h2", "Heading3": "h3", "BlockText": "quote",
                  "Author": "normal", "Affiliation": "normal", "ImageCaption": "caption", "TableCaption": "caption"}
# Legends and table captions are upright and regular, whatever pandoc's or a template's Caption style
# says: the label, its separator and the title are bold on their own runs (prose.lua style_legend)
CAPTION_STYLE_IDS = ("ImageCaption", "TableCaption")
UPRIGHT = {"b": '<w:b w:val="0"/>', "bCs": '<w:bCs w:val="0"/>', "i": '<w:i w:val="0"/>', "iCs": '<w:iCs w:val="0"/>'}


_W14 = "http://schemas.microsoft.com/office/word/2010/wordml"
_W15 = "http://schemas.microsoft.com/office/word/2012/wordml"
_MC = "http://schemas.openxmlformats.org/markup-compatibility/2006"


def word_comment_ids(doc: dict) -> dict[str, tuple[str | None, bool]]:
    """The document's comment markers made ready for Word (in place): each numbered, as Word's
    comment ids are numbers (prose's are words), and given only who wrote it and when, as pandoc
    writes every other attribute into the Word file. Returns, for word_comment_threads, each Word
    comment's {id: (the id of the comment it answers, or None; whether its thread is resolved)}: the
    editor writes a thread's replies as markers of their own, saying which they answer ("reply-to")
    and whether the thread is resolved (pandoc.js's commentMarker)."""
    ids: dict[str, str] = {}
    raw: dict[str, tuple[str | None, bool]] = {}

    def walk(x):
        if isinstance(x, dict):
            if x.get("t") == "Span" and any(c in ("comment-start", "comment-end") for c in x["c"][0][1]):
                kv = dict(x["c"][0][2])
                key = kv.get("id") or kv.get("comment-id")
                if key is not None:
                    new = ids.setdefault(key, str(len(ids)))
                    if "comment-start" in x["c"][0][1]:
                        raw[new] = (kv.get("reply-to"), kv.get("resolved") == "true")
                        x["c"][0][2] = [["id", new]] + [[k, kv[k]] for k in ("author", "date") if kv.get(k)]
                    else:
                        x["c"][0][2] = [["id", new]]
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
    walk(doc.get("blocks", []))
    return {new: (ids.get(parent) if parent else None, done) for new, (parent, done) in raw.items()}


def word_comment_threads(path: str, links: dict) -> None:
    """Comment threads as Word keeps them: each reply a comment of its own on the same words, tied
    to the first in word/commentsExtended.xml by the paragraph ids of their last paragraphs, and a
    resolved thread's comments marked done. links: word_comment_ids'. (wordimport.comment_parents
    reads them back; Word, LibreOffice and Google Docs show them as replies.)"""
    import re
    import zipfile
    if not any(parent or done for parent, done in links.values()):
        return   # (no replies and nothing resolved: Word's own reading is right)
    with zipfile.ZipFile(path) as z:
        items = {n: z.read(n) for n in z.namelist()}
    if "word/comments.xml" not in items:
        return
    xml = items["word/comments.xml"].decode("utf-8")
    paras: dict[str, str] = {}

    def tag(m):
        cid, body = m.group(1), m.group(0)
        last = None
        for p in re.finditer(r"<w:p(?=[\s>/])", body):
            last = p
        if last is None:
            return body
        pid = f"{0x1A000000 + len(paras) + 1:08X}"   # (Word's paragraph ids: 8 hex digits, under 80000000)
        paras[cid] = pid
        at = last.end()
        return body[:at] + f' w14:paraId="{pid}" w14:textId="77777777"' + body[at:]
    xml = re.sub(r'<w:comment\b[^>]*\bw:id="(\d+)"[^>]*>.*?</w:comment>', tag, xml, flags=re.S)
    root = re.search(r"<w:comments\b[^>]*>", xml)
    if root and "xmlns:w14=" not in root.group(0):
        head = root.group(0)[:-1] + f' xmlns:w14="{_W14}"' + ("" if "xmlns:mc=" in root.group(0) else f' xmlns:mc="{_MC}" mc:Ignorable="w14"') + ">"
        xml = xml[:root.start()] + head + xml[root.end():]
    items["word/comments.xml"] = xml.encode("utf-8")
    ex = [f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w15:commentsEx xmlns:w15="{_W15}" xmlns:mc="{_MC}" mc:Ignorable="w15">']
    for cid, pid in paras.items():
        parent, done = links.get(cid, (None, False))
        up = f' w15:paraIdParent="{paras[parent]}"' if parent and parent in paras and parent != cid else ""
        ex.append(f'<w15:commentEx w15:paraId="{pid}"{up} w15:done="{1 if done else 0}"/>')
    ex.append("</w15:commentsEx>")
    items["word/commentsExtended.xml"] = "".join(ex).encode("utf-8")
    ct = items["[Content_Types].xml"].decode("utf-8")
    if "/word/commentsExtended.xml" not in ct:
        ct = ct.replace("</Types>", '<Override PartName="/word/commentsExtended.xml" '
                        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml"/></Types>')
        items["[Content_Types].xml"] = ct.encode("utf-8")
    rels = items["word/_rels/document.xml.rels"].decode("utf-8")
    if "commentsExtended.xml" not in rels:
        rels = rels.replace("</Relationships>", '<Relationship Id="rIdProseCommentsEx" '
                            'Type="http://schemas.microsoft.com/office/2011/relationships/commentsExtended" Target="commentsExtended.xml"/></Relationships>')
        items["word/_rels/document.xml.rels"] = rels.encode("utf-8")
    with zipfile.ZipFile(path + ".part", "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in items.items():
            z.writestr(name, data)
    os.replace(path + ".part", path)


# Word's order: in its compatibility options (CT_Compat), "Don't expand character spaces on a line
# that ends with SHIFT+RETURN" comes after these (and every w:compatSetting after it); in its
# settings (CT_Settings), w:compat comes before these
COMPAT_BEFORE_SHIFT_RETURN = ("useSingleBorderforContiguousCells", "wpJustification", "noTabHangInd", "noLeading", "spaceForUL",
                              "noColumnBalance", "balanceSingleByteDoubleByteWidth", "noExtraLineSpacing",
                              "doNotLeaveBackslashAlone", "ulTrailSpace")
SETTINGS_AFTER_COMPAT = ("w:docVars", "w:rsids", "m:mathPr", "w:attachedSchema", "w:themeFontLang", "w:clrSchemeMapping",
                         "w:doNotIncludeSubdocsInStats", "w:doNotAutoCompressPictures", "w:forceUpgrade", "w:captions",
                         "w:readModeInkLockDown", "w:smartTagType", "sl:schemaLibrary", "w:shapeDefaults",
                         "w:doNotEmbedSmartTags", "w:decimalSymbol", "w:listSeparator")


def settings_without_shift_return_expansion(settings: str) -> str:
    """A Word file's settings.xml with "Don't expand character spaces on a line that ends with
    SHIFT+RETURN" (w:doNotExpandShiftReturn) on: in a justified paragraph, Word otherwise spreads a
    line that ends in a line break across the full width (a legend's title on a line of its own,
    then its text). In w:compat, where Word's schema has it; w:compat made where the template has
    none. Once only."""
    if re.search(r"<w:doNotExpandShiftReturn\b", settings):
        return settings
    el = "<w:doNotExpandShiftReturn/>"
    settings = re.sub(r"<w:compat\s*/>", "<w:compat></w:compat>", settings, count=1)
    compat = re.search(r"<w:compat\b[^>]*>(.*?)</w:compat>", settings, re.S)
    if compat:
        before = [m for m in re.finditer(r"<w:(\w+)\b[^>]*/>|<w:(\w+)\b[^>]*>.*?</w:\2>", compat.group(1), re.S)
                  if (m.group(1) or m.group(2)) in COMPAT_BEFORE_SHIFT_RETURN]
        at = compat.start(1) + (before[-1].end() if before else 0)
        return settings[:at] + el + settings[at:]
    after = re.search(r"<(?:" + "|".join(SETTINGS_AFTER_COMPAT) + r"|w1[45]:|w16\w*:)\w*\b", settings)
    at = after.start() if after else settings.rindex("</w:settings>")
    return settings[:at] + f"<w:compat>{el}</w:compat>" + settings[at:]


def word_alignment(path: str, ragged: bool) -> None:
    """Alignment in a Word file: the document's (Normal justified, or left with Justify Text off;
    headings and the title left as Word has them; pictures centred), and each paragraph aligned by hand (the filter
    leaves a bookmark prosealign_<how>_<n> at its start: it becomes the paragraph's w:jc)."""
    import re
    import zipfile
    with zipfile.ZipFile(path) as z:
        items = {n: z.read(n) for n in z.namelist()}
    doc = items["word/document.xml"].decode("utf-8")
    jc = {"left": "left", "center": "center", "right": "right", "justify": "both"}

    def put_jc(ppr: str, how: str) -> str:
        """w:jc into a paragraph's w:pPr, where Word's schema has it (before these, else last)."""
        ppr = re.sub(r"<w:jc [^>]*/>", "", ppr)
        el = f'<w:jc w:val="{how}"/>'
        m = re.search(r"<w:(textDirection|textAlignment|textboxTightWrap|outlineLvl|divId|cnfStyle|rPr|sectPr|pPrChange)\b", ppr)
        return ppr[:m.start()] + el + ppr[m.start():] if m else ppr.replace("</w:pPr>", el + "</w:pPr>")

    def fix(m):
        p = m.group(0)
        b = re.search(r'<w:bookmarkStart w:id="(\d+)" w:name="_?prosealign_(left|center|right|justify)_\d+"\s*/>', p)   # (pandoc hides it: a leading _)
        if not b:
            return p
        p = p.replace(b.group(0), "")
        p = re.sub(rf'<w:bookmarkEnd w:id="{b.group(1)}"\s*/>', "", p)
        how = jc[b.group(2)]
        if "<w:pPr>" in p or "<w:pPr " in p:
            return re.sub(r"<w:pPr\b[^>]*>.*?</w:pPr>", lambda q: put_jc(q.group(0), how), p, count=1, flags=re.S)
        return re.sub(r"(<w:p\b[^>]*>)", rf'\1<w:pPr><w:jc w:val="{how}"/></w:pPr>', p, count=1)
    doc = re.sub(r"<w:p\b[^>]*>.*?</w:p>", fix, doc, flags=re.S)
    items["word/document.xml"] = doc.encode("utf-8")
    # The document's own: Normal justified (or left); headings and the title left; pictures centred
    # (their paragraphs, Captioned Figure and Figure), as on the pages
    styles = items["word/styles.xml"].decode("utf-8")

    def style_jc(m):
        st, sid = m.group(0), m.group(1)
        how = (("left" if ragged else "both") if sid == "Normal"
               else "left" if re.match(r"(Heading\d|Title|Subtitle)$", sid)
               else "center" if sid in ("Figure", "CaptionedFigure") else None)
        if how is None:
            return st
        if "<w:pPr>" in st or "<w:pPr " in st:
            return re.sub(r"<w:pPr\b[^>]*>.*?</w:pPr>", lambda q: put_jc(q.group(0), how), st, count=1, flags=re.S)
        el = f'<w:pPr><w:jc w:val="{how}"/></w:pPr>'
        return st.replace("<w:rPr>", el + "<w:rPr>", 1) if "<w:rPr>" in st else st.replace("</w:style>", el + "</w:style>", 1)
    styles = re.sub(r'<w:style w:type="paragraph"[^>]*w:styleId="([^"]+)"[^>]*>.*?</w:style>', style_jc, styles, flags=re.S)
    # (table notes, the "Table Note" style pandoc makes: 9 pt, close together, left-aligned)
    styles = re.sub(r'(<w:style w:type="paragraph"[^>]*w:styleId="TableNote"[^>]*>)(.*?)(</w:style>)',
                    lambda m: m.group(1) + m.group(2) + ('' if "<w:pPr" in m.group(2) else '<w:pPr><w:spacing w:before="0" w:after="40"/><w:jc w:val="left"/></w:pPr>')
                    + ('' if "<w:rPr" in m.group(2) else '<w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>') + m.group(3), styles, flags=re.S)
    items["word/styles.xml"] = styles.encode("utf-8")
    # (a justified line ending in a line break left as it is, not spread across the page: a legend's
    # title on a line of its own, its panels' lines)
    items["word/settings.xml"] = settings_without_shift_return_expansion(items["word/settings.xml"].decode("utf-8")).encode("utf-8")
    tmp = path + ".align.tmp"
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
        for n, data in items.items():
            z.writestr(n, data)
    os.replace(tmp, path)


# Word's order: in its settings, automatic hyphenation comes after these (CT_Settings); in a
# paragraph style's properties, "Don't hyphenate" comes before these (CT_PPrBase)
SETTINGS_BEFORE_HYPHENATION = ("writeProtection", "view", "zoom", "removePersonalInformation", "removeDateAndTime",
                               "doNotDisplayPageBoundaries", "displayBackgroundShape", "printPostScriptOverText",
                               "printFractionalCharacterWidth", "printFormsData", "embedTrueTypeFonts", "embedSystemFonts",
                               "saveSubsetFonts", "saveFormsData", "mirrorMargins", "alignBordersAndEdges",
                               "bordersDoNotSurroundHeader", "bordersDoNotSurroundFooter", "gutterAtTop", "hideSpellingErrors",
                               "hideGrammaticalErrors", "activeWritingStyle", "proofState", "formsDesign", "attachedTemplate",
                               "linkStyles", "stylePaneFormatFilter", "stylePaneSortMethod", "documentType", "mailMerge",
                               "revisionView", "trackRevisions", "doNotTrackMoves", "doNotTrackFormatting", "documentProtection",
                               "autoFormatOverride", "styleLockTheme", "styleLockQFSet", "defaultTabStop")
PPR_AFTER_HYPHENS = ("kinsoku", "wordWrap", "overflowPunct", "topLinePunct", "autoSpaceDE", "autoSpaceDN", "bidi",
                     "adjustRightInd", "snapToGrid", "spacing", "ind", "contextualSpacing", "mirrorIndents", "suppressOverlap",
                     "jc", "textDirection", "textAlignment", "textboxTightWrap", "outlineLvl", "divId", "cnfStyle", "rPr",
                     "sectPr", "pPrChange")


def word_hyphenation(path: str, on: bool) -> None:
    """Hyphenation in a Word file, as Layout ▸ Hyphenate says: off (no word broken with a hyphen at
    a line's end, Word's own default), or Word's automatic hyphenation on, with the title, the
    authors and the headings left unhyphenated (their styles' "Don't hyphenate"), as on the pages.
    The author lines typed under the title carry a bookmark (prosenohyph_<n>, prose.lua) at each
    one's start: those paragraphs get "Don't hyphenate" of their own, and the bookmarks go."""
    import re
    import zipfile
    with zipfile.ZipFile(path) as z:
        items = {n: z.read(n) for n in z.namelist()}
    el = "<w:suppressAutoHyphens/>"

    def into_ppr(ppr: str) -> str:
        """"Don't hyphenate" into a paragraph's (or a style's) w:pPr, where Word's schema has it."""
        if "<w:suppressAutoHyphens" in ppr:
            return ppr
        m = re.search(r"<w:(" + "|".join(PPR_AFTER_HYPHENS) + r")\b", ppr)
        return ppr[:m.start()] + el + ppr[m.start():] if m else ppr.replace("</w:pPr>", el + "</w:pPr>")
    settings = re.sub(r"<w:autoHyphenation\b[^>]*/>", "", items["word/settings.xml"].decode("utf-8"))
    if on:
        # (after the last of the settings Word has before it, else first)
        last = None
        for m in re.finditer(r"<w:(\w+)\b[^>]*/>", settings):
            if m.group(1) in SETTINGS_BEFORE_HYPHENATION:
                last = m
        at = last.end() if last else re.search(r"<w:settings\b[^>]*>", settings).end()
        settings = settings[:at] + "<w:autoHyphenation/>" + settings[at:]
    items["word/settings.xml"] = settings.encode("utf-8")
    doc = items["word/document.xml"].decode("utf-8")
    if "prosenohyph_" in doc:
        def typed(m):
            par = m.group(0)
            b = re.search(r'<w:bookmarkStart w:id="(\d+)" w:name="_?prosenohyph_\d+"\s*/>', par)   # (pandoc hides it: a leading _)
            if not b:
                return par
            par = re.sub(rf'<w:bookmarkEnd w:id="{b.group(1)}"\s*/>', "", par.replace(b.group(0), ""))
            if not on:
                return par
            if re.search(r"<w:pPr\b[^>]*/>", par[:par.find("<w:r")] if "<w:r" in par else par):
                return re.sub(r"<w:pPr\b[^>]*/>", f"<w:pPr>{el}</w:pPr>", par, count=1)
            if "<w:pPr>" in par or "<w:pPr " in par:
                return re.sub(r"<w:pPr\b[^>]*>.*?</w:pPr>", lambda q: into_ppr(q.group(0)), par, count=1, flags=re.S)
            return re.sub(r"(<w:p\b[^>]*>)", rf"\1<w:pPr>{el}</w:pPr>", par, count=1)
        items["word/document.xml"] = re.sub(r"<w:p\b[^>]*>.*?</w:p>", typed, doc, flags=re.S).encode("utf-8")
    if on:
        def no_hyphens(m):
            st = m.group(0)
            if "<w:suppressAutoHyphens" in st:
                return st
            if re.search(r"<w:pPr\s*/>", st):
                return re.sub(r"<w:pPr\s*/>", f"<w:pPr>{el}</w:pPr>", st, count=1)
            if "<w:pPr>" in st or "<w:pPr " in st:
                return re.sub(r"<w:pPr\b[^>]*>.*?</w:pPr>", lambda q: into_ppr(q.group(0)), st, count=1, flags=re.S)
            ppr = f"<w:pPr>{el}</w:pPr>"
            return st.replace("<w:rPr>", ppr + "<w:rPr>", 1) if "<w:rPr>" in st else st.replace("</w:style>", ppr + "</w:style>", 1)
        styles = items["word/styles.xml"].decode("utf-8")
        styles = re.sub(r'<w:style w:type="paragraph"[^>]*w:styleId="(?:Title|Subtitle|Author|Affiliation|Correspondence|AbstractTitle|Heading\d)"[^>]*>.*?</w:style>',
                        no_hyphens, styles, flags=re.S)
        items["word/styles.xml"] = styles.encode("utf-8")
    tmp = path + ".hyphens.tmp"
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
        for n, data in items.items():
            z.writestr(n, data)
    os.replace(tmp, path)


def word_page_breaks(path: str) -> None:
    """The reference list on a new page in Word: the paragraph the filter marked with a bookmark
    (prosepagebreak…, after_citeproc.lua: the References heading; a dissertation's chapter lists,
    prose.lua) gets "page break before" of its own (Word adds no page where it's at a page's top
    already, and it stays with the heading when the heading is edited), and the bookmark goes."""
    import zipfile
    with zipfile.ZipFile(path) as z:
        if "prosepagebreak" not in z.read("word/document.xml").decode("utf-8"):
            return
    infos, items = _zip_items(path)
    doc = items["word/document.xml"].decode("utf-8")

    prev = [""]

    def mark(m):
        par, before = m.group(0), prev[0]
        prev[0] = par
        b = re.search(r'<w:bookmarkStart w:id="(\d+)" w:name="_?prosepagebreak[\w-]*"\s*/>', par)   # (pandoc hides it: a leading _)
        if not b:
            return par
        par = re.sub(rf'<w:bookmarkEnd w:id="{b.group(1)}"\s*/>', "", par.replace(b.group(0), ""))
        pb = "<w:pageBreakBefore/>"
        # (straight after a page's start already, a two-column template's end: its small empty
        # paragraph starting the page, prose.lua set_columns: a second break would leave a page empty)
        if "<w:pageBreakBefore/>" in before and "<w:t" not in before:
            return par
        empty = re.match(r"(<w:p\b[^>]*>)<w:pPr\s*/>", par)
        if empty:
            return par.replace(empty.group(0), f"{empty.group(1)}<w:pPr>{pb}</w:pPr>", 1)
        ppr = re.match(r"(<w:p\b[^>]*>)<w:pPr>(.*?)</w:pPr>", par, flags=re.S)
        if ppr:
            inner = _props_with(ppr.group(2), {"pageBreakBefore": pb}, PPR_ORDER)
            return par.replace(ppr.group(0), f"{ppr.group(1)}<w:pPr>{inner}</w:pPr>", 1)
        return re.sub(r"(<w:p\b[^>]*>)", rf"\1<w:pPr>{pb}</w:pPr>", par, count=1)
    items["word/document.xml"] = re.sub(r"<w:p\b[^>]*>.*?</w:p>", mark, doc, flags=re.S).encode("utf-8")
    _zip_write(path, infos, items, ".pagebreaks.tmp")


# Word's order for a run's properties: an element out of order, or one there twice, makes Word
# call the file damaged
RUN_PROPS_ORDER = ["rStyle", "rFonts", "b", "bCs", "i", "iCs", "caps", "smallCaps", "strike", "dstrike", "outline", "shadow",
                   "emboss", "imprint", "noProof", "snapToGrid", "vanish", "webHidden", "color", "spacing", "w", "kern",
                   "position", "sz", "szCs", "highlight", "u", "effect", "bdr", "shd", "fitText", "vertAlign", "rtl", "cs",
                   "em", "lang", "eastAsianLayout", "specVanish", "oMath"]


def run_props_with(inner: str, new: dict) -> str:
    """A run's properties (the inside of a w:rPr) with these set ({name: element}): each one
    replacing the one there, all of them in Word's order."""
    import re
    simple = r"<w:(\w+)\b[^>]*/>"
    if re.sub(simple, "", inner).strip():
        # (something other than simple properties: the new ones first, the rest as it was)
        return "".join(new.values()) + re.sub(r"<w:(" + "|".join(new) + r")\b[^>]*/>", "", inner)
    props = [(m.group(1), m.group(0)) for m in re.finditer(simple, inner) if m.group(1) not in new]
    props += list(new.items())
    rank = {name: i for i, name in enumerate(RUN_PROPS_ORDER)}
    props.sort(key=lambda p: rank.get(p[0], len(RUN_PROPS_ORDER)))
    return "".join(el for _, el in props)


def style_run_props(block: str, new: dict) -> str:
    """A style (its w:style element) with these run properties set ({name: element})."""
    import re
    m = re.search(r"<w:rPr>(.*?)</w:rPr>|<w:rPr\s*/>", block, re.S)
    if m:
        return block[:m.start()] + "<w:rPr>" + run_props_with(m.group(1) or "", new) + "</w:rPr>" + block[m.end():]
    return block.replace("</w:style>", "<w:rPr>" + run_props_with("", new) + "</w:rPr></w:style>", 1)


def word_without_title(path: str) -> None:
    """A dissertation's Word file without the title pandoc puts at the top: the title page, which
    comes first, has it (the title stays in the file's properties)."""
    import re
    with zipfile.ZipFile(path) as z:
        infos = z.infolist()
        files = {i.filename: z.read(i.filename) for i in infos}
    xml = files["word/document.xml"].decode("utf-8")
    new = re.sub(r'<w:p\b(?:(?!<w:p\b).)*?<w:pStyle w:val="Title"\s*/>.*?</w:p>', "", xml, count=1, flags=re.S)
    if new == xml:
        return
    files["word/document.xml"] = new.encode("utf-8")
    with zipfile.ZipFile(path + ".title", "w", zipfile.ZIP_DEFLATED) as z:
        for i in infos:
            z.writestr(i, files[i.filename])
    os.replace(path + ".title", path)


def word_fonts(path: str, styles: dict) -> None:
    """Fonts in a Word file, as Word's own styles: each style's font and size as the document has
    them, and the styles the filter made for text given another font or size ("Prose font: Arial;
    size: 14pt"); highlights, font colours and capitals on the runs themselves."""
    import re
    with zipfile.ZipFile(path) as z:
        infos = z.infolist()
        files = {i.filename: z.read(i.filename) for i in infos}
    xml = files["word/styles.xml"].decode("utf-8")

    def with_props(block, font, size):
        new = {}
        if font:
            new["rFonts"] = f'<w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:cs="{font}" w:eastAsia="{font}"/>'
        if size:
            half = int(round(float(size) * 2))
            new["sz"] = f'<w:sz w:val="{half}"/>'
            new["szCs"] = f'<w:szCs w:val="{half}"/>'
        return style_run_props(block, new) if new else block

    def fix(m):
        block = m.group(0)
        name = re.search(r'<w:name w:val="([^"]+)"', block)
        if name and name.group(1).startswith("Prose "):
            font = re.search(r"font: ([^;]+)", name.group(1))
            size = re.search(r"size: ([\d.]+)pt", name.group(1))
            return with_props(block, font.group(1).strip() if font else None, size.group(1) if size else None)
        sid = re.search(r'w:styleId="([^"]+)"', block)
        if sid and sid.group(1) in CAPTION_STYLE_IDS:
            block = style_run_props(block, UPRIGHT)
        key = WORD_STYLE_IDS.get(sid.group(1)) if sid else None
        if key and styles.get(key):
            return with_props(block, styles[key].get("font"), styles[key].get("size"))
        return block

    files["word/styles.xml"] = re.sub(r"<w:style\b.*?</w:style>", fix, xml, flags=re.S).encode("utf-8")
    # Highlights, font colours and capitals ("Prose highlight: green; color: C00000; caps"): on each run
    # itself, as Word keeps them (so its highlighter's No Color takes one off); the style keeps the
    # font and size, or goes when it has neither
    direct = {}
    for m in re.finditer(r'<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>.*?</w:style>', xml, flags=re.S):
        name = re.search(r'<w:name w:val="([^"]+)"', m.group(0))
        if not name or not name.group(1).startswith("Prose "):
            continue
        parts = [x.strip() for x in name.group(1)[6:].split(";")]
        props = {}
        for part in parts:
            if part.startswith("color: ") and re.fullmatch(r"[0-9A-Fa-f]{6}", part[7:]):
                props["color"] = f'<w:color w:val="{part[7:].upper()}"/>'
            elif part.startswith("highlight: ") and re.fullmatch(r"[A-Za-z]+", part[11:]):
                props["highlight"] = f'<w:highlight w:val="{part[11:]}"/>'
            elif part == "caps":
                props["caps"] = "<w:caps/>"
        if props:
            direct[m.group(1)] = (props, any(p.startswith(("font: ", "size: ")) for p in parts))

    def run_fix(m):
        inner = m.group(1)
        sid = re.search(r'<w:rStyle w:val="([^"]+)"\s*/>', inner)
        if not sid or sid.group(1) not in direct:
            return m.group(0)
        props, keep = direct[sid.group(1)]
        if not keep:
            inner = re.sub(r'<w:rStyle w:val="[^"]+"\s*/>', "", inner)
        return "<w:rPr>" + run_props_with(inner, props) + "</w:rPr>"
    if direct:
        for part in ("word/document.xml", "word/footnotes.xml", "word/endnotes.xml"):
            if part in files:
                files[part] = re.sub(r"<w:rPr>(.*?)</w:rPr>", run_fix, files[part].decode("utf-8"), flags=re.S).encode("utf-8")
    with zipfile.ZipFile(path + ".fonts", "w", zipfile.ZIP_DEFLATED) as z:
        for i in infos:
            z.writestr(i, files[i.filename])
    os.replace(path + ".fonts", path)


# What a page can carry besides what it shows: notes and links (the pages and LaTeX draw neither),
# another program's own working copy of the drawing, a thumbnail, and links into the rest of its PDF
_PAGE_EXTRAS = ("/Annots", "/PieceInfo", "/Thumb", "/B", "/AA", "/StructParents", "/Tabs")


def one_page_pdf(src: str, page: int, out: str) -> bool:
    """Page `page` (1 = the first) of a PDF of several pages as a PDF of its own at out: the page as
    it is (its vectors, fonts, pictures, size and boxes), with only what it uses, so figures that are
    pages of one large PDF don't each carry all of it. False, and nothing written, when the PDF has
    one page already or can't be taken apart: the file is used whole."""
    import pikepdf
    try:
        with pikepdf.open(src) as whole, pikepdf.new() as one:
            if len(whole.pages) < 2 or not 1 <= page <= len(whole.pages):
                return False
            one.pages.append(whole.pages[page - 1])
            for k in _PAGE_EXTRAS:
                if k in one.pages[0].obj:
                    del one.pages[0].obj[k]
            # (which layers are hidden, and the colours it was made for, are said once for the whole PDF)
            for k in ("/OCProperties", "/OutputIntents"):
                if k in whole.Root:
                    one.Root[k] = one.copy_foreign(whole.make_indirect(whole.Root[k]))
            # (pages often share one list of pictures and fonts: those this page doesn't use go)
            one.remove_unreferenced_resources()
            one.save(out, min_version=whole.pdf_version, deterministic_id=True)
        return True
    except (pikepdf.PdfError, pikepdf.PasswordError, pikepdf.ForeignObjectError, ValueError, RuntimeError, NotImplementedError):
        if os.path.exists(out):
            os.remove(out)
        return False


def export_latex(ws, pandoc_doc: dict, settings: dict, references: list, out_zip: str, build_pdf: bool = True,
                 progress: Progress | None = None) -> dict:
    """A zip the journal can take: manuscript.tex, the journal's class and bibliography style,
    references.bib, figures/fig1.pdf... (each with only the page its figure shows) and, when Tectonic is available, manuscript.pdf as a check.
    {"pdf": bool, "log": str}."""
    key = current_key(settings.get("journal")) or "nature"
    from .journals import template_spec
    spec = template_spec(key)    # the journal's LaTeX files: class, styles, bibliography style (its journal file's "latex")
    if spec is None:
        raise FileNotFoundError(f"{key} has no LaTeX template")
    progress = progress or Progress()
    tectonic = tool("tectonic") or os.path.join(os.path.dirname(sys.executable), "tectonic")
    checking = build_pdf and os.path.exists(tectonic)
    doc = copy.deepcopy(with_figure_choices(pandoc_doc, settings))
    with Staging(ws) as stage:
        tmp = stage.dir
        pkg = os.path.join(tmp, "manuscript")
        os.makedirs(os.path.join(pkg, "figures"))
        # 1. Figures, renamed fig1, fig2... in order
        figures = _export_images(doc, settings)
        n = 0
        for img in figures:
            progress.begin(f"Copying figure {n + 1} of {len(figures)}", 0.15 * n / len(figures), 0.15 * (n + 1) / len(figures))
            src = img["c"][2][0]
            n += 1
            asset = os.path.basename(src)
            ext = os.path.splitext(src)[1].lower()
            kv = dict(img["c"][0][2])
            crop = _crop_of(kv)
            if ext != ".pdf" and any(crop):
                # A cropped PNG or JPEG goes in cropped: LaTeX trims a picture in its own units,
                # which it takes as 72 dpi when the file doesn't say. PDFs are trimmed exactly.
                asset, ext = ws.png_copy(asset, 1, 300, *crop), ".png"
                _shown_size(kv, crop)
                img["c"][0][2] = [[k, v] for k, v in kv.items()]
            name = f"figures/fig{n}{ext}"
            if ext == ".pdf" and one_page_pdf(ws.asset_path(asset), int(kv.get("page", "1") or 1), os.path.join(pkg, name)):
                kv["page"] = "1"   # (its file holds that page alone)
                img["c"][0][2] = [[k, v] for k, v in kv.items()]
            else:
                shutil.copyfile(ws.asset_path(asset), os.path.join(pkg, name))
            img["c"][2][0] = name
        # 2. References as BibTeX, and the journal's own class and style. A template whose
        #    citations are "csl" has its references written out in the journal's style instead
        #    (the BibTeX file still goes in the zip)
        bibstem, refs_json = "", None
        progress.begin("Writing the references", 0.15, 0.2)
        if settings.get("cites") and references:
            # (LF on every system, as the rest of the package: the same package from Windows as from a Mac)
            with open(os.path.join(pkg, "references.bib"), "w", encoding="utf-8", newline="\n") as fh:
                # (long words in its titles given places to break: the journal's style prints them, longwords.py;
                # titles exactly as stored, not pandoc's title case: refexport.for_latex)
                # (the document's choice of journal names, in the form of the journal's style: refprep)
                from .refexport import for_latex
                from .refprep import journal_names
                fh.write(breakable_bib(for_latex(references, journal(key)["csl"], journal_names(settings, journal(key)))))
            if spec.get("citations") == "csl":
                refs_json = pandoc_io.write_style_references(os.path.join(tmp, "references.json"), references, journal(key)["csl"],
                                                             journal_names(settings, journal(key)))
            else:
                bibstem = "references"
        for f in spec.get("files", []):
            dst = os.path.join(pkg, f)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copyfile(pandoc_io.template(key, f), dst)
        # (the publisher's own files, which prose doesn't include: from this computer's copies, got
        # the first time they were needed, with prose's corrections: templatefiles.py)
        templatefiles.copy_files(key, pkg)
        progress.begin("Writing the LaTeX", 0.2, 0.3 if checking else 0.85)
        progress.part(0, drift_to=0.9)
        variables = {"bibstem": bibstem, "submission": bool(settings.get("submission")), "hyphenate": bool(settings.get("hyphenate"))}
        variables.update(templatefiles.variables(key))   # (e.g. "harvard": the publisher's Harvard style is here)
        if (journal(key).get("look") or {}).get("running-head"):
            variables["running-head"] = latex_text(running_head(pandoc_doc.get("meta", {})))
        numbered, _ = heading_numbering(settings)
        variables["numbered-headings"] = numbered
        # (a General document's own look, its styles and theme, as on its pages: latexlook.py)
        look, notes = latexlook.latex_look(settings)
        font_note = latex_font_note(settings, key)
        if font_note:
            notes = [*notes, font_note]

        def write_tex(with_look: bool) -> None:
            tex = pandoc_io.json_to_latex(doc, key, {**variables, **({"prose-look": look} if with_look and look else {})},
                                          refs_path=refs_json, csl=journal(key)["csl"] if refs_json else None,
                                          numbering="on" if numbered else "off", ragged=bool(settings.get("raggedRight")))
            with open(os.path.join(pkg, "manuscript.tex"), "w", encoding="utf-8", newline="\n") as fh:
                fh.write(tex)
        write_tex(True)
        # 3. A PDF built from it, so the package is known to compile
        result = {"pdf": False, "log": ""}
        if checking:
            progress.begin("Checking that the LaTeX compiles", 0.3, 0.92)
            ok, log = _compile_check(tectonic, pkg, progress)
            if not ok and look:
                # (never a failed export over the look: the standard article, and why)
                write_tex(False)
                ok, log = _compile_check(tectonic, pkg, progress)
                notes = [f"Your fonts and styles couldn't be typeset in LaTeX ({_last_error(log)}), so the package uses LaTeX's standard look"]
            result = {"pdf": ok, "log": log[-4000:]}
        if notes:
            result["notes"] = notes
        progress.begin("Zipping the package", 0.92 if checking else 0.85, 1.0)
        progress.part(0, drift_to=0.9)
        # (zipped here, in the private folder, and put in place when it's whole: place)
        zipped = os.path.join(tmp, "package.zip")
        with zipfile.ZipFile(zipped, "w", zipfile.ZIP_DEFLATED) as z:
            for root, _, files in os.walk(pkg):
                for f in files:
                    full = os.path.join(root, f)
                    z.write(full, os.path.relpath(full, tmp))
        progress.check()
        sweep_export_leftovers(os.path.dirname(os.path.abspath(out_zip)))
        place(zipped, out_zip)
        progress.part(1)
        return result


def _pt(size) -> str:
    return f"{float(size):g} pt"


def _font_words(f: dict) -> str:
    return " ".join(x for x in (f.get("font"), _pt(f["size"]) if f.get("size") else None) if x)


def latex_font_note(settings: dict, key: str) -> str | None:
    """What the LaTeX package says about fonts when its journal's class sets them: the class keeps its
    own font (it is what the journal typesets LaTeX with), so a font the journal asks for in a
    submitted manuscript, or the document's own, is in the Word file, the pages and the PDF only.
    None for a template prose made itself (General: latexlook.py) or when there's nothing to say."""
    j = journal(key)
    if j["key"] == "general" or template_spec_of(key) is None:
        return None
    own = document_font(settings)
    stated = stated_font(j.get("manuscript_font"))
    if own:
        keeps = (f"The LaTeX keeps {j['name']}'s own LaTeX look and font." if j.get("house") else
                 f"The LaTeX keeps {j['name']}'s class and its own font, as the journal typesets LaTeX with its class.")
        return f"Your font for the whole document ({_font_words(own)}) is in the Word file, the pages and the PDF. {keeps}"
    if stated:
        rec = j["manuscript_font"]
        when = {"revision": " in a revised manuscript", "final": " in the final files"}.get(rec.get("stage"), " in a submitted manuscript")
        return (f"{j['name']}'s author guidelines ask for {_font_words(stated)}{when}: the Word file, the pages and the PDF use it. "
                f"The LaTeX keeps the class's own font, as {j['name']} typesets LaTeX with its class; "
                f"send the PDF or the Word file where a manuscript in {stated.get('font') or _font_words(stated)} is wanted.")
    return None


def template_spec_of(key: str) -> dict | None:
    from .journals import template_spec
    try:
        return template_spec(key)
    except Exception:   # noqa: BLE001 (no template: nothing to say)
        return None


def _last_error(log: str) -> str:
    """The first LaTeX error in Tectonic's output, short."""
    for line in log.splitlines():
        if line.startswith("error:") or line.startswith("!"):
            return line.lstrip("!").removeprefix("error:").strip()[:160]
    return "Tectonic stopped"


def _compile_check(tectonic: str, pkg: str, progress: Progress) -> tuple[bool, str]:
    """Tectonic on the package, the bar following the passes it reports (TeX, BibTeX, TeX again,
    the PDF). Returns (it compiled, what it said)."""
    # (an index: sorted first from a compile of its own, as makeindex would, so the PDF has it: indexing.py)
    from .indexing import index_pass
    index_pass(lambda out: subprocess.run([tectonic, "-X", "compile", "-k", "-o", out, "manuscript.tex"], cwd=pkg, capture_output=True, timeout=900, **HIDDEN), pkg)
    # (its notes on each pass come on standard output, its warnings and errors on the other)
    proc = subprocess.Popen([tectonic, "-X", "compile", "manuscript.tex"], cwd=pkg, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace", bufsize=1, **HIDDEN)
    progress.proc = proc
    lines, reruns = [], 0
    step = "Checking that the LaTeX compiles"
    progress.part(0, drift_to=0.4)
    try:
        for line in proc.stdout:
            lines.append(line)
            if "Running TeX" in line:
                progress.part(0.05, drift_to=0.4, step=f"{step}: first pass")
            elif "Running BibTeX" in line:
                progress.part(0.45, drift_to=0.6, step=f"{step}: the references")
            elif "Rerunning TeX" in line:
                reruns += 1
                f = min(0.85, 0.55 + 0.15 * reruns)
                progress.part(f, drift_to=min(0.9, f + 0.12), step=f"{step}: pass {reruns + 1}")
            elif "xdvipdfmx" in line:
                progress.part(0.9, drift_to=0.98, step=f"{step}: making the PDF")
            elif "Writing `" in line:
                progress.part(0.98)
            elif "downloading" in line.lower():
                progress.part(0, drift_to=0.4, step="Fetching the template's LaTeX packages (only the first time)")
        proc.wait()
    finally:
        progress.proc = None
    progress.check()
    return proc.returncode == 0, "".join(lines)


# ---------------------------------------------------------------------------------------------
# The Submission Package (File ▸ Submission Package…): the files a journal's submission system asks
# for, in a folder beside the document. The editor sends its versions of the document: "clean"
# (tracked changes accepted, comments left out), "marked" (the changes shown: a revision's marked-up
# copy), "blinded" and "title_page" (double-anonymised review: the manuscript without the authors,
# and the authors on a page of their own).

def figure_file(ws, src: str, kv: dict, fmt: str, dpi: int, out: str) -> None:
    """One figure as a file of its own, as it shows in the document (cropped): a vector PDF (the
    figure's own drawing, its text still text) or a TIFF at dpi (for journals that want TIFFs)."""
    import typst
    crop = _crop_of(kv)
    top, bottom, left, right = crop
    page = int(kv.get("page", "1") or 1)
    if fmt == "pdf" and src.lower().endswith(".pdf"):
        full_w, full_h = _mm(kv.get("width")), _mm(kv.get("height"))
        if not full_w or not full_h:
            from . import pdf
            w_pt, h_pt = pdf.page_size(ws.asset_path(os.path.basename(src)), page)
            full_w, full_h = w_pt * 25.4 / 72, h_pt * 25.4 / 72
        w, h = max(0.1, full_w - left - right), max(0.1, full_h - top - bottom)
        # (its page taken out first, with only what it uses: Typst would keep every picture and font on
        # a list the PDF's pages share)
        asset = ws.asset_path(os.path.basename(src))
        alone = os.path.join(ws.dir, f"figure-file-{os.getpid()}.pdf")
        if one_page_pdf(asset, page, alone):
            asset, page = alone, 1
        # (with "/": Typst refuses a path with a backslash, Windows' own separator)
        rel = os.path.relpath(asset, ws.dir).replace(os.sep, "/")
        # (its height too: given only a width, Typst would centre it in the shorter box, the crop
        # landing (top + bottom) / 2 too far down it)
        source = (f'#set page(width: {w:.3f}mm, height: {h:.3f}mm, margin: 0pt)\n'
                  f'#box(width: {w:.3f}mm, height: {h:.3f}mm, clip: true, move(dx: -{left:.3f}mm, dy: -{top:.3f}mm, '
                  f'image("{rel}", width: {full_w:.3f}mm, height: {full_h:.3f}mm, page: {page})))\n')
        main = os.path.join(ws.dir, f"figure-file-{os.getpid()}.typ")
        with open(main, "w", encoding="utf-8") as fh:
            fh.write(source)
        try:
            data = typst.compile(main, root=ws.dir, format="pdf")
        finally:
            os.remove(main)
            if asset == alone:
                os.remove(alone)
        with open(out, "wb") as fh:
            fh.write(data)
        return
    from PIL import Image
    name = ws.png_copy(os.path.basename(src), page, dpi, *crop)
    with Image.open(ws.asset_path(name)) as im:
        im = im.convert("RGB") if im.mode not in ("RGB", "L") else im
        im.save(out, format="TIFF", compression="tiff_lzw", dpi=(dpi, dpi))


def word_submission(path: str, spacing: bool = True) -> None:
    """A Word manuscript as a review copy: lines numbered (continuously) and the text double-spaced
    (spacing; else as word_layout spaced it, as the journal's class spaces its review copy)."""
    with zipfile.ZipFile(path) as z:
        infos = z.infolist()
        files = {i.filename: z.read(i.filename) for i in infos}
    doc = files["word/document.xml"].decode("utf-8")
    numbering = '<w:lnNumType w:countBy="1" w:restart="continuous"/>'

    def section(m):
        sp = m.group(0)
        if "<w:lnNumType" in sp:
            return sp
        # (where Word's schema has it: after the page's size and margins)
        for after in (r"<w:pgMar\b[^>]*/>", r"<w:pgSz\b[^>]*/>"):
            hit = re.search(after, sp)
            if hit:
                return sp[:hit.end()] + numbering + sp[hit.end():]
        return re.sub(r"(<w:sectPr\b[^>]*>)", r"\1" + numbering, sp, count=1)
    doc = re.sub(r"<w:sectPr\b[^>]*>.*?</w:sectPr>", section, doc, flags=re.S)
    files["word/document.xml"] = doc.encode("utf-8")
    styles = files["word/styles.xml"].decode("utf-8")
    if not spacing:
        with zipfile.ZipFile(path + ".sub", "w", zipfile.ZIP_DEFLATED) as z:
            for i in infos:
                z.writestr(i, files[i.filename])
        os.replace(path + ".sub", path)
        return

    def normal(m):
        st = m.group(0)
        spacing = '<w:spacing w:line="480" w:lineRule="auto"/>'
        if re.search(r"<w:spacing\b", st):
            def fix(s):
                s = re.sub(r'\sw:line="[^"]*"', "", s.group(0))
                s = re.sub(r'\sw:lineRule="[^"]*"', "", s)
                return s.replace("<w:spacing", '<w:spacing w:line="480" w:lineRule="auto"', 1)
            return re.sub(r"<w:spacing\b[^>]*/>", fix, st, count=1)
        if re.search(r"<w:pPr\s*/>", st):
            return re.sub(r"<w:pPr\s*/>", f"<w:pPr>{spacing}</w:pPr>", st, count=1)
        if "<w:pPr>" in st:
            hit = re.search(r"<w:(ind|contextualSpacing|mirrorIndents|suppressOverlap|jc|textDirection|textAlignment|textboxTightWrap|outlineLvl|divId|cnfStyle|rPr|sectPr|pPrChange)\b", st[st.index("<w:pPr>"):])
            at = st.index("<w:pPr>") + (hit.start() if hit else st[st.index("<w:pPr>"):].index("</w:pPr>"))
            return st[:at] + spacing + st[at:]
        return st.replace("<w:rPr>", f"<w:pPr>{spacing}</w:pPr><w:rPr>", 1) if "<w:rPr>" in st else st.replace("</w:style>", f"<w:pPr>{spacing}</w:pPr></w:style>", 1)
    styles = re.sub(r'<w:style\b[^>]*w:styleId="Normal"[^>]*>.*?</w:style>', normal, styles, count=1, flags=re.S)
    files["word/styles.xml"] = styles.encode("utf-8")
    with zipfile.ZipFile(path + ".sub", "w", zipfile.ZIP_DEFLATED) as z:
        for i in infos:
            z.writestr(i, files[i.filename])
    os.replace(path + ".sub", path)


# ---------------------------------------------------------------------------------------------
# Word laid out as the journal's own LaTeX class prints the paper (each journal file's word.layout,
# measured from each class's PDF by tools/measure_journal_layout.py) on the Typeset Pages' page
# (word_page: their paper and margins, not the class's): columns, the styles (body, title, authors,
# affiliations, abstract, headings, legends, table captions, references), line numbers and the page
# number

_LAYOUTS: tuple[dict, dict] | None = None   # (the journal files they were made from, and the layouts)
TWIPS_MM = 1440 / 25.4
EMU_TWIP = 635


def word_layouts() -> dict:
    """Every built-in journal's layout ({key: entry}: its journal file's word.layout)."""
    global _LAYOUTS
    from .journals import FILES   # (another once a journal has been fetched: made again then)
    made = _LAYOUTS
    if made is None or made[0] is not FILES:
        made = _LAYOUTS = (FILES, {k: j["word"]["layout"] for k, j in FILES.items() if (j.get("word") or {}).get("layout")})
    return made[1]


def word_page(key: str) -> dict:
    """The page Word lays the text on: the Typeset Pages' own, as prose prints them (the journal's
    paper, and the margins Typst is given: journals.typst_variables), so the Word file's text area is
    the Typeset Pages', centred as theirs is: {"width_mm", "height_mm", "margins_mm": {"top",
    "bottom", "left", "right"}}.

    Not the class's printed page (word.layout's "page"): several classes print a journal's smaller
    trimmed page on A4 or a trim size of their own, Springer Nature's sn-jnl (Nature, Genome Biology,
    Heredity) a 31 pc × 194.25 mm text block 26 mm from the top with a 6 mm binding offset, so 77 mm
    of paper under it and the block off-centre; the Typeset Pages are A4 with 25 mm margins round a
    160 mm × 247 mm text area. The class's page stays in the journal file for reading the class's own
    pages (_latex_positions)."""
    p = journal(key)["page"]
    return {"width_mm": float(p["width_mm"]), "height_mm": float(p["height_mm"]),
            "margins_mm": {side: float(p["margin_mm"][side]) for side in ("top", "bottom", "left", "right")}}


def word_columns_for(key: str) -> dict:
    """The columns Word sets the body in: the Typeset Pages' ({"count", "gap_mm"}; a template's own
    two, bioRxiv's, else one), as Word's page is theirs (word_page). A class's own two columns (PNAS's)
    don't fit the Typeset Pages' text area: PNAS's one-column figures, 87 mm, are wider than a column
    of a US Letter page with 1 inch margins."""
    cols = (journal(key).get("look") or {}).get("columns") or {}
    if int(cols.get("count") or 1) > 1:
        return {"count": int(cols["count"]), "gap_mm": float(cols.get("gap_mm") or 6)}
    return {"count": 1, "gap_mm": 0.0}


def word_page_setup(path: str, page: dict) -> None:
    """Every section of a Word file on this page (word_page): its size and margins, a landscape
    section turned, the header and footer half the margin from the edge (4 to 12.7 mm)."""
    infos, items = _zip_items(path)
    doc = items["word/document.xml"].decode("utf-8")
    tw = lambda v: int(round(float(v) * TWIPS_MM))   # noqa: E731
    mm = page["margins_mm"]
    top, bottom, left, right = (tw(mm[s_]) for s_ in ("top", "bottom", "left", "right"))
    header, footer = max(tw(4), min(tw(12.7), top // 2)), max(tw(4), min(tw(12.7), bottom // 2))

    def section(m):
        sp = m.group(0)
        head = re.match(r"<w:sectPr\b[^>]*>", sp).group(0)
        inner = sp[len(head):-len("</w:sectPr>")]
        land = 'w:orient="landscape"' in sp
        W, H = tw(page["width_mm"]), tw(page["height_mm"])
        new = {"pgSz": f'<w:pgSz w:w="{H if land else W}" w:h="{W if land else H}"' + (' w:orient="landscape"' if land else "") + "/>",
               "pgMar": f'<w:pgMar w:top="{top}" w:right="{right}" w:bottom="{bottom}" w:left="{left}" w:header="{header}" '
                        f'w:footer="{footer}" w:gutter="0"/>'}
        return head + _props_with(inner, new, SECT_ORDER) + "</w:sectPr>"
    items["word/document.xml"] = re.sub(r"<w:sectPr\b[^>]*>.*?</w:sectPr>", section, doc, flags=re.S).encode("utf-8")
    _zip_write(path, infos, items, ".page")


def word_font_of(settings: dict, key: str) -> dict | None:
    """The font and size a Word file built from a journal's measured layout takes for all its text in
    place of the class's: the document's own (Format ▸ Font for Whole Document…), else the one the
    journal's author guidelines ask for in a manuscript (its file's manuscript_font: Nature's Times
    New Roman 12 pt), each part from the first that has it; None: the class's, as measured."""
    whole = document_font(settings) or {}
    stated = stated_font(journal(key).get("manuscript_font")) or {}
    font, size = whole.get("font") or stated.get("font"), whole.get("size") or stated.get("size")
    return {"font": font, "size": size} if font or size else None


def layout_with_font(layout: dict, font: str | None, size: float | None) -> dict:
    """A measured layout (word.layout) in one font, its main text at one size and every other text
    size and line spacing in proportion (sizes to the nearest half point, lines to a tenth), so
    the class's look stays: headings, title, legends, tables, references, running heads and page
    numbers, and the Submission Version's spacing. Margins and the space around paragraphs stay."""
    out = copy.deepcopy(layout)
    body = out.get("body") or {}
    base = float(body.get("size") or 0)
    ratio = float(size) / base if size and base else 1.0

    def fix(st) -> None:
        if not isinstance(st, dict):
            return
        if font and (st.get("font") or st.get("pdf_font")):
            st["font"] = font
        if ratio != 1.0:
            if isinstance(st.get("size"), (int, float)):
                st["size"] = math.floor(float(st["size"]) * ratio * 2 + 0.5) / 2
            for k in ("line_pt", "row_pt"):
                if isinstance(st.get(k), (int, float)):
                    st[k] = round(float(st[k]) * ratio, 1)
    fix(body)
    if size:
        body["size"] = float(size)
    for st in (out.get("styles") or {}).values():
        fix(st)
    fix(out.get("table"))
    sub = out.get("submission") or {}
    fix(sub)
    fix(sub.get("table"))
    if font and out.get("fonts"):
        out["fonts"] = {k: (v if k.startswith("_") else font) for k, v in out["fonts"].items()}
    for lines in (out.get("running") or {}).values():
        for line in lines or []:
            fix(line)
            for part in line.get("parts") or []:
                for run in part.get("runs") or []:
                    fix(run)
    return out


def word_layout_of(settings: dict, key: str) -> dict | None:
    """The layout a document's Word file takes: the journal's measured one (layout_for), in the font
    its author guidelines ask for or the document's own for all its text (word_font_of), or None."""
    layout = layout_for(key)
    target = word_font_of(settings, key) if layout else None
    return layout_with_font(layout, target["font"], target["size"]) if target else layout


def layout_for(key: str) -> dict | None:
    """A journal's layout, or None (a house template or a journal of your own: its own Word look)."""
    key = current_key(key)
    j = journal(key)
    if j.get("user") and j.get("word_layout"):   # (a journal of your own whose file has its layout)
        return j["word_layout"]
    if j.get("house") or j.get("user") or j.get("thesis") or j.get("letter"):
        return None
    return word_layouts().get(key)


# Word's order for a paragraph's and a section's properties (an element out of order makes Word call
# the file damaged)
PPR_ORDER = ["pStyle", "keepNext", "keepLines", "pageBreakBefore", "framePr", "widowControl", "numPr", "suppressLineNumbers",
             "pBdr", "shd", "tabs", "suppressAutoHyphens", "kinsoku", "wordWrap", "overflowPunct", "topLinePunct", "autoSpaceDE",
             "autoSpaceDN", "bidi", "adjustRightInd", "snapToGrid", "spacing", "ind", "contextualSpacing", "mirrorIndents",
             "suppressOverlap", "jc", "textDirection", "textAlignment", "textboxTightWrap", "outlineLvl", "divId", "cnfStyle",
             "rPr", "sectPr", "pPrChange"]
SECT_ORDER = ["headerReference", "footerReference", "footnotePr", "endnotePr", "type", "pgSz", "pgMar", "paperSrc", "pgBorders",
              "lnNumType", "pgNumType", "cols", "formProt", "vAlign", "noEndnote", "titlePg", "textDirection", "bidi", "rtlGutter",
              "docGrid", "printerSettings", "sectPrChange"]
STYLE_ORDER = ["name", "aliases", "basedOn", "next", "link", "autoRedefine", "hidden", "uiPriority", "semiHidden", "unhideWhenUsed",
               "qFormat", "locked", "personal", "personalCompose", "personalReply", "rsid", "pPr", "rPr", "tblPr", "trPr", "tcPr",
               "tblStylePr"]


def _children(inner: str) -> list[tuple[str, str]]:
    """The elements directly inside an XML element: [(name, the element's XML)]."""
    out, i = [], 0
    start = re.compile(r"<w:(\w+)\b[^>]*?(/?)>")
    while True:
        m = start.search(inner, i)
        if not m:
            return out
        name = m.group(1)
        if m.group(2) == "/":
            out.append((name, m.group(0)))
            i = m.end()
            continue
        depth, j = 1, m.end()
        tag = re.compile(rf"<(/?)w:{name}\b[^>]*?(/?)>")
        while depth:
            t = tag.search(inner, j)
            if t is None:
                j = len(inner)
                break
            if t.group(1):
                depth -= 1
            elif not t.group(2):
                depth += 1
            j = t.end()
        out.append((name, inner[m.start():j]))
        i = j


def _props_with(inner: str, new: dict, order: list) -> str:
    """An element's inside with these children set ({name: element}, or None: taken out), each
    replacing the one there, all in Word's order."""
    kids = [(n, e) for n, e in _children(inner) if n not in new]
    kids += [(n, e) for n, e in new.items() if e]
    rank = {n: i for i, n in enumerate(order)}
    kids.sort(key=lambda k: rank.get(k[0], len(order)))
    return "".join(e for _, e in kids)


def _style_with(styles: str, sid: str, ppr: dict, rpr: dict, name: str | None = None, based_on: str = "Normal") -> str:
    """styles.xml with a paragraph style's properties set (the style made, based on Normal, if the
    file hasn't one)."""
    m = re.search(rf'<w:style\b[^>]*w:styleId="{sid}"[^>]*>.*?</w:style>', styles, re.S)
    if m:
        head = re.match(r"<w:style\b[^>]*>", m.group(0)).group(0)
        inner = m.group(0)[len(head):-len("</w:style>")]
    else:
        head = f'<w:style w:type="paragraph" w:customStyle="1" w:styleId="{sid}">'
        inner = f'<w:name w:val="{name or sid}"/><w:basedOn w:val="{based_on}"/><w:qFormat/>'
    kids = dict(_children(inner))
    new = {}
    if ppr:
        new["pPr"] = "<w:pPr>" + _props_with(re.sub(r"^<w:pPr\b[^>]*>|</w:pPr>$", "", kids.get("pPr", "")) if not kids.get("pPr", "").endswith("/>") else "",
                                            ppr, PPR_ORDER) + "</w:pPr>"
    if rpr:
        old = kids.get("rPr", "")
        new["rPr"] = "<w:rPr>" + _props_with(re.sub(r"^<w:rPr\b[^>]*>|</w:rPr>$", "", old) if not old.endswith("/>") else "",
                                            rpr, RUN_PROPS_ORDER) + "</w:rPr>"
    block = head + _props_with(inner, new, STYLE_ORDER) + "</w:style>"
    if m:
        return styles[:m.start()] + block + styles[m.end():]
    return styles.replace("</w:styles>", block + "</w:styles>")


def _run_props(st: dict, black: bool = False) -> dict:
    """A style's font, size, weight, slant and capitals as Word's run properties."""
    out = {}
    if st.get("font"):
        f = st["font"]
        out["rFonts"] = f'<w:rFonts w:ascii="{f}" w:hAnsi="{f}" w:cs="{f}" w:eastAsia="{f}"/>'
    if st.get("size"):
        half = int(round(float(st["size"]) * 2))
        out["sz"], out["szCs"] = f'<w:sz w:val="{half}"/>', f'<w:szCs w:val="{half}"/>'
    if "bold" in st:
        out["b"] = "<w:b/>" if st["bold"] else '<w:b w:val="0"/>'
        out["bCs"] = "<w:bCs/>" if st["bold"] else '<w:bCs w:val="0"/>'
    if "italic" in st:
        out["i"] = "<w:i/>" if st["italic"] else '<w:i w:val="0"/>'
        out["iCs"] = "<w:iCs/>" if st["italic"] else '<w:iCs w:val="0"/>'
    if "caps" in st:
        out["caps"] = "<w:caps/>" if st["caps"] else '<w:caps w:val="0"/>'
    if black:
        out["color"] = '<w:color w:val="000000"/>'
    return out


JC = {"left": "left", "center": "center", "right": "right", "both": "both"}


def _para_props(st: dict, line_pt: float | None = None, keep_next: bool = False, align: bool = True) -> dict:
    """A style's alignment, space above and below, line spacing and indents as Word's paragraph
    properties. line_pt: its lines this far apart, at least (as LaTeX sets them)."""
    out = {}
    if align and st.get("align") in JC:
        out["jc"] = f'<w:jc w:val="{JC[st["align"]]}"/>'
    before = int(round(float(st.get("before_pt") or 0) * 20))
    after = int(round(float(st.get("after_pt") or 0) * 20))
    line = st.get("line_pt") or line_pt or (float(st["size"]) * 1.2 if st.get("size") else None)
    sp = f'<w:spacing w:before="{before}" w:after="{after}"'
    if line:
        sp += f' w:line="{int(round(float(line) * 20))}" w:lineRule="atLeast"'
    out["spacing"] = sp + "/>"
    ind = st.get("indent_mm") or {}
    left, right = ind.get("left", 0) if isinstance(ind, dict) else 0, ind.get("right", 0) if isinstance(ind, dict) else 0
    hang = st.get("hanging_mm") or 0
    if left or right or hang:
        out["ind"] = (f'<w:ind w:left="{int(round((left + hang) * TWIPS_MM))}" w:right="{int(round(right * TWIPS_MM))}"'
                      + (f' w:hanging="{int(round(hang * TWIPS_MM))}"' if hang else "") + "/>")
    if keep_next:
        out["keepNext"] = "<w:keepNext/>"
    return out


# The layout's styles and the Word styles (pandoc's and prose.lua's) they become; black: Word's own
# headings and title are coloured, a journal's aren't
LAYOUT_STYLES = [("title", "Title", True), ("author", "Author", False), ("affiliation", "Affiliation", False),
                 ("correspondence", "Correspondence", False), ("abstract_title", "AbstractTitle", True),
                 ("abstract", "Abstract", False), ("h1", "Heading1", True), ("h2", "Heading2", True), ("h3", "Heading3", True),
                 ("caption", "ImageCaption", False), ("table_caption", "TableCaption", False), ("table_note", "TableNote", False),
                 ("references", "Bibliography", False)]
STYLE_NAMES = {"AbstractTitle": "Abstract Title", "ImageCaption": "Image Caption", "TableCaption": "Table Caption", "TableNote": "Table Note"}


def _text_width(sect: str) -> int:
    """A section's text width (twips): its page's width less its margins."""
    w = re.search(r'<w:pgSz\b[^>]*w:w="(\d+)"', sect)
    left = re.search(r'<w:pgMar\b[^>]*w:left="(-?\d+)"', sect)
    right = re.search(r'<w:pgMar\b[^>]*w:right="(-?\d+)"', sect)
    if not w:
        return 9000
    return int(w.group(1)) - int(left.group(1) if left else 1440) - int(right.group(1) if right else 1440)


def _zip_items(path: str) -> tuple[list, dict]:
    with zipfile.ZipFile(path) as z:
        infos = z.infolist()
        return infos, {i.filename: z.read(i.filename) for i in infos}


def _zip_write(path: str, infos: list, items: dict, suffix: str) -> None:
    tmp = path + suffix
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
        names = set()
        for i in infos:
            if i.filename in items:
                z.writestr(i, items[i.filename])
                names.add(i.filename)
        for n, data in items.items():
            if n not in names:
                z.writestr(n, data)
    os.replace(tmp, path)


FRONT_STYLE_IDS = ("Title", "Subtitle", "Author", "Affiliation", "Correspondence", "AbstractTitle", "Abstract")


def word_caption_styles(path: str) -> None:
    """Image Caption and Table Caption made where the Word template has none (bioRxiv (house style)'s
    reference.docx), so legends take the Legend style (word_fonts), upright and kept together."""
    infos, items = _zip_items(path)
    styles = items["word/styles.xml"].decode("utf-8")
    new = styles
    for sid in CAPTION_STYLE_IDS:
        if not re.search(rf'<w:style\b[^>]*w:styleId="{sid}"', new):
            new = _style_with(new, sid, {"keepLines": "<w:keepLines/>"}, dict(UPRIGHT), name=STYLE_NAMES.get(sid, sid))
    if new != styles:
        items["word/styles.xml"] = new.encode("utf-8")
        _zip_write(path, infos, items, ".cap")


def word_paragraph_indent(path: str, indent_mm: float) -> None:
    """A template that indents each section's later paragraphs (its look's "paragraph-indent-mm":
    bioRxiv (house style), one tab): Word's Body Text style with that first-line indent and First
    Paragraph without one, both on Normal (prose.lua paragraph_indents puts each paragraph in one)."""
    infos, items = _zip_items(path)
    styles = items["word/styles.xml"].decode("utf-8")
    first = f'<w:ind w:firstLine="{int(round(float(indent_mm) * TWIPS_MM))}"/>'
    new = _style_with(styles, "BodyText", {"ind": first}, {}, name="Body Text")
    new = _style_with(new, "FirstParagraph", {"ind": '<w:ind w:firstLine="0"/>'}, {}, name="First Paragraph", based_on="BodyText")
    # (on Normal: pandoc makes a custom style it doesn't find on Body Text, which made Body Text on itself)
    new = re.sub(r'(<w:style\b[^>]*w:styleId="BodyText"[^>]*>(?:(?!</w:style>).)*?)<w:basedOn w:val="BodyText"\s*/>', r'\1<w:basedOn w:val="Normal"/>', new, count=1, flags=re.S)
    if new != styles:
        items["word/styles.xml"] = new.encode("utf-8")
        _zip_write(path, infos, items, ".ind")


def word_columns(path: str) -> None:
    """A two-column template's sections (prose.lua, section 9: the front matter one column, the main
    text two, each figure or table wider than a column a one-column section of its own, the end one
    column from a new page), completed as the template's Word file has them: each section break the
    filter made gets the document's page size and margins; the first section (the front matter)
    gets the running heads, with the first page's own (the logo); the last (the end) is one column,
    running on (the filter starts it on a new page). A Word file without two columns is left as it is."""
    infos, items = _zip_items(path)
    doc = items["word/document.xml"].decode("utf-8")
    sects = list(re.finditer(r"<w:sectPr\b[^>]*>.*?</w:sectPr>", doc, re.S))
    if len(sects) < 2 or not any(re.search(r'<w:cols\b[^>]*w:num="[2-9]"', m.group(0)) for m in sects[:-1]):
        return
    final = sects[-1].group(0)
    kids = dict(_children(final[len(re.match(r"<w:sectPr\b[^>]*>", final).group(0)):-len("</w:sectPr>")]))
    page = {k: kids[k] for k in ("pgSz", "pgMar") if k in kids}
    heads = "".join(e for n, e in _children(final[len(re.match(r"<w:sectPr\b[^>]*>", final).group(0)):-len("</w:sectPr>")])
                    if n in ("headerReference", "footerReference"))

    def fill(sp: str, first: bool, last: bool) -> str:
        head = re.match(r"<w:sectPr\b[^>]*>", sp).group(0)
        inner = sp[len(head):-len("</w:sectPr>")]
        have = dict(_children(inner))
        new: dict = {}
        if "pgSz" not in have:
            new.update(page)
        if first:
            # (the running heads, and the first page's own: the front matter's section)
            inner = "".join(e for n, e in _children(inner) if n not in ("headerReference", "footerReference")) + heads
            new["titlePg"] = "<w:titlePg/>" if "<w:titlePg" in final else None
        if last:
            # (the end: in one column, running on so Word balances the columns above it; the filter
            # starts its first paragraph on a new page. The first page's own head was the front matter's)
            new.update({"type": '<w:type w:val="continuous"/>', "cols": '<w:cols w:space="720"/>', "titlePg": None})
        return head + _props_with(inner, new, SECT_ORDER) + "</w:sectPr>"
    pieces, at = [], 0
    for i, m in enumerate(sects):
        pieces += [doc[at:m.start()], fill(m.group(0), i == 0, i == len(sects) - 1)]
        at = m.end()
    items["word/document.xml"] = ("".join(pieces) + doc[at:]).encode("utf-8")
    _zip_write(path, infos, items, ".cols")


def word_layout(path: str, layout: dict, submission: bool = False, page: dict | None = None,
                columns: dict | None = None) -> None:
    """A Word file laid out as the journal's LaTeX class prints the paper (a journal file's word.layout):
    every section's page size and margins (a landscape section turned): page's (word_page: the Typeset
    Pages', not mirrored), else the class's own, mirrored where it prints two-sided; the body's columns
    (columns', {"count", "gap_mm"}: the Typeset Pages', word_columns_for; else the class's) (the title, authors and abstract above them, across
    the page), each style's font, size, weight, alignment, spacing and indents (fonts Word won't have
    replaced by the one closest to them: the entry's "fonts"), tables ruled as the class rules them
    (word_tables), the running heads and feet (word_running), else the page number in the footer
    (or header) where the class prints it, and line numbers where the class always prints them. With
    submission (Submission Version on), the class's review copy instead: its columns, line spacing,
    line numbers and running heads."""
    infos, items = _zip_items(path)
    doc = items["word/document.xml"].decode("utf-8")
    styles = items["word/styles.xml"].decode("utf-8")
    mirror = bool(layout.get("mirror_margins")) if page is None else False
    page = page or layout.get("page") or {}
    sub = (layout.get("submission") or {}) if submission else {}
    cols = (sub.get("columns") or layout.get("columns") or {}) if submission else (layout.get("columns") or {})
    if columns is not None:
        cols = columns
    ncols = int(cols.get("count") or 1)
    body = layout.get("body") or {}
    line_pt = float(sub.get("line_pt") or body.get("line_pt") or 0) or None
    # 1. The styles: Normal carries the body's font, size and line spacing; Body Text and First
    #    Paragraph the space between paragraphs and the first-line indent
    styles = _style_with(styles, "Normal", {"spacing": f'<w:spacing w:before="0" w:after="0"'
                                                       + (f' w:line="{int(round(line_pt * 20))}" w:lineRule="atLeast"' if line_pt else "") + "/>"},
                         _run_props({k: body[k] for k in ("font", "size") if body.get(k)}))
    after = int(round(float(body.get("space_after_pt") or 0) * 20))
    for sid, indent in (("BodyText", body.get("indent_mm") or 0), ("FirstParagraph", body.get("first_indent_mm", body.get("indent_mm")) or 0)):
        styles = _style_with(styles, sid, {"spacing": f'<w:spacing w:before="0" w:after="{after}"/>',
                                           "ind": f'<w:ind w:firstLine="{int(round(float(indent) * TWIPS_MM))}"/>' if indent else None}, {})
    sts = layout.get("styles") or {}
    if "correspondence" not in sts and sts.get("affiliation"):
        sts = {**sts, "correspondence": {**sts["affiliation"], "before_pt": 0}}
    for key, sid, black in LAYOUT_STYLES:
        st = sts.get(key)
        if not st:
            continue
        heading = sid.startswith("Heading") or sid == "AbstractTitle"
        if key in ("caption", "table_caption"):
            # (upright and regular: the label and title are bold on their own runs, as the class's
            # bold label made the measured weight look bold for some)
            st = {**st, "bold": False, "italic": False}
        ppr = _para_props(st, line_pt=None, keep_next=heading)
        if key in ("caption", "table_caption"):
            ppr["keepLines"] = "<w:keepLines/>"
        styles = _style_with(styles, sid, ppr, _run_props(st, black), name=STYLE_NAMES.get(sid, sid))
    # (a class that prints the abstract without a label: the label hidden, as Word hides text)
    if sts.get("abstract") and not sts.get("abstract_title"):
        styles = _style_with(styles, "AbstractTitle", {}, {"vanish": "<w:vanish/>"}, name="Abstract Title")
    # (a figure's picture kept on the page with its legend, centred)
    for sid in ("CaptionedFigure", "Figure"):
        styles = _style_with(styles, sid, {"keepNext": "<w:keepNext/>", "keepLines": "<w:keepLines/>", "jc": '<w:jc w:val="center"/>',
                                           "ind": None}, {}, name={"CaptionedFigure": "Captioned Figure"}.get(sid))
    items["word/styles.xml"] = styles.encode("utf-8")
    # 2. Every section's page and margins; the body's columns; line numbers
    w_mm, h_mm = float(page.get("width_mm") or 210), float(page.get("height_mm") or 297)
    mm = page.get("margins_mm") or {}
    tw = lambda v: int(round(float(v) * TWIPS_MM))   # noqa: E731
    top, bottom = tw(mm.get("top", 25)), tw(mm.get("bottom", 25))
    left, right = tw(mm.get("left", 25)), tw(mm.get("right", 25))
    header = max(tw(4), min(tw(12.7), top // 2))
    footer = max(tw(4), min(tw(12.7), bottom // 2))
    numbers = bool(layout.get("line_numbers")) or bool(sub.get("line_numbers"))
    gap = tw(cols.get("gap_mm") or 6)

    def section(m, body_section: bool):
        sp = m.group(0)
        head = re.match(r"<w:sectPr\b[^>]*>", sp).group(0)
        inner = sp[len(head):-len("</w:sectPr>")]
        landscape = 'w:orient="landscape"' in sp
        W, H = (tw(h_mm), tw(w_mm)) if landscape else (tw(w_mm), tw(h_mm))
        new = {"pgSz": f'<w:pgSz w:w="{W}" w:h="{H}"' + (' w:orient="landscape"' if landscape else "") + "/>",
               "pgMar": f'<w:pgMar w:top="{top}" w:right="{right}" w:bottom="{bottom}" w:left="{left}" w:header="{header}" w:footer="{footer}" w:gutter="0"/>'}
        if numbers and "<w:lnNumType" not in inner:
            new["lnNumType"] = '<w:lnNumType w:countBy="1" w:restart="continuous"/>'
        if body_section and ncols > 1 and not landscape:
            new["cols"] = f'<w:cols w:num="{ncols}" w:space="{gap}"/>'
            new["type"] = '<w:type w:val="continuous"/>'
        return head + _props_with(inner, new, SECT_ORDER) + "</w:sectPr>"
    last = list(re.finditer(r"<w:sectPr\b[^>]*>.*?</w:sectPr>", doc, re.S))
    final = last[-1].start() if last else -1
    doc = re.sub(r"<w:sectPr\b[^>]*>.*?</w:sectPr>", lambda m: section(m, m.start() == final), doc, flags=re.S)
    pg = (f'<w:pgSz w:w="{tw(w_mm)}" w:h="{tw(h_mm)}"/><w:pgMar w:top="{top}" w:right="{right}" w:bottom="{bottom}" w:left="{left}" '
          f'w:header="{header}" w:footer="{footer}" w:gutter="0"/>' + ('<w:lnNumType w:countBy="1" w:restart="continuous"/>' if numbers else ""))

    def section_break(cols_xml: str) -> str:
        """An empty paragraph (as small as Word allows) ending a section that runs on, on the same page."""
        return ('<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr>'
                f'<w:sectPr><w:type w:val="continuous"/>{pg}{cols_xml}</w:sectPr></w:pPr></w:p>')
    one, many = '<w:cols w:space="720"/>', f'<w:cols w:num="{ncols}" w:space="{gap}"/>'
    width = (tw(w_mm) - left - right - (ncols - 1) * gap) // ncols   # (a column's width)
    full = tw(w_mm) - left - right
    paras = list(re.finditer(r"<w:p\b[^>]*>(?:(?!</w:p>).)*</w:p>", doc, re.S))
    style = [(re.search(r'<w:pStyle w:val="([^"]+)"', p.group(0)) or [None, ""])[1] for p in paras]

    def picture_width(p: str) -> int | None:
        ext = re.search(r'<wp:extent cx="(\d+)"', p)
        return int(ext.group(1)) // EMU_TWIP if ext else None
    inserts = []   # (where, XML)
    if ncols > 1:
        # (the title, authors and abstract across the page, a section of their own)
        front = None
        for i, st in enumerate(style):
            if st in FRONT_STYLE_IDS:
                front = i
            elif front is not None:
                break
        if front is not None:
            inserts.append((paras[front].end(), section_break(one)))
        # (a figure wider than a column across the page, with its legend, as the class prints it)
        for i, st in enumerate(style):
            w = picture_width(paras[i].group(0)) if st in ("CaptionedFigure", "Figure") else None
            if w and w > width:
                end = paras[i + 1].end() if i + 1 < len(paras) and style[i + 1] == "ImageCaption" else paras[i].end()
                inserts += [(paras[i].start(), section_break(many)), (end, section_break(one))]

    # Pictures wider than the text (or their column): centred over both margins, as the class centres them
    def wide(p: str) -> str:
        w = picture_width(p)
        avail = full if ncols == 1 or (w or 0) > width else width
        over = (w or 0) - avail
        if over <= 0:
            return p
        out = min(over // 2, min(left, right) - tw(3))
        ind = f'<w:ind w:left="{-out}" w:right="{-out}"/>'
        return re.sub(r"<w:pPr>(.*?)</w:pPr>", lambda q: "<w:pPr>" + _props_with(q.group(1), {"ind": ind}, PPR_ORDER) + "</w:pPr>", p, count=1, flags=re.S)
    pieces, at = [], 0
    edits = sorted([(p.start(), p.end(), wide(p.group(0))) for i, p in enumerate(paras) if style[i] in ("CaptionedFigure", "Figure")]
                   + [(w, w, xml) for w, xml in inserts], key=lambda e: (e[0], e[1]))
    for start_, end_, xml in edits:
        pieces += [doc[at:start_], xml]
        at = end_
    doc = "".join(pieces) + doc[at:]
    items["word/document.xml"] = doc.encode("utf-8")
    # 4. Mirrored margins (a two-sided class: Word's left margin is then the inside one)
    settings = items["word/settings.xml"].decode("utf-8")
    settings = re.sub(r"<w:mirrorMargins\b[^>]*/>", "", settings)
    if mirror:
        rank = {n: i for i, n in enumerate(SETTINGS_BEFORE_HYPHENATION)}
        before = [m for m in re.finditer(r"<w:(\w+)\b[^>]*/>|<w:(\w+)\b[^>]*>.*?</w:\2>", settings, re.S)
                  if rank.get(m.group(1) or m.group(2), 99) < rank["mirrorMargins"]]
        at = before[-1].end() if before else re.search(r"<w:settings\b[^>]*>", settings).end()
        settings = settings[:at] + "<w:mirrorMargins/>" + settings[at:]
    items["word/settings.xml"] = settings.encode("utf-8")
    _zip_write(path, infos, items, ".layout")
    # 5. Tables ruled as the class rules them; displayed equations with the space the class leaves
    word_tables(path, layout, submission)
    word_display_space(path, layout, submission)
    # 6. The running heads and feet (with the page number in them), else the page number alone
    running = running_for(layout, submission)
    if running:
        word_running(path, running, layout.get("fonts"), layout.get("page"))
    elif layout.get("page_number"):
        word_page_number(path, layout["page_number"], body.get("font"), body.get("size"))


def word_page_number(path: str, where: str, font: str | None = None, size: float | None = None) -> None:
    """The page number in every section's footer (or header), where the class prints it
    ("footer-center", "header-right", …), as Word's PAGE field. A section with a footer (or
    header) of its own already keeps it."""
    part, h = (where.split("-") + ["center"])[:2]
    kind = "header" if part == "header" else "footer"
    infos, items = _zip_items(path)
    n = 1
    while f"word/{kind}{n}.xml" in items:
        n += 1
    name = f"{kind}{n}.xml"
    rpr = run_props_with("", _run_props({"font": font, "size": size}))
    tag = "w:hdr" if kind == "header" else "w:ftr"
    xml = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<{tag} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
           f'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:p><w:pPr><w:jc w:val="{JC.get(h, "center")}"/></w:pPr>'
           f'<w:r><w:rPr>{rpr}</w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr>{rpr}</w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>'
           f'<w:r><w:rPr>{rpr}</w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr>{rpr}</w:rPr><w:t>1</w:t></w:r>'
           f'<w:r><w:rPr>{rpr}</w:rPr><w:fldChar w:fldCharType="end"/></w:r></w:p></{tag}>')
    items[f"word/{name}"] = xml.encode("utf-8")
    rid = f"rIdProsePage{kind.title()}"
    rels = items["word/_rels/document.xml.rels"].decode("utf-8")
    if rid not in rels:
        rels = rels.replace("</Relationships>", f'<Relationship Id="{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/{kind}" '
                                                f'Target="{name}"/></Relationships>')
    items["word/_rels/document.xml.rels"] = rels.encode("utf-8")
    ct = items["[Content_Types].xml"].decode("utf-8")
    if f"/word/{name}" not in ct:
        ct = ct.replace("</Types>", f'<Override PartName="/word/{name}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.{kind}+xml"/></Types>')
    items["[Content_Types].xml"] = ct.encode("utf-8")
    doc = items["word/document.xml"].decode("utf-8")
    if 'xmlns:r="' not in doc[:2000]:
        doc = re.sub(r"(<w:document\b)", r'\1 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', doc, count=1)

    def section(m):
        sp = m.group(0)
        if f'<w:{kind}Reference w:type="default"' in sp:
            return sp
        head = re.match(r"<w:sectPr\b[^>]*>", sp).group(0)
        ref = f'<w:{kind}Reference w:type="default" r:id="{rid}"/>'
        # (headers before footers, at the start)
        inner = sp[len(head):]
        if kind == "footer":
            last_header = list(re.finditer(r"<w:headerReference\b[^>]*/>", inner))
            at = last_header[-1].end() if last_header else 0
        else:
            at = 0
        return head + inner[:at] + ref + inner[at:]
    items["word/document.xml"] = re.sub(r"<w:sectPr\b[^>]*>.*?</w:sectPr>", section, doc, flags=re.S).encode("utf-8")
    _zip_write(path, infos, items, ".pagenum")


# ---------------------------------------------------------------------------------------------
# Headings run into their paragraph, running heads and feet, and tables ruled, as the journal's
# class prints them (word.layout: a heading style's run_in, the entry's running and table)

# The punctuation and space after a run-in heading: a character style of its own (a copy of the
# heading's look), so that prose takes them off again when it opens its own Word file
RUN_IN_STYLE = "RunInHeading{}End"
RUN_IN_NAME = "Run-in Heading {} End"
# A space's width in Word's fonts, in ems (for the space between a run-in heading and its text)
SPACE_EM = {"Arial": 0.278, "Helvetica": 0.278, "Times New Roman": 0.25, "Century Schoolbook": 0.278, "Verdana": 0.352,
            "Calibri": 0.226, "Cambria": 0.22, "Georgia": 0.241, "Book Antiqua": 0.25, "Constantia": 0.22, "Tahoma": 0.313,
            "Corbel": 0.226, "Courier New": 0.6}


def _effective_rpr(styles: str, sid: str) -> dict:
    """A paragraph style's run properties with those of the styles it's based on and the document's
    defaults ({name: element}), as Word works them out."""
    chain, seen = [], set()
    while sid and sid not in seen:
        seen.add(sid)
        m = re.search(rf'<w:style\b[^>]*w:styleId="{sid}"[^>]*>(.*?)</w:style>', styles, re.S)
        if not m:
            break
        chain.append(m.group(1))
        b = re.search(r'<w:basedOn w:val="([^"]+)"', m.group(1))
        sid = b.group(1) if b else None
    out: dict = {}
    defaults = re.search(r"<w:rPrDefault>\s*<w:rPr>(.*?)</w:rPr>", styles, re.S)
    for inner in ([defaults.group(1)] if defaults else []) + [re.search(r"<w:rPr>(.*?)</w:rPr>", c, re.S).group(1)
                                                              for c in reversed(chain) if re.search(r"<w:rPr>(.*?)</w:rPr>", c, re.S)]:
        for name, el in _children(inner):
            out[name] = el
    return out


def _effective_ppr(styles: str, sid: str, name: str) -> str:
    """A paragraph property (its element) as a style has it, itself or from the styles it's based on."""
    seen = set()
    while sid and sid not in seen:
        seen.add(sid)
        m = re.search(rf'<w:style\b[^>]*w:styleId="{sid}"[^>]*>(.*?)</w:style>', styles, re.S)
        if not m:
            break
        ppr = re.search(r"<w:pPr>(.*?)</w:pPr>", m.group(1), re.S)
        el = dict(_children(ppr.group(1))).get(name) if ppr else None
        if el:
            return el
        b = re.search(r'<w:basedOn w:val="([^"]+)"', m.group(1))
        sid = b.group(1) if b else None
    return ""


def run_in_levels(layout: dict, submission: bool = False) -> dict[int, dict]:
    """The heading levels the class runs into their paragraph ({level: its measured style}): in
    Submission Version, those the review copy runs in."""
    sts = layout.get("styles") or {}
    keys = [k for k in ("h1", "h2", "h3") if (sts.get(k) or {}).get("run_in")]
    sub = layout.get("submission") or {}
    if submission and sub.get("run_in") is not None:
        keys = [k for k in sub["run_in"] if sts.get(k)]
    return {int(k[1]): sts[k] for k in keys}


BODY_STYLE_IDS = ("", "Normal", "BodyText", "FirstParagraph")


def word_run_in(path: str, layout: dict, submission: bool = False) -> None:
    """Headings the journal prints run into their paragraph ("Growth of the trees. The text…"), as
    Word does it: the heading's paragraph mark hidden as Word's Style Separator (specVanish), so the
    heading keeps its Heading style (Navigation pane, Table of Contents) and the paragraph after it
    follows on the same line, with the class's punctuation and space between them (in a character
    style of their own, Run-in Heading n End). A heading is run in only before a paragraph of text."""
    levels = run_in_levels(layout, submission)
    if not levels:
        return
    infos, items = _zip_items(path)
    doc = items["word/document.xml"].decode("utf-8")
    styles = items["word/styles.xml"].decode("utf-8")
    paras = list(re.finditer(r"<w:p\b[^>]*>(?:(?!</w:p>).)*</w:p>", doc, re.S))

    def style_of(p: str) -> str:
        m = re.search(r'<w:pStyle w:val="([^"]+)"', p)
        return m.group(1) if m else ""
    edits, used = [], set()
    for a, b in zip(paras, paras[1:]):
        h = re.fullmatch(r"Heading(\d)", style_of(a.group(0)))
        if not h or int(h.group(1)) not in levels or "<w:sectPr" in a.group(0) or not re.search(r"<w:t\b", a.group(0)):
            continue
        if not re.fullmatch(r"(?:\s|<w:bookmark(?:Start|End)\b[^>]*/>)*", doc[a.end():b.start()]):
            continue
        nxt = b.group(0)
        if style_of(nxt) not in BODY_STYLE_IDS or not re.search(r"<w:t\b", nxt) or "<m:oMath" in nxt[:600] or "<w:drawing" in nxt:
            continue
        n = int(h.group(1))
        used.add(n)
        # (the line they share is laid out as the heading's paragraph: aligned as the text is; and
        # the heading's Keep lines together would hold the whole paragraph it runs into on one page,
        # leaving the page before it short: off for a run-in heading)
        jc = re.search(r"<w:jc\b[^>]*/>", nxt) or re.search(r"<w:jc\b[^>]*/>", _effective_ppr(styles, style_of(nxt) or "Normal", "jc"))
        edits.append((a, _hidden_mark(_with_ppr(a.group(0), {"jc": jc.group(0) if jc else '<w:jc w:val="left"/>',
                                                              "keepLines": '<w:keepLines w:val="0"/>'}))))
        edits.append((b, _run_in_start(nxt, n, levels[n], _effective_rpr(styles, f"Heading{n}"))))
    if not edits:
        return
    pieces, at = [], 0
    for m, xml in edits:
        pieces += [doc[at:m.start()], xml]
        at = m.end()
    items["word/document.xml"] = ("".join(pieces) + doc[at:]).encode("utf-8")
    for n in sorted(used):
        sid = RUN_IN_STYLE.format(n)
        if f'w:styleId="{sid}"' in styles:
            continue
        keep = ("rFonts", "b", "bCs", "i", "iCs", "caps", "smallCaps", "color", "sz", "szCs")
        rpr = "".join(el for name, el in _effective_rpr(styles, f"Heading{n}").items() if name in keep)
        styles = styles.replace("</w:styles>", f'<w:style w:type="character" w:customStyle="1" w:styleId="{sid}"><w:name w:val="{RUN_IN_NAME.format(n)}"/>'
                                               f'<w:basedOn w:val="DefaultParagraphFont"/><w:uiPriority w:val="99"/><w:rPr>{rpr}</w:rPr></w:style></w:styles>')
    items["word/styles.xml"] = styles.encode("utf-8")
    _zip_write(path, infos, items, ".runin")


def _with_ppr(p: str, new: dict) -> str:
    """A paragraph with these paragraph properties set ({name: element})."""
    m = re.search(r"<w:pPr>(.*?)</w:pPr>|<w:pPr\s*/>", p, re.S)
    if m:
        return p[:m.start()] + "<w:pPr>" + _props_with(m.group(1) or "", new, PPR_ORDER) + "</w:pPr>" + p[m.end():]
    head = re.match(r"<w:p\b[^>]*>", p).group(0)
    return head + "<w:pPr>" + _props_with("", new, PPR_ORDER) + "</w:pPr>" + p[len(head):]


def _hidden_mark(p: str) -> str:
    """A paragraph whose mark is Word's Style Separator: hidden, the next paragraph on its line."""
    m = re.search(r"<w:pPr>(.*?)</w:pPr>", p, re.S)
    old = dict(_children(m.group(1))).get("rPr", "") if m else ""
    inner = re.sub(r"^<w:rPr\b[^>]*>|</w:rPr>$", "", old) if old and not old.endswith("/>") else ""
    rpr = "<w:rPr>" + run_props_with(inner, {"vanish": "<w:vanish/>", "specVanish": "<w:specVanish/>"}) + "</w:rPr>"
    return _with_ppr(p, {"rPr": rpr})


def _run_in_start(p: str, level: int, st: dict, heading_rpr: dict) -> str:
    """The paragraph after a run-in heading: not indented, starting with the heading's punctuation
    and the space the class leaves before the text."""
    p = _with_ppr(p, {"ind": '<w:ind w:firstLine="0"/>'})
    sid = RUN_IN_STYLE.format(level)
    punct = st.get("run_in_punct")
    if punct is None:
        punct = "."
    gap = float(st.get("run_in_gap_pt") or 0)
    font = re.search(r'w:ascii="([^"]+)"', heading_rpr.get("rFonts", ""))
    size = re.search(r'w:val="(\d+)"', heading_rpr.get("sz", ""))
    size_pt = int(size.group(1)) / 2 if size else float(st.get("size") or 10)
    space = SPACE_EM.get(font.group(1) if font else "", 0.25) * size_pt
    extra = int(round(max(0.0, gap - space) * 20)) if gap else 0
    from xml.sax.saxutils import escape
    runs = (f'<w:r><w:rPr><w:rStyle w:val="{sid}"/></w:rPr><w:t xml:space="preserve">{escape(punct)}</w:t></w:r>' if punct else "")
    runs += (f'<w:r><w:rPr><w:rStyle w:val="{sid}"/>' + (f'<w:spacing w:val="{extra}"/>' if extra else "")
             + '</w:rPr><w:t xml:space="preserve"> </w:t></w:r>')
    m = re.search(r"</w:pPr>", p)
    return p[:m.end()] + runs + p[m.end():]


# Running heads and feet: Word's headers and footers, with fields for what changes
SETTINGS_AFTER_EVEN_ODD = ("bookFoldRevPrinting", "bookFoldPrinting", "bookFoldPrintingSheets", "drawingGridHorizontalSpacing",
                           "drawingGridVerticalSpacing", "displayHorizontalDrawingGridEvery", "displayVerticalDrawingGridEvery",
                           "doNotUseMarginsForDrawingGridOrigin", "drawingGridHorizontalOrigin", "drawingGridVerticalOrigin",
                           "doNotShadeFormData", "noPunctuationKerning", "characterSpacingControl", "printTwoOnOne",
                           "strictFirstAndLastChars", "noLineBreaksAfter", "noLineBreaksBefore", "savePreviewPicture",
                           "doNotValidateAgainstSchema", "saveInvalidXml", "ignoreMixedContent", "alwaysShowPlaceholderText",
                           "doNotDemarcateInvalidXml", "saveXmlDataOnly", "useXSLTWhenSaving", "saveThroughXslt",
                           "showXMLTags", "alwaysMergeEmptyNamespace", "updateFields", "hdrShapeDefaults", "footnotePr",
                           "endnotePr", "compat", "docVars", "rsids", "mathPr", "attachedSchema", "themeFontLang",
                           "clrSchemeMapping", "doNotIncludeSubdocsInStats", "doNotAutoCompressPictures", "forceUpgrade",
                           "captions", "readModeInkLockDown", "smartTagType", "schemaLibrary", "shapeDefaults",
                           "doNotEmbedSmartTags", "decimalSymbol", "listSeparator")
ASCENT, DESCENT = 0.9, 0.22   # (a line's text above and below its baseline, of the font's size, near enough for Word's fonts)


def running_for(layout: dict, submission: bool = False) -> dict | None:
    """The running heads and feet to print: the class's, or in Submission Version its review copy's."""
    sub = layout.get("submission") or {}
    if submission and "running" in sub:
        return sub.get("running")
    return layout.get("running")


def _field(code: str, rpr: str, shown: str) -> str:
    return (f'<w:r>{rpr}<w:fldChar w:fldCharType="begin"/></w:r><w:r>{rpr}<w:instrText xml:space="preserve"> {code} </w:instrText></w:r>'
            f'<w:r>{rpr}<w:fldChar w:fldCharType="separate"/></w:r><w:r>{rpr}<w:t>{shown}</w:t></w:r>'
            f'<w:r>{rpr}<w:fldChar w:fldCharType="end"/></w:r>')


def _running_runs(runs: list[dict], fonts: dict) -> str:
    """A part's runs as Word's: its text, with the page number (PAGE), the number of pages (NUMPAGES),
    the year and the date (as LaTeX's \\today prints it, the day the Word file was made)."""
    import datetime
    from xml.sax.saxutils import escape
    today = datetime.date.today()
    out = []
    for r in runs:
        rpr = "<w:rPr>" + run_props_with("", _run_props({**r, "font": r.get("font") or fonts.get(r.get("pdf_font"))}, black=True)) + "</w:rPr>"
        for piece in re.split(r"(\{page\}|\{pages\}|\{year\}|\{date\})", r["text"]):
            if piece == "{page}":
                out.append(_field("PAGE", rpr, "1"))
            elif piece == "{pages}":
                out.append(_field("NUMPAGES", rpr, "1"))
            elif piece:
                text = piece.replace("{year}", str(today.year)).replace("{date}", f"{today:%B} {today.day}, {today.year}")
                out.append(f'<w:r>{rpr}<w:t xml:space="preserve">{escape(text)}</w:t></w:r>')
    return "".join(out)


def _running_paragraph(line: dict, width: int, fonts: dict, shift_pt: float = 0.0, margins: tuple[int, int] = (10 ** 6, 10 ** 6)) -> str:
    """One running-head line as a Word paragraph: its parts at the left, centre and right (tab
    stops), anywhere the class puts them (indents into the margin), with its rule as a border, and
    moved down (a header) or up (a footer) by shift_pt."""
    tw = lambda mm: int(round(float(mm) * TWIPS_MM))   # noqa: E731
    parts = line["parts"]
    rule = line.get("rule_below") or line.get("rule_above")
    lefts = [p for p in parts if p["align"] == "left"]
    rights = [p for p in parts if p["align"] == "right"]
    start = tw(rule["from_mm"]) if rule and "from_mm" in rule else (tw(lefts[0]["offset_mm"]) if lefts else 0)
    end = tw(rule["to_mm"]) if rule and "to_mm" in rule else (tw(rights[-1]["offset_mm"]) if rights else 0)
    start, end = min(start, tw(lefts[0]["offset_mm"]) if lefts else start), max(end, tw(rights[-1]["offset_mm"]) if rights else end)
    # (no further out than the page's edges)
    start, end = max(start, -margins[0]), min(end, margins[1])
    # (Word measures a tab stop from the page's margin, not from the paragraph's indent: a line that
    # starts in the margin, PLOS's foot, otherwise put its page number against the paper's edge)
    tabs, body = [], []
    for p in sorted(parts, key=lambda p: {"left": 0, "center": 1, "right": 2}[p["align"]]):
        if p["align"] == "left":
            off = tw(p["offset_mm"]) - start
            if off > 0 or body:
                tabs.append(f'<w:tab w:val="left" w:pos="{start + max(0, off)}"/>')
                body.append("<w:r><w:tab/></w:r>")
        elif p["align"] == "center":
            tabs.append(f'<w:tab w:val="center" w:pos="{width // 2}"/>')
            body.append("<w:r><w:tab/></w:r>")
        else:
            tabs.append(f'<w:tab w:val="right" w:pos="{min(width + tw(p["offset_mm"]), width + margins[1])}"/>')
            body.append("<w:r><w:tab/></w:r>")
        body.append(_running_runs(p["runs"], fonts))
    ppr = {"tabs": "<w:tabs>" + "".join(tabs) + "</w:tabs>" if tabs else None,
           "ind": f'<w:ind w:left="{start}" w:right="{-end}" w:firstLine="0"/>',
           "jc": '<w:jc w:val="left"/>', "keepNext": None}
    before = after = 0
    if line.get("rule_below"):
        r = line["rule_below"]
        gap = max(0.0, r["gap_pt"] - DESCENT * line["size"] - r["pt"] / 2)
        ppr["pBdr"] = f'<w:pBdr><w:bottom w:val="single" w:sz="{max(2, round(r["pt"] * 8))}" w:space="{int(round(gap))}" w:color="{r["color"]}"/></w:pBdr>'
    if line.get("rule_above"):
        r = line["rule_above"]
        gap = max(0.0, r["gap_pt"] - ASCENT * line["size"] - r["pt"] / 2)
        ppr["pBdr"] = f'<w:pBdr><w:top w:val="single" w:sz="{max(2, round(r["pt"] * 8))}" w:space="{int(round(gap))}" w:color="{r["color"]}"/></w:pBdr>'
    if line["where"] == "header":
        before = shift_pt
    else:
        after = shift_pt
    ppr["spacing"] = f'<w:spacing w:before="{int(round(before * 20))}" w:after="{int(round(after * 20))}" w:line="240" w:lineRule="auto"/>'
    ppr["pStyle"] = f'<w:pStyle w:val="{"Header" if line["where"] == "header" else "Footer"}"/>'
    return "<w:p><w:pPr>" + _props_with("", ppr, PPR_ORDER) + "</w:pPr>" + "".join(body) + "</w:p>"


RUNNING_EDGE_MM = 4.0   # (no running head or foot nearer the paper's edge than this: printers leave it blank)


def word_running(path: str, running: dict, fonts: dict | None = None, class_page: dict | None = None) -> None:
    """The class's running heads and feet in a Word file (an entry's running): every section's
    header and footer for odd pages, even pages (Word's Different Odd & Even Pages) and the first page
    (Different First Page) where the class prints them differently, each line where it's printed.
    The class measures each line from its own page's edge (class_page: its page, with margins_mm);
    Word's page has the Typeset Pages' margins, so each line keeps its distance from the text instead,
    moved with the margin (Wiley's foot 3 mm from the edge of a 276 mm page with a 17 mm margin is
    11 mm from A4's with 25 mm), never nearer the paper's edge than RUNNING_EDGE_MM."""
    fonts = fonts or {}
    infos, items = _zip_items(path)
    doc = items["word/document.xml"].decode("utf-8")
    sects = list(re.finditer(r"<w:sectPr\b[^>]*>.*?</w:sectPr>", doc, re.S))
    width = _text_width(sects[-1].group(0)) if sects else 9000
    mar = [re.search(rf'<w:pgMar\b[^>]*w:{side}="(-?\d+)"', sects[-1].group(0)) if sects else None for side in ("left", "right")]
    margins = tuple(int(m.group(1)) if m else 1440 for m in mar)
    if b"<w:mirrorMargins" in items["word/settings.xml"]:   # (inside and outside swap on even pages)
        margins = (min(margins), min(margins))
    variants = {k: running[k] for k in ("odd", "even", "first") if running.get(k) is not None}
    # Each line moved with the margin: the Word page's top (bottom) margin less the class's
    moved = {"header": 0.0, "footer": 0.0}
    cls = (class_page or {}).get("margins_mm") or {}
    for kind, side in (("header", "top"), ("footer", "bottom")):
        word_mar = re.search(rf'<w:pgMar\b[^>]*w:{side}="(-?\d+)"', sects[-1].group(0)) if sects else None
        if word_mar and isinstance(cls.get(side), (int, float)):
            moved[kind] = abs(int(word_mar.group(1))) / TWIPS_MM - float(cls[side])
    variants = {k: [{**ln, "baseline_mm": ln["baseline_mm"] + moved[ln["where"]]} for ln in v] for k, v in variants.items()}
    # Where the header and footer start: their highest (lowest) line; others moved down (up) to theirs
    edge = RUNNING_EDGE_MM / (25.4 / 72)
    tops = [ln["baseline_mm"] / (25.4 / 72) - ASCENT * ln["size"] for v in variants.values() for ln in v if ln["where"] == "header"]
    bottoms = [ln["baseline_mm"] / (25.4 / 72) - DESCENT * ln["size"] for v in variants.values() for ln in v if ln["where"] == "footer"]
    header_at = max(edge, min(tops)) if tops else None
    footer_at = max(edge, min(bottoms)) if bottoms else None
    rels = items["word/_rels/document.xml.rels"].decode("utf-8")
    ct = items["[Content_Types].xml"].decode("utf-8")
    refs = []
    for variant, lines in variants.items():
        for kind in ("header", "footer"):
            mine = [ln for ln in lines if ln["where"] == kind]
            paras = []
            for i, ln in enumerate(mine):
                base = ln["baseline_mm"] / (25.4 / 72)
                shift = (base - ASCENT * ln["size"] - header_at) if kind == "header" else (base - DESCENT * ln["size"] - footer_at)
                paras.append(_running_paragraph(ln, width, fonts, max(0.0, shift) if (i == 0 if kind == "header" else i == len(mine) - 1) else 0.0,
                                                margins))
            tag = "w:hdr" if kind == "header" else "w:ftr"
            xml = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<{tag} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
                   f'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                   + ("".join(paras) or '<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr></w:p>') + f"</{tag}>")
            name = f"{kind}Prose{variant.title()}.xml"
            items[f"word/{name}"] = xml.encode("utf-8")
            rid = f"rIdProse{kind.title()}{variant.title()}"
            if rid not in rels:
                rels = rels.replace("</Relationships>", f'<Relationship Id="{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/{kind}" '
                                                        f'Target="{name}"/></Relationships>')
            if f"/word/{name}" not in ct:
                ct = ct.replace("</Types>", f'<Override PartName="/word/{name}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.{kind}+xml"/></Types>')
            refs.append((kind, {"odd": "default"}.get(variant, variant), rid))
    items["word/_rels/document.xml.rels"] = rels.encode("utf-8")
    items["[Content_Types].xml"] = ct.encode("utf-8")
    if 'xmlns:r="' not in doc[:2000]:
        doc = re.sub(r"(<w:document\b)", r'\1 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', doc, count=1)

    def section(m):
        sp = m.group(0)
        head = re.match(r"<w:sectPr\b[^>]*>", sp).group(0)
        inner = sp[len(head):-len("</w:sectPr>")]
        # (the section's own headers and footers replaced by the class's)
        inner = re.sub(r"<w:(?:header|footer)Reference\b[^>]*/>", "", inner)
        order = [f'<w:{kind}Reference w:type="{typ}" r:id="{rid}"/>' for kind in ("header", "footer") for k2, typ, rid in refs if k2 == kind]
        inner = "".join(order) + inner
        new = {"titlePg": "<w:titlePg/>" if "first" in variants else None}
        mar = re.search(r"<w:pgMar\b[^>]*/>", inner)
        if mar:
            el = mar.group(0)
            if header_at is not None:
                el = re.sub(r'w:header="-?\d+"', f'w:header="{int(round(header_at * 20))}"', el)
            if footer_at is not None:
                el = re.sub(r'w:footer="-?\d+"', f'w:footer="{int(round(footer_at * 20))}"', el)
            new["pgMar"] = el
        refs_xml = "".join(order)
        rest = _props_with(inner[len(refs_xml):], new, SECT_ORDER)
        return head + refs_xml + rest + "</w:sectPr>"
    items["word/document.xml"] = re.sub(r"<w:sectPr\b[^>]*>.*?</w:sectPr>", section, doc, flags=re.S).encode("utf-8")
    settings = items["word/settings.xml"].decode("utf-8")
    settings = re.sub(r"<w:evenAndOddHeaders\b[^>]*/>", "", settings)
    if "even" in variants:
        hit = re.search(r"<w:(" + "|".join(SETTINGS_AFTER_EVEN_ODD) + r")\b", settings)
        at = hit.start() if hit else settings.rindex("</w:settings>")
        settings = settings[:at] + "<w:evenAndOddHeaders/>" + settings[at:]
    items["word/settings.xml"] = settings.encode("utf-8")
    _zip_write(path, infos, items, ".running")


def display_space_for(layout: dict, submission: bool = False) -> tuple[float, float] | None:
    """The space (points) the class prints above and below a displayed equation, beyond the text's
    leading: as printed (pandoc sets an equation as a paragraph of its own), else its display skips;
    in Submission Version, the review copy's."""
    d = layout.get("display") or {}
    if submission and (layout.get("submission") or {}).get("display"):
        d = layout["submission"]["display"]
    above = d.get("printed_above_pt", d.get("above_pt"))
    below = d.get("printed_below_pt", d.get("below_pt"))
    if above is None and below is None:
        return None
    return float(above or 0), float(below or 0)


def word_display_space(path: str, layout: dict, submission: bool = False) -> None:
    """Displayed equations (a paragraph of an equation alone, numbered or not) with the space the
    journal's class leaves above and below them, as Word's Spacing Before and After. A numbered one
    keeps its number on its line (word_equations' tab stops); prose reads it back as before."""
    space = display_space_for(layout, submission)
    if not space:
        return
    infos, items = _zip_items(path)
    doc = items["word/document.xml"].decode("utf-8")

    def display(p: str) -> bool:
        if re.search(r'<w:bookmarkStart w:id="\d+" w:name="_?proseeq_\d+"', p):
            return True
        if "<m:oMathPara" not in p:
            return False
        rest = re.sub(r"<m:oMathPara>.*?</m:oMathPara>", "", re.sub(r"<w:pPr>.*?</w:pPr>", "", p, flags=re.S), flags=re.S)
        return not re.search(r"<w:t\b[^>]*>[^<]*\S", rest)

    def fix(m):
        p = m.group(0)
        if not display(p):
            return p
        old = re.search(r"<w:spacing\b[^>]*/>", (re.search(r"<w:pPr>(.*?)</w:pPr>", p, re.S) or [None, ""])[1])
        attrs = re.sub(r'\s*w:(before|after|beforeAutospacing|afterAutospacing)="[^"]*"', "", old.group(0)[len("<w:spacing"):-2]) if old else ""
        el = f'<w:spacing w:before="{int(round(space[0] * 20))}" w:after="{int(round(space[1] * 20))}"{attrs}/>'
        return _with_ppr(p, {"spacing": el})
    new = re.sub(r"<w:p\b[^>]*>(?:(?!</w:p>).)*</w:p>", fix, doc, flags=re.S)
    if new != doc:
        items["word/document.xml"] = new.encode("utf-8")
        _zip_write(path, infos, items, ".display")


# Tables as the class rules them
def _border(name: str, rule: dict | None) -> str:
    if not rule:
        return f'<w:{name} w:val="nil"/>'
    return f'<w:{name} w:val="single" w:sz="{min(96, max(2, int(round(rule["pt"] * 8))))}" w:space="0" w:color="{rule.get("color") or "000000"}"/>'


def word_tables(path: str, layout: dict, submission: bool = False) -> None:
    """Tables ruled as the class prints them (an entry's table): its top rule, the rule under the
    header row and the bottom rule at their weights (booktabs' as the class sets them), no upright
    rules unless the class draws them, the cells' font and size, the space at each rule and between
    rows, the table centred where the class centres it and its caption above or below it. Word's
    Table style takes the same rules, for tables added in Word."""
    t = layout.get("table")
    if not t:
        return
    # (in Submission Version, the review copy's spacing where it was measured)
    review = ((layout.get("submission") or {}).get("table") or {}) if submission else {}
    row_pt = review.get("row_pt") or t.get("row_pt")
    gaps = {**(t.get("gaps_pt") or {}), **{k: v for k, v in (review.get("gaps_pt") or {}).items() if v is not None}}
    rules = t.get("rules") or {}
    size = float(t.get("size") or 10)
    row = float(row_pt or size * 1.2)
    base = row - DESCENT * size   # (a row's baseline below its top, its line this high)
    margin = lambda v: max(0, int(round(v * 20)))   # noqa: E731
    infos, items = _zip_items(path)
    doc = items["word/document.xml"].decode("utf-8")
    styles = items["word/styles.xml"].decode("utf-8")
    borders = ("<w:tblBorders>" + _border("top", rules.get("top")) + '<w:left w:val="nil"/>' + _border("bottom", rules.get("bottom"))
               + '<w:right w:val="nil"/><w:insideH w:val="nil"/>'
               + (_border("insideV", rules.get("header") or rules.get("top")) if t.get("vertical") else '<w:insideV w:val="nil"/>') + "</w:tblBorders>")
    # (half the space between two columns each side of a cell; at the table's two sides only the
    # space the class leaves between its rules' ends and the text, none with pandoc's @{})
    pad = margin(float(t["col_gap_pt"]) / 2) if t.get("col_gap_pt") else None
    outer = margin(float(t.get("outer_pt") or 0)) if pad is not None else None
    cell_mar = (f'<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="{pad}" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/>'
                f'<w:right w:w="{pad}" w:type="dxa"/></w:tblCellMar>') if pad is not None else None
    run_new = {k: v for k, v in _run_props({"font": t.get("font"), "size": size}).items()}
    TBL_ORDER = ["tblStyle", "tblpPr", "tblOverlap", "bidiVisual", "tblStyleRowBandSize", "tblStyleColBandSize", "tblW", "jc",
                 "tblCellSpacing", "tblInd", "tblBorders", "shd", "tblLayout", "tblCellMar", "tblLook", "tblCaption", "tblDescription"]
    TC_ORDER = ["cnfStyle", "tcW", "gridSpan", "hMerge", "vMerge", "tcBorders", "shd", "noWrap", "tcMar", "textDirection",
                "tcFitText", "vAlign", "hideMark"]

    def runs_sized(xml: str, bold: bool) -> str:
        """A cell's text in the table's font and size (bold in the header row, if the class's is)."""
        extra = {"b": "<w:b/>", "bCs": "<w:bCs/>"} if bold else {}

        def fix_run(m):
            r = m.group(0)
            rp = re.search(r"<w:rPr>(.*?)</w:rPr>|<w:rPr\s*/>", r, re.S)
            inner = (rp.group(1) or "") if rp else ""
            new = {k: v for k, v in {**run_new, **extra}.items() if not (k == "rFonts" and "<w:rFonts" in inner)}
            el = "<w:rPr>" + run_props_with(inner, new) + "</w:rPr>"
            if rp:
                return r[:rp.start()] + el + r[rp.end():]
            head = re.match(r"<w:r\b[^>]*>", r).group(0)
            return head + el + r[len(head):]
        xml = re.sub(r"<w:r\b[^>]*>(?:(?!</w:r>).)*</w:r>", fix_run, xml, flags=re.S)
        # (each paragraph: no space of Compact's above and below, its lines the class's row apart)
        return re.sub(r"<w:p\b[^>]*>(?:(?!</w:p>).)*</w:p>", lambda m: _with_ppr(m.group(0), {
            "spacing": f'<w:spacing w:before="0" w:after="0" w:line="{int(round(row * 20))}" w:lineRule="atLeast"/>',
            "ind": '<w:ind w:left="0" w:right="0" w:firstLine="0"/>',
            "rPr": "<w:rPr>" + run_props_with("", {**run_new, **extra}) + "</w:rPr>"}), xml, flags=re.S)

    def fix_table(m):
        tbl = m.group(0)
        if "<w:tbl>" in tbl[6:] or "<w:tbl " in tbl[6:]:
            return tbl   # (a table in a table: as it is)
        pr = re.search(r"<w:tblPr>(.*?)</w:tblPr>", tbl, re.S)
        new = {"tblBorders": borders, "jc": '<w:jc w:val="center"/>' if t.get("align") == "center" else None}
        if cell_mar:
            new["tblCellMar"] = cell_mar
        tblpr = "<w:tblPr>" + _props_with(pr.group(1) if pr else "", new, TBL_ORDER) + "</w:tblPr>"
        tbl = tbl[:pr.start()] + tblpr + tbl[pr.end():] if pr else tbl.replace("<w:tbl>", "<w:tbl>" + tblpr, 1)
        rows = list(re.finditer(r"<w:tr\b[^>]*>(?:(?!</w:tr>).)*</w:tr>", tbl, re.S))
        head_rows = [r for r in rows if "<w:tblHeader" in r.group(0)]
        body_rows = [r for r in rows if r not in head_rows]
        out, at = [], 0
        for r in rows:
            is_head = r in head_rows
            top = bottom = 0.0
            if is_head and r is head_rows[0]:
                top = (gaps.get("top") or base) - base
            if is_head and r is head_rows[-1]:
                bottom = (gaps.get("header") or (row - base)) - (row - base)
            if body_rows and r is body_rows[0] and head_rows:
                top = (gaps.get("mid") or base) - base
            if body_rows and r is body_rows[0] and not head_rows:
                top = (gaps.get("top") or base) - base
            if body_rows and r is body_rows[-1]:
                bottom = (gaps.get("bottom") or (row - base)) - (row - base)

            ncells = len(re.findall(r"<w:tc\b", r.group(0)))
            index = iter(range(ncells))

            # (the rule under the header: under its last row only, as LaTeX's one \midrule)
            last_head = is_head and r is head_rows[-1]

            def fix_cell(c, is_head=is_head, top=top, bottom=bottom, last_head=last_head):
                cell = c.group(0)
                i = next(index)
                tc = re.search(r"<w:tcPr>(.*?)</w:tcPr>|<w:tcPr\s*/>", cell, re.S)
                sides = f'<w:top w:w="{margin(top)}" w:type="dxa"/>'
                if outer is not None and i == 0:
                    sides += f'<w:left w:w="{outer}" w:type="dxa"/>'
                sides += f'<w:bottom w:w="{margin(bottom)}" w:type="dxa"/>'
                if outer is not None and i == ncells - 1:
                    sides += f'<w:right w:w="{outer}" w:type="dxa"/>'
                new = {"tcMar": f"<w:tcMar>{sides}</w:tcMar>"}
                if is_head:
                    new["tcBorders"] = "<w:tcBorders>" + _border("bottom", rules.get("header") if last_head else None) + "</w:tcBorders>"
                el = "<w:tcPr>" + _props_with((tc.group(1) or "") if tc else "", new, TC_ORDER) + "</w:tcPr>"
                cell = (cell[:tc.start()] + el + cell[tc.end():]) if tc else re.sub(r"(<w:tc\b[^>]*>)", r"\1" + el, cell, count=1)
                return runs_sized(cell, is_head and bool(t.get("header_bold")))
            out += [tbl[at:r.start()], re.sub(r"<w:tc\b[^>]*>(?:(?!</w:tc>).)*</w:tc>", fix_cell, r.group(0), flags=re.S)]
            at = r.end()
        return "".join(out) + tbl[at:]
    doc = re.sub(r"<w:tbl>(?:(?!</w:tbl>).)*</w:tbl>", fix_table, doc, flags=re.S)
    if t.get("caption") == "below":
        # (the caption under its table, as the class prints it)
        doc = re.sub(r'(<w:p\b[^>]*>(?:(?!</w:p>).)*?<w:pStyle w:val="TableCaption"\s*/>(?:(?!</w:p>).)*</w:p>)(\s*)(<w:tbl>(?:(?!</w:tbl>).)*</w:tbl>)',
                     lambda m: m.group(3) + m.group(2) + _with_ppr(m.group(1), {"keepNext": None}), doc, flags=re.S)
    items["word/document.xml"] = doc.encode("utf-8")
    # Word's Table style: the same rules, for a table added in Word
    m = re.search(r'<w:style w:type="table"[^>]*w:styleId="Table"[^>]*>.*?</w:style>', styles, re.S)
    if m:
        st = m.group(0)
        st = re.sub(r"<w:tblBorders>.*?</w:tblBorders>", "", st, flags=re.S)
        st = re.sub(r"(<w:tblPr>)", r"\1" + borders, st, count=1) if "<w:tblPr>" in st else st
        st = re.sub(r"<w:tcBorders>.*?</w:tcBorders>", "<w:tcBorders>" + _border("bottom", rules.get("header")) + "</w:tcBorders>", st, flags=re.S)
        styles = styles[:m.start()] + st + styles[m.end():]
    # (the caption's space to the table's top rule)
    if t.get("caption") != "below" and gaps.get("caption"):
        cap = (layout.get("styles") or {}).get("table_caption") or {}
        after = max(0.0, float(gaps["caption"]) - DESCENT * float(cap.get("size") or size))
        sm = re.search(r'(<w:style\b[^>]*w:styleId="TableCaption"[^>]*>.*?<w:spacing\b[^>]*?)w:after="\d+"', styles, re.S)
        if sm:
            styles = styles[:sm.start()] + sm.group(1) + f'w:after="{int(round(after * 20))}"' + styles[sm.end():]
    items["word/styles.xml"] = styles.encode("utf-8")
    _zip_write(path, infos, items, ".tables")


def word_equations(path: str) -> None:
    """Numbered equations as the journal prints them: the equation centred and its number at the
    right margin, on one line (prose.lua puts a bookmark proseeq_<n> at the start of each one's
    paragraph and a tab before each part: here the paragraph gets its centre and right tab stops,
    from its section's text width)."""
    infos, items = _zip_items(path)
    doc = items["word/document.xml"].decode("utf-8")
    if "proseeq_" not in doc:
        return
    sects = [(m.end(), _text_width(m.group(0))) for m in re.finditer(r"<w:sectPr\b[^>]*>.*?</w:sectPr>", doc, re.S)]

    def fix(m):
        p = m.group(0)
        b = re.search(r'<w:bookmarkStart w:id="(\d+)" w:name="_?proseeq_\d+"\s*/>', p)
        if not b:
            return p
        p = re.sub(rf'<w:bookmarkEnd w:id="{b.group(1)}"\s*/>', "", p.replace(b.group(0), ""))
        width = next((w for end, w in sects if end > m.start()), 9000)
        cols = re.search(r'<w:cols\b[^>]*w:num="(\d+)"[^>]*w:space="(\d+)"', doc[m.start():])
        if cols:
            width = (width - (int(cols.group(1)) - 1) * int(cols.group(2))) // int(cols.group(1))
        tabs = f'<w:tabs><w:tab w:val="center" w:pos="{width // 2}"/><w:tab w:val="right" w:pos="{width}"/></w:tabs>'
        new = {"tabs": tabs, "ind": '<w:ind w:firstLine="0" w:left="0" w:right="0"/>', "jc": '<w:jc w:val="left"/>'}
        if re.search(r"<w:pPr>", p):
            return re.sub(r"<w:pPr>(.*?)</w:pPr>", lambda q: "<w:pPr>" + _props_with(q.group(1), new, PPR_ORDER) + "</w:pPr>", p, count=1, flags=re.S)
        return re.sub(r"(<w:p\b[^>]*>)", lambda q: q.group(1) + "<w:pPr>" + _props_with("", new, PPR_ORDER) + "</w:pPr>", p, count=1)
    items["word/document.xml"] = re.sub(r"<w:p\b[^>]*>.*?</w:p>", fix, doc, flags=re.S).encode("utf-8")
    _zip_write(path, infos, items, ".eq")


def _figure_elements(node, found: list | None = None) -> list:
    """Every Figure element in a pandoc document (or part of one)."""
    found = [] if found is None else found
    if isinstance(node, dict):
        if node.get("t") == "Figure":
            found.append(node)
        for v in node.values():
            _figure_elements(v, found)
    elif isinstance(node, list):
        for v in node:
            _figure_elements(v, found)
    return found


def _numbered_kinds(pandoc_doc: dict | None) -> dict:
    """{id: (kind, number)} from the editor's numbers (prose-numbers, "sfig:1"): each figure's and
    table's kind as numbered (a figure under a supplementary heading, or set so, is an sfig; Nature's
    Extended Data ones efig)."""
    given = ((pandoc_doc or {}).get("meta") or {}).get("prose-numbers") or {}
    out = {}
    for k, v in (given.get("c") or {}).items() if given.get("t") == "MetaMap" else []:
        text = v.get("c") if v.get("t") == "MetaString" else "".join(x.get("c", " ") if x.get("t") == "Str" else " " for x in v.get("c") or [])
        kind, _, n = str(text).partition(":")
        out[k] = (kind, n.split("|")[0])
    return out


def _main_and_part_figures(pandoc_doc: dict) -> tuple[list, list]:
    """The figures in use (_figures_in_use), split: the main text's, and those numbered as
    supplementary or Extended Data in it ([{"img", "kind", "n"}]), each named as such in a package."""
    kinds = _numbered_kinds(pandoc_doc)
    owner = {}
    for fig in _figure_elements(pandoc_doc):
        img = _first_image(fig)
        if img is not None:
            owner[id(img)] = fig["c"][0][0]
    main, part = [], []
    for img in _figures_in_use(pandoc_doc):
        kind, n = kinds.get(owner.get(id(img), ""), ("fig", ""))
        if kind in ("sfig", "efig"):
            part.append({"img": img, "kind": kind, "n": n})
        else:
            main.append(img)
    return main, part


def _first_image(fig: dict):
    found: list = []
    _images(fig, found)
    return found[0] if found else None


def _safe_name(s: str) -> str:
    """A file name from a label (no slashes or colons)."""
    return re.sub(r"[/:\\]+", "-", s).strip() or "File"


def fmt_ok_pdf(plan: dict) -> bool:
    """The journal takes figures as PDFs (else TIFFs)."""
    return plan.get("figure_format", "pdf") == "pdf"


def submission_package(ws, variants: dict, settings: dict, references: list, folder: str, plan: dict,
                       progress: Progress | None = None) -> dict:
    """The Submission Package (_package_files), made in a private folder and put in place when
    it's complete, so the folder never shows half a package, nor one left by Cancel."""
    progress = progress or Progress()
    sweep_export_leftovers(os.path.dirname(os.path.abspath(folder)))
    with Staging(ws) as stage:
        work = stage.path(folder)
        got = _package_files(ws, variants, settings, references, work, plan, progress)
        progress.begin("Saving the package's folder", 0.99, 1.0)
        place(work, folder)
    return {**got, "path": folder}


def _pattern_name(pattern: str, n: int, surname: str = "") -> str:
    """A file name from a pattern: {n} the number, {surname} the first author's family name (a pattern
    without {n} gets the number at its end, so no two files share a name)."""
    pattern = pattern or "Fig{n}"
    if "{n}" not in pattern:
        pattern += "{n}"
    return _safe_name(pattern.replace("{n}", str(n)).replace("{surname}", surname))


def _figure_ext(plan: dict, src: str) -> str:
    """A figure file's type: the vector PDF where the journal takes PDFs and the figure is one, else a TIFF."""
    return ".pdf" if fmt_ok_pdf(plan) and str(src).lower().endswith(".pdf") else ".tif"


def package_inventory(variants: dict) -> dict:
    """What the package's file names depend on in the document's versions (the variants the editor
    sends): the figures' sources (a PDF stays a PDF where the journal takes them), Nature's Extended
    Data figures', the supplement's figures' by id, and which versions there are. Small: the
    Submission Package's dialog asks for it once and lists the files from it (package_manifest)."""
    supp = variants.get("supplement")
    supp_figures = {}
    for fig in _figure_elements(supp) if supp else []:
        img = _first_image(fig)
        if fig["c"][0][0]:
            supp_figures[fig["c"][0][0]] = img["c"][2][0] if img else None
    main, part = _main_and_part_figures(variants["clean"]) if variants.get("clean") else ([], [])
    return {
        "figures": [img["c"][2][0] for img in main],
        # (the main text's figures numbered as supplementary or Extended Data ones: under such a heading, or set so)
        "part_figures": [{"src": f["img"]["c"][2][0], "kind": f["kind"], "n": f["n"]} for f in part],
        "extended": [img["c"][2][0] for img in _figures_in_use(variants["extended"])] if variants.get("extended") else [],
        "supp_figures": supp_figures, "supplement": bool(supp),
        **{k: bool(variants.get(k)) for k in ("marked", "marked_pdf", "blinded", "title_page", "legends", "cover_letter")},
    }


def package_manifest(plan: dict, inv: dict) -> list[dict]:
    """The package's files in order, as _package_files writes them (and the Submission Package's dialog
    lists them first, so the two can't differ): [{"name", "what", "kind", "group" (a run of one kind,
    figures, tables, data…), "step" (its progress label), and what the writer needs}]; "Read me.txt"
    comes after them. plan: as _package_files; inv: package_inventory's."""
    out: list[dict] = []

    def add(name: str, what: str, kind: str, step: str, group: str | None = None, **kw) -> None:
        out.append({"name": name, "what": what, "kind": kind, "step": step, "group": group, **kw})
    mode = plan.get("figures", "embedded")
    separate = mode == "separate"
    as_files = mode in ("separate", "both")
    pdf_embedded = bool(plan.get("pdf_embedded"))
    review = bool(plan.get("review_copy", True))

    def what_main(fmt: str | None) -> str:
        if separate and not (fmt == "pdf" and pdf_embedded):
            figs = ", its figures as files of their own and their legends after the references"
        else:
            figs = ", its figures in it" + (" and as files of their own" if as_files else "")
        return "the manuscript" + (", without the authors (double-anonymised review)" if inv.get("blinded") else "") + figs \
            + (", lines numbered and double-spaced" if review else "")
    # 1. The manuscript, in each format chosen
    for fmt in plan["formats"]:
        if fmt == "pdf":
            add("Manuscript.pdf", what_main("pdf"), "manuscript", "The manuscript as a PDF", fmt="pdf")
        elif fmt == "docx":
            add("Manuscript.docx", what_main("docx"), "manuscript", "The manuscript in Word", fmt="docx")
        elif fmt == "latex":
            add("Manuscript (LaTeX).zip", "the manuscript in the journal's LaTeX template, with its figures and references", "manuscript",
                "The manuscript in LaTeX", fmt="latex")
    # 2. A revision's marked-up copy: the changes shown
    if inv.get("marked"):
        add("Manuscript (tracked changes).docx", "the manuscript with this revision's changes shown (Word's Track Changes)", "marked", "The marked-up copy")
    if inv.get("marked_pdf"):
        add("Manuscript (changes shown).pdf", "the manuscript with this revision's changes shown (insertions in blue, deletions struck), "
            "lines numbered: what the response's line numbers can point to", "marked_pdf", "The marked-up copy as a PDF")
    # 3. The authors on a page of their own (double-anonymised review)
    if inv.get("title_page"):
        add("Title page.docx", "the title, the authors and their affiliations, and what the blinded manuscript leaves out", "title_page", "The title page")
    # 3b. The Supplementary Information, a file of its own (or each item one: PLOS's S1_Fig, GSA's
    # Figure S1), its figures as files of their own too where asked, its long tables and data files
    supp_title = plan.get("supplement_title") or "Supplementary Information"
    items = plan.get("supplement_items") or {}
    each = bool(plan.get("supplement_files") == "each" and plan.get("supplement_items"))
    supp_formats = (plan.get("supplement_formats") or ["pdf"]) if inv.get("supplement") and not each else []
    split = plan.get("supplement_figures") in ("too", "legends") and bool(supp_formats) and bool(plan.get("supplement_figure_files"))
    legends_only = split and plan.get("supplement_figures") == "legends"
    sfigs = inv.get("supp_figures") or {}
    holds = ("its figures' legends (the figures are files of their own), tables, notes" if legends_only
             else "its figures (also files of their own), tables, notes" if split else "its figures, tables, notes")
    for fmt in supp_formats:
        add(f"{_safe_name(supp_title)}.{'docx' if fmt == 'docx' else 'pdf'}", f"the {supp_title.lower()}: {holds} and the references they cite",
            "supplement", f"The {supp_title}", fmt=fmt)
    if split:
        for f in plan["supplement_figure_files"]:
            src = sfigs.get(f["id"])
            if src:
                add(_safe_name(f["name"]) + _figure_ext(plan, src),
                    f"{f['label']} ({'its legend is' if legends_only else 'also'} in the {supp_title})", "supp_figure", f["label"], "supp_figure", id=f["id"])
    if each:
        for f in items.get("figures", []):
            src = sfigs.get(f["id"])
            if src:
                add(_safe_name(f["name"]) + _figure_ext(plan, src), f"{f['label']} (its legend is in the manuscript)", "supp_figure", f["label"], "supp_figure", id=f["id"])
        for i, t in enumerate(items.get("tables", [])):
            add(_safe_name(t["name"]) + ".xlsx", f"{t['label']}" + (f": {t['title']}" if t.get("title") else "") + " (a spreadsheet)",
                "table", "The supplementary tables", "supp_table", rows=("supplement_items", i))
        for n, note in enumerate(items.get("notes", [])):
            add(_safe_name(note["name"]) + ".pdf", f"{note['label']}", "note", f"{note['label']}", "note", index=n)
    for i, t in enumerate(plan.get("large_tables") or []):
        add(_safe_name(t["name"]) + ".xlsx", f"{t['label']}" + (f": {t['title']}" if t.get("title") else "") + " (a spreadsheet: too long for the supplement's pages)",
            "table", "The long supplementary tables", "supp_table", rows=("large_tables", i))
    for i, t in enumerate(plan.get("table_files") or []):
        add(_safe_name(t["name"]) + ".xlsx", f"{t['label']}" + (f": {t['title']}" if t.get("title") else "") + f" (a spreadsheet; also in the {supp_title})",
            "table", "The supplementary tables as spreadsheets", "supp_table", rows=("table_files", i))
    for i, d in enumerate(plan.get("data_files") or []):
        ext = os.path.splitext(d.get("name") or d["asset"])[1]
        add(_safe_name(d.get("file") or d["label"]) + ext, f"{d['label']}" + (f": {d['title']}" if d.get("title") else "") + (f" (was {d['name']})" if d.get("name") else ""),
            "data", "The data files", "data", index=i)
    if inv.get("legends"):
        add("Supporting Information legends.docx", "the supplementary items' full legends", "legends", "The supplementary legends")
    if plan.get("guide") and (supp_formats or plan.get("data_files")):
        # (Nature's SIGuide: each supplementary file with its title)
        lines = ["# Supplementary Information guide", ""]
        for e in out:
            if e["kind"] == "supplement" or e["kind"] == "data":
                lines += [f"**{e['name']}**: {e['what']}", ""]
        add("SIGuide.docx", "the list of supplementary files with their titles, as Nature asks", "guide", "The Supplementary Information guide", lines=lines)
    # Nature's Extended Data figures as files of their own (their legends are in the manuscript)
    ext_names = plan.get("extended_naming") or "Extended Data Fig{n}"
    for n, src in enumerate(inv.get("extended") or [], 1):
        add(_pattern_name(ext_names, n) + _figure_ext(plan, src), f"Extended Data figure {n} (its legend is in the manuscript)", "extended",
            f"Extended Data figure {n} of {len(inv['extended'])}", "extended", n=n)
    # 4. The figures, one file each, named as the journal asks
    if as_files:
        surname = re.sub(r"[^\w-]", "", plan.get("surname") or "") or "Author"
        dpi = int(plan.get("dpi", 600))
        figs = inv.get("figures") or []
        for n, src in enumerate(figs, 1):
            ext = _figure_ext(plan, src)
            add(_pattern_name(plan.get("naming", "Fig{n}"), n, surname) + ext,
                f"figure {n}" + (" (vector PDF: its text still text)" if ext == ".pdf" else f" (TIFF, {dpi} dpi)"), "figure",
                f"Figure {n} of {len(figs)}", "figure", n=n)
        # (the main text's supplementary and Extended Data figures, named as the journal names those files)
        for k, f in enumerate(inv.get("part_figures") or []):
            ed = f["kind"] == "efig"
            pattern = (plan.get("extended_naming") or "Extended Data Fig{n}") if ed else (plan.get("supp_naming") or "Fig S{n}")
            ext = _figure_ext(plan, f["src"])
            add(_pattern_name(pattern, f["n"], surname) + ext,
                f"{'Extended Data' if ed else 'supplementary'} figure {f['n']} (its legend is in the manuscript)", "part_figure",
                f"{'Extended Data' if ed else 'Supplementary'} figure {f['n']}", "figure", index=k)
    # 4b. The cover letter (File ▸ Cover Letter…)
    if inv.get("cover_letter"):
        add("Cover letter.pdf", "the cover letter", "cover_letter", "The cover letter")
    # (no two files with one name: a pattern can make the same one twice, and a Mac's folders don't
    # tell capitals apart)
    taken = {"read me.txt"}
    for e in out:
        base, ext = os.path.splitext(e["name"])
        name, k = e["name"], 2
        while name.lower() in taken:
            name, k = f"{base} ({k}){ext}", k + 1
        e["name"] = name
        taken.add(name.lower())
    return out


def package_preview(plan: dict, inv: dict) -> list[dict]:
    """The package's files as the dialog lists them: [{"name", "what", "group"}], the Read me last."""
    return [{"name": e["name"], "what": e["what"], "group": e["group"]} for e in package_manifest(plan, inv)] \
        + [{"name": "Read me.txt", "what": "what's in the folder, what else to upload, and what to look at", "group": None}]


def _package_files(ws, variants: dict, settings: dict, references: list, folder: str, plan: dict,
                   progress: Progress) -> dict:
    """The package's files in folder (made here). plan: {"stage": "first" | "revision", "formats":
    ["pdf", "docx", "latex"], "review_copy": line numbers and double spacing, "figures": "embedded" |
    "separate" | "both" (in the manuscript and as files), "pdf_embedded" (the PDF keeps its figures in
    when the others don't), "figure_format": "pdf" | "tif", "dpi", "naming" ("Fig{n}", "{surname}_Fig{n}"),
    "surname" (the first author's), "max_mb" (each figure file's limit), "tables": "text" | "end",
    "also" (what else to upload), "from" ("unconfirmed" rules), "journal": its name, "checks": what
    Check for Submission still finds, ["Error: …", "Warning: …"], listed in the Read me}. The
    supplement: "supplement_title", "supplement_formats", "supplement_files" ("one" | "each"),
    "supplement_items" (each's {figures, tables, notes}), "large_tables", "data_files", "guide",
    "extended_naming"; and (all optional) "supplement_figures": "in" (the default) | "too" (its
    figures as files of their own as well) | "legends" (as files, only their legends left in it), with
    "supplement_figure_files" [{id, label, name}]; "table_files" (each supplementary table also as a
    spreadsheet); "changed": what was chosen against the journal's rules, for the Read me. The files
    and their names: package_manifest. Returns {"path": folder, "files": [names], "notes": [what to
    look at]}."""
    os.makedirs(folder, exist_ok=True)
    files: list[tuple[str, str]] = []
    notes: list[str] = []
    separate = plan.get("figures", "embedded") == "separate"
    pdf_embedded = bool(plan.get("pdf_embedded"))
    review = bool(plan.get("review_copy", True))
    journal = plan.get("journal", "")
    inv = package_inventory(variants)
    entries = package_manifest(plan, inv)

    def prepared(doc: dict, fmt: str | None = None, figures: str | None = None) -> dict:
        d = copy.deepcopy(doc)
        meta = d.setdefault("meta", {})
        if figures or (separate and not (fmt == "pdf" and pdf_embedded)):
            meta["prose-figures"] = {"t": "MetaString", "c": figures or "separate"}
        if plan.get("tables") == "end" and not figures:
            meta["prose-tables"] = {"t": "MetaString", "c": "end"}
        return d

    main = variants.get("blinded") or variants["clean"]
    s = {**settings, "submission": review}
    plain = {**settings, "submission": False}
    figures, part_figures = _main_and_part_figures(variants["clean"]) if any(e["kind"] in ("figure", "part_figure") for e in entries) else ([], [])
    extended = _figures_in_use(variants["extended"]) if variants.get("extended") else []
    sfigs = {f["c"][0][0]: f for f in _figure_elements(variants["supplement"])} if variants.get("supplement") else {}
    # (the supplement with only its figures' legends, where they go as files of their own)
    supp_figures = "legends" if plan.get("supplement_figures") == "legends" and any(e["kind"] == "supp_figure" for e in entries) else None
    fmt_fig, dpi = plan.get("figure_format", "pdf"), int(plan.get("dpi", 600))
    max_mb = plan.get("max_mb")
    steps = max(1, len(entries))

    def step(n: int, label: str) -> Progress:
        """The next step, with its share of the bar (an export in it moves within that share)."""
        lo, hi = 0.98 * n / steps, 0.98 * (n + 1) / steps
        progress.begin(label, lo, hi)
        return progress.within(lo, hi, f"{label}: ")

    def figure_out(img: dict, name: str) -> str:
        kv = dict(img["c"][0][2])
        out = os.path.join(folder, name)
        figure_file(ws, img["c"][2][0], kv, "pdf" if name.endswith(".pdf") else "tif", dpi, out)
        size = os.path.getsize(out) / 1e6
        if max_mb and size > max_mb:
            notes.append(f"{name} is {size:.1f} MB, over {journal}’s {max_mb:g} MB limit for a figure file"
                         + (": a lower resolution makes it smaller." if name.endswith(".tif") else "."))
        return out

    for n, e in enumerate(entries):
        p = step(n, e["step"])
        kind, name = e["kind"], e["name"]
        path = os.path.join(folder, name)
        what = e["what"]
        if kind == "manuscript":
            if e["fmt"] == "pdf":
                export_pdf(ws, prepared(main, "pdf"), s, references, path, p)
            elif e["fmt"] == "docx":
                export_docx(ws, prepared(main, "docx"), s, references, path, p)   # (a review copy: Submission Version, s)
            else:
                export_latex(ws, prepared(main, "latex"), s, references, path, build_pdf=False, progress=p)
        elif kind == "marked":
            export_docx(ws, prepared(variants["marked"]), s, references, path, p)
        elif kind == "marked_pdf":
            export_pdf(ws, prepared(variants["marked_pdf"], "pdf"), s, references, path, p)
        elif kind == "title_page":
            export_docx(ws, variants["title_page"], plain, references, path, p)
        elif kind == "supplement":
            # (its references the ones it cites, never line-numbered)
            doc = prepared(variants["supplement"], figures=supp_figures) if supp_figures else variants["supplement"]
            (export_docx if e["fmt"] == "docx" else export_pdf)(ws, doc, plain, references, path, p)
        elif kind == "supp_figure":
            img = _first_image(sfigs[e["id"]])
            figure_out(img, name)
        elif kind == "table":
            key, i = e["rows"]
            t = (plan["supplement_items"]["tables"] if key == "supplement_items" else plan[key])[i]
            xlsx.write(path, t["rows"], sheet=t["label"])
        elif kind == "note":
            export_pdf(ws, variants["notes"][e["index"]], plain, references, path, p)
        elif kind == "data":
            shutil.copyfile(ws.asset_path(plan["data_files"][e["index"]]["asset"]), path)
        elif kind == "legends":
            export_docx(ws, variants["legends"], plain, references, path)
        elif kind == "guide":
            pandoc_io.run(["-f", "markdown", "-t", "docx", "-o", path], "\n".join(e["lines"]))
        elif kind == "extended":
            figure_out(extended[e["n"] - 1], name)
        elif kind == "figure":
            figure_out(figures[e["n"] - 1], name)
        elif kind == "part_figure":
            figure_out(part_figures[e["index"]]["img"], name)
        elif kind == "cover_letter":
            # (its PDF, as the letter's own template typesets it)
            got = export_letter_pdf(ws, variants["cover_letter"], {"journal": "cover_letter"}, [], path)
            if got.get("typeset") == "typst":
                what += " (typeset by prose's pages: Tectonic wasn't available)"
            if variants.get("cover_letter_todo"):
                notes.append(f"The cover letter still has {variants['cover_letter_todo']} highlighted paragraph{'s' if variants['cover_letter_todo'] > 1 else ''} to write.")
        files.append((name, what))
        progress.check()
    # 5. What's in the folder, what was chosen against the journal's rules, what else to upload, and
    # what to look at
    stage = "first submission" if plan.get("stage") == "first" else "revision"
    lines = [f"{journal} {stage}: the files to upload, made by prose.", ""]
    lines += [f"{name}: {what}" for name, what in files]
    if plan.get("changed"):
        lines += ["", f"Chosen in place of {journal}’s rules (File ▸ Submission Package ▸ Customise in prose):"] + [f"- {c}" for c in plan["changed"]]
    if plan.get("also"):
        lines += ["", f"{journal} also asks for these, which prose doesn’t make:"] + [f"- {a}" for a in plan["also"]]
    if plan.get("from") == "unconfirmed":
        notes.append(f"{journal}’s author pages couldn’t be read directly, so these rules come from summaries of them "
                     "and the publisher’s general rules: check its instructions before uploading.")
    if notes:
        lines += ["", "To look at:"] + [f"- {t}" for t in notes]
    if plan.get("checks"):
        lines += ["", "Check for Submission still finds these (Review ▸ Check for Submission in prose):"] + [f"- {t}" for t in plan["checks"]]
    with open(os.path.join(folder, "Read me.txt"), "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")
    progress.check()
    return {"path": folder, "files": [name for name, _ in files] + ["Read me.txt"], "notes": notes}


# The citation carrier in a Word file (labapp references/carrier.py, docs in archive's
# docs/development.md): each citation's text linked to its papers, in a content control tagged
# "archive-citation"; the reference list in one tagged "archive-bibliography"; and a custom XML part
# with every cited paper's details. So archive's Word add-in keeps the citations up to date in Word,
# a co-author without prose or archive still has them (as links, through Google Docs too), and the
# file comes back into prose with its citations (wordimport.carrier_citations).

_LOCATOR = re.compile(r"^\s*,?\s*(?P<term>pp?|pages?|chaps?|ch|chapters?|secs?|sections?|§|figs?|figures?|tabs?|tables?|paras?|"
                      r"paragraphs?|ll?|lines?|nn?|notes?|vols?|volumes?|cols?|columns?)\.?\s+(?P<loc>[0-9A-Za-z][0-9A-Za-z\-–]*)(?P<rest>.*)$", re.S)
_LABELS = {"p": "page", "pp": "page", "page": "page", "pages": "page", "chap": "chapter", "chaps": "chapter", "ch": "chapter",
           "chapter": "chapter", "chapters": "chapter", "sec": "section", "secs": "section", "section": "section", "sections": "section",
           "§": "section", "fig": "figure", "figs": "figure", "figure": "figure", "figures": "figure", "tab": "table", "tabs": "table",
           "table": "table", "tables": "table", "para": "paragraph", "paras": "paragraph", "paragraph": "paragraph",
           "paragraphs": "paragraph", "l": "line", "ll": "line", "line": "line", "lines": "line", "n": "note", "nn": "note",
           "note": "note", "notes": "note", "vol": "volume", "vols": "volume", "volume": "volume", "volumes": "volume",
           "col": "column", "cols": "column", "column": "column", "columns": "column"}


def _inline_text(inlines) -> str:
    from .paperpile import stringify
    return stringify(inlines or []).strip()


def carrier_item(cit: dict, csl: dict) -> dict:
    """A pandoc citation (one paper of a Cite) as the carrier's item: its key, the paper's
    identifiers, the locator read from the suffix (", p. 4"), prefix, suffix and form."""
    it = {"k": cit.get("citationId") or ""}
    arch = csl.get("_archive") if isinstance(csl.get("_archive"), dict) else {}
    if arch.get("id"):
        it["a"] = arch["id"]
        if arch.get("library"):
            it["lib"] = arch["library"]
    for k, name in (("doi", "DOI"), ("pmid", "PMID"), ("pmcid", "PMCID"), ("arxiv", "arxiv")):
        if csl.get(name):
            it[k] = str(csl[name])
    pre = _inline_text(cit.get("citationPrefix"))
    suf = _inline_text(cit.get("citationSuffix"))
    m = _LOCATOR.match(suf)
    if m:
        it["loc"] = m.group("loc")
        label = _LABELS.get(m.group("term").lower(), "page")
        if label != "page":
            it["lb"] = label
        suf = m.group("rest")
    if pre:
        it["pre"] = pre
    if suf.strip():
        it["suf"] = suf
    mode = (cit.get("citationMode") or {}).get("t")
    if mode == "AuthorInText":
        it["f"] = "text"
    elif mode == "SuppressAuthor":
        it["f"] = "year"
    return it


def carrier_links(pd: dict, references: list) -> tuple[dict, dict | None]:
    """The document with each citation of references wrapped in its carrier link, and the custom
    XML part's data ({"v", "style", "locale", "items", "citations"}); (pd, None) when nothing is cited.
    Cross-references (figures, tables: keys that aren't references) are left alone."""
    from ._labapp.references import carrier
    by_key = {r.get("id"): r for r in references or [] if isinstance(r, dict) and r.get("id")}
    data_items: dict = {}
    citations: dict = {}

    def cite_link(x: dict):
        cits = [c for c in x["c"][0] or [] if isinstance(c, dict)]
        if not cits or not all(c.get("citationId") in by_key for c in cits):
            return None
        c = carrier.clean({"id": str(len(citations) + 1), "i": [carrier_item(c, by_key[c["citationId"]]) for c in cits]})
        if not c:
            return None
        citations[c["id"]] = c
        for c0 in cits:
            data_items[c0["citationId"]] = by_key[c0["citationId"]]
        return {"t": "Link", "c": [["", ["archive-citation"], []], [x], [carrier.link(c), ""]]}

    def walk(node) -> None:
        if isinstance(node, list):
            for i, x in enumerate(node):
                if isinstance(x, dict) and x.get("t") == "Cite" and isinstance(x.get("c"), list) and len(x["c"]) == 2:
                    got = cite_link(x)
                    if got:
                        node[i] = got
                else:
                    walk(x)
        elif isinstance(node, dict) and node.get("t") != "Link":   # (a citation already inside a link stays as it is)
            walk(node.get("c"))

    walk(pd.get("blocks") or [])
    if not citations:
        return pd, None
    return pd, carrier.part_data("", "", data_items, citations)


def _sdt_wrap_hyperlinks(xml: str, targets: dict) -> tuple[str, int]:
    """Each w:hyperlink to a carrier link put in its citation control, its runs without Word's
    Hyperlink style (the citation reads as the text around it)."""
    from ._labapp.references import carrier
    n = 0
    out = []
    pos = 0
    for m in re.finditer(r"<w:hyperlink\b([^>]*)>(.*?)</w:hyperlink>", xml, re.S):
        rid = re.search(r'\br:id="([^"]+)"', m.group(1))
        if not rid or not carrier.is_link(targets.get(rid.group(1), "")):
            continue
        n += 1
        inner = re.sub(r'<w:rStyle w:val="Hyperlink"\s*/>', "", m.group(0))
        inner = re.sub(r"<w:rPr>\s*</w:rPr>", "", inner)
        out.append(xml[pos:m.start()])
        out.append(carrier.citation_sdt(inner, 900000 + n))
        pos = m.end()
    out.append(xml[pos:])
    return "".join(out), n


def _sdt_wrap_bibliography(xml: str) -> str:
    """The reference list's paragraphs (pandoc's Bibliography style) in the bibliography control."""
    from ._labapp.references import carrier
    paras = [m for m in re.finditer(r"<w:p\b(?:(?!</w:p>).)*?</w:p>", xml, re.S) if re.search(r'<w:pStyle w:val="Bibliography"\s*/>', m.group(0))]
    if not paras:
        return xml
    # (consecutive paragraphs only: the first run of them)
    first, last = paras[0], paras[0]
    for p in paras[1:]:
        if xml[last.end():p.start()].strip() and not re.fullmatch(r"(\s|<w:bookmark(Start|End)\b[^>]*/>)*", xml[last.end():p.start()]):
            break
        last = p
    return xml[:first.start()] + carrier.bibliography_sdt(xml[first.start():last.end()], 899999) + xml[last.end():]


def word_carrier(path: str, data: dict | None) -> int:
    """The carrier written into a Word file pandoc made from carrier_links' document: the
    citations' and the bibliography's controls, and the custom XML part. Returns the citations
    put in controls."""
    if not data:
        return 0
    from ._labapp.references import carrier
    infos, items = _zip_items(path)
    rels = items.get("word/_rels/document.xml.rels", b"").decode("utf-8")
    targets = carrier.rels_targets(rels)
    xml, n = _sdt_wrap_hyperlinks(items["word/document.xml"].decode("utf-8"), targets)
    xml = _sdt_wrap_bibliography(xml)
    items["word/document.xml"] = xml.encode("utf-8")
    # The custom XML part, its properties, and the document's relationship to it
    k = 1
    while f"customXml/item{k}.xml" in items:
        k += 1
    items[f"customXml/item{k}.xml"] = carrier.part_xml(data).encode("utf-8")
    items[f"customXml/itemProps{k}.xml"] = (
        '<?xml version="1.0" encoding="UTF-8" standalone="no"?>'
        f'<ds:datastoreItem ds:itemID="{{{str(uuid.uuid4()).upper()}}}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml">'
        f'<ds:schemaRefs><ds:schemaRef ds:uri="{carrier.NAMESPACE}"/></ds:schemaRefs></ds:datastoreItem>').encode("utf-8")
    items[f"customXml/_rels/item{k}.xml.rels"] = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        f'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXmlProps" Target="itemProps{k}.xml"/>'
        '</Relationships>').encode("utf-8")
    ids = set(re.findall(r'Id="(rId\d+)"', rels))
    rid = next(f"rId{i}" for i in range(900, 10000) if f"rId{i}" not in ids)
    rels = rels.replace("</Relationships>", f'<Relationship Id="{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml" '
                                            f'Target="../customXml/item{k}.xml"/></Relationships>')
    items["word/_rels/document.xml.rels"] = rels.encode("utf-8")
    types = items["[Content_Types].xml"].decode("utf-8")
    if 'Extension="xml"' not in types:
        types = types.replace("</Types>", '<Default Extension="xml" ContentType="application/xml"/></Types>')
    types = types.replace("</Types>", f'<Override PartName="/customXml/itemProps{k}.xml" '
                                      'ContentType="application/vnd.openxmlformats-officedocument.customXmlProperties+xml"/></Types>')
    items["[Content_Types].xml"] = types.encode("utf-8")
    _zip_write(path, infos, items, ".carrier")
    return n
