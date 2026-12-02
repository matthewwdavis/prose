"""Versions (View ▸ Version, Format ▸ Version), like LaTeX's \\iftoggle: one document, a Paper and a
Thesis, each in its own journal.

An export of one version has that version's text and no other's: words, a paragraph, a figure and a
citation only in the other version are on none of its pages, in neither its Word file nor its LaTeX
source, and the figure after the other version's figure is Fig. 1. The editor makes the export's
document as that version prints (editor/src/versionmarks.js: the other version's text left out,
leaveout.js), so prose.lua never sees a version; the saved form keeps both versions' text."""
import json
import os
import re
import subprocess
import sys
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT_URL = __import__("pathlib").Path(ROOT).as_uri()   # (what an import names: a path only works as one off Windows)
NODE = os.path.join(os.path.dirname(sys.executable), "node")
sys.path.insert(0, ROOT)

from prose import exporting  # noqa: E402

# (distinctive words: each version's own, and what both have)
PAPER = ("Zanzibarian", "Paperlegend")
THESIS = ("Quixotic", "Xylophone", "Thesislegend")
SHARED = ("Shared words here", "Kept legend")

SCRIPT = """
import { schema } from "%(root)s/editor/src/schema.js";
import { docToPandoc } from "%(root)s/editor/src/pandoc.js";
import { withoutLeftOut } from "%(root)s/editor/src/leaveout.js";
import { setShownVersion } from "%(root)s/editor/src/versionmarks.js";
const N = schema.nodes, M = schema.marks;
const only = (name) => [M.version.create({ names: [name] })];
const t = (s, marks = []) => schema.text(s, marks);
const fig = (id, asset, cap) => N.figure.create({ id, asset, width: 40, height: 20 }, N.figcaption.create(null, t(cap)));
const doc = N.doc.create(null, [N.title.create(null, t("Roots in shade")),
  N.heading.create({ level: 1 }, t("Introduction")),
  N.paragraph.create(null, [t("Shared words here, "), t("Zanzibarian hedgehogs", only("Paper")), t("Quixotic hedgehogs", only("Thesis")), t(" and more.")]),
  N.paragraph.create(null, t("Xylophone paragraph of the thesis.", only("Thesis"))),
  N.paragraph.create(null, [t("Cited "), N.citation.create({ keys: ["lee2020"] }), t(" "),
    N.citation.create({ keys: ["smith2019"] }, null, only("Thesis")), t(" (see "), N.xref.create({ target: "fig-b" }), t(").")]),
  fig("fig-a", "11111111.pdf", "Thesislegend of the thesis's figure.").mark(only("Thesis")),
  fig("fig-p", "33333333.pdf", "Paperlegend of the paper's figure.").mark(only("Paper")),
  fig("fig-b", "22222222.pdf", "Kept legend."),
]);
const out = { saved: docToPandoc(doc, {}) };
for (const name of ["Paper", "Thesis"]) {
  setShownVersion(name);
  out[name] = docToPandoc(withoutLeftOut(doc).doc, {}, { leaveOut: true });
}
process.stdout.write(JSON.stringify(out));
"""

REFS = [
    {"id": "lee2020", "type": "article-journal", "title": "Leeward lichens of granite", "author": [{"family": "Lee", "given": "Ana"}],
     "issued": {"date-parts": [[2020]]}, "container-title": "Lichen Letters"},
    {"id": "smith2019", "type": "article-journal", "title": "Zygomorphic flowers of bogs", "author": [{"family": "Smith", "given": "Ben"}],
     "issued": {"date-parts": [[2019]]}, "container-title": "Bog Botany"},
]
JOURNALS = {"Paper": "new_phytologist", "Thesis": "ucdavis_dissertation"}


def flat(text: str) -> str:
    return " ".join(text.replace(" ", " ").split())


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
    import typst
    w = prose.workspace.Workspace()
    for name in ("11111111", "22222222", "33333333"):
        src = tmp_path / f"{name}.typ"
        src.write_text("#set page(width: 40mm, height: 20mm, margin: 0pt)\n#rect(width: 100%, height: 100%, fill: luma(220))")
        open(os.path.join(w.assets, f"{name}.pdf"), "wb").write(typst.compile(str(src), format="pdf"))
    yield w
    w.close()


def documents(tmp_path):
    path = tmp_path / "docs.mjs"
    path.write_text(SCRIPT % {"root": ROOT_URL}, encoding="utf-8")
    got = subprocess.run([NODE, str(path)], capture_output=True, text=True, encoding="utf-8")
    assert got.returncode == 0, got.stderr
    return json.loads(got.stdout)


def assert_version(text: str, name: str, where: str):
    mine, theirs = (PAPER, THESIS) if name == "Paper" else (THESIS, PAPER)
    for w in theirs:
        assert w not in text, f"{where}: {w!r} printed\n{text[:2000]}"
    for w in mine + SHARED:
        assert w in text, f"{where}: {w!r} missing\n{text[:2000]}"


def test_the_saved_form_keeps_both_versions(tmp_path):
    saved = json.dumps(documents(tmp_path)["saved"])
    for w in PAPER + THESIS + ("smith2019",):
        assert w in saved
    assert '"version"' in saved


@pytest.mark.parametrize("name", ["Paper", "Thesis"])
def test_each_version_exports_its_own_text_in_its_journal(tmp_path, ws, name):
    from prose.render import Renderer
    import typst
    if getattr(ws, "renderer", None) is None:
        ws.renderer = Renderer(ws)
    pd = documents(tmp_path)[name]
    assert '"version"' not in json.dumps(pd), "no version marks reach an export"
    key = JOURNALS[name]
    # (the references the version cites: the app sends those, exportReferences)
    refs = REFS[:1] if name == "Paper" else REFS
    # Typeset Pages, and the PDF (exporting.export_pdf typesets the same source)
    src = ws.renderer.typst_source(pd, {"journal": key, "cites": True}, refs)
    p = os.path.join(ws.dir, f"{name}.typ")
    open(p, "w", encoding="utf-8").write(src)
    pages = pdf_text(typst.compile(p, root=ws.dir, format="pdf"))
    assert_version(pages, name, f"{name} pages")
    # (the shared figure is Fig. 2 in both, 1.2 in the dissertation's chapter: one figure of the
    # version's own before it, the other's not counted)
    assert re.search(r"Fig(\.|ure) (1\.)?2\b", pages) and not re.search(r"Fig(\.|ure) (1\.)?3\b", pages), pages[:2000]
    # Word
    docx = tmp_path / f"{name}.docx"
    exporting.export_docx(ws, pd, {"journal": key, "cites": True}, refs, str(docx))
    word = flat(re.sub(r"<[^>]+>", " ", zipfile.ZipFile(docx).read("word/document.xml").decode("utf-8")))
    word = re.sub(r"\s+([,.)])", r"\1", word)   # (Word's runs split around punctuation)
    assert_version(word, name, f"{name} Word")
    # LaTeX
    zout = tmp_path / f"{name}.zip"
    exporting.export_latex(ws, pd, {"journal": key, "cites": True}, refs, str(zout), build_pdf=False)
    z = zipfile.ZipFile(zout)
    tex = flat("\n".join(z.read(n).decode("utf-8") for n in z.namelist() if n.endswith(".tex")))
    assert_version(tex, name, f"{name} LaTeX")
    assert ("smith2019" in tex) == (name == "Thesis"), "the thesis's citation only in the thesis"
    other = "33333333" if name == "Thesis" else "11111111"
    assert other not in " ".join(z.namelist()), "the other version's figure isn't packaged"
