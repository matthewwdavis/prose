"""LaTeX into prose: File ▸ Open with a .tex, its project folder or an Overleaf "Download Source"
zip (a new document; the LaTeX files are only read, never written), and LaTeX source pasted as text
(editor/src/latexio.js). pandoc reads the LaTeX: its \\input and \\include files, the document's own
\\newcommand macros, natbib's \\citep and \\citet, figures, tables and equations. Here what it read
becomes prose's own:

- \\label and \\ref: figures, tables, equations and headings get the ids prose's cross-references
  use (fig:growth becomes fig-growth), and \\ref, \\eqref, \\autoref and \\cref become cross-references,
  the "Figure~" written before one taken into it;
- numbered equations (equation, align) become prose's numbered equations, \\[…\\] unnumbered ones;
- each figure's picture is placed from the project's files (\\graphicspath too, and the extension
  LaTeX would find), at its true size and cropped as Insert ▸ Picture crops it;
- the .bib files it names become the document's references, and keys not in them are looked up in
  the person's libraries;
- a command pandoc doesn't know that has one argument keeps its words (\\gene{ABC1} → ABC1);
- what still couldn't come in (other commands and environments, files that aren't there, citations
  with no reference) is listed for the editor to show after opening.
"""
from __future__ import annotations

import json
import os
import re
import secrets
import shutil
import subprocess
import tempfile
import zipfile

from . import bibtexin, pandoc_io
from .tools import HIDDEN

TEX_EXTS = (".tex", ".ltx", ".latex")
# (a project's main file, by name, when several have \documentclass)
MAIN_NAMES = ("main", "manuscript", "paper", "ms", "article", "thesis", "dissertation", "document")
# (what \includegraphics{name} finds without an extension, in LaTeX's order)
PICTURE_EXTS = (".pdf", ".png", ".jpg", ".jpeg", ".eps", ".ps", ".svg", ".tif", ".tiff")
ZIP_LIMIT = 2 * 1024 ** 3   # (an Overleaf zip unpacked: at most 2 GB, 20,000 files)
ZIP_FILES = 20000

# Layout and set-up commands prose does its own way (the journal's look): not listed as left out
LAYOUT = {
    "maketitle", "centering", "raggedright", "raggedleft", "noindent", "indent", "newpage", "clearpage", "cleardoublepage",
    "pagebreak", "linebreak", "nopagebreak", "vspace", "hspace", "vfill", "hfill", "smallskip", "medskip", "bigskip",
    "bibliographystyle", "bibliography", "addbibresource", "printbibliography", "graphicspath", "linenumbers",
    "nolinenumbers", "doublespacing", "onehalfspacing", "singlespacing", "setstretch", "pagestyle", "thispagestyle",
    "pagenumbering", "setlength", "addtolength", "setcounter", "addtocounter", "hypersetup", "sloppy", "fussy",
    "FloatBarrier", "flushbottom", "raggedbottom", "tableofcontents", "listoffigures", "listoftables", "appendix",
    "date", "today", "frontmatter", "mainmatter", "backmatter", "protect", "relax", "par", "label", "phantomsection",
    "addcontentsline", "small", "footnotesize", "scriptsize", "tiny", "large", "Large", "LARGE", "huge", "Huge",
    "normalsize", "selectfont", "usetikzlibrary", "captionsetup", "geometry", "restoregeometry", "newgeometry",
    "bibpunct", "setcitestyle", "allowdisplaybreaks", "numberwithin", "renewcommand", "DeclareMathOperator",
    "begin{document}", "end{document}", "begin{center}", "end{center}", "nocite",
    # (a supplementary table's label set around its caption, as prose's own export writes it: prose.lua latex_part)
    "noalign", "def", "gdef", "ifcsname", "ifdefined",
}
# Commands whose one argument isn't text to keep (a note to oneself, a drawing): left out, and listed
NOT_TEXT = {"todo", "missingfigure", "marginnote", "marginpar", "listoftodos", "includepdf", "input", "include",
            "subfile", "import", "subimport", "fbox"} | LAYOUT


class LatexError(ValueError):
    """What prose says when there's no LaTeX it can open."""


# 1. Finding the manuscript ------------------------------------------------------------------------
def _tex_files(folder: str, depth: int = 3) -> list[str]:
    out = []
    base = folder.rstrip(os.sep).count(os.sep)
    for root, dirs, files in os.walk(folder):
        dirs[:] = [d for d in dirs if not d.startswith(".") and d != "__MACOSX"]
        if root.count(os.sep) - base >= depth:
            dirs[:] = []
        out += [os.path.join(root, f) for f in files if f.lower().endswith(TEX_EXTS) and not f.startswith("._")]
    return sorted(out)


def _head(path: str, n: int = 200_000) -> str:
    try:
        with open(path, "rb") as fh:
            return fh.read(n).decode("utf-8", "replace")
    except OSError:
        return ""


def find_main(folder: str) -> str | None:
    """A project folder's main .tex: the one with \\documentclass (and \\begin{document}), by its
    name (main.tex, manuscript.tex…), the folder's own name, else the largest; a folder with one
    .tex and no \\documentclass anywhere: that one."""
    files = _tex_files(folder)
    if not files:
        return None
    mains = [f for f in files if re.search(r"^[^%\n]*\\documentclass", _head(f), re.M)]
    if not mains:
        return files[0] if len(files) == 1 else None
    full = [f for f in mains if "\\begin{document}" in _head(f)] or mains
    stem = lambda f: os.path.splitext(os.path.basename(f))[0].lower()   # noqa: E731
    for name in (*MAIN_NAMES, os.path.basename(folder.rstrip(os.sep)).lower()):
        for f in full:
            if stem(f) == name:
                return f
    return max(full, key=lambda f: (-f.count(os.sep), os.path.getsize(f)))


def _zip_names(path: str) -> list[str]:
    try:
        with zipfile.ZipFile(path) as z:
            return z.namelist()
    except (OSError, zipfile.BadZipFile):
        return []


def is_source(path: str) -> bool:
    """A .tex, a folder with one in it (three folders deep at most), or a zip with one in it."""
    if os.path.isdir(path):
        return bool(_tex_files(path))
    low = path.lower()
    if low.endswith(TEX_EXTS):
        return os.path.isfile(path)
    if low.endswith(".zip"):
        return any(n.lower().endswith(TEX_EXTS) and "__MACOSX" not in n for n in _zip_names(path))
    return False


