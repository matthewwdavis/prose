"""The journals prose has templates for.

Each built-in journal is one journal file (_labapp/builtin_journals/<key>.json, shared with mosaic,
which takes its figure sizes and rules from the same file; docs/journal-format.md explains every
field). To add a journal, add its file in labapp, list it in builtin_journals/index.json and
re-vendor. The tables below (SETUP, FIGURE_REFS, LEGENDS ...) are made from those files as prose
starts (_tables), so nothing here is kept by hand; the comments above each say what its fields mean,
and each file says where its facts come from (each section's "evidence", the file's "sources").

prose's download holds the starter set's files (the index's "core": Nature, Science, Cell, PNAS and
bioRxiv, with General, the cover letter and the dissertation); the other built-in journals' files are
fetched from the journal library the first time each is used, kept by an update from a prose that had
them, or come in a document (journallibrary.py). Their LaTeX and reference style files
(templates/<key>/, templates/csl/) are in every copy: only facts about a journal are ever fetched.
refresh_user() takes in one that has come, as new tables (_lock).

  publisher   for grouping the Journal menu: the shared table's (its "publisher", which mosaic
              groups its journal lists by too: the journal file's "group", else its "publisher");
              an in-house template's its file's "publisher"
  paper       the submission page: A4 (25 mm margins) or US Letter (1 inch margins)
  label, bar  how captions and cross-references name a figure ("Fig." / "Figure" / "Fig") and
              whether the caption number ends in a bar (Nature: "Fig. 1 |") or a full stop
  files       templates/csl/<file>.csl (reference style: the journal file's references.file) and
              templates/<key>/ (LaTeX: journal.latex and the publisher's class; what it needs is the
              journal file's "latex", which template_spec() gives as template.json had it)

The manuscript itself follows common submission practice: Times New Roman 12 pt, single spaced on
screen; the Submission Version adds line numbers and double spacing. Where a journal's own author
guidelines ask for a font and size (its journal file's "manuscript_font": Nature's Times New Roman
12 pt), the pages, PDF and Word file use it. A document's own font wins over both: the whole
document's (Format ▸ Font for Whole Document…, settings["font"]) and each style's (Home ▸ Font's
"Use … for all … text", settings["styles"]); document_styles() puts the two together.
"""
from __future__ import annotations

import json
import os
import re
import threading

from .fonts import typst_list

HERE = os.path.dirname(os.path.abspath(__file__))

from . import journalplaces   # noqa: E402,F401 (first: where journals that aren't in prose's download are kept)

# The journals' figure sizes, panel labels and figure rules: the table mosaic uses too (the shared
# library's, _labapp/journals.py), by journal name, each with its rules beside it
from ._labapp import journals as _figure_table   # noqa: E402

MOSAIC = {j["name"]: {**j, "rules": _figure_table.RULES.get(j["name"], {})} for j in _figure_table.JOURNALS}

from ._labapp import journalfile as _files   # noqa: E402

FILES: dict = {j["id"]: j for j in _files.builtin()}   # the built-in journal files, by key

from ._labapp import journallibrary as _library   # noqa: E402

RENAMED: dict = _library.RENAMED_IDS   # {an id a built-in journal had before: its id now}


def current_key(key):
    """A journal key as prose lists it now: an id a built-in journal had before (the shared table,
    _labapp/journallibrary.py RENAMED_IDS: the in-house bioRxiv template's has been "biorxiv_house"
    since 2026-12-15) becomes its new one; any other key (None too) comes back as it is. Every key read
    from outside (a document's settings, prefs, a call from the editor) goes through it before it's
    looked up, so a document saved with the old id opens in the same journal."""
    return _library.current_id(key) if isinstance(key, str) and key else key


def current_settings(settings):
    """A document's settings with each journal id in them as it is now (current_key): its journal,
    the journal a cover letter is for, and its versions' journals. A new dict where one changed."""
    if not isinstance(settings, dict):
        return settings
    out = dict(settings)
    for k in ("journal", "forJournal"):
        if isinstance(out.get(k), str):
            out[k] = current_key(out[k])
    vs = out.get("versions")
    if isinstance(vs, dict):
        vs = dict(vs)
        if isinstance(vs.get("all"), str):
            vs["all"] = current_key(vs["all"])
        if isinstance(vs.get("list"), list):
            vs["list"] = [{**v, "journal": current_key(v["journal"])} if isinstance(v, dict) and isinstance(v.get("journal"), str) else v
                          for v in vs["list"]]
        out["versions"] = vs
    return out if out != settings else settings
HOUSE_KINDS = ("house", "thesis", "letter")
# (an in-house template's settings as its house.json had them, in that file's order)
_HOUSE_ORDER = ("name", "publisher", "paper", "margin_mm", "label", "bar", "csl", "mosaic", "figure_fit_text", "thesis", "letter", "typst",
                "leading_em", "numbered-headings", "figure_widths_mm", "styles", "look", "starter", "word", "word-header-placeholder",
                "structure", "house_style")
_SECTIONS = (("figure_refs", "FIGURE_REFS"), ("legends", "LEGENDS"), ("supplement", "SUPPLEMENT"), ("house_style_from", "HOUSE_FROM"),
             ("abbreviations", "ABBREVIATIONS"), ("table_notes", "TABLE_NOTES"), ("cover_letter", "COVER_LETTER"),
             ("submission", "SUBMISSION"))


def structure_parts(spec: dict | None) -> dict | None:
    """A journal file's structure as the editor takes it: each part [kind, name, {options}]."""
    if spec is None:
        return None
    spec = _files.strip_evidence(spec)
    out = {}
    for k, v in spec.items():
        if k in ("front", "body", "back"):
            out[k] = [[p["kind"], p["name"], {o: x for o, x in p.items() if o not in ("kind", "name")}]
                      if len(p) > 2 else [p["kind"], p["name"]] for p in v]
        else:
            out[k] = v
    return out


def house_settings(j: dict) -> dict:
    """An in-house template's (or your own journal's) settings, from its journal file, as
    _build_house takes them."""
    page, caps = j.get("page") or {}, j.get("captions") or {}
    text, house, word = j.get("text") or {}, j.get("house") or {}, j.get("word") or {}
    fig = j.get("figures") or {}
    got = {"name": j["name"], "publisher": j.get("publisher", "In house"), "paper": page.get("paper", "letter"), "label": caps.get("label", "Figure"),
           "bar": bool(caps.get("bar")), **house}
    if "margin_mm" in page:
        got["margin_mm"] = page["margin_mm"]
    ref = (j.get("references") or {}).get("file")
    if ref:
        got["csl"] = os.path.splitext(ref)[0]
    if fig.get("types") and fig.get("listed", True):
        got["mosaic"] = fig.get("name") or j["name"]
    elif fig.get("types"):
        got["figure_widths_mm"] = {t["name"].lower(): t["width_mm"] for t in fig["types"]}
    for src, dst in (("styles", "styles"), ("look", "look"), ("leading_em", "leading_em"), ("numbered_headings", "numbered-headings")):
        if src in text:
            got[dst] = text[src]
    if word.get("reference_docx"):
        got["word"] = word["reference_docx"]
    if word.get("header_placeholder"):
        got["word-header-placeholder"] = word["header_placeholder"]
    if j.get("structure") is not None:
        got["structure"] = structure_parts(j["structure"])
    if j.get("house_style") is not None:
        got["house_style"] = _files.strip_evidence(j["house_style"])
    if j.get("manuscript_font"):
        got["manuscript_font"] = j["manuscript_font"]
    return {k: got[k] for k in (*_HOUSE_ORDER, *got) if k in got}


