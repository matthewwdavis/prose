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



# Made-up papers and styles: whether a style numbers its citations, and the set-apart marker -----------

MADE_UP = [{"id": "alder2001", "type": "article-journal", "title": "Leaf curl", "container-title": "Journal of Leaf Curl",
            "issued": {"date-parts": [[2001]]}, "author": [{"family": "Alder", "given": "Ann"}]},
           {"id": "quill1999", "type": "article-journal", "title": "Bark beetles", "container-title": "Bark Notes",
            "issued": {"date-parts": [[1999]]}, "author": [{"family": "Quill", "given": "Bo"}]}]


def _style(tmp_path, name, cls, category, citation, macros=""):
    """A made-up style (CSL 1.0): its class, its category's citation-format ("" none), its citation."""
    cat = f'<category citation-format="{category}"/>' if category else ""
    text = (f'<?xml version="1.0" encoding="utf-8"?>\n<style xmlns="http://purl.org/net/xbiblio/csl" class="{cls}" version="1.0">'
            f'<info><title>Made-up {name}</title><id>made-up-{name}</id>{cat}<updated>2026-01-01T00:00:00+00:00</updated></info>'
            f'{macros}<citation>{citation}</citation><bibliography><layout><names variable="author"><name/></names>'
            f'<text variable="title" prefix=". "/></layout></bibliography></style>')
    p = tmp_path / f"{name}.csl"
    p.write_text(text, encoding="utf-8")
    return str(p)


NUMBERS = '<layout prefix="[" suffix="]" delimiter=","><text macro="the-number"/></layout>'
NUMBER_MACRO = '<macro name="the-number"><text variable="citation-number"/></macro>'
AUTHOR_YEAR = ('<sort><key variable="citation-number"/></sort><layout prefix="(" suffix=")" delimiter="; "><group delimiter=" ">'
               '<names variable="author"><name form="short"/></names><date variable="issued"><date-part name="year"/></date></group></layout>')
AUTHOR_ONLY = '<layout prefix="(" suffix=")" delimiter="; "><names variable="author"><name form="short"/></names></layout>'
NOTE = '<layout suffix="." delimiter="; "><group delimiter=", "><names variable="author"><name form="short"/></names><text variable="title"/></group></layout>'
SEE_ALSO = {"keys": ["alder2001", "quill1999"], "each": {"quill1999": {"prefix": "see also"}}}


@pytest.mark.parametrize("journal,want", [("plos_genetics", "[1; see also 2]"), ("nature", "<sup>1; see also 2</sup>")])
def test_the_set_apart_marker_never_prints_without_a_text_after(tmp_path, journal, want):
    """A numbered journal's citation of two papers, the second with its own text before and no paper
    with a text after: "[1; see also 2]", never the filter's marker ("[1,PROSECITEDELIMX see also 2]"),
    in the editor's text and on the pages, with no other citation in the document."""
    csl = journals.journal(journal)["csl"]
    assert pandoc_io.citation_texts([SEE_ALSO], MADE_UP, csl) == [want]
    refs = pandoc_io.write_style_references(str(tmp_path / "refs.json"), MADE_UP, csl)
    blocks = [{"t": "Para", "c": [S("J:"), SP, pandoc_io.cite_inline(SEE_ALSO["keys"], "normal", "", "", SEE_ALSO["each"]), SP, S("end.")]}]
    typ = pandoc_io.json_to_typst(_doc(blocks), journal, {}, refs_path=refs, csl=csl)
    assert "PROSECITE" not in typ
    got = re.search(r"J:\s?(.*?)\s*end\.", typ).group(1).replace("\\", "")
    assert got == (f"#super[{re.sub(r'</?sup>', '', want)}]" if journal == "nature" else want), got


def test_a_style_with_no_category_numbers_from_its_citation(tmp_path):
    """A style without a citation-format category: numbered when its citation prints a citation number
    (here through a macro), author and year when it prints those (a sort on the citation number is no
    number printed); never numbered by default."""
    numbered = _style(tmp_path, "numbers", "in-text", "", NUMBERS, NUMBER_MACRO)
    author_year = _style(tmp_path, "author-year", "in-text", "", AUTHOR_YEAR)
    intext = {"keys": ["alder2001"], "form": "intext"}
    assert pandoc_io.citation_texts([SEE_ALSO, intext], MADE_UP, numbered) == ["[1; see also 2]", "Alder [1]"]
    assert pandoc_io.citation_texts([SEE_ALSO, intext], MADE_UP, author_year) == ["(Alder 2001; see also Quill 1999)", "Alder (2001)"]


def test_an_author_style_and_a_note_style_are_not_numbered(tmp_path):
    """A style whose category says "author" cites as citeproc writes it (never "Alder (Alder)"); a note
    style's year only is its footnote, never "(2001)" in the sentence, whatever its category says."""
    author = _style(tmp_path, "author", "in-text", "author", AUTHOR_ONLY)
    assert pandoc_io.citation_texts([SEE_ALSO, {"keys": ["alder2001"], "form": "intext"}], MADE_UP, author) == \
        ["(Alder; see also Quill)", "Alder"]
    for category in ("note", "numeric", ""):
        note = _style(tmp_path, f"note-{category or 'none'}", "note", category, NOTE)
        year = pandoc_io.citation_texts([{"keys": ["alder2001"], "form": "year"}], MADE_UP, note)[0]
        assert "(2001)" not in year and "footnote-ref" in year, (category, year)


