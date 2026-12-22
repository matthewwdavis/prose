"""Journals of your own (Layout ▸ Journal ▸ My Journals…): a journal prose doesn't list, added with
its publisher's LaTeX files or built from a form.

The journal itself is one entry in the list prose shares with mosaic (_labapp/journals.py), so one
added in either app is in both. Since 2026-11-17 each entry holds the journal's whole journal file
("journal": docs/journal-format.md), which can have everything a built-in journal has (legends,
figure references, house style, statements, cover letter, limits, Word layout...); house() makes
prose's settings from it. The My Journals form edits the part it shows, kept beside it as "manuscript"
(journalfile.form_of / apply_form: a field the form changes goes into the file, the rest stays):

    paper             "a4" or "letter"
    margin_mm         the page's margins
    font, size_pt     the text
    line_spacing      1, 1.15, 1.5 or 2
    columns           1 or 2 (the LaTeX export; prose's own pages are always one column)
    label, bar        how figures are named ("Fig.", "Figure", "Fig"), and "Fig. 1 |" for a caption bar
    csl               its reference style: {"name": the style's name in the Citation Style Language
                      repository} or {"file": True} (a .csl file you chose), kept in its folder
    sections          the headings it expects, in order ("Introduction", …, "References", …)
    numbered_headings 1, 1.1, 1.1.1
    limits            {"abstract_words", "main_text_words", "title_chars", "references", "figures",
                      "tables", "display_items"}: what Check reports against
    latex             None (a standard article in the settings above), or {"class": "x.cls",
                      "files": [...], "options": "..."}: the publisher's LaTeX files, in its folder;
                      the class may instead be one of the files prose gets from the publisher on
                      first use (the journal file's latex.fetch, templatefiles.py: Wiley's USG.cls),
                      which are never in its folder: fetched() names them

Each has a folder, <settings>/journals/<id>/: style.csl, journal.latex (the LaTeX wrapper, a text
file you may edit: prose writes it again only when you ask), template.json, and the publisher's
files. In prose a journal of your own is a house template (journals.py: HOUSE) whose key is
"my_" + its id.

A journal is passed on as one file (.prosejournal: its journal file, with its wrapper and its
reference style written in; never the publisher's files, which each person adds themselves). An
older .prosejournal (a zip of its entry, wrapper and style) is read and upgraded.
"""
from __future__ import annotations

import datetime
import json
import os
import re
import shutil
import subprocess
import tempfile
import urllib.request
import zipfile

from . import __version__
from . import journalplaces   # noqa: F401 (first: where journals that aren't in prose's download are kept)
from ._labapp import journalfile as _files
from ._labapp import journals as _table
from ._labapp import kept as _shared
from .constants import SETTINGS_DIR

PREFIX = "my_"
CSL_RAW = "https://raw.githubusercontent.com/citation-style-language/styles/master/"
DEFAULTS = {"paper": "a4", "margin_mm": 25.0, "font": "Times New Roman", "size_pt": 12.0, "line_spacing": 1.0, "columns": 1,
            "label": "Figure", "bar": False, "csl": {"name": "nature"}, "sections": [], "numbered_headings": False,
            "limits": {}, "latex": None}
LIMIT_KEYS = ("title_chars", "abstract_words", "main_text_words", "references", "figures", "tables", "display_items")
SUPPORT = (".cls", ".sty", ".bst", ".clo", ".cfg", ".def", ".fd", ".bbx", ".cbx", ".lbx", ".ldf", ".eps", ".pdf", ".png", ".jpg")
MAX_FILE = 5 * 1024 * 1024


def settings() -> str:
    return os.environ.get("PROSE_HOME") or SETTINGS_DIR


def user_file() -> str:
    """The list prose shares with mosaic (journals.json in PROSE_HOME when that's set: tests)."""
    if os.environ.get("PROSE_HOME"):
        return os.path.join(os.environ["PROSE_HOME"], "journals.json")
    return _table.shared_user_file()


def folder(ident: str) -> str:
    if not re.fullmatch(r"[a-z0-9_]{1,40}", ident or ""):
        raise ValueError(f"not a journal's id: {ident!r}")
    return os.path.join(settings(), "journals", ident)


def entries() -> list[dict]:
    """Every journal of your own (mosaic's too: those have figure sizes only)."""
    return _table.read_user(user_file())


# Checking what the form sends ------------------------------------------------------------------------

