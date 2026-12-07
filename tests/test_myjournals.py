"""Journals of your own (prose/myjournals.py): one list with mosaic's; built from a form or added
with a publisher's LaTeX files; a house template in prose; passed on as a file."""
import json
import os
import zipfile

import pytest

from prose import journals, myjournals, pandoc_io
from prose.tools import tool

CSL = os.path.join(pandoc_io.TEMPLATES, "csl", "nature.csl")
MINE = {"name": "Tree Genetics & Genomes", "depth_mm": 234,
        "types": [{"name": "Single column", "width_mm": 84}, {"name": "Double column", "width_mm": 174}],
        "manuscript": {"paper": "letter", "margin_mm": 20, "font": "Arial", "size_pt": 11, "line_spacing": 1.5, "columns": 2, "label": "Fig.",
                       "csl": {"name": "nature"}, "sections": ["Introduction", "Materials and methods", "Results", "Discussion", "References", "Data availability"],
                       "numbered_headings": True, "limits": {"abstract_words": 250, "main_text_words": "6000"}}}


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setattr(myjournals, "_get", lambda url: None)   # (no network: the style comes from prose's own, or a file)
    journals.refresh_user()
    yield tmp_path / "home"
    monkeypatch.delenv("PROSE_HOME")
    journals.refresh_user()


def test_a_journal_built_from_the_form_is_a_journal_like_any_other(home):
    got = myjournals.save(MINE)
    key = got["key"]
    assert key == "my_tree_genetics_genomes" and got["tried"] is None and got["notes"] == []
    pub = journals.refresh_user()[key]
    assert pub["user"] and pub["name"] == MINE["name"] and pub["publisher"] == "My journals" and pub["paper"] == "letter"
    assert pub["page"]["margin_mm"]["left"] == 20 and pub["styles"]["normal"] == {"font": "Arial", "size": 11.0} and pub["label"] == "Fig."
    assert pub["figure_widths_mm"] == {"single column": 84.0, "double column": 174.0} and pub["figure_depth_mm"] == 234.0
    assert [s[1] for s in pub["structure"]["body"]] == ["Introduction", "Materials and methods", "Results", "Discussion"]
    assert [s[0] for s in pub["structure"]["back"]] == ["references", "data_availability"] and pub["structure"]["abstract"]["words"] == 250
    assert pub["word_limits"]["limits"]["main_text_words"] == 6000 and pub["numbered_headings"] is True
    assert pub["latex"] is True and pub["citation_format"] == "numeric"
    wrap = open(pandoc_io.template(key, "journal.latex"), encoding="utf-8").read()
    assert "\\documentclass[11pt,letterpaper,twocolumn]{article}" in wrap and "margin=20mm" in wrap and "\\setstretch{1.5}" in wrap
    assert "helvet" in wrap and "$body$" in wrap and "\\bibliography" not in wrap and "secnumdepth" not in wrap
    assert json.load(open(pandoc_io.template(key, "template.json"), encoding="utf-8"))["citations"] == "csl"
    assert journals.journal(key)["csl"] == os.path.join(str(home), "journals", "tree_genetics_genomes", "style.csl")
    # The list is the one mosaic reads: its figure sizes are there, with prose's part beside them
    shared = json.load(open(home / "journals.json", encoding="utf-8"))["journals"][0]
    assert shared["types"][1]["width_mm"] == 174.0 and shared["manuscript"]["paper"] == "letter"


def test_one_added_in_mosaic_gets_proses_usual_page_until_edited(home):
    from prose._labapp import journals as table
    table.write_user(myjournals.user_file(), [{"name": "From Mosaic", "depth_mm": 200, "types": [{"name": "Column", "width_mm": 80}]}])
    pub = journals.refresh_user()["my_from_mosaic"]
    assert pub["paper"] == "a4" and pub["styles"]["normal"]["font"] == "Times New Roman" and pub["figure_widths_mm"] == {"column": 80.0}
    assert pub["latex"] is False   # (no wrapper yet: Word and PDF; editing it in prose makes one)


def test_what_is_wrong_is_said_and_nothing_is_kept(home):
    for change, why in (({"name": ""}, "name"), ({"name": "Nature"}, "already listed"), ({"types": []}, "at least one"),
                        ({"manuscript": {**MINE["manuscript"], "margin_mm": 500}}, "margin"),
                        ({"manuscript": {**MINE["manuscript"], "sections": ["Results", "results"]}}, "same heading"),
                        ({"manuscript": {**MINE["manuscript"], "csl": {"name": "no-such-style-anywhere"}}}, "no reference style")):
        with pytest.raises(ValueError, match=why):
            myjournals.save({**MINE, **change})
    assert myjournals.entries() == []
    myjournals.save(MINE)
    with pytest.raises(ValueError, match="already have"):
        myjournals.save({**MINE, "id": "another"})


