"""Citation forms (natbib's set): author in the sentence, the usual bracket, year only and author only,
with text before and after, on the pages (Typst), in Word, in LaTeX (natbib, or the journal's style
written out), in a dissertation's chapters and in the editor's author-year text (citation_texts).
The editor's side: editor/tests/citeforms.test.mjs; the filter: prose/filters/citeforms.lua."""
import json
import re
import zipfile

import pytest

from prose import journals, pandoc_io

REFS = [
    {"id": "smith2020", "type": "article-journal", "title": "Shoots", "container-title": "Nature", "issued": {"date-parts": [[2020]]},
     "author": [{"family": "Smith", "given": "Jane"}, {"family": "Lee", "given": "A"}, {"family": "Wong", "given": "B"}]},
    {"id": "jones2019", "type": "article-journal", "title": "Roots", "container-title": "Cell", "issued": {"date-parts": [[2019]]},
     "author": [{"family": "Jones", "given": "Bob"}]},
    {"id": "lee2018", "type": "article-journal", "title": "Leaves", "container-title": "Cell", "issued": {"date-parts": [[2018]]},
     "author": [{"family": "Lee", "given": "A"}, {"family": "Park", "given": "C"}]},
]

S = lambda s: {"t": "Str", "c": s}   # noqa: E731
SP = {"t": "Space"}
LINES = {
    "A": pandoc_io.cite_inline(["smith2020"], "intext"),
    "B": pandoc_io.cite_inline(["smith2020"], "normal", "see", "Fig. 3"),
    "C": pandoc_io.cite_inline(["smith2020"], "year"),
    "D": pandoc_io.cite_inline(["lee2018"], "author"),
    "E": pandoc_io.cite_inline(["smith2020", "jones2019"], "intext", "see", "p. 4"),
    "F": pandoc_io.cite_inline(["jones2019"], "normal", "", "; also"),
}


def _doc(blocks=None):
    blocks = blocks or [{"t": "Para", "c": [S(f"{k}:"), SP, v, SP, S("end.")]} for k, v in LINES.items()]
    return {"pandoc-api-version": [1, 23, 1], "meta": {"title": {"t": "MetaInlines", "c": [S("Shoots")]}}, "blocks": blocks}


def _lines(text: str) -> dict:
    out = {}
    for line in text.splitlines():
        m = re.match(r"^([A-F]):\s?(.*?)\s*end\.$", line.strip())
        if m:
            out[m.group(1)] = m.group(2)
    return out


@pytest.fixture
def refs_path(tmp_path):
    p = tmp_path / "refs.json"
    p.write_text(json.dumps(REFS))
    return str(p)


def test_the_editors_text_in_each_form_author_year_and_numbered():
    cits = [["smith2020"], {"keys": ["smith2020"], "form": "intext"}, {"keys": ["smith2020"], "form": "year"},
            {"keys": ["lee2018"], "form": "author"}, {"keys": ["smith2020"], "prefix": "see", "suffix": "Fig. 3"},
            {"keys": ["smith2020", "jones2019"], "form": "intext", "prefix": "see", "suffix": "p. 4"}]
    g = pandoc_io.citation_texts(cits, REFS, journals.journal("genetics")["csl"])
    assert g == ["(Smith et al. 2020)", "Smith et al. (2020)", "(2020)", "Lee and Park", "(see Smith et al. 2020, Fig. 3)",
                 "see Smith et al. (2020) and Jones (2019, p. 4)"]
    # (a numbered style: "Smith et al. [3]" as natbib's \citet, year only in brackets of its own, the text after as typed)
    n = pandoc_io.citation_texts(cits, REFS, journals.journal("plos_genetics")["csl"])
    assert n == ["[1]", "Smith et al. [1]", "(2020)", "Lee and Park", "[see 1, Fig. 3]", "see Smith et al. [1] and Jones [3, p. 4]"]
    # (the old way of asking, keys alone, still answered)
    assert pandoc_io.citation_texts([["jones2019"]], REFS, journals.journal("genetics")["csl"]) == ["(Jones 2019)"]


