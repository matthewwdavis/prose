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
  myself" asks first instead). The document itself isn't changed by opening it.

Combine merges two copies' references by paper (labapp.references.documents.merge_entries): the same
paper under another key is cited by this document's key; two papers under one key: the incoming one
is renamed key-2, and the report says so.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import time
import uuid

from ._labapp import applink
from ._labapp.references import documents, locate, match
from ._labapp.references import format as rfmt
from ._labapp.references.index import Index
from ._labapp.references.store import Library, LibraryError
from .constants import CACHE_DIR

_AT_KEY = re.compile(r"@([A-Za-z0-9_](?:[\w:.\-/]*\w)?)")   # (a key as a citation shows it: @Lee2020-ab)
REFRESH_EVERY = 3.0   # seconds between looks at whether a library changed (an index brought up to date)


def _plain_name(name: str) -> str:
    return (name or "").strip() or "this document"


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

    def auto_add(self) -> bool:
        return self.prefs_get().get("archive_add_auto", True) is not False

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
        """What a document carries of a reference cited from a library."""
        return documents.carried(ref, lib.id, by=self.user() or None)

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
        return [s for _, _, s in scored[:limit]]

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
                    hit = self.summary(lib, ref)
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
        "close": [...], "missing": [keys], "added": [...], "undo": token | None, "aliased": n, "target"}."""
        out = {"libraries": 0, "known": {}, "differs": [], "close": [], "missing": [], "added": [], "undo": None,
               "aliased": 0, "target": None, "who": None}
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
        aliases: dict[str, list] = {}
        for entry in references or []:
            if not isinstance(entry, dict) or not entry.get("id"):
                continue
            key = entry["id"]
            lib, ref, how = self.find(entry, libs)
            if ref is None:
                out["missing"].append(key)
                continue
            info = {"library": lib.id, "id": ref["id"], "how": how, "libraryName": self.name_of(lib.id), "refKey": ref["key"]}
            if how == "close":
                out["close"].append({"key": key, **info, "mine": self.summary(lib, ref)})
                continue
            out["known"][key] = info
            if key != ref["key"] and key not in (ref.get("aliases") or []):
                aliases.setdefault(lib.id, []).append((ref["id"], key))
            diff = documents.differences(entry, ref.get("csl") or {})
            if diff and kept.get(f"{lib.id}/{ref['id']}") != self._fingerprint(entry, ref.get("csl") or {}):
                out["differs"].append({"key": key, "library": lib.id, "id": ref["id"], "fields": diff,
                                       "mine": {**self.entry(lib, ref), "id": key}, "libraryName": info["libraryName"]})
        # (the document's keys become aliases of the references it cites them by: 4.7 rule 3)
        for lib_id, pairs in aliases.items():
            lib = self.library(lib_id)
            n = 0
            with lib.lock():
                for rid, key in pairs:
                    if lib.by_key(key) is not None:
                        continue   # (another of this library's references is cited by that key)
                    ref = lib.get(rid)
                    lib.change(rid, aliases=list(ref.get("aliases") or []) + [key])
                    n += 1
                if n:
                    lib.checkpoint(f"{rfmt_n(n).capitalize()} gained the keys “{_plain_name(name)}” cites them by", by=self.user())
            out["aliased"] += n
            self._changed(lib)
        if out["missing"] and self.auto_add():
            got = self.add_missing(references, out["missing"], settings, name)
            out.update(added=got["added"], undo=got["undo"], target=got["target"], who=got["who"])
            for a in got["added"]:
                out["known"][a["key"]] = {"library": a["library"], "id": a["id"], "how": "added", "libraryName": a["libraryName"], "refKey": a["refKey"]}
            out["missing"] = [k for k in out["missing"] if k not in {a["key"] for a in got["added"]}]
        return out

    def add_missing(self, references: list, keys: list, settings: dict, name: str = "") -> dict:
        """The document's references with these keys added to the reader's library, in the document's
        folder (4.7 rule 4), as one checkpoint Undo takes back. {"added": [{"key", "library", "id",
        "refKey"}], "undo": token, "target", "who": the name(s) that cited them, when the document says}."""
        wanted = [e for e in references or [] if isinstance(e, dict) and e.get("id") in set(keys or [])]
        out = {"added": [], "undo": None, "target": None, "who": None}
        if not wanted:
            return out
        t = self.target(settings, name)
        if t is None:
            return out
        lib = self.library(t["library"])
        by = sorted({str(e.get("_cited_by")) for e in wanted if e.get("_cited_by")})
        doc = _plain_name(name)
        with lib.lock():
            for entry in wanted:
                ref, how = match.find(lib, entry)   # (added meanwhile, by another document of the same paper)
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
        got = lib.revert(u["checkpoint"], message=f"Undid: {u['message']}", by=self.user())
        self._changed(lib)
        return {"ok": True, "refs": got["refs"]}

    # Same paper, different details (4.7 rule 5) -------------------------------------------------------------

    def use_mine(self, key: str, lib_id: str, ref_id: str) -> dict:
        """Use Mine: the library's details for the document's entry, still cited by the document's key."""
        lib = self.library(lib_id)
        ref = lib.get(ref_id) if lib is not None else None
        if ref is None:
            return {"error": "That reference isn't in your library any more."}
        return {"entry": {**self.entry(lib, ref), "id": key}}

    def keep_theirs(self, entry: dict, lib_id: str, ref_id: str) -> dict:
        """Use Theirs: the document keeps its details, and prose stops saying they differ (until either changes)."""
        lib = self.library(lib_id)
        ref = lib.get(ref_id) if lib is not None else None
        if ref is None:
            return {"ok": False}
        kept = self._kept()
        kept[f"{lib_id}/{ref_id}"] = self._fingerprint(entry, ref.get("csl") or {})
        self.prefs_set({"archive_kept": kept})
        return {"ok": True}

    def update_library(self, entry: dict, lib_id: str, ref_id: str, name: str = "") -> dict:
        """Update My Library: the document's details written into the library's reference (its notes,
        abstract and the rest kept), as a checkpoint Undo takes back."""
        lib = self.library(lib_id)
        if lib is None or lib.get(ref_id) is None:
            return {"error": "That reference isn't in your library any more."}
        with lib.lock():
            ref = lib.get(ref_id)
            csl = dict(ref.get("csl") or {})
            theirs = documents.for_library(entry)
            for f in documents.COMPARED:
                if theirs.get(f) not in (None, "", [], {}):
                    csl[f] = theirs[f]
            lib.change(ref_id, csl=csl)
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
        got = self.add_missing([entry], [entry.get("id")], settings, name)
        return got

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
