"""mosaic documents placed as figures (prose/mosaicdocs.py): drawn by mosaic's command line into the
document's own figures; each figure follows its .mff as it's saved again (drawn again once per
change, never from a half-written file), its page followed by the page's id in the document; the
journal's copy of it made beside it and followed in turn; alt text and panel labels read from it.
(Needs mosaic's command line: skipped without.)"""
import json
import os
import subprocess
import time
import zipfile

import pytest

from prose import journalfigs, mosaicdocs

MOSAIC = journalfigs.find_mosaic()
pytestmark = pytest.mark.skipif(not MOSAIC, reason="mosaic's command line (with --journal) isn't installed")

# A document from a spec: {"pages": [{"id", "letters", "height_mm", "alt"}], "autosave"}
MAKE = r'''
import json, sys
from mosaic import docfile, model
from mosaic.journals import MM
out, spec = sys.argv[1], json.loads(sys.argv[2])
doc = model.new_document("fig")
doc["pages"] = []
for i, pg in enumerate(spec["pages"]):
    p = model.new_page(f"Figure {i + 1}", 180 * MM, pg.get("height_mm", 60) * MM)
    p["id"] = pg["id"]
    p["preset"] = {"journal": "Nature", "type": "Double column"}
    p["alt"] = pg.get("alt", "")
    items = [{"id": f"box{i}", "type": "shape", "name": "Panel", "geom": "rect", "frame": [12 * MM, 8 * MM, 150 * MM, (pg.get("height_mm", 60) - 16) * MM],
              "rot": 0.0, "stroke": {"color": "#55606e", "width": 0.5}, "fill": {"color": pg.get("fill", "#dbe8d0"), "opacity": 1.0}}]
    for k, ch in enumerate(pg.get("letters", "ab")):
        lab = model.text_item(ch, 10 + 80 * k, 4, size=8.0, bold=True, font="Helvetica")
        lab["panel_label"] = True
        items.append(lab)
    p["items"] = items
    doc["pages"].append(p)
if spec.get("autosave") is not None:
    doc["meta"]["autosave"] = spec["autosave"]
docfile.save(doc, out)
'''


@pytest.fixture()
def env(tmp_path, monkeypatch):
    """A workspace, prose's settings in tmp_path, and make(spec): main_figures.mff in a folder of its own."""
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    monkeypatch.setenv("MOSAIC_HOME", str(tmp_path / "mosaic-home"))
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.workspace
    importlib.reload(prose.workspace)
    monkeypatch.setattr(prose.constants, "SETTINGS_DIR", str(tmp_path / "settings"))
    folder = tmp_path / "Figures"
    folder.mkdir()
    src = folder / "main_figures.mff"

    def make(pages, autosave=None, path=src):
        py = os.path.join(os.path.dirname(MOSAIC), "python")
        subprocess.run([py, "-c", MAKE, str(path), json.dumps({"pages": pages, "autosave": autosave})], check=True, capture_output=True)
        return path
    ws = prose.workspace.Workspace()
    yield ws, folder, src, make
    ws.close()


THREE = [{"id": "pg_one", "letters": "ab", "alt": "First figure."}, {"id": "pg_two", "letters": "abc", "height_mm": 80},
         {"id": "pg_three", "letters": "a", "height_mm": 50}]


def wait_updates(ws, figs, tries=200):
    """check_links looked at again (as the editor does every few seconds) till it has updates."""
    for _ in range(tries):
        ups = ws.check_links(figs)
        if ups:
            return ups
        time.sleep(0.05)
    return []


def as_placed(info, fid, page):
    return {"id": fid, "asset": info["asset"], "original": info["original"], "page": page, "pageId": info["pageIds"][page - 1],
            "sourceSig": info["sourceSig"], "autocrop": True}