def _tables() -> dict:
    """journals.py's tables, from the built-in journal files."""
    import copy
    t: dict = {"SETUP": {}, "STRUCTURE": {}, "HOUSE_STYLE": {}, "STATEMENTS": {}, "LIMITS": {}, "STATEMENT_SOURCES": {},
               "NUMBERED_HEADINGS": set(), "HOUSE": {}, **{name: {} for _, name in _SECTIONS}}
    for key, j in FILES.items():
        j = copy.deepcopy(j)
        kind = j.get("kind", "journal")
        if kind == "journal":
            t["SETUP"][key] = (j["name"], j["page"]["paper"], j["captions"]["label"], j["captions"]["bar"])
            if (j.get("text") or {}).get("numbered_headings"):
                t["NUMBERED_HEADINGS"].add(key)
            if "structure" in j:
                t["STRUCTURE"][key] = structure_parts(j["structure"])
            if "house_style" in j:
                t["HOUSE_STYLE"][key] = _files.strip_evidence(j["house_style"])
            for section, name in (("statements", "STATEMENTS"), ("limits", "LIMITS")):
                if section in j:
                    t[name][key] = _files.strip_evidence(j[section])
            if "sources" in j:
                t["STATEMENT_SOURCES"][key] = j["sources"]
        elif kind in HOUSE_KINDS:
            t["HOUSE"][key] = house_settings(j)
        for section, name in _SECTIONS:
            if section in j:
                t[name][key] = _files.strip_evidence(j[section])
    return t


_T = _tables()

# key: mosaic name, paper, figure label, caption bar (the publisher is the shared table's: the
# journal file's group, else its publisher)
SETUP: dict = _T["SETUP"]
GENERAL = "general"
DEFAULT = "nature"

# How each journal names figures in its running text (2026-11-13: the author instructions where they
# say, else publisher-typeset open-access articles on Europe PMC, 2022–Nov 2026; ~210 articles):
#   main     the figure singular and plural, "Fig." / "Figs."
#   start    spelled out at a sentence's start (Nature: "Figure 4c illustrates")
#   outside  spelled out outside parentheses (Genome Research: "Figure 2" but "(Fig. 2C)")
#   range    what joins a range of figures: an en dash, Science's " to "
#   list     how a list of figures is joined: "and" (2, 3 and 5), "serial" (2, 3, and 5), "commas"
#            (2, 3, 5); absent: as typed
#   panels   {"case": "lower" | "upper" | None, "style": how letters attach and join (editor/src/
#            figrefs.js: one, many, list, range, repeat, plural, outside), or None: as typed, in the
#            journal's case}. Panel case follows mosaic, which draws the figures' letters the same way.
#   extended Nature's Extended Data figures (a category of its own; supplementary figures become them
#            on a switch that chooses it)
#   supp     supplementary figures: "one" and "many" (the words before and after the numbers), "s"
#            (numbers written S3), "first" (words the document's first supplementary item gets, New
#            Phytologist's "Supporting Information"), "outside" (as above). None: no one confirmed
#            form (journals that print what the author wrote, or need what can't be made up, like
#            BMC's "Additional file 1:"): typed references to supplementary figures the document
#            holds are linked to them (shown in the supplement's words below), others left as typed.
# Genetics and The Plant Cell follow their author instructions ("See Figure S1", "Supplementary
# Figure 1"), which their copyeditors change for print. (editor/src/figrefs.js rewrites typed
# references into these; live ones take them too.)
FIGURE_REFS: dict = _T["FIGURE_REFS"]


# How each journal prints a figure's legend (editor/src/legends.js restyles legends as you type, on
# paste, on a switch and from Check; the filter's style_legend() prints them on the pages, in PDF,
# LaTeX and Word):
#   sep     what follows the legend's number: " |" (Nature's "Fig. 1 | "), "." ("Figure 1. ") or ""
#           (Springer's and New Phytologist's "Fig. 1 Title"); the label itself is bold everywhere
#   title   the legend's first sentence, its title: {"bold": printed bold, "line": on a line of its
#           own (Cell Press), else run in with the rest}
#   panels  how a panel letter starts the description of its panel: "open" and "close" around the
#           letter ("", "," is Nature's **a**,  "(", ")" Cell's (A)  "", ")" OUP's a)  "", "" a bare
#           letter, Springer's **a**), "bold": "letter" (only the letter: Science's (**A**)), "all"
#           (letter and brackets: Cell's **(A)**) or None, "italic": the letter in italics (PNAS's
#           (*A*)). The letters' case is the journal's own (FIGURE_REFS panels, as mosaic draws them).
#   table   how a table's caption starts: {"sep": what follows "Table 1" (" |", "." or ""), "title":
#           {"bold": the caption's first sentence printed bold}}; the label itself is bold. Absent: as
#           the figure legends (sep, title bold). Measured 2026-11-16 in the typeset PDFs (PMC open-data
#           store, fonts read with pdfminer; the template audit of 2026-11-16)
#           "newline": True starts each panel's description on a line of its own within the legend (still
#           one caption: a line break, not a new paragraph), as Cell, Molecular Plant and The Plant
#           Journal print them (legend-facts.md; decided 2026-11-16)
#   scale   the legend's size, as a fraction of the main text's (the journal's printed legend size
#           over its printed text size, from its LaTeX class where prose has the publisher's, else
#           its typeset articles, to the nearest 0.05): pages, PDF and Word print legends at it
# Sources (2026-11-15): the panel letters and whether a legend has a title of its own from each
# journal's publisher-tagged full text on Europe PMC (two 2025-26 open-access articles each: the
# letters' bold/italic and brackets as typeset, <title> for a tagged title); the title's weight and
# line and the separator from the journals' typeset PDFs and author guidelines; sizes from the
# publisher's class (Genome Research: 0.94, its typeset 7.5/8 pt, decided 2026-11-16; sn-jnl 8/10 pt, oup-authoring 7.5/9.5 pt, USG 8/10 pt, pnas-new 6.5/9 pt, PLOS
# 10/10 pt), else typeset articles. Confidence notes kept with the 2026-11-15 legend work.
# Measured 2026-11-16 (from each journal's typeset articles): the label, separator and
# title weight/line of Heredity, Genome Research, PNAS, The Plant Journal and Molecular Plant, from
# the fonts of the legends in the publishers' typeset PDFs (PMC copies of the version of record, plus
# two Molecular Plant PDFs from university repositories), each legend also rendered and looked at.
LEGENDS: dict = _T["LEGENDS"]


def legend_style(key: str, label: str = "Figure", bar: bool = False, own: dict | None = None, case: str | None = None) -> dict:
    """A journal's legends (LEGENDS, a house template's or your own journal's "legends", else the
    General template's with its caption bar), with the panel letters' case filled in."""
    base = LEGENDS.get(key) or LEGENDS[GENERAL]
    spec = {**base, **(own or {})}
    if key not in LEGENDS and "sep" not in (own or {}):
        spec["sep"] = " |" if bar else "."
    panels = {"open": "(", "close": ")", "bold": None, "italic": False, "newline": False, **(spec.get("panels") or {})}
    panels["case"] = panels.get("case") or case or "upper"
    sep = spec.get("sep", ".")
    title = {"bold": True, "line": False, **(spec.get("title") or {})}
    table = spec.get("table") or {}
    return {"sep": sep, "title": title, "panels": panels, "scale": float(spec.get("scale") or 1.0),
            # (a table's caption: the journal's own where measured, else as its figure legends)
            # (measured captions run their title in; unmeasured ones follow the figure legends' line)
            "table": {"sep": table.get("sep", sep),
                      "title": {"bold": title["bold"], "line": False if table else title["line"], **(table.get("title") or {})}}}


def _caption_style(styles: dict, legends: dict, own: dict | None = None) -> dict:
    """The styles with the Legend style (STYLES' "caption") made for the journal: the main text's
    font at the journal's legend size, unless a template gives its own (own)."""
    normal = styles.get("normal") or STYLES["normal"]
    size = round(float(normal.get("size") or 12.0) * legends["scale"] * 2) / 2
    return {**styles, "caption": {"font": normal.get("font") or "Times New Roman", "size": size, **(own or {})}}


