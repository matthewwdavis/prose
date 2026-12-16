"""The font each journal's author guidelines ask for in a manuscript (its journal file's
manuscript_font: Nature's Times New Roman 12 pt) reaches the Word file's styles and the Typeset
Pages; the document's own font (Format ▸ Font for Whole Document…, settings["font"]) wins over it
in both, and in every journal, so a journal switch keeps it; a style's own font wins over that; the
LaTeX keeps the publisher's class font and says why."""
import json
import os
import re
import subprocess
import sys
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NODE = os.path.join(os.path.dirname(sys.executable), "node")
TNR = "Times New Roman"

DOC = """---
title: "Leaves fall"
---

# Results

Trees drop their leaves in autumn.

## A finding

More text here.
"""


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


@pytest.fixture(scope="module")
def doc():
    from prose import pandoc_io
    pd = pandoc_io.md_to_json(DOC)
    out = subprocess.run([NODE, os.path.join(ROOT, "editor", "tools", "render-json.mjs")], input=json.dumps(pd),
                         capture_output=True, text=True, encoding="utf-8", check=True).stdout
    return json.loads(out)["pandoc"]


def word_styles(path) -> dict:
    """{styleId: (font, size)} of the Word file's styles that set either."""
    xml = zipfile.ZipFile(path).read("word/styles.xml").decode("utf-8")
    out = {}
    for m in re.finditer(r'<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>(.*?)</w:style>', xml, re.S):
        f = re.search(r'w:ascii="([^"]+)"', m.group(2))
        sz = re.search(r'<w:sz w:val="(\d+)"', m.group(2))
        out[m.group(1)] = (f.group(1) if f else None, int(sz.group(1)) / 2 if sz else None)
    return out


def all_fonts(path) -> set:
    z = zipfile.ZipFile(path)
    return {f for n in z.namelist() if n.startswith("word/") and n.endswith(".xml")
            for f in re.findall(r'w:ascii="([^"]+)"', z.read(n).decode("utf-8", "replace"))} - {"Consolas"}


def typst_text(ws, doc, settings) -> tuple[str, float]:
    """The main text's first font and its size, as the Typeset Pages set them."""
    from prose.render import Renderer
    src = Renderer(ws).typst_source(doc, settings, [])
    m = re.search(r'#set text\(font: \("([^"]+)"[^\n]*?size: ([0-9.]+)pt', src)
    return m.group(1), float(m.group(2))


def stated_journals():
    from prose.journals import MANUSCRIPT_FONT
    return sorted(k for k, r in MANUSCRIPT_FONT.items() if r.get("status") == "stated")


def test_the_journals_that_state_a_font():
    from prose.journals import MANUSCRIPT_FONT, journal
    assert stated_journals() == ["molecular_plant", "nature", "new_phytologist", "plant_cell"]
    for key in stated_journals():
        r = MANUSCRIPT_FONT[key]
        assert (r["font"], r["size"]) == (TNR, 12) and r["url"].startswith("https://") and r["read"]
        assert journal(key)["styles"]["normal"] == {"font": TNR, "size": 12.0}
        assert journal(key)["text"]["font"] == TNR
    # (16 journals, each with what its guidelines say, or none, or to confirm)
    journals = [k for k, r in MANUSCRIPT_FONT.items() if k != "ucdavis_dissertation"]
    assert len(journals) == 16
    assert sorted(k for k in journals if MANUSCRIPT_FONT[k]["status"] == "to confirm") == ["cell", "plant_journal", "science"]


@pytest.mark.parametrize("key", ["nature", "molecular_plant", "new_phytologist", "plant_cell"])
def test_a_stated_font_reaches_the_word_styles_and_the_pages(ws, doc, tmp_path, key):
    from prose import exporting
    from prose.journals import FILES
    path = tmp_path / f"{key}.docx"
    exporting.export_docx(ws, doc, {"journal": key}, [], str(path))
    st = word_styles(path)
    assert st["Normal"] == (TNR, 12.0)
    for sid in ("Title", "Heading1", "Heading2", "ImageCaption"):
        assert st[sid][0] == TNR, sid
    # (every font in the file the stated one: running heads and page numbers too)
    assert all_fonts(path) == {TNR}
    # (the class's look stays: its headings bigger than its text, in proportion)
    layout = FILES[key]["word"]["layout"]
    ratio = 12 / layout["body"]["size"]
    want = round(layout["styles"]["h1"]["size"] * ratio * 2) / 2
    assert st["Heading1"][1] == want
    assert typst_text(ws, doc, {"journal": key}) == (TNR, 12.0)


