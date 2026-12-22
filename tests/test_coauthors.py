"""Co-authors: a Word file stamped with the version it was made from (Review ▸ Combine compares with
it), and comment threads to Word and back. (Google Docs through the Drive API: test_gdocs_send.py.)"""
import os
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)


@pytest.fixture()
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    return tmp_path


def test_word_stamp(tmp_path):
    from prose import exporting, pandoc_io
    path = str(tmp_path / "a.docx")
    pandoc_io.run(["-f", "markdown", "-o", path], "Some text.")
    assert exporting.word_stamp_of(path) is None
    exporting.word_stamp(path, "doc123/20261114-101500-000")
    assert exporting.word_stamp_of(path) == "doc123/20261114-101500-000"
    exporting.word_stamp(path, "doc123/second")
    assert exporting.word_stamp_of(path) == "doc123/second", "stamped again: the new one"
    back = pandoc_io.run(["-f", "docx", "-t", "plain", path], "").decode()
    assert "Some text." in back, "still a Word file pandoc reads"


def test_comment_threads_go_to_word_and_back(home):
    """A thread with replies goes to Word as Word keeps one: each reply a comment of its own on the
    same words, tied to the first (commentsExtended.xml), and a resolved thread marked done; Import
    Word Document brings it back as the same thread, resolved."""
    import zipfile

    from prose import exporting, pandoc_io, paperpile, wordimport
    start = lambda wid, who, when, text, **kv: {"t": "Span", "c": [["", ["comment-start"], [["comment-id", "c9"], ["id", wid], ["author", who], ["date", when],   # noqa: E731
                                                                         *[[k.replace("_", "-"), v] for k, v in kv.items()]]], [{"t": "Str", "c": text}]]}
    end = lambda wid: {"t": "Span", "c": [["", ["comment-end"], [["comment-id", "c9"], ["id", wid]]], []]}   # noqa: E731
    # (as the editor writes a resolved thread of three: pandoc.js's commentMarker)
    para = [start("0", "Ana", "2026-11-01T09:00:00Z", "Which trees?", resolved="true"),
            start("1", "Ben", "2026-11-01T10:00:00Z", "The grafted ones.", reply_to="0", resolved="true"),
            start("2", "Ana", "2026-11-01T11:00:00Z", "Thanks.", reply_to="0", resolved="true"),
            {"t": "Str", "c": "Roots"}, end("2"), end("1"), end("0"), {"t": "Space"}, {"t": "Str", "c": "spread."}]
    doc = {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [{"t": "Para", "c": para}]}
    out = str(home / "threads.docx")
    links = exporting.word_comment_ids(doc)
    assert links == {"0": (None, True), "1": ("0", True), "2": ("0", True)}
    assert all(set(dict(s["c"][0][2])) <= {"id", "author", "date"} for s in para if s["t"] == "Span"), "only what Word's comments have"
    pandoc_io.json_to_docx(doc, out, "nature")
    exporting.word_comment_threads(out, links)
    z = zipfile.ZipFile(out)
    assert "word/commentsExtended.xml" in z.namelist()
    assert "commentsExtended+xml" in z.read("[Content_Types].xml").decode()
    assert "commentsExtended.xml" in z.read("word/_rels/document.xml.rels").decode()
    parents, done = wordimport.comment_parents(out)
    assert parents == {"1": "0", "2": "0"} and done == {"0", "1", "2"}
    # Brought back: one thread, its replies in order, resolved
    pd = pandoc_io.docx_to_json(out, str(home / "media"))
    threads = wordimport.thread_replies(out, pd, paperpile.stringify)
    assert list(threads) == ["0"]
    t = threads["0"]
    assert [(m["author"], m["text"]) for m in t["thread"]] == [("Ana", "Which trees?"), ("Ben", "The grafted ones."), ("Ana", "Thanks.")]
    assert t["resolved"] is True
    # (a thread with no replies, not resolved: nothing added, as Word reads it already)
    plain = {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [{"t": "Para", "c": [start("0", "Ana", "2026-11-01T09:00:00Z", "Hm."), {"t": "Str", "c": "x"}, end("0")]}]}
    out2 = str(home / "plain.docx")
    links2 = exporting.word_comment_ids(plain)
    pandoc_io.json_to_docx(plain, out2, "nature")
    exporting.word_comment_threads(out2, links2)
    assert "word/commentsExtended.xml" not in zipfile.ZipFile(out2).namelist()
    # (prose's own comment ids, which are words, numbered for Word)
    import re
    words = {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [{"t": "Para", "c": [
        {"t": "Span", "c": [["", ["comment-start"], [["comment-id", "cmb5x2k3abc"], ["author", "Ana"]]], [{"t": "Str", "c": "Hm."}]]},
        {"t": "Str", "c": "x"}, {"t": "Span", "c": [["", ["comment-end"], [["comment-id", "cmb5x2k3abc"]]], []]}]}]}
    exporting.word_comment_ids(words)
    out3 = str(home / "words.docx")
    pandoc_io.json_to_docx(words, out3, "nature")
    xml = zipfile.ZipFile(out3).read("word/comments.xml").decode()
    assert re.findall(r'<w:comment w:id="([^"]+)"', xml) == ["0"]