def extract_zip(path: str, dest: str) -> str:
    """An Overleaf zip unpacked into dest (prose's own folder; the zip is only read). Names that would
    land outside it (absolute, or with ..) and the Mac's __MACOSX copies are skipped. Returns the
    project's folder: dest, or the one folder everything is in."""
    try:
        z = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile) as exc:
        raise LatexError(f"“{os.path.basename(path)}” isn't a zip prose can read ({exc}).") from None
    with z:
        infos = [i for i in z.infolist() if not i.is_dir() and "__MACOSX" not in i.filename
                 and not os.path.basename(i.filename).startswith("._")]
        if len(infos) > ZIP_FILES or sum(i.file_size for i in infos) > ZIP_LIMIT:
            raise LatexError(f"“{os.path.basename(path)}” is too big to open (more than 2 GB or 20,000 files unpacked).")
        root = os.path.realpath(dest)
        for i in infos:
            parts = [p for p in re.split(r"[\\/]+", i.filename) if p not in ("", ".")]
            if not parts or ".." in parts or re.match(r"^[A-Za-z]:", i.filename) or i.filename.startswith(("/", "\\")):
                continue
            out = os.path.join(root, *parts)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            with z.open(i) as src, open(out, "wb") as dst:
                shutil.copyfileobj(src, dst)
    entries = [e for e in os.listdir(root) if not e.startswith(".")]
    if len(entries) == 1 and os.path.isdir(os.path.join(root, entries[0])):
        return os.path.join(root, entries[0])
    return root


def _guard_includes(folder: str) -> int:
    """In an unpacked zip (prose's own copy): \\input and \\include of files outside it (an absolute
    path, or ..) pointed at nothing, so a zip from someone else can't read this computer's files into
    the document. Returns how many."""
    n = 0
    bad = re.compile(r"(\\(?:input|include|subfile|includegraphics)\s*(?:\[[^\]]*\])?\s*\{)\s*((?:/|~|[A-Za-z]:[\\/]|\.\.)[^}]*)\}")
    for f in _tex_files(folder, depth=8):
        text = _head(f, 50_000_000)
        new, k = bad.subn(lambda m: m.group(1) + "prose-outside-the-project}", text)
        if k:
            n += k
            with open(f, "w", encoding="utf-8") as fh:
                fh.write(new)
    return n


# 2. Reading it with pandoc -------------------------------------------------------------------------
def _pandoc(args: list[str], data: str | None = None, cwd: str | None = None) -> tuple[dict, str]:
    """pandoc reading LaTeX: (its document as pandoc JSON, what it said about it)."""
    proc = subprocess.run([pandoc_io.pandoc_path(), "-f", "latex", "-t", "json", "--verbose", *args],
                          input=data.encode("utf-8") if data is not None else None, capture_output=True, cwd=cwd, **HIDDEN)
    said = proc.stderr.decode("utf-8", "replace")
    if proc.returncode != 0:
        msg = said.strip().splitlines()[-1] if said.strip() else f"pandoc exited with {proc.returncode}"
        if "decode" in msg.lower() or "utf-8" in msg.lower():
            msg = "its text isn't in UTF-8 (in your LaTeX editor, save it as UTF-8 first)"
        raise LatexError(f"prose couldn't read the LaTeX: {msg}")
    return json.loads(proc.stdout), said


NO_INCLUDE = re.compile(r"Could not load include file (\S+?) at (?:(\S+) )?line (\d+)")
NO_MATH = re.compile(r"Could not convert TeX math (.*?), rendering as TeX", re.S)


def parse_log(said: str) -> dict:
    """What pandoc said: {"skipped": [(snippet, file, line)], "missing": [(file, from, line)], "math": [tex]}.
    Packages and classes it looks for (.sty, .cls) aren't missing files."""
    skipped = []
    # (a skipped environment runs over several lines: each message up to the next one)
    for block in re.split(r"\n(?=\[(?:INFO|WARNING)\])", said):
        m = re.match(r"\[INFO\] Skipped '(.*)' at (?:(\S+) )?line (\d+)", block, re.S)
        if m:
            skipped.append((m.group(1), m.group(2) or "", int(m.group(3))))
    missing = [(f, at or "", int(line)) for f, at, line in NO_INCLUDE.findall(said)
               if not f.lower().endswith((".sty", ".cls", ".clo", ".cfg", ".def", ".bst", ".bbx", ".cbx"))]
    return {"skipped": skipped, "missing": missing, "math": [t.strip() for t in NO_MATH.findall(said)]}


def _command(snippet: str) -> tuple[str, bool]:
    """A skipped snippet's command or environment name, and whether it's a command with exactly one
    {argument}."""
    m = re.match(r"\\begin\s*\{([^}]+)\}", snippet)
    if m:
        return f"begin{{{m.group(1)}}}" if snippet.strip() == m.group(0) else m.group(1), False
    m = re.match(r"\\end\s*\{([^}]+)\}", snippet)
    if m:
        return f"end{{{m.group(1)}}}", False
    m = re.match(r"\\([A-Za-z@]+\*?)", snippet)
    if not m:
        return snippet[:20], False
    rest = snippet[m.end():].strip()
    one = bool(re.fullmatch(r"\{(?:[^{}]|\{[^{}]*\})*\}", rest))
    return m.group(1), one


# prose's own LaTeX sets each figure's picture in \makebox[\textwidth][c]{…} (prose.lua Figure), which
# pandoc leaves out, picture and all: read as its contents where every \makebox in the source is so
_MAKEBOX = re.compile(r"\\makebox\[\\(?:text|line)width\]\[c\]\{\\includegraphics")
_ANY_MAKEBOX = re.compile(r"\\makebox(?!\[[^\]]*\]\[[lrcs]\]\{)")


def _boxed_pictures(main: str | None, text: str | None) -> bool:
    try:
        src = text if text is not None else open(main, encoding="utf-8", errors="replace").read()
    except OSError:
        return False
    return bool(_MAKEBOX.search(src)) and not _ANY_MAKEBOX.search(src)


def read_source(main: str | None = None, text: str | None = None, scratch: str | None = None) -> tuple[dict, dict]:
    """pandoc's reading of a main .tex (its \\input files found from its folder) or of LaTeX text:
    (pandoc JSON, log). A command it doesn't know that has one {argument} wherever it's used is read
    again as its argument's words, from a definition prose adds in a file of its own (scratch); so is
    prose's own \\makebox round each picture (_boxed_pictures)."""
    cwd = os.path.dirname(os.path.abspath(main)) if main else None
    args = [os.path.basename(main)] if main else []
    pd, said = _pandoc(args, text, cwd)
    log = parse_log(said)
    kinds: dict[str, set] = {}
    for snippet, _f, _l in log["skipped"]:
        name, one = _command(snippet)
        kinds.setdefault(name, set()).add(one)
    keep = sorted(n for n, k in kinds.items() if k == {True} and n.rstrip("*") not in NOT_TEXT and not n.endswith("*"))
    boxed = "makebox" in kinds and _boxed_pictures(main, text)
    if keep or boxed:
        prelude = "".join(f"\\providecommand{{\\{n}}}[1]{{#1}}\n" for n in keep) + ("\\def\\makebox[#1][#2]#3{#3}\n" if boxed else "")
        own = tempfile.mkdtemp(prefix="prose-latex-", dir=scratch)
        try:
            path = os.path.join(own, "prose-prelude.tex")
            with open(path, "w", encoding="utf-8") as fh:
                fh.write(prelude)
            if main:
                pd, said = _pandoc([path, *args], None, cwd)
            else:
                pd, said = _pandoc([], prelude + "\n" + text, None)
        finally:
            shutil.rmtree(own, ignore_errors=True)
        log = parse_log(said)
        if not main:   # (the lines as pasted: the definitions ahead of them not counted)
            shift = prelude.count("\n") + 1
            log["skipped"] = [(sn, f, max(1, line - shift)) for sn, f, line in log["skipped"]]
    log["kept"] = keep
    return pd, log


