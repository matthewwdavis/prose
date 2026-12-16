"""What every built-in journal makes prose do, as one JSON snapshot: the journal tables and
journal_meta/public() for each, the Typst variables, the LaTeX package of a sample, the Word
export of a sample (document.xml and styles.xml), Check for Submission's findings on a sample, the
reference styles' corrections, the measured Word layouts and the publishers' LaTeX files.

Taken before the journals moved into journal files (labapp/builtin_journals, 2026-11-17; at dcd28e8, then
again at main a1fef76 with journal-groups' publishers) and kept as
tests/data/journal_snapshot.json; tests/test_journal_snapshot.py makes it again and compares, so
the files give exactly what the hand-kept Python tables gave.

    python tests/journal_snapshot.py --write      # take the snapshot again (a deliberate change)
    python tests/journal_snapshot.py --compare    # say what differs, journal by journal

Run with PYTHONPATH at the project root; it sets PROSE_HOME and PROSE_CACHE to a scratch folder.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "tests", "data", "journal_snapshot.json")
SAMPLE = os.path.join(ROOT, "editor", "tests", "fixtures", "sample.md")
NODE = os.path.join(os.path.dirname(sys.executable), "node")
REFS = [{"id": "smith2020", "type": "article-journal", "title": "A made-up paper", "author": [{"family": "Smith", "given": "Alice"}],
         "issued": {"date-parts": [[2020]]}, "container-title": "Journal of Examples", "volume": "12", "page": "34-56"},
        {"id": "jones2019", "type": "book", "title": "A made-up book", "author": [{"family": "Jones", "given": "Bob"}],
         "issued": {"date-parts": [[2019]]}, "publisher": "Example Press"}]
STYLES = {"normal": {"font": "Arial", "size": 11}, "h1": {"font": "Georgia"}, "caption": {"size": 9}}
LOOK = {"h1-color": "#204080", "title-align": "left", "caption-font": "Helvetica", "caption-size": 9}
META = {"title": {"t": "MetaInlines", "c": [{"t": "Str", "c": "A"}, {"t": "Space"}, {"t": "Str", "c": "short"}, {"t": "Space"},
                                            {"t": "Str", "c": "title"}]}}


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class _Paths:
    """Absolute paths written as <ROOT>, <HOME>, <CACHE>, <TMP> so the snapshot is the same anywhere."""

    def __init__(self, **roots):
        self.roots = sorted(((v, f"<{k}>") for k, v in roots.items() if v), key=lambda r: -len(r[0]))

    def __call__(self, value):
        if isinstance(value, str):
            for path, name in self.roots:
                value = value.replace(path, name)
                real = os.path.realpath(path)
                if real != path:
                    value = value.replace(real, name)
            if os.sep == "\\":   # (Windows: the rest of such a path with "/", as the snapshot, taken on a Mac, has it)
                value = re.sub(r"(<(?:ROOT|HOME|CACHE|TMP)>)([^\s\"'<>]*)", lambda m: m.group(1) + m.group(2).replace("\\", "/"), value)
            return value
        if isinstance(value, dict):
            return {self(k): self(v) for k, v in value.items()}
        if isinstance(value, (list, tuple)):
            return [self(v) for v in value]
        return value


def editor_json() -> dict:
    from prose import pandoc_io
    with open(SAMPLE, encoding="utf-8") as fh:
        pd = pandoc_io.md_to_json(fh.read())
    out = subprocess.run([NODE, os.path.join(ROOT, "editor", "tools", "render-json.mjs")], input=json.dumps(pd),
                         capture_output=True, text=True, encoding="utf-8", check=True).stdout
    return json.loads(out)


def tables(p) -> dict:
    """journals.py's tables and what each of its functions gives for every journal."""
    from prose import cslpatch, exporting, journals, templatefiles
    keys = list(journals.JOURNALS)
    out = {"keys": keys, "public": p(journals.public()), "journals": p(journals.JOURNALS), "house": p(journals.HOUSE),
           "placeholders": journals.placeholders(), "default": journals.DEFAULT, "general": journals.GENERAL,
           "csl_overrides": cslpatch.overrides(), "layouts": exporting.word_layouts(), "apa": p(journals.APA_CSL)}
    for name in ("SETUP", "FIGURE_REFS", "LEGENDS", "SUPPLEMENT", "HOUSE_STYLE", "HOUSE_FROM", "ABBREVIATIONS", "TABLE_NOTES",
                 "COVER_LETTER", "STRUCTURE", "DEFAULT_SUBMISSION", "SUBMISSION", "STATEMENTS", "STATEMENT_SOURCES", "LIMITS",
                 "PAPERS", "STYLES", "TEXT", "MOSAIC"):
        out[name] = p(getattr(journals, name))
    out["NUMBERED_HEADINGS"] = sorted(journals.NUMBERED_HEADINGS)
    each = {}
    for k in keys:
        j = journals.JOURNALS[k]
        each[k] = p({
            "mosaic_name": journals.mosaic_name(k), "has_latex": journals.has_latex(k), "latex_provisional": journals.latex_provisional(k),
            "citation_format": journals.citation_format(j.get("csl")), "cover_letter": journals.cover_letter(k),
            "table_notes": journals.table_notes(k), "house_style": journals.house_style(k), "supplement": journals.supplement_spec(k),
            "submission": journals.submission_rules(k), "statements": journals.statement_forms(k),
            "figure_refs": journals.figure_refs(k, j["label"]), "legend_style": journals.legend_style(k, j["label"], j["bar"]),
            "heading_numbering": journals.heading_numbering({"journal": k}),
            "template_spec": templatefiles.spec_of(k), "template_status": templatefiles.status(k),
            "template_variables": templatefiles.variables(k), "layout_for": exporting.layout_for(k),
            "csl_sha": _sha(open(j["csl"], "rb").read()) if j.get("csl") and os.path.isfile(j["csl"]) else None,
            # (sorted: typst_variables goes through a set of style names, whose order changes run to run)
            "typst": {f"{'submission' if sub else 'screen'}{'+styles' if styles else ''}":
                      dict(sorted(journals.typst_variables(k, sub, styles, running_head="Smith et al. A short title", look=LOOK).items()))
                      for sub in (False, True) for styles in (None, STYLES)},
            "running_head": journals.running_head(META),
        })
    out["each"] = each
    return out