# How each journal names the items of its Supplementary Information (Insert ▸ Supplementary
# Information; editor/src/supplement.js and the filter): for figures ("fig"), tables ("tbl"), data
# files ("data"), notes ("note": numbered text sections; None: the journal doesn't number them) and
# Extended Data figures ("extended") and tables ("extended_tbl"): Nature's, bioRxiv's (house style) and
# General's, for those under a heading naming Extended Data or set so; where a journal has none, an
# item placed as Extended Data is one of its supplementary ones ("si_extended": the Supplementary
# Information's figures are Extended Data figures, Nature's, whose Supplementary Information holds
# none). For each: the words before and after the number
# in the running text, one and several ([before, after]), whether the number is written S3 ("s"), and
# the words of the item's own legend ("legend"). Also: "title", what the supplement is called;
# "refs", how the references it cites are numbered ("own": its own list from 1; "continue": on from
# the main text's numbers, listed in it, Nature; "main": in the main text's list, at its end,
# Science); "list", what the manuscript lists of it ("files": each file's name, format, title and
# description, Genome Biology's Additional files); "data_after_file": data files numbered after the
# supplement's own file (Additional file 2, 3…); "large_tables": a table longer than about a page
# (or "large_rows" rows) as a spreadsheet of its own ("xlsx"); "guide": a file listing the files with
# their titles (Nature's SIGuide). And: "list", what the main text lists of it, where ("list_where":
# "section", the manuscript's supplementary section or a new one at the end of the main text;
# "methods", the end of Methods; "data_availability", the Data availability statement): "legends"
# (each item's legend: PLOS), "brief" (each item's first sentence: New Phytologist), "titles" (The
# Plant Cell), "files" (each file's name, format and title: Genome Biology, GSA), "documents" (Cell's
# Document S1 and Data S1…); "list_heading" its heading. "contents": "includes" (a cover page with
# "This PDF file includes:" and its items: PNAS, Science, Genome Research); "cover_title" the cover's
# words before the article's title. "files": "one" (a file of its own for the supplement, data
# files beside it) or "each" (each item a file of its own: PLOS, GSA, The Plant Journal),
# "file_names" ({kind: pattern, {n} the number}); "formats" ("pdf", "docx": New Phytologist's Word
# template); "legends_file": a Word file of the full legends (The Plant Journal). (2026-11-14: the
# journals' author pages where they could be read, else search summaries of them: unconfirmed for
# Science, Cell, Molecular Plant, PNAS's pages, Genome Research, New Phytologist, The Plant Journal)


SUPPLEMENT: dict = _T["SUPPLEMENT"]


# Each journal's house style (editor/src/housestyle.js puts the text in it as you type, on paste,
# on a switch and from Check for Submission): "p" P values ({letter, italic, space, zero}), "etal"
# ({italic}), "unit_space" ("nbsp": a non-breaking space between a number and its unit), "range"
# ("–" or " to "), "small" (numbers under ten before a noun: "words" or "numerals"), "thousands"
# ({sep: "," or a thin space or "", from: 4 or 5 digits}), "percent" and "celsius" ({space}),
# "latin" ({italic}: in vitro, de novo…), "units" (unit spellings after a number: {h, s, mL, uL, L}).
# A field left out is left as typed. From each journal's author pages where they say (2026-11-14:
# Nature's spaced units and commas, Heredity's h, s and commas, Genetics' numerals and commas,
# New Phytologist's and The Plant Journal's words under ten), else from its typeset open-access
# articles on Europe PMC, 2023–2026 (HOUSE_FROM: "stated" or "print"): 14 articles each (Molecular
# Plant 6; Science 2, too few: left as typed), a convention taken only where print is clear (3:1, at
# least 8 cases). Heredity's litre is left as typed: its guide says l, its print (20 of 20) L.
HOUSE_STYLE: dict = _T["HOUSE_STYLE"]
HOUSE_FROM: dict = _T["HOUSE_FROM"]


# Each journal's abbreviation rules (editor/src/abbrev.js spells each one out where it's first used):
# "abstract": "own" (defined again in the abstract: the default), "none" (none in it: the long form
# each time); "legends": each figure legend and table defines its own; "min": the fewest uses worth
# an abbreviation (PLOS: 3; else 2, so one used once is printed as its long form). From the
# journals' author pages (2026-11-14; Science, Cell, New Phytologist, The Plant Journal's from
# summaries of them).
ABBREVIATIONS: dict = _T["ABBREVIATIONS"]


# Each journal's table-note markers (editor/src/tablenotes.js): superscript lower-case letters
# (a, b, c) unless it says otherwise; a list of symbols goes on doubled (**, ††). From the journals'
# author pages (2026-11-14): Nature, Genome Biology, Cell and Molecular Plant say letters; Genetics
# and G3 italic letters; Science and PNAS (its symbol order for footnotes; no separate one for
# tables) symbols from *; The Plant Journal from † (*, **, *** kept for P values). The rest don't
# say: letters.
TABLE_NOTES: dict = _T["TABLE_NOTES"]


# Each journal's cover letter (File ▸ Cover Letter…, editor/src/letter.js): the article type it's
# submitted as; the points its author pages ask the letter to cover (the letter's starting paragraphs,
# to rewrite); and where suggested and excluded reviewers go: "letter" (both in it), "excluded" (the
# exclusions and their reasons in it, the suggestions in the submission form), "form" (both in the
# form: none in the letter unless you want them), None (not said: in the letter). From the
# journals' author pages (2026-11-14).
COVER_LETTER: dict = _T["COVER_LETTER"]


def cover_letter(key: str) -> dict:
    """A journal's cover-letter rules (COVER_LETTER), or the general ones."""
    return {"type": "Article", "reviewers": None, "points": [], **COVER_LETTER.get(current_key(key), {})}


def table_notes(key: str, own: dict | None = None) -> dict:
    return {"marks": "letters", "italic": False, **TABLE_NOTES.get(current_key(key), {}), **(own or {})}


def house_style(key: str, own: dict | None = None) -> dict | None:
    """A journal's house style (a house template's own wins), or None: as typed."""
    spec = {**(HOUSE_STYLE.get(current_key(key)) or {}), **(own or {})}
    return spec or None


def supplement_spec(key: str, own: dict | None = None, user: bool = False) -> dict:
    """A journal's names for supplementary items (Nature's for what it doesn't say); a house
    template's own (house.json "supplement") win. Extended Data ("extended", "extended_tbl") only
    where the journal names it: Nature, bioRxiv (house style) and General, and your own journals
    (user); elsewhere what's set as Extended Data is numbered with the supplementary items.
    "si_extended": the Supplementary Information's figures are Extended Data figures (Nature's)."""
    base = {k: v for k, v in SUPPLEMENT["nature"].items() if k not in ("refs", "guide", "extended", "extended_tbl", "si_extended")}
    spec = {**base, "extended": None, "extended_tbl": None, "si_extended": False, "refs": "own", "list": None, "list_where": "section", "list_heading": None,
            "large_tables": None, "large_rows": 40, "data_after_file": False, "guide": False, "contents": None,
            "cover_title": None, "files": "one", "file_names": None, "formats": ["pdf"], "legends_file": False,
            **SUPPLEMENT.get(key, {}), **(own or {})}
    # (one of your own journals: Extended Data where a heading names it or an item is set so, in
    # Nature's words, unless its file says otherwise; it has no rule against it)
    if user and "extended" not in (own or {}):
        spec["extended"] = SUPPLEMENT["nature"]["extended"]
        spec["extended_tbl"] = SUPPLEMENT["nature"].get("extended_tbl")
    return spec


