"""pandoc, run for every conversion: Markdown (what a document keeps), Word, Typst and LaTeX.

The editor hands over its document as pandoc JSON (editor/src/pandoc.js); everything else is
pandoc with prose's filter (filters/prose.lua) and a template per journal (templates/).
"""
from __future__ import annotations

import html
import json
import re
import os
import shutil
import subprocess
import sys

from .tools import HIDDEN

HERE = os.path.dirname(os.path.abspath(__file__))
FILTER = os.path.join(HERE, "filters", "prose.lua")
AFTER_CITEPROC = os.path.join(HERE, "filters", "after_citeproc.lua")   # (a supplement exported alone)
CITEFORMS = os.path.join(HERE, "filters", "citeforms.lua")   # (a citation's form: just before citeproc or natbib)
LONGWORDS = os.path.join(HERE, "filters", "longwords.lua")   # (long words given places to break: last, after the references)
INDEX = os.path.join(HERE, "filters", "index.lua")   # (Insert ▸ Index Entry and Index: just before prose.lua)
TEMPLATES = os.path.join(HERE, "templates")


def pandoc_path() -> str:
    """The pandoc beside this Python (the conda environment's, wherever it keeps it on this system),
    else the one on PATH."""
    from .tools import tool
    return tool("pandoc") or "pandoc"


class PandocError(RuntimeError):
    pass


def run(args: list[str], data: str | bytes | None = None, cwd: str | None = None) -> bytes:
    """Run pandoc and return what it wrote; raise PandocError with its message if it failed."""
    if isinstance(data, str):
        data = data.encode("utf-8")
    # (--eol=lf: Windows' pandoc otherwise ends its lines CRLF, so the pages' Typst, the LaTeX and the
    # Markdown would differ from the Mac's and mix with prose's own LF lines)
    proc = subprocess.run([pandoc_path(), "--eol=lf", *args], input=data, capture_output=True, cwd=cwd, **HIDDEN)
    if proc.returncode != 0:
        raise PandocError(proc.stderr.decode("utf-8", "replace").strip() or f"pandoc exited with {proc.returncode}")
    return proc.stdout


def md_to_json(markdown: str) -> dict:
    return json.loads(run(["-f", "markdown", "-t", "json"], markdown))


def json_to_md(doc: dict) -> str:
    return run(["-f", "json", "-t", "markdown", "--wrap=none", "--standalone"], json.dumps(doc)).decode("utf-8")


def docx_to_json(path: str, media_dir: str) -> dict:
    """A Word file as pandoc JSON, keeping its comments and tracked changes; its pictures are
    written to media_dir. The authors and affiliations prose's own Word export prints under the
    title come back as Document Info's (front_matter_of), not as text."""
    import tempfile
    front, stripped = front_matter_of(path)
    # (the author details co-authors filled in, from a Word copy that asked them to: Document Info's, not text)
    rows, without = coauthor_table_of(stripped if stripped is not None else _document_xml(path))
    if without is not None:
        stripped = without
    plain = _without_run_in(stripped if stripped is not None else _document_xml(path))
    if plain is not None:
        stripped = plain
    # (the CRediT statement, unchanged: a marker paragraph, the block again after pandoc's reading)
    marked = credit_in_xml(stripped if stripped is not None else _document_xml(path))
    if marked is not None:
        stripped = marked
    with tempfile.TemporaryDirectory(prefix="prose-docx-") as tmp:
        src = path
        if stripped is not None:
            src = os.path.join(tmp, "in.docx")
            _with_document_xml(path, src, stripped)
        doc = json.loads(run(["-f", "docx", "-t", "json", "--track-changes=all", f"--extract-media={media_dir}", src]))
    if front:
        meta = doc.setdefault("meta", {})
        meta.pop("author", None)
        for k, v in front.items():
            meta.setdefault(k, v)
    if rows:
        doc.setdefault("meta", {})["prose-coauthor-details"] = {"t": "MetaList", "c": [
            {"t": "MetaMap", "c": {k: {"t": "MetaString", "c": r[k]} for k in ("name", "orcid", "email")}} for r in rows]}
    doc["blocks"] = credit_from_word(doc.get("blocks", []))
    _numbered_equations(doc.get("blocks", []))
    _run_in_punctuation(doc.get("blocks", []))
    _figures_home(doc.get("blocks", []), figure_homes(path))
    own_labels_home(doc.get("blocks", []), own_labels_of(path))
    return doc


# prose's Word export prints a legend label set by hand (editor/src/legendlabels.js) as the legend's
# start, in bold, and its custom properties prose-label-<n> say which (exporting.word_own_labels: the
# label's words, "" none, and its legend's first 40 letters). Read back, each is the figure's or
# table's own again (own-label) and taken out of its legend's text, where the legend still starts so
def own_labels_of(path: str) -> list[dict]:
    import zipfile
    try:
        with zipfile.ZipFile(path) as z:
            xml = z.read("docProps/custom.xml").decode("utf-8") if "docProps/custom.xml" in z.namelist() else ""
    except (OSError, zipfile.BadZipFile):
        return []
    out = []
    for name, value in re.findall(r'<property\b[^>]*name="prose-label-(\d+)"[^>]*>\s*<vt:lpwstr>([^<]*)</vt:lpwstr>', xml):
        try:
            got = json.loads(html.unescape(value))
        except ValueError:
            continue
        if isinstance(got, dict) and isinstance(got.get("label"), str) and isinstance(got.get("legend"), str):
            out.append({"n": int(name), **got})
    return sorted(out, key=lambda h: h["n"])


def own_labels_home(blocks: list, labels: list) -> int:
    """Each legend label set by hand back on its figure or table (in place): the figures' and tables'
    captions in order, each label on the first whose legend starts with it (and the legend's start)
    after the one before. Returns how many."""
    if not labels:
        return 0
    found: list = []

    def walk(lst):
        for b in lst:
            t = b.get("t") if isinstance(b, dict) else None
            if t in ("Figure", "Table"):
                found.append(b)
            elif t in ("Div",):
                walk(b["c"][1])
            elif t == "BlockQuote":
                walk(b["c"])
    walk(blocks)
    at, n = 0, 0
    for want in labels:
        lab = _plain_key([{"t": "Str", "c": want["label"]}])
        for i in range(at, len(found)):
            b = found[i]
            cap = b["c"][1][1] if b["t"] == "Figure" else b["c"][1][1]
            if not _plain_key(cap).startswith(lab + want["legend"]):
                continue
            first = cap[0] if cap and cap[0].get("t") in ("Plain", "Para") else None
            if lab and first:
                inl = first["c"]
                if inl and inl[0].get("t") == "Strong" and _plain_key(inl[0]["c"]) == lab:
                    del inl[0]
                    while inl and inl[0].get("t") in ("Space", "SoftBreak"):
                        del inl[0]
            if b["t"] == "Figure":
                img = None
                for blk in b["c"][2]:
                    for x in blk.get("c") or []:
                        if isinstance(x, dict) and x.get("t") == "Image" and img is None:
                            img = x
                if img is not None:
                    img["c"][0][2] = [kv for kv in img["c"][0][2] if kv[0] != "own-label"] + [["own-label", want["label"]]]
            else:
                b["c"][0][2] = [kv for kv in b["c"][0][2] if kv[0] != "own-label"] + [["own-label", want["label"]]]
            at, n = i + 1, n + 1
            break
    return n


# prose's Word export floats each figure (exporting.word_float_figures): it moves to just before the
# paragraph its frame is anchored to, and the file's custom properties prose-figure-<n> say where it
# was in the text ({"after": the first 60 letters, spaces left out, of the paragraph it followed,
# "legend": the first 40 of its legend}). Read back, each goes there again
def figure_homes(path: str) -> list[dict]:
    import zipfile
    try:
        with zipfile.ZipFile(path) as z:
            xml = z.read("docProps/custom.xml").decode("utf-8") if "docProps/custom.xml" in z.namelist() else ""
    except (OSError, zipfile.BadZipFile):
        return []
    out = []
    for name, value in re.findall(r'<property\b[^>]*name="prose-figure-(\d+)"[^>]*>\s*<vt:lpwstr>([^<]*)</vt:lpwstr>', xml):
        try:
            got = json.loads(html.unescape(value))
        except ValueError:
            continue
        if isinstance(got, dict) and got.get("after") and got.get("legend"):
            out.append({"n": int(name), **got})
    return sorted(out, key=lambda h: h["n"])


