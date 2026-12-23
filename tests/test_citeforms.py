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


def test_a_paper_of_several_with_its_own_page(refs_path):
    """A citation of several papers, each with its own page (archive's Word add-in, a Word file prose
    wrote: the editor's citeforms.js each): every page printed where it belongs, on the pages, in the
    editor's text, and in LaTeX; none read by citeproc as a locator a numbered style leaves out."""
    each = {"smith2020": {"suffix": "p. 3"}, "jones2019": {"prefix": "also"}}
    cite = pandoc_io.cite_inline(["smith2020", "jones2019"], "normal", "see", "p. 5", each)
    assert [c["citationSuffix"] for c in cite["c"][0]] == [[S(","), SP, S("p."), SP, S("3")], [S(","), SP, S("p."), SP, S("5")]]
    assert [c["citationPrefix"] for c in cite["c"][0]] == [[S("see")], [S("also")]]
    blocks = [{"t": "Para", "c": [S("G:"), SP, cite, SP, S("end.")]},
              {"t": "Para", "c": [S("H:"), SP, pandoc_io.cite_inline(["smith2020", "jones2019"], "intext", "", "p. 5", each), SP, S("end.")]}]

    def lines(text):
        return {m.group(1): m.group(2) for m in (re.match(r"^([GH]):\s?(.*?)\s*end\.$", ln.strip()) for ln in text.splitlines()) if m}

    def typst(journal):
        return pandoc_io.json_to_typst(_doc(blocks), journal, {}, refs_path=refs_path, csl=journals.journal(journal)["csl"])
    assert lines(typst("genetics")) == {"G": "\\(see Smith et al. 2020, p. 3\\; also Jones 2019, p. 5)",
                                        "H": "Smith et al. (2020, p. 3) and also Jones (2019, p. 5)"}
    n = typst("nature")
    assert "PROSECITESFX" not in n
    got = lines(n)
    assert "p. 3" in got["G"] and "p. 5" in got["G"] and got["G"].index("p. 3") < got["G"].index("p. 5")
    assert got["H"] == "Smith et al.#super[1, p. 3] and also Jones#super[2, p. 5]"
    # The editor's text, as the pages have it
    cits = [{"keys": ["smith2020", "jones2019"], "prefix": "see", "suffix": "p. 5", "each": each},
            {"keys": ["smith2020", "jones2019"], "form": "intext", "suffix": "p. 5", "each": each}]
    assert pandoc_io.citation_texts(cits, REFS, journals.journal("genetics")["csl"]) == [
        "(see Smith et al. 2020, p. 3; also Jones 2019, p. 5)", "Smith et al. (2020, p. 3) and also Jones (2019, p. 5)"]
    # LaTeX's natbib: each paper's own page in its own \citet
    tex = lines(pandoc_io.json_to_latex(_doc(blocks), "genetics", {}))
    assert tex["H"] == "\\citet[p. 3]{smith2020} and also \\citet[p. 5]{jones2019}"


@pytest.mark.parametrize("journal,sup", [("nature", True), ("plos_genetics", False), ("pnas", False)])
def test_a_numbered_journal_sets_a_paper_with_its_own_page_apart(refs_path, tmp_path, journal, sup):
    """A numbered journal's citation of several papers, each with its own page: "see 1, p. 3; 2, p. 5",
    not the style's comma between numbers ("see 1, p. 3,2, p. 5": no space, and no telling where one
    paper's page ends and the next paper starts). The papers without one still with the style's comma,
    a text after only the last still the whole citation's. The same on the pages, in the editor's
    text, in Word and in LaTeX (natbib's own: \\citetext with "; ")."""
    each = {"smith2020": {"suffix": "p. 3"}}
    blocks = [{"t": "Para", "c": [S("G:"), SP, pandoc_io.cite_inline(["smith2020", "jones2019"], "normal", "see", "p. 5", each), SP, S("end.")]},
              {"t": "Para", "c": [S("H:"), SP, pandoc_io.cite_inline(["smith2020", "jones2019"], "normal", "", "p. 5"), SP, S("end.")]},
              {"t": "Para", "c": [S("I:"), SP, pandoc_io.cite_inline(["smith2020", "jones2019"], "normal", "", "", {"jones2019": {"prefix": "also"}}), SP, S("end.")]}]
    csl = journals.journal(journal)["csl"]
    delim = ", " if journal == "pnas" else ","

    def lines(text):
        return {m.group(1): m.group(2) for m in (re.match(r"^([GHI]):\s?(.*?)\s*end\.$", ln.strip()) for ln in text.splitlines()) if m}
    br = {"nature": ("", ""), "plos_genetics": ("[", "]"), "pnas": ("(", ")")}[journal]
    want = {"G": f"{br[0]}see 1, p. 3; 2, p. 5{br[1]}", "H": f"{br[0]}1{delim}2, p. 5{br[1]}", "I": f"{br[0]}1; also 2{br[1]}"}
    # The editor's text
    cits = [{"keys": ["smith2020", "jones2019"], "prefix": "see", "suffix": "p. 5", "each": each},
            {"keys": ["smith2020", "jones2019"], "suffix": "p. 5"}, {"keys": ["smith2020", "jones2019"], "each": {"jones2019": {"prefix": "also"}}}]
    texts = pandoc_io.citation_texts(cits, REFS, csl)
    assert [re.sub(r"</?sup>", "", t) for t in texts] == [want["G"], want["H"], want["I"]]
    # The pages
    typ = pandoc_io.json_to_typst(_doc(blocks), journal, {}, refs_path=refs_path, csl=csl)
    got = {k: v.replace("\\", "") for k, v in lines(typ).items()}
    for k, v in want.items():
        assert got[k] == (f"#super[{v}]" if sup else v), (k, got[k])
    assert "PROSECITE" not in typ
    # Word
    out = str(tmp_path / "out.docx")
    pandoc_io.json_to_docx(_doc(blocks), out, journal, refs_path=refs_path, csl=csl)
    text = pandoc_io.run([out, "-t", "plain", "--wrap=none"]).decode("utf-8")
    got = {k: v.replace("^(", "").replace(")", "") if sup else v for k, v in lines(text).items()}
    for k, v in want.items():
        assert got[k] == v, (k, got[k])
    assert "PROSECITE" not in text
    # LaTeX in the journal's style (citeproc's), and with natbib (its own "; " between papers with their own text)
    tex = pandoc_io.json_to_latex(_doc(blocks), journal, {}, refs_path=refs_path, csl=csl)
    got = {k: v.replace("{[}", "[").replace("{]}", "]") for k, v in lines(tex).items()}   # (LaTeX's brackets kept as text)
    for k, v in want.items():
        assert got[k] == (f"\\textsuperscript{{{v}}}" if sup else v), (k, got[k])
    nat = pandoc_io.json_to_latex(_doc(blocks), journal, {})
    assert "G: \\citetext{\\citealp[see][p. 3]{smith2020}; \\citealp[p. 5]{jones2019}}" in nat


