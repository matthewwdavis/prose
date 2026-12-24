"""References: adding a paper by its DOI or PMID (References ▸ Add by DOI/PMID), and their health
(References ▸ Check References): the same paper twice, a retracted paper (or one with an expression
of concern), a preprint since published, and a DOI missing.

Only identifiers and titles leave this computer: a DOI to Crossref, DataCite or bioRxiv (its details, a
preprint's published version), to bioRxiv's API (bioRxiv and medRxiv preprints); a PMID to NCBI's
citation API; a reference's title to Crossref when its DOI is missing. Retractions come from the
Retraction Watch database, which Crossref publishes (updated each working day): downloaded once a
week and read as it arrives, so only a small index of retracted DOIs is kept (CACHE_DIR), never the
68 MB file."""
from __future__ import annotations

import csv
import difflib
import gzip
import json
import os
import re
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

from ._labapp.references import doifound, preprintrule, preprints
from .constants import CACHE_DIR

UA = {"User-Agent": "prose/1.0 (writing app; references check)"}
CROSSREF = "https://api.crossref.org"
BIORXIV = "https://api.biorxiv.org"
NCBI = "https://api.ncbi.nlm.nih.gov/lit/ctxp/v1"
RETRACTION_WATCH = "https://gitlab.com/crossref/retraction-watch-data/-/raw/main/retraction_watch.csv"
WEEK = 7 * 24 * 3600
DOI_RE = re.compile(r"10\.\d{4,9}/[^\s\"<>]+", re.I)
# (what a reference keeps of a record: Crossref's carries its whole reference list, licences, links…)
KEEP = ("type", "title", "author", "editor", "issued", "container-title", "container-title-short", "volume", "issue", "page",
        "article-number", "DOI", "URL", "publisher", "publisher-place", "ISBN", "ISSN", "PMID", "PMCID", "edition", "genre", "number")
CHECKS_DOI = {"article-journal", "paper-conference", "posted-content", "article", "chapter", "report"}
# (Crossref's own type names, which its CSL sometimes carries, as citation styles name them)
CSL_TYPES = {"journal-article": "article-journal", "proceedings-article": "paper-conference", "book-chapter": "chapter",
             "posted-content": "article", "monograph": "book", "edited-book": "book", "reference-book": "book",
             "dissertation": "thesis", "reference-entry": "entry", "peer-review": "review", "other": "article",
             "book-section": "chapter", "book-part": "chapter", "journal": "periodical", "component": "article"}


class LookupError_(Exception):
    pass


def _get(url: str, accept: str = "application/json", timeout: float = 20.0) -> bytes:
    req = urllib.request.Request(url, headers={**UA, "Accept": accept})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            raise LookupError_("Not found.") from exc
        raise LookupError_(f"The service said no ({exc.code}).") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise LookupError_(f"Couldn't reach it: {getattr(exc, 'reason', exc)}") from exc


def norm_doi(doi: str | None) -> str:
    """A DOI as compared: prose's one rule (refprep.doi_key: without doi.org or "doi:" before it, its
    ASCII letters in lower case only, so a lookalike such as the Kelvin sign "K" is never folded into
    it); "" for a value that isn't a DOI."""
    from .refprep import doi_key
    return doi_key(doi)


def _not_ascii(doi: str) -> str:
    """A DOI's first character outside ASCII, as it's named to a person ("K" (U+212A)), or "" (labapp's
    audit never confirms a DOI holding one: its doi-form, review S3 of 21 Dec 2026)."""
    c = next((c for c in doi if not c.isascii()), "")
    return f"“{c}” (U+{ord(c):04X})" if c else ""


def parse_id(text: str) -> tuple[str, str] | None:
    """What was typed: ("doi", "10.…"), ("pmid", "123…"), ("pmcid", "PMC…"), or None."""
    t = (text or "").strip()
    m = DOI_RE.search(t)
    if m:
        # (a doi.org address read as one, its path's %-codes with it; a DOI typed bare keeps its "%")
        lead = re.search(r"(?i)(?:https?://)?(?:www\.|dx\.)?doi\.org/$", t[:m.start()])
        return "doi", norm_doi((lead.group(0) if lead else "") + m.group(0))
    m = re.fullmatch(r"(?:pmc\s*id\s*:?\s*)?(PMC\d+)", t, re.I)
    if m:
        return "pmcid", m.group(1).upper()
    m = re.fullmatch(r"(?:pmid\s*:?\s*)?(\d{1,9})", t, re.I) or re.search(r"pubmed\.ncbi\.nlm\.nih\.gov/(\d{1,9})", t)
    if m:
        return "pmid", m.group(1)
    return None


