"""The index (Insert ▸ Index Entry and Insert ▸ Index: editor/src/indexentries.js, filters/index.lua,
prose/indexing.py).

On the typeset pages (and the PDF, typeset from the same source) a list by letter with page numbers;
in LaTeX \\index at each entry, \\printindex where the index goes and imakeidx in the preamble (a
dissertation's index in its contents), sorted for the PDF prose compiles to check the package; in
Word an XE field at each entry and an INDEX field Word fills in. A heading's entries go after it.
Left-out text makes no entries, as the editor sends the document and as it's saved."""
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

from prose import exporting, indexing, pandoc_io  # noqa: E402

SCRIPT = """
import { schema } from "%(root)s/editor/src/schema.js";
import { docToPandoc } from "%(root)s/editor/src/pandoc.js";
import { withoutLeftOut } from "%(root)s/editor/src/leaveout.js";
const N = schema.nodes, M = schema.marks, LO = M.leftout.create();
const t = (s, marks = []) => schema.text(s, marks);
const ix = (term, sub = "") => M.indexentry.create({ term, sub });
const doc = N.doc.create(null, [N.title.create(null, t("Roots in shade")),
  N.heading.create({ level: 1 }, [t("Growth of "), t("auxin", [ix("auxin")]), t(" mutants")]),
  N.paragraph.create(null, [t("We studied "), t("DNA ", [ix("DNA methylation")]), t("methylation", [ix("DNA methylation"), M.em.create()]),
    t(" and "), t("ABA", [ix("hormones", "abscisic acid")]), t(" in "), t("x_y & 50%%", [ix("x_y & 50%%")]), t(" and "),
    t("Ångström", [ix("Ångström")]), t(".")]),
  N.paragraph.create(null, [t("Zanzibarian "), t("cytokinin", [ix("cytokinin"), LO])]),
  N.page_break.create(),
  N.paragraph.create(null, [t("More "), t("auxin", [ix("auxin")]), t(" here.")]),
  N.toc.create({ kind: "index" }),
]);
const out = { saved: docToPandoc(doc, {}, {}), editor: docToPandoc(withoutLeftOut(doc).doc, {}, { leaveOut: true }) };
process.stdout.write(JSON.stringify(out));
"""


def flat(text: str) -> str:
    return " ".join(text.replace("\u00a0", " ").split())


def documents(tmp_path):
    path = tmp_path / "docs.mjs"
    path.write_text(SCRIPT % {"root": ROOT_URL}, encoding="utf-8")
    got = subprocess.run([NODE, str(path)], capture_output=True, text=True, encoding="utf-8")
    assert got.returncode == 0, got.stderr
    return json.loads(got.stdout)


def pdf_pages(data: bytes) -> list[str]:
    import pypdfium2
    doc = pypdfium2.PdfDocument(data)
    return [flat(doc[i].get_textpage().get_text_range()) for i in range(len(doc))]


@pytest.mark.parametrize("key", ["general", "ucdavis_dissertation"])
def test_the_pages_list_each_term_with_its_pages(tmp_path, key):
    import typst
    for mode, pd in documents(tmp_path).items():
        src = pandoc_io.json_to_typst(pd, key, {})
        assert "cytokinin))" not in src and 'term: "cytokinin"' not in src, f"{mode}: an entry from left-out text"
        # (a heading's entry after it, at the start of the paragraph that follows: the contents would print it again)
        head = next(line for line in src.splitlines() if "mutants" in line)
        assert "prose-index" not in head, head
        assert re.search(r'#metadata\(\(term: "auxin"[^)]*\)\)<prose-index>We', src), src[:3000]
        path = tmp_path / f"{key}-{mode}.typ"
        path.write_text(src, encoding="utf-8")
        pages = pdf_pages(typst.compile(str(path), format="pdf"))
        last = next(p for p in reversed(pages) if "Index" in p)
        index = last[last.index("Index"):]
        first = next(i for i, p in enumerate(pages, 1) if "We studied" in p)
        more = next(i for i, p in enumerate(pages, 1) if "More auxin here" in p)
        assert more > first, "the page break"
        shown = lambda n: str(n - first + 1) if key == "general" else None   # noqa: E731
        # (in order, accents aside: Ångström under A, before auxin; a sub-entry under its term)
        order = [index.index(w) for w in ("Ångström", "auxin", "DNA methylation", "hormones", "abscisic acid", "x_y & 50%")]
        assert order == sorted(order), index
        assert "cytokinin" not in index
        if shown(first):
            assert f"auxin, {shown(first)}, {shown(more)}" in index, index
            assert f"DNA methylation, {shown(first)}" in index, index


def test_latex_has_index_and_printindex(tmp_path):
    for key, thesis in (("general", False), ("ucdavis_dissertation", True)):
        for mode, pd in documents(tmp_path).items():
            tex = pandoc_io.json_to_latex(pd, key, {})
            assert "\\usepackage{imakeidx}\n\\makeindex" + ("[intoc]" if thesis else "") + "\n" in tex
            assert tex.index("\\usepackage{imakeidx}") < tex.index("\\begin{document}")
            if "{hyperref}" in tex:
                assert tex.index("\\usepackage{imakeidx}") < tex.index("{hyperref}"), "before hyperref, which links its pages"
            assert "\\printindex" in tex
            body = flat(tex[tex.index("\\begin{document}"):])
            assert "DNA \\emph{methylation}\\index{DNA methylation}" in body
            assert "ABA\\index{hormones!abscisic acid}" in body
            assert "\\index{xy 50@x\\_y \\& 50\\%}" in body
            assert "\\index{angstrom@Ångström}" in body
            assert "cytokinin" not in tex, f"{key} {mode}: left out"
            # (the heading's entry after it, not in it: \\tableofcontents would index it again)
            assert re.search(r"\\(section|chapter)\*?\{Growth of auxin mutants\}", tex), tex[-3000:]
            assert "\\index{auxin}We studied" in body


