"""archive, the suite's reference manager, as prose's first citation source, and documents passed
between people (the build plan's sections 4.5 and 4.7). Everything here reads and writes archive's
libraries through labapp.references, so it works with archive closed (and alongside it: every write
is under the library's lock, and is one checkpoint archive's History and Undo show).

Citing
  Insert Citation searches the person's archive libraries first (Settings ▸ Citation Sources:
  "Search my archive libraries"), then Zotero, Paperpile and .bib files as before. Each result says
  which library it is from. A cited reference is copied into the document as always, now with where
  it came from: {"id": <its key>, ...CSL..., "_archive": {"library", "id"}, "_cited_by": <name>}.

A manuscript and a folder
  A document can be tied to an archive folder (its setting archiveFolder: {"library", "folder"});
  what it cites is put in that folder (added to that library first when it isn't in it). A reader
  without that library has a tie of their own (prose's setting archive_ties, by the document's id):
  the folder "From <document name>" made the first time the document brings them references.

Opening a document someone else changed (4.7)
  Each reference the document carries is looked for in the reader's libraries (match.find: archive
  id, DOI, PMID / PMCID / arXiv id, title + year + first author). Found: the document's key becomes
  one of that reference's keys (an alias), so it resolves in archive too; when the details differ,
  the References pane says so (Use Mine / Use Theirs / Update My Library). Nearly the same title: shown
  to confirm. Not found: added to the tied folder, with a notice and Undo (Settings: "Add them
  myself" asks first instead). The document itself isn't changed by opening it (but for the note of
  how a found DOI came: below).

Combine merges two copies' references by paper (labapp.references.documents.merge_entries): the same
paper under another key is cited by this document's key; two papers under one key: the incoming one
is renamed key-2, and the report says so.

A DOI an app found (labapp doifound: by the paper's title, or from another identifier's record; merge
check M2 of 22 Dec 2026)
  The record of how it came ("_archive_doi_found") goes with the reference everywhere: cited from a
  library (carried, archive's earlier health.doi_found read too), Add to Library, Update My Library,
  Combine, a .bib, Export References, Word's carrier. Until a person confirms the DOI is the paper's,
  the reference can't be verified, and no mark goes into a library for it. prose doesn't confirm one
  itself: a confirmation counts only where the person's own library keeps it (archive's confirm), so
  found_records gives each reference the record that library holds for the same reference (the one
  it is linked to, else the same paper by its own title, year and first author; one holding that DOI
  unconfirmed can only block), and reads any other confirmation (a document's, a co-author's, a
  file's) as made elsewhere: "confirmed": true, which confirms nothing (doifound.imported). That
  changes only this note on the reference, never what prints. A preprint whose DOI is such a DOI has
  no published version offered, swapped in or added (labapp preprints.held: _published_of).

A hold a check of the paper's PDF or the publisher's page found (labapp evidencehold, audit rules 11:
"_archive_evidence_held")
  It goes with the reference as the found DOI's record does, and is only ever joined, never dropped for
  the other side's: cited from a library (the library's details carry it), Add Them, Add to Library and
  found_add (documents.for_library), Use Mine (the library's copy, with this document's own holds
  joined), Update My Library (the library's own holds kept, the document's joined), Combine and a
  co-author's save (held_joined: their copy's holds joined into ours), the duplicates merge, and
  held_records, which joins into each document copy the holds its library reference carries that nobody
  set aside here (asked with found_records, before Check References and every export check). prose has
  no PDFs and asks no publisher's page, so it never clears a hold by itself: archive settles it, or a
  person sets the finding aside in Check References.

Add Them never adds a second copy of a paper the library has (add_missing's guard): a document's
reference nearly matching one of the library's (match "close"), or cited by a key a reference of the
library already has, is offered as that match instead (Same Paper / Different Paper in the References
pane, and in Use Mine for All), and only Different Paper adds it as a new reference.

Preprints that have since been published (labapp.references.preprints)
  A document's citations are never changed by themselves. A cited preprint whose published paper
  the reader's library knows (folded into the paper, linked to it, or a published version archive
  found and kept) is listed by published(): the editor's notice ("2 preprints you cite have been
  published"), with Replace and Not Now (remembered per document and preprint: archive_not_now).
  Replace (replace()) folds the preprint into its paper in the library first where it isn't yet
  (the paper looked up by its DOI when it is known only as a finding), one checkpoint, and gives
  the editor the paper's entry; the editor swaps the citations (one Undo, tracked when Track
  Changes is on). A folded preprint's key keeps the preprint's own details (the document's copy,
  and "Use Mine" gives the preprint's kept details, not the paper's).
  Citing anew (cite_rule(): Insert Citation, a dropped or pasted citation, a document's reference
  cited again): the published paper in the preprint's place, unless Settings ▸ Citation Sources
  "Cite the published paper when a preprint has one" (archive_cite_published) is off. archive's own
  Cite in prose arrives as archive chose it (its own switch).
"""
from __future__ import annotations

import copy
import hashlib
import json
import os
import re
import threading
import time
import uuid

from ._labapp import applink
from ._labapp.references import documents, doifound, evidencehold, locate, lookup, match, preprintrule, preprints
from ._labapp.references import ids as idmod
from ._labapp.references import format as rfmt
from ._labapp.references.index import Index
from ._labapp.references.store import Library, LibraryError
from .constants import CACHE_DIR

_AT_KEY = re.compile(r"@([A-Za-z0-9_](?:[\w:.\-/]*\w)?)")   # (a key as a citation shows it: @Lee2020-ab)
REFRESH_EVERY = 3.0   # seconds between looks at whether a library changed (an index brought up to date)

# Looking a published paper up by its DOI (only when archive found it but it isn't in the library
# yet): the services archive's reference health uses, asked only for that DOI. Recorded answers
# stand in for the network in tests and the self-test: LOOKUP_STANDIN ({url: answer}), or the JSON
# file PROSE_LOOKUP_STANDIN names; with PROSE_SMOKE (the self-test) nothing reaches the network.
LOOKUP_STANDIN: dict | None = None
_http: lookup.Http | None = None


def _recorded(url: str):
    if LOOKUP_STANDIN is not None and url in LOOKUP_STANDIN:
        return LOOKUP_STANDIN[url]
    path = os.environ.get("PROSE_LOOKUP_STANDIN")
    if path and os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            got = json.load(fh).get(url)
        if got is not None:
            return got
    if url.startswith(f"{lookup.EUROPEPMC}/search?"):
        # (the citation audit's second index (labapp audit rules 8): Europe PMC's answer to a search by a
        # DOI the stand-ins hold a Crossref record of agrees with that record (secondindex.standin_answer))
        import urllib.parse
        from ._labapp.references import ids as idmod
        from ._labapp.references import secondindex

        def message(doi):
            for asked in (f"{lookup.CROSSREF}/works/{urllib.parse.quote(idmod.request_doi(doi), safe='/:;()')}", f"{lookup.CROSSREF}/works/{doi}"):
                got = _recorded(asked)
                body = got.get("json") if isinstance(got, dict) else None
                if isinstance(body, dict) and isinstance(body.get("message"), dict):
                    return body["message"]
            return None
        answer = secondindex.standin_answer(url, message)
        if answer is not None:
            return {"json": answer}
    return None


def http() -> lookup.Http:
    """The Http a paper's lookup goes through: it names prose and its version, nothing else."""
    global _http
    from . import __version__
    if LOOKUP_STANDIN is not None or os.environ.get("PROSE_LOOKUP_STANDIN") or os.environ.get("PROSE_SMOKE"):
        return lookup.Http(f"prose/{__version__} (writing app)", standin=_recorded)
    if _http is None:
        _http = lookup.Http(f"prose/{__version__} (writing app)")
    return _http


def _plain_name(name: str) -> str:
    return (name or "").strip() or "this document"


def legacy(ref: dict | None):
    """Where archive's earlier versions kept how a reference's DOI came (health.doi_found), read with
    the reference's details by every doifound reader (archive moves it into the details itself)."""
    return ((ref or {}).get("health") or {}).get("doi_found")


def rename_cites(pandoc, renames: dict):
    """A document's citations of some keys changed to others ({old: new}), in pandoc JSON: each
    Cite's keys and the words it shows ("[@old]")."""
    if not renames:
        return pandoc

    def walk(x):
        if isinstance(x, dict):
            if x.get("t") == "Cite" and isinstance(x.get("c"), list) and len(x["c"]) == 2:
                for c in x["c"][0] or []:
                    if isinstance(c, dict) and c.get("citationId") in renames:
                        c["citationId"] = renames[c["citationId"]]
                for s in x["c"][1] or []:
                    if isinstance(s, dict) and s.get("t") == "Str" and isinstance(s.get("c"), str):
                        s["c"] = _AT_KEY.sub(lambda m: "@" + renames.get(m.group(1), m.group(1)), s["c"])
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
    walk(pandoc)
    return pandoc


def shared_ready() -> bool:
    """Whether archive's shared libraries can be made from here (the shared copy has
    references.sharing): until then References ▸ Shared Library for This Paper isn't offered."""
    import importlib.util
    try:
        return importlib.util.find_spec(f"{__package__}._labapp.references.sharing") is not None
    except (ImportError, ValueError):
        return False


def make_shared_library(name: str, members: list | None = None) -> dict:
    """A shared archive library for a manuscript (4.7 rule 9). Making one is archive's sync part
    (labapp.references.sharing.create_shared_library, when it's there); until then this says so.
    {"library": {"id", "name"}} or {"available": False, "message"}."""
    try:
        from ._labapp.references import sharing   # noqa: F401 (the sync agent's: not built yet)
        create = getattr(sharing, "create_shared_library")
    except (ImportError, AttributeError):
        return {"available": False,
                "message": "Shared libraries aren't ready in archive yet. When they are, prose will make one for "
                           "this paper here, and everything any author cites will go into it."}
    entry = create(name=name, members=list(members or []))
    return {"library": {"id": entry["id"], "name": entry.get("name") or name}}


