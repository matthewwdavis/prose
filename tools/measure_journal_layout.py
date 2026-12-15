"""Measure each journal's printed layout from its own LaTeX class, for Word export.

Word export imitates the publisher's typeset PDF (the LaTeX output) as closely as Word allows. This
tool compiles one fixed sample manuscript (title, three authors, two affiliations, an abstract, three
heading levels, two figures with legends, a table, an equation and references) through every
journal's journal.latex with Tectonic, reads the PDF and writes what it measured into each journal's
journal file, as its "word": {"layout": ...} (docs/journal-format.md):

    python tools/measure_journal_layout.py [key ...]        built-in journals: their files in labapp's
                                                            source (--into FOLDER, else the labapp checkout
                                                            beside prose's); re-vendor afterwards
    python tools/measure_journal_layout.py --file my.prosejournal
                                                            a journal file of your own (or one for the
                                                            library): it's set up in a scratch prose, its
                                                            LaTeX measured, and its word.layout written back

Each entry:

    page        the class's paper and its text block's margins (mm), for reading the class's pages
                (Word's own page is the Typeset Pages': exporting.word_page)
    columns     the body's column count and the gap between columns (mm)
    body        font, size, line spacing, justification, first-line indent, space between paragraphs
    styles      title, author, affiliation, abstract and its label, headings 1-3, figure legend,
                table caption and the reference list: font, size, bold, italic, alignment, space
                before and after
    line_numbers, page_number, running_head
    running     the running heads and feet: each line above or below the text block on page 2 (even),
                page 3 (odd) and page 1 (first; its masthead and copyright lines left out), its parts
                (left, centred, right) in their fonts, with {page}, {pages}, {year} and {date} where
                those go, and a rule under a header or over a footer (null: only a bare page number)
    table       the sample table as printed: its font and size, its rules (top, under the header,
                bottom: weight and colour; any upright rules), the caption above or below, the space
                at each rule and between rows; and styles.table_note, its note under it
    display     the space TeX leaves above and below a displayed equation (\\abovedisplayskip,
                \\belowdisplayskip and their short forms; read from the compile's log)
    (headings run into their paragraph, run_in, also have run_in_punct, the punctuation after them,
    and run_in_gap_pt, the space before the paragraph's text)
    fonts       which Word font stands in for each font the PDF uses (a publisher's font Word won't
                have, such as Computer Modern, gets the Word font closest to it in width)

Measuring cannot always tell (a style the class sets in small capitals, space before a heading that
starts a page): those values are corrected by hand in HAND below, and each entry lists the fields
corrected that way under "hand". Each entry's "measured_from" says which class and when.

Run from the repository's root (needs Tectonic, prose's conda environment, and, for Wiley's and
Cell Press's journals, their files in PROSE_TEMPLATES):

    PROSE_TEMPLATES="$HOME/Library/Application Support/prose/templates" \\
      /opt/anaconda3/envs/prose/bin/python tools/measure_journal_layout.py [journal ...] [--keep DIR]

--keep DIR keeps each journal's compiled PDF there (DIR/<journal>.pdf), to compare by eye.
--only FIELD,... takes only those fields from this run (running, table, table_note, run_in, display) and keeps
every other value as it was measured before (the sample paginating a little differently moves some).
"""
from __future__ import annotations

import datetime
import json
import os
import re
import shutil
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

# (else a labapp checkout beside this one: labapp/labapp/builtin_journals)
INTO = os.environ.get("LABAPP_BUILTIN_JOURNALS") or os.path.join(os.path.dirname(ROOT), "labapp", "labapp", "builtin_journals")

from prose import layoutmeasure as _lm   # noqa: E402

# (the measuring code lives in prose/layoutmeasure.py, which the app uses too; its names are here as
# well, for the tests and scripts that read them from this tool)
globals().update({k: v for k, v in vars(_lm).items() if not k.startswith("__") and k not in ("main", "_own")})


# Fields --only can take from a new run, leaving every other value as it was measured before
ONLY = {
    "running": lambda e, new: (e.__setitem__("running", new.get("running")),
                               e.setdefault("submission", {}).__setitem__("running", new.get("submission", {}).get("running"))),
    "display": lambda e, new: (e.__setitem__("display", new.get("display")),
                               e.setdefault("submission", {}).__setitem__("display", new.get("submission", {}).get("display"))),
    "table": lambda e, new: (e.__setitem__("table", new.get("table")),
                             e.setdefault("submission", {}).__setitem__("table", new.get("submission", {}).get("table"))),
    "table_note": lambda e, new: e["styles"].__setitem__("table_note", new["styles"].get("table_note")) if new["styles"].get("table_note")
    else e["styles"].pop("table_note", None),
    "run_in": lambda e, new: ([e["styles"][k].update({f: v for f, v in new["styles"][k].items() if f.startswith("run_in")})
                               for k in ("h1", "h2", "h3") if k in e["styles"] and k in new["styles"]],
                              e.setdefault("submission", {}).__setitem__("run_in", new.get("submission", {}).get("run_in", []))),
}


