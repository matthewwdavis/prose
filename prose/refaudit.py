"""The citation audit in prose (References ▸ Check References, the References pane's count, the export
check, Archive's link): labapp's engine (_labapp/references/verify.py) on the document's own references,
whose verified mark each copy keeps in "_verify" (carried from archive when a paper is cited from it;
any change to what a style prints leaves the mark there but no longer valid: the engine's fingerprint).

    start(records, online, http)   a details pass on a worker thread: the rules (no network) always,
                                   each DOI's registry record when online; progress and Stop (poll, stop)
    settle(started, current, reports, by, online)   what a finished pass may write now that the
                                   document's references may have changed while it ran: marks only
                                   on records as the pass read them, merged onto the record as it is
                                   now; a changed one audited again (no network), or checked again
    print_notes(records, csl, names)   how the list prints: a journal with no abbreviation known
    quick(records)                 the rules only, at once (references as they arrive: import, paste)
    state(records)                 each record's status ("verified", "changed", "unverified"), how its
                                   mark was earned and what it covered, and the count's line ("127 of
                                   127 verified", "3 need checking", and how many rest on a person)
    rows(record, report)           Replace with the Registry's Record: stored and proposed, field by field
    apply(record, report, fields, by)   the ticked fields taken, audited again against the same registry
                                   record (no network), and marked verified when nothing is left open
    dismiss / approve              a finding set aside; a record no registry knows approved by a person
    confirm(record, report, fields, by, note)   the details the registry can't confirm, each ticked
                                   by a person who checked it against the source (registry-cannot-confirm)
    compare(before, after)         every printed field that would change (Use Mine, Update My Library,
                                   Combine, citing again), and whether a verified record would give way
                                   to an unverified one

A DOI an app found (labapp doifound; merge check M2 of 22 Dec 2026) blocks the mark until a person
confirms it is the paper's (verify.FOUND_UNCONFIRMED: never dismissed, never kept as it is). prose
doesn't confirm one: a confirmation counts only where the person's own library keeps it (archive's
Confirm), and archivelink.found_records gives each reference that record before every check. Its
status, until then, is "doi-unconfirmed" (a mark it holds doesn't count) or "unverified".

A hold a check of the paper's PDF or the publisher's page found (labapp evidencehold, audit rules 11;
"_archive_evidence_held" on the reference) travels with the reference from archive, a co-author's copy
or a file, as the found DOI's record does. prose has neither the PDF nor the page, so it never clears
one by itself: every audit here reads it as its finding again ("carried"), a marked reference holding
one is "evidence-held" (never verified), and after every audit the entry keeps what the audit says it
should carry (verify.held_changes), joined with any hold the entry gained since (_with_held). Only a
person setting the finding aside, as any finding is set aside, takes it off here.

Retraction Watch (audit rules 11, Q10): the list Check References' health check keeps (refcheck.py)
gives each audit the entry for its reference's DOI (verify.audit's retraction=), so a paper it lists as
retracted, or with an expression of concern, holds the mark (retracted-watch, concern-watch).

A pass that a registry or index refused mid-run (HTTP 401, 403 or 429: labapp's Http leaves that
service alone for a while) says how many references couldn't be asked and which service refused
(start's "unasked"): they are never presented as checked, and Check References offers to check them
again later.

The engine's messages are English templates (labapp i18n); prose ships in English, so they are
formatted here as they are. Nothing here needs AI, and nothing is sent anywhere but a registry
(Crossref, DataCite) asked for a DOI's record, a preprint's server (bioRxiv, medRxiv) for its
details, and, while Settings ▸ References ▸ Check references against a second index is on, Europe PMC
and PubMed asked for the DOI with the work's title (a correction or retraction notice under that
title), or the title alone when the DOI finds nothing (labapp secondindex); each with a User-Agent that
names the app only.
"""
from __future__ import annotations

import collections
import copy
import html
import os
import re
import sys
import threading
import time
import uuid

from ._labapp import i18n
from ._labapp.references import doifound, evidencehold
from ._labapp.references import ids as idmod
from ._labapp.references import lookup, verify

_jobs: dict = {}
_lock = threading.Lock()
# The reports this process made (every report reaches the page through _render), by the id each carries
# ("made"). A report the page hands back only names one of these: a mark is written from this process's
# own copy, never from the page's, and a report this process didn't make, or no longer holds, marks
# nothing (final re-check S2, 23 Dec 2026: the page's copy was trusted)
_MADE_MAX = 10000
_made: collections.OrderedDict = collections.OrderedDict()
NOT_MINE = "This reference's check isn't one prose made in this session: check the reference again."
SHOWN = ("type", "author", "editor", "title", "container-title", "container-title-short", "collection-title", "issued",
         "volume", "issue", "page", "article-number", "number", "publisher", "publisher-place", "version", "genre",
         "edition", "DOI", "URL", "accessed")
LABELS = {**verify.FIELD_LABELS, "editor": "Editors", "collection-title": "Series", "number": "Number",
          "publisher-place": "Place", "genre": "Kind", "edition": "Edition", "URL": "Address", "accessed": "Read on"}


# Words -------------------------------------------------------------------------------------------

LISTS_DETAILS = (verify.NEEDS_PERSON, "identifiers-unconfirmed")   # (findings whose words name the details they list)


def text(f: dict) -> str:
    """A finding's (or a list finding's) message in words (with the details it lists, for those that
    list them: registry-cannot-confirm, identifiers-unconfirmed)."""
    values = {k: _value_text(v) for k, v in (f.get("values") or {}).items()}
    try:
        out = i18n.format(f.get("message") or "", values)
    except Exception:   # noqa: BLE001 (a message that won't format: its template, not nothing)
        out = str(f.get("message") or "")
    if f.get("id") in LISTS_DETAILS and f.get("fields"):
        named = f.get("names") if isinstance(f.get("names"), dict) else {}
        out += f" ({', '.join(LABELS.get(x, x) + _names_text(named.get(x)) for x in f['fields'])})"
    signs = [d for d in f.get("detail") or [] if d in _SIGN_WORDS]
    if signs:   # (the signs a finding lists in its detail (labapp verify.SIGNS): a span the sources set otherwise, a formula twice…)
        out += f" ({'; '.join(_detail_text(d) for d in signs)})"
    if f.get("carried"):   # (a hold archive found from the PDF or the page: where it is settled)
        out += f". {CARRIED_WHERE.get(str(f.get('evidence') or ''), CARRIED_WHERE[''])}"
    if f.get("id") == verify.FOUND_UNCONFIRMED:
        by = FOUND_BY.get(str(f.get("found_by") or ""), "")
        came = [LABELS.get(x, x) for x in f.get("came_with") or []]
        out += (f". It was found {by}" if by else "") + \
            (f"; {', '.join(came)} came with it from that DOI's record, so the registry agreeing with "
             f"{'it' if len(came) == 1 else 'them'} proves nothing" if came else "")
    return out