def fetched(journal: dict | None) -> list[str]:
    """The files a journal's LaTeX gets from its publisher on first use (its latex.fetch:
    templatefiles.py), which can't do without: the ones it needs and the ones made from them. Its
    class may be one of them (Wiley's USG.cls): never in its own files, which are passed on."""
    fx = ((journal or {}).get("latex") or {}).get("fetch") if isinstance(journal, dict) else None
    if not isinstance(fx, dict):
        return []
    names = [*(fx.get("files") or {}), *(fx.get("derived") or {})]
    return [n for n in dict.fromkeys(str(n) for n in names) if _shared.safe_name(n)]


def manuscript_of(entry: dict) -> dict:
    """An entry's form, checked (clean_manuscript), with the files its journal fetches."""
    return clean_manuscript(entry.get("manuscript"), fetched(journal_of(entry)))


def clean_manuscript(m: dict | None, from_publisher: list[str] | tuple = ()) -> dict:
    """prose's part of a journal, as it's kept; ValueError says what's wrong, in plain words.
    from_publisher: the files its journal gets from the publisher on first use (fetched()), where
    its class may be instead of among its own files."""
    m = {**DEFAULTS, **(m or {})}

    def number(value, what, low, high):
        try:
            v = float(value)
        except (TypeError, ValueError):
            raise ValueError(f"{what} needs a number.") from None
        if not low <= v <= high:
            raise ValueError(f"{what} has to be between {low:g} and {high:g}.")
        return v
    out = {
        "paper": m["paper"] if m["paper"] in ("a4", "letter") else "a4",
        "margin_mm": number(m["margin_mm"], "The margin", 5, 60),
        "font": " ".join(str(m["font"] or "").split())[:60] or DEFAULTS["font"],
        "size_pt": number(m["size_pt"], "The text size", 6, 24),
        "line_spacing": number(m["line_spacing"], "The line spacing", 1, 3),
        "columns": 2 if str(m["columns"]) == "2" else 1,
        "label": m["label"] if m["label"] in ("Figure", "Fig.", "Fig") else "Figure",
        "bar": bool(m["bar"]),
        "numbered_headings": bool(m["numbered_headings"]),
        "sections": [" ".join(str(s).split())[:80] for s in (m["sections"] or []) if str(s).strip()][:40],
        "limits": {}, "latex": None,
    }
    if len({s.lower() for s in out["sections"]}) != len(out["sections"]):
        raise ValueError("Two sections have the same heading; give each its own.")
    csl = m["csl"] if isinstance(m["csl"], dict) else {}
    name = re.sub(r"[^a-z0-9-]", "", str(csl.get("name") or "").lower())[:120]
    out["csl"] = {"file": True} if csl.get("file") else {"name": name or "nature"}
    for k in LIMIT_KEYS:
        v = (m["limits"] or {}).get(k)
        if v not in (None, ""):
            out["limits"][k] = int(number(v, "A limit", 1, 1_000_000))
    lx = m["latex"]
    if isinstance(lx, dict) and lx.get("class"):
        files = [f for f in (lx.get("files") or []) if _rel_ok(str(f))][:400]
        if not _shared.safe_name(str(lx["class"])) or (lx["class"] not in files and lx["class"] not in from_publisher):
            raise ValueError("The LaTeX class isn't among the journal's files.")
        out["latex"] = {"class": lx["class"], "files": files, "options": re.sub(r"[^A-Za-z0-9,=. -]", "", str(lx.get("options") or ""))[:120]}
    return out


# What prose makes of them (journals.py) ---------------------------------------------------------------

def key_of(entry: dict) -> str:
    return PREFIX + entry["id"]


def journal_of(entry: dict) -> dict:
    """The journal file of one of your own journals (an entry from mosaic or an older prose: made from its sizes and form)."""
    j = entry.get("journal")
    return j if isinstance(j, dict) and j.get("format") else _files.from_legacy(entry)


OWN_SECTIONS = ("figure_refs", "legends", "submission", "supplement", "abbreviations", "table_notes", "cover_letter", "statements")


def house() -> dict:
    """{key: a house template's settings} for each journal of your own, from its journal file: the
    form's settings, and whatever else the file holds (its legends, figure references, house style,
    supplement, statements, cover letter, limits, Word layout...: everything a built-in journal can
    have). Ones added in mosaic get prose's usual page until they're edited here."""
    out = {}
    for e in entries():
        j = _files.complete(journal_of(e))
        try:
            m = clean_manuscript(e.get("manuscript"), fetched(j))
        except ValueError:
            m = clean_manuscript(None)
        d = folder(e["id"])
        spec = _spec(j, m, d, "My journals")
        spec.update({"_user": True, "_id": e["id"], "_mosaic_name": e["name"]})
        out[key_of(e)] = spec
    return out


