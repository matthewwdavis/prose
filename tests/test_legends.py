"""Legends in the journal's way (item 10, 15 Nov 2026): every journal has its legends' separator,
title (bold or not, run in or on a line of its own), panel letters and size (journals.LEGENDS); the
filter prints the title the editor marks (Span.prose-legend-title) as the journal does on the pages
(Typst), in LaTeX (\\caption[title]{…}) and in Word, with the number's " |", full stop or nothing."""
import io
import os
import re
import zipfile

import pytest

from prose import journals, pandoc_io

API = [1, 23, 1]


def s(text):
    out = []
    for i, w in enumerate(text.split(" ")):
        if i:
            out.append({"t": "Space"})
        out.append({"t": "Str", "c": w})
    return out


def legend(title, rest, bold_letters=("a", "b")):
    """A legend: its title marked (as the editor writes it for the pages and exports), then panels."""
    inl = [{"t": "Span", "c": [["", ["prose-legend-title"], []], s(title)]}, {"t": "Space"}]
    for i, letter in enumerate(bold_letters):
        if i:
            inl.append({"t": "Space"})
        inl += [{"t": "Strong", "c": [{"t": "Str", "c": letter}]}, {"t": "Str", "c": ","}, {"t": "Space"}] + s(rest[i])
    return inl


def doc_with_figure(caption):
    img = {"t": "Image", "c": [["", [], [["page", "1"], ["width", "80mm"], ["pin", "true"]]], caption, ["assets/fig.png", ""]]}
    fig = {"t": "Figure", "c": [["fig-a", [], []], [None, [{"t": "Plain", "c": caption}]], [{"t": "Plain", "c": [img]}]]}
    para = {"t": "Para", "c": s("Some text before the figure.")}
    return {"pandoc-api-version": API, "meta": {}, "blocks": [para, fig]}


CAPTION = legend("Growth of the trees.", ["Height over the season.", "Width over the season."])


def test_every_journal_has_its_legends():
    for key in [*journals.SETUP, "general", "biorxiv_house", "ucdavis_dissertation"]:
        lg = journals.journal(key)["legends"]
        assert lg["sep"] in (" |", ".", ""), key
        assert set(lg["title"]) == {"bold", "line"}, key
        p = lg["panels"]
        assert p["case"] in ("lower", "upper") and p["bold"] in (None, "letter", "all") and (p["open"], p["close"]) in (
            ("", ","), ("(", ")"), ("", ")"), ("", "")), key
        assert 0.7 <= lg["scale"] <= 1.0, key
        # (its letters' case is the one its figures are labelled in: FIGURE_REFS and mosaic)
        refs_case = ((journals.FIGURE_REFS.get(key) or {}).get("panels") or {}).get("case")
        if refs_case:
            assert p["case"] == refs_case, key
        # (the Legend style: the main text's font at the journal's size)
        cap = journals.journal(key)["styles"]["caption"]
        assert cap["size"] <= journals.journal(key)["styles"]["normal"]["size"], key
    assert journals.journal("nature")["legends"]["sep"] == " |" and journals.journal("cell")["legends"]["title"]["line"]
    assert journals.journal("nature")["styles"]["caption"]["size"] == 9.5
    assert "legends" in journals.public()["nature"]


def test_a_template_look_for_legends_wins_over_the_journal_size():
    v = journals.typst_variables("biorxiv_house", False, {})
    assert v["caption-size"] == 10 and v["caption-font"] == "Helvetica"
    v = journals.typst_variables("biorxiv_house", False, {"caption": {"size": 9}})
    assert v["caption-size"] == 9, "the document's own Legend size wins"
    v = journals.typst_variables("nature", False, {})
    assert v["caption-size"] == 9.5 and v["caption-bar"] and not v["caption-nosep"]
    assert journals.typst_variables("heredity", False, {})["caption-nosep"]


def typst(key):
    return pandoc_io.json_to_typst(doc_with_figure(CAPTION), key, journals.typst_variables(key, False, {}))


