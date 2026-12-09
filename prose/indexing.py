"""The index in LaTeX (Insert ▸ Index Entry and Insert ▸ Index: editor/src/indexentries.js,
filters/index.lua).

The filter writes \\index{term!sub} at each entry and \\printindex where the index goes. Here:
imakeidx in the preamble when there's an index (makeindex then sorts it, as Overleaf and latexmk
run it), and, for the PDF prose compiles to check the package (Tectonic, which doesn't run
makeindex), the sorted index (manuscript.ind) made from the entries LaTeX wrote (manuscript.idx).
"""
from __future__ import annotations

import os
import re

PRINT_INDEX = "\\printindex"


def with_index_package(tex: str, thesis: bool = False) -> str:
    """The LaTeX with imakeidx loaded and \\makeindex given, when it prints an index (a
    dissertation's index in its contents). Before hyperref where the template loads it (hyperref
    links the index's page numbers then), else just before \\begin{document}."""
    if PRINT_INDEX not in tex or "\\makeindex" in tex:
        return tex
    lines = "\\usepackage{imakeidx}\n\\makeindex" + ("[intoc]" if thesis else "") + "\n"
    m = re.search(r"^\\usepackage(\[[^\]]*\])?\{hyperref\}", tex, re.M)
    if m is None:
        m = re.search(r"^\\begin\{document\}", tex, re.M)
    if m is None:
        return tex
    return tex[:m.start()] + lines + tex[m.start():]


# makeindex's own: " quotes the next character, ! starts a sub-entry, @ separates the sort key from
# what's printed, | the page's format (hyperref's hyperpage)
def _split(s: str, sep: str) -> list[str]:
    out, cur, i, depth = [], "", 0, 0
    while i < len(s):
        c = s[i]
        if c == '"' and i + 1 < len(s):
            cur += c + s[i + 1]
            i += 2
            continue
        if c == "\\" and i + 1 < len(s):
            cur += c + s[i + 1]
            i += 2
            continue
        depth += (c == "{") - (c == "}")
        if c == sep and depth == 0:
            out.append(cur)
            cur = ""
        else:
            cur += c
        i += 1
    out.append(cur)
    return out


def _unquote(s: str) -> str:
    return re.sub(r'"(.)', r"\1", s)


def _entry(text: str) -> tuple[list[tuple[str, str]], str]:
    """An \\indexentry's text as its levels [(sort key, printed)] and the page's format."""
    body, *enc = _split(text, "|")
    levels = []
    for part in _split(body, "!"):
        key, *shown = _split(part, "@")
        levels.append((_unquote(key).strip(), _unquote(shown[0] if shown else key).strip()))
    return levels, (enc[0] if enc else "")


def _sort_key(s: str) -> tuple:
    plain = re.sub(r"\\[A-Za-z]+\s*|[{}\\]", "", s).lower()
    return (0 if plain[:1].isalpha() else -1, plain, s)


def _pages(pages: list[tuple[str, str]]) -> str:
    """Each page once, in the order they came; three or more in a row as a range."""
    seen, one = set(), []
    for page, enc in pages:
        if page not in seen:
            seen.add(page)
            one.append((page, enc))
    fmt = lambda p, e: f"\\{e}{{{p}}}" if e else p   # noqa: E731
    out, i = [], 0
    while i < len(one):
        j = i
        while j + 1 < len(one) and one[j][0].isdigit() and one[j + 1][0].isdigit() and int(one[j + 1][0]) == int(one[j][0]) + 1:
            j += 1
        if j - i >= 2:
            out.append(f"{fmt(*one[i])}--{fmt(*one[j])}")
        else:
            out.extend(fmt(*one[k]) for k in range(i, j + 1))
        i = j + 1
    return ", ".join(out)


def make_ind(idx_text: str) -> str:
    """makeindex's output (the .ind file) for an .idx file's entries, in its default style: terms in
    order, sub-entries under them, a space between letters."""
    terms: dict[str, dict] = {}
    for m in re.finditer(r"\\indexentry\{(.*)\}\{([^{}]*)\}\s*$", idx_text, re.M):
        levels, enc = _entry(m.group(1))
        page = m.group(2).strip()
        key, shown = levels[0]
        t = terms.setdefault(key + "\0" + shown, {"key": key, "shown": shown, "pages": [], "subs": {}})
        if len(levels) == 1:
            t["pages"].append((page, enc))
        else:
            skey, sshown = levels[1]
            s = t["subs"].setdefault(skey + "\0" + sshown, {"key": skey, "shown": sshown, "pages": []})
            s["pages"].append((page, enc))
    out = ["\\begin{theindex}", ""]
    last = None
    for t in sorted(terms.values(), key=lambda t: _sort_key(t["key"])):
        letter = t["key"][:1].lower() if t["key"][:1].isalpha() else "#"
        if last is not None and letter != last:
            out.append("")
            out.append("  \\indexspace")
            out.append("")
        last = letter
        pages = _pages(t["pages"])
        out.append(f"  \\item {t['shown']}" + (f", {pages}" if pages else ""))
        for s in sorted(t["subs"].values(), key=lambda s: _sort_key(s["key"])):
            out.append(f"    \\subitem {s['shown']}, {_pages(s['pages'])}")
    out += ["", "\\end{theindex}", ""]
    return "\n".join(out)


def wants_index(tex_path: str) -> bool:
    """Whether a LaTeX file prints an index."""
    try:
        with open(tex_path, encoding="utf-8") as fh:
            return PRINT_INDEX in fh.read()
    except OSError:
        return False


def write_ind(idx_path: str, ind_path: str) -> bool:
    """manuscript.ind made from manuscript.idx; False when LaTeX wrote no entries."""
    try:
        with open(idx_path, encoding="utf-8", errors="replace") as fh:
            text = fh.read()
    except OSError:
        return False
    if "\\indexentry" not in text:
        return False
    with open(ind_path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(make_ind(text))
    return True


def index_pass(run, pkg: str, name: str = "manuscript") -> None:
    """Before the package's checking compile: when it prints an index, a first compile into a
    folder of its own (run(outdir)), and the index sorted from what it wrote into the package, so
    the compiled PDF has it (Tectonic doesn't run makeindex). The package keeps manuscript.ind."""
    if not wants_index(os.path.join(pkg, f"{name}.tex")):
        return
    import tempfile
    with tempfile.TemporaryDirectory(prefix="prose-index-") as out:
        try:
            run(out)
        except Exception:   # noqa: BLE001 (the checking compile itself says what's wrong)
            return
        write_ind(os.path.join(out, f"{name}.idx"), os.path.join(pkg, f"{name}.ind"))