def test_word_has_xe_fields_and_an_index_field(tmp_path):
    for mode, pd in documents(tmp_path).items():
        out = tmp_path / f"{mode}.docx"
        pandoc_io.json_to_docx(pd, str(out), "general")
        xml = zipfile.ZipFile(out).read("word/document.xml").decode("utf-8")
        codes = [flat(c) for c in re.findall(r"<w:instrText[^>]*>([^<]*)</w:instrText>", xml)]
        assert codes.count('XE "auxin"') == 2, codes
        for want in ('XE "DNA methylation"', 'XE "hormones:abscisic acid"', 'XE "x_y &amp; 50%"', 'XE "Ångström"', 'INDEX \\h "A" \\c "2"'):
            assert want in codes, (want, codes)
        assert not any("cytokinin" in c for c in codes), f"{mode}: left out"
        # (shown filled in, without pages, until Word updates it on opening: terms in order)
        filled = re.findall(r'<w:pStyle w:val="(Index[12])"/></w:pPr>.*?<w:t[^>]*>([^<]*)</w:t>', xml)
        assert filled == [("Index1", "Ångström"), ("Index1", "auxin"), ("Index1", "DNA methylation"), ("Index1", "hormones"),
                          ("Index2", "abscisic acid"), ("Index1", "x_y &amp; 50%")], filled
        assert 'w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> INDEX' in xml


def test_the_sorted_index_for_the_checking_compile():
    idx = "\n".join([
        r"\indexentry{auxin|hyperpage}{3}", r"\indexentry{auxin|hyperpage}{4}", r"\indexentry{auxin|hyperpage}{5}",
        r"\indexentry{auxin|hyperpage}{9}", r"\indexentry{auxin|hyperpage}{3}",
        r"\indexentry{hormones!abscisic acid|hyperpage}{2}", r'\indexentry{Zea ""maize""|hyperpage}{7}',
        r"\indexentry{angstrom@Ångström|hyperpage}{1}", r"\indexentry{xy 50@x\_y \& 50\%|hyperpage}{2}", r"\indexentry{3D imaging}{11}",
    ])
    ind = indexing.make_ind(idx)
    lines = [ln.strip() for ln in ind.splitlines() if ln.strip()]
    assert lines[0] == "\\begin{theindex}" and lines[-1] == "\\end{theindex}"
    items = [ln for ln in lines if ln.startswith(("\\item", "\\subitem"))]
    assert items == [
        "\\item 3D imaging, 11",
        "\\item Ångström, \\hyperpage{1}",
        "\\item auxin, \\hyperpage{3}--\\hyperpage{5}, \\hyperpage{9}",
        "\\item hormones",
        "\\subitem abscisic acid, \\hyperpage{2}",
        "\\item x\\_y \\& 50\\%, \\hyperpage{2}",
        "\\item Zea \"maize\", \\hyperpage{7}",
    ], items
    assert lines.count("\\indexspace") == 4, "a space between letters"


def test_the_preamble_only_with_an_index():
    plain = "\\documentclass{article}\n\\usepackage[hidelinks]{hyperref}\n\\begin{document}\nHi\\index{x}\n\\end{document}\n"
    assert indexing.with_index_package(plain) == plain
    tex = plain.replace("\\end{document}", "\\printindex\n\\end{document}")
    got = indexing.with_index_package(tex)
    assert got.index("\\usepackage{imakeidx}\n\\makeindex\n") < got.index("\\usepackage[hidelinks]{hyperref}")
    assert indexing.with_index_package(got) == got, "once"
    bare = tex.replace("\\usepackage[hidelinks]{hyperref}\n", "")
    got2 = indexing.with_index_package(bare, thesis=True)
    assert "\\makeindex[intoc]\n\\begin{document}" in got2


def test_the_package_pdf_has_the_index(tmp_path):
    """The LaTeX package's checking compile (Tectonic, no makeindex): the index sorted first, so the
    PDF prints it with its pages, and manuscript.ind is in the package."""
    tectonic = exporting.tool("tectonic") or os.path.join(os.path.dirname(sys.executable), "tectonic")
    if not os.path.exists(tectonic):
        pytest.skip("no Tectonic")
    pd = documents(tmp_path)["editor"]
    pkg = tmp_path / "pkg"
    pkg.mkdir()
    (pkg / "manuscript.tex").write_text(pandoc_io.json_to_latex(pd, "general", {}), encoding="utf-8")

    class Progress:
        proc = None

        def part(self, *a, **k): pass

        def check(self): pass
    ok, log = exporting._compile_check(tectonic, str(pkg), Progress())
    assert ok, log[-3000:]
    ind = (pkg / "manuscript.ind").read_text(encoding="utf-8")
    assert "\\item auxin, \\hyperpage{1}, \\hyperpage{2}" in ind, ind
    pages = pdf_pages((pkg / "manuscript.pdf").read_bytes())
    index = " ".join(pages)[" ".join(pages).rindex("Index"):]
    assert "auxin, 1, 2" in index and "abscisic acid, 1" in index, index