def slim(item: dict) -> dict:
    """A record kept as a reference: the fields a citation style uses."""
    out = {k: item[k] for k in KEEP if item.get(k) not in (None, "", [])}
    if isinstance(out.get("title"), list):
        out["title"] = out["title"][0] if out["title"] else ""
    if isinstance(out.get("container-title"), list):
        out["container-title"] = out["container-title"][0] if out["container-title"] else ""
    if out.get("DOI"):
        out["DOI"] = norm_doi(out["DOI"])
    out["type"] = CSL_TYPES.get(out.get("type") or "", out.get("type") or "article-journal")
    return out


# 1. Add by DOI or PMID
def by_doi(doi: str, http=None) -> dict:
    """A DOI's record as a reference keeps it, read the way the citation audit and archive's Add by DOI
    read it (labapp lookup.registry_record): Crossref's record with the year a style cites (the print
    issue's, not the earliest online date doi.org's CSL gives), DataCite's first for DataCite's own
    prefixes (Zenodo's…), bioRxiv's for a bioRxiv DOI neither has. So a reference added here meets the
    audit as its registry gives it. Its abstract is left out (it never prints). http: a lookup.Http
    (archivelink.http(): recorded answers in tests and the self-test, never the network)."""
    from ._labapp.references import lookup as lk
    if http is None:
        from . import archivelink
        http = archivelink.http()
    try:
        rec = lk.registry_record(http, norm_doi(doi))
    except lk.NotFound as exc:
        raise LookupError_("Not found.") from exc
    except lk.Refused as exc:
        raise LookupError_("The registry asked prose to wait: try again in a while.") from exc
    except lk.Unreachable as exc:
        raise LookupError_(f"Couldn't reach it: {exc}") from exc
    except lk.LookupFailed as exc:
        raise LookupError_(str(exc) or "Not found.") from exc
    return {k: v for k, v in (rec.csl or {}).items() if k != "abstract"}


def by_pubmed(kind: str, ident: str) -> dict:
    """A PMID's or PMCID's record as CSL JSON (NCBI's citation API)."""
    raw = _get(f"{NCBI}/{'pmc' if kind == 'pmcid' else 'pubmed'}/?format=csl&id={urllib.parse.quote(ident)}", accept="*/*")
    got = json.loads(raw)
    if isinstance(got, list):
        got = got[0] if got else {}
    if not got or got.get("status") == "error":
        raise LookupError_("Not found.")
    return slim(got)


def lookup(text: str) -> dict:
    """The paper a DOI, PMID or PMCID (or a doi.org or PubMed link) names, as a reference."""
    what = parse_id(text)
    if not what:
        raise LookupError_("That isn't a DOI (10.…), a PMID (digits) or a PMCID (PMC…).")
    kind, ident = what
    if kind == "doi" and _not_ascii(ident):
        # (never looked up as the plain DOI it resembles: that may be another paper)
        raise LookupError_(f"That DOI holds a character DOIs don't use, {_not_ascii(ident)}: "
                           "copy it again from the paper or doi.org, or type it.")
    return by_doi(ident) if kind == "doi" else by_pubmed(kind, ident)


# 2. Retractions: the Retraction Watch list, a week at a time
def _rw_path() -> str:
    return os.path.join(CACHE_DIR, "retraction_watch.json.gz")


# (one reader or downloader at a time: Check References' health check and its details pass both read the
# list, the first downloading it when it's old; the other waits, then reads the fresh copy)
_rw_lock = threading.Lock()


def retractions(force: bool = False, progress=None, url: str | None = None, download: bool = True) -> dict:
    """{doi: {"nature": "Retraction" or "Expression of concern", "date", "notice"}}, from the list kept
    here, downloaded again when it's a week old (or missing); the old one kept when it can't be.
    download False: only what's kept here (or nothing). One call at a time (_rw_lock)."""
    with _rw_lock:
        return _retractions(force, progress, url, download)


_kept: dict = {}   # (the list as last read: its file's path, size and time, and what it held)


def retractions_kept() -> tuple[dict, float | None]:
    """The list as kept here, never downloaded: ({doi: entry}, when it was fetched) or ({}, None). Waits
    for a download under way (_rw_lock). Read again only when the file changed (an audit asks for each
    reference)."""
    with _rw_lock:
        path = _rw_path()
        try:
            st = os.stat(path)
        except OSError:
            return {}, None
        sig = (path, st.st_size, st.st_mtime_ns)
        if _kept.get("sig") == sig:
            return _kept["got"]
        try:
            with gzip.open(path, "rt", encoding="utf-8") as fh:
                have = json.load(fh)
        except (OSError, ValueError):
            return {}, None
        got = (have.get("dois") or {}, have.get("fetched")) if isinstance(have, dict) else ({}, None)
        _kept.clear()
        _kept.update(sig=sig, got=got)
        return got


