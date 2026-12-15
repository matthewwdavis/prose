"""Measuring a journal's printed layout from its own LaTeX class, for Word export (word.layout).

Word export imitates the publisher's typeset PDF (the LaTeX output) as closely as Word allows. This
module compiles one fixed sample manuscript (title, three authors, two affiliations, an abstract,
three heading levels, two figures with legends, a table, an equation and references) through a
journal's LaTeX template with Tectonic, reads the PDF and makes the journal file's "word": {"layout":
...} (docs/journal-format.md). tools/measure_journal_layout.py runs it for the built-in journals and
for a journal file; myjournals.measure_layout runs it in the app for a journal of your own (My
Journals ▸ Measure Word Layout…), with progress and Cancel.

Word export imitates the publisher's typeset PDF (the LaTeX output) as closely as Word allows. It compiles one fixed sample manuscript (title, three authors, two affiliations, an abstract, three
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

    page        the class's paper and its text block's margins (mm), as it prints them: used to read
                where the class put each paragraph and figure (exporting._latex_positions). Word's
                own page is the Typeset Pages' (exporting.word_page), not this one: several classes
                print a smaller trimmed journal page on the paper (sn-jnl's text block is 26 mm
                from the top of A4 with 77 mm under it)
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

"""
from __future__ import annotations

import ctypes
import datetime
import json
import os
import re
import shutil
import statistics
import subprocess
import sys
import tempfile
import zipfile



def _read_journal(path: str) -> dict:
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def _write_layout(path: str, layout: dict) -> None:
    """A journal file with its word.layout set (the rest of the file as it was)."""
    from prose._labapp import journalfile
    j = _read_journal(path)
    j.setdefault("word", {})["layout"] = layout
    with open(path + ".tmp", "w", encoding="utf-8") as fh:
        fh.write(journalfile.dumps(j))
    os.replace(path + ".tmp", path)
PT_MM = 25.4 / 72

# The sample's distinctive words, by which each part is found in the PDF
TITLE = "Seasonal growth of sunflower trees measured across orchards"
AUTHORS = [("Ana", "Lopez", "1", True, "ana.lopez@example.edu"), ("Li", "Wei", "1,2", False, None), ("Sam", "Kerr", "2", False, None)]
AFFILIATIONS = [("1", "Department of Plant Sciences, Example University, Ashby, CA, USA"),
                ("2", "Genome Center, Example Institute, Brookfield, CA, USA")]
ABSTRACT = ("Orchard trees grow in seasonal flushes whose timing differs between cultivars and sites. "
            "We measured shoot length weekly in three orchards over two seasons and compared the growth "
            "curves of each cultivar, finding that flush timing depends mostly on chilling accumulated in winter.")
H1, H2, H3 = "Results", "Growth of the trees", "Leaf measurements"
FIG1 = "Shoot growth over the season."
FIG2 = "Flush timing in every orchard and season, with the chilling accumulated before each flush."
TBL = "Orchards and their winter chilling."
TNOTE = "Chill hours from the weather station nearest each orchard, summed over the winter."
REF_TITLE = ("Chilling requirements of fruit trees in warm winters, measured over ten seasons in orchards of the "
             "valleys of the far north and compared with models of chill accumulation")
BODY = ("The trees were measured every week from bud break to the end of shoot growth, and each shoot was "
        "tagged so that the same shoot was followed through the season. Growth was recorded as the length "
        "of the shoot from its base to the tip of the apical bud. ")


def _inl(text: str) -> list:
    out = []
    for i, w in enumerate(text.split()):
        out += ([{"t": "Space"}] if i else []) + [{"t": "Str", "c": w}]
    return out


def _meta_str(s: str) -> dict:
    return {"t": "MetaInlines", "c": _inl(s)}


def _para(k: int, n: int = 3, lead: str = "") -> dict:
    return {"t": "Para", "c": _inl(f"{lead}Paragraph {k}. " + BODY * n)}


def _cite(key: str) -> dict:
    return {"t": "Cite", "c": [[{"citationId": key, "citationPrefix": [], "citationSuffix": [], "citationMode": {"t": "NormalCitation"},
                                 "citationNoteNum": 0, "citationHash": 0}], [{"t": "Str", "c": f"@{key}"}]]}


def _figure(fid: str, asset: str, width_mm: float, height_mm: float, legend: str) -> dict:
    kv = [["page", "1"], ["width", f"{width_mm}mm"], ["height", f"{height_mm}mm"], ["alt", "A chart"]]
    img = {"t": "Image", "c": [["", [], kv], [], [f"assets/{asset}", ""]]}
    return {"t": "Figure", "c": [[fid, [], []], [None, [{"t": "Plain", "c": _inl(legend + " " + BODY.split(".")[0] + ".")}]],
                                 [{"t": "Plain", "c": [img]}]]}


def _table() -> dict:
    cell = lambda t: [["", [], []], {"t": "AlignDefault"}, 1, 1, [{"t": "Plain", "c": _inl(t)}]]   # noqa: E731
    row = lambda cells: [["", [], []], [cell(c) for c in cells]]   # noqa: E731
    rows = [("Ostara", "Ashby", "620"), ("Amber Ridges", "Oakham", "540"), ("Pale Ridge", "Lyle", "480")]
    t = {"t": "Table", "c": [["", [], []], [None, [{"t": "Plain", "c": _inl(TBL)}]],
                             [[{"t": "AlignDefault"}, {"t": "ColWidthDefault"}]] * 3,
                             [["", [], []], [row(("Cultivar", "Orchard", "Chill hours"))]],
                             [[["", [], []], 0, [], [row(r) for r in rows]]], [["", [], []], []]]}
    # (a note under it, as the editor writes one: Div.table-notes [Div.table-note [Para [its letter, text]]])
    label = {"t": "Span", "c": [["", ["tnote-label"], []], [{"t": "Superscript", "c": [{"t": "Str", "c": "a"}]}]]}
    notes = {"t": "Div", "c": [["", ["table-notes"], []], [{"t": "Div", "c": [["tn-chill", ["table-note"], []],
                                                                               [{"t": "Para", "c": [label] + _inl(TNOTE)}]]}]]}
    return {"t": "Div", "c": [["tbl-orchards", [], []], [t, notes]]}


def _header(level: int, text: str, ident: str = "") -> dict:
    return {"t": "Header", "c": [level, [ident, [], []], _inl(text)]}


REFERENCES = [{"id": "smith2020", "type": "article-journal", "title": REF_TITLE, "container-title": "Journal of Orchard Science",
               "author": [{"family": "Smith", "given": "Jo"}, {"family": "Patel", "given": "Raj"}],
               "issued": {"date-parts": [[2020]]}, "volume": "12", "page": "100-110"},
              {"id": "garcia2018", "type": "article-journal", "title": "Flush timing of tree crops", "container-title": "Tree Physiology",
               "author": [{"family": "Garcia", "given": "Maria"}], "issued": {"date-parts": [[2018]]}, "volume": "38", "page": "1-9"}]


