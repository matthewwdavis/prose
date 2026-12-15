"""Supplementary figures and tables placed in the document (Matthew's request, 2026-12-09): under a
supplementary heading ("Supplementary Figures"), or set so (Numbered As: Supplementary, Extended
Data), each is numbered on its own from 1 and named as the journal names it (Nature's Supplementary
Fig. 1 and Extended Data Fig. 1, Science's fig. S1, PLOS's S1 Fig…), not on from the main text's
figures; a journal without Extended Data numbers those with its supplementary ones. The same label,
number and cross-reference text in the editor, on the pages (Typst), in Word and in LaTeX, for every
shipped journal, figures and tables alike (editor/tools/parts-json.mjs runs the editor's numbering)."""
import json
import os
import re
import subprocess
import sys
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NODE = os.path.join(os.path.dirname(sys.executable), "node")
sys.path.insert(0, ROOT)

from prose import journals, pandoc_io  # noqa: E402

TABLE = """| A | B |
|---|---|
| 1 | 2 |"""
DOC = f"""---
title: "Leaf area"
---

# Results

Trees die, as @fig-main01 shows; see @fig-supp01, @fig-ed01, @tbl-main01, @tbl-supp01 and @tbl-ed01.

![Main one.](assets/22222222.png){{#fig-main01 width="40mm" height="20mm"}}

::: {{#tbl-main01}}
{TABLE}

: Main table.
:::

# Supplementary Figures

![Supp one.](assets/22222222.png){{#fig-supp01 width="40mm" height="20mm"}}

::: {{#tbl-supp01}}
{TABLE}

: Supp table.
:::

# Discussion

As @fig-main02 shows.

![Main two.](assets/22222222.png){{#fig-main02 width="40mm" height="20mm"}}

![Extended one.](assets/22222222.png){{#fig-ed01 part="extended" width="40mm" height="20mm"}}

::: {{#tbl-ed01 part="extended"}}
{TABLE}

: Extended table.
:::
"""
# (every shipped journal but those numbering otherwise: a dissertation by chapter, the cover letter)
KEYS = [k for k, j in journals.public().items() if not j.get("thesis") and not j.get("letter") and k != "cover_letter"
        and not k.startswith("my_")]


def editor(key, doc=DOC, convert=False, pd=None):
    pd = pd or pandoc_io.md_to_json(doc)
    out = subprocess.run([NODE, os.path.join(ROOT, "editor", "tools", "parts-json.mjs")],
                         input=json.dumps({"pandoc": pd, "journal": journals.public()[key], "convert": convert}),
                         capture_output=True, text=True, encoding="utf-8", check=True).stdout
    return json.loads(out)


def legend(spec, n):
    """[words before, the number with the words after] as a legend labels it (numbering.js suppLegend)."""
    before, after = spec.get("legend") or spec["one"]
    return before.strip(), f"{'S' if spec.get('s') else ''}{n}{after}"


def reference(spec, n):
    before, after = spec["one"]
    return f"{before}{'S' if spec.get('s') else ''}{n}{after}"


def expected(key):
    """{id: (legend's words, its number, the text's reference)} for the document's items in a journal."""
    j = journals.public()[key]
    s = j["supplement"]
    ed_fig, ed_tbl = s.get("extended"), s.get("extended_tbl")
    fig = (j["figure_refs"].get("main") or [j["label"]])[0]
    out = {"fig-main01": (j["label"], "1", f"{fig} 1"), "fig-main02": (j["label"], "2", f"{fig} 2"), "tbl-main01": ("Table", "1", "Table 1")}
    out["fig-supp01"] = (*legend(s["fig"], 1), reference(s["fig"], 1))
    out["tbl-supp01"] = (*legend(s["tbl"], 1), reference(s["tbl"], 1))
    out["fig-ed01"] = (*legend(ed_fig, 1), reference(ed_fig, 1)) if ed_fig else (*legend(s["fig"], 2), reference(s["fig"], 2))
    out["tbl-ed01"] = (*legend(ed_tbl, 1), reference(ed_tbl, 1)) if ed_fig and ed_tbl else (*legend(s["tbl"], 2), reference(s["tbl"], 2))
    return out


