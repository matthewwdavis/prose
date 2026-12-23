"""Zotero and Paperpile kept in step (References ▸ Sync Zotero and Paperpile): every paper in one
library is added to the other. Nothing is ever removed from either.

- The same paper: the same DOI, else the same title and year (one copy may lack a DOI). A preprint
  and its published version have different DOIs, so both are kept, in both. A library's own
  duplicates are left as they are, and a paper without a title or DOI can't be matched, so it's
  skipped (and said).
- Into Zotero: Paperpile's own BibTeX entries for the papers Zotero lacks go to Zotero's importer
  through its connector, as Zotero's browser extension saves papers, into the collection selected
  in Zotero (Zotero must be open), a few at a time.
- Into Paperpile: Paperpile takes papers only from a file, so the papers it lacks are written from
  Zotero's own BibTeX export to a file to upload in Paperpile (Add Papers ▸ Upload).
"""
from __future__ import annotations

import json
import re
import unicodedata
import urllib.error
import urllib.request
import uuid

CONNECTOR = "http://127.0.0.1:23119/connector"
BATCH = 25   # papers per import into Zotero


def _norm(s: str) -> str:
    """A title for matching: no HTML, accents, apostrophes (straight or curly), case or punctuation."""
    s = re.sub(r"<[^>]+>", " ", s or "")
    s = re.sub(r"['\u2018\u2019`\u00b4]", "", s)
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _year(item: dict) -> str:
    parts = (item.get("issued") or {}).get("date-parts") if isinstance(item.get("issued"), dict) else None
    return str(parts[0][0]) if parts and parts[0] and parts[0][0] else ""


def doi(item: dict) -> str:
    """A paper's DOI, lower case: its DOI field, else one in its link, note or publisher (an entry
    that's only a publisher's link, onlinelibrary.wiley.com/doi/epdf/10.1046/..., which pandoc
    reads from howpublished into publisher). Only its ASCII letters are folded (labapp's
    ids.ascii_lower): a character outside ASCII that looks like one ("K", the Kelvin sign) is
    another DOI, never the same paper."""
    from .refprep import doi_key   # (prose's one rule for "the same DOI")
    d = doi_key(item.get("DOI"))
    if not d:
        m = re.search(r"\b(10\.\d{4,9}/[^\s\"<>{}]+)", " ".join(str(item.get(k) or "") for k in ("URL", "note", "publisher")))
        d = doi_key(m.group(1)) if m else ""
    return d


def title_key(item: dict) -> tuple:
    return (_norm(item.get("title", "")), _year(item))


def compare(paperpile: list[dict], zotero: list[dict]) -> dict:
    """What each library lacks: {"both", "to_zotero" (Paperpile items), "to_paperpile" (Zotero
    items, each with its "_zotero_key"), "skipped" (titles of papers that can't be matched)}."""
    def index(items):
        dois, titles = set(), set()
        for it in items:
            if doi(it):
                dois.add(doi(it))
            if title_key(it)[0]:
                titles.add(title_key(it))
        return dois, titles

    def missing(items, other):
        dois, titles = index(other)
        out, seen, skipped, both = [], set(), [], 0
        for it in items:
            ident = doi(it) or title_key(it)
            if not doi(it) and not title_key(it)[0]:
                skipped.append(it.get("id") or "(no title)")
                continue
            if ident in seen:
                continue   # (the library's own duplicate)
            seen.add(ident)
            if (doi(it) and doi(it) in dois) or (title_key(it)[0] and title_key(it) in titles):
                both += 1
            else:
                out.append(it)
        return out, skipped, both
    to_zotero, skipped_p, both = missing(paperpile, zotero)
    to_paperpile, skipped_z, _ = missing(zotero, paperpile)
    return {"both": both, "to_zotero": to_zotero, "to_paperpile": to_paperpile, "skipped": skipped_p + skipped_z}


def bibtex_entries(text: str) -> dict[str, str]:
    """A BibTeX file's entries by key: {"Lindqvist2015-ab": "@article{Lindqvist2015-ab, ...}"}."""
    starts = [(m.start(), m.group(1)) for m in re.finditer(r"^@\w+\s*\{\s*([^,\s]+)\s*,", text, re.M)]
    out = {}
    for i, (at, key) in enumerate(starts):
        end = starts[i + 1][0] if i + 1 < len(starts) else len(text)
        out[key] = text[at:end].strip() + "\n"
    return out


# Zotero
def _connector(path: str, body: bytes, content_type: str, timeout: float = 120) -> tuple[int, bytes]:
    req = urllib.request.Request(f"{CONNECTOR}{path}", data=body, method="POST",
                                 headers={"Content-Type": content_type, "X-Zotero-Connector-API-Version": "3"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


def _connector_listening(timeout: float = 0.5) -> bool:
    """Whether anything is listening on Zotero's connector port. Asked first because Windows takes
    about 2 s to refuse a connection to a closed local port (it tries twice more), and Add by DOI's
    box waits for the answer; an open Zotero accepts in a millisecond."""
    import socket
    from urllib.parse import urlsplit
    where = urlsplit(CONNECTOR)
    try:
        with socket.create_connection((where.hostname, where.port), timeout=timeout):
            return True
    except OSError:
        return False


def zotero_target() -> str | None:
    """Where Zotero will put imported papers ("My Library", or "Mutation" in My Library), or None
    if Zotero isn't open."""
    if not _connector_listening():
        return None
    try:
        status, body = _connector("/getSelectedCollection", b"{}", "application/json", timeout=5)
    except (urllib.error.URLError, OSError, TimeoutError):
        return None
    if status != 200:
        return None
    got = json.loads(body or b"{}")
    lib, name = got.get("libraryName") or "My Library", got.get("name") or ""
    return lib if not got.get("id") or name == lib else f"{name} (in {lib})"


def add_to_zotero(entries: list[str], progress=None) -> dict:
    """Paperpile's BibTeX entries into Zotero, BATCH at a time (a batch that fails is tried paper by
    paper, so one bad entry doesn't stop the rest). {"added", "failed" (the entries' first lines)}."""
    added, failed = 0, []

    def send(chunk: list[str]) -> int | None:
        # (each import is a save session of its own in Zotero: without an id of its own, the second
        # import collides with the first's session and Zotero answers 409 SESSION_EXISTS)
        session = uuid.uuid4().hex
        status, body = _connector(f"/import?session={session}", "\n".join(chunk).encode("utf-8"), "text/plain")
        if status not in (200, 201):
            return None
        try:
            return len(json.loads(body or b"[]"))
        except ValueError:
            return len(chunk)
    for i in range(0, len(entries), BATCH):
        if progress:
            progress.check()   # (Cancel: stops between batches; what's added stays added)
            progress.part(i / max(1, len(entries)), step=f"Adding papers to Zotero: {i} of {len(entries)}")
        chunk = entries[i:i + BATCH]
        got = send(chunk)
        if got is None:
            for one in chunk:
                n = send([one])
                if n is None:
                    failed.append(one.splitlines()[0])
                else:
                    added += n
        else:
            added += got
    if progress:
        progress.part(1, step=f"Added {added} papers to Zotero")
    return {"added": added, "failed": failed}


def zotero_bibtex(api_get, keys: list[str]) -> str:
    """Zotero's own BibTeX for some of its items (by item key), 50 at a time."""
    out = []
    for i in range(0, len(keys), 50):
        out.append(api_get(f"/users/0/items?itemKey={','.join(keys[i:i + 50])}&format=bibtex"))
    return "\n".join(t.strip() for t in out if t.strip()) + "\n"