def test_pages_print_the_title_as_the_journal_does():
    nature = typst("nature")
    assert "caption: [#strong[Growth of the trees.] #strong[a], Height" in nature
    pnas = typst("pnas")
    assert "caption: [Growth of the trees. #strong[a], Height" in pnas, "PNAS: the title not bold"
    cell = typst("cell")
    assert re.search(r"caption: \[#strong\[Growth of the trees\.\]\s*\\\s*#strong\[a\]", cell), "Cell: the title on a line of its own"
    # (the number's end and the legend size: the template's)
    assert "$if(caption-bar)$ |$elseif(caption-nosep)$$else$.$endif$" in open(pandoc_io.typst_template("nature"), encoding="utf-8").read()
    assert "#show figure.caption: set text(size: 9.5pt)" in nature
    assert "else [ |]*" in nature, "Nature: \" |\" after a figure's number (a table's its own: LEGENDS table)"
    assert "else []*" in typst("heredity"), "Springer: nothing after the number"
    assert "else [.]*" in pnas


def test_pages_compile_with_a_title_on_its_own_line(tmp_path):
    import typst as typst_py
    from PIL import Image
    Image.new("RGB", (40, 20), "grey").save(tmp_path / "fig.png")
    os.makedirs(tmp_path / "assets", exist_ok=True)
    Image.new("RGB", (40, 20), "grey").save(tmp_path / "assets" / "fig.png")
    for key in ("nature", "cell", "heredity", "biorxiv_house"):
        src = tmp_path / f"{key}.typ"
        src.write_text(typst(key), encoding="utf-8")
        pdf = typst_py.compile(str(src), format="pdf", root=str(tmp_path))
        assert pdf[:4] == b"%PDF", key


def test_latex_gets_the_title_as_its_short_caption():
    tex = pandoc_io.json_to_latex(doc_with_figure(CAPTION), "nature", {})
    m = re.search(r"\\caption\[\{(.*?)\}\]\{(.*?)\}\\label\{fig-a\}", tex, re.S)
    assert m, tex[-1500:]
    assert m.group(1) == "Growth of the trees", "the List of Figures' entry: the title"
    assert m.group(2).startswith("\\textbf{Growth of the trees.} \\textbf{a}, Height")
    # (Nature's class: its number in bold, then " |")
    assert "\\figurename\\space\\thefigure\\space|" in tex
    cell = pandoc_io.json_to_latex(doc_with_figure(CAPTION), "cell", {})
    assert re.search(r"\\textbf\{Growth of the trees\.\}\\\\\s*\\textbf\{a\}", cell), "Cell: a line of its own"
    pnas = pandoc_io.json_to_latex(doc_with_figure(CAPTION), "pnas", {})
    assert re.search(r"\\caption\[\{Growth of the trees\}\]\{Growth of the trees\. \\textbf\{a\}", pnas)


def docx_text(key, tmp_path):
    out = tmp_path / f"{key}.docx"
    pandoc_io.json_to_docx(doc_with_figure(CAPTION), str(out), key, cwd=str(tmp_path))
    with zipfile.ZipFile(out) as z:
        return z.read("word/document.xml").decode("utf-8")


def runs_of(xml, start):
    """The caption paragraph's runs: (bold, text) in order."""
    para = next(p for p in re.findall(r"<w:p>.*?</w:p>|<w:p .*?</w:p>", xml, re.S) if start in p and "Caption\"" in p)
    out = []
    for r in re.findall(r"<w:r>.*?</w:r>|<w:r .*?</w:r>", para, re.S):
        text = "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", r)) + ("\n" if "<w:br" in r else "")
        out.append((bool(re.search(r"<w:b\s*/>", r)), text.replace("\u00a0", " ")))
    return out


# The five journals whose title weight and line were measured from typeset PDFs on 2026-11-16
# (measured 2026-11-16): label end, title bold, title on its own line
MEASURED = {"heredity": ("", True, False), "genome_research": (".", False, False), "pnas": (".", False, False),
            "plant_journal": (".", False, True), "molecular_plant": (".", True, True)}


