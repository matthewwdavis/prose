"""Figure files added as a job with progress and Cancel (prose/adding.py): file k of n and the stage
it's at reported as it goes; Cancel stops it and leaves no asset it wrote behind (never one that was
there before, nor one another add still holds); a file that can't be read said in plain words, the
detail logged; a mosaic document drawn this session copied into another document, not drawn again."""
import os
import threading
import time

import pytest

from prose import adding, exporting, mosaicdocs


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


def png(path, colour=(200, 40, 40)):
    from PIL import Image
    Image.new("RGB", (120, 80), colour).save(path, dpi=(300, 300))
    return str(path)


def pdf(path, pages=1):
    import typst
    src = path.with_suffix(".typ")
    src.write_text("\n".join('#page(width: 80mm, height: 40mm, margin: 0pt)[#rect(width: 100%, height: 50%, fill: luma(90))]'
                             for _ in range(pages)))
    path.write_bytes(typst.compile(str(src), format="pdf"))
    return str(path)


def assets(ws):
    return sorted(n for n in os.listdir(ws.assets) if not n.endswith(".tmp"))


def test_each_file_k_of_n_with_its_stages(ws, tmp_path):
    files = [png(tmp_path / "a.png"), pdf(tmp_path / "b.pdf", 3)]
    p = adding.AddProgress(len(files))
    seen = []
    p.on_change = lambda f, step: seen.append((p.k, p.name, step, round(f, 3)))
    got = adding.run(ws, [{"path": f} for f in files], p)
    figs = got["figures"]
    assert [f["ok"] for f in figs] == [True, True] and figs[1]["pages"] == 3
    assert [f["name"] for f in figs] == ["a.png", "b.pdf"]
    assert all(f["fresh"] == [f["asset"]] for f in figs) and assets(ws) == sorted(f["asset"] for f in figs)
    assert {(k, name, step) for k, name, step, _ in seen} >= {(0, "a.png", "Reading figure"), (0, "a.png", "Preparing preview"),
                                                             (1, "b.pdf", "Reading figure"), (1, "b.pdf", "Preparing preview")}
    fracs = [f for *_, f in seen]
    assert fracs == sorted(fracs) and max(f for k, _, _, f in seen if k == 0) <= 0.5 + 1e-9   # (file 1 of 2: the first half)


def test_cancel_takes_out_what_it_wrote(ws, tmp_path):
    before = ws.add_figure(png(tmp_path / "old.png", (10, 10, 10)))["asset"]   # (a figure placed earlier)
    files = [png(tmp_path / "old.png", (10, 10, 10)), png(tmp_path / "new.png"), pdf(tmp_path / "c.pdf")]
    p = adding.AddProgress(len(files), slow=0.15)

    def cancel_on_third():
        while p.k < 2:
            time.sleep(0.01)
        p.cancel()
    threading.Thread(target=cancel_on_third, daemon=True).start()
    with pytest.raises(exporting.Cancelled):
        adding.run(ws, [{"path": f} for f in files], p)
    assert assets(ws) == [before]   # (the new picture taken out again; the one placed before kept)


def test_discard_only_once_no_other_add_holds_it(ws, tmp_path):
    f = png(tmp_path / "same.png")
    one = adding.run(ws, [{"path": f}], adding.AddProgress(1))["figures"][0]
    two = adding.run(ws, [{"path": f}], adding.AddProgress(1))["figures"][0]   # (another add, before the first is placed)
    assert one["fresh"] == two["fresh"] == [one["asset"]]
    assert ws.discard_fresh(one["fresh"]) == 0 and assets(ws) == [one["asset"]]
    assert ws.discard_fresh(two["fresh"]) == 1 and assets(ws) == []
    # (a figure placed before any add: never taken out)
    placed = ws.add_figure(f)["asset"]
    again = adding.run(ws, [{"path": f}], adding.AddProgress(1))["figures"][0]
    assert again["fresh"] == [] and ws.discard_fresh([placed]) == 0 and assets(ws) == [placed]


def test_a_file_that_cant_be_read_said_plainly(ws, tmp_path):
    bad = tmp_path / "broken.png"
    bad.write_bytes(b"not a picture")
    good = png(tmp_path / "fine.png")
    logged = []
    got = adding.run(ws, [{"path": str(bad)}, {"path": good}, {"path": str(tmp_path / "notes.txt")}], adding.AddProgress(3), log=logged.append)
    a, b, c = got["figures"]
    assert not a["ok"] and a["error"] == adding.UNREADABLE.format(name="broken.png") and b["ok"]
    assert not c["ok"] and c["error"].startswith("prose places PDF, SVG, PNG")   # (prose's own words, as they were)
    assert len(logged) == 2 and not any("broken" in x or "notes" in x or str(tmp_path) in x for x in logged) and "(.png)" in logged[0]   # (the detail logged, not the file's name)
    assert assets(ws) == [b["asset"]]   # (nothing of the broken one left)


def test_stale_mosaic_document_said_plainly():
    msg = adding.plain_error(mosaicdocs.NotReady("zip not complete (BadZipFile)"), "main_figures.mff")
    assert msg == adding.STALE.format(name="main_figures.mff") and "Zip" not in msg


def test_pasted_file_keeps_no_link(ws, tmp_path):
    got = adding.run(ws, [{"path": png(tmp_path / "x.png"), "name": "image.png", "original": False}], adding.AddProgress(1))
    assert got["figures"][0]["original"] is None and got["figures"][0]["name"] == "image.png"


def test_mosaic_drawing_shared_between_documents(ws, tmp_path, monkeypatch):
    # A version of a mosaic document drawn for one document is copied for the next, not drawn again
    import prose.workspace
    drawn = tmp_path / "drawn.pdf"
    pdf(drawn, 2)
    calls = []

    def render(path, folder, progress=None):
        calls.append(path)
        os.makedirs(folder, exist_ok=True)
        out = os.path.join(folder, "draw.pdf")
        with open(drawn, "rb") as a, open(out, "wb") as b:
            b.write(a.read())
        return {"pdf": out, "sig": prose.workspace.sha256_of(path), "pages": [{"id": "p1"}, {"id": "p2"}], "autosave": True, "warnings": []}
    monkeypatch.setattr(mosaicdocs, "render", render)
    doc = tmp_path / "main_figures.mff"
    doc.write_bytes(b"PK stand-in")
    one = adding.run(ws, [{"path": str(doc)}], adding.AddProgress(1))["figures"][0]
    other = prose.workspace.Workspace()
    try:
        two = adding.run(other, [{"path": str(doc)}], adding.AddProgress(1))["figures"][0]
        assert len(calls) == 1 and one["ok"] and two["ok"] and two["asset"] == one["asset"] and two["pageIds"] == ["p1", "p2"]
        assert two["fresh"] == [two["asset"]]   # (written into this document's assets: Cancel there takes it out)
        assert other.discard_fresh(two["fresh"]) == 1 and assets(ws) == [one["asset"]]
    finally:
        other.close()