def test_a_reference_style_file_and_deleting(home, tmp_path):
    got = myjournals.save({**MINE, "manuscript": {**MINE["manuscript"], "csl": {"name": "whatever"}}}, csl_file=CSL)
    assert got["entry"]["manuscript"]["csl"] == {"file": True}
    with pytest.raises(ValueError, match="isn't a reference style"):
        (tmp_path / "bad.csl").write_text("hello", encoding="utf-8")
        myjournals.save(MINE, csl_file=str(tmp_path / "bad.csl"))
    myjournals.delete("tree_genetics_genomes")
    assert myjournals.entries() == [] and not os.path.exists(home / "journals" / "tree_genetics_genomes")
    assert "my_tree_genetics_genomes" not in journals.refresh_user()


CLASS = "\\NeedsTeXFormat{LaTeX2e}\n\\ProvidesClass{tinyjournal}[2026/01/01 a small journal class]\n\\LoadClass[11pt]{article}\n\\RequirePackage[hidelinks]{hyperref}\n"


def package(tmp_path, broken=False):
    path = str(tmp_path / "TinyJournal-template.zip")
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("TinyJournal/tinyjournal.cls", CLASS + ("\\ThisIsNotACommand\n" if broken else ""))
        z.writestr("TinyJournal/tinyjournal.bst", "ENTRY{}{}{}")
        z.writestr("TinyJournal/images/logo.png", b"\x89PNG")
        z.writestr("TinyJournal/sample.tex", "\\documentclass{tinyjournal}")
        z.writestr("TinyJournal/../../outside.cls", "x")
        z.writestr("__MACOSX/TinyJournal/._tinyjournal.cls", "x")
    return path


@pytest.mark.skipif(not tool("tectonic"), reason="Tectonic isn't installed")
def test_a_publishers_class_gets_the_standard_wrapper_and_a_sample_is_set_in_it(home, tmp_path):
    got = myjournals.save(MINE, latex_source=package(tmp_path))
    lx = got["entry"]["manuscript"]["latex"]
    assert lx["class"] == "tinyjournal.cls" and lx["files"] == ["images/logo.png", "tinyjournal.bst", "tinyjournal.cls"]
    assert got["tried"]["ok"] is True, got["tried"]
    d = home / "journals" / "tree_genetics_genomes"
    assert not (tmp_path / "outside.cls").exists() and not (d / "sample.tex").exists()
    wrap = (d / "journal.latex").read_text(encoding="utf-8")
    assert "\\documentclass[]{tinyjournal}" in wrap and "@ifpackageloaded{hyperref}" in wrap
    assert json.load(open(d / "template.json", encoding="utf-8"))["files"] == lx["files"]
    # An edited wrapper is kept when the journal is saved again, and written again when asked
    (d / "journal.latex").write_text(wrap + "%% mine\n", encoding="utf-8")
    myjournals.save(got["entry"])
    assert (d / "journal.latex").read_text(encoding="utf-8").endswith("%% mine\n")
    myjournals.save(got["entry"], again=True)
    assert "%% mine" not in (d / "journal.latex").read_text(encoding="utf-8")


@pytest.mark.skipif(not tool("tectonic"), reason="Tectonic isn't installed")
def test_a_class_that_does_not_work_is_said_plainly_and_the_journal_is_still_kept(home, tmp_path):
    got = myjournals.save(MINE, latex_source=package(tmp_path, broken=True))
    assert got["tried"]["ok"] is False and "ThisIsNotACommand" in (got["tried"]["why"] + got["tried"]["log"])
    assert "my_tree_genetics_genomes" in journals.refresh_user()
    with pytest.raises(ValueError, match="no LaTeX class"):
        (tmp_path / "notes.zip").write_bytes(b"")
        with zipfile.ZipFile(tmp_path / "notes.zip", "w") as z:
            z.writestr("readme.txt", "x")
        myjournals.save({**MINE, "name": "Another"}, latex_source=str(tmp_path / "notes.zip"))


