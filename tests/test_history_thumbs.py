"""History's pictures (prose/historythumbs.py, api.history_thumbnail): a checkpoint's first typeset
page, small, drawn when the panel asks for it and then kept in the cache, one for all the checkpoints
whose first page is the same. Nothing is drawn by a save; what can't be drawn is None. Scratch homes only."""
import base64
import io
import json
import os

import pytest
from PIL import Image

from test_history import api_, home, payload   # noqa: F401 (home: the fixture)

WORDS = "Leaves of irrigated trees grow larger than those of dry trees in every year. "


def para(text: str) -> dict:
    return {"t": "Para", "c": [x for w in text.split() for x in ({"t": "Str", "c": w}, {"t": "Space"})][:-1]}


def span(cls: str, text: str, **kv) -> dict:
    return {"t": "Span", "c": [["", [cls], [[k, v] for k, v in kv.items()]], [{"t": "Str", "c": text}]]}


def paper(*blocks, settings=None, references=(), assets=()) -> dict:
    p = payload("", settings, assets)
    p["pandoc"]["blocks"] = list(blocks)
    p["references"] = list(references)
    return p


def kept() -> list:
    from prose import historythumbs
    return sorted(n for n in os.listdir(historythumbs.folder()) if n.endswith(".png")) if os.path.isdir(historythumbs.folder()) else []


def newest(api, uid: str) -> str:
    return api.history("list", {"doc": uid})["entries"][0]["id"]


class Doc:
    """A document saved with History on, again and again."""
    def __init__(self, home, name="paper"):
        self.api = api_()
        self.ws = self.api.new_document()["docId"]
        self.path, self.uid, self.stamp = str(home / f"{name}.pwf"), None, None

    def save(self, p: dict) -> str:
        if self.uid:
            p["settings"]["id"] = self.uid
        got = self.api.save_document(self.ws, p, self.path, expected=self.stamp)
        assert not got.get("historyError") and got.get("stamp"), got
        self.uid, self.stamp = got["id"], got["stamp"]
        return newest(self.api, self.uid)

    def picture(self, cid: str):
        url = self.api.history_thumbnail(self.uid, cid)
        if url is None:
            return None
        head, data = url.split(",", 1)
        assert head == "data:image/png;base64"
        return Image.open(io.BytesIO(base64.b64decode(data))).convert("RGB")


def dark(im) -> int:
    return sum(n for n, v in im.convert("L").getcolors(256) if v < 200)


def test_a_checkpoints_first_page_is_drawn_when_asked_for_and_once(home, monkeypatch):
    from prose import historythumbs
    d = Doc(home)
    cid = d.save(paper(*[para(WORDS * 8) for _ in range(3)]))
    assert kept() == [], "a save draws nothing"
    im = d.picture(cid)
    assert im is not None and max(im.size) == historythumbs.LONG_SIDE and im.height > im.width, "an upright page"
    assert dark(im) > 200, "with its text on it"
    assert len(kept()) == 1
    monkeypatch.setattr(historythumbs, "draw", lambda *a: pytest.fail("drawn again"))
    assert d.picture(cid).tobytes() == im.tobytes()
    from prose import constants
    assert len(os.listdir(os.path.join(constants.CACHE_DIR, "work"))) == 1, "only the open document's working folder is left"


def test_checkpoints_whose_first_page_is_the_same_share_a_picture(home):
    d = Doc(home)
    start = [para(f"{i} " + WORDS * 8) for i in range(24)]   # (about 15000 characters)
    first = d.save(paper(*start, para("The end.")))
    later = d.save(paper(*start, para("Another end."), para("And more.")))
    assert first != later
    assert d.picture(first).tobytes() == d.picture(later).tobytes() and len(kept()) == 1, "changed only far below page 1"
    edited = d.save(paper(para("A new beginning."), *start))
    assert d.picture(edited).tobytes() != d.picture(first).tobytes() and len(kept()) == 2