def latex(ws, data, p) -> dict:
    """Each journal's LaTeX package of the sample (no PDF): manuscript.tex, and every file's hash."""
    from prose import exporting
    out = {}
    for k in __import__("prose.journals", fromlist=["JOURNALS"]).JOURNALS:
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "m.zip")
            try:
                res = exporting.export_latex(ws, json.loads(json.dumps(data["pandoc"])), {"journal": k, "cites": True}, REFS, path,
                                             build_pdf=False)
            except Exception as exc:   # noqa: BLE001 (a journal whose export stops: what it says is the snapshot)
                out[k] = {"error": p(f"{type(exc).__name__}: {exc}")}
                continue
            with zipfile.ZipFile(path) as z:   # (closed before its folder goes: Windows keeps an open file)
                out[k] = {"result": p({x: v for x, v in res.items() if x != "log"}),
                          "tex": p(z.read("manuscript/manuscript.tex").decode("utf-8")),
                          # (the figures are the sample's, made afresh each run: their names only)
                          "files": {n: None if "/figures/" in n else _sha(z.read(n)) for n in sorted(z.namelist())
                                    if not n.endswith("manuscript.tex")}}
    return out


def word(ws, data, p) -> dict:
    """Each journal's Word export of the sample: document.xml and styles.xml (their hashes, and the
    text of styles.xml, which is short)."""
    from prose import exporting
    out = {}
    for k in __import__("prose.journals", fromlist=["JOURNALS"]).JOURNALS:
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "m.docx")
            try:
                exporting.export_docx(ws, json.loads(json.dumps(data["pandoc"])), {"journal": k, "cites": True}, REFS, path)
            except Exception as exc:   # noqa: BLE001
                out[k] = {"error": p(f"{type(exc).__name__}: {exc}")}
                continue
            with zipfile.ZipFile(path) as z:   # (closed before its folder goes: Windows keeps an open file)
                doc, styles = z.read("word/document.xml"), z.read("word/styles.xml")
            out[k] = {"document.xml": _sha(p(doc.decode("utf-8")).encode("utf-8")), "styles.xml": _sha(p(styles.decode("utf-8")).encode("utf-8"))}
    return out