def _spec(j: dict, m: dict, d: str, group: str) -> dict:
    """A journal file as prose's house-template settings (house(), library_spec())."""
    from .journals import house_settings
    csl = os.path.join(d, "style.csl")
    spec = house_settings(j)
    spec.pop("csl", None)
    spec.pop("mosaic", None)
    spec.pop("figure_widths_mm", None)
    spec["publisher"] = group   # (the Journal menu's group for them; the file keeps its publisher)
    spec.setdefault("styles", _files._styles(DEFAULTS["font"], DEFAULTS["size_pt"]))
    spec.setdefault("margin_mm", j["page"]["margin_mm"])
    fig = j.get("figures") or {}
    spec["figure_widths_mm"] = {t["name"].lower(): t["width_mm"] for t in fig.get("types", [])}
    spec["figure_depth_mm"] = fig.get("depth_mm")
    spec["figure_note"] = fig.get("note", "")
    for k in ("any_width", "max_width_mm"):
        if k in fig:
            spec[f"figure_{k}"] = fig[k]
    spec["numbered-headings"] = bool((j.get("text") or {}).get("numbered_headings"))
    for k in OWN_SECTIONS:
        if j.get(k) is not None:
            spec[k] = _files.strip_evidence(j[k])
    if (j.get("word") or {}).get("layout"):
        spec["word_layout"] = j["word"]["layout"]
    if j.get("sources"):
        spec["sources"] = j["sources"]   # (its author pages, for the Submission Package's link: journals.author_page)
    spec.update({"_folder": d, "_csl": csl if os.path.isfile(csl) else None,
                 "_limits": m["limits"], "_limits_full": _files.strip_evidence(j.get("limits")), "_manuscript": m})
    return spec


def library_style(journal: dict, d: str, fetch: bool = True) -> bool:
    """A library journal's reference style in its folder (d): the file's own, else (fetch) the one
    it names, from the CSL repository, once. False when it isn't there yet (offline): prose's
    general style stands in, and it's tried again next time the journal is chosen."""
    style = os.path.join(d, "style.csl")
    if os.path.isfile(style):
        return True
    ref = journal.get("references") or {}
    text = ref.get("csl_text") if "<style" in str(ref.get("csl_text") or "") else None
    if text is None and ref.get("csl") and fetch:
        try:
            text = fetch_csl(ref["csl"])
        except ValueError:
            text = None
    if not text:
        return False
    os.makedirs(d, exist_ok=True)
    with open(style + ".tmp", "w", encoding="utf-8") as fh:
        fh.write(text)
    os.replace(style + ".tmp", style)
    return True


def library_spec(journal: dict, d: str) -> dict:
    """A journal fetched from the library (journallibrary.py), as prose lists it: like one of your
    own, under its own id, in "From the library", with its badge and version. Its folder (d) gets its
    reference style (the file's own, else fetched once from the CSL repository; prose's general one
    when that can't be reached) and its LaTeX wrapper (the file's, else prose's standard one)."""
    j = _files.complete(journal)
    entry = _table.clean({"journal": journal})
    try:
        m = clean_manuscript(entry.get("manuscript"), fetched(journal))
    except ValueError:
        m = clean_manuscript(None)
    os.makedirs(d, exist_ok=True)
    library_style(journal, d, fetch=False)
    lx = journal.get("latex") or {}
    wrap = os.path.join(d, "journal.latex")
    if not os.path.isfile(wrap):
        with open(wrap + ".tmp", "w", encoding="utf-8") as fh:
            fh.write(lx["wrapper_text"] if lx.get("wrapper_text") else wrapper(journal["name"], m))
        os.replace(wrap + ".tmp", wrap)
    _shared.write_json(os.path.join(d, "template.json"), {"files": list(m["latex"]["files"]) if m["latex"] else [], "publisher": "From the library",
                                                          "citations": "csl", "wrapper_for": m["latex"]["class"] if m["latex"] else "article",
                                                          "note": f"{journal['name']}: from the journal library", "csl_name": m["csl"].get("name"),
                                                          **_fetch_spec(journal, m)}, indent=1)
    spec = _spec(j, m, d, "From the library")
    status = (journal.get("verified") or {}).get("status", "unverified")
    spec.update({"_library": True, "_id": journal["id"], "_version": j.get("version", "1.0.0"), "_verified": status,
                 "_mosaic_name": journal["name"]})
    return spec


