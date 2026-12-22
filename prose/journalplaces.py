"""Where prose keeps the journals that aren't in its own download (journallibrary.py): told to the shared
library's code (_labapp/journallibrary.py) before anything reads the journals, so every module that
does imports this one first.

    the cache       journals fetched from the library, shared with mosaic ("library" in PROSE_HOME
                    when that's set: tests). An update never touches it
    from documents  <settings>/document-journals/: a journal that came in a document, for a computer
                    that has no copy of its own
"""
from __future__ import annotations

import os

from . import constants
from ._labapp import journallibrary as _library


def cache() -> str | None:
    """The cache of fetched journals, or None for the one prose and mosaic share."""
    if os.environ.get("PROSE_HOME"):
        return os.path.join(os.environ["PROSE_HOME"], "library")
    return None


def from_documents() -> str:
    return os.path.join(os.environ.get("PROSE_HOME") or constants.SETTINGS_DIR, "document-journals")


_library.configure(cache=cache, carried=from_documents)