def test_a_journal_is_passed_on_as_a_file_without_the_publishers_files(home, tmp_path, monkeypatch):
    monkeypatch.setattr(myjournals, "try_latex", lambda ident: {"ok": True, "log": "", "why": ""})
    myjournals.save(MINE, latex_source=package(tmp_path))
    out = myjournals.export("tree_genetics_genomes", str(tmp_path / "tgg.prosejournal"))
    passed = json.load(open(out, encoding="utf-8"))   # (a journal file: docs/journal-format.md)
    assert passed["format"] == 1 and passed["id"] == "tree_genetics_genomes" and passed["figures"]["types"][1]["width_mm"] == 174.0
    assert passed["latex"]["wrapper_text"].startswith("%% prose: Tree Genetics") and "<style" in passed["references"]["csl_text"]
    assert sorted(passed["latex"]["files"]) == ["images/logo.png", "tinyjournal.bst", "tinyjournal.cls"], "named, not passed on"
    assert all(v is None for v in passed["latex"]["files"].values())
    with pytest.raises(ValueError, match="already have"):
        myjournals.import_(out)
    myjournals.delete("tree_genetics_genomes")
    got = myjournals.import_(out)
    assert got["key"] == "my_tree_genetics_genomes" and got["needs"] == ["images/logo.png", "tinyjournal.bst", "tinyjournal.cls"]
    assert "aren't passed on" in got["notes"][0]
    pub = journals.refresh_user()[got["key"]]
    assert pub["paper"] == "letter" and pub["latex"] is True
    with pytest.raises(ValueError, match="isn't a journal file"):
        myjournals.import_(CSL)


@pytest.mark.skipif(not tool("tectonic"), reason="Tectonic isn't installed")
def test_a_manuscript_is_exported_in_a_journal_of_your_own(home, tmp_path, monkeypatch):
    """The whole way: LaTeX in the publisher's class (with its files in the zip, in their folders),
    a PDF of prose's own pages, and Word."""
    import importlib
    import subprocess

    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import prose.constants
    importlib.reload(prose.constants)
    import prose.workspace
    importlib.reload(prose.workspace)
    from prose import exporting
    key = myjournals.save(MINE, latex_source=package(tmp_path))["key"]
    journals.refresh_user()
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    node = tool("node") or "node"
    md = "---\ntitle: A study of trees\n---\n\n# Introduction\n\nTrees grow, as shown before [@smith2020].\n\n# Results\n\nThey grew.\n"
    refs = [{"id": "smith2020", "type": "article-journal", "title": "On trees", "author": [{"family": "Smith", "given": "A."}],
             "issued": {"date-parts": [[2020]]}, "container-title": "Tree Journal", "volume": "1", "page": "1-2"}]
    out = subprocess.run([node, os.path.join(root, "editor", "tools", "render-json.mjs")], input=json.dumps(pandoc_io.md_to_json(md)),
                         capture_output=True, text=True, check=True).stdout
    doc = json.loads(out)["pandoc"]
    ws = prose.workspace.Workspace()
    try:
        z = tmp_path / "tgg.zip"
        result = exporting.export_latex(ws, doc, {"journal": key, "cites": True}, refs, str(z))
        names = zipfile.ZipFile(z).namelist()
        tex = zipfile.ZipFile(z).read("manuscript/manuscript.tex").decode()
        assert "manuscript/tinyjournal.cls" in names and "manuscript/images/logo.png" in names
        assert "\\documentclass[]{tinyjournal}" in tex and "Smith" in tex and "On trees" in tex   # (the references written out)
        assert result["pdf"], result["log"][-1500:]
        pdf = tmp_path / "tgg.pdf"
        exporting.export_pdf(ws, doc, {"journal": key, "cites": True}, refs, str(pdf))
        assert pdf.read_bytes()[:5] == b"%PDF-"
        docx = tmp_path / "tgg.docx"
        exporting.export_docx(ws, doc, {"journal": key, "cites": True}, refs, str(docx))
        assert zipfile.is_zipfile(docx)
    finally:
        ws.close()


def test_an_older_journal_file_is_read_and_upgraded(home, tmp_path):
    """A .prosejournal from before journal files (a zip of journal.json, journal.latex and style.csl)."""
    old = tmp_path / "old.prosejournal"
    with zipfile.ZipFile(old, "w") as z:
        z.writestr("journal.json", json.dumps({"format": 1, "prose": "0.9.0", "journal": {
            **{k: v for k, v in MINE.items() if k != "manuscript"}, "id": "tree_genetics_genomes", "user": True,
            "manuscript": MINE["manuscript"]}}))
        z.writestr("style.csl", open(CSL, encoding="utf-8").read())
    got = myjournals.import_(str(old))
    pub = journals.refresh_user()[got["key"]]
    assert pub["paper"] == "letter" and pub["label"] == "Fig." and pub["styles"]["normal"] == {"font": "Arial", "size": 11.0}
    assert [s[1] for s in pub["structure"]["body"]] == ["Introduction", "Materials and methods", "Results", "Discussion"]
    assert pub["word_limits"]["limits"]["abstract_words"] == 250
    shared = json.load(open(home / "journals.json", encoding="utf-8"))
    assert shared["format"] == 2 and shared["journals"][0]["journal"]["format"] == 1, "kept as a journal file"