# 3. What pandoc read, made prose's ------------------------------------------------------------------
def _walk(node, visit) -> None:
    """visit(dict) for every pandoc element, depth first."""
    if isinstance(node, dict):
        if "t" in node:
            visit(node)
        for v in node.values():
            if isinstance(v, (list, dict)):
                _walk(v, visit)
    elif isinstance(node, list):
        for v in node:
            if isinstance(v, (list, dict)):
                _walk(v, visit)


def _lists(node, visit) -> None:
    """visit(list) for every list in the document (the inline and block lists among them)."""
    if isinstance(node, list):
        visit(node)
        for v in node:
            if isinstance(v, (list, dict)):
                _lists(v, visit)
    elif isinstance(node, dict):
        for v in node.values():
            if isinstance(v, (list, dict)):
                _lists(v, visit)


LABEL = re.compile(r"\\label\s*\{([^}]*)\}")
PREFIXES = {"fig": ("fig", "figure", "subfig", "sfig"), "tbl": ("tab", "tbl", "table"), "eq": ("eq", "eqn", "equation", "eqs"),
            "sec": ("sec", "section", "subsec", "ssec", "ch", "chap", "chapter", "app", "appendix", "s")}
# (the word before a reference that is the reference's own: "Figure~\ref{x}")
REF_WORD = re.compile(r"(?:^|(?<=[\s(\[]))((?:Supplementary\s+)?(?:Fig(?:ure)?s?\.?|Tab(?:le)?s?\.?|Eq(?:uation|n)?s?\.?|Sec(?:tion|t)?s?\.?|Chapters?|Ch\.))[\s\u00a0~]*$", re.I)
ENVS = {"equation": True, "equation*": False, "align": True, "align*": False, "gather": True, "gather*": False,
        "multline": True, "multline*": False, "flalign": True, "flalign*": False, "eqnarray": True, "eqnarray*": False,
        "displaymath": False, "math": False}
INNER = {"align": "aligned", "flalign": "aligned", "eqnarray": "aligned", "gather": "gathered", "multline": "gathered"}


def _slug(label: str, kind: str) -> str:
    s = label.strip()
    for p in PREFIXES.get(kind, ()):
        m = re.match(rf"^{p}[:_.\-]", s, re.I)
        if m:
            s = s[m.end():]
            break
    s = re.sub(r"[^A-Za-z0-9]+", "-", s).strip("-").lower()
    return s or secrets.token_hex(3)


def _math_parts(tex: str) -> tuple[str, bool, list[str]]:
    """A displayed equation's LaTeX as prose keeps it (its environment taken off, align as aligned),
    whether LaTeX numbers it, and its labels."""
    labels = LABEL.findall(tex)
    body = LABEL.sub("", tex)
    body = re.sub(r"\\(?:nonumber|notag)\b", "", body)
    numbered = False
    m = re.fullmatch(r"\s*\\begin\{([a-z]+\*?)\}(.*)\\end\{\1\}\s*", body, re.S)
    if m and m.group(1) in ENVS:
        numbered = ENVS[m.group(1)]
        inner = INNER.get(m.group(1).rstrip("*"))
        body = f"\\begin{{{inner}}}{m.group(2)}\\end{{{inner}}}" if inner else m.group(2)
    body = "\n".join(line.rstrip() for line in body.strip().splitlines()).strip()
    return body, numbered or bool(labels), labels


def _block_lists(blocks: list, visit) -> None:
    """visit(list) for the document's lists of blocks: its own, and those in block quotes, lists and
    Divs (not a figure's or a table's insides)."""
    visit(blocks)
    for b in blocks:
        if not isinstance(b, dict):
            continue
        t = b.get("t")
        if t in ("Div",):
            _block_lists(b["c"][1], visit)
        elif t == "BlockQuote":
            _block_lists(b["c"], visit)
        elif t in ("BulletList", "OrderedList"):
            for item in (b["c"] if t == "BulletList" else b["c"][1]):
                _block_lists(item, visit)


def _is_blank(el) -> bool:
    return isinstance(el, dict) and el.get("t") in ("Space", "SoftBreak", "LineBreak")


def _split_display(blocks: list) -> None:
    """Paragraphs with a displayed equation among their words: the equation a paragraph of its own
    (prose's equations are blocks), the words before and after paragraphs either side."""
    i = 0
    while i < len(blocks):
        b = blocks[i]
        if isinstance(b, dict) and b.get("t") in ("Para", "Plain") and any(isinstance(x, dict) and x.get("t") == "Math"
                                                                         and x["c"][0]["t"] == "DisplayMath" for x in b["c"]):
            out, cur = [], []
            for x in b["c"]:
                if isinstance(x, dict) and x.get("t") == "Math" and x["c"][0]["t"] == "DisplayMath":
                    while cur and _is_blank(cur[-1]):
                        cur.pop()
                    if any(not _is_blank(y) for y in cur):
                        out.append({"t": b["t"], "c": cur})
                    out.append({"t": "Para", "c": [x]})
                    cur = []
                else:
                    cur.append(x)
            if any(not _is_blank(y) for y in cur):
                while cur and _is_blank(cur[0]):
                    cur.pop(0)
                out.append({"t": b["t"], "c": cur})
            if len(out) != 1 or out[0] is not b:
                blocks[i:i + 1] = out
                i += len(out)
                continue
        i += 1


def _citation(target: str, form: str) -> dict:
    mode = "SuppressAuthor" if form == "number" else "AuthorInText"
    c = {"t": "Cite", "c": [[{"citationId": target, "citationPrefix": [], "citationSuffix": [], "citationMode": {"t": mode},
                              "citationNoteNum": 0, "citationHash": 0}], [{"t": "Str", "c": ("-@" if form == "number" else "@") + target}]]}
    return {"t": "Span", "c": [["", ["xref-plural"], []], [c]]} if form == "plural" else c


# The part each figure and table is in, by the source's own renaming (in order of their environments):
# "\renewcommand{\thefigure}{S\arabic{figure}}" makes those after it supplementary ones, a
# \figurename or \tablename naming Extended Data or supplementary ones too, "\arabic{figure}"
# again the main text's. {"fig": [part...], "tbl": [part...]}, "main" where nothing says otherwise
_THE = re.compile(r"\\renewcommand\s*\{?\\the(figure|table)\}?\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}")
_NAME = re.compile(r"\\renewcommand\s*\{?\\(figure|table)name\}?\s*\{([^{}]*)\}")
_ENV = re.compile(r"\\begin\{(figure|table|longtable)\*?\}")
# (prose's own export sets each one's words inside it: \def\figurename{Supplementary Figure}, PLOS's "S1")
_OWN = re.compile(r"\\g?def\\(?:(figure|table)name|the(figure|table))\{([^{}]*)\}")
# (prose's own export, a legend label set by hand: \def\proseownlabel{…} inside its figure,
# \def\proseowntablelabel{…} just before its table; prose/filters/prose.lua own_latex_setup)
_OWN_LABEL = re.compile(r"\\def\\proseown(table)?label\{((?:[^{}]|\{[^{}]*\})*)\}")
_INPUT = re.compile(r"\\(?:input|include)\s*\{([^{}]+)\}")