def limits(spec: dict) -> dict | None:
    """A journal of your own's limits, as a built-in journal's are kept (its file's "limits")."""
    full = spec.get("_limits_full")
    if not full or not any(v is not None for v in (full.get("limits") or {}).values()):
        return None
    keys = ("title_chars", "title_words", "abstract_words", "summary_words", "main_text_words", "methods_words", "legend_words",
            "display_items", "figures", "tables", "references", "keywords")
    out = {"article_type": full.get("article_type", "Article"), "source": full.get("source", "the limits you gave"),
           "checked": full.get("checked") or datetime.date.today().isoformat(),
           "limits": {k: (full.get("limits") or {}).get(k) for k in keys}, "counts": full.get("counts"), "notes": full.get("notes", "")}
    out.update({k: v for k, v in full.items() if k not in out})
    return out


# The reference style ---------------------------------------------------------------------------------

def _get(url: str) -> str | None:
    if not url.startswith("https://"):
        return None
    try:
        req = urllib.request.Request(url, headers={"User-Agent": f"prose/{__version__}"})
        with urllib.request.urlopen(req, timeout=30) as resp:   # noqa: S310 (https only, above)
            return resp.read(2_000_000).decode("utf-8")
    except (OSError, ValueError):
        return None


def fetch_csl(name: str) -> str:
    """A reference style by its name in the Citation Style Language repository ("the-plant-journal"),
    as text. A style that only points at another (a "dependent" style) gives the one it points at,
    which is the one that can be used. ValueError when there's no such style, or no connection."""
    name = re.sub(r"[^a-z0-9-]", "", name.lower())
    if not name:
        raise ValueError("Give the reference style's name.")
    from . import pandoc_io
    own = os.path.join(pandoc_io.TEMPLATES, "csl", name.replace("-", "_") + ".csl")
    if os.path.isfile(own):   # (one prose has already: no download)
        with open(own, encoding="utf-8") as fh:
            return fh.read()
    text = _get(f"{CSL_RAW}{name}.csl")
    if text is None:
        dep = _get(f"{CSL_RAW}dependent/{name}.csl") or ""
        parent = re.search(r'href="https?://www\.zotero\.org/styles/([a-z0-9-]+)"\s+rel="independent-parent"', dep) or \
            re.search(r'rel="independent-parent"\s+href="https?://www\.zotero\.org/styles/([a-z0-9-]+)"', dep)
        text = _get(f"{CSL_RAW}{parent.group(1)}.csl") if parent else None
    if text is None or "<style" not in text:
        raise ValueError(f"There's no reference style called “{name}” in the Citation Style Language list (or prose couldn't reach it). "
                         "Look the journal up at zotero.org/styles: the name is the end of the style's address. Or choose a .csl file.")
    return text


def csl_name(journal_name: str) -> str:
    """A guess at a journal's style name: "The Plant Journal" -> "the-plant-journal"."""
    return re.sub(r"[^a-z0-9]+", "-", journal_name.lower().replace("&", "and")).strip("-")


# The LaTeX wrapper -----------------------------------------------------------------------------------

