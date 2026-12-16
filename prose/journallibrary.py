"""The library of journals people have shared (Layout ▸ Journal ▸ Find a Journal…, My Journals ▸
Browse the Library… and Share…): journal files in one place a lab or everyone can reach, so a
journal is set up once.

Reading, searching, fetching and the cache prose and mosaic share are labapp's
(_labapp/journallibrary.py); this module is prose's side of it:

    find(source, query)     Find a Journal: built-in journals, your own and the library's
    use(source, ident)      a library journal fetched (once; from the shared cache after that) and
                            made one prose lists, under its own id, "From the library"
    listing / add           Browse the Library: its journals, and one copied into your own list
    share                   one of your own offered to the library: a pull request on GitHub when
                            you can't change the library yourself (the public library), else
                            written in (a lab's folder or repository)

The library is named in the settings ("journal_library"):

    github:owner/repository     a GitHub repository, read and written with GitHub's tool gh
    /a/folder or file:///…      a folder (a lab's shared drive, Dropbox, Box)
    https://…/                  a web address holding index.json and the files: read only

Its layout is the same in each: index.json (format 2: id, name, aliases, ISSNs, version, checksum,
Verified/Community, …) and journals/<id>.json. A publisher's LaTeX files are never in it: a journal
that uses them lists their names ("needs"). Older prose wrote journals/<id>.prosejournal and a
format 1 index; both are still read.
"""
from __future__ import annotations

import os
import tempfile
import threading

from . import myjournals
from ._labapp import journallibrary as _lib

DEFAULT = _lib.DEFAULT_SOURCE
LibraryError = _lib.LibraryError
OfflineError = _lib.OfflineError
FROM_LIBRARY = "From the library"   # (the Journal menu's group for journals fetched from the library)


def cache() -> str | None:
    """The cache of fetched journals: the one prose and mosaic share, or "library" in PROSE_HOME
    when that's set (tests)."""
    if os.environ.get("PROSE_HOME"):
        return os.path.join(os.environ["PROSE_HOME"], "library")
    return None   # (labapp's: beside the shared list of your own journals)


def kind_of(source: str) -> str:
    return _lib.kind_of(source)


def describe(source: str) -> str:
    return _lib.describe(source)


def _read(source: str, rel: str) -> tuple[bytes, None]:
    return _lib.read(source, rel), None


def _index(source: str) -> list[dict]:
    return _lib.read_index(source)["journals"]


# Browse the Library ------------------------------------------------------------------------------------

def listing(source: str) -> list[dict]:
    """The library's journals, by name: [{id, name, file, summary, needs, added, version, verified,
    badge, have (it's in your own list already)}]."""
    mine = {e["id"] for e in myjournals.entries()} | {e["name"].lower() for e in myjournals.entries()}
    out = [{"id": j["id"], "name": j["name"], "file": j["file"], "summary": j["summary"], "needs": j["needs"], "added": j["updated"],
            "version": j["version"], "verified": j["verified"], "badge": _lib.BADGE.get(j["verified"], ""),
            "have": j["id"] in mine or j["name"].lower() in mine} for j in _index(source)]
    return sorted(out, key=lambda j: j["name"].lower())


def add(source: str, ident: str) -> dict:
    """A journal from the library into your own list (myjournals.import_'s answer)."""
    item = next((j for j in _index(source) if j["id"] == ident), None)
    if item is None:
        raise LibraryError("That journal isn't in the library any more.")
    try:
        data, _ = _read(source, item["file"])
    except FileNotFoundError:
        raise LibraryError(f"The library lists {item['name']}, but its file isn't there.") from None
    with tempfile.TemporaryDirectory(prefix="prose-library-") as tmp:
        path = os.path.join(tmp, "journal.prosejournal")
        with open(path, "wb") as fh:
            fh.write(data)
        return myjournals.import_(path)


def summary_of(entry: dict) -> str:
    m = myjournals.manuscript_of(entry)
    widths = ", ".join(f"{t['name']} {t['width_mm']:g} mm" for t in entry["types"])
    parts = [f"figures {widths}, up to {entry['depth_mm']:g} mm deep", "US Letter" if m["paper"] == "letter" else "A4",
             f"reference style {m['csl'].get('name') or 'from a file'}"]
    if m["latex"]:
        parts.append(f"LaTeX in the publisher's class {m['latex']['class']}")
    return "; ".join(parts)


# Share… ------------------------------------------------------------------------------------------------

def share(source: str, ident: str, dry_run: bool = False) -> dict:
    """Offer one of your own journals to the library. A GitHub library you can't change yourself
    (the public one) gets a pull request from your own copy of it: {"name", "where",
    "pull_request": its address, "updated"}; a maintainer adds it. Anywhere else you can change
    (a lab's folder or repository) it's written straight in, replacing an earlier one of the same
    id: {"name", "where"}."""
    entry = next((e for e in myjournals.entries() if e["id"] == ident), None)
    if entry is None:
        raise LibraryError("There's no such journal in your list.")
    got = _lib.share(source, myjournals.journal_file(ident), app="prose", dry_run=dry_run, summary=summary_of(entry),
                     checked=["the file passes prose's journal-file check", "a sample was laid out in it in prose"])
    return {**{k: v for k, v in got.items() if k != "name"}, "name": entry["name"]}


# Find a Journal and fetch on first use ------------------------------------------------------------------

