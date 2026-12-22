"""What keeps prose's download to the starter set of journals, written from the shared library's list
(prose/_labapp/builtin_journals/index.json, "core"):

    python tools/small_core.py            write both
    python tools/small_core.py --check    say whether both are as they would be written

1. The lines of .gitattributes that leave the other journals' files out of a release's ZIP. They stay in
   the repository, so a prose run from its folder has every journal.
2. prose/templates/<key>/template.json for each of those journals: what its LaTeX template needs, as
   its journal file says now. It ships with the template, so that comes from prose, not from a file that
   was fetched or came in a document.

Run it after copying labapp again (its tools/vendor.py) with a journal's "latex" or "core" changed;
tests/test_small_core.py fails until then.
"""
from __future__ import annotations

import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILT_IN = "prose/_labapp/builtin_journals"
START = "# Journals outside the starter set: not in a release's ZIP, fetched from the journal library when first used"
END = "# (written by tools/small_core.py)"


def wanted(root: str = ROOT) -> dict[str, str]:
    """{file: its text} as this would write them."""
    with open(os.path.join(root, BUILT_IN, "index.json"), encoding="utf-8") as fh:
        items = [j for j in json.load(fh)["journals"] if not j.get("core")]
    out = {}
    for j in items:
        with open(os.path.join(root, BUILT_IN, j["file"]), encoding="utf-8") as fh:
            latex = json.load(fh).get("latex")
        if latex is not None:
            out[f"prose/templates/{j['id']}/template.json"] = json.dumps(latex, indent=1, ensure_ascii=False) + "\n"
    with open(os.path.join(root, ".gitattributes"), encoding="utf-8") as fh:
        text = fh.read()
    if START in text:
        text = text[:text.index(START)] + text[text.index(END) + len(END) + 1:]
    lines = [START, *sorted(f"{BUILT_IN}/{j['file']} export-ignore" for j in items), END]
    out[".gitattributes"] = text + "\n".join(lines) + "\n"
    return out


def main(argv: list[str]) -> int:
    late = []
    for rel, text in wanted().items():
        path = os.path.join(ROOT, *rel.split("/"))
        try:
            with open(path, encoding="utf-8") as fh:
                now = fh.read()
        except OSError:
            now = None
        if now == text:
            continue
        late.append(rel)
        if "--check" not in argv:
            with open(path, "w", encoding="utf-8", newline="\n") as fh:
                fh.write(text)
    print("\n".join(late) if late else "Both are as they should be.")
    return 1 if late and "--check" in argv else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