def sample_manuscript(fig1: str = "fig1.pdf", fig2: str = "fig2.pdf") -> dict:
    """The sample manuscript as pandoc JSON (what the editor sends for export): figures from the
    document's assets fig1 (80 mm wide) and fig2 (160 mm)."""
    authors = []
    for given, family, aff, corr, email in AUTHORS:
        a = {"given": _meta_str(given), "family": _meta_str(family), "affiliation": _meta_str(aff)}
        if corr:
            a["corresponding"] = {"t": "MetaBool", "c": True}
        if email:
            a["email"] = {"t": "MetaInlines", "c": [{"t": "Str", "c": email}]}
        authors.append({"t": "MetaMap", "c": a})
    affs = [{"t": "MetaMap", "c": {"id": _meta_str(i), "name": _meta_str(n)}} for i, n in AFFILIATIONS]
    eq = {"t": "Para", "c": [{"t": "Span", "c": [["eq-growth", [], []], [{"t": "Math", "c": [{"t": "DisplayMath"}, "L(t) = L_0 e^{r t}"]}]]}]}
    blocks = [
        _header(1, "Introduction"), _para(1, 4, ""), _para(2, 4),
        {"t": "Para", "c": _inl("Earlier work found the same") + [{"t": "Space"}, _cite("smith2020"), {"t": "Str", "c": "."}]},
        _header(1, H1), _para(12, 2), _header(2, H2), _para(3, 3),
        {"t": "Para", "c": _inl("Shoots grew fastest in spring") + [{"t": "Space"}, {"t": "Str", "c": "("},
                                                                     _cite("fig-growth"), {"t": "Str", "c": ")."}]},
        _figure("fig-growth", fig1, 80, 60, FIG1), _para(4, 4), eq, _para(5, 3),
        _header(3, H3), _para(6, 4), _table(), _para(7, 4),
        {"t": "Para", "c": _inl("Flushes came earlier after warm winters") + [{"t": "Space"}, {"t": "Str", "c": "("}, _cite("fig-flush"),
                                                                                {"t": "Str", "c": ";"}, {"t": "Space"}, _cite("garcia2018"),
                                                                                {"t": "Str", "c": ")."}]},
        _figure("fig-flush", fig2, 160, 90, FIG2), _para(8, 5), _para(9, 5),
        _header(1, "Discussion"), _para(10, 5), _para(11, 5),
        _header(1, "References", "references"),
    ]
    meta = {"title": _meta_str(TITLE), "authors": {"t": "MetaList", "c": authors}, "affiliations": {"t": "MetaList", "c": affs},
            "abstract": {"t": "MetaBlocks", "c": [{"t": "Para", "c": _inl(ABSTRACT)}]}}
    return {"pandoc-api-version": [1, 23, 1], "meta": meta, "blocks": blocks}


def figure_pdf(path: str, width_mm: float, height_mm: float) -> None:
    """A figure PDF of this size (grey, with a frame), as a plot from R would be."""
    import typst
    with tempfile.TemporaryDirectory(prefix="prose-fig-") as tmp:
        src = os.path.join(tmp, "f.typ")
        with open(src, "w", encoding="utf-8") as fh:
            fh.write(f"#set page(width: {width_mm}mm, height: {height_mm}mm, margin: 0pt)\n"
                     "#rect(width: 100%, height: 100%, fill: luma(225), stroke: 0.5pt)\n")
        data = typst.compile(src, format="pdf")
    with open(path, "wb") as fh:
        fh.write(data)


# ---------------------------------------------------------------------------------------------
# Compiling