def _expanded(text: str, base: str | None, depth: int = 0) -> str:
    """The source with its \\input and \\include files in place (comments out), as LaTeX reads it."""
    text = re.sub(r"(?<!\\)%.*", "", text)
    if not base or depth > 5:
        return text

    def one(m):
        name = m.group(1).strip()
        for path in (os.path.join(base, name), os.path.join(base, name + ".tex")):
            if os.path.isfile(path):
                return _expanded(_head(path, 20_000_000), base, depth + 1)
        return ""
    return _INPUT.sub(one, text)


def supplementary_parts(text: str, base: str | None = None) -> dict:
    """Each figure's and table's part in a LaTeX source, in order ({"fig": [...], "tbl": [...]}, each
    "main", "supp" or "extended"): from where \\thefigure is renumbered S1, S2… or \\figurename names
    Supplementary or Extended Data, until they're put back; a float naming itself so (prose's own
    LaTeX: \\def\\figurename{..}\\def\\thefigure{..} inside it) only itself."""
    out = {"fig": [], "tbl": []}
    now = {"figure": "main", "table": "main"}
    events = [(m.start(), "the", m) for m in _THE.finditer(text)] + [(m.start(), "name", m) for m in _NAME.finditer(text)]
    events += [(m.start(), "env", m) for m in _ENV.finditer(text)] + [(m.start(), "own", m) for m in _OWN.finditer(text)]
    for _at, what, m in sorted(events, key=lambda e: e[0]):
        if what == "env":
            env = "figure" if m.group(1) == "figure" else "table"
            out["fig" if env == "figure" else "tbl"].append(now[env])
        elif what == "own":
            v, kind = m.group(3), "fig" if (m.group(1) or m.group(2)) == "figure" else "tbl"
            if out[kind] and out[kind][-1] != "extended":
                out[kind][-1] = ("extended" if m.group(1) and re.search(r"extended\s+data", v, re.I)
                                 else "supp" if re.search(r"supplementa|supporting", v, re.I) or re.fullmatch(r"S\d+", v.strip())
                                 else out[kind][-1])
        elif what == "the":
            v = m.group(2).replace(" ", "")
            if re.fullmatch(r"(?:\\textbf\{)?S\}?\\(?:arabic|Roman|roman)\{(?:figure|table)\}", v) or v.startswith("S\\"):
                now[m.group(1)] = "supp" if now[m.group(1)] != "extended" else "extended"
            elif re.fullmatch(r"\\arabic\{(?:figure|table)\}", v):
                now[m.group(1)] = "main"
        else:
            v = m.group(2)
            if re.search(r"extended\s+data", v, re.I):
                now[m.group(1)] = "extended"
            elif re.search(r"supplementa|supporting", v, re.I):
                now[m.group(1)] = "supp"
    return out


def own_labels(text: str) -> dict:
    """Each figure's and table's legend label set by hand in prose's own LaTeX, in order ({"fig": [...],
    "tbl": [...]}, None for one with the journal's label): a figure's marker inside it, a table's
    just before it."""
    out = {"fig": [], "tbl": []}
    pending = None
    events = sorted([(m.start(), "env", m) for m in _ENV.finditer(text)] + [(m.start(), "own", m) for m in _OWN_LABEL.finditer(text)], key=lambda e: e[0])
    for _at, what, m in events:
        if what == "env":
            kind = "fig" if m.group(1) == "figure" else "tbl"
            out[kind].append(pending if kind == "tbl" else None)
            if kind == "tbl":
                pending = None
        elif m.group(1):
            pending = _unlatex(m.group(2))
        elif out["fig"]:
            out["fig"][-1] = _unlatex(m.group(2))
    return out


def _unlatex(t: str) -> str:
    """A label's words as prose.lua's latex_text wrote them, back."""
    t = t.replace("\\textbackslash{}", "\\").replace("\\textasciitilde{}", "~").replace("\\textasciicircum{}", "^")
    return re.sub(r"\\([#$%&_{}])", r"\1", t)