@pytest.mark.parametrize("key", sorted(MEASURED))
def test_measured_legend_titles(key):
    sep, bold, line = MEASURED[key]
    lg = journals.legend_style(key)
    assert (lg["sep"], lg["title"]["bold"], lg["title"]["line"]) == (sep, bold, line)


@pytest.mark.parametrize("key,label,bold_title,line", [("nature", "Fig. 1 |", True, False), ("cell", "Figure 1.", True, True),
                                                       ("pnas", "Fig. 1.", False, False), ("heredity", "Fig. 1", True, False),
                                                       ("plant_journal", "Figure 1.", False, True),
                                                       ("molecular_plant", "Figure 1.", True, True),
                                                       ("genome_research", "Figure 1.", False, False),
                                                       ("biorxiv_house", "Figure 1.", True, True)])
def test_word_legends_in_the_journal_way(tmp_path, key, label, bold_title, line):
    from PIL import Image
    os.makedirs(tmp_path / "assets", exist_ok=True)
    Image.new("RGB", (40, 20), "grey").save(tmp_path / "assets" / "fig.png")
    runs = runs_of(docx_text(key, tmp_path), "Growth")
    text = "".join(t for _, t in runs)
    assert text.startswith(label + " Growth of the trees."), text
    assert runs[0][0] and runs[0][1].startswith(label), "the label bold"
    title = [b for b, t in runs if "Growth" in t]
    assert title == [bold_title], runs
    assert ("Growth of the trees.\na, Height" in text) == line, text
    assert any(b and t == "a" for b, t in runs), "the panel letter as the editor wrote it"


# What each journal's LaTeX prints before a legend (checked by compiling each with Tectonic,
# 2026-11-15: "Fig. 1 | Growth…", "Figure 1. Growth…", "Fig. 1 Growth…"), as LEGENDS' separator says
LATEX_LABEL = {
    "nature": r"\\def\\fnum@figure\{\{\\bfseries\\figurename\\space\\thefigure\\space\|\}\}",
    "genetics": r"\\def\\fnum@figure\{\\figurename~\\thefigure\.\}", "g3": r"\\def\\fnum@figure\{\\figurename~\\thefigure\.\}",
    # (The Plant Cell, MBE and Horticulture Research: "Figure 1 Title", no full stop, measured 2026-11-16)
    "plant_cell": r"\\def\\fnum@figure\{\\figurename~\\thefigure\}", "mbe": r"\\def\\fnum@figure\{\\figurename~\\thefigure\}",
    "horticulture_research": r"\\def\\fnum@figure\{\\figurename~\\thefigure\}",
    "new_phytologist": r"\\def\\fnum@figure\{\\textbf\{Fig\.~\\thefigure\}\}", "plant_journal": r"\\def\\fnum@figure\{\\textbf\{Figure~\\thefigure\.\}\}",
    "science": r"\\renewcommand\{\\fnum@figure\}\{\\textbf\{Fig\. \\thefigure\}\}",
    "cell": r"labelsep=period,font=small", "molecular_plant": r"labelsep=period,font=small", "genome_research": r"labelsep=period,font=prose",
    "general": r"labelsep=period,font=small", "biorxiv_house": r"labelsep=period,font=small",
}


@pytest.mark.parametrize("key", sorted(LATEX_LABEL))
def test_latex_numbers_legends_as_the_journal_does(key):
    text = open(os.path.join(journals.journal(key)["latex"], "journal.latex"), encoding="utf-8").read()
    assert re.search(LATEX_LABEL[key], text), key
    sep = journals.journal(key)["legends"]["sep"]
    if LATEX_LABEL[key].startswith(r"\\def"):   # (Science's full stop: the caption package's labelsep)
        assert LATEX_LABEL[key].replace("\\", "").rstrip("}").endswith({" |": "|", ".": ".", "": "thefigure"}[sep]), key