def _corpus_records() -> list:
    """The made-up reference corpus's records (tests/data/reference_corpus), each with its own id."""
    import glob
    import os
    from prose import bibtexin
    out = {}
    for path in sorted(glob.glob(os.path.join(os.path.dirname(__file__), "data", "reference_corpus", "*.json"))):
        with open(path, encoding="utf-8") as fh:
            for e in json.load(fh)["entries"]:
                for r in (bibtexin.read(e["bibtex"]) if "bibtex" in e else [e["csl"]]):
                    r = dict(r, id=f"corpus{len(out) + 1}")
                    out[r["id"]] = r
    return list(out.values())


def _every_combination(keys: list, with_after: bool) -> list:
    """Citations of two papers each (the corpus's, in turn) in every form, with every combination of
    text before and after: the citation's own and each paper's; with_after False: none after anywhere."""
    import itertools
    out, n = [], 0
    for form in ("normal", "intext", "year", "author"):
        for pre, post, pre1, post1, pre2, post2 in itertools.product((0, 1), repeat=6):
            if not with_after and (post or post1 or post2):
                continue
            a, b = keys[n % len(keys)], keys[(n + 1) % len(keys)]
            n += 1
            each = {}
            if pre1 or post1:
                each[a] = {"prefix": "compare" if pre1 else "", "suffix": "p. 3" if post1 else ""}
            if pre2 or post2:
                each[b] = {"prefix": "see also" if pre2 else "", "suffix": "Fig. 2" if post2 else ""}
            out.append({"keys": [a, b], "form": form, "prefix": "e.g." if pre else "", "suffix": "and references therein" if post else "",
                        "each": each})
    return out


def test_no_stand_in_prints_for_any_style_or_combination(tmp_path):
    """The last line of defence: whatever the text before and after, in any form, in every style prose
    ships, the filter's stand-ins (PROSECITEDELIMX, PROSECITESFX…) and its classes never print, in the
    editor's text or on the pages (tests/test_csl_suite.py: the same over the CSL processor suite)."""
    import glob
    import os
    from concurrent.futures import ThreadPoolExecutor
    records = _corpus_records()
    keys = [r["id"] for r in records]
    styles = sorted(glob.glob(os.path.join(os.path.dirname(pandoc_io.CITEFORMS), "..", "templates", "csl", "*.csl")))
    assert len(styles) >= 18 and len(records) >= 40

    def check(csl):
        bad = []
        for with_after in (False, True):
            cits = _every_combination(keys, with_after)
            texts = pandoc_io.citation_texts(cits, records, csl)
            bad += [(os.path.basename(csl), "editor", c, t) for c, t in zip(cits, texts) if "PROSECITE" in t or "prose-cf" in t]
            refs = pandoc_io.write_style_references(str(tmp_path / f"{os.path.basename(csl)}-{with_after}.json"), records, csl)
            blocks = [{"t": "Para", "c": [pandoc_io.cite_inline(c["keys"], c["form"], c["prefix"], c["suffix"], c["each"])]} for c in cits]
            typ = pandoc_io.json_to_typst(_doc(blocks), "plos_genetics", {}, refs_path=refs, csl=csl)
            if "PROSECITE" in typ or "prose-cf" in typ:
                bad.append((os.path.basename(csl), "pages", with_after, re.findall(r".{0,40}PROSECITE.{0,40}|.{0,40}prose-cf.{0,40}", typ)[:3]))
        return bad

    with ThreadPoolExecutor(max_workers=min(8, os.cpu_count() or 2)) as pool:
        bad = [b for found in pool.map(check, styles) for b in found]
    assert not bad, bad[:5]


def test_a_text_after_a_quoted_title_in_a_punctuation_in_quote_locale(tmp_path):
    """A style that quotes the title in its citation, in a locale that puts punctuation inside quotes
    (en-US): the comma citeproc writes before the held-back text after goes inside the quote, and is
    taken out from there when the text after brings its own punctuation, a full stop moving in as
    citeproc moves it: "“Leaf curl.” And so on.", "“Leaf curl”; also elsewhere.", never "“Leaf curl,”.";
    a text after that starts with a comma keeps the comma inside ("“Leaf curl,” 23.")."""
    quoted = ('<layout delimiter="; " suffix="."><group delimiter=", "><names variable="author"><name form="short"/></names>'
              '<text variable="title" quotes="true"/></group></layout>')
    csl = _style(tmp_path, "quoted", "note", "note", quoted)
    want = {". And so on": "Alder, “Leaf curl.” And so on.", "; also elsewhere": "Alder, “Leaf curl”; also elsewhere.",
            ", 23": "Alder, “Leaf curl,” 23."}
    texts = pandoc_io.citation_texts([{"keys": ["alder2001"], "suffix": s} for s in want], MADE_UP, csl)
    notes = [re.sub(r"<[^>]+>|↩︎", "", t) for t in texts if "footnote-back" in t]
    assert notes == list(want.values()), notes
