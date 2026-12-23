"""Citations: searching the reference managers in use, and turning entries into CSL JSON.

Sources:
  archive    the person's archive libraries (archivelink.py: read through labapp.references, so
             archive needn't be open), searched first
  Zotero     its local API (Zotero 7 or later, with Settings > Advanced > "Allow other applications
             on this computer to communicate with Zotero"), while Zotero is open
  Paperpile  the private BibTeX link it keeps up to date (Workflows and Integrations > BibTeX)
  .bib files any others, re-read when they change

A cited entry is copied into the document (references.json in the .prose file), so the document
opens complete on another computer and cites the same thing even if the library changes.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

from . import bibtexin
from .constants import CACHE_DIR

ZOTERO = "http://127.0.0.1:23119/api"
PAPERPILE_REFRESH = 600   # seconds between downloads of a BibTeX link that doesn't say when it changed
CHECK_EVERY = 60          # seconds between "has it changed?" checks of one that does (Paperpile, GitHub)


def source_url(url: str) -> str:
    """The address prose downloads for a BibTeX link: a file's GitHub page
    (github.com/<user>/<repo>/blob/<branch>/<file>) becomes the file itself
    (raw.githubusercontent.com/...); anything else is used as it is."""
    url = (url or "").strip()
    m = re.match(r"^https?://(?:www\.)?github\.com/([^/]+)/([^/]+)/(?:blob|raw)/(.+?)(?:\?.*)?$", url)
    return f"https://raw.githubusercontent.com/{m.group(1)}/{m.group(2)}/{m.group(3)}" if m else url


def _ascii(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()


def make_key(item: dict) -> str:
    """A citation key like li2009fast: first author, year, first word of the title."""
    authors = item.get("author") or item.get("editor") or []
    family = _ascii((authors[0].get("family") or authors[0].get("literal") or "") if authors else "anon")
    year = ""
    issued = item.get("issued", {}).get("date-parts") if isinstance(item.get("issued"), dict) else None
    if issued and issued[0]:
        year = str(issued[0][0])
    words = [w for w in re.findall(r"[A-Za-z]+", _ascii(item.get("title", ""))) if len(w) > 3 and w.lower() not in ("with", "from", "that", "this")]
    key = re.sub(r"[^a-z0-9]", "", f"{family.lower()}{year}{words[0].lower() if words else ''}")
    return key or "ref"


def zotero_key(item: dict) -> str:
    """A citation key for a Zotero item, which has none of its own: li2009fast, with a short tag
    from its DOI (else its title and year), so the same paper entered twice gets the same key and
    two papers that would read alike (same first author, year and first word) don't."""
    issued = item.get("issued", {}).get("date-parts") if isinstance(item.get("issued"), dict) else None
    # (exactly as since 0.1.0, so no document's keys change: labapp's keys.prose_zotero_key makes the same
    # key for every item, test_citations. A DOI with a lookalike character outside ASCII can share a
    # plain DOI's tag here; the audit never confirms such a DOI, labapp's doi-form)
    ident = (item.get("DOI") or f"{item.get('title', '')}|{issued[0][0] if issued and issued[0] else ''}").strip().lower()
    return f"{make_key(item)}-{hashlib.sha1(ident.encode('utf-8')).hexdigest()[:4]}"


def zotero_csl(value) -> dict:
    """An item's CSL JSON from Zotero: Zotero 7's local API gives it as JSON text holding a list
    of one item; its web API, as the item itself. {} if neither."""
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            return {}
    if isinstance(value, list):
        value = value[0] if value else {}
    return value if isinstance(value, dict) else {}


def summary(item: dict, source: str) -> dict:
    """What the citation picker lists for an entry."""
    authors = item.get("author") or []
    names = [a.get("family") or a.get("literal") or "" for a in authors]
    who = names[0] + (" et al." if len(names) > 2 else f" & {names[1]}" if len(names) == 2 else "") if names else ""
    issued = item.get("issued", {}).get("date-parts") if isinstance(item.get("issued"), dict) else None
    return {"key": item.get("id") or make_key(item), "title": item.get("title", ""), "authors": who,
            "year": str(issued[0][0]) if issued and issued[0] else "", "journal": item.get("container-title", ""),
            "source": source, "csl": item}