_SIGN_WORDS = set(verify.SIGNS.values())


def _detail_text(d) -> str:
    try:
        return i18n.format(str(d), {})
    except Exception:   # noqa: BLE001 (a detail that won't format: as it is)
        return str(d)


# Where a hold carried with the reference is settled (labapp evidencehold): archive has the PDF and asks the
# publisher's page; prose has neither, so it shows the hold and never clears it by itself
CARRIED_WHERE = {
    "pdf": ("archive found this in the paper's PDF, which prose doesn't have: settle it in archive, where the PDF is, "
            "or set it aside here once you have checked the source yourself"),
    "page": ("archive found this on the publisher's page for its DOI: settle it in archive, or set it aside here once "
             "you have checked the source yourself"),
    "": ("it came with the reference from archive or a file: check the reference against its source, in archive or "
         "here, before you set it aside"),
}


# How an app found a DOI (labapp doifound's "by"), said in a finding
FOUND_BY = {"title": "by the paper's title", "pmid": "from its PubMed record", "pmcid": "from its PubMed Central record",
            "arxiv": "from its arXiv record", "isbn": "from its ISBN's record", "version": "as a newer version of its DOI",
            "unreadable": "", "preprint": ""}   # ("preprint": the finding's words say it, naming the preprint: preprint_label)


def preprint_label(found: dict | None) -> str:
    """For a paper whose DOI came through a preprint whose own found DOI nobody confirmed (labapp
    preprints.held_paper's record, "by": "preprint"): that preprint as it is cited ("Smith et al.
    2023"); else ""."""
    via = (found or {}).get("preprint") if (found or {}).get("by") == "preprint" else None
    return str(via.get("label") or via.get("key") or "") if isinstance(via, dict) else ""
# Where a person confirms it (or takes it off): the library app, never prose (refaudit.js says it with the finding)
CONFIRM_WHERE = "archive ▸ Review DOIs Found by Title"


def _names_text(names) -> str:
    """": 1. Smith, Jane; 3. Okafor, Ada": the people a person has to confirm (registry-cannot-confirm's
    "names": labapp checks authors one by one), or "" when the finding names none."""
    names = [x for x in names or [] if isinstance(x, dict) and x.get("name")]
    return (": " + "; ".join(f"{x.get('n')}. {x['name']}" for x in names)) if names else ""


def _value_text(v) -> str:
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return v
    if isinstance(v, list):
        return ", ".join(_value_text(x) for x in v)
    return re.sub(r"<[^>]+>", "", str(v if v is not None else ""))


_RICH = re.compile(r"</?(?:i|b|em|strong|sub|sup|sc)>|<span class=\"nocase\">|</span>", re.I)


def rich(value) -> str:
    """CSL rich text as safe HTML: its italics, bold, sub- and superscripts kept, anything else escaped."""
    s = str(value if value is not None else "")
    out, at = [], 0
    for m in _RICH.finditer(s):
        out.append(html.escape(s[at:m.start()], quote=False))
        tag = m.group(0).lower()
        out.append("" if "span" in tag else tag)
        at = m.end()
    out.append(html.escape(s[at:], quote=False))
    return "".join(out)


def _name(p: dict) -> str:
    if not isinstance(p, dict):
        return html.escape(str(p))
    if p.get("literal"):
        return html.escape(str(p["literal"]))
    family = " ".join(x for x in (p.get("non-dropping-particle"), p.get("family")) if x)
    given = " ".join(x for x in (p.get("given"), p.get("dropping-particle")) if x)
    return html.escape(", ".join(x for x in (family, given, p.get("suffix")) if x))


def show(field: str, value) -> str:
    """A field's value as HTML for a table of changes: names one by one, a date as its parts."""
    if value in (None, "", [], {}):
        return ""
    if field in ("author", "editor", "translator") and isinstance(value, list):
        return "; ".join(_name(p) for p in value)
    if isinstance(value, dict) and "date-parts" in value:
        parts = (value.get("date-parts") or [[]])[0] or []
        return html.escape("-".join(str(p).zfill(2) if i else str(p) for i, p in enumerate(parts)))
    if isinstance(value, dict):
        return html.escape(str(value.get("literal") or value.get("raw") or value))
    if isinstance(value, list):
        return "; ".join(rich(x) for x in value)
    return rich(value)


def _render(report: dict) -> dict:
    """A report with each finding's and suggestion's words ("text") and its values shown."""
    rep = copy.deepcopy(report)
    for f in (rep.get("findings") or []) + (rep.get("suggestions") or []):
        f["text"] = text(f)
        if "change" in f and isinstance(f["change"], dict):
            f["changeShown"] = {k: show(k, v) for k, v in f["change"].items()}
        # (a record the check couldn't read, a name entry that isn't a name, a comparison that failed:
        # setting it aside never lets the record be marked, so it is fixed, not dismissed: NEVER_SETTLED)
        f["fixFirst"] = f.get("id") in verify.NEVER_SETTLED
        if f.get("id") == "authors-differ" and isinstance(f.get("stored"), list) and isinstance(f.get("registry"), list):
            # (a list that doesn't align with the registry's: both whole lists side by side, the names
            # that differ marked, before anyone keeps theirs; and who is missing from which)
            shown = _names_shown(f["stored"], f["registry"])
            f["listsShown"] = {"stored": shown[0], "registry": shown[1]}
            vals = f.get("values") or {}
            if vals.get("missing") or vals.get("extra"):
                f["text"] += "".join([f"; the registry's list has {_value_text(vals['missing'])}, this one doesn't" if vals.get("missing") else "",
                                      f"; this one has {_value_text(vals['extra'])}, the registry's doesn't" if vals.get("extra") else ""])
            elif len(f["stored"]) == len(f["registry"]):
                f["text"] += "; the same names, in another order"
        if f.get("id") == verify.NEEDS_PERSON:
            # (Confirm These Details: each detail with the value this reference holds, as it prints)
            stored = (f.get("stored") or {}).get("fields") or {}
            named = f.get("names") if isinstance(f.get("names"), dict) else {}
            f["confirm"] = []
            for x in f.get("fields") or []:
                people = [p for p in named.get(x) or [] if isinstance(p, dict) and p.get("name")]
                if people:   # (authors one by one: only the names no registry or person has confirmed)
                    which = ", ".join(str(p.get("n")) for p in people)
                    f["confirm"].append({"field": x, "label": f"{LABELS.get(x, x)}: {'name' if len(people) == 1 else 'names'} {which}",
                                         "storedShown": "<br>".join(html.escape(f"{p.get('n')}. {p['name']}") for p in people),
                                         "names": people})
                else:
                    f["confirm"].append({"field": x, "label": LABELS.get(x, x), "storedShown": show(x, stored.get(x))})
    reg = rep.get("registry") or {}
    for trace in (reg.get("error"), reg.get("version_error")):   # (where a check failed: for the log, not the person)
        if trace:
            print(f"prose citation audit: {rep.get('key')}: a check failed: {trace}", file=sys.stderr)
    rep["registry_status"] = reg.get("status")
    # (labapp's words for it, REGISTRY_STATUS: "Differs from the registry: kept by hand" for a difference
    # a person set aside, never "agrees"; whether a registry record was compared, REGISTRY_ASKED; and the
    # one test for "verified by the two indexes alone", indexes_agree: the DOI's registry and a second,
    # independent index both agree (labapp audit rules 8; rules 9-10: a PubMed/PMC record NLM reviewed, never a copy of
    # the registry's deposit); the second index's word, "second", with its record's source)
    rep["registry_label"] = reg.get("label") or (i18n.format(verify.REGISTRY_STATUS[reg["status"]], {}) if reg.get("status") in verify.REGISTRY_STATUS else "")
    rep["registry_asked"] = reg.get("status") in verify.REGISTRY_ASKED
    rep["indexes_agree"] = verify.indexes_agree(report)
    second = report.get("second") if isinstance(report.get("second"), dict) else None
    rep["second"] = {"status": second.get("status"), "source": second.get("source") or "", "index": second.get("index") or "",
                     "name": second.get("name") or ""} if second else None
    rep["second_label"] = second_words(rep["second"])
    rep["registry_stale"] = bool(reg.get("stale"))
    rep["checkedShown"] = {k: [LABELS.get(x, x) for x in v] for k, v in (rep.get("checked") or {}).items() if isinstance(v, list)}
    return _keep(rep)