def convert(pd: dict, doc_ids=(), place=None, parts: dict | None = None, own: dict | None = None) -> dict:
    """What pandoc read, made prose's (in place): labels into ids, references into cross-references,
    equations, figures (place(src, kv) gives a placed figure's Image attributes and src, or raises
    ValueError why not; None: their legends kept as paragraphs). doc_ids: the ids already in the
    document text is pasted into (a reference to fig:x finds fig-x there). parts: each figure's and
    table's part, in order (supplementary_parts), where as many as pandoc read; own: their legend labels
    set by hand, likewise (own_labels). Returns the counts and
    what didn't come in: {"took": {...}, "unknownRefs", "figures": {...}, "keys"}."""
    report = {"took": {"headings": 0, "figures": 0, "tables": 0, "equations": 0, "citations": 0, "crossrefs": 0},
              "unknownRefs": [], "noFile": [], "notPlaced": [], "subfigures": 0, "keys": []}
    blocks = pd.setdefault("blocks", [])
    _lists(blocks, lambda lst: _split_display(lst) if lst and isinstance(lst[0], dict) and "t" in lst[0] else None)
    # natbib's \citeauthor (pandoc reads it as \citet): author only, Span.cite-author round the Cite,
    # as the editor's citeforms.js writes it
    wrapped = set()

    def author_only(lst):
        for i, el in enumerate(lst):
            if (isinstance(el, dict) and el.get("t") == "Cite" and id(el) not in wrapped
                    and any(isinstance(x, dict) and x.get("t") == "RawInline" and re.match(r"\\[Cc]iteauthor\b", x["c"][1])
                            for x in el["c"][1])):
                wrapped.add(id(el))
                lst[i] = {"t": "Span", "c": [["", ["cite-author"], []], [el]]}
    _lists(blocks, author_only)
    # 1. The labels: each element's kind
    found: dict[str, tuple[str, dict]] = {}

    def labels(el):
        t = el["t"]
        if t == "Figure" and el["c"][0][0]:
            found.setdefault(el["c"][0][0], ("fig", el))
        elif t == "Table" and el["c"][0][0]:
            found.setdefault(el["c"][0][0], ("tbl", el))
        elif t == "Header" and el["c"][1][0]:
            found.setdefault(el["c"][1][0], ("sec", el))
        elif t == "Math" and el["c"][0]["t"] == "DisplayMath":
            for lab in LABEL.findall(el["c"][1]):
                found.setdefault(lab, ("eq", el))
    _walk(blocks, labels)
    wanted = set()
    _walk(blocks, lambda el: wanted.add(dict(el["c"][0][2]).get("reference", "")) if el["t"] == "Link" and dict(el["c"][0][2]).get("reference-type") else None)
    used = set(doc_ids)
    ids: dict[str, str] = {}

    def fresh(kind: str, label: str) -> str:
        base = f"{kind}-{_slug(label, kind)}"
        new, n = base, 2
        while new in used:
            new, n = f"{base}-{n}", n + 1
        used.add(new)
        return new
    for lab, (kind, _el) in found.items():
        if kind == "sec" and lab not in wanted:
            continue
        ids[lab] = fresh(kind, lab)
    # 2. Each element given its id (and its part, where the source made it a supplementary one)
    eq_seen = set()
    counted = {"fig": 0, "tbl": 0}
    _walk(blocks, lambda el: counted.__setitem__({"Figure": "fig", "Table": "tbl"}[el["t"]], counted[{"Figure": "fig", "Table": "tbl"}[el["t"]]] + 1)
          if el["t"] in ("Figure", "Table") else None)
    order = {k: list((parts or {}).get(k) or []) for k in ("fig", "tbl")}
    for k in order:
        if len(order[k]) != counted[k]:   # (not the same figures as pandoc's: nothing guessed)
            order[k] = []
    owns = {k: list((own or {}).get(k) or []) for k in ("fig", "tbl")}
    for k in owns:
        if len(owns[k]) != counted[k]:
            owns[k] = []

    def own_of(kind: str, el) -> list:
        """Its legend label set by hand (own_labels), the label's bold words taken out of its legend."""
        own = owns[kind].pop(0) if owns[kind] else None
        if own is None:
            return []
        cap = el["c"][1][1]
        first = cap[0] if cap and cap[0].get("t") in ("Plain", "Para") else None
        if own and first and first["c"] and first["c"][0].get("t") == "Strong":
            from .pandoc_io import _plain_key
            if _plain_key(first["c"][0]["c"]) == re.sub(r"\s+", "", own):
                del first["c"][0]
                while first["c"] and first["c"][0].get("t") in ("Space", "SoftBreak"):
                    del first["c"][0]
        return [["own-label", own]]

    def part_of(kind: str) -> list:
        p = order[kind].pop(0) if order[kind] else "main"
        return [["part", p]] if p != "main" else []

    def give(el):
        t = el["t"]
        if t == "Figure":
            el["c"][0][0] = ids.get(el["c"][0][0]) or fresh("fig", "")
            el["c"][0][2] = part_of("fig") + own_of("fig", el)
        elif t == "Table":
            el["c"][0][0] = ids.get(el["c"][0][0]) or fresh("tbl", "")
            el["c"][0][2] = [kv for kv in el["c"][0][2] if kv[0] not in ("part", "own-label")] + part_of("tbl") + own_of("tbl", el)
            report["took"]["tables"] += 1
        elif t == "Header":
            el["c"][1][0] = ids.get(el["c"][1][0], "")
            el["c"][1][2] = []
            report["took"]["headings"] += 1
        elif t == "Cite":
            report["took"]["citations"] += 1
            report["keys"] += [c["citationId"] for c in el["c"][0]]
    _walk(blocks, give)

    def equations(lst):
        for i, el in enumerate(lst):
            if not (isinstance(el, dict) and el.get("t") == "Para" and len(el["c"]) == 1 and el["c"][0].get("t") == "Math"
                    and el["c"][0]["c"][0]["t"] == "DisplayMath"):
                continue
            body, numbered, labs = _math_parts(el["c"][0]["c"][1])
            el["c"][0]["c"][1] = body
            report["took"]["equations"] += 1
            if numbered:
                eid = next((ids[x] for x in labs if x in ids and ids[x] not in eq_seen), None) or fresh("eq", "")
                eq_seen.add(eid)
                for x in labs:
                    ids.setdefault(x, eid)
                lst[i] = {"t": "Para", "c": [{"t": "Span", "c": [[eid, [], []], [el["c"][0]]]}]}
    _lists(blocks, equations)
    # 3. References: cross-references, the word before each taken in

    def refs(lst):
        i = 0
        while i < len(lst):
            el = lst[i]
            if not (isinstance(el, dict) and el.get("t") == "Link" and dict(el["c"][0][2]).get("reference-type")):
                i += 1
                continue
            kv = dict(el["c"][0][2])
            label, how = kv.get("reference", ""), kv.get("reference-type", "ref")
            target = ids.get(label)
            if not target:
                for kind in ("fig", "tbl", "eq", "sec"):
                    if f"{kind}-{_slug(label, kind)}" in doc_ids:
                        target = f"{kind}-{_slug(label, kind)}"
                        break
            if not target:
                report["unknownRefs"].append(label)
                lst[i] = {"t": "Str", "c": "??"}
                i += 1
                continue
            form = "label" if how in ("ref+label", "ref+Label") else "number"
            prev = lst[i - 1] if i else None
            if how == "ref" and prev and prev.get("t") == "Str":
                m = REF_WORD.search(prev["c"])
                if m:
                    form = "plural" if re.search(r"s\.?$|^Figs|^Tabs", m.group(1), re.I) and not m.group(1).lower().startswith(("sec", "ch")) else "label"
                    rest = prev["c"][:m.start()]
                    if rest:
                        prev["c"] = rest
                    else:
                        del lst[i - 1]
                        i -= 1
            elif how == "ref" and prev and _is_blank(prev) and i >= 2 and lst[i - 2].get("t") == "Str":
                m = REF_WORD.search(lst[i - 2]["c"])
                if m:
                    form = "plural" if re.search(r"s\.?$", m.group(1), re.I) and not m.group(1).lower().startswith(("sec", "ch")) else "label"
                    rest = lst[i - 2]["c"][:m.start()]
                    if rest:
                        lst[i - 2]["c"] = rest
                        del lst[i - 1]
                        i -= 1
                    else:
                        del lst[i - 2:i]
                        i -= 2
            # (an equation's reference: "(3)" where LaTeX wrote \eqref, "equation (3)" after "Eq.")
            if target.startswith("eq-") and how == "eqref":
                form = "number"
            if target.startswith("sec-") and form == "plural":
                form = "label"
            lst[i] = _citation(target, form)
            report["took"]["crossrefs"] += 1
            i += 1
    _lists(blocks, refs)
    # 4. Figures: their pictures placed (open), else their legends kept as paragraphs (paste)
    def figure(el) -> dict:
        images = []
        _walk(el["c"][2], lambda x: images.append(x) if x["t"] == "Image" else None)
        caption = [x for b in (el["c"][1][1] or []) if b.get("t") in ("Plain", "Para") for x in b["c"]]
        placed = None
        if images and place is not None:
            if len(images) > 1:
                report["subfigures"] += 1
            src = images[0]["c"][2][0]
            try:
                placed = place(src, dict(images[0]["c"][0][2]))
            except ValueError as exc:
                report["notPlaced"].append({"file": src, "why": str(exc)})
        elif images:
            report["noFile"].append(images[0]["c"][2][0])
        if not placed:
            return {"t": "Para", "c": caption}
        kv, path = placed
        # (its part, from the source's renaming: on its picture, where the editor reads a figure's settings)
        own = [x for x in el["c"][0][2] if x[0] in ("part", "own-label")]
        el["c"][0][2] = []
        el["c"][2] = [{"t": "Plain", "c": [{"t": "Image", "c": [["", [], kv + own], [], [path, ""]]}]}]
        report["took"]["figures"] += 1
        return el

    def figures(lst):
        for i, el in enumerate(lst):
            if isinstance(el, dict) and el.get("t") == "Figure":
                lst[i] = figure(el)
            elif isinstance(el, dict) and el.get("t") in ("Para", "Plain"):
                # (a picture in the text outside a figure: a figure of its own, else left out)
                core = [x for x in el["c"] if not _is_blank(x)]
                if len(core) == 1 and core[0].get("t") == "Image":
                    lst[i] = figure({"t": "Figure", "c": [[fresh("fig", ""), [], []], [None, []], [{"t": "Plain", "c": [core[0]]}]]})
    _block_lists(blocks, figures)
    pd["blocks"] = [b for b in blocks if not (b.get("t") == "Para" and not b["c"])]
    # 6. Its metadata: the title, authors and abstract (the rest is LaTeX's set-up)
    pd["meta"] = {k: v for k, v in (pd.get("meta") or {}).items() if k in ("title", "author", "abstract")}
    report["unknownRefs"] = sorted(set(report["unknownRefs"]))
    report["keys"] = list(dict.fromkeys(report["keys"]))
    return report


