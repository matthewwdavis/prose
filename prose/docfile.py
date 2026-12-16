"""The prose document file (.pwf, "prose writing file"; .prose before 16 Nov 2026, which opens and
saves as itself): one zip holding the document as plain, readable files.

    document.md        the text, as pandoc Markdown (tracked changes and comment anchors included),
                       for reading and for edits outside prose
    document.json      the same, exactly (pandoc JSON): what prose opens, unless document.md was
                       edited since prose saved it
    review.json        comment threads: who said what, replies, resolved
    references.json    the references the document cites (CSL JSON), so it opens complete anywhere
    settings.json      journal template, submission version, file format
    assets/            figures, named by content (sha256.ext)

Saved to a temporary file beside it first, written through to the disk, then moved into place, so
a crash never leaves half a document; the file keeps its permissions and, on a Mac, its Finder tags
(on Linux, its extended attributes), as a save in place would.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import uuid
import zipfile

from .constants import FORMAT_VERSION


class DocumentError(Exception):
    pass


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _keep_attributes(old: str, new: str) -> None:
    """The old file's permissions and extended attributes (a Mac's Finder tags, where it was
    downloaded from) given to the new one that replaces it."""
    try:
        os.chmod(new, os.stat(old).st_mode & 0o7777)
    except OSError:
        return   # (no old file: the new one has a new file's permissions)
    try:
        if sys.platform == "darwin":
            import ctypes
            lib = ctypes.CDLL("/usr/lib/libSystem.B.dylib", use_errno=True)
            lib.copyfile.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_void_p, ctypes.c_uint32]
            COPYFILE_ACL, COPYFILE_XATTR = 1 << 0, 1 << 2
            lib.copyfile(os.fsencode(old), os.fsencode(new), None, COPYFILE_ACL | COPYFILE_XATTR)
        elif hasattr(os, "listxattr"):
            for name in os.listxattr(old):
                try:
                    os.setxattr(new, name, os.getxattr(old, name))
                except OSError:
                    pass
    except (OSError, AttributeError):
        pass


def save(path: str, markdown: str, review: dict, references: list, settings: dict, assets_dir: str,
         used_assets: list[str], pandoc: dict | None = None) -> None:
    """Write a document; only the figures it still uses go in."""
    settings = {**settings, "format": FORMAT_VERSION, "markdown_sha256": _sha(markdown)}
    path = os.path.realpath(path)   # (an alias, a symbolic link, keeps pointing at the document)
    folder = os.path.dirname(path) or "."
    # (made as any new file is, so it has the usual permissions: mkstemp's are the owner's only)
    tmp = os.path.join(folder, f".prose-{uuid.uuid4().hex[:12]}.tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0), 0o666)
    try:
        with os.fdopen(fd, "wb") as fh, zipfile.ZipFile(fh, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("document.md", markdown)
            if pandoc is not None:
                z.writestr("document.json", json.dumps(pandoc, ensure_ascii=False))
            z.writestr("review.json", json.dumps(review, indent=1, ensure_ascii=False))
            z.writestr("references.json", json.dumps(references, indent=1, ensure_ascii=False))
            z.writestr("settings.json", json.dumps(settings, indent=1))
            for name in sorted(set(used_assets)):
                src = os.path.join(assets_dir, name)
                if name and os.path.isfile(src):
                    # Figures are already compressed (PDF, PNG): stored as they are
                    z.write(src, f"assets/{name}", compress_type=zipfile.ZIP_STORED)
            z.close()
            fh.flush()
            os.fsync(fh.fileno())
        _keep_attributes(path, tmp)
        os.replace(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.remove(tmp)
        raise


def read_id(path: str) -> str | None:
    """A document file's id (its settings.json's), without reading the rest; None if it has none."""
    try:
        with zipfile.ZipFile(path) as z:
            return json.loads(z.read("settings.json")).get("id")
    except (OSError, KeyError, ValueError, zipfile.BadZipFile):
        return None


def load(path: str, assets_dir: str | None) -> dict:
    """Read a document; its figures are copied into assets_dir (None: left in the file).
    {"markdown", "review", "references", "settings"}."""
    try:
        z = zipfile.ZipFile(path)
    except (zipfile.BadZipFile, OSError) as exc:
        raise DocumentError(f"“{os.path.basename(path)}” isn't a prose document, or it's damaged.") from exc
    with z:
        names = set(z.namelist())
        if "document.md" not in names:
            raise DocumentError(f"“{os.path.basename(path)}” has no document text in it.")
        read_json = lambda n, default: json.loads(z.read(n)) if n in names else default   # noqa: E731
        settings = read_json("settings.json", {})
        if settings.get("format", 1) > FORMAT_VERSION:
            raise DocumentError("This document was saved by a newer version of prose. Update prose to open it.")
        # (a journal id the document was saved with that has changed since: its new one, so it opens
        # in the same journal and is saved with the new id: journals.current_settings)
        from .journals import current_settings
        settings = current_settings(settings)
        if assets_dir:
            os.makedirs(assets_dir, exist_ok=True)
        for n in (names if assets_dir else ()):
            if n.startswith("assets/") and not n.endswith("/"):
                base = os.path.basename(n)
                dst = os.path.join(assets_dir, base)
                if not os.path.exists(dst):
                    with z.open(n) as src, open(dst, "wb") as out:
                        out.write(src.read())
        markdown = z.read("document.md").decode("utf-8")
        exact = None
        if "document.json" in names and settings.get("markdown_sha256") == _sha(markdown):
            try:
                exact = json.loads(z.read("document.json"))
            except ValueError:
                exact = None
        return {
            "markdown": markdown,
            "pandoc": exact,
            "review": read_json("review.json", {"comments": {}}),
            "references": read_json("references.json", []),
            "settings": settings,
        }