def wrapper(name: str, m: dict) -> str:
    """journal.latex for a journal of your own: prose's standard wrapper (the general journal's:
    title, authors, abstract, the text, the references written out in its reference style), in its
    publisher's class when it has one, else a standard article laid out by its settings."""
    from . import pandoc_io
    with open(os.path.join(pandoc_io.TEMPLATES, "general", "journal.latex"), encoding="utf-8") as fh:
        base = fh.read()
    start, rest = base.index("\\documentclass"), base.index("\\usepackage{graphicx}")
    lx = m.get("latex")
    paper = "a4paper" if m["paper"] == "a4" else "letterpaper"
    spacing = ("$if(submission)$\n\\usepackage{setspace}\n\\doublespacing\n$else$\n"
               + (f"\\usepackage{{setspace}}\n\\setstretch{{{m['line_spacing']:g}}}\n" if m["line_spacing"] != 1 else "") + "$endif$\n")
    if lx:
        head = (f"%% prose: {name}, in its publisher's LaTeX class ({lx['class']}), with prose's standard wrapper.\n"
                "%% You may edit this file (a class with its own commands for the title, authors or abstract\n"
                "%% needs them here); prose writes it again only when you ask (My Journals ▸ Make the Wrapper Again).\n"
                f"\\documentclass[{lx['options']}]{{{os.path.splitext(lx['class'])[0]}}}\n")
    else:
        size = min((10, 11, 12), key=lambda s: abs(s - m["size_pt"]))
        sans = any(w in m["font"].lower() for w in ("arial", "helvet", "calibri", "verdana", "tahoma", "sans", "gill"))
        head = (f"%% prose: {name}, a journal of your own: a standard article laid out by its settings.\n"
                f"\\documentclass[{size}pt,{paper}{',twocolumn' if m['columns'] == 2 else ''}]{{article}}\n"
                f"\\usepackage[margin={m['margin_mm']:g}mm]{{geometry}}\n\\usepackage[T1]{{fontenc}}\n"
                + ("\\usepackage[scaled]{helvet}\n\\renewcommand{\\familydefault}{\\sfdefault}\n" if sans else "\\usepackage{mathptmx}\n")
                + spacing)
    body = base[rest:]
    body = body.replace("\\usepackage[numbers,sort&compress]{natbib}\n", "")   # (the references are written out by pandoc, in the style chosen)
    if lx:
        # The class sets its own page and loads its own packages: each package prose's wrapper needs
        # is loaded only if the class hasn't (with other options, LaTeX would stop at the clash)
        def guarded(match):
            opts, names = match.group(1) or "", match.group(2)
            return "\n".join(f"\\makeatletter\\@ifpackageloaded{{{n.strip()}}}{{}}{{\\usepackage{opts}{{{n.strip()}}}}}\\makeatother"
                             for n in names.split(","))
        body = re.sub(r"^\\usepackage(\[[^\]]*\])?\{([^}]*)\}$", guarded, body, flags=re.M)
    else:
        body = body.replace("$if(submission)$\n\\usepackage{lineno}\n\\linenumbers\n\\usepackage{setspace}\n\\doublespacing\n$endif$\n",
                            "$if(submission)$\n\\usepackage{lineno}\n\\linenumbers\n$endif$\n")
    if m["numbered_headings"] is False:
        body = body.replace("\\begin{document}", "\\setcounter{secnumdepth}{0}\n\\begin{document}", 1)
    cut = body.index("$if(bibstem)$")   # (no BibTeX: the references are in the text, written out by pandoc)
    body = body[:cut] + "\\end{document}\n"
    # What pandoc's written-out references need (as the in-house template has them)
    with open(os.path.join(pandoc_io.TEMPLATES, "biorxiv_house", "journal.latex"), encoding="utf-8") as fh:
        house = fh.read()
    a = house.index("$if(csl-refs)$")
    refs = house[a:house.index("$endif$", house.index("\\newcommand{\\CSLIndent}")) + len("$endif$\n")]
    refs = refs.replace("in Nature's style", "in the journal's reference style")
    return head + body.replace("\\title{$title$}", refs + "\n\\title{$title$}", 1)


def write_files(entry: dict, m: dict, again: bool = False) -> None:
    """A journal's folder brought up to date: template.json, and the wrapper (made the first time,
    again when its class changes or it has none, or when asked: `again`)."""
    d = folder(entry["id"])
    os.makedirs(d, exist_ok=True)
    lx = m.get("latex")
    spec_path = os.path.join(d, "template.json")
    before = _shared.read_json(spec_path, {})
    wrap = os.path.join(d, "journal.latex")
    made_for = before.get("wrapper_for")
    now_for = lx["class"] if lx else "article"
    if again or not os.path.isfile(wrap) or made_for != now_for or not lx:   # (a built journal follows its settings every time)
        with open(wrap + ".tmp", "w", encoding="utf-8") as fh:
            fh.write(wrapper(entry["name"], m))
        os.replace(wrap + ".tmp", wrap)
    _shared.write_json(spec_path, {"files": list(lx["files"]) if lx else [], "publisher": "My journals", "citations": "csl",
                                   "wrapper_for": now_for, "note": f"{entry['name']}: a journal of your own",
                                   **_fetch_spec(journal_of(entry), m)}, indent=1)


def _fetch_spec(journal: dict, m: dict) -> dict:
    """template.json's "fetch" for a journal whose publisher's class takes files from the publisher
    (its file's latex.fetch), so the LaTeX export and the Word layout get them as a built-in
    journal's (templatefiles.py); {} for one without, or set in prose's standard article."""
    fx = (journal.get("latex") or {}).get("fetch")
    return {"fetch": json.loads(json.dumps(fx))} if m.get("latex") and isinstance(fx, dict) and fx.get("store") else {}


def _rel_ok(rel: str) -> bool:
    parts = rel.split("/")
    return bool(rel) and len(rel) < 200 and all(_shared.safe_name(p) for p in parts)


