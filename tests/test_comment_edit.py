"""Your own comments edited (editor/src/comments.js, commentedit.js): each message's id, when it was
edited, the old text's fingerprint, the prose that typed it and a deleted reply's trace are saved in
review.json as they are, opened again unchanged, and kept by versions; the text (document.md) has
none of it. A Word file has the edited words only: Word has no "edited" mark."""
import json
import os
import re
import sys
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)


@pytest.fixture()
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.constants
    import prose.recovery
    import prose.versions
    import prose.workspace
    for m in (prose.constants, prose.workspace, prose.recovery, prose.versions):
        importlib.reload(m)
    return tmp_path


REVIEW = {"comments": {
    "c1": {"thread": [
        {"id": "m1", "author": "Matthew Davis", "authorId": "u-mine", "date": "2026-11-16T09:00:00Z",
         "text": "Which leaves, exactly?", "edited": "2026-11-16T20:41:00Z", "earlier": ["1x2y3z"]},
        {"id": "m2", "author": "Nora", "date": "2026-11-16T09:30:00Z", "text": "The young ones."}],
        "resolved": False, "removed": [{"id": "m3", "h": "9a8b7c"}]},
}}


def doc(for_word: bool) -> dict:
    if for_word:
        start = [{"t": "Span", "c": [["", ["comment-start"], [["comment-id", "c1"], ["id", str(k)], ["author", m["author"]], ["date", m["date"]]]
                                       + ([["reply-to", "0"]] if k else [])], [{"t": "Str", "c": m["text"]}]]}
                 for k, m in enumerate(REVIEW["comments"]["c1"]["thread"])]
        end = [{"t": "Span", "c": [["", ["comment-end"], [["comment-id", "c1"], ["id", str(k)]]], []]} for k in range(2)]
    else:
        start = [{"t": "Span", "c": [["", ["comment-start"], [["comment-id", "c1"]]], []]}]
        end = [{"t": "Span", "c": [["", ["comment-end"], [["comment-id", "c1"]]], []]}]
    return {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [
        {"t": "Para", "c": [*start, {"t": "Str", "c": "Leaves"}, *end, {"t": "Space"}, {"t": "Str", "c": "grow."}]}]}


def test_edited_messages_saved_and_opened_again(home):
    import importlib

    import prose.app.api
    importlib.reload(prose.app.api)
    from prose import docfile
    from prose.app.api import Api
    api = Api()
    ws_id = api.new_document()["docId"]
    path = str(home / "paper.pwf")
    payload = {"pandoc": doc(False), "review": REVIEW, "references": [], "settings": {"journal": "nature"}, "assets": [], "words": 2}
    res = api.save_document(ws_id, payload, path)
    with zipfile.ZipFile(path) as z:
        md = z.read("document.md").decode()
        review = json.loads(z.read("review.json"))
    assert review == REVIEW
    assert "edited" not in md and "exactly" not in md
    assert docfile.load(path, None)["review"] == REVIEW
    opened = api.open_document(path)
    first = opened["review"]["comments"]["c1"]["thread"][0]
    assert (first["id"], first["text"], first["edited"], first["date"]) == ("m1", "Which leaves, exactly?", "2026-11-16T20:41:00Z", "2026-11-16T09:00:00Z")
    kept = api.history("list", {"doc": res["id"]})["entries"]
    assert kept, "the save kept a checkpoint (History)"
    assert api.history_load(api.new_document()["docId"], res["id"], kept[0]["id"])["review"] == REVIEW


def test_word_export_has_the_edited_words_only(home):
    from prose import exporting, pandoc_io
    d = doc(True)
    links = exporting.word_comment_ids(d)
    out = str(home / "edited.docx")
    pandoc_io.json_to_docx(d, out, "nature")
    exporting.word_comment_threads(out, links)
    with zipfile.ZipFile(out) as z:
        notes = z.read("word/comments.xml").decode()
    texts = [re.sub(r"<[^>]+>", "", m) for m in re.findall(r"<w:comment\b[^>]*>(.*?)</w:comment>", notes, flags=re.S)]
    assert texts[0] == "Which leaves, exactly?"
    assert "edited" not in notes.lower()
    dates = re.findall(r'<w:comment\b[^>]*w:date="([^"]+)"', notes)
    assert dates and dates[0].startswith("2026-11-16T09:00"), "the date it was written on"