# Each journal's manuscript structure for its research articles, as its author instructions ask for
# a submitted manuscript (2026-11-13; where a page refused automated reading, search readings of it
# and published articles' layouts; re-checked 2026-11-16 against the official pages, their Internet
# Archive copies and the journals' official templates, with the source beside each change: what is
# still unsettled is listed in each journal file's "evidence", "differs_from_prose").
# editor/src/structure.js puts a document's sections in it on a switch. "front": the parts after
# the abstract; "body": the main sections; "back": what follows them; each in order,
# [kind, name, {required, hint (the placeholder of one added), limit, headed}].
# A part kind it doesn't list (a significance statement, a short summary...) is one it doesn't use:
# kept in the document, left out of its pages and exports; so are the kinds in "omit", which it takes
# elsewhere (PLOS's submission form). "abstract": its name and words; "keywords": how many (Document
# Info's); "running_title": its characters (Document Info's).
STRUCTURE: dict = _T["STRUCTURE"]


# What each journal's submission system asks for (the Submission Package), at first submission and
# at revision: "formats" (the manuscript files it prefers; "accepts": all it takes), "figures"
# ("embedded" in the manuscript, "separate" files, or "both": in it and as files), for figure files
# "figure_format" (pdf: the vector figure cut to what shows; tif), "dpi", "naming" ({n} the number,
# {surname} the first author's family name) and "max_mb" (each file's limit), "pdf_embedded" (the
# PDF keeps its figures in when the Word file doesn't: MBE's revision), "tables" ("text" or "end"),
# "review_copy" (lines numbered, double-spaced), "marked_up" (a revision's copy with the changes
# shown), "also" (what else to upload, which prose doesn't make); "anonymised": "required",
# "optional" or "no"; "alt_text": each figure needs alt text; "from": "unconfirmed" where the journal's
# own pages couldn't be read (search summaries of them, or the publisher's general rules).
DEFAULT_SUBMISSION = {
    "first": {"formats": ["pdf"], "accepts": ["pdf", "docx"], "figures": "embedded", "tables": "text", "review_copy": True},
    "revision": {"formats": ["docx"], "accepts": ["docx", "pdf", "latex"], "figures": "separate", "figure_format": "pdf",
                 "dpi": 600, "naming": "Fig{n}", "tables": "text", "review_copy": True, "marked_up": True},
    "anonymised": "no",
}
# 2026-11-13, from each journal's author instructions (research article). Where a page refused
# automated reading: search summaries of it, the journal's official LaTeX template, and the
# publisher's general artwork rules ("from": "unconfirmed"). TIFFs where a journal takes no PDF figures.
SUBMISSION: dict = _T["SUBMISSION"]


def submission_rules(key: str, own: dict | None = None) -> dict:
    """A journal's Submission Package rules: its own (SUBMISSION, or a house template's
    "submission") over the defaults."""
    spec = own or SUBMISSION.get(key) or {}
    out = json.loads(json.dumps(DEFAULT_SUBMISSION))
    for stage in ("first", "revision"):
        out[stage].update(spec.get(stage) or {})
    for k, v in spec.items():
        if k not in ("first", "revision"):
            out[k] = v
    return out


def author_page(sources: list | None) -> str | None:
    """A journal's author guidelines page, which the Submission Package links to: of its journal
    file's sources, the one that reads most as its author or submission guidelines (not an archived
    copy, a template, a policy page or the supplement's own page), else None."""
    def score(s: dict) -> int:
        url = str(s.get("url") or "").lower()
        if not url.startswith("http") or any(w in url for w in ("web.archive.org", "overleaf.com", "polic", "ethic", "artificial", "/ai-")):
            return -1
        return (2 if "author" in url else 0) + (2 if any(w in url for w in ("guideline", "instruction", "guide", "gta", "ifora")) else 0) \
            + (1 if "submi" in url else 0) - (1 if "supplement" in url else 0)
    best = max(sources or [], key=score, default=None)
    return best["url"] if best and score(best) > 0 else None


def _plural(label: str) -> str:
    return label[:-1] + "s." if label.endswith(".") else label + "s"


def figure_refs(key: str, label: str, own: dict | None = None) -> dict:
    """A journal's figure references in its text: its own (FIGURE_REFS, or a house template's
    "figure_refs"), else its caption label and that label's plural, with supplementary ones left as
    typed."""
    spec = own or FIGURE_REFS.get(key) or {}
    main = spec.get("main") or [label, _plural(label)]
    return {"main": list(main), "start": spec.get("start"), "outside": spec.get("outside"),
            "range": spec.get("range", "–"), "list": spec.get("list"), "panels": spec.get("panels"),
            "supp": spec.get("supp"), "extended": spec.get("extended")}




HOUSE: dict = _T["HOUSE"]


def _user_house() -> dict:
    """Journals of your own (myjournals.py) and those fetched from the library (journallibrary.py),
    as house templates; none if they can't be read."""
    out = {}
    try:
        from . import journallibrary
        out.update(journallibrary.fetched_house())
    except Exception as exc:   # noqa: BLE001 (prose starts without them, and says so)
        print(f"The journals from the library couldn't be read: {exc!r}")
    try:
        from . import myjournals
        out.update(myjournals.house())
    except Exception as exc:   # noqa: BLE001 (prose starts without them, and says so)
        print(f"Your own journals couldn't be read: {exc!r}")
    return out


HOUSE.update(_user_house())

PAPERS = {
    "a4": {"typst": "a4", "width_mm": 210.0, "height_mm": 297.0, "margin_mm": 25.0, "margin": "25mm"},
    "letter": {"typst": "us-letter", "width_mm": 215.9, "height_mm": 279.4, "margin_mm": 25.4, "margin": "1in"},
}

# Each style's font and size unless a document changes them (sizes in points)
STYLES = {"normal": {"font": "Times New Roman", "size": 12.0}, "title": {"font": "Times New Roman", "size": 17.0},
          "h1": {"font": "Times New Roman", "size": 14.0}, "h2": {"font": "Times New Roman", "size": 12.0},
          "h3": {"font": "Times New Roman", "size": 12.0}, "quote": {"font": "Times New Roman", "size": 12.0},
          # (figure and table legends: each journal's own size, from LEGENDS; this is General's)
          "caption": {"font": "Times New Roman", "size": 11.0}}

TEXT = {"font": "Times New Roman", "size_pt": 12.0, "leading_em": 0.65, "submission_leading_em": 1.25, "spacing_em": 1.1}

# The font and size each journal's own author guidelines ask for in a submitted manuscript (its journal
# file's "manuscript_font": {"status": "stated" | "none" | "to confirm", "font", "size", "quote", "url",
# "read", ...}; read 2026-11-18). Only a "stated" one is used.
MANUSCRIPT_FONT: dict = {k: j["manuscript_font"] for k, j in FILES.items() if j.get("manuscript_font")}


def stated_font(record: dict | None) -> dict | None:
    """{"font", "size"} from a manuscript_font record that states one (either may be None), else None."""
    if not record or record.get("status") != "stated" or not (record.get("font") or record.get("size")):
        return None
    return {"font": record.get("font"), "size": float(record["size"]) if record.get("size") else None}


def _half(x: float) -> float:
    """To the nearest half point, halves up (as the editor's Math.round: docstyles.js withFont)."""
    import math
    return math.floor(float(x) * 2 + 0.5) / 2


def with_font(styles: dict, font: str | None = None, size: float | None = None) -> dict:
    """Every style in one font, and the main text (Normal) at one size with the other styles' sizes
    kept in proportion to it, to the nearest half point: a journal's stated manuscript font, or a
    document's Font for Whole Document."""
    normal = float((styles.get("normal") or {}).get("size") or 12.0)
    ratio = float(size) / normal if size else 1.0
    out = {}
    for k, st in styles.items():
        new = dict(st)
        if font:
            new["font"] = font
        if size and new.get("size"):
            new["size"] = float(size) if k == "normal" else _half(float(new["size"]) * ratio)
        out[k] = new
    return out


