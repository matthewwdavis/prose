#!/usr/bin/env python3
"""One-off (2026-11-17): every built-in journal's data, from the hand-kept tables it was spread over,
into one journal file each (labapp/builtin_journals/<key>.json, docs/journal-format.md).

It read, from a checkout of prose at the commit before the move (dcd28e8) and of labapp at dde96de:
  prose/journals.py           SETUP, FIGURE_REFS, LEGENDS, SUPPLEMENT, HOUSE_STYLE, HOUSE_FROM,
                              ABBREVIATIONS, TABLE_NOTES, COVER_LETTER, STRUCTURE, SUBMISSION,
                              STATEMENTS, NUMBERED_HEADINGS, and the comments beside each entry
                              (kept as each section's "evidence")
  prose/journal_limits.json, prose/journal_front_matter.json
  prose/templates/<key>/template.json, house.json; templates/csl/overrides.json;
  templates/word/layouts.json
  labapp/journals.py          JOURNALS, RULES (figure sizes and rules)

    python tools/convert_journals.py OLD_PROSE_CHECKOUT OLD_LABAPP_CHECKOUT OUT_FOLDER

Kept for the record of how the files were made; the files are the source from now on.
"""
from __future__ import annotations

import ast
import hashlib
import importlib.util
import io
import json
import os
import sys
import tokenize

MAINTAINERS = [{"name": "Matthew Davis", "github": "matthewwdavis"}]
SECTION_TABLES = [   # (journals.py table, the journal file's section)
    ("FIGURE_REFS", "figure_refs"), ("LEGENDS", "legends"), ("SUPPLEMENT", "supplement"), ("HOUSE_STYLE", "house_style"),
    ("HOUSE_FROM", "house_style_from"), ("ABBREVIATIONS", "abbreviations"), ("TABLE_NOTES", "table_notes"),
    ("COVER_LETTER", "cover_letter"), ("STRUCTURE", "structure"), ("SUBMISSION", "submission"), ("STATEMENTS", "statements"),
]
HOUSE_KINDS = {"biorxiv_house": "house", "ucdavis_dissertation": "thesis", "cover_letter": "letter"}


def load(path: str, name: str):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


def comments_by_entry(path: str, tables: list[str]) -> tuple[dict, dict]:
    """{table: {key: [comment, ...]}} for each entry of each top-level dict, and {table: the
    comment block just above it}. A comment belongs to the entry whose lines it is on, or the next
    entry when it stands on its own line between two."""
    src = open(path, encoding="utf-8").read()
    tree = ast.parse(src)
    comments: list[tuple[int, str, bool, int]] = []   # (line, text, alone on its line, its indent)
    lines = src.splitlines()
    for tok in tokenize.generate_tokens(io.StringIO(src).readline):
        if tok.type == tokenize.COMMENT:
            alone = lines[tok.start[0] - 1].strip().startswith("#")
            comments.append((tok.start[0], tok.string.lstrip("#").strip(), alone, tok.start[1]))
    out, heads = {}, {}
    for node in tree.body:
        target = node.targets[0] if isinstance(node, ast.Assign) else node.target if isinstance(node, ast.AnnAssign) else None
        if not isinstance(target, ast.Name) or target.id not in tables or not isinstance(node.value, ast.Dict):
            continue
        d = node.value
        entries: dict = {}
        prev_end, prev_key = d.lineno, None
        for k, v in zip(d.keys, d.values):
            key = ast.literal_eval(k)
            got = []
            for line, text, alone, col in comments:
                if prev_end < line < k.lineno and alone and col > k.col_offset and prev_key is not None:
                    entries[prev_key].append(text)   # (indented under the entry before: a note on it)
                elif prev_end < line <= v.end_lineno:
                    got.append(text)
            entries[key] = got
            prev_end, prev_key = v.end_lineno, key
        out[target.id] = entries
        # (the block above the table: its method)
        block, line = [], node.lineno - 1
        by_line = {c[0]: c[1] for c in comments if c[2] and c[3] == 0}
        while line in by_line:
            block.insert(0, by_line[line])
            line -= 1
        heads[target.id] = " ".join(block)
    return out, heads


def joined(parts: list[str]) -> list[str]:
    """Comment lines as sentences: a comment that runs on over several lines made one."""
    out: list[str] = []
    for p in parts:
        if out and out[-1] and not out[-1].endswith((")", ".", ";", ":")) and p and p[0].islower():
            out[-1] += " " + p
        else:
            out.append(p)
    return [p for p in out if p]