def _mine() -> list[dict]:
    out = []
    for e in myjournals.entries():
        try:
            out.append({**myjournals.journal_of(e), "id": myjournals.key_of(e)})
        except (KeyError, ValueError):
            continue
    return out


def find(source: str, query: str, limit: int = 30) -> list[dict]:
    """Find a Journal: [{id, key (prose's key once it's on this computer, else None), name,
    publisher, issn, aliases, badge, verified, where ("built_in", "fetched", "mine", "library"),
    on_this_computer, summary, needs, version}], best match first."""
    from . import journals
    got = _lib.search(query, limit=limit, cache=cache(), source=source, mine=_mine())
    for g in got:
        g["key"] = g["id"] if g["where"] == "mine" or g["id"] in journals.JOURNALS else None
    return got


def use(source: str, ident: str, version: str | None = None) -> dict:
    """A library journal on this computer and listed (fetched the first time, from the shared cache
    after that): {"key", "name", "version", "update": a newer major version, or None}. OfflineError
    when it needs a connection the first time."""
    from . import journals
    ident = _lib.current_id(ident)   # (an id a built-in journal had before: its id now)
    if ident in journals.FILES:
        return {"key": ident, "name": journals.FILES[ident]["name"], "version": journals.FILES[ident].get("version", "1.0.0"), "update": None}
    try:
        j = _lib.fetch(ident, version, source=source, cache=cache())
    except OfflineError:
        raise
    got = _lib.resolve(ident, version, source=source, cache=cache())
    styled = myjournals.library_style(j, folder(ident, got["version"]))
    journals.refresh_user()
    return {"key": ident, "name": j["name"], "version": got["version"], "update": got["update"], "badge": _lib.BADGE.get(got["journal"].get("verified", {}).get("status", ""), ""),
            "notes": [] if styled else [f"{j['name']}'s reference style ({(j.get('references') or {}).get('csl')}) couldn't be fetched, so references "
                                        "follow prose's general style until you're online and choose the journal again."]}


def split_key(key: str) -> tuple[str, str | None]:
    """A library journal's key: "tree_genetics_genomes" (its newest version) or
    "tree_genetics_genomes@1" (the newest of version 1, kept for documents written with it)."""
    ident, _, major = str(key).partition("@")
    return ident, (major or None)


def key_for(ident: str, version: str) -> str:
    """The key prose lists a fetched version under: the id for the newest major version kept, else id@major."""
    newest = _lib.pick(_lib.cached_versions(ident, cache()))
    return ident if not newest or _lib.major(version) >= _lib.major(newest) else f"{ident}@{_lib.major(version)}"


def resolve_document(source: str, key: str, version: str | None, online: bool = True) -> dict:
    """What a document set for a library journal gets as it opens: {"key" (None when it isn't here;
    id@major when it keeps an older major version), "version", "update", "missing": a sentence}."""
    from . import journals
    ident, major = split_key(key)
    ident = _lib.current_id(ident)
    got = _lib.resolve(ident, version or major, source=source, cache=cache(), online=online)
    if got["journal"] is None:
        return {"key": None, "version": None, "update": None, "missing": got["missing"]}
    k = key_for(ident, got["version"])
    if k not in journals.JOURNALS:
        myjournals.library_style(got["journal"], folder(ident, got["version"]), fetch=online)
        journals.refresh_user()
    return {"key": k if k in journals.JOURNALS else None, "version": got["version"], "update": got["update"], "missing": None}


def refresh(source: str, force: bool = False) -> dict:
    """The library's list read again (at most once a day unless forced); newer versions of journals
    already fetched come with it."""
    return _lib.refresh(source, cache(), force=force)


def refresh_in_background(source: str) -> threading.Thread:
    t = threading.Thread(target=lambda: _quiet(refresh, source), name="journal-library", daemon=True)
    t.start()
    return t


def _quiet(fn, *args):
    try:
        return fn(*args)
    except Exception as exc:   # noqa: BLE001 (a background read never stops prose)
        print(f"The journal library couldn't be read: {exc!r}")
        return None


# The journals fetched, as prose lists them ---------------------------------------------------------------

def folder(ident: str, version: str) -> str:
    """prose's own folder for a fetched journal (its reference style and LaTeX wrapper)."""
    return os.path.join(myjournals.settings(), "library-journals", f"{ident}@{version}")


def fetched_house() -> dict:
    """{key: a house template's settings} for each journal fetched from the library, listed under
    "From the library" with its badge: the newest version under its id, and the newest of each older
    major version a document still uses under id@major. Built-in journals' ids are left to the
    built-in tables."""
    from . import journals
    out = {}
    for ident, versions in _lib.cached_versions_all(cache()).items():
        if _lib.current_id(ident) in journals.FILES:   # (one cached under a built-in journal's old id too)
            continue
        newest = _lib.pick(versions)
        for major in sorted({_lib.major(v) for v in versions}):
            v = _lib.pick(versions, major)
            key = ident if v == newest else f"{ident}@{major}"
            try:
                j = _lib.load_cached(ident, v, cache())
                spec = myjournals.library_spec(j, folder(ident, v))
                if key != ident:
                    spec["name"] = f"{j['name']} (version {major})"
                out[key] = spec
            except Exception as exc:   # noqa: BLE001 (one that can't be set up is left out, and said)
                print(f"{ident} {v} from the library couldn't be set up: {exc!r}")
    return out