def test_a_journal_of_your_own_holds_everything_a_built_in_one_can(home, tmp_path):
    """A journal file written by hand (or from the library) with legends, figure references, house
    style, statements, a cover letter and limits of its own: prose uses each, and editing it in the
    My Journals form keeps them."""
    j = {"format": 1, "id": "tree_genetics_genomes", "name": "Tree Genetics & Genomes", "publisher": "Springer",
         "issn": {"print": "1614-2942", "online": "1614-2950"},
         "figures": {"depth_mm": 234, "types": [{"name": "Single column", "width_mm": 84}, {"name": "Double column", "width_mm": 174}]},
         "captions": {"label": "Fig.", "bar": False},
         "legends": {"sep": "", "title": {"bold": True, "line": False}, "panels": {"open": "(", "close": ")", "bold": "letter"}, "scale": 0.8},
         "figure_refs": {"main": ["Fig.", "Figs."], "panels": {"case": "lower", "style": None}},
         "house_style": {"p": {"italic": True, "space": True, "zero": True, "letter": "P"}},
         "statements": {"contributions": "credit_list", "ai": "methods"},
         "cover_letter": {"type": "Original Article", "reviewers": "form", "points": ["why it suits the journal"]},
         "structure": {"abstract": {"name": "Abstract", "words": 250},
                       "body": [{"kind": "introduction", "name": "Introduction"}, {"kind": "methods", "name": "Materials and methods", "required": True}],
                       "back": [{"kind": "data_availability", "name": "Data archiving", "required": True, "hint": "Where the data are."},
                                {"kind": "references", "name": "References"}]},
         "limits": {"article_type": "Original Article", "source": "https://www.springer.com/journal/11295", "checked": "2026-11-17",
                    "limits": {"abstract_words": 250, "main_text_words": 8000}},
         "references": {"csl": "nature"}}
    path = tmp_path / "tgg.prosejournal"
    path.write_text(json.dumps(j), encoding="utf-8")
    key = myjournals.import_(str(path))["key"]
    pub = journals.refresh_user()[key]
    assert pub["legends"]["sep"] == "" and pub["legends"]["scale"] == 0.8 and pub["figure_refs"]["main"] == ["Fig.", "Figs."]
    assert pub["house_style"]["p"]["letter"] == "P" and pub["statements"] == {"contributions": "credit_list", "ai": "methods",
                                                                                   # (its CRediT policy, from its own form)
                                                                                   "credit": {"system": "credit", "by": "role", "names": None}}
    assert pub["cover_letter"]["type"] == "Original Article" and pub["word_limits"]["limits"]["main_text_words"] == 8000
    assert pub["structure"]["back"][0] == ["data_availability", "Data archiving", {"required": True, "hint": "Where the data are."}]
    # The form changes the margin; the rest of the file stays
    mine = next(e for e in myjournals.entries() if e["id"] == "tree_genetics_genomes")
    myjournals.save({**{k: v for k, v in mine.items() if k != "journal"}, "manuscript": {**mine["manuscript"], "margin_mm": 22}})
    pub = journals.refresh_user()[key]
    assert pub["page"]["margin_mm"]["left"] == 22 and pub["legends"]["sep"] == "" and pub["cover_letter"]["type"] == "Original Article"
    assert pub["structure"]["back"][0][2]["hint"] == "Where the data are.", "the hints aren't lost to the form's list of headings"
    # And it's passed on whole
    out = json.load(open(myjournals.export("tree_genetics_genomes", str(tmp_path / "again.prosejournal")), encoding="utf-8"))
    assert out["issn"]["online"] == "1614-2950" and out["legends"]["scale"] == 0.8 and out["page"]["margin_mm"] == 22


