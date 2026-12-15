"""Comments that keep their place when their words change (editor/src/anchors.js): a moved comment's
note ("was: …") and a detached comment's words and place are saved beside the threads (review.json),
not in the text; in a Word file, a moved comment is on its new words with "(was: …)" at the start of
its first comment, a detached one is a zero-length comment where its words were. Word import reads
such a file back without trouble."""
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


def span(kind, cid, wid, **kv):
    attrs = [["comment-id", cid], ["id", wid], *[[k, v] for k, v in kv.items() if k != "text"]]
    return {"t": "Span", "c": [["", [f"comment-{kind}"], attrs], [{"t": "Str", "c": kv["text"]}] if kv.get("text") else []]}


def words(*ws):
    out = []
    for i, w in enumerate(ws):
        if i:
            out.append({"t": "Space"})
        out.append({"t": "Str", "c": w})
    return out


# The document as the editor writes it (pandoc.js): c1 typed over ("very tall" → "short"), c2 detached
# (its words "Second" deleted) at the start of the second paragraph
def editor_doc(for_word: bool) -> dict:
    if for_word:
        moved = [span("start", "c1", "0", author="Ana", date="2026-11-16T09:00:00Z", text="(was: very tall) Sure?"),
                 {"t": "Str", "c": "short"}, span("end", "c1", "0")]
        detached = [span("start", "c2", "1", author="Ben", date="2026-11-16T09:05:00Z", text="(text deleted: “Second”) Which one?"), span("end", "c2", "1")]
    else:
        moved = [{"t": "Span", "c": [["", ["comment-start"], [["comment-id", "c1"]]], []]}, {"t": "Str", "c": "short"},
                 {"t": "Span", "c": [["", ["comment-end"], [["comment-id", "c1"]]], []]}]
        detached = []   # (a saved document: not in its text)
    return {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [
        {"t": "Para", "c": [*words("The", "trees", "are"), {"t": "Space"}, *moved, {"t": "Space"}, *words("in", "May.")]},
        {"t": "Para", "c": [*detached, *words("paragraph", "here.")]}]}


REVIEW = {"comments": {
    "c1": {"thread": [{"author": "Ana", "date": "2026-11-16T09:00:00Z", "text": "Sure?"}], "resolved": False, "was": "very tall"},
    "c2": {"thread": [{"author": "Ben", "date": "2026-11-16T09:05:00Z", "text": "Which one?"}], "resolved": True,
           "detached": {"text": "Second", "at": {"pos": 31, "before": "", "after": "paragraph here."}}},
}}


def test_saved_beside_the_text_and_opened_again(home):
    """Saved in review.json (the note, the detached comment's words and place, a resolved thread
    still resolved); the text (document.md) has no trace of either; a checkpoint and a recovery copy
    keep them too."""
    import importlib

    import prose.app.api
    importlib.reload(prose.app.api)
    from prose import docfile
    from prose.app.api import Api
    api = Api()
    ws_id = api.new_document()["docId"]
    path = str(home / "paper.pwf")
    payload = {"pandoc": editor_doc(False), "review": REVIEW, "references": [], "settings": {"journal": "nature"}, "assets": [], "words": 7}
    res = api.save_document(ws_id, payload, path)
    with zipfile.ZipFile(path) as z:
        md = z.read("document.md").decode()
        review = json.loads(z.read("review.json"))
    assert review == REVIEW
    assert "very tall" not in md and "Second" not in md and "detached" not in md, "the text stays clean"
    got = docfile.load(path, None)
    assert got["review"] == REVIEW
    opened = api.open_document(path)
    assert opened["review"]["comments"]["c1"]["was"] == "very tall"
    assert opened["review"]["comments"]["c2"]["detached"]["text"] == "Second"
    kept = api.history("list", {"doc": res["id"]})["entries"]
    assert kept, "the save kept a checkpoint (History)"
    assert api.history_load(api.new_document()["docId"], res["id"], kept[0]["id"])["review"] == REVIEW


def test_word_export_moved_and_detached(home):
    """Word: the moved comment on its new words, saying what it was on; the detached one a
    zero-length comment at the start of the paragraph its words were in; resolved threads marked
    done. Word import reads it back (the zero-length comment as a thread, as before)."""
    from prose import exporting, pandoc_io, paperpile, wordimport
    doc = editor_doc(True)
    links = exporting.word_comment_ids(doc)
    out = str(home / "anchors.docx")
    pandoc_io.json_to_docx(doc, out, "nature")
    exporting.word_comment_threads(out, links)
    with zipfile.ZipFile(out) as z:
        body = z.read("word/document.xml").decode()
        notes = z.read("word/comments.xml").decode()
    texts = {cid: re.sub(r"<[^>]+>", "", m) for cid, m in re.findall(r'<w:comment\b[^>]*w:id="(\d+)"[^>]*>(.*?)</w:comment>', notes, flags=re.S)}
    assert texts["0"] == "(was: very tall) Sure?"
    assert texts["1"] == "(text deleted: “Second”) Which one?"
    # (the moved one around "short"; the detached one around nothing)
    moved = re.search(r'<w:commentRangeStart w:id="0"\s*/>(.*?)<w:commentRangeEnd w:id="0"\s*/>', body, flags=re.S)
    assert moved and re.sub(r"<[^>]+>", "", moved.group(1)) == "short"
    empty = re.search(r'<w:commentRangeStart w:id="1"\s*/>(.*?)<w:commentRangeEnd w:id="1"\s*/>', body, flags=re.S)
    assert empty and re.sub(r"<[^>]+>", "", empty.group(1)) == ""
    after = body[empty.end():]
    assert re.sub(r"<[^>]+>", "", after).lstrip().startswith("paragraph here."), "where the words were"
    # Brought back in (Word import, Combine): nothing breaks
    pd = pandoc_io.docx_to_json(out, str(home / "media"))
    threads = wordimport.thread_replies(out, pd, paperpile.stringify)
    assert isinstance(threads, dict)
    flat = json.dumps(pd)
    assert "comment-start" in flat and "(was: very tall) Sure?" in paperpile.stringify(
        [s for b in pd["blocks"] for s in b.get("c", []) if isinstance(s, dict) and s.get("t") == "Span" and "comment-start" in s["c"][0][1]][0]["c"][1])