def test_where_nothing_is_stated_word_keeps_the_class_font(ws, doc, tmp_path):
    from prose import exporting
    from prose.journals import FILES
    path = tmp_path / "heredity.docx"
    exporting.export_docx(ws, doc, {"journal": "heredity"}, [], str(path))
    body = FILES["heredity"]["word"]["layout"]["body"]
    assert word_styles(path)["Normal"] == (body["font"], body["size"])
    assert typst_text(ws, doc, {"journal": "heredity"}) == (TNR, 12.0)


def test_his_font_wins_in_word_and_the_pages(ws, doc, tmp_path):
    from prose import exporting
    mine = {"journal": "nature", "font": {"font": "Arial", "size": 11}}
    path = tmp_path / "mine.docx"
    exporting.export_docx(ws, doc, mine, [], str(path))
    st = word_styles(path)
    assert st["Normal"] == ("Arial", 11.0)
    for sid in ("Title", "Heading1", "Heading2", "ImageCaption", "Abstract", "Bibliography"):
        assert st[sid][0] == "Arial", sid
    assert all_fonts(path) == {"Arial"}
    assert typst_text(ws, doc, mine) == ("Arial", 11.0)
    # (Submission Version too)
    sub = tmp_path / "sub.docx"
    exporting.export_docx(ws, doc, {**mine, "submission": True}, [], str(sub))
    assert word_styles(sub)["Normal"] == ("Arial", 11.0)
    # A style's own font wins over his whole document's
    own = {**mine, "styles": {"h1": {"font": "Georgia"}}}
    path2 = tmp_path / "own.docx"
    exporting.export_docx(ws, doc, own, [], str(path2))
    st2 = word_styles(path2)
    assert st2["Heading1"][0] == "Georgia" and st2["Normal"] == ("Arial", 11.0)


@pytest.mark.parametrize("key", ["cell", "biorxiv_house", "general"])
def test_a_journal_switch_keeps_his_font(ws, doc, tmp_path, key):
    # (the font is the document's, not the journal's: another journal, the same font everywhere)
    from prose import exporting
    settings = {"journal": key, "font": {"font": "Arial", "size": 11}}
    path = tmp_path / f"{key}.docx"
    exporting.export_docx(ws, doc, settings, [], str(path))
    assert word_styles(path)["Normal"] == ("Arial", 11.0)
    assert typst_text(ws, doc, settings) == ("Arial", 11.0)


def test_the_measured_layout_in_another_font_keeps_its_proportions():
    from prose.exporting import layout_with_font
    from prose.journals import FILES
    nature = FILES["nature"]["word"]["layout"]
    got = layout_with_font(nature, TNR, 12)
    assert got["body"]["font"] == TNR and got["body"]["size"] == 12.0
    assert got["body"]["line_pt"] == round(nature["body"]["line_pt"] * 1.2, 1)
    assert got["styles"]["title"]["size"] == 20.5 and got["styles"]["caption"]["size"] == 9.5
    assert got["submission"]["line_pt"] == 24.0   # (double spacing at 12 pt, from the class's 20 at 10 pt)
    assert set(v for k, v in got["fonts"].items() if not k.startswith("_")) == {TNR}
    assert got["table"]["font"] == TNR
    assert nature["body"]["font"] == "Century Schoolbook"   # (the journal file's own copy untouched)


def test_the_latex_says_it_keeps_the_class_font():
    from prose.exporting import latex_font_note
    note = latex_font_note({"journal": "nature"}, "nature")
    assert "Times New Roman 12 pt" in note and "keeps the class's own font" in note
    assert "Arial 11 pt" in latex_font_note({"journal": "nature", "font": {"font": "Arial", "size": 11}}, "nature")
    assert latex_font_note({"journal": "heredity"}, "heredity") is None
    assert latex_font_note({"journal": "general", "font": {"font": "Arial"}}, "general") is None   # (General's LaTeX takes it: latexlook)


def test_general_latex_takes_his_font():
    from prose import latexlook
    settings = {"journal": "general", "font": {"font": "Arial", "size": 11}}
    assert latexlook.has_look(settings)
    st = latexlook.styles_of(settings)
    assert st["normal"] == {"font": "Arial", "size": 11.0} and st["h1"]["font"] == "Arial"


def test_whose_font_is_in_use():
    from prose.journals import font_in_use
    assert font_in_use({"journal": "nature"})["who"] == "journal"
    assert font_in_use({"journal": "cell"})["who"] == "template"
    mine = font_in_use({"journal": "nature", "font": {"font": "Arial", "size": 11}})
    assert (mine["who"], mine["font"], mine["size"]) == ("document", "Arial", 11.0)