def _keep(rep: dict) -> dict:
    """A report as it goes to the page, kept here by its "made" id (own reads it back)."""
    rep["made"] = uuid.uuid4().hex
    with _lock:
        _made[rep["made"]] = copy.deepcopy(rep)
        while len(_made) > _MADE_MAX:
            _made.popitem(last=False)
    return rep


def own(report) -> dict | None:
    """This process's own copy of a report the page handed back (the same "made" id, reference and
    fingerprint), or None: one it didn't make, or no longer holds (the page's copy is never used to mark)."""
    if not isinstance(report, dict) or not report.get("made"):
        return None
    with _lock:
        mine = _made.get(str(report["made"]))
    if mine is None or mine.get("key") != report.get("key") or mine.get("fingerprint") != report.get("fingerprint"):
        return None
    return copy.deepcopy(mine)


INDEX_NAMES = {"europepmc": "Europe PMC", "pubmed": "PubMed", "biorxiv": "bioRxiv", "medrxiv": "medRxiv"}


def second_name(second: dict | None) -> str:
    """The second index as a person reads it: its service and its record's own source ("Europe PMC
    (PubMed)", labapp secondindex.name_of, in reports since audit rules 9), else the service's name."""
    second = second or {}
    return second.get("name") or INDEX_NAMES.get(second.get("source"), second.get("source") or "a second index")


def second_words(second: dict | None) -> str:
    """What the second index said (labapp secondindex STATUSES), in words: only an independent index
    agreeing with the registry marks a reference from the indexes alone (audit rules 8 and 9); a copy of
    the registry's own deposit (Europe PMC's AGRICOLA record, a preprint server's) is named, never counted."""
    st = (second or {}).get("status")
    if st == "found":
        return f"The second index, {second_name(second)}, has this work: both indexes are compared with it"
    if st == "not-independent":
        if second.get("index") == "server":
            return (f"Only the preprint's own server, {second_name(second)}, has it, and that is the registry's record again: "
                    "with one index only, a person confirms it")
        return (f"The second index, {second_name(second)}, has only a copy of the registry's record, not an independent one: "
                "with one index only, a person confirms it")
    if st in ("not-indexed", "none"):
        return "The second index doesn't have this work: with one index only, a person confirms it"
    if st == "off":
        return "The second index is switched off (Settings ▸ References): nothing is marked verified from the indexes alone"
    if st in ("unreachable", "not-asked", "unreadable"):
        return "The second index couldn't be asked: nothing is marked verified from the indexes alone until it is"
    return ""


def _render_all(result: dict) -> dict:
    out = {k: v for k, v in result.items() if k not in ("reports", "list_findings")}
    out["reports"] = [_render(r) for r in result.get("reports") or []]
    out["list_findings"] = [f if f.get("text") else {**f, "text": text(f)} for f in result.get("list_findings") or []]
    out["summary"] = summary_words(result.get("summary") or {})
    return out


def summary_words(s: dict) -> dict:
    out = dict(s)
    if s.get("line"):
        out["lineText"] = i18n.format(s["line"]["message"], s["line"]["values"])
    if s.get("attention"):
        out["attentionText"] = i18n.format(s["attention"]["message"], s["attention"]["values"])
    return out


# Retraction Watch (audit rules 11, Q10) -----------------------------------------------------------------

# (tests and the self-test: {doi: entry} stands in for the kept list; None reads it)
WATCH_INDEX: dict | None = None


def watch_index(download: bool = False) -> tuple[dict, str]:
    """The Retraction Watch list Check References' health check keeps (refcheck.retractions): ({DOI:
    {"nature", "date", "notice"}}, "fresh" | "kept" | "unavailable"). download: fetched again first when
    it is a week old or missing (only at the start of an online pass with the real network); otherwise
    only what's kept here, waiting for a download under way."""
    if WATCH_INDEX is not None:
        return WATCH_INDEX, "fresh"
    from . import refcheck
    if download:
        try:
            got = refcheck.retractions(download=True)
            if got:
                return got, "fresh"
        except refcheck.LookupError_:
            pass
    got, _when = refcheck.retractions_kept()
    return got, ("kept" if got else "unavailable")


def watch_of(record, index: dict | None = None):
    """Retraction Watch's entry for a reference's DOI (verify.audit's retraction=), or None."""
    from . import refcheck
    try:
        doi = refcheck.norm_doi(verify.csl_of(record).get("DOI")) if isinstance(record, dict) else ""
    except Exception:   # noqa: BLE001 (a record that can't be read: its own audit says so)
        return None
    if not doi:
        return None
    idx = watch_index()[0] if index is None else index
    got = idx.get(doi)
    return copy.deepcopy(got) if isinstance(got, dict) else None