def document_font(settings: dict | None) -> dict | None:
    """The document's own font for all its text (Format ▸ Font for Whole Document…): {"font", "size"}
    (either may be None), or None when it follows the journal."""
    own = (settings or {}).get("font") or {}
    if not (own.get("font") or own.get("size")):
        return None
    return {"font": own.get("font") or None, "size": float(own["size"]) if own.get("size") else None}


def document_styles(settings: dict | None, key: str | None = None) -> dict:
    """The document's own styles over its journal's: its font for the whole document (each style in
    it, sizes in proportion to the journal's), then each style's own font or size (Home ▸ Font's "Use
    … for all … text"), which wins. {} when it has neither: everything the journal's."""
    settings = settings or {}
    own = settings.get("styles") or {}
    whole = document_font(settings)
    out: dict = {}
    if whole:
        out = with_font(journal(key or settings.get("journal"))["styles"], whole["font"], whole["size"])
        if not whole["font"]:
            out = {k: {"size": v["size"]} for k, v in out.items() if v.get("size")}
        elif not whole["size"]:
            out = {k: {"font": v["font"]} for k, v in out.items()}
    for k, v in own.items():
        if v:
            out[k] = {**out.get(k, {}), **v}
    return out


def font_in_use(settings: dict | None, key: str | None = None) -> dict:
    """Whose font the document's text is in, for the Font for Whole Document window and the status bar:
    {"who": "document" | "journal" | "template", "font", "size", "journal": the journal's stated
    {"font", "size"} or None, "record": its manuscript_font record}."""
    j = journal(key or (settings or {}).get("journal"))
    whole = document_font(settings)
    normal = {**j["styles"]["normal"], **(document_styles(settings, j["key"]).get("normal") or {})}
    stated = stated_font(j.get("manuscript_font"))
    own = any(v and (v.get("font") or v.get("size")) for v in ((settings or {}).get("styles") or {}).values())
    who = "document" if whole or own else ("journal" if stated else "template")
    return {"who": who, "font": normal.get("font"), "size": normal.get("size"), "journal": stated, "record": j.get("manuscript_font")}


def _build_house(key: str, h: dict) -> dict:
    paper = h.get("paper", "letter")
    p = PAPERS[paper]
    margin = float(h.get("margin_mm", p["margin_mm"]))
    refs = figure_refs(key, h.get("label", "Figure"), h.get("figure_refs"))
    legends = legend_style(key, h.get("label", "Figure"), bool(h.get("bar")), h.get("legends"), ((refs.get("panels") or {}).get("case")))
    styles = _caption_style({**STYLES, **h.get("styles", {})}, legends, h.get("styles", {}).get("caption"))
    # (the font its author guidelines ask for, where a journal's file states one, over the template's)
    stated = stated_font(h.get("manuscript_font"))
    if stated:
        styles = with_font(styles, stated["font"], stated["size"])
    folder = h.get("_folder") or os.path.join(HERE, "templates", key)   # (a journal of your own: its folder in the settings)
    # (a house template's figure sizes: its own, else the shared table's entry it names, "mosaic": bioRxiv's)
    fig = MOSAIC.get(h.get("mosaic") or "", {})
    widths = h.get("figure_widths_mm") or {t["name"].lower(): t["width_mm"] for t in fig.get("types", [])}
    return {
        "user": bool(h.get("_user")), "user_id": h.get("_id") if h.get("_user") else None,
        # (a journal fetched from the library: its version and how far it's been checked, for its badge)
        **({"library": True, "library_version": h.get("_version"), "verified": h.get("_verified")} if h.get("_library") else {}),
        "key": key, "name": h["name"], "publisher": h.get("publisher", "In house"), "paper": paper,
        "page": {"width_mm": p["width_mm"], "height_mm": p["height_mm"],
                 "margin_mm": {side: margin for side in ("top", "bottom", "left", "right")}},
        "text": {**TEXT, "font": styles["normal"]["font"], "size_pt": styles["normal"]["size"],
                 **({"leading_em": h["leading_em"], "submission_leading_em": h["leading_em"]} if "leading_em" in h else {})},
        "typst": os.path.join(folder, h["typst"]) if h.get("typst") else None,
        "thesis": bool(h.get("thesis")),
        "styles": styles, "figure_widths_mm": widths,
        "figure_depth_mm": h.get("figure_depth_mm", fig.get("depth_mm")), "figure_note": h.get("figure_note", fig.get("note", "")),
        "figure_any_width": bool(h.get("figure_any_width", fig.get("any_width"))),
        "figure_max_width_mm": h.get("figure_max_width_mm", fig.get("max_width_mm")),
        # (figures printed scaled down to fit the page's text area where they're bigger: bioRxiv's 180 mm)
        "figure_fit_mm": ([round(p["width_mm"] - 2 * margin, 2), round(p["height_mm"] - 2 * margin, 2)]
                          if h.get("figure_fit_text") else None),
        "label": h.get("label", "Figure"), "bar": bool(h.get("bar")), "manuscript_font": h.get("manuscript_font"), "class_font": None,
        "figure_refs": refs, "legends": legends, "structure": h.get("structure"),
        "submission": submission_rules(key, h.get("submission")), "supplement": supplement_spec(key, h.get("supplement"), user=bool(h.get("_user"))),
        "author_url": author_page(h.get("sources")),
        "house_style": house_style(h.get("house_style_of", ""), h.get("house_style")),
        "abbreviations": {**ABBREVIATIONS.get(current_key(h.get("house_style_of", "")), {}), **h.get("abbreviations", {})},
        "table_notes": table_notes(h.get("house_style_of", ""), h.get("table_notes")),
        "letter": bool(h.get("letter")),
        "cover_letter": {**cover_letter(h.get("house_style_of", "")), **h["cover_letter"]} if h.get("cover_letter") else cover_letter(h.get("house_style_of", "")),
        "csl": h.get("_csl") or os.path.join(HERE, "templates", "csl", f"{h.get('csl', 'general' if h.get('_user') or h.get('_library') else key)}.csl"),
        "latex": folder, "house": True, "look": h.get("look", {}),
        "numbered_headings": bool(h.get("numbered-headings")),
        "starter": os.path.join(folder, h["starter"]) if h.get("starter") else None,
        "word": os.path.join(folder, h["word"]) if h.get("word") else None,
        "word_header_placeholder": h.get("word-header-placeholder"),
        # (a journal of your own's Word layout, measured from its class, where its file has one)
        **({"word_layout": h["word_layout"]} if h.get("word_layout") else {}),
    }


# Each journal's word and item limits (its journal file's "limits": the journal's own page, or ≈ from search
# excerpts of it where the page refused automated reading), and how its main text is counted


LIMITS: dict = _T["LIMITS"]

# Journals whose articles number their sections (1, 1.1, 1.1.1): the rest don't
NUMBERED_HEADINGS: set = _T["NUMBERED_HEADINGS"]


def heading_numbering(settings: dict) -> tuple[bool, bool | None]:
    """(whether headings are numbered, the document's own choice or None to follow the journal)."""
    own = settings.get("numberedHeadings")
    own = None if own is None else bool(own)
    return (own if own is not None else bool(journal(settings.get("journal")).get("numbered_headings"))), own