def test_only_what_the_first_page_needs_goes_into_it(home):
    from prose import historythumbs
    cite = {"t": "Cite", "c": [[{"citationId": "a2020", "citationPrefix": [], "citationSuffix": [], "citationMode": {"t": "NormalCitation"},
                                 "citationNoteNum": 1, "citationHash": 0}], [{"t": "Str", "c": "(a)"}]]}
    refs = [{"id": "a2020", "title": "A"}, {"id": "b2021", "title": "B"}]
    far = {"t": "Para", "c": [{"t": "Image", "c": [["", [], []], [], ["assets/far.pdf", ""]]}]}
    near = {"t": "Para", "c": [{"t": "Image", "c": [["", [], []], [], ["assets/near.png", ""]]}, cite]}
    pd = {"meta": {}, "blocks": [near, {"t": "Div", "c": [["", ["chapter"], []], [para(WORDS * 80) for _ in range(9)]]}, far]}
    got = historythumbs.page_one(pd, {"journal": "nature", "id": "x", "submission": False, "font": None, "words": 3}, refs)
    assert got["figures"] == ["near.png"] and [r["id"] for r in got["references"]] == ["a2020"]
    assert got["settings"] == {"journal": "nature", "submission": False, "cites": True}, "not the document's id"
    assert len(got["pandoc"]["blocks"]) == 2 and len(got["pandoc"]["blocks"][1]["c"][1]) == 2, "a chapter is cut too"
    assert len(pd["blocks"][1]["c"][1]) == 9, "the checkpoint's own text left as it was"