def check(public: dict) -> dict:
    """Check for Submission (editor/src/check.js) on the sample, for every journal."""
    script = os.path.join(ROOT, "tests", "journal_snapshot_check.mjs")
    out = subprocess.run([NODE, script], input=json.dumps(public), capture_output=True, text=True, encoding="utf-8", check=True, cwd=ROOT).stdout
    return json.loads(out)


def snapshot() -> dict:
    scratch = tempfile.mkdtemp(prefix="prose-journal-snapshot-")
    os.environ["PROSE_HOME"] = os.path.join(scratch, "home")
    os.environ["PROSE_CACHE"] = os.path.join(scratch, "cache")
    os.environ["LABAPP_JOURNALS"] = os.path.join(scratch, "home", "journals.json")
    # (taken without the publisher's files, as on a computer that hasn't fetched them: PROSE_TEMPLATES,
    # set for the tests that use this computer's copies, would give four journals' LaTeX exports
    # their classes and change the snapshot with where it's run)
    os.environ.pop("PROSE_TEMPLATES", None)
    sys.path.insert(0, ROOT)
    import typst

    import prose.workspace
    from prose import journals
    from prose.render import Renderer
    p = _Paths(ROOT=ROOT, HOME=os.environ["PROSE_HOME"], CACHE=os.environ["PROSE_CACHE"], TMP=scratch)
    ws = prose.workspace.Workspace()
    src = os.path.join(scratch, "fig.typ")
    with open(src, "w") as fh:
        fh.write('#set page(width: 180mm, height: 120mm, margin: 0pt)\n#rect(width: 100%, height: 100%, fill: luma(220))')
    with open(os.path.join(ws.assets, "0123abcd.pdf"), "wb") as fh:
        fh.write(typst.compile(src, format="pdf"))
    ws.renderer = Renderer(ws)
    data = editor_json()
    out = {"tables": tables(p)}
    out["latex"] = latex(ws, data, p)
    out["word"] = word(ws, data, p)
    out["check"] = check(journals.public())
    ws.close()
    return out


def differences(a, b, path="", out=None, limit=60):
    out = [] if out is None else out
    if len(out) >= limit:
        return out
    if isinstance(a, dict) and isinstance(b, dict):
        if list(a) != list(b) and set(a) == set(b):
            out.append(f"{path}: the same keys in another order")
        for k in list(dict.fromkeys([*a, *b])):
            if k not in a or k not in b:
                out.append(f"{path}/{k}: only {'after' if k in b else 'before'}")
            else:
                differences(a[k], b[k], f"{path}/{k}", out, limit)
    elif isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
        for i, (x, y) in enumerate(zip(a, b)):
            differences(x, y, f"{path}[{i}]", out, limit)
    elif a != b or type(a) is not type(b):
        out.append(f"{path}: {json.dumps(a, ensure_ascii=False)[:160]} -> {json.dumps(b, ensure_ascii=False)[:160]}")
    return out


def main() -> int:
    got = snapshot()
    text = json.dumps(got, indent=1, ensure_ascii=False) + "\n"
    if "--write" in sys.argv:
        os.makedirs(os.path.dirname(OUT), exist_ok=True)
        with open(OUT, "w", encoding="utf-8") as fh:
            fh.write(text)
        print(f"wrote {OUT} ({len(text) // 1024} KB)")
        return 0
    with open(OUT, encoding="utf-8") as fh:
        before = fh.read()
    if before == text:
        print("identical: byte for byte")
        return 0
    for line in differences(json.loads(before), got):
        print(line)
    return 1


if __name__ == "__main__":
    sys.exit(main())