CUT_SHORT = [
    {"id": "quill2019", "type": "article-journal", "title": "Cut short lists", "container-title": "Nature Methods", "issued": {"date-parts": [[2019]]},
     "author": [{"family": "Quill", "given": "A."}, {"family": "Others"}]},
    {"id": "ferrow2018", "type": "article-journal", "title": "Lists", "container-title": "Cell", "issued": {"date-parts": [[2018]]},
     "author": [{"family": "Ferrow", "given": "B."}, {"family": "al.", "given": "et"}]},
    {"id": "others2017", "type": "article-journal", "title": "A person", "container-title": "Cell", "issued": {"date-parts": [[2017]]},
     "author": [{"family": "Others", "given": "Jane"}, {"family": "Quill", "given": "A."}]},
]


@pytest.mark.parametrize("journal,a,d", [
    ("nature", "Quill et al.#super[1]", "Ferrow et al."),
    ("plos_genetics", "Quill et al. \\[1\\]", "Ferrow et al."),
    ("genetics", "Quill et al. (2019)", "Ferrow et al."),
])
def test_a_list_cut_short_is_et_al_in_every_form(tmp_path, journal, a, d):
    """Review P2: a list cut short ("others", "Others", "et al.") is "Quill et al." in the sentence and
    author only, in numbered and author-year journals, on the pages and in the editor's text; never
    "Quill and others" or an author called others. A person called Others stays a person."""
    csl = journals.journal(journal)["csl"]
    refs = pandoc_io.write_style_references(str(tmp_path / "refs.json"), CUT_SHORT, csl)
    blocks = [{"t": "Para", "c": [S("A:"), SP, pandoc_io.cite_inline(["quill2019"], "intext"), SP, S("end.")]},
              {"t": "Para", "c": [S("D:"), SP, pandoc_io.cite_inline(["ferrow2018"], "author"), SP, S("end.")]},
              {"t": "Para", "c": [S("E:"), SP, pandoc_io.cite_inline(["others2017"], "author"), SP, S("end.")]}]
    typ = pandoc_io.json_to_typst(_doc(blocks), journal, {}, refs_path=refs, csl=csl)
    got = _lines(typ)
    assert got["A"] == a and got["D"] == d and got["E"] == "Others and Quill", got
    texts = [re.sub(r"<[^>]+>", "", t) for t in pandoc_io.citation_texts(
        [{"keys": ["quill2019"], "form": "intext"}, {"keys": ["ferrow2018"], "form": "author"}, {"keys": ["others2017"], "form": "author"}], CUT_SHORT, csl)]
    assert texts[0].startswith("Quill et al.") and texts[1] == "Ferrow et al." and texts[2] == "Others and Quill", texts
    for text in [typ] + texts:
        assert not re.search(r"\band others\b|Quill and Others|and al\.", text), text


def test_the_et_al_test_is_labapps_in_the_lua_filter_too(tmp_path):
    """The names that only say a list is cut short (tests/data/et_al_cases.json) as labapp's
    format.is_et_al reads them, and the Lua filter's copy agreeing name for name (the editor's copy:
    editor/tests/citeforms.test.mjs)."""
    import os
    import subprocess
    from prose._labapp.references import format as fmt
    path = os.path.join(os.path.dirname(__file__), "data", "et_al_cases.json")
    with open(path, encoding="utf-8") as fh:
        cases = json.load(fh)
    want = [fmt.is_et_al(p) for p in cases["marker"] + cases["person"]]
    assert want == [True] * len(cases["marker"]) + [False] * len(cases["person"])
    script = tmp_path / "cases.lua"
    script.write_text(f"""local m = dofile({json.dumps(pandoc_io.CITEFORMS)})
local fh = io.open({json.dumps(path)}); local cases = pandoc.json.decode(fh:read("a"), false); fh:close()
local out = {{}}
for _, kind in ipairs({{"marker", "person"}}) do for _, p in ipairs(cases[kind]) do out[#out + 1] = m.is_others(p) end end
print(pandoc.json.encode(out))
""", encoding="utf-8")
    got = subprocess.run([pandoc_io.pandoc_path(), "lua", str(script)], capture_output=True, text=True, check=True)
    assert json.loads(got.stdout) == want