def test_a_library_journal_whose_class_its_publisher_supplies_is_set_up(home, tmp_path, monkeypatch):
    """A journal file like the library's Wiley ones: its class (USG.cls) is among the files prose
    gets from the publisher on first use (latex.fetch), never among the files it lists (latex.files).
    It's set up as a journal of your own and as one from the library, keeps its class, and its LaTeX
    export takes the publisher's files as a built-in journal's does; built-in journals are as they were."""
    from prose import templatefiles
    monkeypatch.setenv("PROSE_TEMPLATES", str(tmp_path / "store"))
    builtin = templatefiles.spec_of("plant_journal")
    wiley = json.load(open(os.path.join(os.path.dirname(myjournals.__file__), "_labapp", "builtin_journals", "plant_journal.json"),
                           encoding="utf-8"))
    assert wiley["latex"]["class"] == "USG" and "USG.cls" not in wiley["latex"]["files"] and "USG.cls" in wiley["latex"]["fetch"]["files"]
    j = {**wiley, "id": "wiley_journal", "name": "A Wiley Journal"}
    j["references"] = {**j["references"], "csl_text": open(CSL, encoding="utf-8").read()}
    assert myjournals.fetched(j) == ["USG.cls", "wileyNJD-Chicago.bst"]
    form = {"latex": {"class": "USG.cls", "files": ["NJDnatbib.sty", "lettersp.sty"], "options": ""}}
    with pytest.raises(ValueError, match="isn't among the journal's files"):
        myjournals.clean_manuscript(form)                       # (without its fetched files: as before)
    assert myjournals.clean_manuscript(form, myjournals.fetched(j))["latex"]["class"] == "USG.cls"
    # As a journal of your own (the library's checks; Browse the Library ▸ Add)
    path = tmp_path / "wiley.prosejournal"
    path.write_text(json.dumps(j), encoding="utf-8")
    got = myjournals.import_(str(path))
    key = got["key"]
    assert got["entry"]["manuscript"]["latex"]["class"] == "USG.cls" and got["needs"] == ["NJDnatbib.sty", "lettersp.sty"]
    pub = journals.refresh_user()[key]
    assert pub["latex"] is True and "{USG}" in open(pandoc_io.template(key, "journal.latex"), encoding="utf-8").read()
    spec = templatefiles.spec_of(key)
    assert spec["wrapper_for"] == "USG.cls" and spec["fetch"] == wiley["latex"]["fetch"]
    st = templatefiles.status(key)
    assert st["needs"] and st["missing"] == ["USG.cls", "wileyNJD-Chicago.bst"] and st["publisher"] == "Wiley"
    (tmp_path / "pkg").mkdir()
    (tmp_path / "pkg" / "USG.cls").write_text("class", encoding="utf-8")
    (tmp_path / "pkg" / "wileyNJD-Chicago.bst").write_text("chicago", encoding="utf-8")
    templatefiles.install_from(key, str(tmp_path / "pkg"))
    assert [n for n, _ in templatefiles.files_for(key)] == ["USG.cls", "wileyNJD-Chicago.bst"]   # (into its LaTeX package)
    assert templatefiles.status("plant_journal")["missing"] == []      # (the store the built-in Wiley journals share)
    # The My Journals list shows it with its class, and editing the form keeps it
    from prose import journallibrary
    mine = next(e for e in myjournals.entries() if e["id"] == "wiley_journal")
    assert myjournals.manuscript_of(mine)["latex"]["class"] == "USG.cls" and "class USG.cls" in journallibrary.summary_of(mine)
    myjournals.save({**mine, "manuscript": {**myjournals.manuscript_of(mine), "margin_mm": 22}})
    assert journals.refresh_user()[key]["page"]["margin_mm"]["left"] == 22 and templatefiles.spec_of(key)["fetch"]["store"] == "wiley"
    assert next(e for e in myjournals.entries() if e["id"] == "wiley_journal")["journal"]["latex"]["fetch"] == wiley["latex"]["fetch"]
    # As a journal fetched from the library (Find a Journal): its class isn't dropped for prose's article
    lib = myjournals.library_spec({**j, "id": "wiley_library"}, str(tmp_path / "lib" / "wiley_library"))
    assert lib["_manuscript"]["latex"]["class"] == "USG.cls"
    made = json.load(open(tmp_path / "lib" / "wiley_library" / "template.json", encoding="utf-8"))
    assert made["wrapper_for"] == "USG.cls" and made["fetch"]["store"] == "wiley"
    # A journal set in prose's standard article doesn't ask for the publisher's files it won't use
    cell = json.load(open(os.path.join(os.path.dirname(myjournals.__file__), "_labapp", "builtin_journals", "cell.json"), encoding="utf-8"))
    lib = myjournals.library_spec({**cell, "id": "cell_library", "name": "Cell (library)"}, str(tmp_path / "lib" / "cell_library"))
    assert lib["_manuscript"]["latex"] is None and "fetch" not in json.load(open(tmp_path / "lib" / "cell_library" / "template.json", encoding="utf-8"))
    # Built-in journals are as they were
    assert templatefiles.spec_of("plant_journal") == builtin and journals.template_spec("plant_journal")["fetch"]["store"] == "wiley"