# 3b. Who contributed equally ------------------------------------------------------------------------
# pandoc reads \author as names only, so the marks of those who contributed equally are read from
# the source's author commands: Springer Nature's \equalcont (sn-jnl), PNAS's \equalauthors with its
# mark in \author[a,1], a \thanks{These authors contributed equally…} shared through \footnotemark,
# and a symbol in \author[1,\dagger] (or raised after a name, \textsuperscript{1\Yinyang}) that a
# note explains (\affil[\dagger]{…}, \corresp[$\dagger$]{…}, $^\dagger$These authors…, PLOS's
# \Yinyang These authors…), prose's own LaTeX too. [[names] for each group of two or more], in the
# order the groups first appear; the editor gives them Document Info's "Contributed equally".
_MARK_NAMES = {"dagger": "†", "dag": "†", "textdagger": "†", "ddagger": "‡", "ddag": "‡", "textdaggerdbl": "‡", "S": "§",
               "textsection": "§", "P": "¶", "textparagraph": "¶", "#": "#", "Vert": "‖", "|": "‖", "textbardbl": "‖",
               "ast": "*", "Yinyang": "☯", "textasteriskcentered": "*"}
# (a mark: a number, a symbol, or a command for one)
_MARK = r"\\(?:%s)(?![A-Za-z])|\\#|\d+|[*†‡§¶‖#☯]" % "|".join(sorted((k for k in _MARK_NAMES if k.isalpha()), key=len, reverse=True))
# (a mark raised or set before a note: $^…$, \textsuperscript{…}, or a symbol or its command; a
# number only raised)
_LEAD = re.compile(r"\$\^\{?([^$]*?)\}?\$|\\textsuperscript\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}|(%s)" % _MARK.replace(r"|\d+", ""))


def _arg(tex: str, at: int) -> tuple[str, int]:
    """The {argument} starting at or after at (spaces skipped): (its text, the index after it);
    ("", at) when there's none."""
    i = at
    while i < len(tex) and tex[i] in " \t\n":
        i += 1
    if i >= len(tex) or tex[i] != "{":
        return "", at
    depth, j = 0, i
    while j < len(tex):
        c = tex[j]
        if c == "\\":
            j += 2
            continue
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return tex[i + 1:j], j + 1
        j += 1
    return tex[i + 1:], len(tex)


def _marks(text: str) -> list[str]:
    """The marks in an \\author's optional argument or a raised group: "1,\\dagger" -> ["1", "†"];
    "1\\Yinyang" -> ["1", "☯"]; letters (PNAS's affiliations) left out."""
    out = []
    for m in re.finditer(_MARK, text or ""):
        tok = m.group(0)
        out.append(_MARK_NAMES.get(tok[1:], tok) if tok.startswith("\\") else tok)
    return out


def _plain_name(text: str) -> str:
    """An \\author's name as words: \\fnm{Ana} \\sur{Lopez} -> "Ana Lopez"."""
    text = re.sub(r"\$[^$]*\$|\\(?:textsuperscript|thanks|footnote|email|orcid(?:link)?|inst)\s*\{(?:[^{}]|\{[^{}]*\})*\}|\\footnotemark(?:\[[^\]]*\])?", " ", text)
    for _ in range(4):
        text = re.sub(r"\\[A-Za-z]+\*?\s*\{([^{}]*)\}", r"\1", text)
    text = re.sub(r"\\[A-Za-z]+\*?|[{}]", " ", text).replace("~", " ")
    return " ".join(text.replace("\\,", " ").split()).strip(" ,;")