def test_read_its_pages_and_autosave(env, tmp_path):
    ws, folder, src, make = env
    make(THREE, autosave=True)
    got = mosaicdocs.read(str(src))
    assert [p["id"] for p in got["pages"]] == ["pg_one", "pg_two", "pg_three"] and got["autosave"] is True
    make(THREE)
    assert mosaicdocs.read(str(src))["autosave"] is False
    # A document still being written: not read
    half = tmp_path / "half.mff"
    half.write_bytes(src.read_bytes()[: src.stat().st_size // 2])
    with pytest.raises(mosaicdocs.NotReady):
        mosaicdocs.read(str(half))
    # A zip that isn't a mosaic document
    other = tmp_path / "other.mff"
    with zipfile.ZipFile(other, "w") as z:
        z.writestr("x.txt", "x")
    with pytest.raises(ValueError):
        mosaicdocs.read(str(other))


def test_placed_drawn_as_a_pdf_of_its_pages(env):
    ws, folder, src, make = env
    make(THREE)
    own = src.read_bytes()
    info = ws.add_figure(str(src), 2)
    assert info["asset"].endswith(".pdf") and info["pages"] == 3 and info["original"] == str(src)
    assert info["pageIds"] == ["pg_one", "pg_two", "pg_three"] and info["pageId"] == "pg_two"
    assert info["sourceSig"] == journalfigs.signature(str(src)) and info["autosave"] is False
    assert abs(info["height"] - 80) < 0.5 and info["crop_top"] > 0   # (page 2's own size and crop)
    assert src.read_bytes() == own and sorted(os.listdir(folder)) == ["main_figures.mff"], "nothing written beside it"
    # Drawn once for each version: page 1 of it again is not drawn again
    calls = []
    real = mosaicdocs.render
    try:
        mosaicdocs.render = lambda *a, **k: calls.append(a) or real(*a, **k)
        again = ws.add_figure(str(src), 1)
    finally:
        mosaicdocs.render = real
    assert calls == [] and again["asset"] == info["asset"] and again["pageId"] == "pg_one"


def test_without_mosaic_a_clear_message(env, monkeypatch):
    ws, folder, src, make = env
    make(THREE)
    monkeypatch.setattr(journalfigs, "find_mosaic", lambda: None)
    with pytest.raises(ValueError, match="prose needs mosaic installed to place a mosaic document; place its exported PDF instead"):
        ws.add_figure(str(src))


def test_a_saved_change_is_drawn_once_and_followed(env, monkeypatch):
    ws, folder, src, make = env
    make(THREE)
    a, b = ws.add_figure(str(src), 1), ws.add_figure(str(src), 2)
    figs = [as_placed(a, "fig-a", 1), as_placed(b, "fig-b", 2)]
    assert ws.check_links(figs) == []
    drawn = []
    real = mosaicdocs.render
    monkeypatch.setattr(mosaicdocs, "render", lambda *x, **k: drawn.append(1) or real(*x, **k))
    # mosaic saves it again (AutoSave after a plot changed): drawn once, in the background, then both follow
    make([dict(THREE[0], height_mm=70), *THREE[1:]])
    ups = wait_updates(ws, figs)
    assert [(u["id"], u["newPage"], u["pageId"]) for u in ups] == [("fig-a", 1, "pg_one"), ("fig-b", 2, "pg_two")]
    assert ups[0]["asset"] != a["asset"] and abs(ups[0]["height"] - 70) < 0.5 and ups[0]["sourceSig"] == journalfigs.signature(str(src))
    for _ in range(5):
        ws.check_links(figs)
    assert drawn == [1], "drawn once for the change, not on each look"
    # Once the figures have it: nothing more
    figs = [dict(f, asset=u["asset"], sourceSig=u["sourceSig"]) for f, u in zip(figs, ups)]
    assert ws.check_links(figs) == []


def test_a_half_written_document_is_tried_again_never_shown(env, monkeypatch):
    ws, folder, src, make = env
    make(THREE)
    a = ws.add_figure(str(src), 1)
    figs = [as_placed(a, "fig-a", 1)]
    whole = make([dict(THREE[0], height_mm=90), *THREE[1:]], path=folder / "next.mff").read_bytes()
    src.write_bytes(whole[: len(whole) // 2])   # (being written: its zip not complete)
    for _ in range(20):
        assert ws.check_links(figs) == []
        time.sleep(0.02)
    src.write_bytes(whole)
    ups = wait_updates(ws, figs)
    assert len(ups) == 1 and abs(ups[0]["height"] - 90) < 0.5


def test_pages_followed_by_id_when_they_move(env):
    ws, folder, src, make = env
    make(THREE)
    infos = {p: ws.add_figure(str(src), p) for p in (1, 2, 3)}
    figs = [as_placed(infos[p], f"fig-{p}", p) for p in (1, 2, 3)]
    # A page added at the front and the last two swapped in mosaic: each figure keeps its own page
    make([{"id": "pg_new", "letters": "a"}, THREE[0], THREE[2], THREE[1]])
    ups = wait_updates(ws, figs)
    assert [(u["id"], u["newPage"], u["pageId"]) for u in ups] == [("fig-1", 2, "pg_one"), ("fig-2", 4, "pg_two"), ("fig-3", 3, "pg_three")]
    assert abs(ups[1]["height"] - 80) < 0.5
    # A page taken out: its figure is left as it is
    make([THREE[0], THREE[2]])
    ups = wait_updates(ws, figs)
    assert sorted(u["id"] for u in ups) == ["fig-1", "fig-3"]
    # No id (a figure linked before ids were followed): its page number
    assert mosaicdocs.page_for(["x", "y"], "", 2) == 2 and mosaicdocs.page_for(["x", ""], "gone", 2) == 2
    assert mosaicdocs.page_for(["x", "y"], "gone", 1) is None and mosaicdocs.page_for(["x"], "", 3) is None


def test_journal_copy_beside_it_followed_and_made_again(env):
    ws, folder, src, make = env
    make([{"id": "pg_one", "letters": "ab"}, {"id": "pg_two", "letters": "ab"}])
    own = src.read_bytes()
    info = ws.add_figure(str(src), 1)
    fig = {"id": "fig-a", "original": str(src), "page": 1, "journalCopy": "", "pageId": "pg_one"}
    assert journalfigs.source_of(str(src)) == str(src)
    res = journalfigs.prepare([fig], "cell", "Cell")
    copy, pdf = folder / "main_figures_cell.mff", folder / "main_figures_cell.pdf"
    assert copy.exists() and pdf.exists() and src.read_bytes() == own, "the copy beside it; his own .mff never written to"
    assert res["made"] == ["main_figures_cell.mff"]
    assert res["figures"] == [{"id": "fig-a", "show": str(copy), "journalCopy": str(copy), "pdf": str(pdf)}]
    assert journalfigs.state(str(src), "cell", str(src)) == "current"
    states = journalfigs.label_states([fig], "cell", "Cell")
    assert states["figures"][0]["needs"] is True and states["figures"][0]["copy"] == str(copy)
    # Shown: the copy, drawn from the PDF mosaic made with it (not drawn again)
    shown = ws.add_mosaic(str(copy), 1, pdf=str(pdf))
    fig.update(journalCopy=str(copy), asset=shown["asset"], sourceSig=shown["sourceSig"])
    assert ws.check_links([{**fig, "original": str(copy)}]) == [] and journalfigs.stale_copies([fig]) == []
    # His document saved again, the copy untouched: the copy is to be made again
    make([{"id": "pg_one", "letters": "abc"}, {"id": "pg_two", "letters": "ab"}])
    assert journalfigs.stale_copies([fig]) == ["fig-a"] and journalfigs.edited_copies([fig]) == []
    assert journalfigs.prepare([fig], "cell", "Cell")["made"] == ["main_figures_cell.mff"]
    # He edits the copy in mosaic: prose follows the copy
    make([{"id": "pg_one", "letters": "abc", "height_mm": 75}, {"id": "pg_two", "letters": "ab"}], path=copy)
    ups = wait_updates(ws, [{**fig, "original": str(copy)}])
    assert len(ups) == 1 and abs(ups[0]["height"] - 75) < 0.5
    assert journalfigs.stale_copies([fig]) == [] and journalfigs.state(str(src), "cell", str(src)) == "edited"
    # …and then his own document changes too: the copy is left, and he's told
    make([{"id": "pg_one", "letters": "abcd"}, {"id": "pg_two", "letters": "ab"}])
    assert journalfigs.stale_copies([fig]) == []
    notes = journalfigs.edited_copies([fig])
    assert [n["id"] for n in notes] == ["fig-a"] and "was changed in mosaic after prose made it" in notes[0]["note"]
    res = journalfigs.prepare([fig], "cell", "Cell")
    assert res["made"] == [] and res["figures"][0]["journalCopy"] == str(copy)


def test_alt_text_and_panel_labels_from_the_document(env):
    from prose import figalt, panels
    ws, folder, src, make = env
    make(THREE)
    info = ws.add_figure(str(src), 2)
    assert figalt.alt_texts(str(src)) == {1: "First figure."}
    got = panels.figure_panels(str(src), os.path.join(ws.assets, info["asset"]), 2)
    assert got["source"] == "mosaic" and [p["panel"] for p in got["panels"]] == ["a", "b", "c"]


def test_an_exported_pdf_finds_its_document_beside_it(env):
    ws, folder, src, make = env
    make(THREE)
    subprocess.run([MOSAIC, "export", str(src), "-f", "pdf"], check=True, capture_output=True)
    pdf = str(folder / "main_figures.pdf")
    assert journalfigs.source_of(pdf) == str(src)


def _images(node, out):
    if isinstance(node, dict):
        if node.get("t") == "Image":
            out.append(node)
        for v in node.values():
            _images(v, out)
    elif isinstance(node, list):
        for v in node:
            _images(v, out)
    return out


def test_a_figure_from_a_mosaic_document_through_pdf_word_and_latex(env, tmp_path):
    """The exports use the PDF prose drew of the document, as they use a placed PDF; the .mff's path,
    its page id and signature stay out of what they write."""
    from test_pipeline import render_json

    from prose import exporting
    from prose.render import Renderer
    ws, folder, src, make = env
    make(THREE)
    info = ws.add_figure(str(src), 2)
    data = render_json()
    img = _images(data["pandoc"], [])[0]
    kv = img["c"][0][2]
    kv[:] = [p for p in kv if p[0] not in ("page", "width", "height", "crop-top", "crop-bottom")]
    kv += [["page", "2"], ["width", f"{info['width']}mm"], ["height", f"{info['height']}mm"], ["crop-top", f"{info['crop_top']}mm"],
           ["crop-bottom", f"{info['crop_bottom']}mm"], ["original", str(src)], ["page-id", "pg_two"], ["source-sig", info["sourceSig"]]]
    img["c"][2][0] = f"assets/{info['asset']}"
    ws.renderer = Renderer(ws)
    settings = {"journal": "nature", "cites": True}
    pdf = tmp_path / "out.pdf"
    exporting.export_pdf(ws, data["pandoc"], settings, [], str(pdf))
    assert pdf.read_bytes()[:5] == b"%PDF-"
    docx = tmp_path / "out.docx"
    exporting.export_docx(ws, data["pandoc"], settings, [], str(docx))
    z = zipfile.ZipFile(docx)
    xml = z.read("word/document.xml").decode()
    assert any(n.startswith("word/media/") for n in z.namelist()), "the figure's picture is in the Word file"
    assert "main_figures.mff" not in xml and "pg_two" not in xml and info["sourceSig"] not in xml
    pkg = tmp_path / "latex.zip"
    exporting.export_latex(ws, data["pandoc"], settings, [], str(pkg), build_pdf=False)
    names = zipfile.ZipFile(pkg).namelist()
    assert "manuscript/figures/fig1.pdf" in names
    tex = zipfile.ZipFile(pkg).read("manuscript/manuscript.tex").decode()
    assert "page=1" in tex and "main_figures.mff" not in tex
    # (its file is the second page alone)
    from prose import pdfengine
    with zipfile.ZipFile(pkg) as z:
        alone = z.read("manuscript/figures/fig1.pdf")
    whole = ws.asset_path(info["asset"])
    assert pdfengine.page_count(alone) == 1 and pdfengine.page_count(whole) > 1
    assert pdfengine.render_pil(alone, 1).tobytes() == pdfengine.render_pil(whole, 2).tobytes()


def test_placing_through_prose_drawn_in_the_background_and_pasted_from_finder(env, monkeypatch):
    """Insert ▸ Picture (add_figure) draws a mosaic document as a background job the editor waits for;
    a .mff copied in Finder is handed to the editor to place as Insert ▸ Picture does; without mosaic,
    the message."""
    import sys

    from prose.app import api as api_mod
    from prose.app import macpaste
    ws, folder, src, make = env
    make(THREE)
    api = api_mod.Api()
    api.workspaces["d"] = ws
    job = api.add_figure("d", str(src))
    assert job["job"] and job["mosaic"] == "main_figures.mff"
    for _ in range(600):
        st = api.export_status(job["job"])
        if st["done"]:
            break
        time.sleep(0.05)
    assert st["result"]["pageIds"] == ["pg_one", "pg_two", "pg_three"] and st["result"]["original"] == str(src)
    if sys.platform == "darwin":
        monkeypatch.setattr(macpaste, "current", lambda: {"html": None, "files": [str(src)], "picture": None})
        got = api.paste_data("d", True)
        assert got["files"] == [str(src)] and got["pictures"] == [] and "error" not in got   # (added as a drop is: addfigs.js)
    monkeypatch.setattr(journalfigs, "find_mosaic", lambda: None)
    with pytest.raises(ValueError, match="prose needs mosaic installed"):
        api.add_figure("d", str(src))


def test_added_with_progress_and_cancelled_while_mosaic_draws(env):
    """Adding a mosaic document as a job (add_figures_start): its stages and name as it goes, the
    figure's pages once done; Cancel while mosaic draws stops it and leaves no asset behind."""
    from prose.app import api as api_mod
    ws, folder, src, make = env
    make(THREE)
    api = api_mod.Api()
    api.workspaces["d"] = ws

    def wait(job, until=lambda st: st["done"]):
        steps = set()
        for _ in range(1200):
            st = api.add_figures_status(job)
            steps.add(st.get("step"))
            if until(st):
                return st, steps
            time.sleep(0.025)
        raise AssertionError("the add didn't finish")
    got = api.add_figures_start("d", [str(src)])
    assert got["names"] == ["main_figures.mff"] and got["n"] == 1
    st, steps = wait(got["job"])
    fig = st["result"]["figures"][0]
    assert fig["ok"] and fig["pageIds"] == ["pg_one", "pg_two", "pg_three"] and fig["fresh"] == [fig["asset"]]
    assert {"Reading figure", "Drawing with mosaic"} <= steps and st["name"] == "main_figures.mff" and (st["k"], st["n"]) == (0, 1)
    assert api.add_figures_discard("d", fig["fresh"]) == 1 and os.listdir(ws.assets) == []   # (a page picker closed: taken out)
    make(THREE[:2])   # (saved again: drawn again)
    got = api.add_figures_start("d", [str(src)])
    st, _ = wait(got["job"], lambda st: st["done"] or st.get("step") == "Drawing with mosaic")
    api.export_cancel(got["job"])
    st, _ = wait(got["job"])
    assert st["cancelled"] and os.listdir(ws.assets) == []
    assert not [n for n in os.listdir(os.path.join(ws.dir, "mosaic")) if n.endswith((".pdf", ".mff"))]   # (no half-drawn PDF, no copy)


def test_an_edited_copy_while_the_document_changed_is_said_once(env):
    from prose.app import api as api_mod
    ws, folder, src, make = env
    make([{"id": "pg_one", "letters": "ab"}])
    api = api_mod.Api()
    api.workspaces["d"] = ws
    fig = {"id": "fig-a", "original": str(src), "page": 1, "pageId": "pg_one"}
    journalfigs.prepare([fig], "cell", "Cell")
    copy = folder / "main_figures_cell.mff"
    shown = ws.add_mosaic(str(copy), 1)
    fig.update(journalCopy=str(copy), asset=shown["asset"], sourceSig=shown["sourceSig"])
    make([{"id": "pg_one", "letters": "abc", "height_mm": 70}], path=copy)   # (changed in mosaic)
    make([{"id": "pg_one", "letters": "abcd"}])                             # (and his own document too)
    first = [u for u in api.check_figures("d", [fig]) if u.get("note")]
    assert len(first) == 1 and "main_figures_cell.mff was changed in mosaic after prose made it" in first[0]["note"]
    assert not [u for u in api.check_figures("d", [fig]) if u.get("note")], "said once"
    assert not [u for u in api.check_figures("d", [fig]) if u.get("relabel")], "the copy isn't made again"


def test_choose_page_learns_the_pages_id(env):
    from prose.app import api as api_mod
    ws, folder, src, make = env
    make(THREE)
    info = ws.add_figure(str(src), 1)
    api = api_mod.Api()
    api.workspaces["d"] = ws
    assert api.mosaic_page_id("d", str(src), info["sourceSig"], 3) == "pg_three"
    ws._drawn.clear()   # (a document opened again: read from the file, while it's the version drawn)
    assert api.mosaic_page_id("d", str(src), info["sourceSig"], 2) == "pg_two"
    assert api.mosaic_page_id("d", str(src), "another", 2) == "" and api.mosaic_page_id("d", str(src), info["sourceSig"], 9) == ""
