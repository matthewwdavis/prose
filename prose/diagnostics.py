"""What a problem report needs, gathered into one file to send (Help ▸ Report a Problem), laid out as
mosaic's is, so one person can read both apps' reports.

The work is the shared library's (_labapp/diagnostics.py: the log, the report ZIP and what stays
out of it); this says what is prose's own: its name, where its log goes, the libraries and
programs it uses, and which settings may go in.

- The log: <settings folder>/logs/prose.log, what prose prints as it runs.
- The report: prose-report-<date>-<time>.zip with report.json, log.txt and README.txt.

Nothing of the documents goes in: no text, no figures, no file names. The home folder's path is
written "~" wherever it appears, and of the settings only the switches and choices go in (not your
name, letterhead, recent files, reference libraries or word lists).
"""
from __future__ import annotations

import os
import shutil

from . import __version__
from ._labapp import diagnostics as _shared
from .constants import CACHE_DIR, SETTINGS_DIR

APP = "prose"
LIBRARIES = ("pywebview", "typst", "pypdfium2", "pikepdf", "pillow", "pyobjc-core", "pythonnet", "PyGObject", "PyQt6", "qtpy")
SAFE_TEXT = ("last_journal", "citeView", "theme", "theme_day", "theme_night", "accent", "appearance", "dialect")   # (settings whose words are choices, not yours)


def _tools() -> dict:
    """The programs prose uses, found or not (none of them run)."""
    from . import languagetool
    from .tools import in_conda_envs, tool
    try:
        import typst   # noqa: F401
        has_typst = True
    except ImportError:
        has_typst = False
    return {"pandoc": bool(tool("pandoc")), "typst": has_typst, "tectonic": bool(tool("tectonic")),
            "java": bool(languagetool._java()), "mosaic": bool(shutil.which("mosaic") or in_conda_envs("mosaic"))}


def settings_shown(prefs: dict) -> dict:
    """The settings a report takes: the switches and choices only. Your name, letterhead, recent
    files, reference libraries, word lists and anything else of yours stay out; their names are
    listed, so it's clear they exist."""
    out: dict = {}
    for k, v in (prefs or {}).items():
        if isinstance(v, (bool, int, float)) or v is None:
            out[k] = v
        elif isinstance(v, str) and k in SAFE_TEXT:
            out[k] = v
        elif k in ("view", "grammar", "history") and isinstance(v, dict):
            # (History's are all switches and choices: "own", "monthly"…)
            out[k] = {a: b for a, b in v.items() if isinstance(b, (bool, int, float)) or (isinstance(b, str) and (a in SAFE_TEXT or k in ("view", "history")) and len(b) <= 20)}
    left = sorted(k for k in (prefs or {}) if k not in out)
    if left:
        out["(not included)"] = left
    return out


d = _shared.Diagnostics(
    APP, __version__, settings_dir=SETTINGS_DIR,
    own_dirs=[CACHE_DIR, os.path.dirname(os.path.dirname(os.path.abspath(__file__)))],
    libraries=LIBRARIES, tools=_tools, settings_shown=settings_shown, install_kind=lambda: "source",
    whats_in=("  report.json  the version of {app} and of the libraries and programs it uses, the operating\n"
              "               system, how {app} was installed, its switches and choices (View, Grammar…),\n"
              "               and anything typed in the report's box"),
    whats_not=("  None of your documents: no text, figures, comments or references, and no names of your files\n"
               "  or folders. Not your name, letterhead, recent files, reference libraries or word lists."))

log_path, start_log, note, gather, report = d.log_path, d.start_log, d.note, d.gather, d.report
