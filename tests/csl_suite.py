"""The CSL processor test suite (about 860 fixtures, each a style, some references, the citations or
reference list to make with them, and the text a CSL processor should print) run through pandoc's
citeproc, the formatter prose ships. The suite is the copy pandoc's citeproc library keeps, at the
version pandoc 3.14 was built with (tools/fetch_csl_suite.py), with that library's own list of the
fixtures it is known to fail and the ones it tests in a corrected copy of its own.

Two ways of running a fixture:
- plain: as pandoc reads it from a document: each citation (a "cluster") a pandoc citation, in a
  footnote for a note style (as the fixture numbers them, or one each), its references the
  bibliography (CSL JSON), its style the CSL file; pandoc writes HTML, which is put in the suite's
  own form (suite_form) and compared with the fixture's RESULT.
- pipeline: the same, as prose formats a document: the references first made into what the style
  reads (refprep.for_style, with a neutral style id: no style's own abbreviation form), the style
  through prose's patches and prose's citation filters round citeproc (pandoc_io.citation_args).
  Where its output differs from plain's, prose's own handling changed what prints.

Each fixture is "pass", "fail" or "skip": not applicable, what pandoc's route has no way to say (a
processor's state between calls, a reference list filtered by field, RTF, a citation's author alone,
two citations in one footnote of a note style: not_applicable says which).
tests/data/csl_suite_baseline.json pins each fixture's result by name, with the cause of each fail
(cause: citeproc's own known failure, a fixture citeproc corrects, or pandoc's route), and the
fixtures whose pipeline output differs from plain's, each with the reason (reason);
tests/test_csl_suite.py fails when a run differs. The fixtures name real people and works:
none is copied into this tree (the baseline holds names and results only); they are read from the
cache tools/fetch_csl_suite.py fills.

    python tests/csl_suite.py               run it, and print what differs from the baseline
    python tests/csl_suite.py --write       write the baseline from this run
    python tests/csl_suite.py --show NAME   one fixture's expected and printed text, both ways (to
                                            the terminal only)
"""
from __future__ import annotations

import concurrent.futures
import html
import importlib.util
import json
import os
import re
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)
BASELINE = os.path.join(HERE, "data", "csl_suite_baseline.json")
MADE_UP = os.path.join(HERE, "data", "csl_suite")   # (hand-written fixtures: made-up people and works)