def sha(path: str) -> str:
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


def part(entry: list) -> dict:
    """A STRUCTURE part [kind, name, {options}] as the file has it: {"kind", "name", ...options}."""
    return {"kind": entry[0], "name": entry[1], **(entry[2] if len(entry) > 2 else {})}


def structure_of(spec: dict | None) -> dict | None:
    if spec is None:
        return None
    return {k: ([part(e) for e in v] if k in ("front", "body", "back") else v) for k, v in spec.items()}


def main(old_prose: str, old_labapp: str, out_dir: str) -> None:
    sys.path.insert(0, old_prose)
    sys.path.insert(0, old_labapp)
    os.environ.setdefault("PROSE_HOME", os.path.join(out_dir, ".scratch-home"))
    os.environ.setdefault("LABAPP_JOURNALS", os.path.join(out_dir, ".scratch-home", "journals.json"))
    import prose.journals as J  # noqa: E402 (the old tables)
    table = load(os.path.join(old_labapp, "labapp", "journals.py"), "old_labapp_journals")
    P = os.path.join(old_prose, "prose")
    T = os.path.join(P, "templates")
    limits = json.load(open(os.path.join(P, "journal_limits.json"), encoding="utf-8"))
    front = json.load(open(os.path.join(P, "journal_front_matter.json"), encoding="utf-8"))
    layouts = json.load(open(os.path.join(T, "word", "layouts.json"), encoding="utf-8"))
    overrides = json.load(open(os.path.join(T, "csl", "overrides.json"), encoding="utf-8"))
    fetch_csl = open(os.path.join(old_prose, "tools", "fetch_csl.py"), encoding="utf-8").read()
    csl_ids = ast.literal_eval(fetch_csl[fetch_csl.index("STYLES = {") + 9: fetch_csl.index("}", fetch_csl.index("STYLES = {")) + 1])
    notes, heads = comments_by_entry(os.path.join(P, "journals.py"), [t for t, _ in SECTION_TABLES])
    figs = {j["name"]: j for j in table.JOURNALS}
    fig_comments, _ = ({}, {})
    os.makedirs(out_dir, exist_ok=True)
    keys = [*J.SETUP, *[k for k in J.HOUSE if not J.HOUSE[k].get("_user")], J.GENERAL]
    index = []
    for key in keys:
        house = J.HOUSE.get(key)
        kind = "general" if key == J.GENERAL else HOUSE_KINDS.get(key, "journal") if house else "journal"
        if kind == "journal":
            name, publisher, paper, label, bar = J.SETUP[key]
        elif kind == "general":
            name, publisher, paper, label, bar = "General (no journal)", "", "a4", "Figure", False
        else:
            name, publisher, paper, label, bar = house["name"], house.get("publisher", "In house"), house.get("paper", "letter"), \
                house.get("label", "Figure"), bool(house.get("bar"))
        fm = front["journals"].get(key) or {}
        lim = limits.get(key)
        checked = max([d for d in (fm and front.get("checked"), lim and lim.get("checked")) if d] or ["2026-11-16"])
        j: dict = {"format": 1, "id": key, "name": name, "version": "1.0.0", "kind": kind, "publisher": publisher}
        j["verified"] = {"status": "verified", "by": "prose (built in)", "date": checked}
        j["maintainers"] = MAINTAINERS
        j["page"] = {"paper": paper, **({"margin_mm": house["margin_mm"]} if house and "margin_mm" in house else {})}
        j["captions"] = {"label": label, "bar": bar}
        text = {}
        if house:
            for src, dst in (("styles", "styles"), ("leading_em", "leading_em"), ("look", "look")):
                if src in house:
                    text[dst] = house[src]
            if "numbered-headings" in house:
                text["numbered_headings"] = bool(house["numbered-headings"])
        elif key in J.NUMBERED_HEADINGS:
            text["numbered_headings"] = True
        if text:
            j["text"] = text
        for tname, section in SECTION_TABLES:
            tab = getattr(J, tname)
            if section == "structure" and house:
                value = house.get("structure")
            elif section == "house_style" and house:
                value = house.get("house_style")
            else:
                if key not in tab:
                    continue
                value = tab[key]
            if value is None and section != "supplement":
                if key in tab:
                    j[section] = None
                continue
            value = json.loads(json.dumps(value))
            if section == "structure":
                value = structure_of(value)
            ev = joined(notes.get(tname, {}).get(key, []))
            if ev and isinstance(value, dict):
                value["evidence"] = ev
            j[section] = value
            if section == "figure_refs" and value is None:
                j[section] = None
        if lim:
            j["limits"] = lim
        # Reference style
        csl_file = f"{house.get('csl', 'general')}.csl" if house else f"{key}.csl"
        ref = {"csl": csl_ids.get(os.path.splitext(csl_file)[0]) or csl_ids.get(key), "file": csl_file}
        if key in overrides:
            ref["overrides"] = overrides[key]
        j["references"] = ref
        # LaTeX
        folder = os.path.join(T, key)
        spec_path = os.path.join(folder, "template.json")
        if os.path.isfile(spec_path):
            spec = json.load(open(spec_path, encoding="utf-8"))
            lx = {"template": "standard"}
            files = spec.get("files") or []
            classes = [f for f in [*files, *((spec.get("fetch") or {}).get("files") or {})] if f.endswith(".cls")]
            if spec.get("fetch") or classes:
                lx["template"] = "publisher"
            if house or spec.get("citations") == "csl" and not files:
                lx["template"] = "house" if house else lx["template"]
            if classes:
                lx["class"] = os.path.splitext(classes[0])[0]
            lx["wrapper"] = "journal.latex"
            for k2, v2 in spec.items():
                lx[k2] = {f: sha(os.path.join(folder, f)) for f in v2} if k2 == "files" else v2
            if os.path.isfile(os.path.join(folder, "SOURCE.md")):
                lx["source_notes"] = "SOURCE.md"
            j["latex"] = lx
        # Word
        word = {}
        if key in layouts:
            word["layout"] = layouts[key]
        if house and house.get("word"):
            word["reference_docx"] = house["word"]
        if house and house.get("word-header-placeholder"):
            word["header_placeholder"] = house["word-header-placeholder"]
        if word:
            j["word"] = word
        # In-house template's own files and switches
        if house:
            extra = {k2: house[k2] for k2 in ("starter", "typst", "thesis", "letter", "figure_fit_text") if k2 in house}
            if extra:
                j["house"] = extra
        # Figures (mosaic's table, and prose's figure sizes)
        mosaic_name = name if kind == "journal" else (house or {}).get("mosaic")
        if mosaic_name and mosaic_name in figs:
            f = json.loads(json.dumps(figs[mosaic_name]))
            fig = {"name": mosaic_name} if mosaic_name != name else {}
            fig.update(f if mosaic_name == name else {k2: v2 for k2, v2 in f.items() if k2 != "name"})
            fig.pop("name", None) if mosaic_name == name else None
            j["figures"] = fig
        elif kind == "general":
            j["figures"] = {"types": [{"name": "Text width", "width_mm": 160.0}], "listed": False}
        elif house and house.get("figure_widths_mm"):
            j["figures"] = {"types": [{"name": n[:1].upper() + n[1:], "width_mm": w} for n, w in house["figure_widths_mm"].items()],
                            "listed": False}
        # Sources and the record of reading the guidelines
        if fm:
            j["sources"] = fm.get("sources", [])
            rest = {k2: v2 for k2, v2 in fm.items() if k2 != "sources"}
            if rest:
                j["evidence"] = rest
        path = os.path.join(out_dir, f"{key}.json")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(json.dumps(j, indent=1, ensure_ascii=False) + "\n")
        index.append({"id": key, "file": f"{key}.json", "name": name, "kind": kind, "version": j["version"]})
    about = {
        "files": "One journal file per built-in journal (docs/journal-format.md). The apps list them in this order.",
        "limits": limits.get("_about"), "guidelines_reading": front.get("_how_to_read"), "guidelines_checked": front.get("checked"),
        "word_layout": layouts.get("_about"), "csl_overrides": overrides.get("_about"),
        **{section: heads.get(tname) for tname, section in SECTION_TABLES if heads.get(tname)},
        "figures": (table.__doc__ or "").strip(),
    }
    with open(os.path.join(out_dir, "index.json"), "w", encoding="utf-8") as fh:
        fh.write(json.dumps({"format": 1, "journals": index, "about": about}, indent=1, ensure_ascii=False) + "\n")
    print(f"{len(index)} journal files in {out_dir}")


if __name__ == "__main__":
    main(*sys.argv[1:4])