def _retractions(force: bool, progress, url: str | None, download: bool) -> dict:
    path = _rw_path()
    have = None
    try:
        with gzip.open(path, "rt", encoding="utf-8") as fh:
            have = json.load(fh)
    except (OSError, ValueError):
        have = None
    if have and (not download or (not force and time.time() - have.get("fetched", 0) < WEEK)):
        return have["dois"]
    if not download:
        return {}
    try:
        dois = _download_retractions(url or RETRACTION_WATCH, progress)
    except LookupError_:
        if have:
            return have["dois"]
        raise
    os.makedirs(CACHE_DIR, exist_ok=True)
    tmp = path + ".tmp"
    with gzip.open(tmp, "wt", encoding="utf-8") as fh:
        json.dump({"fetched": time.time(), "dois": dois}, fh)
    os.replace(tmp, path)
    return dois


def _download_retractions(url: str, progress=None) -> dict:
    req = urllib.request.Request(url, headers=UA)
    dois: dict = {}
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            total = int(r.headers.get("Content-Length") or 0)
            seen = [0]

            def lines():
                for raw in r:
                    seen[0] += len(raw)
                    if progress and total and seen[0] % (1 << 22) < len(raw):
                        progress(f"Reading the Retraction Watch list: {seen[0] * 100 // total}%")
                    yield raw.decode("utf-8", "replace")
            for row in csv.DictReader(lines()):
                nature = (row.get("RetractionNature") or "").strip()
                if nature not in ("Retraction", "Expression of concern"):
                    continue
                doi = norm_doi(row.get("OriginalPaperDOI"))
                if not doi or doi in ("unavailable", "0"):
                    continue
                date = (row.get("RetractionDate") or "").split(" ")[0]
                us = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", date)   # (the list's month/day/year)
                if us:
                    date = f"{us.group(3)}-{int(us.group(1)):02d}-{int(us.group(2)):02d}"
                # (a retraction wins over an expression of concern for the same paper)
                if doi in dois and dois[doi]["nature"] == "Retraction":
                    continue
                dois[doi] = {"nature": nature, "date": date, "notice": norm_doi(row.get("RetractionDOI"))}
    except (urllib.error.URLError, TimeoutError, OSError, csv.Error) as exc:
        raise LookupError_(f"Couldn't download the Retraction Watch list: {getattr(exc, 'reason', exc)}") from exc
    return dois


# 3. Health
def _plain(s: str) -> str:
    s = re.sub(r"<[^>]+>", "", s or "")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _year(item: dict) -> str:
    try:
        return str(item["issued"]["date-parts"][0][0])
    except (KeyError, IndexError, TypeError):
        return ""


def _who(item: dict) -> str:
    a = (item.get("author") or [{}])[0]
    name = a.get("family") or a.get("literal") or "?"
    return f"{name} {_year(item)}".strip()


def similar(a: str, b: str) -> float:
    return difflib.SequenceMatcher(None, _plain(a), _plain(b)).ratio()


def duplicates(items: list[dict]) -> list[dict]:
    """The same paper twice: the same DOI, or the same title and year."""
    out, by = [], {}
    for it in items:
        doi = norm_doi(it.get("DOI"))
        key = ("doi", doi) if doi else ("title", _plain(it.get("title", "")), _year(it))
        if key[0] == "title" and len(key[1]) < 12:
            continue
        by.setdefault(key, []).append(it["id"])
    for key, ids in by.items():
        if len(ids) > 1:
            out.append({"kind": "duplicate", "keys": ids, "why": "the same DOI" if key[0] == "doi" else "the same title and year"})
    return out


def _preprint(item: dict) -> bool:
    """A preprint by its own details: the rule archive uses too (labapp preprintrule: a server's DOI
    or name and nothing that says journal; Genome Research's 10.1101/gr., eLife, a software record
    typed "article" are no preprints)."""
    return preprintrule.is_preprint(item or {})


def published_version(item: dict) -> dict | None:
    """A preprint's published paper, {"doi", "journal", "date"}, or None (bioRxiv's API for bioRxiv
    and medRxiv; Crossref's "is-preprint-of" for the rest, and for those bioRxiv's API doesn't know
    or names none). Never the preprint's own work, another preprint (preprintrule.not_published_version)."""
    doi = norm_doi(item.get("DOI"))
    if not doi:
        return None
    if doi.startswith("10.1101/") and preprintrule.server_of_doi(doi):
        for server in ("biorxiv", "medrxiv"):
            try:
                got = json.loads(_get(f"{BIORXIV}/pubs/{server}/{urllib.parse.quote(doi, safe='/')}"))
            except (LookupError_, ValueError):
                continue
            for rec in got.get("collection") or []:
                if rec.get("published_doi") and not preprintrule.not_published_version(item, rec["published_doi"]):
                    return {"doi": norm_doi(rec["published_doi"]), "journal": rec.get("published_journal") or "", "date": rec.get("published_date") or ""}
    try:
        msg = json.loads(_get(f"{CROSSREF}/works/{urllib.parse.quote(doi, safe='/')}"))["message"]
    except (LookupError_, ValueError, KeyError):
        return None
    for rel in (msg.get("relation") or {}).get("is-preprint-of") or []:
        if rel.get("id-type") == "doi" and rel.get("id") and not preprintrule.not_published_version(item, rel["id"]):
            return {"doi": norm_doi(rel["id"]), "journal": "", "date": ""}
    return None


