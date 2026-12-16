"""The 2026-11-16 template audit: each value changed against a journal's own author pages (read in
a browser) or its typeset articles (PMC copies of the version of record)."""
import pytest

from prose import journals


# Table captions as the journals' typeset PDFs print them: what follows "Table 1", and whether the
# caption's first sentence is bold
TABLES = {"nature": (" |", True), "heredity": (".", False), "genome_biology": ("", False), "genome_research": (".", True),
          "genetics": (".", False), "g3": (".", False), "pnas": (".", True), "plos_genetics": (".", True),
          "new_phytologist": ("", False), "plant_journal": ("", False), "mbe": ("", False), "horticulture_research": ("", False)}


@pytest.mark.parametrize("key", sorted(TABLES))
def test_table_captions_as_printed(key):
    table = journals.journal(key)["legends"]["table"]
    assert (table["sep"], table["title"]["bold"]) == TABLES[key]


def test_unmeasured_table_captions_follow_the_figure_legends():
    for key in ("cell", "molecular_plant", "science", "plant_cell", "general"):
        lg = journals.journal(key)["legends"]
        assert lg["table"] == {"sep": lg["sep"], "title": {"bold": lg["title"]["bold"], "line": lg["title"]["line"]}}, key


@pytest.mark.parametrize("key", ["plant_cell", "mbe", "horticulture_research"])
def test_oup_figure_legends_have_no_full_stop(key):
    # (typeset PDFs, 2026-11-16: "Figure 1 Title", the label bold, nothing after the number)
    assert journals.journal(key)["legends"]["sep"] == ""


def test_mbe_sections():
    s = journals.STRUCTURE["mbe"]
    assert s["abstract"]["words"] == 250
    back = [e[0] for e in s["back"]]
    assert back.index("data_availability") < back.index("acknowledgements")
    ack = next(e for e in s["back"] if e[0] == "acknowledgements")
    assert ack[2]["required"] and "funding" in ack[2]["hint"]
    sub = journals.submission_rules("mbe")
    assert sub["first"]["accepts"] == ["pdf"] and sub["alt_text"] is True


def test_g3_asks_for_an_article_summary_like_genetics():
    s = journals.STRUCTURE["g3"]
    front = {e[0]: e for e in s["front"]}
    assert front["plain_summary"][1] == "Article summary" and front["plain_summary"][2]["limit"]["words"] == 100
    assert "graphical_abstract" in front and not (front["graphical_abstract"][2:] or [{}])[0].get("required")
    assert s["running_title"]["chars"] == 50 and s["keywords"]["min"] == 1


def test_where_ai_use_goes():
    assert journals.statement_forms("genetics")["ai"] == "methods"
    assert journals.statement_forms("g3")["ai"] == "methods"
    assert journals.statement_forms("new_phytologist")["ai"] == "acknowledgements"
    assert journals.statement_forms("molecular_plant")["contributions"] == "credit_list"


def test_alt_text_where_the_journal_requires_it():
    for key in ("genetics", "g3", "plant_cell", "mbe", "horticulture_research"):
        assert journals.submission_rules(key).get("alt_text") is True, key


def test_new_phytologist():
    assert journals.cover_letter("new_phytologist")["reviewers"] == "excluded"
    sub = journals.submission_rules("new_phytologist")["first"]
    assert sub["formats"] == ["pdf"] and sub["figures"] == "embedded"
    assert [e[0] for e in journals.STRUCTURE["new_phytologist"]["front"]] == ["graphical_abstract"]
    lim = journals.LIMITS["new_phytologist"]["limits"]
    assert (lim["title_chars"], lim["abstract_words"], lim["display_items"], lim["keywords"]) == (130, 200, 8, 8)


def test_molecular_plant_names_supplementary_items_as_cell_press_asks():
    refs = journals.journal("molecular_plant")["figure_refs"]["supp"]
    assert refs["one"] == ["Figure ", ""] and refs["s"] is True
    sup = journals.supplement_spec("molecular_plant")
    assert sup["fig"]["one"] == ["Figure ", ""] and sup["tbl"]["one"] == ["Table ", ""] and sup["fig"]["s"]
    lim = journals.LIMITS["molecular_plant"]
    assert (lim["limits"]["main_text_words"], lim["limits"]["display_items"], lim["limits"]["title_chars"]) == (7000, 7, 150)
    assert lim["unverified"] is None