class Archive:
    def __init__(self, prefs_get, prefs_set=None):
        self.prefs_get = prefs_get
        self.prefs_set = prefs_set or (lambda changes: None)
        self.lock = threading.RLock()
        self._libs: dict[str, Library] = {}
        self._index: dict[str, list] = {}       # library id -> [Index, when last refreshed, path]
        self._undo: dict[str, dict] = {}        # token -> {"library", "checkpoint", "message"}

    # The libraries ------------------------------------------------------------------------------

    def enabled(self) -> bool:
        return self.prefs_get().get("archive_source", True) is not False

    def present(self) -> bool:
        """Whether archive has a library on this computer. Without one (archive not installed, the
        usual case) prose shows nothing of archive: no menu items, buttons or settings, no notices."""
        return bool(self.entries())

    def auto_add(self) -> bool:
        """Settings ▸ Citation Sources: add a document's papers you don't have without asking first (off
        by default since 21 Dec 2026: a notice asks, with Add Them)."""
        return self.prefs_get().get("archive_add_auto", False) is True

    @staticmethod
    def in_trash(lib, entry: dict, seen: dict | None = None):
        """The reference in the library's Trash that is this entry's paper, or None (a close title alone
        isn't enough). seen: a dict kept over one look at a document's references, so each library's
        Trash is read once however many references it is asked about (a 300-reference document opened
        read it 300 times)."""
        if seen is not None and lib.id in seen:
            m = seen[lib.id]
        else:
            gone = [{**r, "deleted": None} for r in lib.refs(deleted=True)]
            m = match.Matcher(gone, lib.id) if gone else None
            if seen is not None:
                seen[lib.id] = m
        if m is None:
            return None
        ref, how = m.find(documents.for_library(entry))
        return ref if ref is not None and how != "close" else None

    def cite_published(self) -> bool:
        """Settings ▸ Citation Sources: "Cite the published paper when a preprint has one" (on by default)."""
        return self.prefs_get().get("archive_cite_published", True) is not False

    def published_notice(self) -> bool:
        """Settings ▸ Citation Sources: "Tell me when a preprint this document cites has been published"."""
        return self.prefs_get().get("archive_published_notice", True) is not False

    def user(self) -> str:
        return (self.prefs_get().get("user_name") or "").strip()

    def entries(self) -> list[dict]:
        """The person's libraries (archive's libraries.json): those whose folder is on this computer."""
        try:
            return locate.libraries()
        except (OSError, ValueError):
            return []

    def library(self, lib_id: str) -> Library | None:
        e = next((x for x in self.entries() if x["id"] == lib_id), None)
        if e is None:
            return None
        with self.lock:
            lib = self._libs.get(e["path"])
            if lib is None:
                try:
                    lib = self._libs[e["path"]] = Library(e["path"])
                except LibraryError:
                    return None
            return lib

    def libraries(self) -> list[tuple[dict, Library]]:
        out = []
        for e in self.entries():
            lib = self.library(e["id"])
            if lib is not None:
                out.append((e, lib))
        return out

    def name_of(self, lib_id: str) -> str:
        e = next((x for x in self.entries() if x["id"] == lib_id), None)
        if e and e.get("name"):
            return e["name"]
        lib = self.library(lib_id)
        return lib.name if lib is not None else "a library"

    def index(self, lib: Library) -> Index:
        """prose's own index of a library (in prose's cache, so archive's isn't touched), brought up to
        date at most every few seconds."""
        with self.lock:
            got = self._index.get(lib.id)
            if got is None:
                path = os.path.join(CACHE_DIR, "archive-index", f"{lib.id}.sqlite")
                os.makedirs(os.path.dirname(path), exist_ok=True)
                got = self._index[lib.id] = [Index(lib, path), 0.0]
            if time.monotonic() - got[1] > REFRESH_EVERY:
                got[0].refresh()
                got[1] = time.monotonic()
            return got[0]

    def _changed(self, lib: Library) -> None:
        """A library changed by prose: its index looks again at the next search."""
        with self.lock:
            if lib.id in self._index:
                self._index[lib.id][1] = 0.0

    def status(self) -> dict:
        libs = []
        for e, lib in self.libraries():
            try:
                n = self.index(lib).count()
            except Exception:   # noqa: BLE001 (a library being written: counted next time)
                n = None
            libs.append({"id": lib.id, "name": e.get("name") or lib.name, "kind": e.get("kind") or "personal", "count": n})
        return {"enabled": self.enabled(), "autoAdd": self.auto_add(), "libraries": libs,
                "default": self.prefs_get().get("archive_library") or None}

    # Citing -------------------------------------------------------------------------------------------

    def entry(self, lib: Library, ref: dict) -> dict:
        """What a document carries of a reference cited from a library (how its DOI came with it, from
        either place archive keeps that: doifound). A paper that reached that library only through a
        preprint whose found DOI nobody confirmed carries that record ({"by": "preprint"}: labapp
        preprints.with_held), so the document blocks it as a found DOI (cross-app re-check 2, M1)."""
        return documents.carried(preprints.with_held(lib, ref), lib.id, by=self.user() or None, legacy=legacy(ref))

    def summary(self, lib: Library, ref: dict, name: str | None = None) -> dict:
        from .citations import summary
        out = summary(self.entry(lib, ref), name or self.name_of(lib.id))
        out["archive"] = {"library": lib.id, "id": ref["id"], "libraryName": name or self.name_of(lib.id)}
        return out

    def search(self, q: str, limit: int = 40) -> list[dict]:
        """The references in the person's libraries that match (citations.parse_query's words, found
        through each library's index, ranked as the other sources' are: citations.match_score)."""
        from .citations import match_score, parse_query
        if not self.enabled():
            return []
        query = parse_query(q)
        if not query:
            return []
        scored = []
        for e, lib in self.libraries():
            name = e.get("name") or lib.name
            if query["doi"]:
                ref, how = match.find(lib, {"DOI": query["doi"]})
                if ref is not None:
                    scored.append((50, len(scored), self.summary(lib, ref, name)))
                continue
            try:
                rows = self.index(lib).search(" ".join(query["words"]), limit=200)
            except Exception as exc:   # noqa: BLE001 (an index being made again: the next search)
                print(f"archive search in {name} failed: {exc}", flush=True)
                continue
            for row in rows:
                ref = lib.get(row["id"])
                if ref is None or ref.get("deleted"):
                    continue
                s = self.summary(lib, ref, name)
                scored.append((match_score(query, s["csl"]) or 1, len(scored), s))
        scored.sort(key=lambda x: (-x[0], x[1]))
        return self._with_published([s for _, _, s in scored])[:limit]

    def folded_summary(self, lib: Library, paper: dict, p: dict, name: str | None = None) -> dict:
        """A preprint folded into `paper`, as the picker lists it under the paper: cited by its own key,
        with its own kept details (and its old id, as a document citing it before the fold has it)."""
        from .citations import summary
        entry = documents.carried({"key": p["key"], "id": p["id"], "csl": p.get("csl") or {}}, lib.id, by=self.user() or None)
        name = name or self.name_of(lib.id)
        out = summary(entry, name)
        out["archive"] = {"library": lib.id, "id": p["id"], "libraryName": name, "foldedInto": paper["id"]}
        out.update(preprint=True, server=preprints.server(p.get("csl") or {}))
        return out

    def _with_published(self, items: list[dict]) -> list[dict]:
        """The picker's list with the citing rule: a preprint whose published paper is in the library
        is listed as the paper (Settings: "Cite the published paper when a preprint has one"), the
        preprint under it marked "preprint" ("preprints": [...], cited as it is when picked there); a
        paper's folded preprints are listed under it too; a preprint whose paper archive found but
        hasn't added says so ("published": {"journal", "year"}: picking it cites the paper)."""
        prefer = self.cite_published()
        out, at = [], {}   # (at: (library, paper id) -> its item in out)
        for s in items:
            a = s.get("archive") or {}
            lib = self.library(a.get("library")) if a.get("library") else None
            ref = lib.get(a.get("id")) if lib is not None else None
            if ref is None:
                out.append(s)
                continue
            name = a.get("libraryName")
            got = preprints.to_cite(lib, ref, prefer=prefer)
            paper = got["ref"]
            if got["swapped"]:
                pre = {**s, "preprint": True, "server": preprints.server(ref.get("csl") or {})}
                item = at.get((lib.id, paper["id"]))
                if item is None:
                    item = self.summary(lib, paper, name)
                    out.append(item)
                    at[(lib.id, paper["id"])] = item
                item.setdefault("inPlaceOf", s["key"])   # (cited, it says so: the citing rule's notice)
                item.setdefault("preprints", [])
                if not any(x["key"] == pre["key"] for x in item["preprints"]):
                    item["preprints"].append(pre)
            else:
                item = at.get((lib.id, ref["id"]))
                if item is None:
                    item = s
                    out.append(item)
                    at[(lib.id, ref["id"])] = item
                if got["finding"]:
                    f = got["finding"]
                    item["published"] = {"journal": f.get("journal") or "", "year": (f.get("date") or "")[:4], "doi": f["doi"]}
                elif not prefer and preprints.published_paper(lib, ref) is not None and preprints.held(ref) is None:
                    pc = preprints.published_paper(lib, ref).get("csl") or {}
                    item["published"] = {"journal": rfmt.plain(pc.get("container-title")), "year": str(rfmt.year_of(pc) or ""), "linked": True}
            for p in preprints.folded(paper):
                item.setdefault("preprints", [])
                if not any(x["key"] == p["key"] for x in item["preprints"]):
                    item["preprints"].append(self.folded_summary(lib, paper, p, name))
        return out

    def entries_for(self, keys=(), urls=()) -> dict:
        """References for citations dropped or pasted: archive://ref/ links, else keys ([@key]) found
        by key or alias in the libraries. {"entries": [...], "missing": [keys or links]}."""
        found, missing = [], []
        for url in urls or []:
            got = applink.parse_ref_url(url)
            lib = self.library(got[0]) if got else None
            ref = lib.get(got[1]) if lib is not None else None
            if ref is None or ref.get("deleted"):
                missing.append(url)
            else:
                found.append(self.summary(lib, ref))
        libs = self.libraries()
        for key in keys or []:
            hit = None
            for _e, lib in libs:
                ref = lib.by_key(key)
                if ref is not None and not ref.get("deleted"):
                    p = preprints.folded_entry(ref, key) if key != ref.get("key") else None
                    # (a folded preprint's key: the preprint, with its own kept details; the citing
                    # rule, cite_rule, then puts the paper in its place unless that's switched off)
                    hit = self.folded_summary(lib, ref, p) if p is not None else self.summary(lib, ref)
                    hit["csl"]["id"] = hit["key"] = key   # (cited by the key it was dropped with)
                    break
            (found.append(hit) if hit else missing.append(key))
        return {"entries": found, "missing": missing}

    # A document and its folder ------------------------------------------------------------------------

    def folders(self) -> list[dict]:
        """Every library with its folders, for choosing one to tie a document to."""
        out = []
        for e, lib in self.libraries():
            out.append({"id": lib.id, "name": e.get("name") or lib.name, "kind": e.get("kind") or "personal",
                        "folders": [{"id": f["id"], "name": f["name"], "parent": f.get("parent")} for f in lib.folders()]})
        return out

    def new_folder(self, lib_id: str, name: str, parent: str | None = None) -> dict:
        lib = self.library(lib_id)
        if lib is None:
            raise LibraryError("That library isn't on this computer")
        with lib.lock():
            folder = lib.add_folder(name, parent)
            lib.checkpoint(f"Made the folder {folder['name']}", by=self.user())
        return folder

    def tie(self, settings: dict) -> dict | None:
        """The folder this document's references go in, for this person: its archiveFolder when the
        library is theirs, else the one prose made for them (archive_ties). {"library", "folder"} or None."""
        tied = (settings or {}).get("archiveFolder")
        if isinstance(tied, dict) and tied.get("library") and self.library(tied["library"]) is not None:
            return {"library": tied["library"], "folder": tied.get("folder")}
        doc = (settings or {}).get("id")
        mine = (self.prefs_get().get("archive_ties") or {}).get(doc) if doc else None
        if isinstance(mine, dict) and mine.get("library") and self.library(mine["library"]) is not None:
            return {"library": mine["library"], "folder": mine.get("folder")}
        return None

    def describe_tie(self, settings: dict) -> dict | None:
        t = self.tie(settings)
        if not t:
            return None
        lib = self.library(t["library"])
        folder = next((f for f in lib.folders() if f["id"] == t.get("folder")), None) if lib else None
        own = (settings or {}).get("archiveFolder")
        return {**t, "libraryName": self.name_of(t["library"]), "folderName": folder["name"] if folder else None,
                "own": isinstance(own, dict) and own.get("library") == t["library"]}

    def default_library(self) -> Library | None:
        want = self.prefs_get().get("archive_library")
        libs = self.libraries()
        for e, lib in libs:
            if lib.id == want:
                return lib
        personal = [lib for e, lib in libs if (e.get("kind") or "personal") == "personal"]
        return (personal or [lib for _e, lib in libs] or [None])[0]

    def target(self, settings: dict, name: str) -> dict | None:
        """Where references from a document go: its tie, else the folder "From <document name>" in the
        person's library (made, and remembered as this person's tie, the first time)."""
        t = self.tie(settings)
        if t:
            return t
        lib = self.default_library()
        if lib is None:
            return None
        title = f"From {_plain_name(name)}"
        folder = next((f for f in lib.folders() if f["name"] == title and not f.get("parent")), None)
        if folder is None:
            folder = self.new_folder(lib.id, title)
        t = {"library": lib.id, "folder": folder["id"]}
        doc = (settings or {}).get("id")
        if doc:
            ties = dict(self.prefs_get().get("archive_ties") or {})
            ties[doc] = t
            self.prefs_set({"archive_ties": ties})
        return t

    def cited(self, entries: list, settings: dict, name: str = "") -> dict:
        """References just cited in a tied document put in its folder (added to that library when they
        aren't in it). {"updates": {key: {"library", "id"}} for entries that had no archive id yet,
        "filed": n}."""
        t = self.tie(settings)
        if not t:
            return {"updates": {}, "filed": 0}
        lib = self.library(t["library"])
        updates, filed, added = {}, 0, 0
        with lib.lock():
            for entry in entries or []:
                if not isinstance(entry, dict) or not entry.get("id"):
                    continue
                ref, how = match.find(lib, entry)
                if ref is None or how == "close":
                    ref = lib.add(documents.for_library(entry), by=self.user(), folders=[t["folder"]] if t.get("folder") else [],
                                  origin={"via": "document", "document": _plain_name(name), "keys": self._free(lib, entry["id"])})
                    added += 1
                elif t.get("folder") and t["folder"] not in (ref.get("folders") or []):
                    lib.set_folders(ref["id"], list(ref.get("folders") or []) + [t["folder"]])
                    filed += 1
                if entry["id"] != ref["key"] and entry["id"] not in (ref.get("aliases") or []) and lib.by_key(entry["id"]) is None:
                    lib.change(ref["id"], aliases=list(ref.get("aliases") or []) + [entry["id"]])
                if not documents.archive_of(entry):
                    updates[entry["id"]] = {"library": lib.id, "id": ref["id"]}
            if added or filed:
                where = self._folder_name(lib, t.get("folder"))
                lib.checkpoint(f"Put {rfmt_n(added + filed)} cited in “{_plain_name(name)}” in {where}", by=self.user())
        self._changed(lib)
        return {"updates": updates, "filed": filed + added}

    @staticmethod
    def _free(lib: Library, key: str) -> list:
        """[key] when no reference of the library is cited by it yet (it becomes the new one's alias), else []."""
        return [key] if key and lib.by_key(key) is None else []

    @staticmethod
    def _folder_name(lib: Library, folder_id: str | None) -> str:
        f = next((f for f in lib.folders() if f["id"] == folder_id), None)
        return f"“{f['name']}”" if f else f"“{lib.name}”"

    # Opening a document (4.7) -------------------------------------------------------------------------

    def _by_origin(self, lib: Library) -> dict:
        """References this library took from documents, by the archive reference they came from."""
        out = {}
        for ref in match.matcher_for(lib).by["id"].values():
            frm = (ref.get("origin") or {}).get("from")
            if isinstance(frm, dict) and frm.get("id"):
                out[(frm.get("library"), frm.get("id"))] = ref
        return out

    def _kept(self) -> dict:
        return dict(self.prefs_get().get("archive_kept") or {})

    @staticmethod
    def _fingerprint(entry: dict, csl: dict) -> str:
        pick = lambda d: {f: (d or {}).get(f) for f in documents.COMPARED}   # noqa: E731
        return hashlib.sha256(json.dumps([pick(entry), pick(csl)], sort_keys=True, default=str).encode()).hexdigest()[:16]

    def found_records(self, references: list) -> dict:
        """How each reference's DOI came, as prose counts it (labapp doifound; merge check M2, cross-app
        check S2 of 22 Dec 2026): {key: record, or None for none} for each reference whose record that
        changes. A DOI an app found counts as confirmed only where your own library keeps your
        confirmation of it, on this same reference:
          - linked (cited from a library: its "_archive"), that library's reference decides when it holds
            the same DOI: confirmed there by you, cleared; not yet confirmed, unconfirmed; none (a DOI
            typed there, or one an older copy lost), the document's own record stays;
          - otherwise every reference of your libraries that is this same paper by its own details (its
            title, year and first author, never the DOI alone: the DOI is what is in question) and holds
            that DOI, read as archive merges them: unconfirmed on any, unconfirmed; else confirmed on
            one, cleared; else (none, or no such reference) the document's own record stays.
        Another reference merely holding the same DOI (another paper, or a typed duplicate) never clears
        a record; one holding it unconfirmed gives a copy with none or a confirmed one that unconfirmed
        record (it can only block). Any confirmation the document holds (a document's, a co-author's, a
        file's) reads as made elsewhere, "confirmed": true, which confirms nothing (doifound.imported).
        A library's paper is read as archive judges it: one reached only through a preprint whose found
        DOI nobody confirmed holds that record ({"by": "preprint"}, labapp preprints.with_held). Such a
        record on the document's copy (cross-app re-check 2, M1) goes only when your library keeps your
        confirmation of the preprint it names (_preprint_confirmed: that preprint, its own reference or
        folded into a paper, holding that DOI, confirmed), or of that very record (Add to My Library put
        it there, and you confirmed it in Review DOIs Found by Title); a library's reference holding no
        record, or its own DOI confirmed some other way, never clears it.
        The way out when your library can't confirm it yet is found_add (Check References' Add to My
        Library). Read whether or not archive is a citation source (Settings ▸ Citation Sources):
        nothing is written; only this note on the references changes, never what prints."""
        out: dict = {}
        libs = self.libraries() if (references and self.present()) else []
        held: dict = {}   # (library id -> {DOI: [its references holding it]}, built once a call)
        for entry in references or []:
            if not isinstance(entry, dict) or not entry.get("id"):
                continue
            doi = idmod.norm_doi(str(entry.get("DOI") or "")) if entry.get("DOI") else ""
            mine = doifound.imported(entry).get(doifound.DOI_FOUND)   # (the copy's own: a confirmation it holds read as true)
            now = mine
            if doi and libs:
                try:
                    linked, same = self._found_refs(entry, doi, libs, held)
                except Exception:   # noqa: BLE001 (a library being written: its own record read next time)
                    linked, same = None, []
                if linked is not None:
                    rec = doifound.of(preprints.with_held(*linked), legacy(linked[1]))
                    if rec is not None:
                        now = rec
                else:
                    recs = [r for r in (doifound.of(preprints.with_held(lib, x), legacy(x)) for lib, x in same) if r is not None]
                    open_ = [r for r in recs if not doifound.is_confirmed(r)]
                    # (another reference holding that DOI unconfirmed: it can only block, never clear)
                    open_ = open_ or ([] if doifound.unconfirmed(entry) else self._open_elsewhere(doi, held, libs))
                    if open_ or recs:
                        now = (open_ or recs)[0]
            if (mine or {}).get("by") == preprints.BY_PREPRINT and (now is mine or not doifound.unconfirmed({"DOI": entry.get("DOI"), doifound.DOI_FOUND: now})):
                # (the copy came through a preprint whose found DOI nobody confirmed: only your
                # confirmation of that preprint clears it, never a record-less or own-DOI confirmation)
                # (cleared by your confirmation of that preprint in your library, or of this very record
                # where your library keeps it: a copy put there by Add to My Library, confirmed there)
                try:
                    cleared = (now is not mine and doifound.is_confirmed(now) and now.get("by") == preprints.BY_PREPRINT) \
                        or (bool(libs) and self._preprint_confirmed(mine, libs))
                except Exception:   # noqa: BLE001 (a library being written: read again next time)
                    cleared = False
                now = (None if now is mine else now) if cleared else mine
            if now != entry.get(doifound.DOI_FOUND):
                out[entry["id"]] = now
        return out

    def held_records(self, references: list) -> dict:
        """The holds a check of the PDF or the page found (labapp evidencehold) that each document copy
        should carry from your libraries: {key: the joined record} for each copy that gains one. The
        library reference that is this same paper (linked, or found by id, DOI, PMID or title: match;
        never a "close" one) gives its holds; each is joined in only while nobody has set its finding aside
        on this copy (so a hold a person set aside here isn't brought back over and over). Nothing a copy
        holds is ever taken off here (a hold only holds); nothing is written to a library. Asked with
        found_records before Check References and every export check."""
        from ._labapp.references import verify
        out: dict = {}
        libs = self.libraries() if (references and self.present()) else []
        if not libs:
            return out
        for entry in references or []:
            if not isinstance(entry, dict) or not entry.get("id"):
                continue
            try:
                lib, ref, how = self.find(entry, libs)
            except Exception:   # noqa: BLE001 (a library being written: read again next time)
                continue
            if ref is None or how == "close":
                continue
            p = self._folded_for(ref, entry)
            theirs = evidencehold.holds((p.get("csl") if p is not None else ref.get("csl")) or {})
            mine = evidencehold.holds(entry)
            new = [h for h in theirs if h not in mine]
            if not new:
                continue
            trial = {**entry, evidencehold.KEY: evidencehold.record_of(evidencehold.union(mine, new))}
            try:
                open_ = evidencehold.holds({evidencehold.KEY: verify.audit(trial, None).get("held")})
            except Exception:   # noqa: BLE001 (it can't be read: every hold joined)
                open_ = new
            add = [h for h in new if h in open_]
            if add:
                out[entry["id"]] = evidencehold.record_of(evidencehold.union(mine, add))
        return out

    @staticmethod
    def held_joined(ours: list, theirs: list) -> dict:
        """Another copy's holds joined into this document's references of the same key (Combine, a
        co-author's save, History's Combine; their copies named by this document's keys): {key: our
        entry with the joined holds} for each that gains one (labapp evidencehold.imported: a hold only
        holds, so neither side's is dropped)."""
        by_key = {e["id"]: e for e in ours or [] if isinstance(e, dict) and e.get("id")}
        out: dict = {}
        for t in theirs or []:
            if not isinstance(t, dict) or t.get("id") not in by_key or not evidencehold.holds(t):
                continue
            mine = out.get(t["id"]) or by_key[t["id"]]
            if all(h in evidencehold.holds(mine) for h in evidencehold.holds(t)):
                continue
            out[t["id"]] = {**evidencehold.imported(copy.deepcopy(mine), own=t), "id": t["id"]}
        return out

    def _linked(self, entry: dict, libs) -> tuple | None:
        """(library, reference) a document's copy is linked to (cited from it: "_archive"; or one a
        library of yours took from the same reference: its origin), when that library is here and the
        reference isn't in its Trash; else None."""
        arch = documents.archive_of(entry)
        if not arch or not arch.get("id"):
            return None
        for _e, lib in libs:
            if arch.get("library") == lib.id:
                ref = lib.get(arch["id"])
                if ref is not None and not ref.get("deleted"):
                    return lib, ref
        for _e, lib in libs:
            got = self._by_origin(lib).get((arch.get("library"), arch.get("id")))
            if got is not None:
                return lib, got
        return None

    @staticmethod
    def _same_paper(entry: dict, csl: dict) -> bool:
        """Whether a library reference's details are this copy's paper by its own details: the same
        title (as match reads it), year and first author's family name; never by the DOI."""
        from ._labapp.references.keys import normal_title
        t = normal_title(entry.get("title"))
        return len(t) >= 12 and t == normal_title((csl or {}).get("title")) and rfmt.year_of(entry) == rfmt.year_of(csl or {}) \
            and match.first_family(entry) == match.first_family(csl or {})

    def _found_refs(self, entry: dict, doi: str, libs, held: dict | None = None) -> tuple:
        """((library, reference) the copy is linked to, when it holds the copy's DOI, else None; else
        [(library, reference)] of your libraries that are the same paper by its own details and hold
        that DOI). A copy whose linked reference holds another DOI is read as one not linked. held: the
        DOI index of each library, filled here (found_records keeps it over one call)."""
        linked = self._linked(entry, libs)
        if linked is not None and idmod.norm_doi(str((linked[1].get("csl") or {}).get("DOI") or "")) == doi:
            return linked, []
        held = {} if held is None else held
        same = []
        for _e, lib in libs:
            idx = held.get(lib.id)
            if idx is None:
                idx = held[lib.id] = {}
                for r in {r["id"]: r for r in match.matcher_for(lib).by["id"].values()}.values():
                    d = idmod.norm_doi(str((r.get("csl") or {}).get("DOI") or ""))
                    if d:
                        idx.setdefault(d, []).append(r)
            same += [(lib, r) for r in idx.get(doi, []) if self._same_paper(entry, r.get("csl") or {})]
        return None, same

    @staticmethod
    def _open_elsewhere(doi: str, held: dict, libs=()) -> list:
        """The unconfirmed found-DOI records of any reference of your libraries holding this DOI (held:
        found_records' index, built by _found_refs), whatever paper it is (a paper reached only through a
        held preprint: that record, preprints.with_held)."""
        by_id = {lib.id: lib for _e, lib in libs or ()}
        out = []
        for lib_id, idx in held.items():
            for r in idx.get(doi, []):
                rec = doifound.unconfirmed(preprints.with_held(by_id.get(lib_id), r), legacy(r))
                if rec is not None:
                    out.append(rec)
        return out

    @staticmethod
    def _preprint_confirmed(rec: dict, libs) -> bool:
        """Whether one of your libraries keeps your confirmation of the preprint a {"by": "preprint"}
        record names (its "preprint": {"id", "doi"}): that preprint, its own reference or folded into a
        paper, holding that DOI with your confirmation of it (doifound.is_confirmed: a person in an app,
        never a file's "confirmed": true)."""
        via = rec.get("preprint") if isinstance(rec.get("preprint"), dict) else {}
        pid, pdoi = str(via.get("id") or ""), idmod.norm_doi(str(via.get("doi") or "")) if via.get("doi") else ""
        if not pid or not pdoi:
            return False

        def ok(csl, health) -> bool:
            got = doifound.of(csl or {}, (health or {}).get("doi_found") if isinstance(health, dict) else None)
            return bool(got) and doifound.is_confirmed(got) and idmod.norm_doi(str(got.get("doi") or "")) == pdoi \
                and not doifound.unconfirmed(csl or {}, (health or {}).get("doi_found") if isinstance(health, dict) else None)
        for _e, lib in libs:
            own = lib.get(pid)
            if own is not None and not own.get("deleted"):
                if ok(own.get("csl"), own.get("health")):
                    return True
                continue
            for r in match.matcher_for(lib).by["id"].values():
                for e in preprints.folded(r):
                    if e.get("id") == pid and ok(e.get("csl"), (e.get("ref") or {}).get("health")):
                        return True
        return False

    def found_add(self, entry: dict, settings: dict, name: str = "") -> dict:
        """Check References' Add to My Library for a DOI an app found that your library can't confirm
        yet (cross-app check S2 of 22 Dec 2026): the record of how it came put where you confirm it
        (archive ▸ Review DOIs Found by Title), and the copy linked to that reference.
          - Your library already holds this same reference (linked, or the same paper by its own
            details, found_records) with that DOI: not yet confirmed there, "waiting" (nothing to
            write); confirmed there, "confirmed" (found_records clears it); holding the DOI with no
            record, the document's record written onto it, "took" (unconfirmed wins, as archive's
            merges: a DOI without a record can't be told from one typed there).
          - Otherwise the reference added to the document's library and folder with its record,
            "added" (another reference holding that DOI under another title stays as it is: archive's
            duplicates list shows them together).
        One checkpoint, Undo on the notice. {"how", "library", "id", "libraryName", "link": {"library",
        "id"} for a copy not yet linked, "undo"} or {"error"}."""
        if not isinstance(entry, dict) or not entry.get("id"):
            return {"error": "That reference isn't in this document any more."}
        doi = idmod.norm_doi(str(entry.get("DOI") or "")) if entry.get("DOI") else ""
        mine = doifound.imported(entry).get(doifound.DOI_FOUND)
        libs = self.libraries()
        if not doi or not libs:
            return {"error": "There is no archive library on this computer to confirm it in." if doi else "It has no DOI to confirm."}
        linked, same = self._found_refs(entry, doi, libs)
        cands = [linked] if linked is not None else same
        # (a paper reached only through a held preprint reads as holding that record: waiting, never written over)
        held = [(lib, ref, rec) for lib, ref in cands for rec in [doifound.of(preprints.with_held(lib, ref), legacy(ref))] if rec is not None]
        # (an unconfirmed one answers first, as found_records reads them: re-check m-a)
        for lib, ref, rec in sorted(held, key=lambda x: doifound.is_confirmed(x[2])):
            return {"how": "confirmed" if doifound.is_confirmed(rec) else "waiting", "library": lib.id, "id": ref["id"],
                    "libraryName": self.name_of(lib.id), "link": self._link_for(entry, lib, ref), "undo": None}
        if mine is None:
            return {"error": "Nothing about its DOI waits for a confirmation."}
        doc = _plain_name(name)
        if cands:
            lib, ref = cands[0]
            with lib.lock():
                lib.change_csl(ref["id"], **{doifound.DOI_FOUND: mine})
                lib.change(ref["id"], health={"doi_found": mine})   # (both places, as archive writes it: re-check S-b)
                preprints.store_holds_near(lib, [ref["id"]])   # (a linked paper it makes held: stored with it; re-check 4, S1)
                message = f"Took how the DOI of {who_year(ref.get('csl') or {})} was found from “{doc}”: confirm it in Review DOIs Found by Title"
                sha = lib.checkpoint(message, by=self.user())
            how, rid = "took", ref["id"]
        else:
            t = self.target(settings or {}, name)
            lib = self.library(t["library"]) if t else None
            if lib is None:
                return {"error": "There is no archive library on this computer to add it to."}
            with lib.lock():
                origin = {"via": "document", "document": doc, "keys": self._free(lib, entry["id"])}
                if documents.archive_of(entry):
                    origin["from"] = documents.archive_of(entry)
                ref = lib.add(documents.for_library(entry), by=self.user(), folders=[t["folder"]] if t.get("folder") else [], origin=origin)
                lib.change(ref["id"], health={"doi_found": (ref.get("csl") or {}).get(doifound.DOI_FOUND) or mine})   # (both places: S-b)
                message = f"Added {who_year(ref.get('csl') or {})} from “{doc}” with how its DOI was found: confirm it in Review DOIs Found by Title"
                sha = lib.checkpoint(message, by=self.user())
            how, rid = "added", ref["id"]
        self._changed(lib)
        token = None
        if sha:
            token = uuid.uuid4().hex[:12]
            self._undo[token] = {"library": lib.id, "checkpoint": sha, "message": message}
        return {"how": how, "library": lib.id, "id": rid, "libraryName": self.name_of(lib.id),
                "link": self._link_for(entry, lib, {"id": rid}), "undo": token}

    @staticmethod
    def _link_for(entry: dict, lib: Library, ref: dict) -> dict | None:
        """{"library", "id"} for a copy that isn't linked to a library yet (the editor writes it as
        _archive, as a citation from that library has it); None when it is."""
        return None if documents.archive_of(entry) else {"library": lib.id, "id": ref["id"]}

    def find(self, entry: dict, libs) -> tuple:
        """The reader's reference for a document's entry: (library, ref, how) or (None, None, None);
        a "close" match only when nothing better is found."""
        close = (None, None, None)
        arch = documents.archive_of(entry)
        for _e, lib in libs:   # (from this very library: by its id)
            if arch and arch.get("library") == lib.id:
                ref, how = match.find(lib, entry)
                if ref is not None and how != "close":
                    return lib, ref, how
        for _e, lib in libs:
            ref, how = match.find(lib, entry)
            if ref is not None and how != "close":
                return lib, ref, how
            if arch:
                got = self._by_origin(lib).get((arch.get("library"), arch.get("id")))
                if got is not None:
                    return lib, got, "origin"
            if ref is not None and close[0] is None:
                close = (lib, ref, "close")
        return close

    def document_opened(self, references: list, settings: dict, name: str = "") -> dict:
        """A document's references set beside the reader's libraries (see the module's notes):
        {"libraries", "known": {key: {"library", "id", "how", "libraryName"}}, "differs": [...],
        "close": [...], "missing": [keys], "added": [...], "undo": token | None, "aliased": n, "target",
        "aliases": [{"library", "id", "key"}], "found": found_records}. Nothing is written to a library unless the reader chose
        to add without asking (auto_add): then the papers missing are added and the keys the document
        cites papers by become their aliases; otherwise both wait for the notice's Add Them ("aliases":
        the keys not yet written, for add_missing or write_aliases)."""
        out = {"libraries": 0, "known": {}, "differs": [], "close": [], "missing": [], "added": [], "undo": None,
               "aliased": 0, "target": None, "who": None, "trashed": [], "aliases": []}
        if not self.enabled():
            return out
        libs = self.libraries()
        out["libraries"] = len(libs)
        if not libs:
            return out
        t = self.tie(settings)
        if t:   # (the tied library first)
            libs.sort(key=lambda x: x[1].id != t["library"])
        kept = self._kept()
        aliases: list = []
        seen: dict = {}   # (each library's Trash read once: in_trash)
        for entry in references or []:
            if not isinstance(entry, dict) or not entry.get("id"):
                continue
            key = entry["id"]
            lib, ref, how = self.find(entry, libs)
            if ref is None:
                # (a paper in a library's Trash: said so, never added again unasked)
                for _, tlib in libs:
                    gone = self.in_trash(tlib, entry, seen)
                    if gone is not None:
                        out["trashed"].append({"key": key, "library": tlib.id, "id": gone["id"], "refKey": gone.get("key"),
                                               "libraryName": self.name_of(tlib.id)})
                        break
                else:
                    # (cited by a key a reference of your library has, but not matched as this paper (its
                    # title or DOI written otherwise): offered as that paper, never added as a second copy)
                    same_key = self._by_key_match(entry, libs)
                    if same_key is not None:
                        klib, kref = same_key
                        out["close"].append({"key": key, "library": klib.id, "id": kref["id"], "how": "key",
                                             "libraryName": self.name_of(klib.id), "refKey": kref["key"], "mine": self.summary(klib, kref)})
                    else:
                        out["missing"].append(key)
                continue
            info = {"library": lib.id, "id": ref["id"], "how": how, "libraryName": self.name_of(lib.id), "refKey": ref["key"]}
            if how == "close":
                out["close"].append({"key": key, **info, "mine": self.summary(lib, ref)})
                continue
            # (a preprint folded into the paper the library has now: set beside the preprint's own kept
            # details, never the paper's, so nothing in the reference list changes by itself; the key
            # isn't made the paper's: the published-versions notice offers to replace it)
            p = self._folded_for(ref, entry)
            if p is not None:
                info["folded"] = p["key"]
            out["known"][key] = info
            if p is None and key != ref["key"] and key not in (ref.get("aliases") or []):
                aliases.append({"library": lib.id, "id": ref["id"], "key": key})
            csl = (p.get("csl") or {}) if p is not None else (ref.get("csl") or {})
            diff = documents.differences(entry, csl)
            if not diff:   # (italics, capitals or spacing a co-author corrected: printed, so said)
                exact = [f for f in documents.printed_differences(entry, csl) if f in documents.COMPARED]
                diff = [documents.NAMES.get(f, f) for f in exact]
            if diff and kept.get(f"{lib.id}/{ref['id']}") != self._fingerprint(entry, csl):
                mine = documents.carried({"key": key, "id": p["id"], "csl": csl}, lib.id, by=self.user() or None) if p is not None \
                    else {**self.entry(lib, ref), "id": key}
                out["differs"].append({"key": key, "library": lib.id, "id": ref["id"], "fields": diff, "mine": mine,
                                       "libraryName": info["libraryName"], **({"preprint": p["id"]} if p is not None else {})})
        # (the document's keys become aliases of the references it cites them by: 4.7 rule 3; written
        # now only when the reader chose to add without asking, otherwise with the notice's Add Them)
        if aliases and self.auto_add():
            out["aliased"] = self.write_aliases(aliases, name)
        else:
            out["aliases"] = aliases
        if out["missing"] and self.auto_add():
            got = self.add_missing(references, out["missing"], settings, name)
            out.update(added=got["added"], undo=got["undo"], target=got["target"], who=got["who"])
            out["close"] += got.get("matched") or []   # (one the library may have: offered, never added twice)
            out["missing"] = [k for k in out["missing"] if k not in {m["key"] for m in got.get("matched") or []}]
            for a in got["added"]:
                out["known"][a["key"]] = {"library": a["library"], "id": a["id"], "how": "added", "libraryName": a["libraryName"], "refKey": a["refKey"]}
            out["missing"] = [k for k in out["missing"] if k not in {a["key"] for a in got["added"]}]
        # (how each found DOI came, as your library keeps it: found_records; the editor sets it on the
        # document's copies, a note that never prints)
        out["found"] = self.found_records(references)
        return out

    @staticmethod
    def _by_key_match(entry: dict, libs) -> tuple | None:
        """(library, reference) of yours cited by this copy's key (its key or an alias), not in the Trash;
        None when none is."""
        key = (entry or {}).get("id")
        for _e, lib in libs or []:
            try:
                ref = lib.by_key(key) if key else None
            except Exception:   # noqa: BLE001 (a library being written: none now)
                ref = None
            if ref is not None and not ref.get("deleted"):
                return lib, ref
        return None

    def write_aliases(self, aliases: list, name: str = "") -> int:
        """The keys a document cites papers by made aliases of those papers' references (4.7 rule 3):
        aliases [{"library", "id", "key"}] as document_opened gives them, each library's as one
        checkpoint. A key another reference of the library has, or one the reference has already, is
        left. The number written."""
        by_lib: dict[str, list] = {}
        for a in aliases or []:
            if isinstance(a, dict) and a.get("library") and a.get("id") and a.get("key"):
                by_lib.setdefault(a["library"], []).append((a["id"], a["key"]))
        total = 0
        for lib_id, pairs in by_lib.items():
            lib = self.library(lib_id)
            if lib is None:
                continue
            n = 0
            with lib.lock():
                for rid, key in pairs:
                    if lib.by_key(key) is not None:
                        continue   # (another of this library's references is cited by that key, or this one already)
                    ref = lib.get(rid)
                    if ref is None:
                        continue
                    lib.change(rid, aliases=list(ref.get("aliases") or []) + [key])
                    n += 1
                if n:
                    lib.checkpoint(f"{rfmt_n(n).capitalize()} gained the keys “{_plain_name(name)}” cites them by", by=self.user())
            if n:
                self._changed(lib)
            total += n
        return total

    def add_missing(self, references: list, keys: list, settings: dict, name: str = "", trashed: str | None = None,
                    confirmed: bool = False) -> dict:
        """The document's references with these keys added to the reader's library, in the document's
        folder (4.7 rule 4), as one checkpoint Undo takes back. {"added": [{"key", "library", "id",
        "refKey"}], "undo": token, "target", "who": the name(s) that cited them, when the document says,
        "trashed": [...] (in the library's Trash: left there unless trashed is "restore", put back, or
        "new", added again as a new reference), "matched": [...] (never added: the library may already
        have the paper, a nearly matching one or one cited by the same key, each as document_opened's
        "close" lists it, for Same Paper / Different Paper)}. confirmed: the person said it is a different
        paper (Different Paper), so it is added whatever the library has."""
        wanted = [e for e in references or [] if isinstance(e, dict) and e.get("id") in set(keys or [])]
        out = {"added": [], "undo": None, "target": None, "who": None, "trashed": [], "matched": []}
        if not wanted:
            return out
        t = self.target(settings, name)
        if t is None:
            return out
        lib = self.library(t["library"])
        by = sorted({str(e.get("_cited_by")) for e in wanted if e.get("_cited_by")})
        doc = _plain_name(name)
        seen: dict = {}   # (the library's Trash read once: in_trash)
        with lib.lock():
            for entry in wanted:
                ref, how = match.find(lib, entry)   # (added meanwhile, by another document of the same paper)
                gone = self.in_trash(lib, entry, seen) if ref is None or how == "close" else None
                if gone is not None and trashed == "restore":
                    lib.restore(gone["id"])
                    seen.clear()   # (the Trash changed: read again for the next)
                    ref, how = lib.get(gone["id"]), "restored"
                elif gone is not None and trashed != "new":
                    out["trashed"].append({"key": entry["id"], "library": lib.id, "id": gone["id"], "refKey": gone.get("key"),
                                           "libraryName": self.name_of(lib.id)})
                    continue
                if not confirmed and (how == "close" or ref is None):
                    # (never a second copy of a paper the library may have: a nearly matching one, or one
                    # cited by this key, is offered as that paper instead (end-to-end test, 23 Dec 2026))
                    other = ref if how == "close" else (lambda got: got[1] if got else None)(self._by_key_match(entry, [(None, lib)]))
                    if other is not None:
                        out["matched"].append({"key": entry["id"], "library": lib.id, "id": other["id"],
                                               "how": "close" if how == "close" else "key", "libraryName": self.name_of(lib.id),
                                               "refKey": other["key"], "mine": self.summary(lib, other)})
                        continue
                if ref is None or how == "close":
                    origin = {"via": "document", "document": doc, "keys": self._free(lib, entry["id"])}
                    if documents.archive_of(entry):
                        origin["from"] = documents.archive_of(entry)
                    if entry.get("_cited_by"):
                        origin["cited_by"] = entry["_cited_by"]
                    ref = lib.add(documents.for_library(entry), by=self.user(), folders=[t["folder"]] if t.get("folder") else [],
                                  origin=origin)
                out["added"].append({"key": entry["id"], "library": lib.id, "id": ref["id"], "refKey": ref["key"],
                                     "libraryName": self.name_of(lib.id)})
            if not out["added"]:
                return out
            who = f" from {' and '.join(by)}" if by and by != [self.user()] else ""
            message = f"Added {rfmt_n(len(out['added']))}{who} from “{doc}”"
            sha = lib.checkpoint(message, by=self.user())
        self._changed(lib)
        if sha:
            token = uuid.uuid4().hex[:12]
            self._undo[token] = {"library": lib.id, "checkpoint": sha, "message": message}
            out["undo"] = token
        out["target"] = {**t, "libraryName": self.name_of(lib.id), "folderName": self._folder_name(lib, t.get("folder")).strip("“”")}
        out["who"] = " and ".join(by) if by else None
        return out

    def undo(self, token: str) -> dict:
        """Undo on the notice: the references added from a document taken out again (archive's
        History keeps both steps)."""
        u = self._undo.pop(token, None)
        if u is None:
            return {"error": "That can't be undone any more."}
        lib = self.library(u["library"])
        if lib is None:
            return {"error": "That library isn't on this computer any more."}
        # (a paper's hold the step stored, or a pair it makes held again, stored in the same step: a pair is
        # never left held by the derivation alone; cross-app re-check 4, S1)
        got = lib.revert(u["checkpoint"], message=f"Undid: {u['message']}", by=self.user(),
                         before_checkpoint=lambda l: preprints.store_holds_near(l, l.pending_refs()))
        self._changed(lib)
        return {"ok": True, "refs": got["refs"]}

    # Same paper, different details (4.7 rule 5) -------------------------------------------------------------

    def use_mine(self, key: str, lib_id: str, ref_id: str, preprint: str | None = None, entry: dict | None = None) -> dict:
        """Use Mine: the library's details for the document's entry, still cited by the document's key
        (preprint: the id of a preprint folded into that reference: its own kept details, not the paper's).
        entry: the document's copy, whose holds from the PDF or the page are joined into the library's
        (evidencehold: a hold only holds, never dropped for the library's details)."""
        lib = self.library(lib_id)
        ref = lib.get(ref_id) if lib is not None else None
        if ref is None:
            return {"error": "That reference isn't in your library any more."}
        p = preprints.folded_entry(ref, preprint) if preprint else None
        if p is not None:
            got = documents.carried({"key": key, "id": p["id"], "csl": p.get("csl") or {}}, lib.id, by=self.user() or None)
        else:
            got = {**self.entry(lib, ref), "id": key}
        if isinstance(entry, dict) and evidencehold.holds(entry):
            got = {**evidencehold.imported(got, own=entry), "id": key}
        return {"entry": got}

    def keep_theirs(self, entry: dict, lib_id: str, ref_id: str, preprint: str | None = None) -> dict:
        """Use Theirs: the document keeps its details, and prose stops saying they differ (until either changes)."""
        lib = self.library(lib_id)
        ref = lib.get(ref_id) if lib is not None else None
        if ref is None:
            return {"ok": False}
        p = preprints.folded_entry(ref, preprint) if preprint else None
        kept = self._kept()
        kept[f"{lib_id}/{ref_id}"] = self._fingerprint(entry, (p.get("csl") if p is not None else ref.get("csl")) or {})
        self.prefs_set({"archive_kept": kept})
        return {"ok": True}

    @staticmethod
    def carried_mark(entry: dict, by: str = "") -> bool:
        """Whether a document's verified mark may go into your library with its details: one earned from
        the indexes alone (the DOI's registry and an independent second index agreeing: anyone's audit
        gives the same), or one you made; never one resting
        on someone else's confirmation by hand (second review P6: a co-author's word isn't your
        library's)."""
        from ._labapp.references import verify
        mark = verify.state_of(entry)["mark"] or {}
        return mark.get("how") == "audit" or bool(by and (mark.get("by") or "").strip() == by.strip())

    @staticmethod
    def updated(csl: dict, entry: dict, by: str = "", legacy_record=None) -> tuple[dict, dict | None]:
        """Update My Library's result for a library reference's CSL: (its CSL with the document's
        details, the verified mark to carry across or None). The document's mark goes with its details
        when the document's copy is verified, the result prints exactly what was verified (the same
        fingerprint) and the mark may be carried (carried_mark: by, your name); otherwise the library's
        own mark stays, and no longer matches ("changed"), so a verified reference never silently
        becomes one no one has verified (the preview asks first).
        How its DOI came (doifound; merge check M2): the library's own record while its DOI stays
        (legacy_record: archive's earlier health.doi_found), the document's, as an import reads it, when
        the document brings another DOI. No mark is carried for a DOI an app found that nobody has
        confirmed, on either side."""
        from ._labapp.references import verify
        out = dict(csl or {})
        theirs = documents.for_library(entry)
        for f in documents.COMPARED:
            if theirs.get(f) not in (None, "", [], {}):
                out[f] = theirs[f]
        same = bool(out.get("DOI")) and bool((csl or {}).get("DOI")) and \
            idmod.norm_doi(str(out["DOI"])) == idmod.norm_doi(str(csl["DOI"]))
        if not same:   # (another DOI: its record, as the document's copy came with it, or none)
            out.pop(doifound.DOI_FOUND, None)
            if theirs.get(doifound.DOI_FOUND) is not None:
                out[doifound.DOI_FOUND] = theirs[doifound.DOI_FOUND]
        if theirs.get(evidencehold.KEY) is not None:
            # (a hold from the PDF or the page the document's copy carries: joined with the library's own,
            # which stay (evidencehold: a hold only holds; review S5, a write never drops one))
            out = evidencehold.imported({**out, evidencehold.KEY: theirs[evidencehold.KEY]}, own=csl or {})
        if doifound.unconfirmed(entry) or doifound.unconfirmed(out, legacy_record if same else None):
            return out, None
        state = verify.state_of(entry)
        from . import refaudit
        if (refaudit.status(entry) == "verified" and state["mark"].get("fingerprint") == verify.fingerprint(out)
                and Archive.carried_mark(entry, by)):
            return out, {k: v for k, v in state.items() if v}
        return out, None

    def update_library(self, entry: dict, lib_id: str, ref_id: str, name: str = "") -> dict:
        """Update My Library: the document's details written into the library's reference (its notes,
        abstract and the rest kept), with the document's verified mark when it holds for them
        (updated), as a checkpoint Undo takes back."""
        from ._labapp.references import verify
        lib = self.library(lib_id)
        if lib is None or lib.get(ref_id) is None:
            return {"error": "That reference isn't in your library any more."}
        with lib.lock():
            # (a published paper reached through this reference, held only by the derivation (a library
            # archive hasn't opened since it updated itself): its hold stored first, so another DOI written
            # on the preprint can't free it; and a pair this makes held stored after; cross-app re-check 4, S1)
            preprints.store_holds_near(lib, [ref_id])
            ref = lib.get(ref_id)
            csl, mark = self.updated(ref.get("csl") or {}, entry, self.user(), legacy(ref))
            lib.change(ref_id, csl=csl)
            preprints.store_holds_near(lib, [ref_id])
            now = lib.get(ref_id)
            if mark and mark["mark"].get("fingerprint") == verify.fingerprint(now.get("csl") or {}):
                lib.change(ref_id, health={"verify": mark})
            message = f"Updated {who_year(csl)} from “{_plain_name(name)}”"
            sha = lib.checkpoint(message, by=self.user())
        self._changed(lib)
        token = None
        if sha:
            token = uuid.uuid4().hex[:12]
            self._undo[token] = {"library": lib.id, "checkpoint": sha, "message": message}
        return {"ok": True, "undo": token}

    def confirm_close(self, entry: dict, lib_id: str, ref_id: str, same: bool, settings: dict, name: str = "") -> dict:
        """A nearly-matching paper confirmed: the same (the document's key becomes its alias) or not
        (the document's reference added as a new one)."""
        lib = self.library(lib_id)
        ref = lib.get(ref_id) if lib is not None else None
        if same and ref is not None:
            key = entry.get("id")
            with lib.lock():
                if key and key != ref["key"] and key not in (ref.get("aliases") or []) and lib.by_key(key) is None:
                    lib.change(ref_id, aliases=list(ref.get("aliases") or []) + [key])
                    lib.checkpoint(f"{who_year(ref.get('csl') or {})} gained the key “{_plain_name(name)}” cites it by", by=self.user())
            self._changed(lib)
            return {"known": {"library": lib_id, "id": ref_id, "how": "confirmed", "libraryName": self.name_of(lib_id), "refKey": ref["key"]}}
        got = self.add_missing([entry], [entry.get("id")], settings, name, confirmed=True)   # (Different Paper: the person's word)
        return got

    # Preprints that have since been published --------------------------------------------------------------

    @staticmethod
    def _folded_for(ref: dict, entry: dict) -> dict | None:
        """The preprint folded into `ref` that a document's entry cites (by the preprint's old id, its key,
        its DOI or its arXiv id), or None (the entry cites the paper itself, or ref has none folded). An
        entry that is a journal paper by its own details (labapp preprintrule) cites the paper, whatever
        key it has: a Paperpile import that merged a paper into its preprint left the paper's key on it."""
        fs = preprints.folded(ref)
        if not fs or not isinstance(entry, dict):
            return None
        if preprintrule.kind({k: v for k, v in entry.items() if not str(k).startswith("_")}) == preprintrule.PAPER:
            return None
        a = documents.archive_of(entry).get("id")
        if a:
            p = preprints.folded_entry(ref, a)
            if p is not None:
                return p
            if a == ref.get("id"):
                return None   # (the paper itself)
        key = entry.get("id")
        if key and key != ref.get("key"):
            p = preprints.folded_entry(ref, key)
            if p is not None:
                return p
        # (the same DOI by prose's one rule, refprep.doi_key: a lookalike is another paper)
        from .refprep import doi_key
        doi = doi_key(entry.get("DOI"))
        if doi and doi != doi_key((ref.get("csl") or {}).get("DOI")):
            p = next((p for p in fs if doi_key((p.get("csl") or {}).get("DOI")) == doi), None)
            if p is not None:
                return p
        aid = match.arxiv_id(entry)
        if aid and aid != match.arxiv_id(ref.get("csl") or {}):
            return next((p for p in fs if match.arxiv_id(p.get("csl") or {}) == aid), None)
        return None

    @staticmethod
    def _cites_preprint(entry: dict, library_side: str) -> bool:
        """Whether a document's entry cites a preprint: by its own details first (labapp preprintrule,
        the rule archive uses: a journal paper, or a record mixing a preprint with its paper, never is,
        whatever it matched in the library), else by what it matched there (library_side: its kind)."""
        own = preprintrule.kind({k: v for k, v in (entry or {}).items() if not str(k).startswith("_")})
        if own != preprintrule.OTHER:
            return own == preprintrule.PREPRINT
        return library_side == preprintrule.PREPRINT

    def _published_of(self, entry: dict, libs, findings: bool = True) -> dict | None:
        """A document's entry that cites a preprint whose published paper the reader's library knows:
        {"kind": "folded" (folded into the paper) | "linked" (both kept, linked) | "finding" (archive found
        it and kept the finding; not added yet), "lib", "preprint": {"id", "key", "csl"}, "paper": the
        paper's reference (None for a finding), "finding": {"doi", "journal", "date"} | None}, else None.
        Never for an entry that is itself the published paper (its own details say journal: a key the
        paper and its folded preprint share, Paperpile's for the paper, is the paper's), nor one whose
        published version would be its own work. Never for a preprint whose own DOI an app found and
        nobody has confirmed, in the document's copy or in the library (labapp preprints.held: the link
        came from that very DOI's record; cross-app re-check N1): Replace, the opening notice and the
        citing rule (its add and link too) leave it cited as itself, its DOI blocked. Nor for a paper
        that holds a record of its DOI coming through such a preprint nobody has confirmed since,
        whatever the preprint holds now (labapp preprints.paper_held: another DOI typed on it, or it in
        the Trash, confirms nothing; re-check 3, MF2)."""
        if preprints.held(entry) is not None:
            return None
        lib, ref, how = self.find(entry, libs)
        if ref is None or how == "close":
            return None
        p = self._folded_for(ref, entry)
        if p is not None:
            if preprints.held(p) is not None or preprints.paper_held(lib, ref) is not None:
                return None
            pcsl = p.get("csl") or {}
            hand = preprintrule.hand_kind({"health": (p.get("ref") or {}).get("health")})
            if hand == preprintrule.PAPER or not self._cites_preprint(entry, hand or preprintrule.kind(pcsl)) \
                    or preprintrule.same_work(entry.get("DOI"), (ref.get("csl") or {}).get("DOI")) \
                    or preprintrule.same_work(pcsl.get("DOI"), (ref.get("csl") or {}).get("DOI")):
                return None
            return {"kind": "folded", "lib": lib, "preprint": {"id": p["id"], "key": p["key"], "csl": pcsl},
                    "paper": ref, "finding": None}
        if not self._cites_preprint(entry, preprintrule.ref_kind(ref)) or preprintrule.hand_kind(ref) == preprintrule.PAPER:
            return None
        if preprints.held(ref) is not None:
            return None
        paper = preprints.published_paper(lib, ref)
        if paper is not None:
            if preprintrule.same_work(entry.get("DOI"), (paper.get("csl") or {}).get("DOI")) or preprints.paper_held(lib, paper) is not None:
                return None
            return {"kind": "linked", "lib": lib, "preprint": {"id": ref["id"], "key": ref["key"], "csl": ref.get("csl") or {}},
                    "paper": paper, "finding": None}
        if findings and preprints.ref_is_preprint(ref):
            f = preprints.kept_finding(lib, ref)
            found_paper = preprints.find_paper(lib, f["doi"]) if f is not None else None
            if f is not None and preprints.paper_held(lib, found_paper) is None:
                return {"kind": "finding", "lib": lib, "preprint": {"id": ref["id"], "key": ref["key"], "csl": ref.get("csl") or {}},
                        "paper": found_paper, "finding": f}
        return None

    def _describe(self, key: str, m: dict, entry: dict | None = None) -> dict:
        pc = (m["paper"] or {}).get("csl") or {}
        f = m["finding"] or {}
        own = entry if entry is not None else m["preprint"]["csl"]
        return {"key": key, "kind": m["kind"], "library": m["lib"].id, "libraryName": self.name_of(m["lib"].id),
                "preprintId": m["preprint"]["id"], "paperId": (m["paper"] or {}).get("id"), "paperKey": (m["paper"] or {}).get("key"),
                "journal": rfmt.plain(pc.get("container-title")) if pc else f.get("journal") or "",
                "year": str(rfmt.year_of(pc) or "") if pc else (f.get("date") or "")[:4],
                "doi": pc.get("DOI") or f.get("doi") or "", "paperTitle": rfmt.plain(pc.get("title")) if pc else "",
                "server": preprints.server(own), "label": who_year(own), "title": rfmt.plain(own.get("title"))}

    def _not_now(self, settings: dict) -> list:
        doc = (settings or {}).get("id")
        return list(((self.prefs_get().get("archive_not_now") or {}).get(doc) or [])) if doc else []

    def published(self, references: list, settings: dict) -> dict:
        """The document's cited preprints that have since been published, as the reader's libraries know
        (the editor sends the cited entries): {"items": [{"key", "kind", "journal", "year", "label",
        "server", "title", "notNow", ...}], "notice": whether to say so on opening (the setting)}."""
        out = {"items": [], "notice": self.published_notice(), "held": [], "heldText": ""}
        if not self.enabled():
            return out
        libs = self.libraries()
        if not libs:
            return out
        later = set(self._not_now(settings))
        for entry in references or []:
            if not isinstance(entry, dict) or not entry.get("id"):
                continue
            m = self._published_of(entry, libs)
            if m is not None:
                out["items"].append({**self._describe(entry["id"], m, entry), "notNow": entry["id"] in later})
            elif self._held_published(entry, libs):
                out["held"].append({"key": entry["id"], "label": who_year(entry)})
        if out["held"]:
            out["heldText"] = preprints.HELD
        return out

    def _held_published(self, entry: dict, libs) -> bool:
        """Whether a cited preprint has a published version your library knows (linked, folded or found)
        that isn't offered because its DOI was found by an app and nobody has confirmed it (N1): for
        Published Versions… to say why it lists none for it."""
        lib, ref, how = self.find(entry, libs)
        own = preprints.held(entry)
        if ref is None or how == "close":
            return False
        p = self._folded_for(ref, entry)
        if p is not None:
            return own is not None or preprints.held(p) is not None
        if own is None and preprints.held(ref) is None:
            return False
        return preprints.published_paper(lib, ref) is not None or preprints.kept_finding(lib, ref) is not None

    def not_now(self, settings: dict, keys: list, later: bool = True) -> dict:
        """Not Now on the notice: these preprints not listed for this document again on opening (they
        stay in References ▸ Published Versions…); later=False takes that back."""
        doc = (settings or {}).get("id")
        if not doc:
            return {"ok": False}
        allm = dict(self.prefs_get().get("archive_not_now") or {})
        have = list(allm.get(doc) or [])
        have = list(dict.fromkeys(have + list(keys or []))) if later else [k for k in have if k not in set(keys or [])]
        if have:
            allm[doc] = have
        else:
            allm.pop(doc, None)
        self.prefs_set({"archive_not_now": allm})
        return {"ok": True, "notNow": have}

    def _look_up(self, lib: Library, m: dict) -> None:
        """A finding's paper: found in the library by its DOI, else looked up (m["csl"]), else m["error"]."""
        if m["kind"] != "finding" or m.get("paper") is not None:
            return
        m["paper"] = preprints.find_paper(lib, m["finding"]["doi"])
        if m["paper"] is None:
            try:
                m["csl"] = lookup.slim(lookup.by_doi(http(), m["finding"]["doi"]))
            except lookup.LookupFailed as exc:
                m["error"] = f"The published paper couldn't be looked up ({exc})"

    def replace(self, keys: list, references: list, settings: dict, name: str = "") -> dict:
        """Replace on the notice: each of these cited preprints swapped for its published paper. In the
        library first, where it isn't yet: a linked preprint folded into its paper; one known only as a
        finding, its paper added (looked up by its DOI) and the preprint folded into it; one checkpoint
        per library, which the editor's Undo takes back. The editor swaps the citations itself.
        {"swaps": [{"from": the preprint's key, "entry": the paper's entry for the document, "label",
        "paperLabel", "journal", "year", "kind"}], "failed": [{"key", "error"}], "undo": [tokens]}."""
        out = {"swaps": [], "failed": [], "undo": []}
        libs = self.libraries()
        want = set(keys or [])
        groups: dict[str, list] = {}
        for entry in references or []:
            if not isinstance(entry, dict) or entry.get("id") not in want:
                continue
            m = self._published_of(entry, libs)
            if m is None:
                out["failed"].append({"key": entry["id"], "error": preprints.HELD if self._held_published(entry, libs)
                                      else "No published version of it is known any more"})
                continue
            groups.setdefault(m["lib"].id, []).append((entry, m))
        doc = _plain_name(name)
        for lib_id, todo in groups.items():
            lib = self.library(lib_id)
            for _entry, m in todo:   # (any lookup before the library is held)
                self._look_up(lib, m)
            done, changed = [], 0
            with lib.lock():
                for entry, m in todo:
                    if m.get("error"):
                        out["failed"].append({"key": entry["id"], "error": m["error"]})
                        continue
                    try:
                        paper = m["paper"]
                        if m["kind"] == "finding":
                            paper = preprints.link(lib, m["preprint"]["id"], paper=paper, csl=m.get("csl"), by=self.user())
                        if m["kind"] != "folded":
                            paper = preprints.fold(lib, m["preprint"]["id"], paper["id"], by=self.user())
                            changed += 1
                    except LibraryError as exc:
                        out["failed"].append({"key": entry["id"], "error": str(exc)})
                        continue
                    done.append((entry, m, paper))
                sha = None
                if changed:
                    first = next((x for x in done if x[1]["kind"] != "folded"), None)
                    message = (f"Replaced the preprint {who_year(first[1]['preprint']['csl'])} with its published paper, "
                               f"{who_year(first[2].get('csl') or {})}" if changed == 1 else
                               f"Replaced {changed} preprints with their published papers") + f", from “{doc}”"
                    sha = lib.checkpoint(message, by=self.user())
            self._changed(lib)
            if sha:
                token = uuid.uuid4().hex[:12]
                self._undo[token] = {"library": lib.id, "checkpoint": sha, "message": message}
                out["undo"].append(token)
            for entry, m, paper in done:
                pc = paper.get("csl") or {}
                out["swaps"].append({"from": entry["id"], "entry": self.entry(lib, paper), "kind": m["kind"], "label": who_year(entry),
                                     "paperLabel": who_year(pc), "journal": rfmt.plain(pc.get("container-title")), "year": str(rfmt.year_of(pc) or "")})
        return out

    def cite_rule(self, entries: list, exact: list | None = None, name: str = "") -> dict:
        """References about to be cited anew (Insert Citation, a dropped or pasted citation, a document's
        own reference cited again), with the citing rule: a preprint whose published paper is known is
        cited as the paper (Settings: "Cite the published paper when a preprint has one"; off, or an
        index in exact (picked as the preprint on purpose): as it is). A paper known only from a finding
        is added and linked first (one checkpoint, Undo on the notice). {"entries": what to cite, in the
        same order, "swaps": [{"index", "preprint": {"key", "label", "entry"}, "paper": {"key", "label",
        "journal", "year"}, "added"}], "undo": token | None, "failed": [{"key", "error"}]}."""
        entries = [e for e in entries or [] if isinstance(e, dict)]
        out = {"entries": [dict(e) for e in entries], "swaps": [], "undo": None, "failed": []}
        if not self.enabled() or not self.cite_published():
            return out
        libs = self.libraries()
        if not libs:
            return out
        skip = {int(i) for i in exact or []}
        found = []
        for i, e in enumerate(entries):
            if i in skip or not e.get("id"):
                continue
            m = self._published_of(e, libs)
            if m is not None:
                found.append((i, e, m))
        # (papers known only as findings: added and linked first, one checkpoint per library)
        for lib_id in {m["lib"].id for _i, _e, m in found if m["kind"] == "finding"}:
            lib = self.library(lib_id)
            todo = [(i, e, m) for i, e, m in found if m["lib"].id == lib_id and m["kind"] == "finding"]
            for _i, _e, m in todo:
                self._look_up(lib, m)
            made = []
            with lib.lock():
                for i, e, m in todo:
                    if m.get("error"):
                        out["failed"].append({"key": e["id"], "error": m["error"]})
                        continue
                    new = m["paper"] is None
                    try:
                        m["paper"] = preprints.link(lib, m["preprint"]["id"], paper=m["paper"], csl=m.get("csl"), by=self.user())
                    except LibraryError as exc:
                        out["failed"].append({"key": e["id"], "error": str(exc)})
                        m["error"] = str(exc)
                        continue
                    m["added"] = new
                    made.append(m)
                sha = None
                if made:
                    message = (f"Added and linked the published paper of {who_year(made[0]['preprint']['csl'])}" if len(made) == 1
                               else f"Added and linked the published papers of {len(made)} preprints")
                    sha = lib.checkpoint(message, by=self.user())
            self._changed(lib)
            if sha:
                out["undo"] = uuid.uuid4().hex[:12]
                self._undo[out["undo"]] = {"library": lib.id, "checkpoint": sha, "message": message}
        for i, e, m in found:
            if m.get("error") or m["paper"] is None:
                continue
            paper, pc = m["paper"], m["paper"].get("csl") or {}
            out["entries"][i] = self.entry(m["lib"], paper)
            out["swaps"].append({"index": i, "preprint": {"key": e["id"], "label": who_year(e), "entry": e},
                                 "paper": {"key": paper["key"], "label": who_year(pc), "journal": rfmt.plain(pc.get("container-title")),
                                           "year": str(rfmt.year_of(pc) or "")}, "added": bool(m.get("added"))})
        return out

    # Show in archive (4.5) ------------------------------------------------------------------------------

    def show(self, lib_id: str, ref_id: str) -> dict:
        """archive brought forward at this reference: through its channel when it's running, else by
        its link (archive://ref/...), which starts it."""
        reply = applink.send("archive", {"action": "show", "library": lib_id, "id": ref_id})
        if reply is not None:
            return {"ok": bool(reply.get("ok")), "error": reply.get("error")}
        if applink.open_ref_url(applink.ref_url(lib_id, ref_id)):
            return {"ok": True, "started": True}
        return {"ok": False, "error": "archive isn't installed on this computer, or couldn't be started."}


def rfmt_n(n: int) -> str:
    return f"{n} reference" + ("" if n == 1 else "s")


def who_year(csl: dict) -> str:
    who = rfmt.authors_short(csl) or (rfmt.plain(csl.get("title")) or "a reference")[:40]
    y = rfmt.year_of(csl)
    return f"{who} {y}" if y else who