# Searching: a word from the title or any author's name finds a paper, in any order, part of a
# word too ("polyp" finds polyploidy), without accents ("Muller" finds Müller, "Bradai" Bradaï),
# with the year, the journal, the DOI or the citation key; "et al.", "and", commas and the like
# don't get in the way ("Smith et al., 2020"). The best matches come first: a surname or a whole
# word before a word's start before a part of one.
_FOLD = str.maketrans({"ß": "ss", "æ": "ae", "Æ": "ae", "œ": "oe", "Œ": "oe", "ø": "o", "Ø": "o", "ł": "l",
                       "Ł": "l", "đ": "d", "Đ": "d", "ð": "d", "þ": "th", "ı": "i", "'": "", "’": "", "‘": "",
                       "ʼ": "", "`": "", "´": ""})
_FILLER = {"et", "al", "and", "eg", "see", "cf"}
_DOI = re.compile(r"\b(10\.\d{4,9}/\S+)", re.I)
# (each field's weight: a whole word, a word's start, a part of a word)
_WEIGHTS = {"name": (12, 8, 2), "given": (5, 4, 1), "year": (10, 0, 0), "title": (6, 4, 2),
            "journal": (4, 3, 1), "key": (5, 4, 2), "doi": (6, 6, 3), "other": (2, 1, 1)}


def fold(s) -> str:
    """Text as searching compares it: lower case, no accents, apostrophes taken out (D’Amico,
    DAmico and D'Amico are the same)."""
    s = unicodedata.normalize("NFKD", str(s or "").translate(_FOLD))
    return "".join(ch for ch in s if not unicodedata.combining(ch)).lower().translate(_FOLD)


def _words(s: str) -> list[str]:
    return re.findall(r"[^\W_]+", fold(s))


def parse_query(q: str) -> dict | None:
    """A search's words (folded, the fillers left out) and a DOI in it; None for nothing to find."""
    q = (q or "").strip()
    if not q:
        return None
    m = _DOI.search(q)
    if m:
        return {"doi": fold(m.group(1)).rstrip(".,;)"), "words": []}
    words = [w for w in _words(q) if w not in _FILLER]
    if not words:
        words = _words(q)
    return {"doi": None, "words": words} if words else None


def _fields(item: dict) -> list[tuple[str, list[str]]]:
    """An entry's words by field (searching's haystack)."""
    out = []
    people = (item.get("author") or []) + (item.get("editor") or [])
    names, given = [], []
    for a in people:
        if not isinstance(a, dict):
            continue
        fam = " ".join(str(a.get(k) or "") for k in ("non-dropping-particle", "family", "literal"))
        ws = _words(fam)
        names += ws
        if len(ws) > 1:
            names.append("".join(ws))   # (Sánchez-Romero as one word too)
        given += _words(a.get("given") or "")
    out.append(("name", names))
    out.append(("given", given))
    issued = item.get("issued", {}).get("date-parts") if isinstance(item.get("issued"), dict) else None
    year = str(issued[0][0]) if issued and issued[0] and issued[0][0] else ""
    if not year and isinstance(item.get("issued"), dict):
        year = (re.findall(r"\d{4}", str(item["issued"].get("raw") or item["issued"].get("literal") or "")) or [""])[0]
    out.append(("year", [year] if year else []))
    out.append(("title", _words(f"{item.get('title') or ''} {item.get('title-short') or ''}")))
    out.append(("journal", _words(" ".join(str(item.get(k) or "") for k in ("container-title", "container-title-short", "collection-title", "event-title")))))
    out.append(("key", _words(item.get("id") or "") + [fold(item.get("id") or "")]))
    out.append(("doi", [fold(item.get("DOI") or "")] if item.get("DOI") else []))
    kw = item.get("keyword") or ""
    out.append(("other", _words(f"{kw if isinstance(kw, str) else ' '.join(map(str, kw))} {item.get('PMID') or ''} {item.get('publisher') or ''}")))
    return out


_PREPARED: dict = {}   # id(entry) -> (entry, its _fields): each entry's words worked out once


def _fields_of(item: dict) -> list[tuple[str, list[str]]]:
    got = _PREPARED.get(id(item))
    if got is not None and got[0] is item:
        return got[1]
    if len(_PREPARED) > 50000:
        _PREPARED.clear()
    fields = _fields(item)
    _PREPARED[id(item)] = (item, fields)
    return fields