def _names(rec: dict, most: int = 3) -> str:
    """A registry record's authors as Check References shows a candidate's: family names, "et al." after
    `most`."""
    names = [str(a.get("family") or a.get("name") or a.get("literal") or "").strip() for a in rec.get("author") or [] if isinstance(a, dict)]
    names = [n for n in names if n]
    return ", ".join(names[:most]) + (" et al." if len(names) > most else "")


def find_doi(item: dict) -> dict | None:
    """A DOI for a reference that has none, found by its title alone (Crossref): {"doi", "title",
    "authors", "journal", "year"} of the record whose title matches closely (and its year, when both
    have one). Check References shows that record beside the reference and asks whether it is this
    paper; only the person's "It's This Paper" for that one reference puts the DOI in (app.js
    renderRefHealth), so it is the person's DOI and carries no record of a found DOI (labapp doifound;
    cross-app check of 22 Dec 2026, S5). Nothing puts such a DOI in by itself."""
    title = re.sub(r"<[^>]+>", "", item.get("title") or "").strip()
    if len(title) < 12:
        return None
    try:
        got = json.loads(_get(f"{CROSSREF}/works?rows=5&select=DOI,title,issued,author,container-title"
                              f"&query.bibliographic={urllib.parse.quote(title)}"))
    except (LookupError_, ValueError):
        return None
    year = _year(item)
    best = None
    for rec in got.get("message", {}).get("items", []):
        t = (rec.get("title") or [""])[0]
        score = similar(title, t)
        ry = _year(rec)
        if year and ry and abs(int(year) - int(ry)) > 1:
            continue
        if score >= 0.93 and (best is None or score > best[0]):
            best = (score, rec)
    if not best:
        return None
    rec = best[1]
    return {"doi": norm_doi(rec["DOI"]), "title": (rec.get("title") or [""])[0], "authors": _names(rec),
            "journal": ((rec.get("container-title") or [""]) or [""])[0], "year": _year(rec)}


def health(items: list[dict], online: bool = True, progress=None, index: dict | None = None) -> dict:
    """Each reference's health: {"issues": [...], "checked": n, "retractions": "fresh" | "old" |
    "unavailable"}. Issues: duplicate (keys, why), retracted / concern (key, date, notice),
    published (key, doi, journal, date), published-held (key, held: why it isn't offered: the
    preprint's own DOI was found by an app and nobody has confirmed it, labapp preprints.HELD; cross-app
    re-check N1), doi (key, doi, title)."""
    say = progress or (lambda _m: None)
    issues = duplicates(items)
    status = "fresh"
    if index is None:
        try:
            say("The Retraction Watch list")
            index = retractions(progress=say, download=online)
            if not index and not online:
                status = "unavailable"
        except LookupError_:
            index, status = {}, "unavailable"
    for it in items:
        rec = index.get(norm_doi(it.get("DOI"))) if it.get("DOI") else None
        if rec:
            issues.append({"kind": "retracted" if rec["nature"] == "Retraction" else "concern", "key": it["id"], "who": _who(it),
                           "date": rec.get("date", ""), "notice": rec.get("notice", "")})
    if online:
        for i, it in enumerate(items):
            say(f"Checking {_who(it)} ({i + 1} of {len(items)})")
            if _preprint(it):
                pub = published_version(it)
                if pub and not preprintrule.same_work(pub["doi"], it.get("DOI")):
                    if doifound.unconfirmed(it) is not None:   # (no published version for a DOI nobody confirmed: N1)
                        issues.append({"kind": "published-held", "key": it["id"], "who": _who(it), "held": preprints.HELD})
                    else:
                        issues.append({"kind": "published", "key": it["id"], "who": _who(it), **pub})
            elif not it.get("DOI") and it.get("type", "article-journal") in CHECKS_DOI:
                found = find_doi(it)
                if found:
                    issues.append({"kind": "doi", "key": it["id"], "who": _who(it), **found})
    return {"issues": issues, "checked": len(items), "retractions": status}