# A pass a service refused --------------------------------------------------------------------------

# The services a details pass asks (labapp lookup's names), as a person reads them
SERVICES = {"crossref": "Crossref", "datacite": "DataCite", "biorxiv": "bioRxiv", "europepmc": "Europe PMC", "ncbi": "PubMed"}


def unasked(reports: list, http=None, second: bool = True) -> dict:
    """What a finished pass couldn't ask: {"registry": [keys whose registry couldn't be asked],
    "second": [keys whose registry answered but the second index couldn't be asked], "refused": [the
    services that refused further requests (labapp's Http: 401, 403 or 429), as named], "pause": minutes
    a refused service is left alone (labapp lookup.REFUSAL_PAUSE)}. None of these is marked verified from
    the indexes alone; Check References says so and offers to check them again later."""
    reg_keys, second_keys = [], []
    for rep in reports or []:
        if not isinstance(rep, dict) or not rep.get("key"):
            continue
        st = (rep.get("registry") or {}).get("status")
        if st == "unreachable":
            reg_keys.append(rep["key"])
        elif second and st in verify.REGISTRY_ASKED and (rep.get("second") or {}).get("status") == "unreachable":
            second_keys.append(rep["key"])
    refused = []
    if http is not None and callable(getattr(http, "refused", None)):
        refused = [name for svc, name in SERVICES.items() if http.refused(svc)]
    return {"registry": reg_keys, "second": second_keys, "refused": refused, "pause": int(lookup.REFUSAL_PAUSE // 60)}


# The details pass --------------------------------------------------------------------------------

def start(records: list, online: bool = True, http=None, notes: list | None = None, second: bool = True) -> str:
    """A details pass on a worker thread: its job id (poll, stop). notes: the list's own findings
    about how it prints (print_notes), added to the result's. second: ask the second index too
    (Settings ▸ References; off: nothing is marked from the indexes alone, labapp audit rules 8)."""
    records = copy.deepcopy([r for r in records or [] if isinstance(r, dict) and r.get("id")])
    job = {"id": uuid.uuid4().hex[:12], "done": 0, "total": len(records), "stop": False, "finished": False, "result": None,
           "error": None, "online": bool(online)}
    with _lock:
        _jobs[job["id"]] = job

    def run():
        try:
            fetch = verify.registry_fetcher(http, second=second) if online else None
            # (the Retraction Watch list: fetched again when old only with the real network, never in a
            # test or the self-test (a stand-in Http, PROSE_SMOKE); otherwise as kept)
            real = online and http is not None and getattr(http, "standin", None) is None and not os.environ.get("PROSE_SMOKE")
            index, watch = watch_index(download=bool(real))

            def progress(done, total):
                job["done"] = done
                return not job["stop"]
            got = verify.audit_many(records, fetch, progress=progress, retraction_of=lambda r: watch_of(r, index))
            got["list_findings"] = list(got.get("list_findings") or []) + list(notes or [])
            out = _render_all(got)
            out["watch"] = watch
            if online:   # (refused or unreachable mid-run: said, never presented as checked)
                out["unasked"] = unasked(got.get("reports") or [], getattr(fetch, "http", None), second)
            job["result"] = out
        except Exception as exc:   # noqa: BLE001 (said in the dialog, not lost)
            job["error"] = str(exc) or exc.__class__.__name__
        finally:
            job["finished"] = True
    threading.Thread(target=run, name="prose-refaudit", daemon=True).start()
    return job["id"]


def poll(job_id: str) -> dict:
    job = _jobs.get(job_id)
    if job is None:
        return {"finished": True, "error": "That check isn't running any more."}
    out = {k: job[k] for k in ("done", "total", "finished", "error", "online")}
    if job["finished"]:
        out["result"] = job["result"]
        with _lock:
            _jobs.pop(job_id, None)
    return out


def stop(job_id: str) -> bool:
    job = _jobs.get(job_id)
    if job is not None:
        job["stop"] = True
    return job is not None


# A pass that finished while the document changed -------------------------------------------------

def settle(started: list, current: list, reports: list, by: str, online: bool = True) -> dict:
    """What a finished details pass may write now. started: the references as the pass read them;
    current: the document's references now (Add the DOI, Use the Published Version, Use Mine, Undo:
    any of them may have changed while it ran); reports: the pass's. For each reference the pass
    audited:
      - unchanged (every part as the pass read it, so the same fingerprint): its report holds, and
        only its mark is written;
      - changed: never marked from the old report. Audited again (no network) with the registry's
        answer the pass already had for its DOI, and marked only from that; a DOI the pass never asked
        (one added, the published paper's) is left for a pass of its own when online ("again");
      - taken out meanwhile (merged): left out, never brought back.
    A report this process didn't make (own) writes nothing: its reference is checked again ("again",
    "refused"), its report dropped.
    {"marks": [{"key", "record"}], "reports": {key: report | None (none yet)}, "again": [keys],
    "changed": [keys], "refused": [keys]}."""
    now = {r["id"]: r for r in current or [] if isinstance(r, dict) and r.get("id")}
    out = {"marks": [], "reports": {}, "again": [], "changed": [], "refused": []}
    reps = {}
    for rep in reports or []:
        if isinstance(rep, dict) and rep.get("key"):
            mine = own(rep)
            if mine is None:
                out["refused"].append(rep["key"])
            else:
                reps[rep["key"]] = mine
    answers: dict = {}
    for rep in reps.values():
        reg = rep.get("registry") or {}
        doi = idmod.norm_doi(reg.get("doi")) if reg.get("doi") else ""
        if not doi:
            continue
        if rep.get("registry_record") is not None:
            answers[doi] = rep["registry_record"]
        elif reg.get("status") == "not-found":
            answers[doi] = "not-found"
        elif reg.get("status") == "unreachable":
            answers[doi] = "unreachable"
    known = None
    for old in started or []:
        if not isinstance(old, dict) or not old.get("id"):
            continue
        key = old["id"]
        rep, cur = reps.get(key), now.get(key)
        if key in out["refused"] and cur is not None:
            out["again"].append(key)   # (not this process's report: nothing written from it, checked again)
            out["reports"][key] = None
            continue
        if rep is None or cur is None:
            continue
        # (the same in every part, its mark and findings set aside included, and what the report read)
        if cur == old and verify.fingerprint(verify.csl_of(cur)) == rep.get("fingerprint"):
            new = _apply(cur, rep, by)
        else:
            out["changed"].append(key)
            doi = idmod.norm_doi(verify.csl_of(cur).get("DOI")) if verify.csl_of(cur).get("DOI") else ""
            if doi and online and doi not in answers:
                out["again"].append(key)
                out["reports"][key] = None
                continue
            if known is None:
                known = verify.learn_italic([r for r in current or [] if isinstance(r, dict)])
            registry = answers.get(doi) if (doi and online) else None
            fresh = verify.audit(cur, registry, known_italic=known, retraction=watch_of(cur))
            out["reports"][key] = _render(fresh)
            new = _apply(cur, fresh, by)
        if new != cur:
            out["marks"].append({"key": key, "record": new})
    return out


def print_notes(records: list, csl: str | None, names: str | None) -> list:
    """The list's own findings about how it prints (not the records' details): each journal whose
    abbreviation no list knows, printing its full name among abbreviated ones (refprep.unabbreviated)."""
    from . import refprep
    groups: dict = {}
    for u in refprep.unabbreviated([r for r in records or [] if isinstance(r, dict)], csl, names):
        groups.setdefault(u["journal"], []).append(u["key"])
    out = []
    for journal, keys in groups.items():
        n = len(keys)
        out.append({"id": "journal-unabbreviated", "severity": "warning", "keys": keys, "values": {"journal": journal},
                    "text": f"No abbreviation is known for “{journal}” ({n} reference{'' if n == 1 else 's'}): it prints in full "
                            "among abbreviated journal names. Give it a short journal name, or choose full journal names "
                            "(References ▸ Journal Names)."})
    return out


def quick(records: list) -> dict:
    """The rules only (no network), at once: references as they arrive."""
    records = [r for r in records or [] if isinstance(r, dict) and r.get("id")]
    index = watch_index()[0]
    return _render_all(verify.audit_many(records, None, retraction_of=lambda r: watch_of(r, index)))


# Marks -------------------------------------------------------------------------------------------

WAYS = ("audit", "audit+hand", "hand")   # (how a mark was earned: the registry confirmed every printed detail;
                                          # it confirmed some and a person the rest; a person all of them)


def older_rules(record) -> bool:
    """A mark of this format that labapp reads as made under earlier rules (verify.status
    "earlier-rules": earlier rules or none recorded, or a fingerprint of an earlier version): a later
    rule may find what those didn't, so it doesn't count until the reference is checked again. (A mark
    of the first format is "old", said on its own.)"""
    mark = verify.state_of(record)["mark"] if isinstance(record, dict) else None
    # (a later format than the first, made under earlier rules or format: 2, from before the second index)
    return bool(mark) and mark.get("v") not in (None, 1) and verify.status(record) == "earlier-rules"


def status(record) -> str:
    """labapp's verify.status: "verified", "changed", "earlier-rules" (a mark made under earlier rules,
    or of the first format: it doesn't count) or "unverified". Every place prose says a reference is
    verified reads it here: the References pane and its count, Check References, the export check,
    the previews (compare), and a mark carried to or from archive. Only "verified" is verified."""
    return verify.status(record if isinstance(record, dict) else {})


def _apply(record: dict, report: dict, by: str) -> dict:
    """labapp's verify.apply_audit: marked when the audit can mark it; a mark taken off when the audit
    read these very details and found something open (a mark made under earlier rules or holding a
    fingerprint of another version too); a hand approval stays while only what a person settles is
    open. Then the holds the audit says the reference carries written into it (_with_held). (Every apply
    goes through here.)"""
    return _with_held(verify.apply_audit(record, report, by), report)


def _holds_of(rec) -> list:
    return evidencehold.holds({evidencehold.KEY: rec}) if rec else []


def _with_held(record: dict, report: dict | None) -> dict:
    """The record carrying the holds its audit says it should (labapp verify.held_changes: the open ones,
    fresh and carried; one a person set aside goes), joined with every hold the record holds now that
    nobody set aside (one that came after the audit read it: a library's, a co-author's), so a write here
    never drops a hold prose couldn't check. A report without "held" (a failed audit's) changes nothing."""
    if not isinstance(record, dict) or not isinstance(report, dict) or "held" not in report:
        return record
    try:
        now = verify.audit(record, None)   # (the rules only: which holds the record carries that nobody set aside)
    except Exception:   # noqa: BLE001 (it can't be read: every hold it carries stays)
        now = None
    open_now = _holds_of(now.get("held")) if isinstance(now, dict) and "held" in now else evidencehold.holds(record)
    want = evidencehold.record_of(evidencehold.union(_holds_of(report.get("held")), open_now))
    change = verify.held_changes(record, {"held": want})
    if not change:
        return record
    out = copy.deepcopy(record)
    details = doifound.details(out)
    for k, v in change.items():
        if v is None:
            details.pop(k, None)
        else:
            details[k] = v
    return out


def mark_view(record: dict) -> dict:
    """How a record's mark was earned and what it covered, as the References pane, Check References and
    the export check say it: {"status", "how", "by", "when", "note", "dismissed", "registry": {"source",
    "doi", "fetched"} | None, "registryFields" / "personFields": the printed details each confirmed
    (labels), "old": a mark of the first format (made before every printed detail had to be confirmed:
    it no longer counts), "olderRules": a mark made under older rules (older_rules: it doesn't count
    until checked again), "foundUnconfirmed": its DOI was found by an app and nobody has confirmed it
    (doifound: never verified until a person does, in the library app), "foundBy": how, in words,
    "foundVia": the preprint it came through, when it did (preprint_label: cross-app re-check 2, M1)}."""
    st = verify.state_of(record)
    mark = st["mark"] or {}
    fields = mark.get("fields") if isinstance(mark.get("fields"), dict) else {}
    parts = fields.get("parts") if isinstance(fields.get("parts"), dict) else {}

    def label(x):   # (a date confirmed in part, labapp's mark fields.parts: the month held isn't, and doesn't print)
        part = parts.get(x)
        return f"{LABELS.get(x, x)} (only the {' and '.join(part)}: the month or day held isn't confirmed)" if part else LABELS.get(x, x)
    found = doifound.unconfirmed(record) if isinstance(record, dict) else None
    return {"status": status(record), "evidenceHeld": held_view(record), "how": mark.get("how"), "by": mark.get("by"), "when": mark.get("when"),
            "note": mark.get("note"), "dismissed": len(st["dismissed"]),
            "registry": mark.get("registry") if isinstance(mark.get("registry"), dict) else None,
            "second": mark.get("second") if isinstance(mark.get("second"), dict) else None,
            "registryFields": [label(x) for x in fields.get("registry") or []],
            "personFields": [label(x) for x in fields.get("person") or []],
            "old": bool(mark) and mark.get("v") in (None, 1), "olderRules": older_rules(record),
            # (a DOI an app found that nobody has confirmed: never verified, whatever it holds)
            "foundUnconfirmed": bool(found), "foundBy": FOUND_BY.get(str((found or {}).get("by") or ""), "") if found else "",
            "foundVia": preprint_label(found)}


def held_view(record) -> list:
    """The holds a reference carries that nobody set aside (labapp evidencehold, audit rules 11), each as
    the audit says it again: [{"id", "field", "label", "kind": "pdf" | "page" | "", "text"}] ([] for
    none). A marked reference holding one is "evidence-held"; one that isn't marked needs checking all
    the same. Each is settled in archive, where the PDF is, or set aside in Check References."""
    if not isinstance(record, dict):
        return []
    try:
        if not evidencehold.holds(record):
            return []
        rep = verify.audit(record, None)   # (the rules only: the holds read as their findings again)
    except Exception:   # noqa: BLE001 (it can't be read: one hold, said so)
        return [{"id": "evidence-hold-unreadable", "field": "DOI", "label": "", "kind": "",
                 "text": text({"id": "evidence-hold-unreadable", "message": verify.MESSAGES["evidence-hold-unreadable"][1]})}]
    out = []
    for f in rep.get("findings") or []:
        if f.get("carried") and not f.get("dismissed"):
            out.append({"id": f["id"], "field": f.get("field") or "", "label": LABELS.get(f.get("field"), f.get("field") or ""),
                        "kind": str(f.get("evidence") or ""), "text": text(f)})
    return out


def _ways_text(ways: dict, verified: int) -> str:
    """"115 by the two indexes alone, 9 with details a person confirmed, 3 by hand" ("" when none)."""
    if not verified:
        return ""
    parts = []
    if ways.get("audit"):
        parts.append(f"{ways['audit']} by the two indexes alone")
    if ways.get("audit+hand"):
        parts.append(f"{ways['audit+hand']} with details a person confirmed against the source")
    if ways.get("hand"):
        parts.append(f"{ways['hand']} by hand (the indexes can't confirm {'it' if ways['hand'] == 1 else 'them'})")
    return ", ".join(parts)


def state(records: list) -> dict:
    """{"by_key": {key: mark_view}, "summary": the count's words, with "ways" ({how: n} of the verified
    ones), "waysText", "old" (references whose mark is of the first format), "olderRules" (marks
    made under older rules: counted as needing a check) and "foundUnconfirmed" (references whose DOI
    an app found and nobody has confirmed)}."""
    by_key = {}
    for r in records or []:
        if not isinstance(r, dict) or not r.get("id"):
            continue
        by_key[r["id"]] = mark_view(r)
    # (a mark made under earlier rules counts as needing a check: labapp's summary, "earlier_rules")
    summary = summary_words(verify.summary([r for r in records or [] if isinstance(r, dict)]))
    ways = {w: sum(1 for v in by_key.values() if v["status"] == "verified" and v["how"] == w) for w in WAYS}
    summary["ways"] = ways
    summary["waysText"] = _ways_text(ways, summary.get("verified") or 0)
    summary["old"] = sum(1 for v in by_key.values() if v["old"])
    summary["olderRules"] = sum(1 for v in by_key.values() if v["olderRules"])
    summary["foundUnconfirmed"] = sum(1 for v in by_key.values() if v["foundUnconfirmed"])
    # (references holding a hold archive found from the PDF or the page: never verified, needing a person)
    summary["evidenceHeld"] = sum(1 for v in by_key.values() if v["evidenceHeld"])
    return {"by_key": by_key, "summary": summary}


def mark_clean(records: list, reports: list, by: str) -> list:
    """Each record its audit lets be marked verified (or whose mark it takes off): [{"key", "record"}]
    for those that change."""
    out = []
    for r, rep in zip(records or [], reports or []):
        if not isinstance(r, dict) or not rep or rep.get("key") != r.get("id"):
            continue
        rep = own(rep)
        if rep is None:
            continue   # (a report this process didn't make: nothing written from it)
        new = _apply(r, rep, by)
        if new != r:
            out.append({"key": r["id"], "record": new})
    return out


NAME_FIELDS = ("author", "editor", "translator")

# Why a proposed value is never ticked for the person (labapp verify.tick_why's ids)
TICK_WHY = {
    "alone": "A change of DOI, of year or of who an author is: only you can tick it.",
    "doubted": "prose isn't sure of this value (the registry may be the one in error, the indexes disagree, or it is only a suggestion): tick it only after checking the source.",
    "found-doi": "Its DOI was found by an app and nobody has confirmed it: confirm the DOI first.",
    "other-work": "This DOI appears to belong to a different item: tick it only after checking the source.",
    "type": "A work of a kind the indexes alone don't settle (a book, chapter, report, thesis, dataset, software or conference paper), or its kind itself: only you can tick it.",
    "capitals": "A change the indexes can't settle (capitals, italics, symbols or a name's particle): only you can tick it.",
    "text": "A change of wording the indexes can't settle: only you can tick it.",
    "journal": "Another journal name, not the same name written out: only you can tick it.",
    "pages": "A page range becoming one page or an article number: only you can tick it.",
    "evidence": ("The paper's PDF or the publisher's page (checked in archive) prints this detail otherwise, or the "
                 "proposal comes from them: only you can tick it, after checking the source."),
    "house-style": ("A change of form only a house style asks for (a preprint's number taken out of the pages, the full "
                    "stops or spaces of initials): only you can tick it, if your style wants it."),
}


def _names_shown(stored, proposed) -> tuple[str, str]:
    """A name list stored and proposed, as HTML: each name in its place, those that differ in bold
    (class ra-diff), so a change to one name, or a whole list that differs, shows at a glance."""
    a = [p for p in stored or [] if isinstance(p, dict)] if isinstance(stored, list) else []
    b = [p for p in proposed or [] if isinstance(p, dict)] if isinstance(proposed, list) else []

    def side(mine, other):
        out = []
        for i, p in enumerate(mine):
            shown = _name(p)
            out.append(f'<b class="ra-diff">{shown}</b>' if i >= len(other) or other[i] != p else shown)
        return "; ".join(out)
    return side(a, b), side(b, a)


_KEPT = ("family", "non-dropping-particle", "dropping-particle", "suffix", "literal")


def _names_kept(stored, proposed) -> bool:
    """A ticked name repair keeps every person as stored: the same people in the same places (family
    names, particles, suffixes, whole names as held), only given names touched; names added only after
    a list cut short. Anything else is never ticked, whatever the engine says (a repair that could
    turn one author into another: never pre-ticked)."""
    from ._labapp.references import format as fmt
    if not isinstance(stored, list) or not isinstance(proposed, list):
        return False
    named = [p for p in stored if isinstance(p, dict) and not fmt.is_et_al(p)]
    if len(proposed) < len(named) or (len(proposed) > len(named) and len(named) == len(stored)):
        return False
    return all(isinstance(q, dict) and all((p.get(k) or "") == (q.get(k) or "") for k in _KEPT) for p, q in zip(named, proposed))


def _year(issued) -> int | None:
    """The year a date prints (labapp format.year_of)."""
    from ._labapp.references import format as fmt
    return fmt.year_of({"issued": issued}) if issued else None


def _tickable(row: dict) -> bool:
    """Whether a repair row starts ticked: labapp's one predicate says "pre" (verify.tick_level: never a
    row the app doubts, audit rules 7), the engine's safe, never a suggestion or a registry value
    in doubt; a DOI only when it is the same DOI with a known prefix, the spaces round it or one trailing
    full stop or comma taken off (labapp ids.tidy_only, capitals kept: another DOI, a DOI where there
    was none or any other clean-up is never pre-ticked); a name list only when it keeps every person
    (_names_kept); a date only when it prints the same year."""
    # (rows() gives every row labapp's tick; one asked about without it is judged by the checks below alone)
    if row.get("tick", "pre") != "pre" or not row.get("safe") or row.get("suggestion") or row.get("registry_may_be_wrong"):
        return False
    if row["field"] == "DOI":
        return bool(row.get("proposed")) and idmod.tidy_only(row.get("stored"), row.get("proposed"))
    if row["field"] == "issued" and _year(row.get("stored")) != _year(row.get("proposed")):
        return False   # (another printed year: a person's choice, never pre-ticked)
    if row["field"] in NAME_FIELDS:
        return _names_kept(row.get("stored"), row.get("proposed"))
    return True


def rows(record: dict, report: dict) -> list:
    """The repair table: each field an open finding proposes a value for, stored and proposed shown;
    a field with another proposal (every name as the registry gives it, after the ticked single-name
    repairs) gets a row of its own, never ticked ("alt"; one row of a field may be ticked)."""
    out = []
    for row in verify.repair_proposal(record, report):
        row = copy.deepcopy(row)
        field = row["field"]
        row["label"] = LABELS.get(field, row.get("label") or field)
        if "tick" not in row:   # (labapp's one predicate, for a row that doesn't carry it)
            row["tick"] = verify.tick_level(record, report or {}, row)
        row["ticked"] = _tickable(row)
        # (why only the person's own tick takes it: labapp verify.tick_why, audit rules 7)
        row["why"] = verify.tick_why(record, report or {}, row)
        row["whyText"] = TICK_WHY.get(row["why"], "")
        alts = row.pop("alternatives", None) or []
        options = [row] + [{**{k: v for k, v in row.items() if k not in ("proposed", "findings", "source", "suggestion", "safe")},
                            **copy.deepcopy(alt), "alt": True, "safe": False, "ticked": False, "tick": "person", "bulk": False,
                            "label": f"{row['label']}: {'every name as the registry gives it' if field in NAME_FIELDS else 'another proposal'}"}
                           for alt in alts]
        for o in options:
            if field in NAME_FIELDS:
                o["storedShown"], o["proposedShown"] = _names_shown(o.get("stored"), o.get("proposed"))
            else:
                o["storedShown"] = show(field, o.get("stored"))
                o["proposedShown"] = show(field, o.get("proposed"))
            out.append(o)
    if doifound.unconfirmed(record):
        # (a DOI an app found that nobody has confirmed: its registry's record may be another paper's, so
        # none of its values is offered until a person confirms the DOI; a rule's still is)
        out = [o for o in out if o.get("source") != "registry"]
    return out


FOUND_FIRST = ("Its DOI was found by an app and nobody has confirmed it is this paper's, so its registry's record may be "
               "another paper's: confirm the DOI in your library app (archive ▸ Review DOIs Found by Title) first, or take it off.")


def apply(record: dict, report: dict, fields: dict, by: str, known_italic=None) -> dict:
    """The record with the ticked fields ({field: value}) taken, audited again against the same
    registry record (no network), and marked verified when nothing is left open. {"record", "report"}
    or {"error"}: a registry's value for a record whose DOI an app found and nobody has confirmed
    (rows offers none)."""
    report = own(report)
    if report is None:
        return {"error": NOT_MINE}
    if doifound.unconfirmed(record) and set(fields or {}) - {r["field"] for r in rows(record, report)}:
        return {"error": FOUND_FIRST}
    new = verify.apply_repair(record, fields or {})
    reg = report.get("registry_record")
    status_ = (report.get("registry") or {}).get("status")
    registry = reg if reg is not None else ("not-found" if status_ == "not-found" else None)
    rep = verify.audit(new, registry, known_italic=known_italic, retraction=watch_of(new))
    new = _apply(new, rep, by)
    return {"record": new, "report": _render(rep)}


def reaudit(record: dict, report: dict | None = None, known_italic=None) -> dict:
    """A record audited again (after a dismissal, or an edit), against the registry record a report
    holds when it has one: no network."""
    reg = (report or {}).get("registry_record")
    status_ = ((report or {}).get("registry") or {}).get("status")
    registry = reg if reg is not None else ("not-found" if status_ == "not-found" else None)
    return verify.audit(record, registry, known_italic=known_italic, retraction=watch_of(record))


def dismiss(record: dict, report: dict, sig: str, by: str, note: str = "") -> dict:
    """A finding set aside ("keep mine"); the record audited again with it dismissed, and marked when
    that leaves nothing open. {"record", "report"}."""
    report = own(report)
    if report is None:
        return {"error": NOT_MINE}
    f = next((x for x in (report.get("findings") or []) + (report.get("suggestions") or []) if x.get("sig") == sig), None)
    if f is None:
        return {"error": "That finding isn't there any more: check the reference again."}
    if f.get("id") == verify.NEEDS_PERSON:   # (never set aside unseen: each detail is ticked in Confirm These Details)
        return {"error": "Confirm these details one by one instead (Confirm These Details…)."}
    if f.get("id") == verify.FOUND_UNCONFIRMED:   # (a found DOI: confirmed in the library app, never set aside or kept)
        return {"error": "A DOI an app found is never set aside: confirm it in your library app (archive ▸ Review DOIs Found by Title), or take the DOI off this reference."}
    if f.get("id") in verify.NEVER_SETTLED:   # (setting it aside would never let the record be verified)
        return {"error": "This can't be set aside: correct the reference where it comes from (its library), or take the registry's details (Replace with the Registry's Record), then check it again."}
    new = verify.dismiss_finding(record, f, by, note)
    rep = reaudit(new, report)
    new = _apply(new, rep, by)
    return {"record": new, "report": _render(rep)}


def confirm(record: dict, report: dict, fields: list, by: str, note: str = "") -> dict:
    """The details the registry can't confirm (registry-cannot-confirm), confirmed by a person who
    checked each against the source: fields, the ones ticked, must be every detail the finding lists
    for the record as it is now (nothing is ticked for them). Recorded with who, when and what against
    (note), held to the record's fingerprint; the record audited again (no network) and marked when that
    leaves nothing open ("audit+hand": the registry's details and the person's, each listed).
    {"record", "report"} or {"error"}."""
    if not str(note or "").strip():
        return {"error": "Say what you checked them against."}
    report = own(report)
    if report is None:
        return {"error": NOT_MINE}
    rep = reaudit(record, report)
    f = next((x for x in rep.get("findings") or [] if x["id"] == verify.NEEDS_PERSON and not x.get("dismissed")), None)
    if f is None:
        return {"error": "Nothing here is waiting for you to confirm: check the reference again."}
    need, got = list(f.get("fields") or []), [x for x in fields or [] if isinstance(x, str)]
    if sorted(set(got)) != sorted(set(need)):
        missing = [LABELS.get(x, x) for x in need if x not in got]
        return {"error": f"Tick each detail once you've checked it against the source ({', '.join(missing) or 'the list has changed: check again'})."}
    try:
        new = verify.dismiss_finding(record, f, by, note)
    except verify.NotVerifiable as exc:
        return {"error": str(exc)}
    rep = reaudit(new, report)
    new = _apply(new, rep, by)
    return {"record": new, "report": _render(rep)}


def approve(record: dict, report: dict, by: str, note: str = "") -> dict:
    """A record no registry knows, approved by a person who read the source: what's still open that a
    person settles (no DOI, not found) is set aside first. {"record", "report"} or {"error"}. (A record
    whose registry agreed but can't confirm some details goes through confirm, its details listed.)"""
    report = own(report)
    if report is None:
        return {"error": NOT_MINE}
    new = copy.deepcopy(record)
    rep = reaudit(new, report)
    if any(f["id"] == verify.NEEDS_PERSON and not f.get("dismissed") for f in rep.get("findings") or []):
        return {"error": "Its registry knows it: confirm the details it can't (Confirm These Details…).", "report": _render(rep)}
    for f in rep.get("findings") or []:
        if not f.get("dismissed") and f["id"] in verify.HAND_SETTLES + ("registry-not-found",):
            new = verify.dismiss_finding(new, f, by, note or "Checked against the source by hand")
    rep = reaudit(new, report)
    try:
        new = verify.approve_by_hand(new, rep, by, note)
    except verify.NotVerifiable as exc:
        return {"error": str(exc), "report": _render(rep)}
    return {"record": _with_held(new, rep), "report": _render(rep)}


# Comparing two copies ------------------------------------------------------------------------------

# Another copy's details (Use Mine, Use Mine for All, Combine's Take Theirs, citing again) have no
# registry behind them: a co-author's file, a library, a library cited again. So nothing they change is
# "safe": a copy starts ticked only when it changes nothing a style prints and no identifier.
_ID_FIELD = re.compile(r"(?i)doi|url|isbn|issn|pmid|pmcid|arxiv|eprint|handle|urn")


def quiet_field(field) -> bool:
    """A detail another copy may change and still start ticked: one no style prints and that names
    nothing (labapp verify.NEVER_PRINTED, which the fingerprint leaves out: the abstract, keywords, the
    processor's own numbers; a field outside CSL, which no style reads). Never an identifier, whatever
    its field (DOI, URL, ISBN, ISSN, PMID, PMCID, arXiv…), never a name, date or anything printed (an
    accessed date and a note print in some styles: not quiet)."""
    f = str(field)
    if _ID_FIELD.search(f) or f in verify.IDENTIFIERS:
        return False
    return f not in verify.FINGERPRINT_FIELDS[verify.FINGERPRINT_VERSION]


def copy_starts_ticked(before: dict | None, after: dict | None) -> bool:
    """Whether another copy (no registry behind it) starts ticked in a preview: only when every detail it
    changes is quiet (quiet_field) and it doesn't take a verified record's place with one that isn't."""
    a, b = verify.csl_of(before or {}), verify.csl_of(after or {})
    empty = (None, "", [], {})
    changed = [f for f in set(a) | set(b) if a.get(f) != b.get(f) and not (a.get(f) in empty and b.get(f) in empty)]
    downgrade = status(before or {}) == "verified" and status(after or {}) != "verified"
    return not downgrade and all(quiet_field(f) for f in changed)


def compare(before: dict | None, after: dict | None) -> dict:
    """What would change if `after` took the place of `before` (the document's copy, a library's, a
    co-author's): {"fields": [{"field", "label", "before", "after"}] (every printed field, markup
    included), "before": its status, "after": its status, "downgrade": a verified record giving way
    to one that isn't, "ticked": whether the choice starts ticked (copy_starts_ticked: only when it
    changes nothing printed and no identifier), "replaces": the details named in its warning, those
    that would point at another paper, other people or another year (a DOI added, taken out or another
    (refprep.same_doi), any change to a name list, a year added, taken out or another), "beforeMark" /
    "afterMark": how each one's mark was earned (mark_view)}."""
    from . import refprep
    a, b = verify.csl_of(before or {}), verify.csl_of(after or {})
    empty = (None, "", [], {})
    fields = []
    names = list(dict.fromkeys([*SHOWN, *verify.FINGERPRINT_FIELDS[verify.FINGERPRINT_VERSION]]))
    for f in names:
        if a.get(f) in empty and b.get(f) in empty:
            continue
        if a.get(f) != b.get(f):
            fields.append({"field": f, "label": LABELS.get(f, f), "before": show(f, a.get(f)), "after": show(f, b.get(f))})
    sb, sa = status(before or {}), status(after or {})
    replaces = []
    if (a.get("DOI") or b.get("DOI")) and not refprep.same_doi(a.get("DOI"), b.get("DOI")):
        replaces.append(LABELS.get("DOI", "DOI"))
    for role in NAME_FIELDS:   # (any change to who is named: no _names_kept here, no registry behind a copy)
        if (a.get(role) or b.get(role)) and a.get(role) != b.get(role):
            replaces.append(LABELS.get(role, role))
    if (a.get("issued") or b.get("issued")) and _year(a.get("issued")) != _year(b.get("issued")):
        replaces.append(LABELS.get("issued", "Year"))
    return {"fields": fields, "before": sb, "after": sa, "downgrade": sb == "verified" and sa != "verified" and bool(fields),
            "ticked": copy_starts_ticked(before, after), "replaces": replaces,
            "beforeMark": mark_view(before or {}), "afterMark": mark_view(after or {})}
