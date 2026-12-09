"""Everything that carries the app's name, in one place, so renaming it is one edit
(a rename is one pass). The bundle id is temporary until the name is final.

Documents are .pwf ("prose writing file", Matthew's choice, 16 Nov 2026). Older documents' extensions
(LEGACY_DOC_EXTS) open everywhere a document opens and Save keeps them under their own names, as
Word keeps a .doc a .doc until Save As; only new documents and Save As take DOC_EXT. Every other
part of prose asks this module which extensions are a document's (the editor through app_info)."""
from __future__ import annotations

import os

APP_NAME = "prose"
DOC_EXT = ".pwf"                        # "prose writing file": new documents and Save As
LEGACY_DOC_EXTS = (".prose",)           # documents saved before 16 Nov 2026: they open, and save as themselves
DOC_EXTS = (DOC_EXT, *LEGACY_DOC_EXTS)
DOC_KIND = "prose document"
BUNDLE_ID = "io.github.matthewwdavis.prose"   # (was local.prose.app until 16 Nov 2026: Stage Manager drew it blank; as mosaic's)
FORMAT_VERSION = 1                      # of the files inside a document

# Where prose keeps its settings and its working copies of open documents: each system's own place
# (macOS: ~/Library; Windows: %APPDATA% and %LOCALAPPDATA%; Linux: ~/.config and ~/.cache, or XDG's)
from ._labapp import platform as _platform   # noqa: E402

# (made whole: a folder given as "D:\a\_temp/prose-cache" on Windows has its "/" made "\", as every path
# prose makes from it has, so one found inside it is seen to be: workspace.asset_path)
SETTINGS_DIR = os.path.abspath(os.environ.get("PROSE_HOME") or _platform.settings_dir(APP_NAME))
CACHE_DIR = os.path.abspath(os.environ.get("PROSE_CACHE") or _platform.cache_dir(APP_NAME))


# mosaic's documents (figures placed from mosaic: alt text, journal copies, Open in mosaic), as
# mosaic's own docfile.py has them: .mff since 16 Nov 2026, then the older .mosaic and .figasm
MOSAIC_EXT = ".mff"
MOSAIC_LEGACY_EXTS = (".mosaic", ".figasm")
MOSAIC_EXTS = (MOSAIC_EXT, *MOSAIC_LEGACY_EXTS)


def is_document(path: str | None) -> bool:
    """Whether a file's name is a prose document's (.pwf, or an older .prose), in any case."""
    return bool(path) and str(path).lower().endswith(DOC_EXTS)


def doc_stem(name: str) -> str:
    """A document's name without its extension (only a document extension comes off)."""
    low = name.lower()
    ext = next((e for e in DOC_EXTS if low.endswith(e)), "")
    return name[: len(name) - len(ext)] if ext else name


def with_doc_ext(path: str) -> str:
    """The path as it is when it already names a document (an older .prose stays .prose), else
    with .pwf added: what Save As, a new document and a saved copy are written to."""
    return path if is_document(path) else path + DOC_EXT


# The citation carrier (a Word file's citations linked to their papers, read back as citations;
# archive's Word and Google Docs add-ons): its code, labapp references/carrier.py, is not in labapp
# main yet, so it waits. Off, a Word export's citations are plain text and a Word file or Google Doc
# comes back as before. Taken out by reverting the commit that added it, once prose's shared copy
# has references/carrier.py again.
CITATION_CARRIER = False