def test_left_out_text_and_other_versions_are_not_on_it(home):
    from prose import historythumbs
    names = json.dumps(["Thesis"])
    text = {"t": "Para", "c": [{"t": "Str", "c": "Printed."}, {"t": "Space"}, span("version", "Thesisonly.", versions=names),
                               {"t": "Space"}, span("leftout", "Leftout.")]}
    block = {"t": "Div", "c": [["", ["version"], [["versions", names]]], [para("Thesisblock.")]]}

    def source(settings):
        from prose.render import Renderer
        from prose.workspace import Workspace
        ws = Workspace()
        try:
            p = historythumbs.page_one({"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [text, block]}, {"journal": "nature", **settings}, [])
            return Renderer(ws).typst_source(p["pandoc"], p["settings"], p["references"])
        finally:
            ws.close()
    paper_ = source({"versions": {"list": [], "shown": "Paper"}})
    assert "Printed." in paper_ and "Thesis" not in paper_ and "Leftout" not in paper_
    thesis = source({"versions": {"list": [], "shown": "Thesis"}})
    assert "Thesisonly." in thesis and "Thesisblock." in thesis and "Leftout" not in thesis
    every = source({"versions": {"list": [], "shown": "Paper"}, "sentVersion": None})
    assert "Thesisonly." in every, "sent with all the versions in it"


def test_a_figure_is_read_from_history(home):
    d = Doc(home)
    png = home / "red.png"
    Image.new("RGB", (600, 400), (220, 30, 30)).save(png, dpi=(300, 300))
    name = d.api.workspace(d.ws).add_figure(str(png))["asset"]
    fig = {"t": "Figure", "c": [["fig-a", [], []], [None, [{"t": "Plain", "c": [{"t": "Str", "c": "Legend."}]}]],
                                [{"t": "Plain", "c": [{"t": "Image", "c": [["", [], [["width", "50mm"]]], [], [f"assets/{name}", ""]]}]}]]}
    cid = d.save(paper(para("Text."), fig, assets=[name]))
    os.remove(d.api.workspace(d.ws).asset_path(name))   # (the working copy's gone: History has its own)
    im = d.picture(cid)
    red = sum(n for n, (r, g, b) in im.getcolors(100000) if r > 180 and g < 90 and b < 90)
    assert red > 100, "the figure is on the page"


def test_what_cannot_be_typeset_leaves_the_row_without_a_picture(home, monkeypatch):
    from prose import historythumbs
    d = Doc(home)
    assert d.api.history_thumbnail(None, "x") is None and d.api.history_thumbnail("no-such-document", "x") is None
    cid = d.save(paper(para("Text.")))
    assert d.api.history_thumbnail(d.uid, "20200101-000000-000") is None and d.api.history_thumbnail("../x", cid) is None
    notes = []
    monkeypatch.setattr(d.api.history_service, "note", notes.append)

    def broken(*a):
        raise RuntimeError("no Typst here")
    with monkeypatch.context() as m:
        m.setattr(historythumbs, "draw", broken)
        assert d.api.history_thumbnail(d.uid, cid) is None
    # (History's own upkeep, in the background, may have a line in the log too)
    said = [n for n in notes if "picture" in n]
    assert kept() == [] and len(said) == 1 and "RuntimeError" in said[0] and "Text." not in said[0]
    assert d.picture(cid) is not None, "asked again later, it's drawn"
    d.api._history_quitting = True
    assert d.api.history_thumbnail(d.uid, cid) is None, "none begun as prose quits"


def test_the_pictures_kept_are_trimmed_the_least_used_first(home):
    from prose import historythumbs
    folder = historythumbs.folder()
    os.makedirs(folder)
    for i in range(35):
        with open(os.path.join(folder, f"{i:02d}.png"), "wb") as fh:
            fh.write(b"0" * 1_000_000)
        os.utime(os.path.join(folder, f"{i:02d}.png"), (1000 + i, 1000 + i))
    assert api_().history_service.pictures.trim() == 15
    assert kept() == [f"{i:02d}.png" for i in range(15, 35)]


def test_a_deleted_checkpoints_picture_goes_at_once(home):
    d = Doc(home)
    a, b = d.save(paper(para("One."))), d.save(paper(para("Two.")))
    last = d.save(paper(para("Three.")))
    assert all(d.picture(c) for c in (a, b, last)) and len(kept()) == 3
    d.api.history("delete", {"doc": d.uid, "ids": [a]})
    assert len(kept()) == 2, "it shows a page of the paper: gone with its checkpoint"
    d.api.history("delete", {"doc": d.uid, "ids": [b]})
    assert len(kept()) == 1 and d.picture(last) is not None


def test_a_picture_another_checkpoint_shares_stays_until_the_last_goes(home):
    d = Doc(home)
    start = [para(f"{i} " + WORDS * 8) for i in range(24)]
    a, b = d.save(paper(*start, para("The end."))), d.save(paper(*start, para("Another end.")))
    d.save(paper(para("A new beginning.")))
    assert d.picture(a) and d.picture(b) and len(kept()) == 1
    d.api.history("delete", {"doc": d.uid, "ids": [a]})
    assert len(kept()) == 1, "the second checkpoint's page 1 is the same"
    d.api.history("delete", {"doc": d.uid, "ids": [b]})
    assert kept() == []


def test_clean_up_now_takes_the_pictures_of_what_it_removes(home):
    d = Doc(home)
    ids = [d.save(paper(para(f"Draft {i}."))) for i in range(4)]
    assert all(d.picture(c) for c in ids) and len(kept()) == 4
    d.api.history("set_settings", {"changes": {"keep_all_hours": 0, "hourly_days": 0, "daily_days": 0, "weekly_days": 0, "after": "delete"}})
    d.api.history("clean_up", {})
    left = [e["id"] for e in d.api.history("list", {"doc": d.uid})["entries"]]
    assert len(left) < 4 and len(kept()) == len(left)


def test_pictures_turned_off_none_drawn_or_kept(home, monkeypatch):
    from prose import historythumbs
    d = Doc(home)
    cid = d.save(paper(para("Text.")))
    assert d.api.history("settings", {})["rules"]["pictures"] is True, "on unless turned off"
    assert d.picture(cid) is not None and len(kept()) == 1
    d.api.history("set_settings", {"changes": {"pictures": False}})
    assert kept() == [], "those there are removed"
    with monkeypatch.context() as m:
        m.setattr(historythumbs, "draw", lambda *a: pytest.fail("drawn"))
        assert d.picture(cid) is None
    assert d.api.history("list", {"doc": d.uid})["pictures"] is False
    d.api.history("set_settings", {"changes": {"pictures": True}})
    assert d.picture(cid) is not None and len(kept()) == 1


def test_a_checkpoint_deleted_while_its_picture_is_drawn_leaves_none(home, monkeypatch):
    from prose import historythumbs
    d = Doc(home)
    cid = d.save(paper(para("One.")))
    d.save(paper(para("Two.")))
    real = historythumbs.draw

    def slow(*a):
        d.api.history("delete", {"doc": d.uid, "ids": [cid]})
        return real(*a)
    monkeypatch.setattr(historythumbs, "draw", slow)
    assert d.picture(cid) is None and kept() == []


def test_pictures_an_earlier_prose_left_go_when_it_starts(home):
    from prose import historythumbs
    d = Doc(home)
    cid = d.save(paper(para("Text.")))
    os.makedirs(historythumbs.folder(), exist_ok=True)
    with open(os.path.join(historythumbs.folder(), "0" * 40 + ".png"), "wb") as fh:
        fh.write(b"old")
    d.api.history_start(existing=False).join(60)
    assert kept() == []
    assert d.picture(cid) is not None and len(kept()) == 1
