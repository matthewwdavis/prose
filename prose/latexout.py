"""Edit ▸ Copy as LaTeX (editor/src/latexio.js): what's selected as LaTeX source, to paste into a
.tex of one's own. The selection comes as pandoc JSON (pandoc.js docToPandoc, what's left out
already out); pandoc writes it with prose's filter, as the journal LaTeX export does (citations as
natbib's \\citep and \\citet, cross-references as \\ref, numbered equations), then
filters/copylatex.lua tidies it: tables as booktabs, figures as \\includegraphics of their own
files' names, no export scaffolding."""
from __future__ import annotations

import copy
import json
import os
import re

from . import pandoc_io

COPY_FILTER = os.path.join(pandoc_io.HERE, "filters", "copylatex.lua")


def _figure_names(doc: dict) -> None:
    """Each figure's picture named as its own file (main_figures.pdf, not the document's copy's
    sha256 name): the file it was placed from (a mosaic document's drawing as its .pdf), in place."""
    images: list = []

    def walk(x):
        if isinstance(x, dict):
            if x.get("t") == "Image":
                images.append(x)
            for v in x.values():
                if isinstance(v, (list, dict)):
                    walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
    walk(doc.get("blocks", []))
    n = 0
    for img in images:
        src = img["c"][2][0]
        if not src.startswith("assets/"):
            continue
        n += 1
        kv = dict(img["c"][0][2])
        ext = os.path.splitext(src)[1].lower()
        own = kv.get("journal-copy") or kv.get("original") or ""
        stem = os.path.splitext(os.path.basename(own.replace("\\", "/")))[0] if own else f"fig{n}"
        img["c"][2][0] = stem + ext


def latex_of(pandoc_doc: dict) -> str:
    """The LaTeX source of a selection (pandoc JSON)."""
    doc = copy.deepcopy(pandoc_doc)
    _figure_names(doc)
    tex = pandoc_io.run(["-f", "json", "-t", "latex", f"--lua-filter={pandoc_io.CITEFORMS}", "--natbib", "--wrap=none", f"--lua-filter={pandoc_io.INDEX}", f"--lua-filter={pandoc_io.FILTER}",
                         f"--lua-filter={COPY_FILTER}", "-M", "prose-numbering=on"], json.dumps(doc)).decode("utf-8")
    tex = re.sub(r"[ \t]+\n", "\n", tex)
    return re.sub(r"\n{3,}", "\n\n", tex).strip() + "\n"