def _build(key: str) -> dict:
    if key in HOUSE:
        return _build_house(key, HOUSE[key])
    if key == GENERAL:
        g = FILES[GENERAL]
        name, publisher, paper, label, bar = g["name"], g.get("publisher", ""), g["page"]["paper"], g["captions"]["label"], g["captions"]["bar"]
        widths = {t["name"].lower(): t["width_mm"] for t in (g.get("figures") or {}).get("types", [])}
        mosaic = {}
    else:
        name, paper, label, bar = SETUP[key]
        mosaic = MOSAIC.get(name, {})
        publisher = mosaic["publisher"]   # (the shared table's, as mosaic groups its lists)
        widths = {t["name"].lower(): t["width_mm"] for t in mosaic.get("types", [])}
    p = PAPERS[paper]
    refs = figure_refs(key, label)
    legends = legend_style(key, label, bar, case=(refs.get("panels") or {}).get("case"))
    styles = _caption_style(STYLES, legends)
    # (the font its author guidelines ask for in a manuscript, where they state one: Nature's Times
    # New Roman 12 pt; the other styles' sizes in proportion)
    record = MANUSCRIPT_FONT.get(key)
    stated = stated_font(record)
    if stated:
        styles = with_font(styles, stated["font"], stated["size"])
    # (the font Word took from the publisher's LaTeX class before, and takes where nothing is stated)
    body = (((FILES.get(key) or {}).get("word") or {}).get("layout") or {}).get("body") or {}
    return {
        "key": key, "name": name if key != "nature" else "Nature", "publisher": publisher, "paper": paper,
        "page": {"width_mm": p["width_mm"], "height_mm": p["height_mm"],
                 "margin_mm": {side: p["margin_mm"] for side in ("top", "bottom", "left", "right")}},
        "text": {**TEXT, "font": styles["normal"]["font"], "size_pt": styles["normal"]["size"]}, "styles": styles, "figure_widths_mm": widths,
        "manuscript_font": record, "class_font": {"font": body["font"], "size": body.get("size")} if body.get("font") else None,
        "figure_depth_mm": mosaic.get("depth_mm"), "figure_note": mosaic.get("note", ""), "figure_any_width": bool(mosaic.get("any_width")),
        "figure_max_width_mm": mosaic.get("max_width_mm"), "figure_fit_mm": None,
        "label": label, "bar": bar, "figure_refs": refs, "legends": legends, "structure": STRUCTURE.get(key),
        "submission": submission_rules(key), "supplement": supplement_spec(key), "house_style": house_style(key),
        "author_url": author_page((FILES.get(key) or {}).get("sources")),
        "abbreviations": ABBREVIATIONS.get(key, {}), "table_notes": table_notes(key), "letter": False, "cover_letter": cover_letter(key),
        "csl": os.path.join(HERE, "templates", "csl", f"{key}.csl"),
        "latex": os.path.join(HERE, "templates", key),
        "house": False, "look": {}, "starter": None, "word": None, "word_header_placeholder": None,
        "numbered_headings": key in NUMBERED_HEADINGS, "typst": None, "thesis": False,
    }


JOURNALS: dict = {}

# The journal tables (JOURNALS, HOUSE, SETUP, LIMITS, FILES and the rest) are read from several threads
# at once: a render, an export, a list for the window, a download that goes on a little after it was
# stopped. So none is ever changed once it's in use: a journal that comes or goes makes new tables,
# put in place whole (each name bound again, in one step). A loop over one never sees it change, and a
# journal that stays is never missing for a moment, when journal() would give Nature's instead. Read
# them as journals.JOURNALS (or import them inside the function that reads them): a module that keeps one
# keeps the old one. Making them, and reading several that must agree, is done under _lock.
_lock = threading.RLock()


def _is_own(house: dict) -> bool:
    """A journal of your own, or one fetched from the library (not one prose comes with)."""
    return bool(house.get("_user") or house.get("_library"))


def _in_order(built: dict, setup: dict, house: dict) -> dict:
    """Journals' settings in the lists' order."""
    return {k: built[k] for k in [*setup, *house, GENERAL] if k in built}


def _build_all() -> None:
    """Every journal's settings. A fetched journal whose file prose can't use is left out, and said: it
    never stops prose."""
    global JOURNALS, SETUP
    out = {}
    for k in [*SETUP, *HOUSE, GENERAL]:
        try:
            out[k] = _build(k)
        except Exception as exc:   # noqa: BLE001
            if not _library.left_out(k):
                raise
            print(f"{k} from the library couldn't be used: {exc!r}")
    JOURNALS = _in_order(out, SETUP, HOUSE)
    SETUP = {k: v for k, v in SETUP.items() if k in out}


_build_all()
_built_from = _library.left_out_state()


def _read_built_in() -> None:
    """The built-in journals read again when one prose's download doesn't hold has come to this computer
    (fetched, updated, or in a document): every table made from their files."""
    with _lock:   # (one window's fetch and another's list at once: the second waits for the first)
        state = _library.left_out_state()
        if state != _built_from:
            _take_in(state)


def _take_in(state: tuple) -> None:
    global _built_from, FILES, MOSAIC, MANUSCRIPT_FONT
    FILES = {j["id"]: j for j in _files.reload()}
    _figure_table.reload()
    MOSAIC = {j["name"]: {**j, "rules": _figure_table.RULES.get(j["name"], {})} for j in _figure_table.JOURNALS}
    MANUSCRIPT_FONT = {k: j["manuscript_font"] for k, j in FILES.items() if j.get("manuscript_font")}
    tables = _tables()
    # (your own journals and the library's stay: refresh_user reads those)
    own = {k: h for k, h in HOUSE.items() if _is_own(h)}
    tables["HOUSE"].update(own)
    tables["LIMITS"].update({k: LIMITS[k] for k in own if k in LIMITS})
    globals().update(tables)
    _build_all()
    _built_from = state


def _own_limits(own: dict) -> dict:
    from . import myjournals
    got = {k: myjournals.limits(h) for k, h in own.items()}
    return {k: v for k, v in got.items() if v}


LIMITS.update(_own_limits({k: h for k, h in HOUSE.items() if _is_own(h)}))


def _take_in_own() -> None:
    global HOUSE, JOURNALS, LIMITS
    own = _user_house()
    before = {k for k, h in HOUSE.items() if _is_own(h)}

    def rest(table: dict) -> dict:
        return {k: v for k, v in table.items() if k not in before}
    house = {**rest(HOUSE), **own}
    built = {**rest(JOURNALS), **{k: _build_house(k, h) for k, h in own.items()}}
    limits = {**rest(LIMITS), **_own_limits(own)}
    HOUSE, LIMITS, JOURNALS = house, limits, _in_order(built, SETUP, house)


def refresh_user() -> dict:
    """Your own journals read again (one added, changed or deleted, here or in mosaic), and the
    built-in ones when one has been fetched. Returns public()."""
    with _lock:
        _read_built_in()
        _take_in_own()
        return public()


def lists(refresh: bool = False) -> dict:
    """{"journals": public(), "away": away()} as they are at one moment (a journal that comes between
    the two would be in neither); refresh: read again first (refresh_user)."""
    with _lock:
        return {"journals": refresh_user() if refresh else public(), "away": away()}


def journal(key: str | None) -> dict:
    """A journal's settings by key (an old key too: current_key); Nature's for no key or one prose
    doesn't have."""
    return JOURNALS.get(current_key(key) or DEFAULT, JOURNALS[DEFAULT])


