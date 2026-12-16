"""A legend's title on a line of its own, in a justified Word file (bioRxiv (house style), 9 Dec 2026):
Word spreads a justified line that ends in a line break across the page ("Figure 1. Growth of the
trees." stretched from margin to margin), unless "Don't expand character spaces on a line that ends
with SHIFT+RETURN" is on. Every Word export carries it, once, where Word's schema has it."""
import os
import re
import zipfile
import xml.etree.ElementTree as ET

import pytest

from test_legends import CAPTION, doc_with_figure

EL = "<w:doNotExpandShiftReturn/>"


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


def check_settings(settings):
    ET.fromstring(settings)   # (still well formed)
    assert settings.count(EL) == 1
    compat = re.search(r"<w:compat>(.*?)</w:compat>", settings, re.S)
    assert compat and EL in compat.group(1)
    assert settings.count("<w:compat>") == 1
    if "<w:compatSetting" in compat.group(1):
        assert compat.group(1).index(EL) < compat.group(1).index("<w:compatSetting"), "before Word's compatibility settings"


@pytest.mark.parametrize("key", ["biorxiv_house", "nature"])
def test_word_export_keeps_a_title_line_unstretched(ws, tmp_path, key):
    from PIL import Image

    from prose import exporting
    os.makedirs(os.path.join(ws.dir, "assets"), exist_ok=True)
    Image.new("RGB", (40, 20), "grey").save(os.path.join(ws.dir, "assets", "fig.png"))
    out = str(tmp_path / f"{key}.docx")
    exporting.export_docx(ws, doc_with_figure(CAPTION), {"journal": key}, [], out)
    with zipfile.ZipFile(out) as z:
        settings = z.read("word/settings.xml").decode("utf-8")
        styles = z.read("word/styles.xml").decode("utf-8")
        xml = z.read("word/document.xml").decode("utf-8")
    check_settings(settings)
    normal = re.search(r'<w:style\b[^>]*w:styleId="Normal"[^>]*>.*?</w:style>', styles, re.S).group(0)
    assert '<w:jc w:val="both"/>' in normal, "the body justified"
    if key == "biorxiv_house":   # (its title on a line of its own: the line Word would stretch)
        cap = next(p for p in re.findall(r"<w:p\b.*?</w:p>", xml, re.S) if "Growth" in p and re.search(r'<w:pStyle w:val="ImageCaption"\s*/>', p))
        assert re.search(r"<w:br\s*/>", cap)
        assert "compatibilityMode" in settings, "the template's own compatibility setting kept"


@pytest.mark.parametrize("before,after", [
    # (no w:compat: made before the settings that follow it)
    ('<w:settings xmlns:w="w" xmlns:m="m"><w:zoom w:percent="100"/><w:footnotePr/><w:rsids></w:rsids><m:mathPr/></w:settings>',
     '<w:settings xmlns:w="w" xmlns:m="m"><w:zoom w:percent="100"/><w:footnotePr/><w:compat>' + EL + '</w:compat><w:rsids></w:rsids><m:mathPr/></w:settings>'),
    ('<w:settings xmlns:w="w"><w:zoom/></w:settings>', '<w:settings xmlns:w="w"><w:zoom/><w:compat>' + EL + '</w:compat></w:settings>'),
    ('<w:settings xmlns:w="w" xmlns:w15="w15"><w:zoom/><w15:docId w15:val="x"/></w:settings>',
     '<w:settings xmlns:w="w" xmlns:w15="w15"><w:zoom/><w:compat>' + EL + '</w:compat><w15:docId w15:val="x"/></w:settings>'),
    # (an empty one, and one with options before and after it in Word's order)
    ('<w:settings xmlns:w="w"><w:compat/></w:settings>', '<w:settings xmlns:w="w"><w:compat>' + EL + '</w:compat></w:settings>'),
    ('<w:settings xmlns:w="w"><w:compat><w:spaceForUL/><w:ulTrailSpace/><w:adjustLineHeightInTable/>'
     '<w:compatSetting w:name="compatibilityMode" w:val="15"/></w:compat></w:settings>',
     '<w:settings xmlns:w="w"><w:compat><w:spaceForUL/><w:ulTrailSpace/>' + EL + '<w:adjustLineHeightInTable/>'
     '<w:compatSetting w:name="compatibilityMode" w:val="15"/></w:compat></w:settings>'),
])
def test_settings_in_word_s_order_once(before, after):
    from prose import exporting
    got = exporting.settings_without_shift_return_expansion(before)
    assert got == after
    assert exporting.settings_without_shift_return_expansion(got) == got, "once only"
