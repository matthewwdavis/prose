"""The prose document file (.pwf, "prose writing file"; .prose before 16 Nov 2026, which opens and
saves as itself): one zip holding the document as plain, readable files.

    document.md        the text, as pandoc Markdown (tracked changes and comment anchors included),
                       for reading and for edits outside prose
    document.json      the same, exactly (pandoc JSON): what prose opens, unless document.md was
                       edited since prose saved it
    review.json        comment threads: who said what, replies, resolved
    references.json    the references the document cites (CSL JSON), so it opens complete anywhere
    settings.json      journal template, submission version, file format; "saved": which version of the file
                       this is, for co-authors who save the same one (shared.py)
    assets/            figures, named by content (sha256.ext)
    journals/          the journal files of its journals that not every copy of prose has
                       (<id>@<version>.json, about 25 KB; journallibrary.py's for_document): it opens
                       in its own journal on a computer that has never fetched it, with no connection

Saved to a temporary file beside it first, written through to the disk, then moved into place, so
a crash never leaves half a document; the file keeps its permissions and, on a Mac, its Finder tags
(on Linux, its extended attributes), as a save in place would.

A reference's record of how a DOI an app found came (labapp doifound, "_archive_doi_found") is saved
as a file carries it (doifound.outside: a confirmation as "confirmed": true, never who or when) and
read as an import reads it (doifound.imported): a confirmation in a file, this person's or a
co-author's, confirms nothing; only the person's own library's does (archivelink.found_records). A hold
a check of the paper's PDF or the publisher's page found (labapp evidencehold, "_archive_evidence_held")
is saved and read the same way: it only holds, so it is kept as it is, and one that can't be read is one
hold (it might have been one).
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import time
import uuid
import zipfile

from .constants import FORMAT_VERSION


class DocumentError(Exception):
    pass


class Changed(Exception):
    """The file changed since it was looked at, so it wasn't written over."""


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _found(references, how, key=None) -> list:
    """The references with each record of how a found DOI came as a file holds it (how: labapp
    doifound.outside to save, doifound.imported to read); the rest as they are. key: the private key
    `how` reads (doifound's by default; evidencehold's for a hold)."""
    from ._labapp.references import doifound
    if not isinstance(references, list):
        return references
    key = key or doifound.DOI_FOUND
    return [how(r) if isinstance(r, dict) and key in r else r for r in references]


def saved_references(references) -> list:
    """The references as a document file keeps them (a found DOI's confirmation never says who or when;
    a hold from the PDF or the page as it is, only its own keys: labapp evidencehold.outside)."""
    from ._labapp.references import doifound, evidencehold
    return _found(_found(references, doifound.outside), evidencehold.outside, evidencehold.KEY)