def add_latex_files(ident: str, source: str) -> dict:
    """Take a publisher's LaTeX files into a journal's folder from a .zip, a folder or a .cls:
    its class, styles, reference styles and the pictures its class uses, laid out as in the
    package from the class's own folder down (a class may ask for "images/logo"); nothing else.
    {"files": [paths], "classes": [the .cls files], "class": the one to use, if it's clear}."""
    d = folder(ident)
    os.makedirs(d, exist_ok=True)
    found: list[tuple[str, object]] = []   # (path in the package with / between folders, a function reading it)
    if os.path.isdir(source):
        for where, _, names in os.walk(source):
            for n in sorted(names):
                p = os.path.join(where, n)
                if os.path.getsize(p) <= MAX_FILE:
                    found.append((os.path.relpath(p, source).replace(os.sep, "/"), lambda p=p: open(p, "rb").read()))
    elif zipfile.is_zipfile(source):
        z = zipfile.ZipFile(source)
        for info in sorted(z.infolist(), key=lambda i: i.filename):
            if not info.is_dir() and info.file_size <= MAX_FILE:
                found.append((info.filename.replace("\\", "/"), lambda info=info: z.read(info)))
    elif os.path.isfile(source) and os.path.getsize(source) <= MAX_FILE:
        found.append((os.path.basename(source), lambda: open(source, "rb").read()))
    found = [(p, r) for p, r in found if os.path.splitext(p)[1].lower() in SUPPORT and "__MACOSX" not in p]
    class_dirs = sorted({os.path.dirname(p) for p, _ in found if p.lower().endswith(".cls")}, key=len)
    if not class_dirs:
        raise ValueError("There's no LaTeX class (a .cls file) in what you chose. Choose the publisher's template package (a .zip), "
                         "its folder, or the .cls file itself.")
    top = class_dirs[0]   # (the folder the class is in: what's beside and below it is taken)
    taken = []
    inside = [(p, r) for p, r in found if not top or p.startswith(top + "/")]
    outside = [(p, r) for p, r in found if top and not p.startswith(top + "/")]
    for path, read in [*inside, *outside]:
        # (from the class's folder down as laid out; what's elsewhere in the package beside the class, by name)
        rel = (path[len(top) + 1:] if top else path) if (path, read) in inside else os.path.basename(path)
        if not _rel_ok(rel) or rel in ("journal.latex", "template.json", "style.csl") or rel.lower() in {t.lower() for t in taken}:
            continue
        dest = os.path.join(d, *rel.split("/"))
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest + ".tmp", "wb") as fh:
            fh.write(read())
        os.replace(dest + ".tmp", dest)
        taken.append(rel)
    classes = sorted(f for f in taken if f.lower().endswith(".cls") and "/" not in f)
    return {"files": sorted(taken), "classes": classes, "class": classes[0] if len(classes) == 1 else None}


SAMPLE = {"pandoc-api-version": [1, 23, 1], "meta": {
    "title": {"t": "MetaInlines", "c": [{"t": "Str", "c": "A sample to try the template"}]},
    "authors": {"t": "MetaList", "c": [{"t": "MetaMap", "c": {
        "given": {"t": "MetaInlines", "c": [{"t": "Str", "c": "Ana"}]}, "family": {"t": "MetaInlines", "c": [{"t": "Str", "c": "Lopez"}]},
        "affiliation": {"t": "MetaInlines", "c": [{"t": "Str", "c": "1"}]}}}]},
    "affiliations": {"t": "MetaList", "c": [{"t": "MetaMap", "c": {
        "id": {"t": "MetaInlines", "c": [{"t": "Str", "c": "1"}]}, "name": {"t": "MetaInlines", "c": [{"t": "Str", "c": "A University"}]}}}]},
    "abstract": {"t": "MetaBlocks", "c": [{"t": "Para", "c": [{"t": "Str", "c": "An abstract of a few words."}]}]}},
    "blocks": [{"t": "Header", "c": [1, ["introduction", [], []], [{"t": "Str", "c": "Introduction"}]]},
               {"t": "Para", "c": [{"t": "Str", "c": "A paragraph of text, to see that the class sets it."}]},
               {"t": "Header", "c": [1, ["results", [], []], [{"t": "Str", "c": "Results"}]]},
               {"t": "Para", "c": [{"t": "Str", "c": "Another paragraph."}]}]}