def equal_authors(tex: str) -> list[list[str]]:
    """Who contributed equally, from a manuscript's LaTeX (see above): [[names], …]."""
    from .pandoc_io import EQUAL_LINE
    tex = re.sub(r"(?<!\\)%[^\n]*", "", tex)
    # (up to the title block's \maketitle, not one a template defines again, or the first section)
    end = min([m.start() for m in re.finditer(r"\\maketitle\b|\\section\*?\s*\{", tex)
               if not re.search(r"(?:\\(?:renew|provide|new)command\*?\s*\{?|\\def|\\let)\s*$", tex[max(0, m.start() - 30):m.start()])] or [len(tex)])
    front = tex[:end]
    # (\author[marks]{name}; prose's own Cell Press and Wiley templates write \proseauthor{marks}{name})
    found = [(m, m.group(2) or "") for m in re.finditer(r"\\author(\*?)\s*(?:\[([^\]]*)\])?", front)]
    for m in re.finditer(r"\\proseauthor\s*", front):
        marks, after = _arg(front, m.end())
        found.append((type("At", (), {"start": lambda self, s=m.start(): s, "end": lambda self, e=after: e})(), marks))
    found.sort(key=lambda x: x[0].start())
    authors = []
    thanks_n = 0
    for k, (m, opt) in enumerate(found):
        name_tex, after = _arg(front, m.end())
        if not name_tex:
            continue
        tail = front[after:found[k + 1][0].start()] if k + 1 < len(found) else front[after:]
        # (the tail ends where the next part of the title block starts)
        tail = re.split(r"\\(?:affil|address|title|abstract|keywords|begin\s*\{abstract|def|makeatletter)\b", tail)[0]
        marks = _marks(opt)
        for r in re.finditer(r"\$\^\{?([^$]*?)\}?\$|\\textsuperscript\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}", name_tex):
            marks += _marks(r.group(1) or r.group(2) or "")
        marks += [c for c in re.sub(r"\\[A-Za-z]+", "", name_tex) if c in "†‡§¶‖☯"]
        # (prose's own: \proseequal{group}{mark} (Springer Nature) or \proseequal{mark} (Wiley) after the name)
        own = None
        for e in re.finditer(r"\\proseequal\s*", tail):
            first, at = _arg(tail, e.end())
            second, _ = _arg(tail, at)
            if second or first.strip().isdigit():
                own = first.strip()
            else:
                marks += _marks(first)
        thanks, fnmarks = [], []
        for t in re.finditer(r"\\thanks\s*", name_tex + tail):
            thanks_n += 1
            text, _ = _arg(name_tex + tail, t.end())
            thanks.append((thanks_n, text))
        fnmarks += [int(n) for n in re.findall(r"\\footnotemark\s*\[(\d+)\]", name_tex + tail)]
        name = _plain_name(name_tex)
        if name:
            authors.append({"name": name, "marks": marks, "thanks": thanks, "fn": fnmarks, "own": own,
                            "equalcont": bool(re.search(r"\\equalcont\b", tail))})
    groups: list[set] = []

    def group(members: set) -> None:
        if len(members) >= 2 and members not in groups:
            groups.append(members)
    # Springer Nature: \equalcont after each of them (the class has one group, †); prose's own groups
    group({i for i, a in enumerate(authors) if a["equalcont"] or a["own"] == "1"})
    for g in sorted({a["own"] for a in authors if a["own"] and a["own"] != "1"}, key=int):
        group({i for i, a in enumerate(authors) if a["own"] == g})
    # A \thanks saying so, and those pointing to it with \footnotemark[n]
    for i, a in enumerate(authors):
        for n, text in a["thanks"]:
            if EQUAL_LINE.search(_plain_name(text) or text):
                group({i} | {j for j, b in enumerate(authors) if n in b["fn"]})
    # A mark the front matter explains: PNAS's \equalauthors{\textsuperscript{1}…}, \affil[\dagger]{…},
    # \corresp[$\dagger$]{…}, \renewcommand\thefootnote{\dagger}\footnotetext{…}, $^\dagger$These
    # authors contributed equally…, \Yinyang These authors…
    leads = []
    for m in re.finditer(r"\\(?:affil|address|corresp|footnotetext|authornote|fnote)\*?\s*\[([^\]]*)\]\s*", front):
        text, _ = _arg(front, m.end())
        if EQUAL_LINE.search(text):
            leads += _marks(m.group(1))[:1]
    for m in re.finditer(r"\\renewcommand\s*\\thefootnote\s*", front):
        mark, at = _arg(front, m.end())
        note = re.match(r"\s*\\footnotetext\s*", front[at:])
        if note and EQUAL_LINE.search(_arg(front, at + note.end())[0]):
            leads += _marks(mark)[:1]
    for m in EQUAL_LINE.finditer(front):
        # (the nearest mark before the words, in the same note: none of the commands above between)
        before = front[max(0, m.start() - 80):m.start()]
        hit = list(_LEAD.finditer(before))
        if hit and not re.search(r"\\(?:affil|address|corresp|footnotetext|thanks|equalcont|author)\b|\\par\b|\\\\|\n\s*\n", before[hit[-1].end():]):
            got = _marks(hit[-1].group(1) or hit[-1].group(2) or hit[-1].group(3) or "")
            if got:
                leads.append(got[-1] if hit[-1].group(3) is None else got[0])
    for lead in leads:
        if lead and lead != "*":
            group({i for i, a in enumerate(authors) if lead in a["marks"]})
    groups.sort(key=min)
    return [[authors[i]["name"] for i in sorted(g)] for g in groups]


# 4. The project's pictures and references ------------------------------------------------------------
def _tex_sources(folder: str) -> str:
    return "\n".join(_head(f, 20_000_000) for f in _tex_files(folder, depth=6))


def graphics_paths(source: str) -> list[str]:
    """\\graphicspath{{figures/}{img/}}'s folders."""
    out = []
    for m in re.finditer(r"^[^%\n]*\\graphicspath\s*\{((?:\s*\{[^}]*\})+)\s*\}", source, re.M):
        out += re.findall(r"\{([^}]*)\}", m.group(1))
    return out


def picture_pages(source: str) -> dict[str, int]:
    """\\includegraphics[page=2]{name}: each name's page (pandoc keeps only its size)."""
    out = {}
    for m in re.finditer(r"\\includegraphics\s*\[([^\]]*)\]\s*\{([^}]*)\}", source):
        p = re.search(r"\bpage\s*=\s*(\d+)", m.group(1))
        if p:
            out[m.group(2).strip()] = int(p.group(1))
    return out


def find_picture(src: str, base: str, dirs: list[str], root: str | None = None) -> str | None:
    """The file \\includegraphics{src} means, from the main file's folder (base) and \\graphicspath's;
    root: a folder it must be inside (an unpacked zip's)."""
    names = [src] if os.path.splitext(src)[1].lower() in PICTURE_EXTS else [src + e for e in PICTURE_EXTS] + [src]
    for d in ["", *dirs]:
        for n in names:
            p = os.path.normpath(os.path.join(base, d, n))
            if root and not os.path.realpath(p).startswith(os.path.realpath(root) + os.sep):
                continue
            if os.path.isfile(p):
                return p
    return None


def bib_names(source: str, meta: dict) -> list[str]:
    """The .bib files the LaTeX names: \\bibliography{a,b}, \\addbibresource{x.bib} (pandoc's meta too)."""
    names = []
    for m in re.finditer(r"^[^%\n]*\\(?:bibliography|addbibresource)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}", source, re.M):
        names += [n.strip() for n in m.group(1).split(",") if n.strip()]
    bib = meta.get("bibliography")
    for v in (bib.get("c") if isinstance(bib, dict) and bib.get("t") == "MetaList" else [bib] if bib else []):
        names.append(pandoc_io_stringify(v))
    out = []
    for n in names:
        n = n if n.lower().endswith(".bib") else n + ".bib"
        if n not in out:
            out.append(n)
    return out


def pandoc_io_stringify(v) -> str:
    if isinstance(v, dict):
        if v.get("t") == "Str":
            return v["c"]
        if v.get("t") in ("Space", "SoftBreak"):
            return " "
        return pandoc_io_stringify(v.get("c"))
    if isinstance(v, list):
        return "".join(pandoc_io_stringify(x) for x in v)
    return v if isinstance(v, str) else ""


def read_bibs(names: list[str], base: str, folder: str, root: str | None = None) -> tuple[list[dict], list[str], list[str], list[str]]:
    """The references in the .bib files named (from the main file's folder), else in any .bib in the
    project: (references, the files read, names not found, files that couldn't be read)."""
    paths, missing = [], []
    for n in names:
        p = os.path.normpath(os.path.join(base, n))
        if root and not os.path.realpath(p).startswith(os.path.realpath(root) + os.sep):
            missing.append(n)
        elif os.path.isfile(p):
            paths.append(p)
        else:
            missing.append(n)
    if not paths:
        for r, dirs, files in os.walk(folder):
            dirs[:] = [d for d in dirs if not d.startswith(".") and d != "__MACOSX"]
            paths += [os.path.join(r, f) for f in sorted(files) if f.lower().endswith(".bib") and not f.startswith("._")]
    refs, bad = [], []
    for p in paths:
        try:
            refs += bibtexin.read(_head(p, 200_000_000))
        except (ValueError, UnicodeError, RecursionError):
            bad.append(os.path.basename(p))
    seen, out = set(), []
    for r in refs:
        if r.get("id") and r["id"] not in seen:
            seen.add(r["id"])
            out.append(r)
    return out, [os.path.relpath(p, folder) for p in paths], missing, bad