def _plain_key(x) -> str:
    """Text of pandoc inlines or blocks, spaces left out (as the export's keys)."""
    out: list = []

    def walk(v):
        if isinstance(v, dict):
            t = v.get("t")
            if t in ("Str", "Code", "Math", "RawInline"):
                c = v.get("c")
                out.append(c if isinstance(c, str) else (c[-1] if isinstance(c, list) and c and isinstance(c[-1], str) else ""))
            elif t == "Image":
                return
            else:
                walk(v.get("c"))
        elif isinstance(v, list):
            for x in v:
                walk(x)
    walk(x)
    return re.sub(r"\s+", "", "".join(out))


def _figures_home(blocks: list, homes: list) -> None:
    """Each floated figure back after the paragraph it followed in the text (in place); one whose
    paragraph or legend has changed past knowing stays where it is."""
    for h in homes:
        fig = next((i for i, b in enumerate(blocks) if b.get("t") == "Figure"
                    and _plain_key(b["c"][1][1]).startswith(h["legend"][:40])), None)
        if fig is None:
            continue
        moving = blocks.pop(fig)
        after = next((i for i, b in enumerate(blocks) if b.get("t") in ("Para", "Plain", "Header")
                      and _plain_key(b["c"][2] if b["t"] == "Header" else b["c"])[:60] == h["after"][:60]), None)
        blocks.insert(fig if after is None else after + 1, moving)


def _document_xml(path: str) -> str:
    import zipfile
    try:
        with zipfile.ZipFile(path) as z:
            return z.read("word/document.xml").decode("utf-8")
    except (OSError, KeyError, zipfile.BadZipFile):
        return ""


# A heading prose's Word export ran into its paragraph (exporting.word_run_in: the heading's
# paragraph mark hidden as Word's Style Separator, its punctuation and space at the start of the
# paragraph in the character style Run-in Heading n End): read back as a heading and its paragraph
RUN_IN_RUN = re.compile(r'<w:r\b[^>]*>(?:(?!</w:r>).)*?<w:rStyle w:val="RunInHeading\d+End"\s*/>(?:(?!</w:r>).)*?</w:r>', re.S)
RUN_IN_PUNCT = re.compile(r"[.:;—–]{1,3}")


def _without_run_in(xml: str) -> str | None:
    """A Word file's XML without the punctuation and space prose put after each run-in heading (None:
    it has none)."""
    if "RunInHeading" not in xml:
        return None
    new = RUN_IN_RUN.sub("", xml)
    return new if new != xml else None


def _run_in_punctuation(blocks: list) -> None:
    """The same, where the character style was lost on the way (a file through Google Docs): a
    paragraph straight after a heading that starts with the heading's punctuation alone (in the
    heading's bold or italic, or not) and a space has them taken off (in place)."""
    for a, b in zip(blocks, blocks[1:]):
        if a.get("t") != "Header" or b.get("t") != "Para" or len(b["c"]) < 3:
            continue
        inner = b["c"][0]
        while inner.get("t") in ("Strong", "Emph") and len(inner["c"]) == 1:
            inner = inner["c"][0]
        if inner.get("t") == "Str" and RUN_IN_PUNCT.fullmatch(inner["c"]) and b["c"][1].get("t") == "Space":
            del b["c"][:2]


def _numbered_equations(blocks: list) -> None:
    """A paragraph of an equation and its number alone ("L = L₀ (1)", as prose's Word export sets a
    numbered equation, on one line between tab stops): a displayed equation again (in place)."""
    for b in blocks:
        if b.get("t") in ("Para", "Plain"):
            core = [x for x in b["c"] if x.get("t") not in ("Space", "SoftBreak") and not (x.get("t") == "Span" and not x["c"][1])]
            if (len(core) == 2 and core[0].get("t") == "Math" and core[0]["c"][0]["t"] == "InlineMath"
                    and core[1].get("t") == "Str" and re.fullmatch(r"\(S?\d+(?:\.\d+)*[a-z]?\)", core[1]["c"])):
                b["c"] = [{"t": "Math", "c": [{"t": "DisplayMath"}, core[0]["c"][1]]}]
        elif b.get("t") in ("Div", "BlockQuote"):
            _numbered_equations(b["c"][1] if b["t"] == "Div" else b["c"])


# prose's front matter in Word (filters/prose.lua word_front): the authors (an "Author" paragraph,
# each name with its affiliation numbers in superscript, * for a corresponding author), an
# "Affiliation" paragraph each, and a "Correspondence" line with the corresponding authors' e-mails
FRONT_STYLES = ("Author", "Affiliation", "Correspondence")
# (who contributed equally: a note's words, as editor/src/switching.js EQUAL_LINE reads them, and the
# marks it and the names carry, a symbol (doubled too) or a number)
EQUAL_LINE = re.compile(r"contributed equally|equally contributed|equal(?:ly)? contribut(?:ion|ors?|ed)|contributed equal(?:ly)?\b|joint first author|co-first author", re.I)
EQUAL_MARK_CHARS = r"[†‡§¶‖#☯]"
EQUAL_MARK_RUNS = r"\d+|([†‡§¶‖#☯])\1*"


def _meta_inlines(text: str) -> dict:
    inl = []
    for i, w in enumerate(text.split()):
        inl += ([{"t": "Space"}] if i else []) + [{"t": "Str", "c": w}]
    return {"t": "MetaInlines", "c": inl}