def joined(words, num):
    return f"{words} {num}".strip()


def flat(t):
    """Text as compared: non-breaking spaces (and LaTeX's ~, Typst's ~) and line breaks as spaces."""
    return re.sub(r"\s+", " ", re.sub("[\u00a0~]", " ", t))


def typst_text(src):
    """Typst source with a reference kept from breaking (each letter boxed: a journal's long words)
    written as its letters."""
    return re.sub(r'#\{\(((?:box\("[^"]*"\)(?:, )?)+)\)\.join\(\)\}', lambda m: "".join(re.findall(r'box\("([^"]*)"\)', m.group(1))), src)


@pytest.fixture(scope="module")
def ws(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("supp-naming")
    old = os.environ.get("PROSE_CACHE")
    os.environ["PROSE_CACHE"] = str(tmp / "cache")
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.workspace
    importlib.reload(prose.workspace)
    from PIL import Image
    w = prose.workspace.Workspace()
    Image.new("RGB", (472, 236), (90, 140, 200)).save(os.path.join(w.assets, "22222222.png"), dpi=(300, 300))
    yield w
    w.close()
    if old is None:
        os.environ.pop("PROSE_CACHE", None)
    else:
        os.environ["PROSE_CACHE"] = old


@pytest.mark.parametrize("key", KEYS)
def test_editor_numbers_each_part_on_its_own(key):
    got = editor(key)
    want = expected(key)
    for item, (words, num, _ref) in want.items():
        assert got["labels"][item] == joined(words, num), (key, item)
    # (the main text's figures go on past the supplementary ones: Fig. 2, not Fig. 4)
    assert got["numbers"]["fig-main02"] == "fig:2" and got["numbers"]["fig-supp01"].startswith("sfig:")
    refs = {x["target"]: x["text"] for x in got["xrefs"]}
    for item, (_w, _n, ref) in want.items():
        assert refs[item] == ref, (key, item, refs[item])


@pytest.mark.parametrize("key", KEYS)
def test_pages_name_and_number_them(ws, key):
    got = editor(key)
    src = pandoc_io.json_to_typst(got["pandoc"], key, journals.typst_variables(key, False, {}, None, None), cwd=ws.dir)
    want = expected(key)
    for item in ("fig-supp01", "tbl-supp01", "fig-ed01", "tbl-ed01"):
        words, num, ref = want[item]
        kind = got["numbers"][item].split(":")[0]
        assert f'kind: "{kind}", supplement: {f"[{words}]" if words else "none"}, numbering: _ => "{num}"' in src, (key, item)
        assert flat(ref) in flat(typst_text(src)), (key, item, ref)
    # (the main text's: the pages' own figures, numbered 1 and 2)
    assert "<fig-main02>" in src and 'kind: "sfig"' in src


@pytest.mark.parametrize("key", KEYS)
def test_word_names_and_numbers_them(ws, key, tmp_path):
    from prose import exporting
    got = editor(key)
    path = str(tmp_path / "m.docx")
    exporting.export_docx(ws, got["pandoc"], {"journal": key}, [], path)
    with zipfile.ZipFile(path) as z:
        xml = z.read("word/document.xml").decode("utf-8")
    paras = [flat("".join(re.findall(r"<w:t(?: [^>]*)?>([^<]*)</w:t>", p))) for p in re.findall(r"<w:p[ >].*?</w:p>", xml, re.S)]
    body = next(p for p in paras if p.startswith("Trees die"))
    for item, (words, num, ref) in expected(key).items():
        label = flat(joined(words, num))
        assert any(p.startswith(label) and re.match(r"[ |.:—–-]", p[len(label):len(label) + 1] or " ") for p in paras), (key, item, label)
        # (the main text's references as the journal places them: Genome Research's "Figure 1" outside brackets)
        if "main" not in item:
            assert flat(ref) in body, (key, item, ref)


@pytest.mark.parametrize("key", [k for k in KEYS if journals.template_spec(k)])
def test_latex_names_and_numbers_them(ws, key, tmp_path):
    from prose import exporting
    got = editor(key)
    path = str(tmp_path / "m.zip")
    try:
        exporting.export_latex(ws, got["pandoc"], {"journal": key}, [], path, build_pdf=False)
    except FileNotFoundError as e:   # (a publisher's files fetched on first use: not on this computer)
        pytest.skip(str(e))
    with zipfile.ZipFile(path) as z:
        tex = z.read("manuscript/manuscript.tex").decode("utf-8")
    # (a journal's long words: breakable between letters, \hspace{0pt}, read as the words)
    tex = tex.replace("\\hspace{0pt}", "")
    for item, env in (("fig-supp01", "figure"), ("fig-ed01", "figure"), ("tbl-supp01", "table"), ("tbl-ed01", "table")):
        words, num, ref = expected(key)[item]
        name, the = words, num
        if not words:   # (PLOS's "S1 Fig": its first word the name, the rest the number)
            name, the = num.split(" ", 1)
        d = "\\def" if env == "figure" else "\\gdef"
        assert f"{d}\\{env}name{{{name}}}{d}\\the{env}{{{the}}}" in tex.replace("~", " "), (key, item)
        assert flat(ref) in flat(tex), (key, item, ref)
    # (the main text's figures keep the class's own numbers: no figure of theirs renamed)
    assert tex.count("\\def\\figurename") == 2 and tex.count("\\gdef\\tablename") == 2


def test_latex_compiles_with_them(ws, tmp_path):
    """Tectonic sets the labels: Nature's Supplementary Figure 1 and Extended Data Fig. 1, the main
    text's figures 1 and 2 (PNAS, whose class places its figures later, too)."""
    from prose import exporting
    from prose.tools import tool
    if not tool("tectonic"):
        pytest.skip("Tectonic isn't installed")
    for key in ("nature", "pnas"):
        got = editor(key)
        path = str(tmp_path / f"{key}.zip")
        res = exporting.export_latex(ws, got["pandoc"], {"journal": key}, [], path, build_pdf=True)
        assert res["pdf"], (key, res.get("log", "")[-2000:])


def test_typed_references_link_to_the_kind_they_name():
    """Typed "Supplementary Fig. 1", "Fig. S1", "Extended Data Fig. 1" link to the item of that kind
    (Nature's two kinds apart), and switching journals rewrites them both ways."""
    typed = DOC.replace("Trees die, as @fig-main01 shows; see @fig-supp01, @fig-ed01, @tbl-main01, @tbl-supp01 and @tbl-ed01.",
                        "Trees die (Fig. 1). Leaves fall (Supplementary Fig. 1). Bark peels (Extended Data Fig. 1). Roots rot (Fig. S1).")
    nat = editor("nature", typed)
    assert nat["text"][0] == "Trees die ([Fig. 1]). Leaves fall ([Supplementary Fig. 1]). Bark peels ([Extended Data Fig. 1]). Roots rot ([Supplementary Fig. 1])."
    sci = editor("science", typed, convert=True)
    assert sci["text"][0] == "Trees die ([Fig. 1]). Leaves fall ([fig. S1]). Bark peels ([fig. S2]). Roots rot ([fig. S1])."
    plos = editor("plos_genetics", typed, convert=True)
    assert plos["text"][0] == "Trees die ([Fig 1]). Leaves fall ([S1 Fig]). Bark peels ([S2 Fig]). Roots rot ([S1 Fig])."
    # (and back from Science, its references linked: Nature's two kinds again)
    back = editor("nature", convert=True, pd=sci["pandoc"])
    assert back["text"][0] == "Trees die ([Fig. 1]). Leaves fall ([Supplementary Fig. 1]). Bark peels ([Extended Data Fig. 1]). Roots rot ([Supplementary Fig. 1])."


def test_a_document_with_no_supplementary_items_numbers_as_before():
    """No supplementary heading, nothing set: every figure and table numbered as the main text's."""
    plain = DOC.split("# Supplementary Figures")[0]
    for key in ("nature", "science", "plos_genetics", "general"):
        got = editor(key, plain)
        assert {k: v for k, v in got["numbers"].items() if not v.startswith("sec:")} == {"fig-main01": "fig:1", "tbl-main01": "tbl:1"}


def test_dissertation_numbers_by_chapter_as_before():
    got = editor("ucdavis_dissertation")
    # (each Heading 1 a chapter, "Supplementary Figures" too; Numbered As has no say)
    assert got["labels"]["fig-supp01"] == "Figure 2.1" and got["labels"]["fig-ed01"] == "Figure 3.2", got["labels"]


def test_latex_import_reads_each_figure_and_tables_part():
    """A LaTeX file's supplementary figures and tables come in as such: a section renumbered S1, S2…
    (\\renewcommand\\thefigure), named Extended Data, or one float named so on its own."""
    from prose import latexin
    src = r"""\begin{document}
\begin{figure}\caption{Main.}\end{figure}
\begin{table}\caption{Main.}\end{table}
\section*{Supplementary Information}
\setcounter{figure}{0}\renewcommand{\thefigure}{S\arabic{figure}}
\renewcommand{\thetable}{S\arabic{table}}
\begin{figure}\caption{One.}\end{figure}
\begin{table}\caption{One.}\end{table}
\renewcommand{\figurename}{Extended Data Fig.}
\begin{figure}\caption{Two.}\end{figure}
\renewcommand{\figurename}{Figure}\renewcommand{\thefigure}{\arabic{figure}}
\begin{figure}\caption{Back.}\end{figure}
\begin{figure}\def\figurename{Supplementary Figure}\def\thefigure{3}\caption{Own.}\end{figure}
\end{document}"""
    assert latexin.supplementary_parts(src) == {"fig": ["main", "supp", "extended", "main", "supp"], "tbl": ["main", "supp"]}


@pytest.mark.parametrize("key,ed", [("nature", "extended"), ("science", "supp")])
def test_latex_export_read_back_keeps_the_parts(ws, key, ed, tmp_path):
    """prose's own LaTeX, opened again: its supplementary and Extended Data tables theirs again."""
    from prose import exporting, latexin
    got = editor(key)
    path = str(tmp_path / "m.zip")
    exporting.export_latex(ws, got["pandoc"], {"journal": key}, [], path, build_pdf=False)
    back = latexin.open_project(path, ws)["pandoc"]
    parts = {}

    def walk(blocks):
        for b in blocks:
            if b["t"] == "Table":
                parts[b["c"][0][0]] = dict(b["c"][0][2]).get("part")
            elif b["t"] == "Div":
                walk(b["c"][1])
    walk(back["blocks"])
    assert parts == {"tbl-main01": None, "tbl-supp01": "supp", "tbl-ed01": ed}


def test_submission_package_files_each_part_s_figures_as_the_journal_names_them():
    """Figures as files of their own: the main text's Fig1, Fig2; a supplementary figure placed in the
    text Fig S1, an Extended Data one Extended Data Fig1 (their legends stay in the manuscript)."""
    from prose import exporting
    got = editor("nature")
    inv = exporting.package_inventory({"clean": got["pandoc"]})
    assert len(inv["figures"]) == 2
    assert [(f["kind"], f["n"]) for f in inv["part_figures"]] == [("sfig", "1"), ("efig", "1")]
    names = [e["name"] for e in exporting.package_manifest({"figures": "separate", "formats": ["docx"]}, inv) if e["kind"] in ("figure", "part_figure")]
    assert [os.path.splitext(n)[0] for n in names] == ["Fig1", "Fig2", "Fig S1", "Extended Data Fig1"]


# A draft's shape (2026-12-09, Matthew's bioRxiv manuscript: its structure, not its words): five main
# figures, then "Supplemental materials" with a left-out methods heading, "Extended data figures"
# with seven figures, and a left-out "Supplemental tables" with one table
DRAFT = "\n\n".join(
    ["---\ntitle: \"Trees\"\n---", "# Main text", "Shown in @fig-m1, @fig-e1 and @fig-e7, with @tbl-s1."]
    + [f"![Main {i}.](assets/22222222.png){{#fig-m{i} width=\"40mm\" height=\"20mm\"}}" for i in range(1, 6)]
    + ["# Supplemental materials", "## [Supplemental materials and methods]{.leftout}", "[Methods.]{.leftout}",
       "## Extended data figures {#supplemental-figures}"]
    + [f"![Extended {i}.](assets/22222222.png){{#fig-e{i} width=\"40mm\" height=\"20mm\"}}" for i in range(1, 8)]
    + ["## [Supplemental tables]{.leftout}", f"::: {{#tbl-s1}}\n{TABLE}\n\n: Sites.\n:::", "# References"])

# Which journals take a heading naming Extended Data as Extended Data (their own kind), and which
# number those figures with their supplementary ones (a firm rule of their own)
HONOUR = {"nature", "biorxiv_monroe", "general"}


def test_extended_data_heading_in_a_bioRxiv_draft():
    got = editor("biorxiv_monroe", DRAFT)
    labels = got["labels"]
    assert [labels[f"fig-m{i}"] for i in range(1, 6)] == [f"Figure {i}" for i in range(1, 6)]
    assert [labels[f"fig-e{i}"] for i in range(1, 8)] == [f"Extended Data Fig. {i}" for i in range(1, 8)]
    # (the heading nearest wins: "Extended data figures" inside "Supplemental materials"; the table
    # under the left-out "Supplemental tables" is a supplementary one)
    assert labels["tbl-s1"] == "Supplementary Table 1"
    assert got["text"][0] == "Shown in [Fig. 1], [Extended Data Fig. 1] and [Extended Data Fig. 7], with [Supplementary Table 1]."


def test_extended_data_heading_in_every_route(ws, tmp_path):
    from prose import exporting
    got = editor("biorxiv_monroe", DRAFT)
    src = typst_text(pandoc_io.json_to_typst(got["pandoc"], "biorxiv_monroe", journals.typst_variables("biorxiv_monroe", False, {}, None, None), cwd=ws.dir))
    assert 'kind: "efig", supplement: [Extended Data Fig.], numbering: _ => "7"' in src and "Extended Data Fig. 7" in flat(src)
    path = str(tmp_path / "m.docx")
    exporting.export_docx(ws, got["pandoc"], {"journal": "biorxiv_monroe"}, [], path)
    with zipfile.ZipFile(path) as z:
        text = flat("".join(re.findall(r"<w:t(?: [^>]*)?>([^<]*)</w:t>", z.read("word/document.xml").decode("utf-8"))))
    assert "Extended Data Fig. 7" in text and "Figure 6" not in text
    if journals.template_spec("biorxiv_monroe"):
        path = str(tmp_path / "m.zip")
        exporting.export_latex(ws, got["pandoc"], {"journal": "biorxiv_monroe"}, [], path, build_pdf=False)
        with zipfile.ZipFile(path) as z:
            tex = z.read("manuscript/manuscript.tex").decode("utf-8").replace("\\hspace{0pt}", "")
        assert "\\def\\figurename{Extended Data Fig.}\\def\\thefigure{7}" in tex


@pytest.mark.parametrize("key", KEYS)
def test_which_journals_take_extended_data_headings(key):
    """bioRxiv, General and Nature: Extended Data; every other shipped journal: its supplementary
    figures (Science's Fig. S1–S7), and Check for Submission says so."""
    got = editor(key, DRAFT)
    j = journals.public()[key]
    s = j["supplement"]
    if key in HONOUR:
        assert s.get("extended"), key
        assert got["numbers"]["fig-e7"] == "efig:7"
    else:
        assert not s.get("extended"), f"{key} takes Extended Data now: add it to HONOUR and the guide"
        assert got["numbers"]["fig-e7"] == "sfig:7"
        assert got["labels"]["fig-e1"] == joined(*legend(s["fig"], 1))


def test_your_own_journals_take_extended_data():
    assert journals.supplement_spec("my_lab", None, user=True)["extended"]["one"] == ["Extended Data Fig. ", ""]
    assert journals.supplement_spec("my_lab", {"extended": None}, user=True)["extended"] is None


# 2026-12-10 (a report, a manuscript draft in bioRxiv (in house)): the seven figures under its
# "Extended data figures" heading read "Figure 1"… on the pages: the copies of the figures repeated
# together at the end (the house look's "repeat-figures") were labelled with the main text's word
# whatever part their figure is in. Each part's items are named in its own words wherever a legend
# label is written: in the text, repeated at the end, and in the legends listed at the end.

def meta_on(pd, name, value="true"):
    pd = json.loads(json.dumps(pd))
    pd["meta"][name] = {"t": "MetaString", "c": value}
    return pd


def part_words(key, item):
    """The words an item of a part is named with in a journal: "Extended Data" for an Extended Data
    one where the journal has Extended Data, else its supplementary words (Supplementary, Supplemental
    or the S before the number)."""
    s = journals.public()[key]["supplement"]
    ed = s.get("extended") if item.startswith("fig") else (s.get("extended") and s.get("extended_tbl"))
    if "ed01" in item and ed:
        return re.compile(r"Extended Data")
    return re.compile(r"Supplement|S\d")


@pytest.mark.parametrize("key", KEYS)
def test_every_part_is_named_in_its_words(key):
    """Every shipped journal × {supplementary, Extended Data} × {figure, table}: the legend label says
    the part (Extended Data, Supplementary…, or S1), never a bare Figure 1 / Table 1."""
    got = editor(key)
    for item in ("fig-supp01", "fig-ed01", "tbl-supp01", "tbl-ed01"):
        label = got["labels"][item]
        assert part_words(key, item).search(label), (key, item, label)
        assert not re.fullmatch(r"(Fig\.?|Figure|Table) \d+", label), (key, item, label)


def repeated_labels(src):
    """The labels of the figures repeated at the end (Typst repeated-figure), in order."""
    return [flat(typst_text(m)) for m in re.findall(r"#repeated-figure\(.*?, \[(.*?)\], \[", src, re.S)]


@pytest.mark.parametrize("key", KEYS)
def test_figures_repeated_at_the_end_keep_their_part(ws, key):
    """A figure repeated at the end (bioRxiv's look; set here for every journal) is labelled as its
    original: the supplementary and Extended Data ones in their part's words and numbers."""
    got = editor(key)
    pd = meta_on(got["pandoc"], "prose-repeat-figures")
    src = pandoc_io.json_to_typst(pd, key, journals.typst_variables(key, False, {}, None, None), cwd=ws.dir)
    want = expected(key)
    labels = repeated_labels(src)
    assert len(labels) == 4, (key, labels)
    for got_label, item in zip(labels, ("fig-main01", "fig-supp01", "fig-main02", "fig-ed01")):
        assert got_label.startswith(flat(joined(*want[item][:2]))), (key, item, got_label)
        if item != "fig-main01" and item != "fig-main02":
            assert part_words(key, item).search(got_label), (key, item, got_label)


@pytest.mark.parametrize("key", KEYS)
def test_legends_listed_at_the_end_keep_their_part(ws, key):
    """Figures as files of their own (their legends listed after the references): each legend in its
    part's words."""
    got = editor(key)
    pd = meta_on(got["pandoc"], "prose-figures", "separate")
    src = flat(typst_text(pandoc_io.json_to_typst(pd, key, journals.typst_variables(key, False, {}, None, None), cwd=ws.dir)))
    want = expected(key)
    for item, legend_text in (("fig-supp01", "Supp one."), ("fig-ed01", "Extended one.")):
        at = src.find(legend_text)
        assert at > 0 and flat(joined(*want[item][:2])) in src[max(0, at - 80):at], (key, item, src[max(0, at - 80):at])


HIS = """---
title: "Somatic disease"
---

# Main text

### Defining the syndrome

As @fig-main01 shows, and Extended Data @fig-edhis1.

![Main one.](assets/22222222.png){#fig-main01 width="40mm" height="20mm"}

# Supplemental materials

## [Supplemental materials and methods]{.leftout}

## Extended data figures {#supplemental-figures}

![Field trials one.](assets/22222222.png){#fig-edhis1 width="40mm" height="20mm"}

![Layer preservation two.](assets/22222222.png){#fig-edhis2 width="40mm" height="20mm"}

## [Supplemental tables]{.leftout}

# References
"""


def test_his_extended_data_figures_in_biorxiv(ws, tmp_path):
    """A manuscript draft's layout in bioRxiv (in house): figures under "Extended data figures" inside
    "Supplemental materials" are Extended Data Fig. 1 and 2 in the editor, under the figures on the
    pages, in the copies repeated at the end, in Word and in LaTeX; never "Figure 1"."""
    from prose import exporting
    key = "biorxiv_monroe"
    got = editor(key, HIS)
    assert got["labels"]["fig-edhis1"] == "Extended Data Fig. 1" and got["labels"]["fig-edhis2"] == "Extended Data Fig. 2", got["labels"]
    src = pandoc_io.json_to_typst(got["pandoc"], key, journals.typst_variables(key, False, {}, None, None), cwd=ws.dir)
    assert 'kind: "efig", supplement: [Extended Data Fig.], numbering: _ => "2"' in src
    assert repeated_labels(src) == ["Figure 1.", "Extended Data Fig. 1.", "Extended Data Fig. 2."], repeated_labels(src)
    path = str(tmp_path / "m.docx")
    exporting.export_docx(ws, got["pandoc"], {"journal": key}, [], path)
    with zipfile.ZipFile(path) as z:
        xml = z.read("word/document.xml").decode("utf-8")
    paras = [flat("".join(re.findall(r"<w:t(?: [^>]*)?>([^<]*)</w:t>", p))) for p in re.findall(r"<w:p[ >].*?</w:p>", xml, re.S)]
    assert any(p.startswith("Extended Data Fig. 1") and "Field trials one." in p for p in paras), paras
    assert any(p.startswith("Extended Data Fig. 2") and "Layer preservation two." in p for p in paras), paras
    assert not any(re.match(r"Figure [12]\.? (Field|Layer)", p) for p in paras), paras
    zpath = str(tmp_path / "m.zip")
    exporting.export_latex(ws, got["pandoc"], {"journal": key}, [], zpath, build_pdf=False)
    with zipfile.ZipFile(zpath) as z:
        tex = z.read("manuscript/manuscript.tex").decode("utf-8").replace("\\hspace{0pt}", "").replace("~", " ")
    # (the copies repeated at the end: their label, then the legend's title in bold)
    again = re.findall(r"\\caption\*\{\\textbf\{([^}]*)\} \\textbf\{([^}]*)\}", tex)
    assert again == [("Figure 1.", "Main one."), ("Extended Data Fig. 1.", "Field trials one."), ("Extended Data Fig. 2.", "Layer preservation two.")], again