def test_limits_read_in_the_browser():
    cell = journals.LIMITS["cell"]
    assert (cell["limits"]["main_text_words"], cell["limits"]["display_items"]) == (7000, 7)
    assert cell["count"]["legends"] and not cell["count"]["methods"]
    sci = journals.LIMITS["science"]["limits"]
    assert (sci["main_text_words"], sci["display_items"], sci["references"]) == (3000, 5, 50)
    gb = journals.LIMITS["genome_biology"]
    assert (gb["limits"]["abstract_words"], gb["limits"]["legend_words"], gb["limits"]["keywords"]) == (250, 300, 10)
    assert journals.LIMITS["nature"]["limits"]["abstract_words"] == 200


def test_cell_graphical_abstract_is_required():
    ga = next(e for e in journals.STRUCTURE["cell"]["front"] if e[0] == "graphical_abstract")
    assert ga[2]["required"] and ga[2]["hint"] in journals.placeholders()


# ---------------------------------------------------------------------------------------------
# Follow-up (decided 2026-11-16): each panel's description on a line of its own in
# Cell's, Molecular Plant's and The Plant Journal's legends, on the pages, in LaTeX and in Word

import os  # noqa: E402
import re  # noqa: E402
import zipfile  # noqa: E402

from prose import pandoc_io  # noqa: E402


def _s(text):
    out = []
    for i, w in enumerate(text.split(" ")):
        if i:
            out.append({"t": "Space"})
        out.append({"t": "Str", "c": w})
    return out


PANEL = {"t": "Span", "c": [["", ["prose-panel"], []], []]}
# (as the editor writes a legend for the pages and exports: its title marked, each panel's start marked)
PANELS = ([{"t": "Span", "c": [["", ["prose-legend-title"], []], _s("Growth of the trees.")]}, {"t": "Space"}, PANEL,
           {"t": "Strong", "c": [{"t": "Str", "c": "(a)"}]}, {"t": "Space"}] + _s("Height over the season.")
          + [{"t": "Space"}, PANEL, {"t": "Strong", "c": [{"t": "Str", "c": "(b)"}]}, {"t": "Space"}] + _s("Width."))


def _doc():
    img = {"t": "Image", "c": [["", [], [["width", "80mm"]]], PANELS, ["assets/fig.png", ""]]}
    fig = {"t": "Figure", "c": [["fig-a", [], []], [None, [{"t": "Plain", "c": PANELS}]], [{"t": "Plain", "c": [img]}]]}
    return {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [{"t": "Para", "c": _s("Text.")}, fig]}


def test_panel_lines_follow_the_journal():
    assert journals.journal("cell")["legends"]["panels"]["newline"] is True
    assert journals.journal("molecular_plant")["legends"]["panels"]["newline"] is True
    assert journals.journal("plant_journal")["legends"]["panels"]["newline"] is True
    assert journals.journal("nature")["legends"]["panels"]["newline"] is False


def test_panels_on_lines_of_their_own_on_the_pages(tmp_path):
    import typst as typst_py
    from PIL import Image
    pj = pandoc_io.json_to_typst(_doc(), "plant_journal", journals.typst_variables("plant_journal", False, {}))
    # (the title's own break, then a break before (b) only: no blank line before (a))
    cap = pj[pj.index("caption: ["):]
    assert re.search(r"Growth of the trees\.\s*\\\s*#strong\[\\?\(a\)\] Height over the season\.\s*\\\s*#strong\[\\?\(b\)\] Width", cap), cap[:300]
    nature = pandoc_io.json_to_typst(_doc(), "nature", journals.typst_variables("nature", False, {}))
    cap = nature[nature.index("caption: ["):]
    assert re.search(r"season\.\s+#strong\[\\?\(b\)\]", cap) and "prose-panel" not in nature, "run on where the journal runs them on"
    os.makedirs(tmp_path / "assets", exist_ok=True)
    Image.new("RGB", (40, 20), "grey").save(tmp_path / "assets" / "fig.png")
    (tmp_path / "pj.typ").write_text(pj, encoding="utf-8")
    assert typst_py.compile(str(tmp_path / "pj.typ"), format="pdf", root=str(tmp_path))[:4] == b"%PDF"