def match_score(query, item: dict) -> int:
    """How well an entry matches a search (parse_query's, or its text): 0 for not at all; every
    word of the search has to be in the entry somewhere."""
    if isinstance(query, str):
        query = parse_query(query)
    if not query or not isinstance(item, dict):
        return 0
    fields = _fields_of(item)
    if query["doi"]:
        doi = next((ws[0] for f, ws in fields if f == "doi" and ws), "")
        return 50 if doi and (doi == query["doi"] or query["doi"] in doi) else 0
    total = 0
    for w in query["words"]:
        best = 0
        for field, ws in fields:
            whole, start, part = _WEIGHTS[field]
            for x in ws:
                if x == w:
                    got = whole
                elif x.startswith(w):
                    got = start
                elif w in x:
                    got = part
                else:
                    continue
                if got > best:
                    best = got
        if not best:
            return 0
        total += best
    return total


class Citations:
    def __init__(self, prefs_get, prefs_set=None):
        self.prefs_get = prefs_get     # () -> the user's settings
        from .archivelink import Archive
        self.archive = Archive(prefs_get, prefs_set)   # (archive's libraries: searched first)
        self.lock = threading.Lock()
        self.paperpile: dict = {"url": None, "items": [], "fetched": 0.0, "error": None, "etag": None,
                                "modified": None, "changed": None, "text": ""}
        self.bibs: dict = {}           # path -> (mtime, items)
        # (prose's copy of Zotero's library, searched as Paperpile's is: _zotero_library)
        self.zotero: dict = {"items": [], "version": None, "checked": 0.0, "fetched": 0.0, "busy": False}

    # 1. Zotero
    def _zotero(self, path: str, query: dict | None = None, timeout: float = 2.0):
        url = f"{ZOTERO}{path}" + (("?" + urllib.parse.urlencode(query, doseq=True)) if query else "")
        req = urllib.request.Request(url, headers={"Zotero-API-Version": "3"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read() or b"null")

    def _zotero_text(self, path: str, timeout: float = 30.0) -> str:
        req = urllib.request.Request(f"{ZOTERO}{path}", headers={"Zotero-API-Version": "3"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read().decode("utf-8", "replace")

    def zotero_items(self) -> list[dict]:
        """Every paper in My Library (not its attachments and notes), as CSL JSON with its Zotero
        item key in "_zotero_key"."""
        out, start = [], 0
        while True:
            page = self._zotero(f"/users/0/items/top", {"limit": 100, "start": start, "include": "csljson,data"}, timeout=30.0) or []
            for it in page:
                if it.get("data", {}).get("itemType") in ("attachment", "note", "annotation"):
                    continue
                csl = zotero_csl(it.get("csljson"))
                if csl:
                    out.append({**csl, "_zotero_key": it.get("key")})
            if len(page) < 100:
                return out
            start += 100

    def _zotero_version(self) -> str | None:
        """The library's version, as Zotero says it (Last-Modified-Version), or None if it doesn't."""
        req = urllib.request.Request(f"{ZOTERO}/users/0/items/top?limit=1", headers={"Zotero-API-Version": "3"})
        with urllib.request.urlopen(req, timeout=2.0) as resp:
            resp.read()
            return resp.headers.get("Last-Modified-Version")

    def _zotero_library(self) -> list[dict]:
        """Every paper in Zotero's My Library, as prose last read it: read again in the background
        a minute after the last look, when Zotero says the library has changed (or every 10 minutes
        if it doesn't say). Zotero's own search only looks in titles, names and years, word for
        word; searching this copy finds papers the way the other sources' are found (match_score)."""
        z = self.zotero
        with self.lock:
            if z["busy"] or time.time() - z["checked"] < CHECK_EVERY:
                return z["items"]
            z["busy"] = True
            z["checked"] = time.time()
        threading.Thread(target=self._zotero_read, daemon=True).start()
        return z["items"]

    def _zotero_read(self) -> None:
        z = self.zotero
        try:
            version = self._zotero_version()
            unchanged = version is not None and version == z["version"]
            recent = version is None and time.time() - z["fetched"] < PAPERPILE_REFRESH
            if z["items"] and (unchanged or recent):
                return
            items = [{**it, "id": zotero_key(it)} for it in self.zotero_items()]   # (keyed as Zotero's papers are cited)
            with self.lock:
                z.update(items=items, version=version, fetched=time.time())
        except (urllib.error.URLError, TimeoutError, OSError, ValueError):
            pass   # (Zotero not open: the last copy is kept)
        finally:
            z["busy"] = False

    def zotero_status(self) -> str:
        try:
            self._zotero("/users/0/items", {"limit": 1})
            return "connected"
        except urllib.error.HTTPError as exc:
            return "turn on the local API" if exc.code in (403, 404) else f"error {exc.code}"
        except (urllib.error.URLError, TimeoutError, OSError):
            return "not running"

    def zotero_search(self, q: str, limit: int = 25) -> list[dict]:
        try:
            got = self._zotero("/users/0/items", {"q": q, "qmode": "titleCreatorYear", "limit": limit,
                                                  "include": "csljson,data"}, timeout=4.0)
        except (urllib.error.URLError, TimeoutError, OSError, ValueError):
            return []
        out = []
        for it in got or []:
            data = it.get("data", {})
            if data.get("itemType") in ("attachment", "note", "annotation"):
                continue
            csl = zotero_csl(it.get("csljson"))
            if not csl:
                continue
            csl = {**csl, "id": zotero_key(csl)}
            if any(r["key"] == csl["id"] for r in out):
                continue   # (the same paper twice in the library)
            out.append(summary(csl, "Zotero"))
        return out

    # 2. A BibTeX link: Paperpile's private link (or a GitHub file's), kept up to date. When the
    #    server says when the file last changed (Paperpile and GitHub do), prose asks every minute
    #    whether it has, and downloads it only then; otherwise it downloads it every 10 minutes.
    def _paperpile_items(self, force: bool = False) -> list[dict]:
        url = source_url(self.prefs_get().get("paperpile_url") or "")
        if not url:
            return []
        cache = os.path.join(CACHE_DIR, "paperpile.json")
        with self.lock:
            p = self.paperpile
            if p["url"] != url:
                p.update(url=url, items=[], fetched=0.0, error=None, etag=None, modified=None, changed=None, text="")
                if os.path.exists(cache):
                    try:
                        saved = json.load(open(cache, encoding="utf-8"))
                        if saved.get("url") == url:
                            items = saved.get("items", [])
                            if saved.get("reader") != bibtexin.READER and saved.get("text"):
                                # (read by an older reader, pandoc's, which lower-cased titles: read again)
                                items = bibtexin.read(saved["text"])
                            p.update(items=items, fetched=saved.get("fetched", 0.0),
                                     etag=saved.get("etag"), modified=saved.get("modified"), changed=saved.get("changed"),
                                     text=saved.get("text", ""))
                    except (OSError, ValueError):
                        pass
            every = CHECK_EVERY if (p.get("etag") or p.get("modified")) else PAPERPILE_REFRESH
            if force or time.time() - p["fetched"] > every:
                self._download(p, url, conditional=not force and bool(p["items"]))
                if p["error"] is None:
                    os.makedirs(CACHE_DIR, exist_ok=True)
                    json.dump({**{k: p.get(k) for k in ("url", "items", "fetched", "etag", "modified", "changed", "text")},
                               "reader": bibtexin.READER}, open(cache, "w", encoding="utf-8"))
            return p["items"]

    def _download(self, p: dict, url: str, conditional: bool) -> None:
        """Fetch the BibTeX link (only if changed, when conditional); the last good copy is kept
        if it fails, with the reason in p["error"]."""
        headers = {}
        if conditional and p.get("etag"):
            headers["If-None-Match"] = p["etag"]
        if conditional and p.get("modified"):
            headers["If-Modified-Since"] = p["modified"]
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=15) as resp:
                text = resp.read().decode("utf-8", "replace")
                etag, modified = resp.headers.get("ETag"), resp.headers.get("Last-Modified")
            looks_like_bibtex = "@" in text or not text.strip()
            if text.lstrip().startswith("<") or not looks_like_bibtex:
                raise ValueError("That address gives a web page, not a BibTeX file."
                                 + (" For GitHub, use the file's page or its Raw link." if "github" in url else ""))
            p["items"] = bibtexin.read(text) if text.strip() else []
            p.update(etag=etag, modified=modified, changed=time.time(), error=None, text=text)
        except urllib.error.HTTPError as exc:
            if exc.code == 304:   # (not changed since the last download)
                p["error"] = None
            elif exc.code == 404 and "github" in url:
                p["error"] = ("GitHub says there's no file there. If the repository is private, prose can't read it: "
                              "use Paperpile's private link, or a public repository.")
            else:
                p["error"] = f"the server said {exc.code} {exc.reason}"
        except Exception as exc:   # noqa: BLE001 (keep the last good copy)
            p["error"] = str(exc)
        p["fetched"] = time.time()

    def refresh(self) -> dict:
        """References ▸ Sources ▸ Update Now: download the BibTeX link again, now."""
        self._paperpile_items(force=True)
        return self.status()

    # 3. .bib files
    def _bib_items(self) -> list[tuple[str, dict]]:
        out = []
        for path in self.prefs_get().get("bib_files") or []:
            try:
                mtime = os.path.getmtime(path)
            except OSError:
                continue
            cached = self.bibs.get(path)
            if not cached or cached[0] != mtime:
                try:
                    items = bibtexin.read(open(path, encoding="utf-8", errors="replace").read())
                except Exception:   # noqa: BLE001 (an unreadable file is skipped)
                    items = []
                self.bibs[path] = cached = (mtime, items)
            out += [(os.path.basename(path), it) for it in cached[1]]
        return out

    # 4. Every reference in Paperpile's link and the .bib files, each once (by DOI, else key)
    def library(self, force: bool = False) -> list[dict]:
        from .refprep import doi_key
        out, seen = [], set()
        for it in self._paperpile_items(force) + [it for _, it in self._bib_items()]:
            k = doi_key(it.get("DOI")) or it.get("id")   # (prose's one rule for the same DOI: refprep.doi_key)
            if k and k not in seen:
                seen.add(k)
                out.append(it)
        return out

    # 5. Searching all of them
    def status(self) -> dict:
        self._paperpile_items()
        self._zotero_library()   # (Insert Citation asks first: Zotero's library read while the search is typed)
        p = self.paperpile
        try:
            archive = self.archive.status()
        except Exception as exc:   # noqa: BLE001 (archive's libraries unreadable: the other sources still)
            archive = {"enabled": self.archive.enabled(), "libraries": [], "error": str(exc)}
        return {"archive": archive, "zotero": self.zotero_status(),
                "paperpile": ("not set up" if not p.get("url")
                              else f"{len(p['items'])} references" + (f" (last download failed: {p['error']})" if p.get("error") else "")),
                "paperpileCount": len(p["items"]) if p.get("url") else None,
                "paperpileChecked": p.get("fetched") or None,     # when prose last asked
                "paperpileChanged": p.get("changed") or None,     # when it last got a new copy
                "paperpileError": p.get("error"),
                "bib_files": list(self.prefs_get().get("bib_files") or [])}

    def search(self, q: str, limit: int = 60) -> list[dict]:
        """Every source's entries that match (match_score): the archive libraries' first (the best
        matches first among them), then Zotero's (its own search, and prose's over its whole library
        once that has been read), Paperpile's and the .bib files', the best matches first. A paper
        found in an archive library isn't listed again from another source (the same DOI)."""
        query = parse_query(q)
        if not query:
            return []
        try:
            first = self.archive.search(q, limit)
        except Exception as exc:   # noqa: BLE001 (archive's libraries unreadable: the other sources still)
            print(f"Couldn't search the archive libraries: {exc}", flush=True)
            first = []
        # (a preprint archive lists under its published paper isn't listed again from another source either)
        dois = {fold(x["csl"].get("DOI")) for it in first for x in [it, *(it.get("preprints") or [])] if x["csl"].get("DOI")}
        scored = []
        seen = set()
        for it in self.zotero_search(q):   # (Zotero's own answer, while prose's copy of the library is read)
            seen.add(it["key"])
            scored.append((match_score(query, it["csl"]) or 1, len(scored), it))
        for csl in self._zotero_library():
            if csl.get("id") in seen:
                continue
            score = match_score(query, csl)
            if score:
                seen.add(csl.get("id"))
                scored.append((score, len(scored), summary(csl, "Zotero")))
        for name, it in [("Paperpile", it) for it in self._paperpile_items()] + self._bib_items():
            score = match_score(query, it)
            if score:
                scored.append((score, len(scored), summary(it, name)))
        scored.sort(key=lambda x: (-x[0], x[1]))
        rest = [it for _, _, it in scored if not (dois and it["csl"].get("DOI") and fold(it["csl"]["DOI"]) in dois)]
        return (first + rest)[:limit]