def compile_journal(key: str, ws, work: str, submission: bool = False, progress=None) -> str:
    """The sample through the journal's LaTeX template, compiled: the PDF's path (in work). progress
    (exporting.Progress): its Cancel stops Tectonic."""
    from prose import exporting
    out_zip = os.path.join(work, f"{key}.zip")
    exporting.export_latex(ws, sample_manuscript(), {"journal": key, "cites": True, "submission": submission},
                           REFERENCES, out_zip, build_pdf=False)
    pkg = os.path.join(work, key + ("-sub" if submission else ""))
    shutil.rmtree(pkg, ignore_errors=True)
    with zipfile.ZipFile(out_zip) as z:
        z.extractall(pkg)
    src = os.path.join(pkg, "manuscript")
    # (the display skips where the sample's equation is set, written to the log: display_skips)
    tex = os.path.join(src, "manuscript.tex")
    with open(tex, encoding="utf-8") as fh:
        text = fh.read()
    probe = ("\\typeout{PROSE-DISPLAY \\the\\abovedisplayskip;\\the\\belowdisplayskip;"
             "\\the\\abovedisplayshortskip;\\the\\belowdisplayshortskip}")
    text = re.sub(r"(\\end\{equation\*?\}|\\\])", lambda m: m.group(1) + probe, text, count=1)
    with open(tex, "w", encoding="utf-8") as fh:
        fh.write(text)
    from prose.tools import tool
    tectonic = tool("tectonic") or os.path.join(os.path.dirname(sys.executable), "tectonic")
    from prose.tools import HIDDEN
    proc = subprocess.Popen([tectonic, "-X", "compile", "--keep-logs", "manuscript.tex"], cwd=src, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace", **HIDDEN)
    if progress is not None:
        progress.proc = proc
    try:
        out, _ = proc.communicate()
    finally:
        if progress is not None:
            progress.proc = None
    if progress is not None:
        progress.check()
    pdf = os.path.join(src, "manuscript.pdf")
    if proc.returncode != 0 or not os.path.exists(pdf):
        raise RuntimeError(f"{key}: Tectonic failed: {(out or '')[-1500:]}")
    return pdf


# ---------------------------------------------------------------------------------------------
# Reading the PDF: every character with its box, font and size

class Char:
    __slots__ = ("ch", "page", "x0", "y0", "x1", "y1", "font", "size", "weight", "ox", "oy")

    def __init__(self, **kw):
        for k, v in kw.items():
            setattr(self, k, v)


def read_chars(pdf_path: str) -> tuple[list[list[Char]], list[tuple[float, float]], list[list[tuple]]]:
    """Each page's characters (top-down coordinates, points), each page's size, and each page's
    pictures' boxes (x0, top, x1, bottom)."""
    import pypdfium2 as pdfium
    import pypdfium2.raw as raw
    doc = pdfium.PdfDocument(pdf_path)
    pages, sizes, pictures = [], [], []
    try:
        for i in range(len(doc)):
            page = doc[i]
            w, h = page.get_size()
            sizes.append((w, h))
            tp = page.get_textpage()
            out = []
            buf = ctypes.create_string_buffer(256)
            flags = ctypes.c_int()
            for k in range(tp.count_chars()):
                u = raw.FPDFText_GetUnicode(tp.raw, k)
                if u in (0, 0xFFFE, 0xFFFF):
                    continue
                left, right, bottom, top = (ctypes.c_double() for _ in range(4))
                raw.FPDFText_GetCharBox(tp.raw, k, left, right, bottom, top)
                ox, oy = ctypes.c_double(), ctypes.c_double()
                raw.FPDFText_GetCharOrigin(tp.raw, k, ox, oy)
                n = raw.FPDFText_GetFontInfo(tp.raw, k, buf, 256, ctypes.byref(flags))
                font = buf.raw[:max(0, n - 1)].decode("latin-1") if n else ""
                out.append(Char(ch=chr(u), page=i, x0=left.value, x1=right.value, y0=h - top.value, y1=h - bottom.value,
                                font=font.split("+")[-1], size=round(raw.FPDFText_GetFontSize(tp.raw, k), 2),
                                weight=raw.FPDFText_GetFontWeight(tp.raw, k), ox=ox.value, oy=h - oy.value))
            pages.append(out)
            pics = []
            for obj in page.get_objects(filter=[raw.FPDF_PAGEOBJ_IMAGE, raw.FPDF_PAGEOBJ_FORM]):
                x0, y0, x1, y1 = obj.get_bounds()
                if (x1 - x0) > 40 and (y1 - y0) > 30:
                    pics.append((x0, h - y1, x1, h - y0))
            pictures.append(pics)
            tp.close()
            page.close()
    finally:
        doc.close()
    return pages, sizes, pictures


def lines_of(chars: list[Char]) -> list[list[Char]]:
    """Characters grouped into lines (by baseline; superscripts and subscripts with the line they're
    in), each line left to right; across columns a line is split where a gap wider than 12 pt opens."""
    rows: dict[float, list[Char]] = {}
    for c in chars:
        if c.ch.isspace():
            continue
        key = round(c.oy * 2) / 2
        hit = next((k for k in rows if abs(k - key) <= 1.2), None)
        rows.setdefault(hit if hit is not None else key, []).append(c)
    # (a row of small characters a little above or below a row of larger ones, and within its span,
    # is that row's superscripts or subscripts)
    keys = sorted(rows)
    sizes = {k: statistics.median(c.size for c in rows[k]) for k in keys}
    for k in list(keys):
        for other in keys:
            if other == k or other not in rows or k not in rows:
                continue
            big = sizes[other]
            if sizes[k] < 0.85 * big and -0.55 * big <= k - other <= 0.4 * big and k - other != 0:
                lo, hi = min(c.x0 for c in rows[other]), max(c.x1 for c in rows[other])
                if all(lo - 9 <= c.x0 <= hi + 6 for c in rows[k]) and abs(k - other) > 1.2:
                    rows[other].extend(rows.pop(k))
                    break
    out = []
    for k in sorted(rows):
        row = sorted(rows[k], key=lambda c: c.x0)
        cur = [row[0]]
        for c in row[1:]:
            # (a gap of a column, or a line number before the line: split there)
            if c.x0 - cur[-1].x1 > 12 or (c.x0 - cur[-1].x1 > 3 and all(x.ch.isdigit() for x in cur) and len(row) > len(cur) + 6):
                out.append(cur)
                cur = [c]
            else:
                cur.append(c)
        out.append(cur)
    return out


def text_of(line: list[Char]) -> str:
    s, prev = "", None
    for c in line:
        if prev is not None and c.x0 - prev.x1 > 0.18 * max(c.size, 1):
            s += " "
        s += c.ch
        prev = c
    return s


def _norm(s: str) -> str:
    s = s.replace("ﬁ", "fi").replace("ﬂ", "fl").replace("ﬀ", "ff").replace("ﬃ", "ffi").replace("ﬄ", "ffl")
    return re.sub(r"[^a-z0-9]", "", s.lower())


def find_line(all_lines: list[tuple[int, list[Char]]], words: str, start: int = 0) -> int | None:
    """The index (in all_lines) of the first line from start whose text holds the start of words."""
    want = _norm(words)[:18]
    for i in range(start, len(all_lines)):
        if want in _norm(text_of(all_lines[i][1])):
            return i
    return None


def font_of(line: list[Char], words: str | None = None) -> dict:
    """The font most of a line's letters (or those of words in it) are set in."""
    chars = [c for c in line if c.ch.isalpha()]
    if words:
        t = "".join(c.ch for c in line)
        at = _norm(t).find(_norm(words)[:10])
        if at >= 0:
            alpha = [c for c in line if re.match(r"[A-Za-z0-9]", c.ch)]
            chars = alpha[at:at + len(_norm(words))] or chars
    if not chars:
        return {}
    font = statistics.mode(c.font for c in chars)
    size = statistics.median(c.size for c in chars)
    return {"pdf_font": font, "size": round(size * 2) / 2, "bold": _is_bold(font, chars), "italic": _is_italic(font),
            "caps": all(not c.ch.islower() for c in chars) and len(chars) > 3}


def _is_bold(font: str, chars: list[Char]) -> bool:
    if re.search(r"bold|black|heavy|semibold|demi|medi|cmbx|lmroman\d+-bold|-bx", font, re.I):
        return True
    return statistics.median(c.weight for c in chars) >= 600


def _is_italic(font: str) -> bool:
    return bool(re.search(r"ital|oblique|cmti|cmmi|cmsl|-it\b|-ti\b|slant", font, re.I))


# ---------------------------------------------------------------------------------------------
# Measuring

def _column_lefts(lefts: list[float], page_w: float) -> list[float]:
    """Where the body's columns start: the lines' left edges cluster at one place per column (a
    paragraph's indented first line is not a column: columns are a third of the page apart)."""
    clusters: list[list[float]] = []
    for x in sorted(lefts):
        if clusters and x - clusters[-1][0] <= page_w / 4:
            clusters[-1].append(x)
        else:
            clusters.append([x])
    big = [c for c in clusters if len(c) >= max(4, 0.15 * len(lefts))]
    return [min(statistics.multimode([round(v) for v in c])) for c in big] or [statistics.median(lefts)]


def measure(pdf_path: str) -> dict:
    pages, sizes, pictures = read_chars(pdf_path)
    pw, ph = sizes[0]
    all_lines = [(p, ln) for p, chars in enumerate(pages) for ln in lines_of(chars)]

    def is_number_line(ln):   # (line numbers, page numbers)
        return re.fullmatch(r"\d{1,4}", text_of(ln).strip()) is not None
    # The body: the sample's paragraphs ("Paragraph 3. The trees were…"), at their size
    para_start = [i for i, (p, ln) in enumerate(all_lines) if re.match(r"Paragraph\s?\d+\.", text_of(ln))]
    if not para_start:
        raise ValueError("the sample's paragraphs aren't in the PDF's text")
    body_size = statistics.mode(font_of(all_lines[i][1]).get("size") for i in para_start)
    body_like = [(p, ln) for p, ln in all_lines
                 if len(ln) > 30 and not is_number_line(ln) and abs((font_of(ln).get("size") or 0) - body_size) < 0.3
                 and ("Paragraph" in text_of(ln) or _overlaps_body(text_of(ln)))]
    # Columns and the text block's edges, on odd and even pages (a two-sided class mirrors them)
    geom = {}
    for parity in (0, 1):
        lines = [ln for p, ln in body_like if p % 2 == parity]
        if len(lines) < 8:
            continue
        lefts_ = _column_lefts([ln[0].x0 for ln in lines], pw)
        col = lambda x0, lf=lefts_: max(i for i, c in enumerate(lf) if x0 >= c - 30) if x0 >= lf[0] - 30 else 0   # noqa: E731
        rights_ = []
        for i in range(len(lefts_)):
            r = [ln[-1].x1 for ln in lines if col(ln[0].x0) == i]
            rights_.append(statistics.quantiles(r, n=20)[-1] if len(r) > 4 else max(r))
        geom[parity] = (lefts_, rights_)
    # (a page with one column's text on it, the first page's under a two-column title block: the
    # other pages' columns)
    most = max(geom.values(), key=lambda g: len(g[0]))
    for parity in list(geom):
        if len(geom[parity][0]) < len(most[0]):
            geom[parity] = most
    col_lefts, col_rights = geom.get(0, most)
    mirror = len(geom) == 2 and abs(geom[1][0][0] - col_lefts[0]) > 3
    ncols = len(col_lefts)

    def edges(p: int) -> tuple[list[float], list[float]]:
        return geom.get(p % 2, geom[0])

    def column(x0: float, p: int = 0) -> int:
        lf = edges(p)[0]
        return max(i for i, c in enumerate(lf) if x0 >= c - 30) if x0 >= lf[0] - 30 else 0
    col_width = statistics.median([r - left for left, r in zip(col_lefts, col_rights)])
    gutter = (col_lefts[1] - col_rights[0]) if ncols > 1 else 0.0
    block = {"left": col_lefts[0], "right": col_rights[-1]}
    tops = [min(c.y0 for c in ln) for p, ln in body_like if p > 0] or [min(c.y0 for c in ln) for _, ln in body_like]
    block["top"] = min(tops)
    block["bottom"] = max(max(c.y1 for c in ln) for _, ln in body_like)
    # Leading: the most common gap between consecutive body baselines in one column
    gaps = []
    for (p1, a), (p2, b) in zip(body_like, body_like[1:]):
        if p1 == p2 and column(a[0].x0, p1) == column(b[0].x0, p1):
            d = b[0].oy - a[0].oy
            if 0 < d < 3 * body_size:
                gaps.append(round(d, 1))
    leading = statistics.mode(gaps) if gaps else body_size * 1.2
    body_font = font_of(all_lines[para_start[0]][1])
    # Justified: most lines but a paragraph's last end at the column's right edge
    full = [(p, ln) for p, ln in body_like if not re.search(r"\.\)?\s*$", text_of(ln))]
    justified = sum(1 for p, ln in full if abs(ln[-1].x1 - edges(p)[1][column(ln[0].x0, p)]) < 1.5) > 0.7 * len(full)
    # First-line indent, and space between paragraphs
    indents, spaces = [], []
    for i in para_start:
        p, ln = all_lines[i]
        nxt = all_lines[i + 1] if i + 1 < len(all_lines) else None
        if nxt and nxt[0] == p and column(nxt[1][0].x0, p) == column(ln[0].x0, p):
            indents.append(round(ln[0].x0 - nxt[1][0].x0, 1))
        prev = all_lines[i - 1] if i else None
        if prev and prev[0] == p and column(prev[1][0].x0, p) == column(ln[0].x0, p) and re.search(r"bud\.\s*$", text_of(prev[1])):
            spaces.append(round(ln[0].oy - prev[1][0].oy - leading, 1))
    # (the first paragraph after a heading: LaTeX doesn't indent it)
    heads = [_norm(h) for h in ("Introduction", H1, H2, H3, "Discussion")]
    first_indent = [round(all_lines[i][1][0].x0 - edges(all_lines[i][0])[0][column(all_lines[i][1][0].x0, all_lines[i][0])], 1) for i in para_start
                    if i and any(_norm(text_of(all_lines[i - 1][1])).endswith(h) for h in heads)]
    indent = statistics.median(indents) if indents else 0.0
    para_space = max(0.0, statistics.median(spaces)) if spaces else 0.0

    def run_of(i: int) -> list[int]:
        """A part's lines: this one and those after it in the same size and column, close below."""
        p, ln = all_lines[i]
        size = font_of(ln).get("size")
        out = [i]
        while i + 1 < len(all_lines):
            q, nx = all_lines[i + 1]
            if q != p or is_number_line(nx) or abs((font_of(nx).get("size") or 0) - (size or 0)) > 0.3 \
                    or nx[0].oy - all_lines[i][1][0].oy > 2.2 * (size or body_size) or len(out) >= 8:
                break
            i += 1
            out.append(i)
        return out

    def style(words: str, start: int = 0, block_style: bool = False) -> dict | None:
        """A part of the sample: its font, alignment, indents, and the space above it."""
        i = find_line(all_lines, words, start)
        if i is None:
            return None
        p, ln = all_lines[i]
        f = font_of(ln, words)
        lf, rt = edges(p)
        ci = column(ln[0].x0, p)
        cl, cr = lf[ci], lf[ci] + col_width
        # (a part above the columns, the title and the authors, spans the whole text block)
        if ncols > 1 and (ln[-1].x1 > cr + 10 or (ln[0].x0 + ln[-1].x1) / 2 > cr - 10 and ci == 0 and ln[0].x0 > cl + 40):
            cl, cr = lf[0], rt[-1]
        lines = [all_lines[k][1] for k in run_of(i)] if block_style else [ln]
        x0 = min(line[0].x0 for line in lines)
        x1 = max(line[-1].x1 for line in lines)
        mids = [(line[0].x0 + line[-1].x1) / 2 for line in lines]
        if all(abs(m - (cl + cr) / 2) < 4 for m in mids) and x0 - cl > 8:
            align = "center"
        elif all(abs(line[-1].x1 - cr) < 2 for line in lines) and x0 - cl > 20 and len(lines) == 1:
            align = "right"
        elif len(lines) > 2 and sum(1 for line in lines[:-1] if abs(line[-1].x1 - x1) < 1.5) >= len(lines) - 2:
            align = "both"
        else:
            align = "left"
        out = {**f, "align": align}
        if align in ("left", "both"):
            left_in, right_in = x0 - cl, (cr - x1) if align == "both" else 0.0
            if left_in > 3 or right_in > 3:
                out["indent_mm"] = {"left": round(max(0.0, left_in) * PT_MM, 1), "right": round(max(0.0, right_in) * PT_MM, 1)}
            if len(lines) > 1 and lines[0][0].x0 - lines[1][0].x0 < -3:
                out["hanging_mm"] = round((lines[1][0].x0 - lines[0][0].x0) * PT_MM, 1)
        own = f.get("size", body_size) * 1.2
        prev = all_lines[i - 1] if i else None
        if prev and prev[0] == p and not is_number_line(prev[1]) and prev[1][0].oy > block["top"] - 2:
            out["before_pt"] = round(max(0.0, ln[0].oy - prev[1][0].oy - own), 1)
        else:
            # (the first line on its page, a running head or page number aside: from the text block's top)
            out["before_pt"] = round(max(0.0, ln[0].oy - block["top"] - 0.8 * own), 1)
        if len(lines) > 1:
            out["line_pt"] = round(statistics.median(b[0].oy - a[0].oy for a, b in zip(lines, lines[1:])), 1)
        out["run_in"] = len(_norm(text_of(ln))) > len(_norm(words)) + 20 and _norm(text_of(ln)).startswith(_norm(words)[:10])
        if out["run_in"]:
            # (a heading run into its paragraph: the punctuation after it, in the heading's font, and
            # the space before the paragraph's text)
            n, k = len(_norm(words)), 0
            for k, c in enumerate(ln):
                n -= 1 if re.match(r"[A-Za-z0-9]", c.ch) else 0
                if n <= 0:
                    break
            end = k
            while end + 1 < len(ln) and not ln[end + 1].ch.isalnum() and ln[end + 1].font == ln[k].font:
                end += 1
            out["run_in_punct"] = "".join(c.ch for c in ln[k + 1:end + 1])
            if end + 1 < len(ln):
                out["run_in_gap_pt"] = round(ln[end + 1].x0 - ln[end].x1, 1)
        out["_line"] = i
        return out

    def after(st: dict | None) -> None:
        """The space below a heading: to the body text after it (whose own space above is none)."""
        if not st:
            return
        i = st["_line"]
        p = all_lines[i][0]
        if i + 1 < len(all_lines) and all_lines[i + 1][0] == p:
            st["after_pt"] = round(max(0.0, all_lines[i + 1][1][0].oy - all_lines[i][1][0].oy - leading), 1)

    styles = {}
    styles["title"] = style(TITLE, block_style=True)
    styles["author"] = style("Ana Lopez") or style("Lopez")
    styles["affiliation"] = style("Department of Plant Sciences") or style("Plant Sciences")
    styles["correspondence"] = style("ana.lopez@example.edu")
    abs_line = find_line(all_lines, ABSTRACT)
    styles["abstract"] = style(ABSTRACT, block_style=True)
    label = None
    for name in ("Abstract", "Summary"):
        hit = find_line(all_lines, name, max(0, (abs_line or 0) - 3))
        if hit is not None and abs_line is not None and hit <= abs_line:
            label = style(name, max(0, abs_line - 3))
            if label:
                label["text"] = name
                label["run_in"] = hit == abs_line
            break
    styles["abstract_title"] = label
    start = (abs_line or 0) + 1
    for k, words in (("h1", H1), ("h2", H2), ("h3", H3)):
        styles[k] = style(words, start)
        after(styles[k])
    styles["caption"] = style(FIG1, block_style=True)
    if styles["caption"]:
        # (the space between the picture and its legend)
        i = styles["caption"]["_line"]
        p, ln = all_lines[i]
        above = [b for b in pictures[p] if b[3] <= ln[0].oy]
        if above:
            pic = max(above, key=lambda b: b[3])
            styles["caption"]["before_pt"] = round(max(0.0, ln[0].oy - pic[3] - styles["caption"].get("size", 8) * 1.2), 1)
    styles["table_caption"] = style(TBL, block_style=True)
    rules = read_rules(pdf_path)
    table = table_of(all_lines, rules, edges, column, col_width, body_size)
    styles["table_note"] = style(TNOTE, block_style=True)
    if styles["table_note"] and table:
        # (a note's space above: from the table's last rule)
        i = styles["table_note"]["_line"]
        gap = all_lines[i][1][0].oy - table["_bottom_y"]
        styles["table_note"]["before_pt"] = round(max(0.0, gap - 0.9 * styles["table_note"].get("size", 8)), 1)
    if table:
        del table["_bottom_y"]
    ref_heading = None
    for i in range(len(all_lines) - 1, -1, -1):
        if re.fullmatch(r"(\d+\.?\s*)?(References|Literature Cited|Bibliography)", text_of(all_lines[i][1]).strip(), re.I):
            ref_heading = i
            break
    styles["references"] = style(REF_TITLE, ref_heading or 0, block_style=True)

    # Line numbers: short numbers beside the text block, many of them
    numbers = 0
    for p, ln in all_lines:
        if is_number_line(ln) and (ln[-1].x1 < edges(p)[0][0] - 3 or ln[0].x0 > edges(p)[1][-1] + 3) \
                and block["top"] - 5 < ln[0].oy < block["bottom"] + 5:
            numbers += 1
    line_numbers = numbers > 10
    # Page number: a number below (or above) the text block, on most pages
    where = []
    for p in range(len(pages)):
        for ln in lines_of(pages[p]):
            t = text_of(ln).strip()
            if re.fullmatch(r"\d{1,3}", t) and int(t) in (p, p + 1) and (ln[0].oy > block["bottom"] + 4 or ln[0].oy < block["top"] - 4):
                pos = "footer" if ln[0].oy > block["bottom"] else "header"
                mid = (ln[0].x0 + ln[-1].x1) / 2
                h = "center" if abs(mid - pw / 2) < 20 else ("right" if mid > pw / 2 else "left")
                where.append(f"{pos}-{h}")
    page_number = statistics.mode(where) if where else None
    # Running heads and feet: what the class prints above and below the text block
    fonts_seen: set = set()
    running_lines = running_of(pages, sizes, rules, block, edges, body_size, fonts_seen)
    # Running head: text above the text block on later pages (not a page number)
    running = any(any(not is_number_line(ln) and ln[0].oy < block["top"] - 6 and len(text_of(ln)) > 6 for ln in lines_of(pages[p]))
                  for p in range(1, len(pages)))
    # Figures as printed: each picture's width, and its page
    figs = [{"page": p, "width_mm": round((b[2] - b[0]) * PT_MM, 1), "top_mm": round(b[1] * PT_MM, 1)}
            for p, boxes in enumerate(pictures) for b in boxes]
    fonts = sorted({c.font for chars in pages for c in chars if c.font})
    # (each body font's width, for choosing the Word font closest to it)
    widths = {}
    for _, ln in body_like[:40]:
        for a, b in zip(ln, ln[1:]):
            if a.font and not a.ch.isspace() and b.x0 > a.x0 and a.size:
                widths.setdefault(a.font, []).append((a.ch, (b.x0 - a.x0) / a.size))
    return {
        "page": {"width_mm": round(pw * PT_MM, 1), "height_mm": round(ph * PT_MM, 1),
                 "margins_mm": {"top": round(block["top"] * PT_MM, 1), "bottom": round((ph - block["bottom"]) * PT_MM, 1),
                                "left": round(block["left"] * PT_MM, 1), "right": round((pw - block["right"]) * PT_MM, 1)}},
        "columns": {"count": ncols, "gap_mm": round(gutter * PT_MM, 1)}, "mirror_margins": mirror,
        "body": {**body_font, "line_pt": round(leading, 1), "justify": justified, "indent_mm": round(max(0.0, indent) * PT_MM, 1),
                 "first_indent_mm": round(max(0.0, statistics.median(first_indent)) * PT_MM, 1) if first_indent else round(max(0.0, indent) * PT_MM, 1),
                 "space_after_pt": round(para_space, 1)},
        "styles": {k: v for k, v in styles.items() if v},
        "line_numbers": line_numbers, "page_number": page_number, "running_head": running, "running": running_lines, "table": table,
        "display": display_space(all_lines, display_skips(pdf_path), column, leading, body_size),
        "figures_printed": figs, "pdf_fonts": fonts, "pages": len(pages), "_widths": widths,
    }


def read_rules(pdf_path: str) -> list[list[dict]]:
    """Each page's ruled lines: thin paths, filled (TeX's \\rule, booktabs) or stroked, as
    {"x0", "x1", "top", "bottom", "y" (the line's middle), "pt" (its weight), "color" (hex), "vertical"}
    in top-down points."""
    import pypdfium2 as pdfium
    import pypdfium2.raw as raw
    doc = pdfium.PdfDocument(pdf_path)
    out = []
    try:
        for i in range(len(doc)):
            page = doc[i]
            h = page.get_size()[1]
            found = []
            for obj in page.get_objects(filter=[raw.FPDF_PAGEOBJ_PATH], max_depth=8):
                x0, y0, x1, y1 = obj.get_bounds()
                fill, stroke = ctypes.c_int(), ctypes.c_int()
                raw.FPDFPath_GetDrawMode(obj.raw, ctypes.byref(fill), ctypes.byref(stroke))
                r, g, b, a = (ctypes.c_uint() for _ in range(4))
                width = ctypes.c_float()
                if stroke.value:
                    raw.FPDFPageObj_GetStrokeWidth(obj.raw, ctypes.byref(width))
                    raw.FPDFPageObj_GetStrokeColor(obj.raw, r, g, b, a)
                else:
                    raw.FPDFPageObj_GetFillColor(obj.raw, r, g, b, a)
                w, hh = x1 - x0, y1 - y0
                vertical = hh > w
                weight = float(width.value) if stroke.value and width.value > 0 else min(w, hh)
                # (a rule: long and thin; a stroked line's box is its width wider than the line)
                if min(w, hh) > max(3.0, 2.6 * weight) or max(w, hh) < 4 * max(min(w, hh), 0.5) or not fill.value and not stroke.value:
                    continue
                found.append({"x0": x0, "x1": x1, "top": h - y1, "bottom": h - y0, "y": h - (y0 + y1) / 2, "x": (x0 + x1) / 2,
                              "pt": round(weight, 2), "color": f"{r.value:02X}{g.value:02X}{b.value:02X}", "vertical": vertical})
            out.append(found)
            page.close()
    finally:
        doc.close()
    return out


MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December"


def _tokens(text: str, page: int, pages: int) -> str:
    """A running head's text with what changes put as fields: {date} (the day it was typeset, as
    LaTeX's \\today prints it), {year}, {page} and {pages} (the page's number and how many there are)."""
    text = re.sub(rf"\b(?:{MONTHS})\s+\d{{1,2}}\s*\d?,\s*\d{{4}}\b", "{date}", text)
    text = re.sub(rf"(?<![\w.]){datetime.date.today().year}(?!\w)", "{year}", text)
    text = re.sub(rf"(?<![\w.]){page}(?!\d)", "{page}", text)
    return re.sub(rf"(?<![\w.]){pages}(?!\d)", "{pages}", text)


def running_of(pages: list[list[Char]], sizes: list[tuple[float, float]], rules: list[list[dict]], block: dict, edges,
               body_size: float, fonts_seen: set | None = None) -> dict | None:
    """What the class prints above and below the text block, page 2 (even), 3 (odd) and 1 (first):
    each line's parts (left, centred or right, with their runs of text in their fonts), its baseline,
    and a rule under a header or over a footer. None if it prints only a bare page number there (the
    entry's page_number says where)."""
    def lines_on(p: int) -> list[dict]:
        pw, ph = sizes[p]
        lf, rt = edges(p)
        left, right = lf[0], rt[-1]
        limit = max(body_size + 1.5, 1.25 * body_size)
        band = [c for c in pages[p] if (c.oy < block["top"] - max(10.0, 1.2 * (c.size or 0)) or c.y0 > block["bottom"] + 1)
                and -1 < c.x0 and c.x1 < pw + 1 and 0 < c.oy < ph and (c.size or 0) <= limit]
        rows: dict[float, list[Char]] = {}
        for c in band:   # (in the PDF's own order, which keeps its spaces where they belong)
            key = next((k for k in rows if abs(k - c.oy) <= 1.5), round(c.oy, 1))
            rows.setdefault(key, []).append(c)
        out = []
        for y in sorted(rows):
            row = rows[y]
            solid_row = [c for c in row if not c.ch.isspace()]
            if not solid_row:
                continue
            size = statistics.median(c.size for c in solid_row)
            segs, cur, last = [], [], None
            for c in row:
                if not c.ch.isspace() and last is not None and (c.x0 - last.x1 > 12 or c.x0 < last.x0 - 2):
                    segs.append(cur)
                    cur = []
                cur.append(c)
                if not c.ch.isspace():
                    last = c
            segs.append(cur)
            # (a thin upright rule between two words of a part, OUP's "2 | GENETICS": a bar)
            for r in rules[p]:
                if not (r["vertical"] and r["pt"] < 1.0 and r["bottom"] - r["top"] < 2.5 * size and r["top"] - 2 <= y <= r["bottom"] + 3):
                    continue
                for seg in segs:
                    solid = [c for c in seg if not c.ch.isspace()]
                    if solid and solid[0].x1 < r["x"] < solid[-1].x0:
                        at = next(i for i, c in enumerate(seg) if not c.ch.isspace() and c.x0 > r["x"])
                        near = solid[0]
                        seg[at:at] = [Char(ch=ch, page=p, x0=r["x"], x1=r["x"], y0=y - size, y1=y, font=near.font, size=near.size,
                                           weight=near.weight, ox=r["x"], oy=y) for ch in " | "]
                        break
            segs.sort(key=lambda sg: min((c.x0 for c in sg if not c.ch.isspace()), default=0))
            parts = []
            for seg in segs:
                solid = [c for c in seg if not c.ch.isspace()]
                if not solid:
                    continue
                runs = []
                for k, c in enumerate(seg):
                    if c.ch.isspace():
                        if runs:
                            # (a wide space, PNAS's 7 pt between the footer's items: an em space)
                            before = next((x for x in reversed(seg[:k]) if not x.ch.isspace()), None)
                            after = next((x for x in seg[k + 1:] if not x.ch.isspace()), None)
                            wide = before and after and after.x0 - before.x1 > 0.75 * (before.size or 1)
                            runs[-1]["text"] += "\u2003" if wide else " "
                        continue
                    if runs and runs[-1]["pdf_font"] == c.font and abs(runs[-1]["size"] - c.size) < 0.3:
                        runs[-1]["text"] += c.ch
                    else:
                        runs.append({"text": c.ch, "pdf_font": c.font, "size": round(c.size * 2) / 2,
                                     "bold": _is_bold(c.font, [c]), "italic": _is_italic(c.font)})
                runs[-1]["text"] = runs[-1]["text"].rstrip(" \u2003")
                for r in runs:
                    r["text"] = re.sub(r"[ \u2003]*\u2003[ \u2003]*", "\u2003", re.sub(r" {2,}", " ", r["text"]))
                runs = [r for r in runs if r["text"]]
                if runs:
                    runs[0]["text"] = runs[0]["text"].lstrip(" \u2003")
                text = "".join(r["text"] for r in runs)
                # (line numbers in a margin, a review copy's ruler: not a running head)
                if re.fullmatch(r"\d{1,4}", text.strip()) and int(text) not in (p + 1,):
                    continue
                x0, x1 = solid[0].x0, solid[-1].x1
                mid = (left + right) / 2
                if abs(x0 - left) < 4:
                    align, off = "left", 0.0
                elif abs(x1 - right) < 4:
                    align, off = "right", 0.0
                elif abs((x0 + x1) / 2 - mid) < 6:
                    align, off = "center", 0.0
                elif (x0 + x1) / 2 < mid:
                    align, off = "left", x0 - left
                else:
                    align, off = "right", x1 - right
                if x1 < 0 or x0 > pw:
                    continue
                for r in runs:
                    r["text"] = _tokens(r["text"], p + 1, len(pages))
                    if fonts_seen is not None:
                        fonts_seen.add(r["pdf_font"])
                parts.append({"align": align, "offset_mm": round(off * PT_MM, 1), "runs": runs})
            if not parts:
                continue
            where = "header" if y < block["top"] else "footer"
            line = {"where": where, "baseline_mm": round((y if where == "header" else ph - y) * PT_MM, 1), "size": round(size * 2) / 2,
                    "parts": parts}
            # (a rule under a header, over a footer, across most of the text block)
            for r in rules[p]:
                if r["vertical"] or r["x1"] - r["x0"] < 0.6 * (right - left):
                    continue
                # (from_mm/to_mm: where it starts and ends, from the text block's left and right edges)
                ext = {"from_mm": round((r["x0"] - left) * PT_MM, 1), "to_mm": round((r["x1"] - right) * PT_MM, 1)}
                if where == "header" and y < r["y"] < min(y + 36, block["top"]):
                    line["rule_below"] = {"pt": r["pt"], "color": r["color"], "gap_pt": round(r["y"] - y, 1), **ext}
                elif where == "footer" and max(y - 36, block["bottom"] - 4) < r["y"] < y - size * 0.8:
                    line["rule_above"] = {"pt": r["pt"], "color": r["color"], "gap_pt": round(y - r["y"], 1), **ext}
            out.append(line)
        return out

    def same(a: list[dict], b: list[dict]) -> bool:
        strip = lambda ls: [{k: v for k, v in ln.items() if k != "baseline_mm"} for ln in ls]   # noqa: E731
        return strip(a) == strip(b) and all(abs(x["baseline_mm"] - y["baseline_mm"]) < 0.5 for x, y in zip(a, b))

    if len(pages) < 3:
        return None
    even, odd, first = lines_on(1), lines_on(2), lines_on(0)
    # (page 1's masthead and copyright lines are the publisher's, not a running head: only its single
    # lines are kept, a page number or a short head)
    def single(ln, ls):
        return not any(o is not ln and o["where"] == ln["where"] and abs(o["baseline_mm"] - ln["baseline_mm"]) < max(1.6 * ln["size"], 16) * PT_MM
                       for o in ls)
    first = [ln for ln in first if single(ln, first) and not "".join(r["text"] for pt in ln["parts"] for r in pt["runs"]).startswith("©")]
    bare = lambda ls: all(len(ln["parts"]) == 1 and "".join(r["text"] for r in ln["parts"][0]["runs"]).strip() == "{page}"   # noqa: E731
                          and not ln.get("rule_below") and not ln.get("rule_above") for ln in ls)
    if bare(odd) and bare(even) and bare(first):
        return None
    out = {"odd": odd}
    if not same(even, odd):
        out["even"] = even
    if not same(first, odd):
        out["first"] = first
    return out


def table_of(all_lines: list[tuple[int, list[Char]]], rules: list[list[dict]], edges, column, col_width: float,
             body_size: float) -> dict | None:
    """The sample's table as printed: its text's font and size, the header row's weight, the rules
    (top, under the header, bottom: their weight and colour; any upright rules), where the caption
    is (above or below), the space at each rule, the rows' spacing and the table's alignment."""
    cap = find_line(all_lines, TBL)
    if cap is None:
        return None
    p = all_lines[cap][0]

    def row(word: str):
        # (a review copy's line number before it aside)
        hits = [ln for q, ln in all_lines if q == p and re.sub(r"^\d+", "", _norm(text_of(ln))).startswith(_norm(word))]
        if not hits:
            return None
        ln = hits[0]
        return [c for c in ln if not (c.ch.isdigit() and c.x1 < next((d.x0 for d in ln if d.ch.isalpha()), 0) - 3)]
    head, body = row("Cultivar"), [row(w) for w in ("Ostara", "Amber Ridges", "Pale Ridge")]
    if head is None or None in body:
        return None
    ys = [head[0].oy] + [b[0].oy for b in body]
    cells = [ln for q, ln in all_lines if q == p and any(abs(ln[0].oy - y) < 1.5 for y in ys)]
    # (a review copy's line numbers, beside the table on the same baselines: not its cells)
    head_end = max(ln[-1].x1 for ln in cells if abs(ln[0].oy - ys[0]) < 1.5 and not re.fullmatch(r"\d{1,4}", text_of(ln)))
    cells = [ln for ln in cells if not (re.fullmatch(r"\d{1,4}", text_of(ln)) and ln[0].x0 > head_end + 30)]
    # (the space between two columns, twice LaTeX's \tabcolsep: after "Amber Ridges", before "Oakham")
    row_chars = sorted((c for ln in cells if abs(ln[0].oy - body[1][0].oy) < 1.5 for c in ln), key=lambda c: c.x0)
    joined = "".join(c.ch for c in row_chars)
    at = joined.find("Oakham")
    col_gap = round(row_chars[at].x0 - row_chars[at - 1].x1, 1) if at > 0 else None
    x0, x1 = min(ln[0].x0 for ln in cells), max(ln[-1].x1 for ln in cells)
    f = font_of(body[0])
    hf = font_of(head)
    cap_line = all_lines[cap][1]
    above = cap_line[0].oy < head[0].oy
    lo = (cap_line[0].oy if above else head[0].oy - 4 * body_size)
    hi = (cap_line[0].oy if not above else body[-1][0].oy + 3 * f["size"])
    near = [r for r in rules[p] if not r["vertical"] and r["x0"] < x0 + 5 and r["x1"] > x1 - 5 and lo < r["y"] < hi]
    top = [r for r in near if r["y"] < head[0].oy - 0.5 * f["size"]]
    mid = [r for r in near if head[0].oy < r["y"] < body[0][0].oy - 0.5 * f["size"]]
    bottom = [r for r in near if r["y"] > body[-1][0].oy]
    pick = lambda rs, last: (max if last else min)(rs, key=lambda r: r["y"]) if rs else None   # noqa: E731
    t, m, b = pick(top, True), pick(mid, False), pick(bottom, False)
    rule = lambda r: {"pt": r["pt"], "color": r["color"]} if r else None   # noqa: E731
    lf = edges(p)[0]
    ci = column(x0, p)
    cl = lf[ci]
    centred = abs((x0 + x1) / 2 - (cl + col_width / 2)) < 6
    pitch = statistics.median(b2[0].oy - b1[0].oy for b1, b2 in zip(body, body[1:]))
    gaps = {"caption": round(((t["y"] if t else head[0].oy - f["size"]) - cap_line[0].oy) if above
                             else (cap_line[0].oy - (b["y"] if b else body[-1][0].oy)), 1),
            "top": round(head[0].oy - t["y"], 1) if t else None,
            "header": round(m["y"] - head[0].oy, 1) if m else None,
            "mid": round(body[0][0].oy - m["y"], 1) if m else None,
            "bottom": round(b["y"] - body[-1][0].oy, 1) if b else None}
    upright = any(r["vertical"] and x0 - 8 < r["x"] < x1 + 8 and r["top"] < body[-1][0].oy and r["bottom"] > head[0].oy - f["size"]
                  for r in rules[p])
    return {"pdf_font": f["pdf_font"], "size": f["size"], "header_bold": bool(hf.get("bold")),
            "rules": {"top": rule(t), "header": rule(m), "bottom": rule(b)}, "vertical": upright,
            "caption": "above" if above else "below", "row_pt": round(pitch, 1), "gaps_pt": gaps,
            "align": "center" if centred else "left", "_bottom_y": b["y"] if b else body[-1][0].oy,
            # (the space between a rule's end and the text beside it, and between two columns)
            "outer_pt": round(max(0.0, x0 - t["x0"]), 1) if t else None, "col_gap_pt": col_gap}


def display_skips(pdf_path: str) -> dict | None:
    """The space TeX leaves above and below a displayed equation where the sample's is set (its
    \\abovedisplayskip, \\belowdisplayskip and their short forms, natural sizes in points), from
    the compile's log (compile_journal writes them there)."""
    log = os.path.splitext(pdf_path)[0] + ".log"
    try:
        with open(log, encoding="utf-8", errors="replace") as fh:
            # (TeX wraps a log's long lines at 79 characters: joined again)
            m = re.search(r"PROSE-DISPLAY ((?:[^;]*;){3}[^;\n]*pt(?: (?:plus|minus) [-\d.]+(?:pt|fil+))*)", fh.read().replace("\n", ""))
    except OSError:
        return None
    if not m:
        return None
    vals = [float(re.match(r"\s*(-?[\d.]+)pt", v).group(1)) for v in m.group(1).split(";")[:4]]
    pt = lambda v: round(v * 72 / 72.27, 1)   # noqa: E731 (TeX points to PostScript points)
    return {"above_pt": pt(vals[0]), "below_pt": pt(vals[1]), "above_short_pt": pt(vals[2]), "below_short_pt": pt(vals[3])}


def display_space(all_lines, skips: dict | None, column, leading: float, body_size: float) -> dict | None:
    """The class's display skips (display_skips) and the space it actually prints above and below
    the sample's equation, beyond the text's own leading (printed_above_pt, printed_below_pt): pandoc
    sets an equation as a paragraph of its own, so LaTeX takes its short skips after an empty line;
    the printed space is what Word copies."""
    # (the equation's line: its text, or, where its letters are maths symbols the PDF doesn't spell
    # out, its number "(1)" or "[1]" on the same line)
    eq = next((i for i, (p, ln) in enumerate(all_lines) if _norm(text_of(ln)).startswith("ltl0") or "ltl0e" in _norm(text_of(ln))), None)
    if eq is None:
        eq = next((i for i, (p, ln) in enumerate(all_lines) if re.fullmatch(r"[(\[]1[)\]]", text_of(ln).strip())), None)
    if eq is None:
        return skips
    p, ln = all_lines[eq]
    col = column(ln[0].x0, p)
    near = [(q, other) for q, other in all_lines if q == p and other is not ln and len(other) > 3 and column(other[0].x0, p) == col
            and abs((font_of(other).get("size") or 0) - body_size) < 0.3]
    above = [o for _, o in near if o[0].oy < ln[0].oy - 2]
    below = [o for _, o in near if o[0].oy > ln[0].oy + 2]
    out = dict(skips or {})
    if above:
        out["printed_above_pt"] = round(max(0.0, ln[0].oy - max(o[0].oy for o in above) - leading), 1)
    if below:
        out["printed_below_pt"] = round(max(0.0, min(o[0].oy for o in below) - ln[0].oy - leading), 1)
    return out or None


def _overlaps_body(text: str) -> bool:
    """A line of the sample's body text (its words, wherever the line breaks)."""
    t = _norm(text)
    return len(t) > 25 and t[5:25] in _norm(BODY * 3)


# ---------------------------------------------------------------------------------------------
# The Word font for each PDF font: by name where it's a well-known face Word has (Times, Helvetica,
# Courier), else (Computer Modern, Minion, …) the Word font closest to it in width, measured on the
# sample's body text, among Word's fonts of its kind (serif or sans serif)

KNOWN = [(r"times|nimbusrom|termes|txr|ptmr|utm|newtx", "Times New Roman"),
         (r"helvetica|nimbussan|heros|arial|phvr|uhvr", "Arial"),
         (r"courier|cmtt|lmmono|nimbusmon|cour", "Courier New"),
         (r"georgia", "Georgia"), (r"calibri", "Calibri"), (r"cambria", "Cambria")]
SANS = r"sans|helvet|arial|myriad|frutiger|univers|gill|optima|lato|roboto|cmss|lmsans|heros|calibri"
WORD_FONTS = {   # (Word's fonts, in Word on a Mac and on Windows: their regular files)
    "serif": {"Times New Roman": "times.ttf", "Cambria": "Cambria.ttc", "Georgia": "Georgia.ttf",
              "Century Schoolbook": "Century Schoolbook.ttf", "Book Antiqua": "Book Antiqua.ttf", "Constantia": "Constan.ttf"},
    "sans": {"Arial": "arial.ttf", "Calibri": "Calibri.ttf", "Verdana": "Verdana.ttf", "Tahoma": "tahoma.ttf", "Corbel": "Corbel.ttf"},
}
FONT_DIRS = ["/Applications/Microsoft Word.app/Contents/Resources/DFonts", "/System/Library/Fonts/Supplemental", "/Library/Fonts"]


def _font_file(name: str) -> str | None:
    for d in FONT_DIRS:
        p = os.path.join(d, name)
        if os.path.exists(p):
            return p
    return None


def word_font(pdf_font: str, widths: list[tuple[str, float]] | None = None) -> tuple[str, str]:
    """(the Word font for a PDF's font, how it was chosen: "name" or "width")."""
    name = re.sub(r"[^a-z]", "", pdf_font.lower())
    for pattern, word in KNOWN:
        if re.search(pattern, name):
            return word, "name"
    kind = "sans" if re.search(SANS, name) else "serif"
    default = "Arial" if kind == "sans" else "Times New Roman"
    if not widths or len(widths) < 40:
        return default, "default"
    from PIL import ImageFont
    best, best_d = default, None
    want = sum(w for _, w in widths)
    for word, fname in WORD_FONTS[kind].items():
        path = _font_file(fname)
        if not path:
            continue
        f = ImageFont.truetype(path, 1000)
        got = sum(f.getlength(ch) / 1000 for ch, _ in widths)
        d = abs(got - want) / want
        if best_d is None or d < best_d:
            best, best_d = word, d
    return best, "width"


# ---------------------------------------------------------------------------------------------
# Hand corrections: where measuring couldn't tell, said by looking at the PDF (see the module's
# docstring). Each journal's corrections, merged over what was measured; their keys are listed in
# the entry's "hand".
HAND: dict[str, dict] = {
    # PNAS prints the affiliations in a box at the foot of the first page's left column; in Word they
    # go under the authors, so not indented as that box is
    "pnas": {"styles": {"affiliation": {"indent_mm": {"left": 0.0, "right": 0.0}, "align": "left"}}},
    # Wiley's class sets the reference list justified (NJDnatbib's thebibliography; nothing makes it
    # ragged), as measured until 17 Nov 2026, when Wiley's uncorrected Chicago style printed the
    # sample's reference longer; set right (prose's correction to wileyNJD-Chicago.bst, or Wiley's
    # Harvard style) it takes two lines, too few to show it, and measuring says "left"
    "plant_journal": {"styles": {"references": {"align": "both"}}},
    "new_phytologist": {"styles": {"references": {"align": "both"}}},
}


def _merge(a: dict, b: dict) -> dict:
    out = dict(a)
    for k, v in b.items():
        out[k] = _merge(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


def _paths(d: dict, prefix: str = "") -> list[str]:
    out = []
    for k, v in d.items():
        out += _paths(v, f"{prefix}{k}.") if isinstance(v, dict) else [f"{prefix}{k}"]
    return out


def _running_parts(running: dict | None) -> list[dict]:
    return [part for lines in (running or {}).values() for ln in lines for part in ln["parts"]]


def _submission_extras(sub: dict) -> dict:
    """What the review copy prints its own way: its running heads (or none) and its run-in heading levels."""
    return {"running": sub.get("running"), "run_in": [k for k in ("h1", "h2", "h3") if (sub["styles"].get(k) or {}).get("run_in")],
            "table": {k: v for k, v in (sub.get("table") or {}).items() if k in ("row_pt", "gaps_pt")} or None,
            "display": sub.get("display")}


def entry_for(key: str, measured: dict, submission: dict | None) -> dict:
    """A journal's layouts.json entry from what was measured (and its submission copy's columns,
    spacing and line numbers)."""
    from prose import templatefiles
    spec = templatefiles.spec_of(key)
    widths = measured.pop("_widths", {})
    fonts = {}
    for f in measured["pdf_fonts"]:
        # (a bold or italic face takes the Word font its regular face gets)
        regular = next((r for r in widths if re.sub(r"(?i)bold|italic|ital|-?bx|-?ti", "", f)[:6] == r[:6]), f)
        word, how = word_font(regular, widths.get(regular))
        fonts[f] = word
        if how == "width":
            fonts.setdefault("_chosen_by_width", []).append(f)
    runs = [r for part in _running_parts(measured.get("running")) for r in part["runs"]]
    if submission:
        runs += [r for part in _running_parts(submission.get("running")) for r in part["runs"]]
    for st in [measured["body"], *measured["styles"].values(), *runs, *([measured["table"]] if measured.get("table") else [])]:
        st.pop("_line", None)
        if st.get("pdf_font"):
            st["font"] = fonts.get(st["pdf_font"]) or word_font(st["pdf_font"])[0]
    e = {"measured_from": f"{(spec.get('note') or key)}; prose's sample manuscript compiled by Tectonic, "
                          f"{datetime.date.today().isoformat()} (tools/measure_journal_layout.py)",
         **{k: v for k, v in measured.items() if k not in ("figures_printed", "pdf_fonts", "pages")},
         "fonts": fonts}
    if submission:
        e["submission"] = {"columns": submission["columns"], "line_numbers": submission["line_numbers"],
                           "line_pt": submission["body"]["line_pt"], **_submission_extras(submission)}
    # (space above a part that measuring can't have meant: the part printed away from what's above it,
    # PNAS's affiliations at the foot of the first page, a heading under a figure at a page's top; set
    # to the usual space for its kind, and listed as corrected by hand)
    fixed = {}
    for name, st in e["styles"].items():
        size = float(st.get("size") or 10)
        limit = 72.0 if name == "title" else max(3 * size + 12, 40.0)
        if float(st.get("before_pt") or 0) > limit:
            usual = {"h1": size, "h2": 0.9 * size, "h3": 0.8 * size, "abstract_title": size, "caption": 6.0, "table_caption": 6.0,
                     "title": 24.0}.get(name, 3.0)
            fixed.setdefault("styles", {})[name] = {"before_pt": round(usual, 1)}
    hand = _merge(fixed, HAND.get(key, {}))
    if hand:
        e = _merge(e, hand)
        e["hand"] = _paths(hand)
    return e


def _own(argv: list[str]) -> int:
    """python -m prose.layoutmeasure --own ID: a journal of your own measured (journalcreate.measure_own),
    in a process of its own; the steps, then "RESULT <json>", on standard output."""
    from prose import journalcreate
    try:
        got = journalcreate.measure_own(argv[argv.index("--own") + 1], say=lambda line: print(line, flush=True))
    except Exception as exc:   # noqa: BLE001 (said to the app, which shows it)
        print(f"ERROR {str(exc).splitlines()[0] if str(exc) else exc.__class__.__name__}", flush=True)
        return 1
    print("RESULT " + json.dumps(got), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(_own(sys.argv[1:]))
