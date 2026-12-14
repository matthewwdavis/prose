"""References: adding a paper by its DOI or PMID (References ▸ Add by DOI/PMID), and their health
(References ▸ Check References): the same paper twice, a retracted paper (or one with an expression
of concern), a preprint since published, and a DOI missing.

Only identifiers and titles leave this computer: a DOI to doi.org and Crossref (its details, a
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
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

from ._labapp.references import preprintrule
from .constants import CACHE_DIR

UA = {"User-Agent": "prose/1.0 (writing app; references check)"}
CSL = "application/vnd.citationstyles.csl+json"
DOI_ORG = "https://doi.org"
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
    """A DOI as compared: lower case, without doi.org or "doi:" before it."""
    d = (doi or "").strip()
    d = re.sub(r"^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)", "", d, flags=re.I)
    return d.rstrip(".,;)").lower()


def parse_id(text: str) -> tuple[str, str] | None:
    """What was typed: ("doi", "10.…"), ("pmid", "123…"), ("pmcid", "PMC…"), or None."""
    t = (text or "").strip()
    m = DOI_RE.search(t)
    if m:
        return "doi", norm_doi(m.group(0))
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
def by_doi(doi: str) -> dict:
    """A DOI's record as CSL JSON (doi.org asks Crossref or DataCite)."""
    raw = _get(f"{DOI_ORG}/{urllib.parse.quote(norm_doi(doi), safe='/:;()')}", accept=CSL)
    return slim(json.loads(raw))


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
    return by_doi(ident) if kind == "doi" else by_pubmed(kind, ident)


# 2. Retractions: the Retraction Watch list, a week at a time
def _rw_path() -> str:
    return os.path.join(CACHE_DIR, "retraction_watch.json.gz")


def retractions(force: bool = False, progress=None, url: str | None = None, download: bool = True) -> dict:
    """{doi: {"nature": "Retraction" or "Expression of concern", "date", "notice"}}, from the list kept
    here, downloaded again when it's a week old (or missing); the old one kept when it can't be.
    download False: only what's kept here (or nothing)."""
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


def find_doi(item: dict) -> dict | None:
    """A DOI for a reference that has none, found by its title alone (Crossref): {"doi", "title"}
    when one record's title matches closely (and its year, when both have one)."""
    title = re.sub(r"<[^>]+>", "", item.get("title") or "").strip()
    if len(title) < 12:
        return None
    try:
        got = json.loads(_get(f"{CROSSREF}/works?rows=5&select=DOI,title,issued&query.bibliographic={urllib.parse.quote(title)}"))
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
    return {"doi": norm_doi(best[1]["DOI"]), "title": (best[1].get("title") or [""])[0]} if best else None


def health(items: list[dict], online: bool = True, progress=None, index: dict | None = None) -> dict:
    """Each reference's health: {"issues": [...], "checked": n, "retractions": "fresh" | "old" |
    "unavailable"}. Issues: duplicate (keys, why), retracted / concern (key, date, notice),
    published (key, doi, journal, date), doi (key, doi, title)."""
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
                    issues.append({"kind": "published", "key": it["id"], "who": _who(it), **pub})
            elif not it.get("DOI") and it.get("type", "article-journal") in CHECKS_DOI:
                found = find_doi(it)
                if found:
                    issues.append({"kind": "doi", "key": it["id"], "who": _who(it), **found})
    return {"issues": issues, "checked": len(items), "retractions": status}