def front_matter_of(path: str) -> tuple[dict, str | None]:
    """A Word file's front matter as prose wrote it, read back: ({"authors": MetaList, "affiliations":
    MetaList} for pandoc's metadata, the document's XML without those paragraphs), or ({}, None) when
    it has none (a Word file from elsewhere: its Author paragraphs are pandoc's to read, as Word's
    author field)."""
    import html
    import zipfile
    try:
        with zipfile.ZipFile(path) as z:
            xml = z.read("word/document.xml").decode("utf-8")
    except (OSError, KeyError, zipfile.BadZipFile):
        return {}, None
    paras = []
    for m in re.finditer(r"<w:p\b[^>]*>.*?</w:p>", xml, re.S):
        st = re.search(r'<w:pStyle w:val="([^"]+)"', m.group(0))
        if st and st.group(1) in FRONT_STYLES:
            runs = []
            for r in re.finditer(r"<w:r\b[^>]*>(.*?)</w:r>", m.group(0), re.S):
                text = html.unescape("".join(re.findall(r"<w:t(?: [^>]*)?>([^<]*)</w:t>", r.group(1))))
                runs.append((text, 'w:val="superscript"' in r.group(1)))
            paras.append((st.group(1), m, runs))
    # (the abstract's label, which pandoc's reader would keep as text: the abstract after it is then
    # read as the document's abstract, as when the label isn't there)
    labels = [m for m in re.finditer(r"<w:p\b[^>]*>(?:(?!</w:p>).)*?<w:pStyle w:val=\"AbstractTitle\".*?</w:p>(?=\s*<w:p\b(?:(?!</w:p>).)*?<w:pStyle w:val=\"Abstract\")",
                                      xml, re.S)]
    ours = any(s in ("Affiliation", "Correspondence") for s, _, _ in paras) or any(sup for s, _, runs in paras if s == "Author" for _, sup in runs)
    if not ours:
        paras = []
    if not paras and not labels:
        return {}, None
    authors, affiliations, emails, notes = [], [], [], []
    for style, _, runs in paras:
        if style == "Author":
            marked = "".join(f"\x01{t}\x02" if sup else t for t, sup in runs)
            # (", " between names; "and" or "&" before the last, with or without a comma: bioRxiv's ", &")
            for piece in re.split(r",\s*(?:(?:and|&)\s+)?(?![^\x01]*\x02)|\s+(?:and|&)\s+(?![^\x01]*\x02)", marked):
                name = re.sub(r"\x01[^\x02]*\x02", "", piece).strip()
                marks = "".join(re.findall(r"\x01([^\x02]*)\x02", piece))
                if not name:
                    continue
                parts = name.split()
                # (the marks: affiliation numbers, * for corresponding, a symbol for who contributed equally)
                a = {"given": " ".join(parts[:-1]), "family": parts[-1],
                     "affiliation": ",".join(x for x in re.sub(EQUAL_MARK_CHARS + r"|\*", ",", marks).split(",") if x.strip()),
                     "corresponding": "*" in marks, "marks": [m.group(0) for m in re.finditer(EQUAL_MARK_RUNS, marks)]}
                authors.append(a)
        elif style == "Affiliation":
            ident = next((t.strip() for t, sup in runs if sup), "")
            name = "".join(t for t, sup in runs if not sup).strip()
            if name:
                affiliations.append({"id": ident, "name": name})
        elif EQUAL_LINE.search("".join(t for t, _ in runs)) and not re.search(r"correspond", "".join(t for t, _ in runs), re.I):
            # (a note of who contributed equally, "†These authors contributed equally to this work.":
            # prose's Word front matter puts it in the Correspondence style, its mark raised first)
            lead = next((t.strip() for t, sup in runs if sup and t.strip()), "")
            notes.append(lead)
        else:
            emails += re.findall(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", "".join(t for t, _ in runs))
    for a in authors:
        if a["corresponding"] and emails:
            a["email"] = emails.pop(0)
    # (each note's authors, those with its mark, a group of their own, in the notes' order; a numbered
    # mark, Cell Press's, taken out of their affiliation numbers)
    group = 0
    for lead in notes:
        members = [a for a in authors if lead and lead in a["marks"]]
        if len(members) < 2:
            continue
        group += 1
        for a in members:
            a["equal"] = str(group)
            if lead.isdigit():
                a["affiliation"] = ",".join(x for x in a["affiliation"].split(",") if x and x != lead)
    meta = {}
    if authors:
        meta["authors"] = {"t": "MetaList", "c": [{"t": "MetaMap", "c": {
            "given": _meta_inlines(a["given"]), "family": _meta_inlines(a["family"]),
            **({"affiliation": _meta_inlines(a["affiliation"])} if a["affiliation"] else {}),
            **({"corresponding": {"t": "MetaBool", "c": True}} if a["corresponding"] else {}),
            **({"email": {"t": "MetaInlines", "c": [{"t": "Str", "c": a["email"]}]}} if a.get("email") else {}),
            **({"equal": _meta_inlines(a["equal"])} if a.get("equal") else {})}} for a in authors]}
    if affiliations:
        meta["affiliations"] = {"t": "MetaList", "c": [{"t": "MetaMap", "c": {"id": _meta_inlines(f["id"]), "name": _meta_inlines(f["name"])}}
                                                      for f in affiliations]}
    for m in sorted([m for _, m, _ in paras] + labels, key=lambda m: m.start(), reverse=True):
        xml = xml[:m.start()] + xml[m.end():]
    return meta, xml


# The CRediT statement in a Word copy (prose.lua credit_block): each of its paragraphs starts with a
# bookmark, prosecredit_<n>_<hash of its text>. Read back unchanged (the same text, no tracked change
# in it), the paragraphs are the CRediT block again (a Div.prose-credit, live: the editor makes it
# from the ticks); a run with a paragraph a co-author changed stays their text, so nothing they
# wrote is lost (Combine shows it as their change).
def credit_hash(text: str) -> str:
    """The paragraph text's hash, as prose.lua's credit_hash (djb2 over its UTF-8 bytes)."""
    h = 5381
    for b in " ".join(text.split()).encode("utf-8"):
        h = (h * 33 + b) % 4294967296
    return f"{h:08x}"


CREDIT_MARKER = "PROSE-CREDIT-BLOCK-7f3a"
CREDIT_END = "PROSE-CREDIT-END-7f3a"


def credit_in_xml(xml: str | None) -> str | None:
    """A Word file's XML with each run of unchanged CRediT paragraphs (their bookmark's hash the
    hash of their text, no tracked change in them) made one paragraph of CREDIT_MARKER; None when
    there are none. pandoc drops the bookmarks, so this is read from the XML itself."""
    import html as _html
    if not xml or "prosecredit_" not in xml:
        return None
    paras = list(re.finditer(r"<w:p\b(?:(?!<w:p\b).)*?</w:p>", xml, re.S))
    marks = []
    for m in paras:
        b = re.search(r'w:name="_?prosecredit_\d+_([0-9a-f]{8})"', m.group(0))
        if not b:
            continue
        text = _html.unescape("".join(re.findall(r"<w:t(?: [^>]*)?>([^<]*)</w:t>", m.group(0))))
        same = credit_hash(text) == b.group(1) and not re.search(r"<w:(ins|del)\b", m.group(0))
        marks.append((m, same))
    if not marks:
        return None
    out, at, k = [], 0, 0
    while k < len(marks):
        # (a run: paragraphs one after another, all unchanged)
        j = k
        while j + 1 < len(marks) and not xml[marks[j][0].end():marks[j + 1][0].start()].strip():
            j += 1
        run = marks[k:j + 1]
        if all(same for _, same in run):
            # (the paragraphs kept between two markers: the block's text, for a Word file opened as a
            # new document, which has no ticks to make it from: credit_as_text)
            out.append(xml[at:run[0][0].start()])
            out.append(f'<w:p><w:r><w:t>{CREDIT_MARKER}</w:t></w:r></w:p>')
            out.append(xml[run[0][0].start():run[-1][0].end()])
            out.append(f'<w:p><w:r><w:t>{CREDIT_END}</w:t></w:r></w:p>')
            at = run[-1][0].end()
        k = j + 1
    out.append(xml[at:])
    return "".join(out)


def credit_from_word(blocks: list) -> list:
    """The blocks with each run between CRediT markers (credit_in_xml) made the CRediT block again: a
    Div.prose-credit, live, from="word" (the editor makes it from the ticks; its paragraphs, the
    statement as the Word file has it, are kept for credit_as_text)."""
    def marker(b, text):
        return isinstance(b, dict) and b.get("t") in ("Para", "Plain") and b.get("c") == [{"t": "Str", "c": text}]
    out: list = []
    inside = None
    for b in blocks:
        if marker(b, CREDIT_MARKER):
            if inside is not None:
                out.extend(inside)
            inside = []
        elif marker(b, CREDIT_END) and inside is not None:
            out.append({"t": "Div", "c": [["", ["prose-credit"], [["live", "true"], ["from", "word"]]], inside]})
            inside = None
        elif marker(b, CREDIT_END):
            continue
        elif inside is not None:
            inside.append(b)
        else:
            out.append(b)
    if inside is not None:
        out.extend(inside)
    return out


def credit_as_text(blocks: list) -> list:
    """The blocks with each CRediT block read from a Word file (credit_from_word) back to its
    paragraphs: a Word file opened as a new document has no ticks to make the statement from, so
    its text stays as it is."""
    out = []
    for b in blocks:
        if isinstance(b, dict) and b.get("t") == "Div" and "prose-credit" in (b["c"][0][1] or []) \
                and ["from", "word"] in (b["c"][0][2] or []):
            out.extend(b["c"][1])
        else:
            out.append(b)
    return out


# The author details for co-authors to fill in (prose.lua coauthor_details: a "Coauthor Details"
# paragraph, then a table Author | ORCID | E-mail), found by the table's header row, so a copy that
# went through Google Docs, which drops the paragraph's style, is read too
COAUTHOR_HEAD = ("author", "orcid", "e-mail")


def _cell_texts(row_xml: str) -> list[str]:
    import html
    cells = []
    for c in re.finditer(r"<w:tc\b.*?</w:tc>", row_xml, re.S):
        paras = ["".join(re.findall(r"<w:t(?: [^>]*)?>([^<]*)</w:t>", p)) for p in re.findall(r"<w:p\b.*?</w:p>", c.group(0), re.S)]
        cells.append(html.unescape(" ".join(x for x in paras if x)).strip())
    return cells


def coauthor_table_of(xml: str) -> tuple[list[dict], str | None]:
    """The co-authors' table in a Word file's XML: ([{"name", "orcid", "email"}], the XML without the
    table and its label), or ([], None) when it has none."""
    if not xml or "<w:tbl>" not in xml and "<w:tbl " not in xml:
        return [], None
    for m in re.finditer(r"<w:tbl\b.*?</w:tbl>", xml, re.S):
        rows = re.findall(r"<w:tr\b.*?</w:tr>", m.group(0), re.S)
        if not rows:
            continue
        head = tuple(c.lower().replace("email", "e-mail") for c in _cell_texts(rows[0]))
        if head[:3] != COAUTHOR_HEAD:
            continue
        out = []
        for r in rows[1:]:
            cells = (_cell_texts(r) + ["", "", ""])[:3]
            if cells[0]:
                out.append({"name": cells[0], "orcid": cells[1], "email": cells[2]})
        start, end = m.start(), m.end()
        # (its label: the paragraph just before it)
        at = max(xml.rfind("<w:p>", 0, start), xml.rfind("<w:p ", 0, start))
        para = xml[at:start] if at >= 0 else ""
        if para.rstrip().endswith("</w:p>") and "<w:tbl" not in para:
            text = "".join(re.findall(r"<w:t(?: [^>]*)?>([^<]*)</w:t>", para))
            if 'w:val="CoauthorDetails"' in para or text.strip().lower().startswith("for co-authors"):
                start = at
        return out, xml[:start] + xml[end:]
    return [], None


def _with_document_xml(src: str, dst: str, xml: str) -> None:
    """A copy of a Word file with its document.xml replaced."""
    import zipfile
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            zout.writestr(item, xml.encode("utf-8") if item.filename == "word/document.xml" else zin.read(item.filename))


def style_file(csl: str | None) -> str | None:
    """The style file citeproc reads for csl: with prose's corrections to the style when it has some
    (cslpatch.for_pandoc: the Nature style's software, reports, web items …), else csl itself."""
    from . import cslpatch
    return cslpatch.for_pandoc(csl)


def style_references(references: list[dict], csl: str | None, names: str | None = None) -> list[dict]:
    """The references as citeproc should read them for the style csl: copies with known faults in the
    records kept out of the printed list (refprep.py); the document's own records aren't changed.
    names: "full" (journals' full names) or "abbreviated" (refprep.journal_names)."""
    from . import refprep
    return refprep.for_style(references, csl, names)


def write_style_references(path: str, references: list[dict], csl: str | None, names: str | None = None) -> str:
    """The references written for citeproc (style_references) to path; path."""
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(style_references(references, csl, names), fh)
    return path


def bibliography_html(keys: list[str], references: list[dict], csl: str | None, names: str | None = None) -> list[dict]:
    """The reference list as a journal's style (CSL) formats it, for the editor: [{"id", "html"}],
    in the list's order. keys: the citations' keys as they're cited, so a numbered style numbers
    them as the pages do."""
    import tempfile
    keys = [k for k in dict.fromkeys(keys) if any(r.get("id") == k for r in references)]
    if not keys:
        return []
    cite = {"t": "Cite", "c": [[{"citationId": k, "citationPrefix": [], "citationSuffix": [], "citationMode": {"t": "NormalCitation"},
                                 "citationNoteNum": i + 1, "citationHash": 0} for i, k in enumerate(keys)], [{"t": "Str", "c": "[@cite]"}]]}
    doc = {"pandoc-api-version": [1, 23, 1], "meta": {},
           "blocks": [{"t": "Para", "c": [cite]}, {"t": "Div", "c": [["refs", [], []], []]}]}
    with tempfile.TemporaryDirectory(prefix="prose-bib-") as tmp:
        refs = os.path.join(tmp, "refs.json")
        with open(refs, "w", encoding="utf-8") as fh:
            json.dump(style_references([r for r in references if r.get("id") in keys], csl, names), fh)
        args = ["-f", "json", "-t", "html", "--citeproc", f"--bibliography={refs}"] + ([f"--csl={style_file(csl)}"] if csl and os.path.isfile(csl) else [])
        html = run(args, json.dumps(doc)).decode("utf-8")
    out = []
    for m in re.finditer(r'<div id="ref-([^"]+)" class="csl-entry"[^>]*>(.*?)</div>\s*(?=<div id="ref-|</div>\s*$)', html, re.S):
        out.append({"id": m.group(1), "html": m.group(2).strip()})
    return out


def _words(text: str) -> list:
    """Text as pandoc's words and spaces."""
    out: list = []
    for part in re.split(r"(\s+)", text):
        if part:
            out.append({"t": "Space"} if part.isspace() else {"t": "Str", "c": part})
    return out


CITE_MODES = {"intext": "AuthorInText", "author": "AuthorInText", "year": "SuppressAuthor"}


def cite_inline(keys: list[str], form: str = "normal", prefix: str = "", suffix: str = "", each: dict | None = None) -> dict:
    """A citation as the editor writes it for pandoc (editor/src/citeforms.js citeToPandoc): its form as
    each reference's mode (author only: Span.cite-author round it), the text before on the first
    reference, the text after on the last (after a comma, unless it starts with punctuation); each:
    {key: {"prefix", "suffix"}}, a paper's own text before and after between the first and the last."""
    mode = CITE_MODES.get(form, "NormalCitation")
    cits = [{"citationId": k, "citationPrefix": [], "citationSuffix": [], "citationMode": {"t": mode},
             "citationNoteNum": 0, "citationHash": 0} for k in keys]

    def after(text: str) -> list:
        text = text.strip()
        return _words(text) if re.match(r"[,;:.)\]]", text) else [{"t": "Str", "c": ","}, {"t": "Space"}, *_words(text)]
    if cits and prefix.strip():
        cits[0]["citationPrefix"] = _words(prefix.strip())
    if cits and suffix.strip():
        cits[-1]["citationSuffix"] = after(suffix)
    for i, c in enumerate(cits):
        own = (each or {}).get(c["citationId"]) if isinstance(each, dict) else None
        if not isinstance(own, dict):
            continue
        if i > 0 and str(own.get("prefix") or "").strip():
            c["citationPrefix"] = _words(str(own["prefix"]).strip())
        if i < len(cits) - 1 and str(own.get("suffix") or "").strip():
            c["citationSuffix"] = after(str(own["suffix"]))
    cite = {"t": "Cite", "c": [cits, [{"t": "Str", "c": "[@cite]"}]]}
    return {"t": "Span", "c": [["", ["cite-author"], []], [cite]]} if form == "author" else cite


def citation_texts(citations: list, references: list[dict], csl: str | None) -> list[str]:
    """Each citation, in the order they come, as a style (CSL) writes it in the text: "(Smith et al.
    2020)", "(Smith & Lee, 2020; Jones, 2019)": HTML, for the editor. A citation is its keys, or
    {"keys", "form", "prefix", "suffix", "each"} (its form: citeforms.lua). Formatted together, so "2020a"
    and "2020b" tell two papers apart as on the pages."""
    import tempfile
    known = {r.get("id") for r in references}
    if not citations:
        return []
    paras, cited = [], set()
    for c in citations:
        c = c if isinstance(c, dict) else {"keys": c}
        ks = [k for k in c.get("keys") or [] if k in known]
        cited.update(ks)
        if not ks:
            paras.append({"t": "Para", "c": [{"t": "Str", "c": "?"}]})
            continue
        paras.append({"t": "Para", "c": [cite_inline(ks, c.get("form") or "normal", c.get("prefix") or "", c.get("suffix") or "", c.get("each"))]})
    doc = {"pandoc-api-version": [1, 23, 1], "meta": {"suppress-bibliography": {"t": "MetaBool", "c": True},
                                                      "prose-cite-texts": {"t": "MetaBool", "c": True}}, "blocks": paras}
    with tempfile.TemporaryDirectory(prefix="prose-cite-") as tmp:
        refs = os.path.join(tmp, "refs.json")
        with open(refs, "w", encoding="utf-8") as fh:
            json.dump(style_references([r for r in references if r.get("id") in cited], csl), fh)
        args = ["-f", "json", "-t", "html", "--wrap=none", f"--lua-filter={CITEFORMS}", "--citeproc", f"--bibliography={refs}"]
        args += ([f"--csl={style_file(csl)}"] if csl and os.path.isfile(csl) else []) + [f"--lua-filter={AFTER_CITEPROC}"]
        html = run(args, json.dumps(doc)).decode("utf-8")
    return [p.strip() or "?" for p in re.findall(r"<p>(.*?)</p>", html, re.S)]


def template(journal: str, name: str) -> str:
    """A file of a journal's LaTeX template: in prose's templates, or (a journal of your own) in
    its folder in the settings. An old key (journals.current_key) finds the folder it has now."""
    from .journals import current_key
    journal = current_key(journal)
    if journal.startswith("my_"):
        from .journals import JOURNALS
        own = JOURNALS.get(journal)
        if own:
            return os.path.join(own["latex"], name)
    return os.path.join(TEMPLATES, journal, name)


def citation_args(refs_path: str | None, csl: str | None, per_chapter: bool = False) -> list[str]:
    """pandoc's citation processing, when the document cites anything; per_chapter (a
    dissertation): the filter formats each chapter's citations itself, with its own reference list."""
    if not refs_path:
        return []
    csl = style_file(csl)
    if per_chapter:
        args = ["-M", f"bibliography={refs_path}", "-M", "prose-chapter-refs=true", "-M", "prose-citeproc=true"]
        return args + (["-M", f"csl={csl}"] if csl else [])
    args = [f"--lua-filter={CITEFORMS}", "--citeproc", f"--bibliography={refs_path}", "-M", "prose-citeproc=true"]
    if csl:
        args.append(f"--csl={csl}")
    return args + [f"--lua-filter={AFTER_CITEPROC}"]


def thesis_args(journal: str) -> list[str]:
    """A dissertation template: the filter arranges its front matter and numbers by chapter."""
    from .journals import journal as get
    return ["-M", "prose-thesis=true"] if get(journal).get("thesis") else []


def typst_template(journal: str) -> str:
    """The journal's Typst template: its own (a dissertation's), else the shared one."""
    from .journals import journal as get
    return get(journal).get("typst") or os.path.join(TEMPLATES, "screen.typ")


def journal_meta(journal: str) -> list[str]:
    """The journal's way of naming figures, for the filter's captions and cross-references."""
    from .journals import journal as get
    j = get(journal)
    out = ["-M", f"prose-fig-label={j['label']}", "-M", f"prose-caption-bar={'true' if j['bar'] else 'false'}"]
    # (figures bigger than the page's text area printed scaled to fit it: bioRxiv's)
    if j.get("figure_fit_mm"):
        out += ["-M", "prose-fig-fit={:g} {:g}".format(*j["figure_fit_mm"])]
    # (its legends: what follows the number, "bar" " |", "period" "." or "none", and the title's look)
    lg = j.get("legends") or {}
    sep = {" |": "bar", ".": "period", "": "none"}.get(lg.get("sep", "."), "period")
    title = lg.get("title") or {}
    out += ["-M", f"prose-legend-sep={sep}", "-M", f"prose-legend-title-bold={'true' if title.get('bold', True) else 'false'}",
            "-M", f"prose-legend-title-line={'true' if title.get('line') else 'false'}"]
    # (each panel's description on a line of its own: Cell, Molecular Plant, The Plant Journal)
    out += ["-M", f"prose-panel-newline={'true' if (lg.get('panels') or {}).get('newline') else 'false'}"]
    # (a table's caption: its own separator and title, measured in the journal's typeset articles)
    tb = lg.get("table") or {}
    ttitle = tb.get("title") or title
    out += ["-M", f"prose-table-sep={ {' |': 'bar', '.': 'period', '': 'none'}.get(tb.get('sep', lg.get('sep', '.')), 'period') }",
            "-M", f"prose-table-title-bold={'true' if ttitle.get('bold', True) else 'false'}",
            "-M", f"prose-table-title-line={'true' if ttitle.get('line') else 'false'}"]
    # (references in the text: the journal's own forms, which can differ from its legends' label)
    refs = j.get("figure_refs") or {}
    if refs.get("main"):
        out += ["-M", f"prose-ref-label={refs['main'][0]}", "-M", f"prose-ref-plural={refs['main'][1]}"]
    for where in ("start", "outside"):   # (spelled out at a sentence's start, or outside parentheses)
        if refs.get(where):
            out += ["-M", f"prose-ref-{where}={refs[where][0]}", "-M", f"prose-ref-{where}-plural={refs[where][1]}"]
    look = j.get("look") or {}
    if look.get("xref-bold"):
        out += ["-M", "prose-xref-bold=true"]
    if look.get("repeat-figures"):
        out += ["-M", "prose-repeat-figures=true"]
    if look.get("paragraph-indent-mm"):   # (each section's later paragraphs indented: prose.lua paragraph_indents)
        out += ["-M", "prose-par-indent={:g}mm".format(float(look["paragraph-indent-mm"]))]
    if (j.get("submission") or {}).get("alt_text"):   # (each figure's alt text under its legend)
        out += ["-M", "prose-alt-caption=true"]
    # (the abstract's name in the journal, for Word's front matter: New Phytologist's "Summary")
    abstract = (j.get("structure") or {}).get("abstract") or {}
    out += ["-M", f"prose-abstract-label={abstract.get('name') or 'Abstract'}"]
    return out


# Two columns (a template's look "columns": the in-house bioRxiv template, as in its Word file).
# The filter sets the text from the first section after the front matter to the end of the
# statements after the main sections in two columns; the front matter and the end (figures,
# tables, supplementary material, references) in one. Which sections are which comes from the
# template's own structure: the columns run from look.columns "from" (introduction) to "to"
# (author_contributions), so a section the structure ranks before "from" (and the abstract) is
# front matter and one it ranks after "to" is the end. Each heading's kind is the editor's
# (editor/src/structure.js kindOf, sent as a class prose-kind-<kind>); a heading sent without one
# is matched by its name, as the template names its sections.
END_KINDS = ("figures", "tables", "supplementary", "references", "figure_legends", "extended_data")
END_NAMES = ("figures", "tables", "references", "figure legends", "bibliography", "literature cited", "supplementary information",
             "supplementary materials", "supplemental materials", "supplemental information", "supporting information")


def _name_key(name: str) -> str:
    """A section's name as the filter compares headings with it: lower case, without "(optional)"."""
    return re.sub(r"\s+", " ", re.sub(r"\([^)]*\)", " ", name.lower())).strip().rstrip(":.").strip()


def columns_spec(journal: str) -> dict | None:
    """The journal's two-column layout, for the filter: {count, width_mm (a column), gap_mm, size (the
    text's, in points), front: [kinds], end: [kinds], front_names, end_names}; None (one column)."""
    from .journals import journal as get
    j = get(journal)
    cols = (j.get("look") or {}).get("columns")
    if not cols or int(cols.get("count") or 1) < 2:
        return None
    st = j.get("structure") or {}
    order = [e for part in ("front", "body", "back") for e in st.get(part, [])]
    kinds = [e[0] for e in order]
    first = kinds.index(cols["from"]) if cols.get("from") in kinds else len(st.get("front", []))
    last = kinds.index(cols["to"]) if cols.get("to") in kinds else len(kinds) - 1
    front = ["abstract", "keywords"] + kinds[:first]
    end = kinds[last + 1:]
    end += [k for k in END_KINDS if k not in end and k not in kinds[:last + 1]]
    names = {e[0]: e[1] for e in order}
    return {"count": int(cols["count"]), "width_mm": float(cols["width_mm"]), "gap_mm": float(cols["gap_mm"]),
            "size": float(((j.get("styles") or {}).get("normal") or {}).get("size") or 11),
            "front": front, "end": end,
            "front_names": sorted({"abstract", "summary", "keywords"} | {_name_key(names[k]) for k in front if k in names}),
            "end_names": sorted(set(END_NAMES) | {_name_key(names[k]) for k in end if k in names})}


def with_columns(doc: dict, journal: str) -> dict:
    """The document with the journal's two-column layout in its metadata (prose-columns), for the
    filter; as it is for a one-column journal."""
    spec = columns_spec(journal)
    if not spec:
        return doc
    s = lambda v: {"t": "MetaString", "c": str(v)}   # noqa: E731
    meta = {k: ({"t": "MetaList", "c": [s(x) for x in v]} if isinstance(v, list) else s(v)) for k, v in spec.items()}
    return {**doc, "meta": {**doc.get("meta", {}), "prose-columns": {"t": "MetaMap", "c": meta}}}


# The authors, printed once. Document Info's authors and affiliations are in every document's
# metadata; a template that prints the authors in the text (look "authors-in-text": bioRxiv (house
# style)) has them as the author block under the title instead (a Div.prose-authors, live="true":
# editor/src/authorblock.js), and every other template prints its own title block from the metadata.
# The editor leaves the block out for those (pandoc.js authorBlockOut), but a document handed over
# with its block still in (as it's saved, or with the block left in after a switch of journal)
# printed the authors twice on the pages and in LaTeX: the template's title block and the block.
# So here, for every output: a journal that prints Document Info's leaves the block out (and the
# author lines typed under the title, as the editor does: pandoc.js typedAuthorsOut); a journal with
# the authors in the text, given a document with neither the block nor typed lines (an older one,
# its authors only in Document Info), gets the block made from Document Info, as the editor makes
# it. The pages' title block also gets the correspondence line (prose-correspondence), as Word's
# front matter and the journals' LaTeX classes print one.
AUTHOR_BLOCK_STYLE = {"last": ", ", "correspondence": "*Corresponding author. E-mail: ",
                      "correspondenceMany": "*Corresponding authors. E-mail: ", "correspondenceLast": ", "}


def _meta_plain(v):
    """A pandoc metadata value as plain Python: maps, lists, text, booleans."""
    if not isinstance(v, dict):
        return v
    t, c = v.get("t"), v.get("c")
    if t == "MetaMap":
        return {k: _meta_plain(x) for k, x in c.items()}
    if t == "MetaList":
        return [_meta_plain(x) for x in c]
    if t == "MetaBool":
        return bool(c)
    if t == "MetaString":
        return str(c)
    if t in ("MetaInlines", "MetaBlocks"):
        from .paperpile import stringify
        return stringify(c).strip()
    return v


def author_style(journal: str) -> dict:
    """A template's punctuation for the author block (its look's "author-block"), and its marks for
    authors who contributed equally ("equal"), as the editor's blockStyle has them."""
    from .journals import equal_policy
    from .journals import journal as get
    own = (get(journal).get("look") or {}).get("author-block") or {}
    return {**AUTHOR_BLOCK_STYLE, **own, "correspondenceMany": own.get("correspondenceMany") or own.get("correspondence") or AUTHOR_BLOCK_STYLE["correspondenceMany"],
            "equal": equal_policy(journal)}


# Equal contribution (editor/src/authorblock.js EQUAL, equalMarks, which this follows exactly):
# each author's group (Document Info's "Contributed equally", the author's "equal"); a group of two
# or more marked in the order the groups first appear, with the journal's marks, and given a note in
# its words ({names}, {initials}: the group's)
EQUAL = {"marks": ["†", "‡", "§", "¶"], "text": "These authors contributed equally to this work."}


def equal_of(a) -> str:
    return str((a or {}).get("equal") if isinstance(a, dict) and a.get("equal") is not None else "").strip()


def _and_join(xs: list) -> str:
    return " and ".join(xs) if len(xs) < 3 else ", ".join(xs[:-1]) + " and " + xs[-1]


def initials(author: dict) -> str:
    """"Ana María" "López-Ruiz" -> "A.M.L.-R." (credit.js initials)."""
    def part(s):
        return "".join("-".join(f"{p[0].upper()}." for p in w.split("-") if p) for w in str(s or "").split())
    return part(author.get("given")) + part(author.get("family"))


def distinct_initials(authors: list) -> list:
    """Each author's initials, those two or more share told apart (credit.js distinctInitials)."""
    authors = [a if isinstance(a, dict) else {} for a in authors]
    base = [initials(a) for a in authors]
    out = list(base)
    groups: dict[str, list[int]] = {}
    for i, b in enumerate(base):
        if b:
            groups.setdefault(b, []).append(i)

    def cap(w, n):
        return f"{w[:n][:1].upper()}{w[1:n]}."

    def full(a):
        return " ".join(s for s in (str(a.get("given") or "").strip(), str(a.get("family") or "").strip()) if s)
    tries = [
        lambda a, n: "".join(cap(w, 1) for w in str(a.get("given") or "").split()) + "".join(cap(w, n if k == 0 else 1) for k, w in enumerate(str(a.get("family") or "").split())),
        lambda a, n: "".join(cap(w, n if k == 0 else 1) for k, w in enumerate(str(a.get("given") or "").split())) + "".join(cap(w, 1) for w in str(a.get("family") or "").split()),
    ]
    for idx in groups.values():
        if len(idx) < 2:
            continue
        done = False
        for make in tries:
            for n in range(2, 13):
                labels = [make(authors[i], n) for i in idx]
                if len(set(labels)) == len(labels):
                    for i, lab in zip(idx, labels):
                        out[i] = lab
                    done = True
                    break
            if done:
                break
        if not done:
            names = [full(authors[i]) for i in idx]
            for k, i in enumerate(idx):
                same = [m for m in range(k + 1) if names[m] == names[k]]
                out[i] = f"{names[k]} ({len(same)})" if names.count(names[k]) > 1 else names[k]
    return out


def _equal_marks(people: list, authors: list, policy: dict | None, affs: int) -> dict:
    """The equal-contribution groups marked (authorblock.js equalMarks): people's "equal" (the mark)
    and "equal_number"; {"notes": [{mark, number, before, group, members, text}], "lone": [names]}."""
    pol = {**EQUAL, **(policy or {})}
    groups: dict[str, list[int]] = {}
    for k, p in enumerate(people):
        p["equal"], p["equal_number"] = "", False
        g = equal_of(authors[p["index"]])
        if g:
            groups.setdefault(g, []).append(k)
    marks = pol["marks"] if isinstance(pol.get("marks"), list) and pol["marks"] else EQUAL["marks"]
    numbers = pol.get("marks") == "numbers"
    notes, lone, labels = [], [], None
    for group, ks in groups.items():
        if len(ks) < 2:
            lone.append(people[ks[0]]["name"])
            continue
        i = len(notes)
        mark = str(affs + i + 1) if numbers else marks[i % len(marks)] * (i // len(marks) + 1)
        for k in ks:
            people[k]["equal"], people[k]["equal_number"] = mark, numbers
        who = [people[k] for k in ks]
        texts = pol.get("text") if isinstance(pol.get("text"), list) else [pol.get("text")]
        text = str(texts[min(i, len(texts) - 1)] or EQUAL["text"])
        if "{names}" in text:
            text = text.replace("{names}", _and_join([p["name"] for p in who]))
        if "{initials}" in text:
            labels = labels or distinct_initials(authors)
            text = text.replace("{initials}", _and_join([labels[p["index"]] for p in who]))
        notes.append({"mark": mark, "number": numbers, "before": numbers or pol.get("place") == "before", "group": group,
                      "members": [p["index"] for p in who], "text": text})
    return {"notes": notes, "lone": lone}


def author_marks(p: dict) -> str:
    """An author's raised marks as printed (authorblock.js marksOf): "1,3*†", or "1,3,5*" numbered."""
    if p.get("equal_number"):
        return ",".join([*(str(n) for n in p["sup"]), p["equal"]]) + ("*" if p["corresponding"] else "")
    return ",".join(str(n) for n in p["sup"]) + ("*" if p["corresponding"] else "") + (p.get("equal") or "")


def author_numbering(meta: dict, policy: dict | None = None) -> dict:
    """Affiliations numbered by first appearance (editor/src/authorblock.js numbering, which this
    follows exactly): {"authors": [{index, name, sup, corresponding, email, equal, equal_number}],
    "affiliations": [{index, n (None: unnumbered), name}], "emails": [the corresponding authors'],
    "notes": [the equal-contribution groups' notes], "lone": [names alone in their group]}. meta: plain."""
    authors = meta.get("authors") if isinstance(meta.get("authors"), list) else []
    affs = meta.get("affiliations") if isinstance(meta.get("affiliations"), list) else []
    affs = [f if isinstance(f, dict) else {} for f in affs]
    by_id: dict[str, int] = {}
    for k, f in enumerate(affs):
        by_id.setdefault(str(f.get("id") if f.get("id") is not None else k + 1).strip(), k)
    num: dict[int, int] = {}
    order: list[int] = []
    people = []
    for index, a in enumerate(authors):
        a = a if isinstance(a, dict) else {}
        sup: list[int] = []
        for i in [x for x in re.split(r"[,;\s]+", str(a.get("affiliation") if a.get("affiliation") is not None else "")) if x]:
            k = by_id.get(i)
            if k is None or not str(affs[k].get("name") or "").strip():
                continue
            if k not in num:
                num[k] = len(num) + 1
                order.append(k)
            if num[k] not in sup:
                sup.append(num[k])
        sup.sort()
        name = " ".join(f"{a.get('given') or ''} {a.get('family') or ''}".split())
        corr = a.get("corresponding") is True or a.get("corresponding") == "true"
        if name:
            people.append({"index": index, "name": name, "sup": sup, "corresponding": corr, "email": str(a.get("email") or "").strip()})
    named = [k for k, f in enumerate(affs) if str(f.get("name") or "").strip()]
    shown = order or named
    eq = _equal_marks(people, [a if isinstance(a, dict) else {} for a in authors], policy, len(num))
    return {"authors": people,
            "affiliations": [{"index": k, "n": num.get(k) if order else None, "name": str(affs[k]["name"]).strip()} for k in shown],
            "emails": [p["email"] for p in people if p["corresponding"] and p["email"]], **eq}


def _words(text: str) -> list:
    out = []
    for part in re.split(r"([ \t\n]+)", str(text)):
        if part:
            out.append({"t": "Space"} if re.fullmatch(r"[ \t\n]+", part) else {"t": "Str", "c": part})
    return out


def _joined(items: list, sep: list, last: list) -> list:
    out: list = []
    for i, x in enumerate(items):
        if i:
            out.append(last if i == len(items) - 1 else sep)
        out.append(x)
    return out


def author_block(meta: dict, style: dict | None = None) -> dict | None:
    """The author block as the editor makes it (authorblock.js blockPandoc): a Div.prose-authors,
    live, of the author line, the affiliations and the correspondence line; None without authors.
    meta: pandoc's metadata."""
    style = style or AUTHOR_BLOCK_STYLE
    nb = author_numbering({k: _meta_plain(meta.get(k)) for k in ("authors", "affiliations")}, style.get("equal"))
    if not nb["authors"]:
        return None
    names = []
    for p in nb["authors"]:
        sup = author_marks(p)
        names.append([{"text": p["name"]}] + ([{"text": sup, "sup": True}] if sup else []))
    runs = [r for group in _joined(names, [{"text": ", "}], [{"text": style["last"]}]) for r in group]
    lines = [("author", [{**r, "bold": True} for r in runs] if style.get("bold") else runs)]
    for f in nb["affiliations"]:
        lines.append(("affiliation", ([{"text": str(f["n"]), "sup": True}] if f["n"] is not None else []) + [{"text": f["name"]}]))
    # (the equal-contribution notes: after the correspondence line, or before it where the journal
    # has them there, as numbered ones)
    notes = [("equal", [{"text": n["mark"], "sup": True}, {"text": n["text"]}]) for n in nb["notes"]]
    if notes and nb["notes"][0]["before"]:
        lines += notes
    if nb["emails"]:
        lead = style["correspondenceMany"] if len(nb["emails"]) > 1 else style["correspondence"]
        mails = [[{"text": e, "href": f"mailto:{e}"}] for e in nb["emails"]]
        lines.append(("correspondence", [{"text": lead}] + [r for g in _joined(mails, [{"text": ", "}], [{"text": style["correspondenceLast"]}]) for r in g]))
    if notes and not nb["notes"][0]["before"]:
        lines += notes

    def inlines(rs: list) -> list:
        out = []
        for r in rs:
            inl = ([{"t": "Superscript", "c": _words(r["text"])}] if r.get("sup")
                   else [{"t": "Link", "c": [["", [], []], _words(r["text"]), [r["href"], ""]]}] if r.get("href") else _words(r["text"]))
            out += [{"t": "Strong", "c": inl}] if r.get("bold") else inl
        return out
    return {"t": "Div", "c": [["", ["prose-authors"], [["live", "true"], ["roles", " ".join(role for role, _ in lines)]]],
                              [{"t": "Para", "c": inlines(rs)} for _, rs in lines]]}


def _is_marker(b) -> bool:
    """The editor's marker of where the next block lands on the pages (pandoc.js marker)."""
    return isinstance(b, dict) and b.get("t") == "RawBlock" and b["c"][0] == "typst" and "<blk>" in b["c"][1]


def authors_first(doc: dict, at: int, title_block: bool = False) -> dict:
    """The authors straight after the title, before the abstract, in every output: the author block
    (blocks[at], with the marker before it) moved to the front of the text, as a document whose block
    landed under its "Abstract" section has it (an abstract box made a section before the block was
    put in). title_block: where the abstract comes from Document Info's box (the pages' and LaTeX's
    title block print it after the title, before the text), the block goes into the title block
    instead (prose-author-block: screen.typ, the in-house templates' journal.latex), between the
    title and the abstract. Word prints the box's abstract after the block already (prose.lua word_front)."""
    blocks = list(doc.get("blocks") or [])
    start = at - 1 if at > 0 and _is_marker(blocks[at - 1]) else at
    moved = blocks[start:at + 1]
    rest = blocks[:start] + blocks[at + 1:]
    meta = doc.get("meta") or {}
    if title_block and meta.get("abstract"):
        return {**doc, "meta": {**meta, "prose-author-block": {"t": "MetaBlocks", "c": moved}}, "blocks": rest}
    if start == 0:
        return doc
    return {**doc, "blocks": moved + rest}


def authors_once(doc: dict, journal: str, title_block: bool = False, latex: bool = False) -> dict:
    """The document with its authors printed once in the journal's way (see above), straight after
    the title (authors_first), with the marks of those who contributed equally (equal_meta; latex:
    as LaTeX)."""
    from .journals import journal as get
    j = get(journal)
    if j.get("letter"):
        return doc
    look = j.get("look") or {}
    in_text = bool(look.get("authors-in-text")) and not j.get("thesis")
    meta = doc.get("meta") or {}
    plain = {k: _meta_plain(meta.get(k)) for k in ("authors", "affiliations")}
    nb = author_numbering(plain)
    part = _meta_plain(meta.get("prose-part"))
    blocks = doc.get("blocks") or []

    def authors_div(b) -> bool:
        return isinstance(b, dict) and b.get("t") == "Div" and "prose-authors" in (b["c"][0][1] or [])

    def live(b) -> bool:
        return ["live", "true"] in (b["c"][0][2] or [])
    if in_text:
        at = next((i for i, b in enumerate(blocks) if authors_div(b)), None)
        # (LaTeX: marks in the author lines, those who contributed equally's or typed, are set in
        # LaTeX's own symbols: the template's prose-equal-marks)
        if latex and (equal_groups(plain, journal) or (at is not None and re.search("[†‡¶‖]", json.dumps(blocks[at], ensure_ascii=False)))):
            doc = {**doc, "meta": {**meta, "prose-equal-marks": {"t": "MetaBool", "c": True}}}
        if at is not None:
            return authors_first(doc, at, title_block)
        if part == "supplement" or not nb["authors"]:
            return doc
        block = author_block(meta, author_style(journal))
        return authors_first({**doc, "blocks": [block, *blocks]}, 0, title_block) if block else doc
    # (the template's own title block prints Document Info's: the block left out, and the typed
    # lines where there are authors in Document Info, except a dissertation's, which keeps them)
    out = [b for b in blocks if not (authors_div(b) and (live(b) or (nb["authors"] and not j.get("thesis"))))]
    new_meta = meta
    if nb["emails"] and not j.get("thesis"):
        lead = AUTHOR_BLOCK_STYLE["correspondenceMany" if len(nb["emails"]) > 1 else "correspondence"]
        inl = _words(lead.rstrip())
        for i, e in enumerate(nb["emails"]):
            inl += ([{"t": "Str", "c": ","}] if i else []) + [{"t": "Space"}, {"t": "Link", "c": [["", [], []], [{"t": "Str", "c": e}], [f"mailto:{e}", ""]]}]
        new_meta = {**meta, "prose-correspondence": {"t": "MetaInlines", "c": inl}}
    if not j.get("thesis"):
        new_meta = equal_meta(new_meta, journal, latex)
    if len(out) == len(blocks) and new_meta is meta:
        return doc
    return {**doc, "meta": new_meta, "blocks": out}


# LaTeX's own for the marks (text or math mode alike: the classes raise them in either)
LATEX_MARK = {"†": r"\ensuremath{\dagger}", "‡": r"\ensuremath{\ddagger}", "§": r"\S{}", "¶": r"\P{}", "‖": r"\ensuremath{\Vert}",
              "#": r"\#", "*": r"\ensuremath{\ast}", "☯": r"\Yinyang{}"}   # (☯: PLOS's, marvosym, which its template loads)


def _latex_mark(mark: str) -> str:
    return "".join(LATEX_MARK.get(ch, ch) for ch in mark)


def equal_groups(plain: dict, journal: str) -> list:
    """The equal-contribution notes a journal prints for these authors (plain metadata)."""
    from .journals import equal_policy
    return author_numbering(plain, equal_policy(journal))["notes"]


def equal_meta(meta: dict, journal: str, latex: bool = False) -> dict:
    """The metadata with the equal-contribution marks, for a journal that prints the authors in its
    own title block (the pages' screen.typ, Word's prose.lua word_front, the LaTeX classes): each
    marked author's "equal-mark" (a symbol after the corresponding author's *) or "equal-number" (a
    number among the affiliations'), "equal-first" on the group's first author and "equal-group"
    (1, 2…: the group's order), and "prose-equal-notes" [{mark, text, group, number, names}] in
    order; "prose-equal-before" when they go before the correspondence line (numbers, or the
    journal's "place"). LaTeX: the marks as LaTeX. The metadata as
    it is when no group has two authors, so such a document prints as before."""
    from .journals import equal_policy
    plain = {k: _meta_plain(meta.get(k)) for k in ("authors", "affiliations")}
    nb = author_numbering(plain, equal_policy(journal))
    if not nb["notes"]:
        return meta
    people = {p["index"]: p for p in nb["authors"]}

    def mark_value(mark: str) -> dict:
        return {"t": "MetaInlines", "c": [{"t": "RawInline", "c": ["latex", _latex_mark(mark)]} if latex else {"t": "Str", "c": mark}]}
    group_of = {i: k + 1 for k, n in enumerate(nb["notes"]) for i in n["members"]}
    first = {n["members"][0] for n in nb["notes"]}
    authors = meta.get("authors") or {}
    items = []
    for index, a in enumerate(authors.get("c") or []):
        p = people.get(index)
        if not (p and p["equal"]) or not isinstance(a, dict) or a.get("t") != "MetaMap":
            items.append(a)
            continue
        c = {**a["c"], ("equal-number" if p["equal_number"] else "equal-mark"): mark_value(p["equal"]),
             "equal-group": {"t": "MetaString", "c": str(group_of[index])}}
        if index in first:
            c["equal-first"] = {"t": "MetaBool", "c": True}
        items.append({"t": "MetaMap", "c": c})
    notes = [{"t": "MetaMap", "c": {"mark": mark_value(n["mark"]), "text": {"t": "MetaInlines", "c": _words(n["text"])},
                                     "group": {"t": "MetaString", "c": str(k + 1)},
                                     "names": {"t": "MetaInlines", "c": _words(_and_join([people[i]["name"] for i in n["members"]]))},
                                     **({"number": {"t": "MetaBool", "c": True}} if n["number"] else {})}}
             for k, n in enumerate(nb["notes"])]
    out = {**meta, "authors": {"t": "MetaList", "c": items}, "prose-equal-notes": {"t": "MetaList", "c": notes}}
    if nb["notes"][0]["before"]:
        out["prose-equal-before"] = {"t": "MetaBool", "c": True}
    return out


def json_to_typst(doc: dict, journal: str, variables: dict, refs_path: str | None = None, csl: str | None = None,
                  cwd: str | None = None, numbering: str = "off", ragged: bool = False) -> str:
    """Typst source for the pages on screen and for PDF (one template for every journal).
    numbering: headings numbered ("on") or not ("off"), as for the filter's prose-numbering."""
    doc = authors_once(with_columns(doc, journal), journal, title_block=True)
    args =["-f", "json", "-t", "typst", f"--lua-filter={INDEX}", f"--lua-filter={FILTER}", f"--template={typst_template(journal)}",
            *journal_meta(journal), *thesis_args(journal), "-M", f"prose-numbering={numbering}"]
    if numbering == "on":
        args += ["-V", "numbered-headings=true"]
    if ragged:   # (left-aligned throughout: Layout ▸ Justify Text off)
        args += ["-V", "ragged=true", "-M", "prose-ragged=true"]
    for k, v in variables.items():
        if v is True:
            args += ["-V", f"{k}=true"]
        elif v not in (None, False, ""):
            args += ["-V", f"{k}={v}"]
    args += citation_args(refs_path, csl, per_chapter=bool(thesis_args(journal)))
    args.append(f"--lua-filter={LONGWORDS}")
    return run(args, json.dumps(doc), cwd=cwd).decode("utf-8")


def json_to_docx(doc: dict, out: str, journal: str, refs_path: str | None = None, csl: str | None = None,
                 cwd: str | None = None, numbering: str = "off", ragged: bool = False, hyphenate: bool = False) -> None:
    """A Word file: figures as PNG copies at their true width, comments and tracked changes kept;
    numbered headings ("on") carry their numbers as text, as Word shows them."""
    from .journals import journal as get
    doc = authors_once(with_columns(doc, journal), journal)
    args = ["-f", "json", "-t", "docx", f"--lua-filter={INDEX}", f"--lua-filter={FILTER}", "-o", out, *journal_meta(journal), *thesis_args(journal),
            "-M", f"prose-numbering={numbering}"]
    if numbering == "on":
        args.append("--number-sections")
    if ragged:
        args += ["-M", "prose-ragged=true"]
    if hyphenate:   # (Layout ▸ Hyphenate on: the typed author lines marked "Don't hyphenate", prose.lua)
        args += ["-M", "prose-hyphenate=true"]
    # (the journal's paper and margins, in twips, for a landscape page's section: prose.lua)
    j = get(journal)
    from .journals import PAPERS
    paper, mm = PAPERS[j["paper"]], j["page"]["margin_mm"]
    tw = lambda v: str(int(round(float(v) * 1440 / 25.4)))   # noqa: E731
    args += ["-M", "prose-word-page=" + " ".join([tw(paper["width_mm"]), tw(paper["height_mm"]), tw(mm["top"]), tw(mm["right"]),
                                                  tw(mm["bottom"]), tw(mm["left"])])]
    ref = j.get("word") or os.path.join(TEMPLATES, "word", f"reference-{j['paper']}.docx")
    if os.path.exists(ref):
        args.append(f"--reference-doc={ref}")
    args += citation_args(refs_path, csl, per_chapter=bool(thesis_args(journal)))
    run(args, json.dumps(doc), cwd=cwd)


def json_to_latex(doc: dict, journal: str, variables: dict, cwd: str | None = None,
                  refs_path: str | None = None, csl: str | None = None, numbering: str = "off", ragged: bool = False) -> str:
    """LaTeX in the journal's own template, citing with natbib and BibTeX. With refs_path (CSL
    JSON) and csl, citations and the reference list are written out in the journal's style instead,
    exactly as on prose's pages: for a journal with no BibTeX style of its own. numbering: headings
    numbered ("on", whatever the journal's class would do: as prose's pages show them) or not ("off")."""
    doc = authors_once(with_columns(doc, journal), journal, title_block=True, latex=True)
    thesis = thesis_args(journal)
    cite = citation_args(refs_path, csl, per_chapter=bool(thesis)) if refs_path else [f"--lua-filter={CITEFORMS}", "--natbib"]
    args = ["-f", "json", "-t", "latex", f"--lua-filter={INDEX}", f"--lua-filter={FILTER}", f"--template={template(journal, 'journal.latex')}", *cite,
            *journal_meta(journal), *thesis, "-M", f"prose-numbering={numbering}"]
    if thesis:   # (chapters: \\chapter)
        args.append("--top-level-division=chapter")
    if ragged:
        args += ["-M", "prose-ragged=true"]
    if variables.get("hyphenate"):   # (Layout ▸ Hyphenate on: the title, the authors and the headings still not, prose.lua)
        args += ["-M", "prose-hyphenate=true"]
    for k, v in variables.items():
        if v is True:
            args += ["-V", f"{k}=true"]
        elif v not in (None, False, ""):
            args += ["-V", f"{k}={v}"]
    # (long words given places to break, after the references; tables wider than the journal's text
    # area, as prose's page has it, set in columns that wrap: longwords.lua)
    from .journals import journal as get
    pg = get(journal).get("page") or {}
    if pg.get("width_mm") and isinstance(pg.get("margin_mm"), dict):
        args += ["-M", "prose-text-width-mm={:g}".format(float(pg["width_mm"]) - float(pg["margin_mm"]["left"]) - float(pg["margin_mm"]["right"]))]
    args.append(f"--lua-filter={LONGWORDS}")
    from .indexing import with_index_package   # (an index: imakeidx in the preamble, indexing.py)
    tex = bibliography_in_place(run(args, json.dumps(doc), cwd=cwd).decode("utf-8"), keep_heading=journal in LIST_WITHOUT_HEADING)
    return with_index_package(tex, bool(thesis))


# The journals whose class prints the reference list with no heading of its own (pnas-new.cls:
# \bibsection empty): the document's References heading stays, the list straight under it
LIST_WITHOUT_HEADING = {"pnas"}


_BIBLIOGRAPHY = re.compile(r"^[ \t]*\\bibliography\{[^}]*\}[ \t]*\n", re.M)
_REFS_HEADING = re.compile(r"^%prose-references-begin\n.*?^%prose-references-end\n?", re.M | re.S)


def bibliography_in_place(tex: str, keep_heading: bool = False) -> str:
    """LaTeX citing with BibTeX: the reference list starts a new page, and prints once. The class
    prints the list, under its own heading, where \\bibliography is (the template has it at the
    end); the document's References heading (marked by prose.lua) gives its place: the
    \\bibliography goes there, in place of the heading, so the PDF has one References heading, the
    list under it, and what the document has after it (figure legends, tables) after it again.
    keep_heading: the class's list has no heading (PNAS's): the document's heading stays, the list
    under it. Either way a \\clearpage before it (none where the template has one: Science's), which in two
    columns starts a new page and at a page's top adds none. A document citing nothing has no
    \\bibliography: its heading stays as it is."""
    bib = _BIBLIOGRAPHY.search(tex)
    marked = _REFS_HEADING.search(tex)
    if not bib:
        return _REFS_HEADING.sub(lambda m: m.group(0).replace("%prose-references-begin\n", "").replace("%prose-references-end\n", "").replace("%prose-references-end", ""), tex)
    line = bib.group(0).strip()
    if marked and marked.start() < bib.start():
        tex = tex[:bib.start()] + tex[bib.end():]
        heading = ""
        if keep_heading:
            heading = marked.group(0).replace("%prose-references-begin\n", "").replace("%prose-references-end\n", "").replace("%prose-references-end", "")
            heading = heading.rstrip("\n") + "\n"
        return tex[:marked.start()] + "\\clearpage\n" + heading + line + "\n" + tex[marked.end():]
    before = tex[:bib.start()].rstrip()
    last = before.splitlines()[-1].split("%")[0].strip() if before else ""
    if last != "\\clearpage":
        tex = tex[:bib.start()] + "\\clearpage\n" + tex[bib.start():]
    return tex


def csljson_to_bibtex(items: list[dict]) -> str:
    """A reference list (CSL JSON) as BibTeX, for LaTeX export."""
    return run(["-f", "csljson", "-t", "bibtex"], json.dumps(items)).decode("utf-8")


def bibtex_to_csljson(text: str) -> list[dict]:
    """BibTeX as CSL JSON, as pandoc reads it (a reference manager's reading, for tests). Not for
    bringing references in: pandoc's reader sentence-cases every word of a title that isn't in braces
    ("California" becomes "california"); prose reads BibTeX with bibtexin.read."""
    return json.loads(run(["-f", "bibtex", "-t", "csljson"], text) or b"[]")