def try_latex(ident: str) -> dict:
    """Set a short sample in the journal's LaTeX (its wrapper and files) with Tectonic:
    {"ok": bool, "log": the end of what LaTeX said, "why": the first error in plain sight}."""
    from . import pandoc_io
    from .tools import HIDDEN, tool
    d = folder(ident)
    tectonic = tool("tectonic")
    if not tectonic:
        return {"ok": None, "log": "", "why": "Tectonic (the LaTeX program prose uses) isn't installed here, so the template couldn't be tried."}
    with tempfile.TemporaryDirectory(prefix="prose-try-") as tmp:
        shutil.copytree(d, tmp, dirs_exist_ok=True)
        try:
            tex = pandoc_io.run(["-f", "json", "-t", "latex", f"--template={os.path.join(d, 'journal.latex')}"], json.dumps(SAMPLE)).decode("utf-8")
        except Exception as exc:   # noqa: BLE001 (the wrapper itself is wrong)
            return {"ok": False, "log": str(exc)[-2000:], "why": "prose couldn't fill in the wrapper (journal.latex)."}
        with open(os.path.join(tmp, "sample.tex"), "w", encoding="utf-8") as fh:
            fh.write(tex)
        try:
            out = subprocess.run([tectonic, "--keep-logs", "sample.tex"], cwd=tmp, capture_output=True, text=True,
                                 encoding="utf-8", errors="replace", timeout=300, **HIDDEN)
        except (OSError, subprocess.TimeoutExpired) as exc:
            return {"ok": False, "log": str(exc), "why": "LaTeX didn't finish."}
        log = (out.stdout + "\n" + out.stderr).strip()
        ok = out.returncode == 0 and os.path.isfile(os.path.join(tmp, "sample.pdf"))
        first = next((ln.strip() for ln in log.splitlines() if ln.startswith(("error:", "! ")) or "Undefined control sequence" in ln), "")
        return {"ok": ok, "log": log[-3000:], "why": "" if ok else (first or "LaTeX stopped with an error.")}


# Keeping, deleting, passing on ---------------------------------------------------------------------------

def save(entry: dict, csl_file: str | None = None, latex_source: str | None = None, again: bool = False) -> dict:
    """Keep a journal of your own (new, or changed: by its id). csl_file: a .csl you chose;
    latex_source: the publisher's files (a .zip, a folder or a .cls). Returns
    {"entry", "key", "tried": try_latex's answer when it has a publisher's class, "notes": []}."""
    notes: list[str] = []
    probe = _table.clean({k: v for k, v in entry.items() if k not in ("manuscript", "journal")})   # (its name and sizes, checked first)
    m_in = dict(entry.get("manuscript") or {})
    ident = probe["id"]
    others = [e for e in entries() if e["id"] != ident]
    if any(e["name"].lower() == probe["name"].lower() for e in others):
        raise ValueError(f"You already have a journal called {probe['name']}.")
    d = folder(ident)
    os.makedirs(d, exist_ok=True)
    if latex_source:
        got = add_latex_files(ident, latex_source)
        chosen = (m_in.get("latex") or {}).get("class")
        cls = chosen if chosen in got["classes"] else got["class"] or got["classes"][0]
        if len(got["classes"]) > 1 and chosen not in got["classes"]:
            notes.append(f"The package has {len(got['classes'])} classes ({', '.join(got['classes'])}); prose uses {cls}. Edit the journal to choose another.")
        m_in["latex"] = {"class": cls, "files": got["files"], "options": (m_in.get("latex") or {}).get("options", "")}
    before = next((e for e in entries() if e["id"] == ident), None)
    full_in = entry.get("journal") if isinstance(entry.get("journal"), dict) else None
    m = clean_manuscript(m_in, fetched(full_in if full_in is not None else journal_of(before) if before else None))
    style = os.path.join(d, "style.csl")
    if csl_file:
        with open(csl_file, encoding="utf-8") as fh:
            text = fh.read(2_000_000)
        if "<style" not in text:
            raise ValueError("That isn't a reference style (a .csl file).")
        m["csl"] = {"file": True}
    elif m["csl"].get("name"):
        before = (_shared.read_json(os.path.join(d, "template.json"), {}) or {}).get("csl_name")
        text = None if before == m["csl"]["name"] and os.path.isfile(style) else fetch_csl(m["csl"]["name"])
    else:
        text = None
        if not os.path.isfile(style):
            raise ValueError("Choose the journal's reference style.")
    if text is not None:
        with open(style + ".tmp", "w", encoding="utf-8") as fh:
            fh.write(text)
        os.replace(style + ".tmp", style)
    # (the form's fields go into the journal's file; what else the file holds stays: _table.clean)
    full = entry.get("journal") if isinstance(entry.get("journal"), dict) else None
    sizes = {k: v for k, v in probe.items() if k not in ("journal", "manuscript")}
    kept = _table.write_user(user_file(), [*others, {**sizes, "manuscript": m, **({"journal": full} if full else {})}])
    mine = next(e for e in kept if e["id"] == ident)
    write_files(mine, m, again)
    spec = _shared.read_json(os.path.join(d, "template.json"), {})
    _shared.write_json(os.path.join(d, "template.json"), {**spec, "csl_name": m["csl"].get("name")}, indent=1)
    tried = try_latex(ident) if m["latex"] else None
    return {"entry": mine, "key": key_of(mine), "tried": tried, "notes": notes}