def fetcher():
    spec = importlib.util.spec_from_file_location("fetch_csl_suite", os.path.join(ROOT, "tools", "fetch_csl_suite.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# Reading a fixture ---------------------------------------------------------------------------------

JSON_SECTIONS = {"input", "citation-items", "citations", "abbreviations", "bibentries", "bibsection", "options"}


def sections(text: str) -> dict:
    """{section name, lower case: its text} (">>===== NAME =====>>" … "<<===== NAME =====<<"; text
    between sections is ignored)."""
    text = text.lstrip("\ufeff").replace("\r\n", "\n")
    out, name, buf = {}, None, []
    for line in text.split("\n"):
        if name is None:
            if line.startswith(">>=="):
                name, buf = "".join(c for c in line if c.isalpha() or c == "-").lower(), []
        elif line.startswith("<<=="):
            out[name], name = "\n".join(buf), None
        else:
            buf.append(line)
    return out


def load(path: str) -> dict:
    with open(path, encoding="utf-8") as fh:
        return parse(fh.read(), os.path.splitext(os.path.basename(path))[0])


def parse(text: str, name: str = "") -> dict:
    secs = sections(text)
    fx = {"name": name, "mode": secs.get("mode", "").strip(), "result": secs.get("result", ""), "csl": secs.get("csl", "")}
    for key in JSON_SECTIONS & set(secs):
        try:
            fx[key] = json.loads(secs[key])
        except ValueError as e:
            fx.setdefault("broken", f"its {key.upper()} isn't JSON ({e})")
    fx.setdefault("input", [])
    if isinstance(fx["input"], list):   # (a reference with no id: one of its own, as a processor gives it)
        fx["input"] = [{**r, "id": f"csl-suite-item-{i}"} if isinstance(r, dict) and r.get("id") in (None, "") else r
                       for i, r in enumerate(fx["input"])]
    return fx


def note_style(csl: str) -> bool:
    m = re.search(r"<style\b[^>]*\bclass=\"([^\"]+)\"", csl)
    return bool(m) and m.group(1) == "note"


def clusters(fx: dict) -> list[dict]:
    """The fixture's citations, in order: [{"items": [cite items], "note": its footnote's number or
    None, "properties": {…}}]. CITATIONS (a later one with the same id replaces an earlier one, as
    pandoc's citeproc reads the suite), else CITATION-ITEMS, else every reference: one citation of
    them all for a citation, one each for a reference list."""
    if fx.get("citations") is not None:
        cits = [c[0] if isinstance(c, list) else c for c in fx["citations"]]
        out = []
        for i, c in enumerate(cits):
            cid = c.get("citationID")
            if cid is not None and any(d.get("citationID") == cid for d in cits[i + 1:]):
                continue
            props = c.get("properties") or {}
            out.append({"items": c.get("citationItems") or [], "note": props.get("noteIndex"), "properties": props})
        return out
    if fx.get("citation-items") is not None:
        return [{"items": items, "note": None, "properties": {}} for items in fx["citation-items"]]
    ids = list(dict.fromkeys(str(r.get("id")) for r in fx["input"] if isinstance(r, dict)))
    if fx["mode"] == "citation":
        return [{"items": [{"id": i} for i in ids], "note": None, "properties": {}}]
    return [{"items": [{"id": i}], "note": None, "properties": {}} for i in ids]


ITEM_KEYS = {"id", "locator", "label", "prefix", "suffix", "suppress-author"}
# A locator's label as words pandoc reads before a locator (its locale's terms: these are en-US's)
LABEL_WORDS = {"article-locator": "article", "elocation": "location", "issue": "number", "sub-verbo": "sub verbo",
               "title-locator": "title"}
# … and as a person types it after a citation in prose (prose's citation filter prints that as typed)
LABEL_TYPED = {"page": "p.", "chapter": "chap.", "figure": "fig.", "section": "sec.", "volume": "vol.", "paragraph": "para.",
               "line": "l.", "note": "n.", "verse": "v.", "book": "bk.", "column": "col.", "folio": "fol.", "issue": "no.",
               "opus": "op.", "part": "pt.", "sub-verbo": "s.v."}


def not_applicable(fx: dict) -> str | None:
    """Why pandoc's route can't run the fixture as the suite means it, or None."""
    if fx.get("broken"):
        return f"the fixture can't be read: {fx['broken']}"
    if fx["mode"] not in ("citation", "bibliography"):
        return f"mode {fx['mode']!r}: pandoc writes a citation or a reference list, not RTF or a list's layout settings"
    if "bibentries" in fx:
        return "BIBENTRIES: a processor's references changed between calls; pandoc formats a document once"
    if "bibsection" in fx:
        return "BIBSECTION: a reference list filtered by field; pandoc prints one list of everything cited"
    if fx.get("options"):
        return "OPTIONS: processor options pandoc doesn't take"
    if not fx["input"]:
        return "no references"
    note = note_style(fx["csl"])
    last = 0
    for c in clusters(fx):
        extra = sorted(k for k in c["properties"] if k != "noteIndex" and c["properties"][k] not in (None, False, "", [], {}))
        if extra:
            return f"citation properties pandoc's citations don't have: {', '.join(extra)}"
        for item in c["items"]:
            more = sorted(k for k in item if k not in ITEM_KEYS and item[k] not in (None, False, "", [], {}))
            if more:
                if "author-only" in more:
                    return "author-only: pandoc's author-in-text form prints the rest of the citation after the names"
                return f"cite fields pandoc's citations don't have: {', '.join(more)}"
        n = c["note"]
        if n is not None:
            if note and not n:
                return "a citation outside the footnotes of a note style: pandoc puts each one in a footnote"
            if n and n < last:
                return "citations out of footnote order"
            if note and n and n == last:
                return ("two citations in one footnote of a note style: pandoc gives each citation in the text a footnote "
                        "of its own, and puts one already in a footnote in brackets")
            last = n or last
    return None


# The document pandoc reads ----------------------------------------------------------------------------

def _words(text: str) -> list:
    """Text as pandoc's words and spaces (spaces at the ends kept)."""
    return [{"t": "Space"} if part.isspace() else {"t": "Str", "c": part} for part in re.split(r"(\s+)", text) if part]


def _typed(text: str) -> list:
    """Typed text as pandoc reads it (its smart quotes): "…" a quotation, an apostrophe ’."""
    out: list = []
    for k, part in enumerate(re.split(r'"([^"]*)"', text)):
        part = re.sub(r"(?<=\w)'|'(?=\w)", "’", part) if k % 2 == 0 else part
        out += [{"t": "Quoted", "c": [{"t": "DoubleQuote"}, _words(part)]}] if k % 2 else _words(part)
    return out


_AFFIX_TAG = re.compile(r"<(/?)(i|b|sc|sup|sub|span)\b([^>]*)>")


def affix(text) -> list:
    """A cite's prefix or suffix as pandoc inlines: the markup CSL allows in it (<i>, <b>, <sc>, <sup>,
    <sub>, <span class="nocase">, <span style="font-variant:small-caps;">) as pandoc's, and its text as
    pandoc reads typed text (_typed)."""
    text = "" if text is None else str(text)
    stack: list = [("", [])]
    pos = 0
    for m in _AFFIX_TAG.finditer(text):
        stack[-1][1].extend(_typed(html.unescape(text[pos:m.start()])))
        pos = m.end()
        closing, tag, attrs = m.group(1), m.group(2), m.group(3)
        if not closing:
            kind = {"i": "Emph", "b": "Strong", "sc": "SmallCaps", "sup": "Superscript", "sub": "Subscript"}.get(tag)
            if tag == "span":
                kind = "SmallCaps" if "small-caps" in attrs else "nocase"
            stack.append((kind, []))
        elif len(stack) > 1:
            kind, inner = stack.pop()
            stack[-1][1].append({"t": "Span", "c": [["", ["nocase"], []], inner]} if kind == "nocase" else {"t": kind, "c": inner})
    stack[-1][1].extend(_typed(html.unescape(text[pos:])))
    while len(stack) > 1:
        kind, inner = stack.pop()
        stack[-1][1].extend(inner)
    return stack[0][1]


def english(csl: str) -> bool:
    """Whether a style's locale is English (its default-locale, or none: en-US)."""
    m = re.search(r"<style\b[^>]*\bdefault-locale=\"([^\"]+)\"", csl)
    return not m or m.group(1).lower().startswith("en")


def citation(item: dict, typed: bool = False, english: bool = True) -> dict:
    """One cite as a pandoc citation: its locator (in braces, after its label's words, as pandoc reads
    one: English words, which pandoc reads in an English style; in another a page's bare number, which
    pandoc reads as a page; typed: as a person types it in prose, "p. 23") then its suffix."""
    suffix = []
    if item.get("locator") not in (None, ""):
        label = item.get("label") or "page"
        if typed:
            words = f"{LABEL_TYPED.get(label) or LABEL_WORDS.get(label, label)} {item['locator']}"
        elif label == "page" and not english:
            words = str(item["locator"])
        else:
            words = "{" + LABEL_WORDS.get(label, label) + " " + str(item["locator"]) + "}"
        suffix = [{"t": "Str", "c": ","}, {"t": "Space"}] + _words(words)
    suffix += affix(item.get("suffix"))
    return {"citationId": str(item.get("id")), "citationPrefix": affix(item.get("prefix")), "citationSuffix": suffix,
            "citationMode": {"t": "SuppressAuthor" if item.get("suppress-author") else "NormalCitation"},
            "citationNoteNum": 0, "citationHash": 0}


def document(fx: dict, typed: bool = False) -> tuple[dict, int]:
    """The pandoc document (JSON) for the fixture, and how many citations it has: each one in a Span
    of its own (id csl-suite-N) in the text; pandoc gives each a footnote of its own for a note style,
    and an author-date or numbered style's citation the fixture puts in a footnote is written in one
    (several in the same footnote together). Footnotes are numbered as the fixture numbers them: an
    empty one fills each gap. The reference list last. typed: locators as typed (citation)."""
    cs = clusters(fx)
    note = note_style(fx["csl"])
    blocks: list = []
    footnotes = 0
    group: list | None = None
    group_note = None

    def fill(upto):
        nonlocal footnotes
        while footnotes < upto:
            footnotes += 1
            blocks.append({"t": "Para", "c": [{"t": "Note", "c": [{"t": "Para", "c": [{"t": "Str", "c": "-"}]}]}]})
    for k, c in enumerate(cs):
        cite = {"t": "Cite", "c": [[citation(i, typed, english(fx["csl"])) for i in c["items"]], [{"t": "Str", "c": "[@cite]"}]]}
        span = {"t": "Span", "c": [[f"csl-suite-{k}", [], []], [cite]]}
        n = c["note"]
        if note:
            fill((n or footnotes + 1) - 1)
            footnotes += 1   # (pandoc's, round the citation)
            blocks.append({"t": "Para", "c": [span]})
            continue
        if not n:
            blocks.append({"t": "Para", "c": [span]})
            group = None
            continue
        if group is not None and n == group_note:
            group.extend([{"t": "Space"}, span])
            continue
        fill(n - 1)
        footnotes += 1
        group, group_note = [span], n
        blocks.append({"t": "Para", "c": [{"t": "Note", "c": [{"t": "Para", "c": group}]}]})
    meta = {}
    if fx["mode"] == "citation":
        meta["suppress-bibliography"] = {"t": "MetaBool", "c": True}
    else:
        blocks.append({"t": "Div", "c": [["refs", [], []], []]})
    return {"pandoc-api-version": [1, 23, 1], "meta": meta, "blocks": blocks}, len(cs)


# pandoc's HTML in the suite's form -----------------------------------------------------------------------

_TOKEN = re.compile(r"<[^>]*>|[^<]+")


def _text(s: str) -> str:
    """Text as the suite writes it: &, < and > as character references, everything else as itself."""
    return html.unescape(s).replace("&", "&#38;").replace("<", "&#60;").replace(">", "&#62;")


def suite_form(fragment: str) -> str:
    """pandoc's HTML for a citation or a reference as the CSL processor suite writes it (citeproc-js's
    form): <i>, <b>, small caps and underline as styled spans; an italic inside an italic upright
    (pandoc nests <em>; its other writers, Typst, Word and LaTeX, all print the inner one upright);
    pandoc's "nodecoration" (a title's <span class="nodecor">) as the normal style of each decoration
    round it; links and pandoc's own wrappers (citation spans, nocase) left out."""
    out = []
    stack: list = []   # (closing tag to write, the decorations inside: {"i", "b", "sc"})
    NORMAL = {"i": "font-style:normal;", "b": "font-weight:normal;", "sc": "font-variant:normal;"}

    def on() -> frozenset:
        return stack[-1][1] if stack else frozenset()
    for tok in _TOKEN.findall(fragment):
        if not tok.startswith("<"):
            out.append(_text(tok))
            continue
        m = re.match(r"<(/?)([a-zA-Z0-9]+)\b(.*?)/?>$", tok, re.S)
        if not m:
            out.append(_text(tok))
            continue
        closing, tag, attrs = m.group(1), m.group(2).lower(), m.group(3)
        if tag in ("br", "hr", "wbr"):
            continue
        if closing:
            if stack:
                out.append(stack.pop()[0])
            continue
        cls = (re.search(r'class="([^"]*)"', attrs) or [None, ""])[1].split()
        style = (re.search(r'style="([^"]*)"', attrs) or [None, ""])[1].replace(" ", "")
        now = on()
        if tag in ("em", "i"):
            if "i" in now:
                out.append('<span style="font-style:normal;">')
                stack.append(("</span>", now - {"i"}))
            else:
                out.append("<i>")
                stack.append(("</i>", now | {"i"}))
        elif tag in ("strong", "b"):
            out.append("<b>")
            stack.append(("</b>", now | {"b"}))
        elif tag == "u":
            out.append('<span style="text-decoration:underline;">')
            stack.append(("</span>", now))
        elif tag in ("sup", "sub"):
            out.append(f"<{tag}>")
            stack.append((f"</{tag}>", now))
        elif tag == "span" and "nodecoration" in cls:
            normal = "".join(NORMAL[d] for d in ("i", "b", "sc") if d in now)
            out.append(f'<span style="{normal}">' if normal else "")
            stack.append(("</span>" if normal else "", frozenset()))
        elif tag == "a" or (tag == "span" and (not attrs.strip() or "citation" in cls or "nocase" in cls
                                               or re.search(r'id="csl-suite-', attrs))):
            stack.append(("", now))
        elif tag == "span" and "smallcaps" in cls:
            out.append('<span style="font-variant:small-caps;">')
            stack.append(("</span>", now | {"sc"}))
        elif tag == "span" and style:
            out.append(f'<span style="{style}">')
            for d, normal in NORMAL.items():
                if normal in style:
                    now = now - {d}
            stack.append(("</span>", now))
        elif tag == "div":
            out.append(f'<div class="{" ".join(cls)}">' if cls else "<div>")
            stack.append(("</div>", now))
        else:
            out.append(f"<{tag}{attrs.rstrip()}>")
            stack.append((f"</{tag}>", now))
    return "".join(out)


def canonical(s: str) -> str:
    """For comparing: text as the suite writes it, no space next to a <div> (the reference list's
    layout), the ends trimmed."""
    s = "".join(tok if tok.startswith("<") else _text(tok) for tok in _TOKEN.findall(s))
    return re.sub(r"\s*(</?div\b[^>]*>)\s*", r"\1", s).strip()


def _inner(html_text: str, start: int, tag: str) -> tuple[str, int]:
    """The HTML inside the element whose opening tag ends at start, and where its closing tag ends."""
    depth, pos = 1, start
    pat = re.compile(rf"<(/?){tag}\b[^>]*>")
    for m in pat.finditer(html_text, start):
        depth += -1 if m.group(1) else 1
        if depth == 0:
            return html_text[start:m.start()], m.end()
        pos = m.end()
    return html_text[start:], len(html_text)


NO_FORM = "[CSL STYLE ERROR: reference with no printed form.]"   # (the suite's text for nothing printed)


def citations_printed(out: str, n: int) -> list[str]:
    """Each citation's text: its Span's, or the footnote's pandoc made of it (a note style)."""
    got = []
    for k in range(n):
        m = re.search(rf'<span id="csl-suite-{k}"[^>]*>', out)
        if not m:
            got.append("")
            continue
        inner = _inner(out, m.end(), "span")[0]
        ref = re.fullmatch(r'\s*(?:<span class="citation"[^>]*>)?\s*<a href="#(fn\d+)" class="footnote-ref"[^>]*><sup>\d+</sup></a>\s*(?:</span>)?\s*', inner)
        li = ref and re.search(rf'<li id="{ref.group(1)}"[^>]*>', out)
        if li:
            inner = _inner(out, li.end(), "li")[0]
            inner = re.sub(r'<a href="#fnref\d+" class="footnote-back"[^>]*>.*?</a>', "", inner, flags=re.S).strip()
            inner = re.sub(r"^<p>(.*)</p>$", r"\1", inner, flags=re.S)
        got.append(suite_form(inner).strip() or NO_FORM)
    return got


def entries_printed(out: str) -> list[str]:
    m = re.search(r'<div id="refs"[^>]*>', out)
    if not m:
        return []
    refs = _inner(out, m.end(), "div")[0]
    got = []
    for e in re.finditer(r'<div id="ref-[^"]*" class="csl-entry"[^>]*>', refs):
        got.append(suite_form(_inner(refs, e.end(), "div")[0]).strip() or NO_FORM)
    return got


def entries_expected(result: str) -> list[str] | None:
    m = re.search(r'<div class="csl-bib-body">', result)
    if not m:
        return None
    body = _inner(result, m.end(), "div")[0]
    return [_inner(body, e.end(), "div")[0].strip() for e in re.finditer(r'<div class="csl-entry">', body)]


def as_list(entries: list[str]) -> str:
    """A reference list in the suite's layout."""
    return "\n".join(['<div class="csl-bib-body">'] + [f'  <div class="csl-entry">{e}</div>' for e in entries] + ["</div>"])


_MARK = re.compile(r"^(?:>>|\.\.)\[\d+\]\s?")


# Running ------------------------------------------------------------------------------------------------

def _pandoc(fx: dict, doc: dict, pipeline: bool) -> str:
    """pandoc's HTML for a fixture's document: plain citeproc, or prose's pipeline (refprep.for_style
    with a neutral style id, then pandoc_io.citation_args: the citation filters either side)."""
    from prose import pandoc_io, refprep
    with tempfile.TemporaryDirectory(prefix="prose-csl-suite-") as tmp:
        refs, style = os.path.join(tmp, "refs.json"), os.path.join(tmp, "style.csl")
        items = refprep.for_style(fx["input"], None, None) if pipeline else fx["input"]
        with open(refs, "w", encoding="utf-8") as fh:
            json.dump(items, fh)
        with open(style, "w", encoding="utf-8") as fh:
            fh.write(fx["csl"])
        extra = []
        if fx.get("abbreviations"):
            abbr = os.path.join(tmp, "abbreviations.json")
            with open(abbr, "w", encoding="utf-8") as fh:
                json.dump(fx["abbreviations"], fh)
            extra = ["-M", f"citation-abbreviations={abbr}"]
        # (--wrap=preserve: a line break citeproc gives, a newline in a style's delimiter, written as one)
        args = ["-f", "json", "-t", "html", "--wrap=preserve"]
        args += pandoc_io.citation_args(refs, style) if pipeline else ["--citeproc", f"--bibliography={refs}", f"--csl={style}"]
        return pandoc_io.run(args + extra, json.dumps(doc)).decode("utf-8")


def run(fx: dict, pipeline: bool = False) -> dict:
    """{"status": "pass" | "fail" | "skip", "reason", "expected", "printed", "output"} for one fixture
    (output: pandoc's whole HTML)."""
    from prose import pandoc_io
    why = not_applicable(fx)
    if why:
        return {"status": "skip", "reason": why, "expected": fx["result"], "printed": "", "output": ""}
    doc, n = document(fx, typed=pipeline)
    try:
        out = _pandoc(fx, doc, pipeline)
    except pandoc_io.PandocError as e:
        return {"status": "fail", "reason": f"pandoc: {str(e).splitlines()[0][:200] if str(e) else 'failed'}",
                "expected": fx["result"], "printed": "", "output": ""}
    except Exception as e:   # noqa: BLE001 (a record prose's preparation can't read: a finding)
        if not pipeline:
            raise
        return {"status": "fail", "reason": f"refprep.for_style raised {type(e).__name__}: {e}", "expected": fx["result"],
                "printed": "", "output": ""}
    if fx["mode"] == "citation":
        lines = fx["result"].split("\n")
        if fx.get("citations") is not None:
            lines = [_MARK.sub("", line) for line in lines]
        expected, printed = "\n".join(lines), "\n".join(citations_printed(out, n))
        same = canonical(expected) == canonical(printed)
    else:
        want, got = entries_expected(fx["result"]), entries_printed(out)
        expected, printed = fx["result"], as_list(got)
        same = canonical(expected) == canonical(printed) if want is None else \
            [canonical(e) for e in want] == [canonical(g) for g in got]
    return {"status": "pass" if same else "fail", "reason": "", "expected": expected, "printed": printed, "output": out}


def pipeline_output_anyway(fx: dict) -> str | None:
    """The pipeline's whole output for a fixture run() skips, its document built as far as the adapter
    can (what it can't express left out): for the stand-in guard; None where nothing can be built (no
    references, a section that isn't JSON)."""
    if fx.get("broken") or not fx.get("input"):
        return None
    try:
        doc, _ = document(fx, typed=True)
        return _pandoc(fx, doc, True)
    except Exception:   # noqa: BLE001 (a fixture the adapter can't build at all)
        return None


STAND_INS = ("PROSECITE", "prose-cf")   # (citeforms.lua's stand-ins and classes: never printed)


def run_all(paths: list[str], workers: int | None = None) -> dict:
    """{fixture name: {"plain": run's result, "pipeline": run's result}}, the fixtures in parallel."""
    def both(path):
        fx = load(path)
        return fx["name"], {"plain": run(fx), "pipeline": run(fx, pipeline=True)}
    workers = workers or min(16, (os.cpu_count() or 2))
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        return dict(sorted(pool.map(both, paths)))


def pipeline_differs(r: dict) -> bool:
    return r["pipeline"]["status"] != r["plain"]["status"] or r["pipeline"]["printed"] != r["plain"]["printed"]


# Why a fixture fails, why prose's pipeline differs ----------------------------------------------------

def _same(fx: dict, a: str, b: str) -> bool:
    if fx["mode"] == "bibliography":
        ea, eb = entries_expected(a), entries_expected(b)
        if ea is not None and eb is not None:
            return [canonical(x) for x in ea] == [canonical(x) for x in eb]
    return canonical(a) == canonical(b)


def _first_letter_only(a: str, b: str) -> bool:
    """a and b differ only in the case of each line's first letter."""
    la, lb = canonical(a).split("\n"), canonical(b).split("\n")

    def low(line):
        m = re.search(r"[^\W\d_]", line)
        return line[:m.start()] + line[m.start()].lower() + line[m.end():] if m else line
    return len(la) == len(lb) and la != lb and [low(x) for x in la] == [low(x) for x in lb]


_SUPERSCRIPT_LETTERS = re.compile(r"[ªºᵃ-ᵿʰ-ʸⁱⁿ]")


def cause(fx: dict, r: dict, known: dict, corrected: set) -> str:
    """Why a fixture fails plain: citeproc's own known failure (pandoc's citeproc library lists it), a
    fixture citeproc's authors test in a corrected copy of their own, or pandoc's route."""
    name = fx["name"]
    if name in known:
        if _same(fx, known[name], r["printed"]):
            return "citeproc: a known failure of pandoc's citeproc library (it prints the same)"
        return "citeproc: a known failure of pandoc's citeproc library (pandoc's route prints something else again)"
    if name in corrected:
        return "citeproc: its authors test a corrected copy of this fixture (they read its RESULT as wrong)"
    if r["reason"].startswith("pandoc:"):
        return "pandoc: an error"
    if _first_letter_only(r["expected"], r["printed"]):
        return "pandoc: a citation that starts a footnote begins with a capital (a note style)"
    if _SUPERSCRIPT_LETTERS.search(r["printed"]) and "<sup>" in r["expected"]:
        return "pandoc: superscript letters printed as Unicode superscript characters"
    return "pandoc's route (python tests/csl_suite.py --show NAME)"


def reason(fx: dict) -> str:
    """Why a fixture prints differently through prose's pipeline: what refprep changed in its records
    (field names only), else prose's citation filter (citeforms.lua)."""
    from prose import refprep
    try:
        after = refprep.for_style(fx["input"], None, None)
    except Exception as e:   # noqa: BLE001
        return f"refprep.for_style raised {type(e).__name__}"
    fields = sorted({k for a, b in zip(fx["input"], after) if isinstance(a, dict) and isinstance(b, dict)
                     for k in set(a) | set(b) if a.get(k) != b.get(k)})
    names = {"author", "editor", "translator", "container-author", "collection-editor", "composer", "director",
             "interviewer", "illustrator", "original-author", "recipient", "reviewed-author", "editorial-director"}
    out = []
    if "page" in fields:
        out.append("refprep: a page value it reads as an identifier, not a range (an abbreviated range with letters in "
                   "front, \"N110-N5\"), printed as stored, its hyphen kept")
    if "DOI" in fields:
        out.append("refprep: a DOI stored as an address reaches the style bare, so it prints once (the fixture expects it twice)")
    if names & set(fields):
        out.append("refprep: a name list as citeproc can read it (a number in a name's text part as its text, a part that "
                   "is neither text, a number nor true/false left out, a list cut short ending in \"others\")")
    other = [f for f in fields if f not in names | {"page", "DOI"}]
    if other:
        out.append("refprep changes " + ", ".join(other))
    cites = [i for c in clusters(fx) for i in c["items"]]
    if any(i.get("locator") not in (None, "") for i in cites):
        out.append("citeforms.lua: the text after a citation prints as typed, so citeproc gets no locator (no label plurals, "
                   "page-range form, ibid-with-locator, collapsing across it, locator inside a number's bracket)")
    elif any(i.get("suffix") for i in cites):
        out.append("citeforms.lua: the text after a citation is held back from citeproc and printed as typed, so the "
                   "locale's punctuation in quote doesn't reach the quotes in it")
    elif any(i.get("prefix") for i in cites):
        out.append("citeforms.lua: a reference's own text before it, in a citation of several")
    return "; ".join(out) or "to be explained"


# The baseline ---------------------------------------------------------------------------------------------

def read_baseline(path: str = BASELINE) -> dict:
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def differences(results: dict, baseline: dict) -> dict:
    """What a run does that the baseline doesn't say: {"plain": [lines], "pipeline": [lines]} (fixture
    names and results only)."""
    plain_was = {n: (v["result"] if isinstance(v, dict) else v) for n, v in (baseline.get("plain") or {}).items()}
    out = {"plain": [], "pipeline": []}
    for name in sorted(set(plain_was) | set(results)):
        now = results.get(name, {}).get("plain", {}).get("status")
        if plain_was.get(name) != now:
            out["plain"].append(f"{name}: {plain_was.get(name) or 'not in the baseline'} -> {now or 'not in the suite'}")
    pipe_was = baseline.get("pipeline") or {}
    for name in sorted(set(pipe_was) | {n for n, r in results.items() if pipeline_differs(r)}):
        r = results.get(name)
        if r is None:
            out["pipeline"].append(f"{name}: in the baseline, not in the suite")
            continue
        was = pipe_was.get(name)
        if not pipeline_differs(r):
            out["pipeline"].append(f"{name}: the baseline lists a difference; it prints as plain now")
        elif was is None:
            out["pipeline"].append(f"{name}: prints differently through prose's pipeline ({r['plain']['status']} -> {r['pipeline']['status']}), not in the baseline")
        elif (was.get("plain"), was.get("pipeline")) != (r["plain"]["status"], r["pipeline"]["status"]):
            out["pipeline"].append(f"{name}: {was.get('plain')} -> {was.get('pipeline')} in the baseline, {r['plain']['status']} -> {r['pipeline']['status']} now")
    return out


def write_baseline(results: dict, fixtures: dict, fetch, pandoc: str, path: str = BASELINE) -> dict:
    """The baseline from a run: results {name: {"plain", "pipeline"}}, fixtures {name: fixture}."""
    known, corrected = fetch.known_failures(), set(fetch.overridden())
    plain = {}
    for name, r in results.items():
        p = r["plain"]
        if p["status"] == "fail":
            plain[name] = {"result": "fail", "cause": cause(fixtures[name], p, known, corrected)}
        elif p["status"] == "skip":
            plain[name] = {"result": "skip", "cause": p["reason"]}
        else:
            plain[name] = "pass"
    pin = fetch.PINS["suite"]
    data = {
        "about": "tests/csl_suite.py: each fixture of the CSL processor suite through pandoc's citeproc (plain), with the "
                 "cause of each fail or skip, and the fixtures whose output through prose's own pipeline (refprep.for_style, "
                 "the style patches, the citation filters) differs from plain, with the reason. Fixture names only.",
        "suite": {"repo": pin["repo"], "version": pin["version"], "commit": pin["commit"]},
        "pandoc": pandoc,
        "counts": {mode: {s: sum(1 for r in results.values() if r[mode]["status"] == s) for s in ("pass", "fail", "skip")}
                   for mode in ("plain", "pipeline")},
        "citeproc_known_failures": sorted(n for n in known if n in results),
        "citeproc_corrected": sorted(n for n in corrected if n in results),
        "plain": plain,
        "pipeline": {name: {"plain": r["plain"]["status"], "pipeline": r["pipeline"]["status"], "reason": reason(fixtures[name])}
                     for name, r in results.items() if pipeline_differs(r)},
    }
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=1, ensure_ascii=False)
        fh.write("\n")
    return data


def pandoc_version() -> str:
    from prose import pandoc_io
    return pandoc_io.run(["--version"]).decode("utf-8").split("\n")[0].split()[-1]


def main(argv=None) -> int:
    import argparse
    import time
    ap = argparse.ArgumentParser(description="the CSL processor suite through pandoc's citeproc")
    ap.add_argument("--write", action="store_true", help="write the baseline from this run")
    ap.add_argument("--show", metavar="NAME", help="print one fixture's expected and printed text")
    args = ap.parse_args(argv)
    fetch = fetcher()
    paths = fetch.suite_fixtures()
    if not paths:
        print("the suite isn't in the cache (python tools/fetch_csl_suite.py --suite)")
        return 1
    if args.show:
        hits = [p for p in paths if os.path.splitext(os.path.basename(p))[0] == args.show] or \
               [p for p in (os.path.join(MADE_UP, args.show + ".txt"),) if os.path.isfile(p)]
        if not hits:
            print(f"no fixture {args.show}")
            return 1
        fx = load(hits[0])
        for mode in ("plain", "pipeline"):
            r = run(fx, pipeline=mode == "pipeline")
            print(f"== {mode}: {r['status']} {r['reason']}\n-- expected\n{r['expected']}\n-- printed\n{r['printed']}\n")
        return 0
    t = time.time()
    results = run_all(paths)
    took = time.time() - t
    for mode in ("plain", "pipeline"):
        counts = {s: sum(1 for r in results.values() if r[mode]["status"] == s) for s in ("pass", "fail", "skip")}
        print(f"{mode}: {counts}")
    print(f"{len(paths)} fixtures in {took:.0f} s")
    if args.write:
        write_baseline(results, {load(p)["name"]: load(p) for p in paths}, fetch, pandoc_version())
        print(f"wrote {os.path.relpath(BASELINE, ROOT)}")
        return 0
    diff = differences(results, read_baseline())
    for mode, lines in diff.items():
        if lines:
            print(f"{mode}: {len(lines)} differ from the baseline\n  " + "\n  ".join(lines))
    return 1 if any(diff.values()) else 0


if __name__ == "__main__":
    sys.exit(main())
