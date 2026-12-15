"""Defined terms and LaTeX typing in the exports (plan 2 Dec, B2).

A defined term's use (editor/src/terms.js) prints as its text, formatted as defined, on the pages
(and the PDF, typeset from the same source), in Word and in LaTeX, both as the editor sends it and as
it's saved (Span.prose-term). The characters LaTeX-style typing makes print as LaTeX's own would:
the non-breaking space from ~ ("Fig.~2"), the hyphenation point from \\- (a soft hyphen), the en
and em dashes and curly quotes."""
import json
import os
import re
import subprocess
import sys
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT_URL = __import__("pathlib").Path(ROOT).as_uri()
NODE = os.path.join(os.path.dirname(sys.executable), "node")
sys.path.insert(0, ROOT)

from prose import exporting  # noqa: E402

SCRIPT = """
import { schema } from "%(root)s/editor/src/schema.js";
import { docToPandoc } from "%(root)s/editor/src/pandoc.js";
import { termNode } from "%(root)s/editor/src/terms.js";
const N = schema.nodes;
const t = (s) => schema.text(s);
const ECOLI = { name: "ecoli", runs: [{ text: "Quercifolia", marks: ["em"] }, { text: " K-12" }] };
const doc = N.doc.create(null, [N.title.create(null, t("Roots in shade")),
  N.heading.create({ level: 1 }, t("Introduction")),
  N.paragraph.create(null, [t("Leaves of "), termNode(ECOLI), t(" grew, as Fig.\\u00a02 shows; pages 4\\u20137 \\u2014 \\u201cquoted\\u201d hyphen\\u00adation of "), termNode(ECOLI), t(".")]),
]);
const out = {};
for (const mode of ["editor", "saved"]) out[mode] = docToPandoc(doc, {}, { leaveOut: mode === "editor" });
process.stdout.write(JSON.stringify(out));
"""


def flat(text: str) -> str:
    return " ".join(text.split())


def pdf_text(data: bytes) -> str:
    import pypdfium2
    doc = pypdfium2.PdfDocument(data)
    return flat(" ".join(doc[i].get_textpage().get_text_range() for i in range(len(doc))))


@pytest.fixture()
def ws(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.workspace
    importlib.reload(prose.workspace)
    w = prose.workspace.Workspace()
    yield w
    w.close()


def documents(tmp_path):
    path = tmp_path / "docs.mjs"
    path.write_text(SCRIPT % {"root": ROOT_URL}, encoding="utf-8")
    got = subprocess.run([NODE, str(path)], capture_output=True, text=True, encoding="utf-8")
    assert got.returncode == 0, got.stderr
    return json.loads(got.stdout)


def test_saved_the_use_keeps_its_name_and_text(tmp_path):
    saved = json.dumps(documents(tmp_path)["saved"])
    assert '"prose-term"' in saved and '"ecoli"' in saved and "Quercifolia" in saved


@pytest.mark.parametrize("key", ["nature", "general"])
def test_terms_and_latex_typing_print(tmp_path, ws, key):
    from prose.render import Renderer
    import typst
    if getattr(ws, "renderer", None) is None:
        ws.renderer = Renderer(ws)
    for mode, pd in documents(tmp_path).items():
        where = f"{key} {mode}"
        # Typeset Pages, and the PDF (exporting.export_pdf typesets the same source)
        src = ws.renderer.typst_source(pd, {"journal": key, "cites": True}, [])
        p = os.path.join(ws.dir, f"{mode}.typ")
        open(p, "w", encoding="utf-8").write(src)
        pages = pdf_text(typst.compile(p, root=ws.dir, format="pdf")).replace(" ", " ")
        assert pages.count("Quercifolia K-12") == 2, f"{where} pages\n{pages[:1500]}"
        assert "Fig. 2" in pages and "4–7" in pages and "“quoted”" in pages, f"{where} pages\n{pages[:1500]}"
        assert "ecoli" not in pages and "prose-term" not in pages
        # Word: the text, the species in italics, the tie and the hyphenation point as Word's own
        docx = tmp_path / f"{mode}.docx"
        exporting.export_docx(ws, pd, {"journal": key, "cites": True}, [], str(docx))
        xml = zipfile.ZipFile(docx).read("word/document.xml").decode("utf-8")
        raw = re.sub(r"<[^>]+>", "", xml)
        word = flat(raw)
        assert word.count("Quercifolia K-12") == 2, f"{where} Word\n{word[:1500]}"
        assert re.search(r"<w:i\s*/>(?:(?!</w:r>).)*Quercifolia", xml, re.S), f"{where} Word: not in italics"
        assert "Fig.\N{NO-BREAK SPACE}2" in raw, f"{where} Word: the tie"
        assert "hyphen\N{SOFT HYPHEN}ation" in raw or re.search(r"<w:softHyphen\s*/>", xml), f"{where} Word: the hyphenation point"
        # LaTeX: \emph{Quercifolia}, Fig.~2, hyphen\-ation
        out = tmp_path / f"{mode}.zip"
        exporting.export_latex(ws, pd, {"journal": key, "cites": True}, [], str(out), build_pdf=False)
        z = zipfile.ZipFile(out)
        tex = "\n".join(z.read(n).decode("utf-8") for n in z.namelist() if n.endswith(".tex"))
        assert tex.count("\\emph{Quercifolia} K-12") == 2, f"{where} LaTeX\n{tex[-2500:]}"
        assert "Fig.~2" in tex, f"{where} LaTeX: the tie\n{tex[-2500:]}"
        assert "hyphen\\-ation" in tex or "hyphen\N{SOFT HYPHEN}ation" in tex, f"{where} LaTeX: the hyphenation point\n{tex[-2500:]}"
        assert "prose-term" not in tex