def delete(ident: str) -> None:
    """Take a journal off your list (mosaic's too) and remove its folder."""
    _table.write_user(user_file(), [e for e in entries() if e["id"] != ident])
    shutil.rmtree(folder(ident), ignore_errors=True)   # prose's own folder for this journal


def journal_file(ident: str) -> dict:
    """One of your own journals as a whole journal file to pass on: its settings and everything else
    it holds, with its reference style ("references.csl_text") and, where it uses its publisher's
    class, its LaTeX wrapper ("latex.wrapper_text") written into it. The publisher's LaTeX files
    stay out (each person adds those themselves); their names go along (latex.files)."""
    e = next((e for e in entries() if e["id"] == ident), None)
    if e is None:
        raise ValueError("There's no such journal.")
    j = json.loads(json.dumps(journal_of(e)))
    d = folder(ident)
    lx = j.setdefault("latex", {})
    lx.pop("wrapper_text", None)
    if lx.get("class") and os.path.isfile(os.path.join(d, "journal.latex")):
        with open(os.path.join(d, "journal.latex"), encoding="utf-8") as fh:
            lx["wrapper_text"] = fh.read()
    if os.path.isfile(os.path.join(d, "style.csl")):
        with open(os.path.join(d, "style.csl"), encoding="utf-8") as fh:
            j.setdefault("references", {})["csl_text"] = fh.read()
    return j


def export(ident: str, path: str) -> str:
    """A journal as one file to pass on (.prosejournal: a journal file, docs/journal-format.md)."""
    text = _files.dumps(journal_file(ident))
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(text)
    os.replace(tmp, path)
    return path


def import_(path: str) -> dict:
    """A journal from a file someone passed on: a journal file (export; one written by hand or from
    the library), or an older .prosejournal (a zip), upgraded. {"entry", "key", "needs": the
    publisher's files it uses, to add (Edit ▸ the publisher's LaTeX files), "notes"}."""
    try:
        j = _files.read_any(path)
    except _files.JournalFileError as exc:
        raise ValueError(f"That isn't a journal file prose can use: {'; '.join(exc.problems[:3])}.") from None
    except OSError:
        raise ValueError("That isn't a journal file from prose.") from None
    if any(x["name"].lower() == j["name"].lower() or x["id"] == j["id"] for x in entries()):
        raise ValueError(f"You already have a journal called {j['name']}. Delete or rename it first.")
    # (a built-in journal's file, under its id now or one it had before: journals.current_key)
    from .journals import FILES, current_key
    if j["name"].lower() in {n.lower() for n in _table.BUILT_IN} or current_key(j["id"]) in FILES:
        raise ValueError(f"{j['name']} is one of the journals prose has already; give yours another name and id.")
    if not (j.get("figures") or {}).get("types"):
        raise ValueError(f"{j['name']}'s file gives no figure sizes (figures.types and figures.depth_mm), which every journal of your own needs.")
    lx = j.setdefault("latex", {})
    wrap = lx.pop("wrapper_text", None)
    ref = j.setdefault("references", {})
    style = ref.pop("csl_text", None)
    d = folder(j["id"])
    os.makedirs(d, exist_ok=True)
    if style and "<style" in style:
        with open(os.path.join(d, "style.csl"), "w", encoding="utf-8") as fh:
            fh.write(style)
        ref["file"] = "style.csl"
    elif not os.path.isfile(os.path.join(d, "style.csl")):
        with open(os.path.join(d, "style.csl"), "w", encoding="utf-8") as fh:
            fh.write(fetch_csl(ref.get("csl") or "nature"))
        ref["file"] = "style.csl"
    kept = _table.write_user(user_file(), [*entries(), {"journal": j}])
    mine = next(x for x in kept if x["id"] == j["id"])
    m = clean_manuscript(mine["manuscript"], fetched(journal_of(mine)))
    needs = [f for f in (m["latex"] or {}).get("files", []) if not os.path.isfile(os.path.join(d, f))] if m["latex"] else []
    write_files(mine, m)
    if wrap and m["latex"]:   # (the wrapper as it was passed on: it may have been adjusted for the class)
        with open(os.path.join(d, "journal.latex"), "w", encoding="utf-8") as fh:
            fh.write(wrap)
    spec = _shared.read_json(os.path.join(d, "template.json"), {})
    _shared.write_json(os.path.join(d, "template.json"), {**spec, "csl_name": m["csl"].get("name")}, indent=1)
    notes = [f"{j['name']} uses its publisher's LaTeX files, which aren't passed on: {', '.join(needs)}. "
             "Edit the journal and add the publisher's package to export LaTeX."] if needs else []
    return {"entry": mine, "key": key_of(mine), "needs": needs, "notes": notes}