def main(argv: list[str]) -> None:
    keep = None
    only = None
    if "--only" in argv:
        i = argv.index("--only")
        only = argv[i + 1].split(",")
        del argv[i:i + 2]
        unknown = [f for f in only if f not in ONLY]
        if unknown:
            raise SystemExit(f"--only takes {', '.join(ONLY)}; not {', '.join(unknown)}")
    if "--keep" in argv:
        i = argv.index("--keep")
        keep = argv[i + 1]
        del argv[i:i + 2]
        os.makedirs(keep, exist_ok=True)
    into, own = INTO, None
    if "--into" in argv:
        i = argv.index("--into")
        into = argv[i + 1]
        del argv[i:i + 2]
    if "--file" in argv:
        i = argv.index("--file")
        own = os.path.abspath(argv[i + 1])
        del argv[i:i + 2]
    work = tempfile.mkdtemp(prefix="prose-layouts-")
    os.environ["PROSE_HOME"] = os.path.join(work, "home")   # (a scratch prose: your own settings are never touched)
    os.environ.setdefault("PROSE_CACHE", os.path.join(work, "cache"))
    from prose import journals, myjournals
    from prose.workspace import Workspace
    if own:
        keys = [myjournals.import_(own)["key"]]
        journals.refresh_user()
        targets = {keys[0]: own}
    else:
        if not os.path.isdir(into):
            raise SystemExit(f"No journal files at {into}: give labapp's builtin_journals folder with --into")
        keys = argv or [k for k in journals.SETUP] + ["general"]
        targets = {k: os.path.join(into, f"{k}.json") for k in keys}
    ws = Workspace()
    figure_pdf(os.path.join(ws.assets, "fig1.pdf"), 80, 60)
    figure_pdf(os.path.join(ws.assets, "fig2.pdf"), 160, 90)
    layouts = {k: (_read_journal(p).get("word") or {}).get("layout") for k, p in targets.items() if os.path.isfile(p)}
    layouts = {k: v for k, v in layouts.items() if v}
    for key in keys:
        try:
            pdf = compile_journal(key, ws, work)
            measured = measure(pdf)
            sub = measure(compile_journal(key, ws, work, submission=True))
        except Exception as exc:   # noqa: BLE001 (said, and the others measured)
            import traceback
            print(f"{key}: not measured: {exc}\n{traceback.format_exc()[-800:]}")
            continue
        if keep:
            shutil.copyfile(pdf, os.path.join(keep, f"{key}.pdf"))
            shutil.copyfile(os.path.join(work, key + "-sub", "manuscript", "manuscript.pdf"), os.path.join(keep, f"{key}-submission.pdf"))
        entry = entry_for(key, measured, sub)
        if only and key in layouts:
            # (only these fields from this run; the "fonts" table gains the fonts they use)
            for f in only:
                ONLY[f](layouts[key], entry)
            for k, v in entry["fonts"].items():
                if not k.startswith("_"):
                    layouts[key]["fonts"].setdefault(k, v)
            # (the fields re-measured, listed once with the latest date)
            note = layouts[key]["measured_from"]
            m = re.search(r"; ([a-z_, ]+) re-measured on [\d-]+$", note)
            fields = list(dict.fromkeys((m.group(1).split(", ") if m else []) + only))
            layouts[key]["measured_from"] = (note[:m.start()] if m else note) + \
                f"; {', '.join(fields)} re-measured on {datetime.date.today().isoformat()}"
        else:
            layouts[key] = entry
        print(f"{key}: {json.dumps(layouts[key]['page'])} columns {layouts[key]['columns']['count']}, "
              f"body {layouts[key]['body'].get('pdf_font')} {layouts[key]['body'].get('size')} pt")
    for key, path in targets.items():
        if key in layouts:
            _write_layout(path, layouts[key])
            print(f"{key}: word.layout written to {path}")
    if not own:
        print("Re-vendor labapp into prose and mosaic (labapp's tools/vendor.py) for prose to use them.")
    ws.close()
    shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    main(sys.argv[1:])