def template_spec(key: str) -> dict | None:
    """What a journal's LaTeX template needs, as its template.json had it ({"files": [...],
    "publisher", "citations", "provisional", "note", "fetch"}): a built-in journal's from its
    journal file's "latex", a journal of your own's from template.json in its folder; None if it
    has no LaTeX template."""
    j = journal(key)
    if j["key"] in FILES and not j.get("user"):
        # (a journal prose's download leaves out: from its template's own folder, which every copy has.
        # What LaTeX runs, and where its files may be fetched from, is never the fetched file's to say)
        lx = _own_latex(j["key"]) if not (_library.built_in_item(j["key"]) or {}).get("core") else FILES[j["key"]].get("latex")
        if lx is None:
            return None
        return {k: (list(v) if k == "files" else json.loads(json.dumps(v))) for k, v in lx.items() if k in _files.TEMPLATE_KEYS}
    path = os.path.join(j["latex"], "template.json")
    if not os.path.isfile(path):
        return None
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def _own_latex(key: str) -> dict | None:
    """templates/<key>/template.json: the "latex" of a journal outside the starter set, as its journal
    file had it when prose was made (tools/small_core.py writes it; tests keep the two the same)."""
    try:
        with open(os.path.join(HERE, "templates", key, "template.json"), encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def has_latex(key: str) -> bool:
    j = journal(key)
    return template_spec(key) is not None and os.path.exists(os.path.join(j["latex"], "journal.latex"))


def latex_provisional(key: str) -> bool:
    """A LaTeX template made without the journal's own guidelines or class, to check later."""
    if not has_latex(key):
        return False
    return bool((template_spec(key) or {}).get("provisional"))


def typst_variables(key: str, submission: bool, styles: dict | None, running_head: str | None = None,
                    logo: str | None = None, look: dict | None = None) -> dict:
    """What the shared Typst template (templates/screen.typ) needs for this journal and document.
    running_head and logo (a path inside the document's folder): for a template with them; look: a
    General document's theme (Layout ▸ Theme: its heading colour, title, captions)."""
    j = journal(key)
    p = PAPERS[j["paper"]]
    v = {"paper": p["typst"], "margin": f"{j['page']['margin_mm']['left']}mm" if j["house"] else p["margin"],
         "fig-label": j["label"], "submission": submission}
    # (what follows a legend's number: Nature's " |", a full stop, or nothing but a space)
    sep = (j.get("legends") or {}).get("sep", " |" if j["bar"] else ".")
    v["caption-bar"], v["caption-nosep"] = sep == " |", sep == ""
    # (a table's own separator, measured in the journal's typeset articles: LEGENDS "table")
    tsep = ((j.get("legends") or {}).get("table") or {}).get("sep", sep)
    v["table-bar"], v["table-nosep"] = tsep == " |", tsep == ""
    look = {**j["look"], **((look or {}) if key == GENERAL else {})}
    v.update({"h1-color": look.get("h1-color"), "h3-upright": look.get("h3-italic") is False,
              "title-left": look.get("title-align") == "left", "title-regular": look.get("title-bold") is False,
              "caption-font": look.get("caption-font"), "caption-size": look.get("caption-size"),
              "xref-bold": bool(look.get("xref-bold")), "page-number-left": look.get("page-number-align") == "left"})
    if look.get("running-head") and running_head:
        v["running-head"] = typst_text(running_head)
    if logo:
        v["header-logo"] = logo
    # Each style's font and size: the journal's own (a house template's Arial), then the document's
    merged = {k: {**j["styles"].get(k, {}), **((styles or {}).get(k) or {})} for k in {*j["styles"], *(styles or {})}}
    for style, props in merged.items():
        for prop in ("font", "size"):
            if props.get(prop):
                v[f"{style}-{prop}"] = props[prop]
        if props.get("font"):   # (with free look-alikes, for a computer without it: fonts.py)
            v[f"{style}-fonts"] = typst_list(props["font"])
    # (a template's own look for legends, Helvetica 10 pt, wins over the journal's Legend style;
    # the document's own Legend font or size over both)
    own = (styles or {}).get("caption") or {}
    for prop in ("font", "size"):
        if look.get(f"caption-{prop}") and not own.get(prop):
            v[f"caption-{prop}"] = look[f"caption-{prop}"]
    if v.get("caption-font"):
        v["caption-fonts"] = typst_list(v["caption-font"])
    v["authors-in-text"] = bool(look.get("authors-in-text"))
    # (the abstract's name in the journal: New Phytologist's and Cell's "Summary")
    abstract = (j.get("structure") or {}).get("abstract") or {}
    if abstract.get("name"):
        v["abstract-label"] = abstract["name"]
    return v


def _meta_text(v) -> str:
    """A pandoc metadata value as text."""
    from .paperpile import stringify
    if not isinstance(v, dict):
        return "" if v is None else str(v)
    t, c = v.get("t"), v.get("c")
    if t in ("MetaInlines", "MetaBlocks"):
        return stringify(c).strip()
    if t == "MetaString":
        return str(c)
    return ""


def running_head(meta: dict) -> str:
    """A running head ("Dawes et al. Seasonal shoot elongation disease"): Document Info's whole
    running head (its advanced override), else the first author's family name (with "et al.") and
    Document Info's Short title, or without one the title's first six words."""
    own = _meta_text((meta or {}).get("running-head"))
    if own:
        return own
    authors = (meta or {}).get("authors") or {}
    people = authors.get("c", []) if isinstance(authors, dict) and authors.get("t") == "MetaList" else []
    first = _meta_text(people[0].get("c", {}).get("family")) if people and isinstance(people[0].get("c"), dict) else ""
    who = f"{first} et al." if first and len(people) > 1 else first
    short = short_title(meta)
    if not short:
        words = _meta_text((meta or {}).get("title")).split()
        short = " ".join(words[:6]) + ("…" if len(words) > 6 else "")
    return " ".join(x for x in (who, short) if x)


def short_title(meta: dict) -> str:
    """Document Info's Short title (the running title a journal asks for), or ""."""
    return " ".join(_meta_text((meta or {}).get("short-title")).split())


def typst_text(s: str) -> str:
    """Text for Typst markup: its special characters escaped."""
    return "".join("\\" + ch if ch in '\\#*_`$<>@[]~=-+/' else ch for ch in s)


def latex_text(s: str) -> str:
    """Text for LaTeX: its special characters escaped."""
    table = {"&": r"\&", "%": r"\%", "$": r"\$", "#": r"\#", "_": r"\_", "{": r"\{", "}": r"\}",
             "~": r"\textasciitilde{}", "^": r"\textasciicircum{}", "\\": r"\textbackslash{}",
             # (typographic quotes and dashes as LaTeX writes them, which every font encoding has)
             "’": "'", "‘": "`", "“": "``", "”": "''", "–": "--", "—": "---"}
    return "".join(table.get(ch, ch) for ch in s)


def placeholders() -> list[str]:
    """Text that's only a placeholder, for Check for Submission to find left in a document: the hints
    of the sections a switch adds (STRUCTURE), the house templates' starter paragraphs, and new
    figures' and tables' captions."""
    import re
    out = {"Figure caption.", "Table caption."}
    with _lock:
        specs = [*STRUCTURE.values(), *(h.get("structure") or {} for h in HOUSE.values())]
        starters = [JOURNALS[key].get("starter") for key in HOUSE]
    for spec in specs:
        for part in ("front", "body", "back"):
            for entry in spec.get(part, []) or []:
                if len(entry) > 2 and entry[2].get("hint"):
                    out.add(entry[2]["hint"])
    for starter in starters:
        if not starter or not os.path.exists(starter):
            continue
        with open(starter, encoding="utf-8") as fh:
            text = fh.read()
        text = re.sub(r"^---\n.*?\n---\n", "", text, flags=re.S)
        for para in re.split(r"\n\s*\n", text):
            p = para.strip()
            if not p or p.startswith(("#", ":::", "^", "|")) or len(p) > 400:
                continue
            p = re.sub(r"\*\*|__", "", p).replace("\\", "").strip()
            # (not a list, an author or correspondence line, or a lone label)
            if p.startswith(("* ", "- ", "*")) or "^" in p or len(p.split()) < 2:
                continue
            out.add(p)
    # (lines the starters had before: still placeholders in a document made from the earlier starter)
    out.update(EARLIER_STARTER_LINES)
    return sorted(out)


# The bioRxiv starter's Author contributions lines before the CRediT block took their place (2026-12)
EARLIER_STARTER_LINES = ("Conceptualization: (authors' initials, e.g. M.W.D.)", "Data Curation:", "Formal Analysis:",
                         "Funding Acquisition:", "Project Administration:", "Writing - Original Draft:",
                         "Writing - Review & Editing:")


APA_CSL = os.path.join(HERE, "templates", "csl", "apa.csl")   # (author–year while writing: View ▸ Citations While Writing)


def citation_format(csl: str | None) -> str:
    """"numeric" or "author-date": how a style (CSL) cites, from its own category."""
    try:
        with open(csl, encoding="utf-8") as fh:
            m = re.search(r'citation-format="([a-z-]+)"', fh.read(4000))
        return "author-date" if m and m.group(1) == "author-date" else "numeric"
    except (OSError, TypeError):
        return "numeric"


def mosaic_name(key: str) -> str | None:
    """The journal as mosaic names it (where mosaic draws its panel labels), or None: a house
    template (unless its house.json names one, "mosaic": bioRxiv's), a thesis, no journal."""
    key = current_key(key)
    setup = SETUP.get(key)
    name = setup[0] if setup else (HOUSE.get(key) or {}).get("mosaic")
    return name if name in MOSAIC else None


# How each journal takes the statements entered once (the editor's statements.js). "contributions":
# "credit_list" (Role: A.B., C.D.) where the journal asks for CRediT roles listed, else sentences
# ("A.B. conceived the study."). Filled from the journals' own author pages (STATEMENT_SOURCES).
# "ai": where a declaration of generative-AI use goes when the journal has no section for it:
# "methods" or "acknowledgements" (absent: it stays with the document's information, for the cover
# letter and the submission form).
# From each journal file's "evidence" and "sources" (each journal's own author pages, read 2026-11-14, with their
# sources; "excerpt": the page refused automated reading, so the value is from a search excerpt of
# it and is to be confirmed).
STATEMENTS: dict = _T["STATEMENTS"]




STATEMENT_SOURCES: dict = _T["STATEMENT_SOURCES"]


# Each journal's author-contribution policy, for the CRediT block (editor/src/credit.js): which
# system it uses ("credit", "none" or "other") and the wording it asks for, with the guidelines'
# words and where they were read (data/contributions.json). A journal not listed there (one of your
# own, or from the library) is read from its file: statements.contributions "credit_list" is CRediT.
def _contribution_policies() -> dict:
    try:
        with open(os.path.join(HERE, "data", "contributions.json"), encoding="utf-8") as fh:
            got = json.load(fh)
    except (OSError, ValueError):
        return {}
    return {current_key(k): v for k, v in got.items() if not k.startswith("_") and isinstance(v, dict)}


CONTRIBUTIONS: dict = _contribution_policies()


def credit_policy(key: str, forms: dict | None = None) -> dict:
    """{"system", "by", "names"} for a journal's CRediT block (see CONTRIBUTIONS)."""
    known = CONTRIBUTIONS.get(current_key(key))
    if known:
        return {"system": known.get("system") or "none", "by": known.get("by"), "names": known.get("names")}
    credit = (forms or {}).get("contributions") == "credit_list"
    return {"system": "credit" if credit else "none", "by": "role" if credit else None, "names": None}


# Each journal's way of marking authors who contributed equally (Document Info's "Contributed
# equally": editor/src/authorblock.js EQUAL, pandoc_io.author_numbering): the marks for the groups in
# the order they first appear ("marks": symbols, or "numbers": numbered on from the affiliations, as
# Cell Press prints them), the note's words ("text": {names} and {initials} are the group's; a list,
# each group's in turn), where the notes go ("place": "before" the correspondence line, else after
# it), what the journal limits ("limit": {"groups", "authors" (in a group), "positions" ("first",
# "last": where in the author list they may be), "note"}: Check for Submission says), and how sure
# it is ("status": "stated" in its author guidelines or LaTeX template, "print" from its typeset
# articles, "none": the journal has no rule, "general": not confirmed; the last two take the General
# template's convention). With the guidelines' words and where
# they were read (data/equal_contribution.json; each template's SOURCE.md). A journal not listed (one
# of your own, or from the library) takes the General template's.
EQUAL_GENERAL = {"marks": ["†", "‡", "§", "¶"], "text": "These authors contributed equally to this work."}


def _equal_policies() -> dict:
    try:
        with open(os.path.join(HERE, "data", "equal_contribution.json"), encoding="utf-8") as fh:
            got = json.load(fh)
    except (OSError, ValueError):
        return {}
    return {current_key(k): v for k, v in got.items() if not k.startswith("_") and isinstance(v, dict)}


EQUAL_CONTRIBUTION: dict = _equal_policies()


def equal_policy(key: str | None) -> dict:
    """{"marks", "text", "place", "limit", "status"} for a journal's equal-contribution marks (see
    EQUAL_CONTRIBUTION)."""
    known = EQUAL_CONTRIBUTION.get(journal(key)["key"]) or {}
    marks = known.get("marks")
    return {"marks": marks if marks == "numbers" or (isinstance(marks, list) and marks) else list(EQUAL_GENERAL["marks"]),
            "text": known.get("text") or EQUAL_GENERAL["text"], "place": "before" if known.get("place") == "before" else "after",
            "limit": known.get("limit") or None, "status": known.get("status") or "general"}


def statement_forms(key: str) -> dict:
    """How a journal takes the statements: its file's "statements" (a journal of your own's too),
    with its CRediT policy ("credit")."""
    key = current_key(key)
    own = (HOUSE.get(key) or {}).get("statements")
    forms = dict(own if own is not None else STATEMENTS.get(key, {}))
    forms["credit"] = credit_policy(key, forms)
    return forms


def away() -> list[dict]:
    """The journals prose knows of that aren't on this computer, for the journal lists: the built-in ones
    its download leaves out and the library's others, by name: [{"key", "name", "publisher" (the
    group they're listed under), "verified", "summary"}]."""
    with _lock:
        files, here = FILES, JOURNALS
    known = {e["id"]: e for e in _library.library_entries()}
    out = {}
    for item in _files.builtin_index()["journals"]:
        if item["id"] not in files:
            e = known.get(item["id"]) or {}
            out[item["id"]] = {"key": item["id"], "name": e.get("name") or item["name"], "publisher": e.get("group") or "From the library",
                               "verified": e.get("verified", ""), "summary": e.get("summary", "")}
    for i, e in known.items():
        if i not in out and i not in here and _library.current_id(i) == i and e["kind"] == "journal":
            out[i] = {"key": i, "name": e["name"], "publisher": "From the library", "verified": e["verified"], "summary": e["summary"]}
    return sorted(out.values(), key=lambda j: j["name"].lower())


def public() -> dict:
    """What the editor needs to know about each journal."""
    keep = ("key", "name", "publisher", "paper", "page", "text", "styles", "figure_widths_mm", "figure_depth_mm", "figure_any_width", "figure_max_width_mm", "figure_fit_mm",
            "figure_note", "label", "bar", "figure_refs", "legends", "structure", "submission", "supplement", "house_style", "abbreviations", "table_notes", "letter",
            "cover_letter", "house", "look",
            "numbered_headings", "thesis", "manuscript_font", "class_font")
    more = ("user", "user_id")   # (a journal of your own: Layout ▸ Journal ▸ My Journals edits it)
    lib = ("library", "library_version", "verified")   # (a journal from the library: its badge)
    with _lock:   # (what's asked of each journal below comes from the same tables)
        return {k: {**{f: v[f] for f in keep}, **{f: v.get(f) for f in more}, **{f: v[f] for f in lib if f in v}, "latex": has_latex(k), "latex_provisional": latex_provisional(k),
                    "starter": bool(v["starter"]), "word_limits": LIMITS.get(k), "mosaic_name": mosaic_name(k), "statements": statement_forms(k),
                    "citation_format": citation_format(v.get("csl")), "author_url": v.get("author_url"),
                    # (how it marks authors who contributed equally: authorblock.js equalPolicy)
                    "equal": equal_policy(k)} for k, v in JOURNALS.items()}