# 5. Opening a project, and text pasted ------------------------------------------------------------
def _left_out(log: dict, keep: list[str]) -> list[dict]:
    """What pandoc skipped, by command: [{"name", "count", "example", "where"}], layout left out."""
    by: dict[str, dict] = {}
    for snippet, f, line in log["skipped"]:
        name, _one = _command(snippet)
        bare = name.rstrip("*")
        if bare in LAYOUT or name in LAYOUT or name.startswith(("end{", "begin{document")):
            continue
        it = by.setdefault(name, {"name": name, "count": 0, "example": re.sub(r"\s+", " ", snippet).strip()[:90],
                                  "where": f"{f}, line {line}" if f else f"line {line}"})
        it["count"] += 1
    return sorted(by.values(), key=lambda x: (-x["count"], x["name"]))


def open_project(path: str, ws, library=None) -> dict:
    """A .tex, its project folder or an Overleaf zip as a new document in this workspace: {"name",
    "pandoc", "references", "report"}. library(): the person's libraries' references (keys the
    .bib files don't have are looked up there). The LaTeX files are only read: a zip is unpacked
    into the workspace's own folder, and that copy goes once the figures are in."""
    path = os.path.abspath(os.path.expanduser(path))
    unpacked = None
    root = None
    if os.path.isdir(path):
        folder = path
        main = find_main(path)
        kind = "folder"
    elif path.lower().endswith(".zip"):
        unpacked = os.path.join(ws.dir, f"latex-{secrets.token_hex(4)}")
        os.makedirs(unpacked)
        folder = root = extract_zip(path, unpacked)
        _guard_includes(folder)
        main = find_main(folder)
        kind = "zip"
    elif path.lower().endswith(TEX_EXTS) and os.path.isfile(path):
        folder, main, kind = os.path.dirname(path), path, "tex"
    else:
        raise LatexError(f"“{os.path.basename(path)}” isn't a LaTeX manuscript (a .tex, its folder, or an Overleaf zip).")
    try:
        if not main:
            raise LatexError(f"prose found no LaTeX manuscript (a .tex with \\documentclass) in “{os.path.basename(path)}”.")
        pd, log = read_source(main, scratch=ws.dir)
        base = os.path.dirname(main)
        source = _tex_sources(base if kind == "tex" else folder)
        dirs, pages = graphics_paths(source), picture_pages(source)

        def place(src: str, kv: dict):
            file = find_picture(src, base, dirs, root)
            if not file:
                raise ValueError("not in the project")
            page = pages.get(src, 1)
            info = ws.add_figure(file, page)
            page = min(page, info.get("pages") or 1)
            out = [["page", str(page)], ["width", f"{info['width']}mm"], ["height", f"{info['height']}mm"]]
            if info.get("crop_top"):
                out.append(["crop-top", f"{info['crop_top']}mm"])
            if info.get("crop_bottom"):
                out.append(["crop-bottom", f"{info['crop_bottom']}mm"])
            out += [["autocrop", "true"], ["crop-pad", "0.5pt"]]
            # (a figure from a folder follows its file, as one placed with Insert ▸ Picture; from a
            # zip, prose's copy is gone after opening: no file to follow)
            if kind != "zip":
                out.append(["original", info["original"]])
            return out, f"assets/{info['asset']}"
        expanded = _expanded(_head(main, 20_000_000), os.path.dirname(main))
        report = convert(pd, place=place, parts=supplementary_parts(expanded), own=own_labels(expanded))
        # (who contributed equally, from the author commands: the editor makes it Document Info's)
        groups = equal_authors(_head(main, 2_000_000)) or equal_authors(source)
        if groups:
            pd["meta"]["prose-equal"] = {"t": "MetaList", "c": [{"t": "MetaList", "c": [{"t": "MetaString", "c": n} for n in g]} for g in groups]}
        refs, bibs, missing_bibs, bad_bibs = read_bibs(bib_names(source, pd.get("meta") or {}), base, folder, root)
        have = {r["id"] for r in refs}
        from_library = []
        if library is not None:
            wanted = [k for k in report["keys"] if k not in have]
            if wanted:
                index = {}
                for it in library() or []:
                    index.setdefault(it.get("id"), it)
                from_library = [index[k] for k in wanted if k in index]
        refs += from_library
        have |= {r["id"] for r in from_library}
        name = os.path.splitext(os.path.basename(path if kind != "tex" else main))[0]
        if kind == "tex" and name.lower() in MAIN_NAMES:
            name = os.path.basename(os.path.dirname(main)) or name
        took = report["took"]
        took["references"] = len(refs)
        return {"name": name, "pandoc": pd, "references": refs, "report": {
            "main": os.path.relpath(main, folder) if kind != "tex" else os.path.basename(main),
            "from": os.path.basename(path), "kind": kind, "took": took,
            "bibs": bibs, "missingBibs": missing_bibs, "badBibs": bad_bibs, "fromLibrary": len(from_library),
            "kept": log.get("kept", []), "leftOut": _left_out(log, log.get("kept", [])),
            "missingFiles": sorted({os.path.normpath(f).replace(os.sep, "/") for f, _a, _l in log["missing"] if "prose-outside-the-project" not in f}),   # (as LaTeX writes them, / on Windows too)
            "outside": sum(1 for f, _a, _l in log["missing"] if "prose-outside-the-project" in f),
            "pictures": [{"file": x["file"], "why": x["why"]} for x in report["notPlaced"]],
            "subfigures": report["subfigures"], "math": log["math"][:10],
            "noReference": [k for k in report["keys"] if k not in have], "unknownRefs": report["unknownRefs"],
            "thebibliography": "\\begin{thebibliography}" in source}}
    finally:
        if unpacked:
            shutil.rmtree(unpacked, ignore_errors=True)


def from_text(text: str, doc_ids=(), known=(), library=None, scratch: str | None = None) -> dict:
    """LaTeX source pasted as text: {"pandoc", "references" (the libraries' entries for keys the
    document doesn't have yet), "report"}. Figures come as their legends (the pictures aren't on the
    clipboard)."""
    pd, log = read_source(text=text, scratch=scratch)
    expanded = _expanded(text, None)
    report = convert(pd, doc_ids=doc_ids, parts=supplementary_parts(expanded), own=own_labels(expanded))
    pd["meta"] = {}
    known = set(known)
    refs = []
    wanted = [k for k in report["keys"] if k not in known]
    if wanted and library is not None:
        index = {}
        for it in library() or []:
            index.setdefault(it.get("id"), it)
        refs = [index[k] for k in wanted if k in index]
    found = known | {r["id"] for r in refs}
    return {"pandoc": pd, "references": refs, "report": {
        "took": report["took"], "kept": log.get("kept", []), "leftOut": _left_out(log, log.get("kept", [])),
        "noReference": [k for k in report["keys"] if k not in found], "unknownRefs": report["unknownRefs"],
        "pictures": report["noFile"], "matched": len(refs)}}