def test_latex_with_natbib():
    tex = pandoc_io.json_to_latex(_doc(), "genetics", {})
    got = _lines(tex)
    assert got["A"] == "\\citet{smith2020}"
    assert got["B"] == "\\citep[see][Fig. 3]{smith2020}"
    assert got["C"] == "\\citeyearpar{smith2020}"
    assert got["D"] == "\\citeauthor{lee2018}"
    assert got["E"] == "see \\citet{smith2020} and \\citet[p. 4]{jones2019}"


@pytest.mark.parametrize("journal,want", [
    ("genetics", {"A": "Smith et al. (2020)", "B": "\\(see Smith et al. 2020, Fig. 3)", "C": "\\(2020)", "D": "Lee and Park",
                  "E": "see Smith et al. (2020) and Jones (2019, p. 4)", "F": "\\(Jones 2019\\; also)"}),
    ("nature", {"A": "Smith et al.#super[1]", "B": "#super[see 1, Fig. 3]", "C": "(2020)", "D": "Lee and Park",
                "E": "see Smith et al.#super[1] and Jones#super[3, p. 4]", "F": "#super[3\\; also]"}),
])
def test_the_pages(refs_path, journal, want):
    typ = pandoc_io.json_to_typst(_doc(), journal, {}, refs_path=refs_path, csl=journals.journal(journal)["csl"])
    got = _lines(typ)
    for k, v in want.items():
        assert got.get(k, "") == v, (k, got.get(k))
    assert "PROSECITESFX" not in typ and "prose-cf" not in typ
    # (author only and year only still cite their papers: in the reference list, numbered in order: Lee,
    # cited by its author only in D, is 2 and Jones 3)
    assert typ.count("Leaves") == 1 and typ.count("Roots") == 1


def test_word(refs_path, tmp_path):
    out = str(tmp_path / "out.docx")
    pandoc_io.json_to_docx(_doc(), out, "genetics", refs_path=refs_path, csl=journals.journal("genetics")["csl"])
    text = pandoc_io.run([out, "-t", "plain", "--wrap=none"]).decode("utf-8")
    got = _lines(text)
    assert got["A"] == "Smith et al. (2020)" and got["D"] == "Lee and Park" and got["B"] == "(see Smith et al. 2020, Fig. 3)"
    with zipfile.ZipFile(out) as z:
        assert "prose-cite-suffixes" not in z.read("docProps/custom.xml").decode("utf-8")


def test_latex_in_the_journals_style(refs_path):
    tex = pandoc_io.json_to_latex(_doc(), "genetics", {}, refs_path=refs_path, csl=journals.journal("genetics")["csl"])
    got = _lines(tex)
    assert got["A"] == "Smith et al. (2020)" and got["D"] == "Lee and Park" and got["E"] == "see Smith et al. (2020) and Jones (2019, p. 4)"


def test_a_dissertations_chapters(refs_path):
    """Each chapter's citations formatted on their own (prose.lua chapter_citations): in their forms too."""
    blocks = [{"t": "Header", "c": [1, ["intro", [], []], [S("Introduction")]]},
              {"t": "Para", "c": [S("A:"), SP, pandoc_io.cite_inline(["smith2020"], "intext"), SP, S("end.")]},
              {"t": "Header", "c": [1, ["second", [], []], [S("Second")]]},
              {"t": "Para", "c": [S("D:"), SP, pandoc_io.cite_inline(["lee2018"], "author"), SP, S("end.")]},
              {"t": "Para", "c": [S("B:"), SP, pandoc_io.cite_inline(["lee2018"], "normal", "see", "Fig. 3"), SP, S("end.")]}]
    j = "ucdavis_dissertation"
    typ = pandoc_io.json_to_typst(_doc(blocks), j, {}, refs_path=refs_path, csl=journals.journal(j)["csl"])
    got = _lines(typ)
    assert got["D"] == "Lee and Park" and "PROSECITESFX" not in typ
    assert got["A"].startswith("Smith et al") and "see" in got["B"] and "Fig. 3" in got["B"]