def test_panels_on_lines_of_their_own_in_latex():
    tex = pandoc_io.json_to_latex(_doc(), "cell", {})
    assert re.search(r"Height over the season\.\\\\\s*\\textbf\{\(b\)\} Width", tex), tex[-1200:]
    assert not re.search(r"\\\\\s*\\\\", tex.split("\\caption", 1)[1][:400]), "no empty line"
    tex = pandoc_io.json_to_latex(_doc(), "pnas", {})
    assert "season. \\textbf{(b)}" in tex


def test_panels_on_lines_of_their_own_in_word(tmp_path):
    from PIL import Image
    os.makedirs(tmp_path / "assets", exist_ok=True)
    Image.new("RGB", (40, 20), "grey").save(tmp_path / "assets" / "fig.png")
    out = tmp_path / "pj.docx"
    pandoc_io.json_to_docx(_doc(), str(out), "molecular_plant", cwd=str(tmp_path))
    xml = zipfile.ZipFile(out).read("word/document.xml").decode("utf-8")
    para = next(p for p in re.findall(r"<w:p>.*?</w:p>|<w:p .*?</w:p>", xml, re.S) if "Width" in p and "ImageCaption" in p)
    assert len(re.findall(r"<w:br ?/>", para)) == 2, "the title's line, then (b)'s: one caption paragraph"
    assert re.search(r"season\.</w:t></w:r>\s*<w:r>\s*<w:br ?/>", para), para


# ---------------------------------------------------------------------------------------------
# The reference lists' "et al.", as each journal prints it (each journal file's references.overrides)

import json as _json  # noqa: E402
import subprocess  # noqa: E402

from prose import cslpatch  # noqa: E402

ET_AL = {"genetics": (6, 1), "g3": (6, 1), "mbe": (6, 1), "plant_cell": (6, 1), "plant_journal": (7, 6), "horticulture_research": (4, 3)}
SURNAMES = ["Alder", "Birch", "Cedar", "Dogwood", "Elm", "Fir", "Gum", "Hazel", "Ivy", "Juniper", "Kapok", "Larch"]


def _bibliography(key, tmp_path, n):
    item = {"id": f"ref{n}", "type": "article-journal", "title": "Trees", "container-title": "Journal of Trees",
            "issued": {"date-parts": [[2020]]}, "volume": "1", "page": "1-2",
            "author": [{"family": SURNAMES[i], "given": "A"} for i in range(n)]}
    (tmp_path / "refs.json").write_text(_json.dumps([item]), encoding="utf-8")
    (tmp_path / "doc.md").write_text(f"Text [@ref{n}].\n", encoding="utf-8")
    out = subprocess.run([pandoc_io.pandoc_path(), str(tmp_path / "doc.md"), "--citeproc", "-t", "plain", "--wrap=none",
                          f"--bibliography={tmp_path / 'refs.json'}", f"--csl={journals.journal(key)['csl']}"],
                         capture_output=True, text=True, check=True).stdout
    return out.split("\n", 2)[-1] if "\n" in out else out


def test_the_overrides_are_in_the_styles_prose_ships():
    assert set(cslpatch.overrides()) == set(ET_AL)
    for key, spec in cslpatch.overrides().items():
        text = open(journals.journal(key)["csl"], encoding="utf-8").read()
        assert cslpatch.apply(text, spec) == text, f"{key}: tools/fetch_csl.py's corrections missing"
        assert spec["evidence"]


@pytest.mark.parametrize("key", sorted(ET_AL))
def test_reference_lists_shorten_as_the_journal_prints_them(key, tmp_path):
    shorten_from, shown = ET_AL[key]
    full = _bibliography(key, tmp_path, shorten_from - 1)
    assert "et al" not in full and SURNAMES[shorten_from - 2] in full, full
    short = _bibliography(key, tmp_path, shorten_from)
    assert "et al" in short, short
    assert SURNAMES[shown - 1] in short and SURNAMES[shown] not in short.split("et al")[0], short


def test_new_phytologist_warns_above_6500_and_says_what_is_usual():
    lim = journals.LIMITS["new_phytologist"]
    assert lim["limits"]["main_text_words"] == 6500
    assert "6,500–7,500" in lim["limit_notes"]["main_text_words"]