def read_references(references) -> list:
    """The references as a document file gives them (a confirmation in a file confirms nothing here; a
    hold from the PDF or the page kept, one that can't be read held as one: labapp evidencehold.imported)."""
    from ._labapp.references import doifound, evidencehold
    return _found(_found(references, doifound.imported), evidencehold.imported, evidencehold.KEY)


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
         used_assets: list[str], pandoc: dict | None = None, saved: dict | None = None, check=None, nameless: str | None = None) -> dict:
    """Write a document; only the figures it still uses go in. saved: which version of the file this is
    (shared.py). check(): called straight before the new file goes in place of the old; when it raises
    (Changed: a co-author's save came in meanwhile), the file there is left as it is. {"stamp", "mark",
    "saved"}: the file just written, as shared.py tells one version of it from another; one with nothing
    changed in it goes on being the version it was (nameless: yours, whose name, is taken off it)."""
    from . import shared
    from ._labapp import kept
    from .datalinks import stamp
    settings = {**{k: v for k, v in settings.items() if k != "saved"}, "format": FORMAT_VERSION, "markdown_sha256": _sha(markdown),
                **({"saved": saved} if saved else {})}
    if settings.get("journalWanted"):   # (one not on this computer, shown as General until it is: still the document's)
        settings["journal"] = settings.pop("journalWanted")
    path = os.path.realpath(path)   # (an alias, a symbolic link, keeps pointing at the document)
    carried = _journals_along(path, settings)
    folder = os.path.dirname(path) or "."
    made = []

    def write() -> tuple[str, str]:
        tmp = os.path.join(folder, f".prose-{uuid.uuid4().hex[:12]}.tmp")
        made.append(tmp)
        # (made as any new file is, so it has the usual permissions: mkstemp's are the owner's only)
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0), 0o666)
        with os.fdopen(fd, "wb") as fh, zipfile.ZipFile(fh, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("document.md", markdown)
            if pandoc is not None:
                z.writestr("document.json", json.dumps(pandoc, ensure_ascii=False))
            z.writestr("review.json", json.dumps(review, indent=1, ensure_ascii=False))
            z.writestr("references.json", json.dumps(saved_references(references), indent=1, ensure_ascii=False))
            z.writestr("settings.json", json.dumps(settings, indent=1))
            for name, data in sorted(carried.items()):
                z.writestr(name, data)
            for name in sorted(set(used_assets)):
                src = os.path.join(assets_dir, name)
                if name and os.path.isfile(src):
                    # Figures are already compressed (PDF, PNG): stored as they are
                    z.write(src, f"assets/{name}", compress_type=zipfile.ZIP_STORED)
            z.close()
            fh.flush()
            os.fsync(fh.fileno())
        with zipfile.ZipFile(tmp) as z:
            return tmp, shared.mark_of(z)
    try:
        tmp, mark = write()
        was = shared.same_version(path, mark) if saved else None
        if was:   # (nothing changed: the same version still, so the same file)
            if nameless and was.get("by") == nameless:
                was.pop("by")
            settings["saved"] = saved = was
            tmp, mark = write()
        _keep_attributes(path, tmp)
        wrote = {"stamp": stamp(tmp), "mark": mark, "saved": saved}
        _put(tmp, path, check)
        return wrote
    finally:
        for tmp in made:
            if os.path.exists(tmp):
                kept.discard(tmp, wait=0.5)   # (Windows: a scanner may have it open for a moment)


def _put(tmp: str, path: str, check=None, wait: float = 2.0) -> None:
    """The new file in the old one's place, the old one looked at (check) straight before each try:
    Windows refuses while a sync service, a virus scanner or the search indexer has the file open."""
    from ._labapp import kept
    until = time.monotonic() + wait
    while True:
        if check is not None:
            check()
        try:
            os.replace(tmp, path)
            return
        except PermissionError as exc:
            if not kept._held(exc) or time.monotonic() > until:
                raise
            time.sleep(0.02)


JOURNAL_BYTES = 512 * 1024   # (the most read of one journal file or reference style in a document)


def _journals_along(path: str, settings: dict) -> dict[str, bytes]:
    """The journal files a document takes with it; those of a journal this computer can't use stay as the
    file being saved over has them. Never in the way of a save."""
    try:
        from . import journallibrary
        out = journallibrary.for_document(settings)
        have = {n.split("@")[0] for n in out}
        missing = [f"{journallibrary.FOLDER}{journallibrary.split_key(k)[0]}" for k in journallibrary.document_keys(settings)]
        missing = [n for n in missing if n not in have]
        if missing and os.path.isfile(path):
            with zipfile.ZipFile(path) as z:
                out.update({n: d for n, d in _journal_files(z).items() if n.split("@")[0] in missing})
        return out
    except Exception as exc:   # noqa: BLE001
        print(f"The document's journal couldn't be put in its file: {exc!r}")
        return {}


def _journal_files(z: zipfile.ZipFile) -> dict[str, bytes]:
    from .journallibrary import FOLDER, MOST
    infos = [i for i in z.infolist() if i.filename.startswith(FOLDER) and i.filename.endswith((".json", ".csl")) and i.file_size <= JOURNAL_BYTES]
    return {i.filename: z.read(i) for i in infos[:2 * MOST]}


def read_id(path: str) -> str | None:
    """A document file's id (its settings.json's), without reading the rest; None if it has none."""
    try:
        with zipfile.ZipFile(path) as z:
            return json.loads(z.read("settings.json")).get("id")
    except (OSError, KeyError, ValueError, zipfile.BadZipFile):
        return None


def load(path: str, assets_dir: str | None) -> dict:
    """Read a document; its figures are copied into assets_dir (None: left in the file).
    {"markdown", "review", "references", "settings", "journals": the ids of the journals it brought
    that this computer didn't have, "saved": which version of the file it is (shared.py), "mark"}."""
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
        from . import shared
        saved, mark = shared.clean_saved(settings.pop("saved", None)), shared.mark_of(z)
        if settings.get("format", 1) > FORMAT_VERSION:
            raise DocumentError("This document was saved by a newer version of prose. Update prose to open it.")
        # (a journal id the document was saved with that has changed since: its new one, so it opens
        # in the same journal and is saved with the new id: journals.current_settings)
        from .journals import current_settings
        settings = current_settings(settings)
        # (its journal, for a computer that doesn't have it: from_document)
        brought: list = []
        try:
            from . import journallibrary
            files = _journal_files(z)
            brought = journallibrary.from_document(files) if files else []
        except Exception as exc:   # noqa: BLE001 (the document opens all the same)
            print(f"The journal in the document couldn't be used: {exc!r}")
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
            "references": read_references(read_json("references.json", [])),
            "settings": settings,
            "journals": brought,
            "saved": saved,
            "mark": mark,
        }
