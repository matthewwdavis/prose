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
    assert exporting.word_part_of(path) is None
    exporting.word_stamp(path, "doc123/second", "supplement")
    assert (exporting.word_stamp_of(path), exporting.word_part_of(path)) == ("doc123/second", "supplement"), "the Supplementary Information's own file"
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


def test_a_paragraph_of_the_abstract_inserted_or_deleted_whole(home):
    """Combine brings a co-author's new paragraph of the abstract in as a whole one, tracked: in Word a
    tracked change; on the pages and in LaTeX as if accepted, as in the text."""
    import re
    import zipfile

    from prose import pandoc_io
    para = lambda x: {"t": "Para", "c": [{"t": "Str", "c": x}]}   # noqa: E731
    div = lambda kind, b: {"t": "Div", "c": [["", [kind], [["author", "Nora"], ["date", "2026-12-22T10:00:00Z"], ["sid", "1"]]], [b]]}   # noqa: E731
    doc = lambda: {"pandoc-api-version": [1, 23, 1], "blocks": [para("Text.")], "meta": {   # noqa: E731
        "title": {"t": "MetaInlines", "c": [{"t": "Str", "c": "T"}]},
        "abstract": {"t": "MetaBlocks", "c": [para("Stays."), div("insertion", para("Comesin.")), div("deletion", para("Goesout."))]}}}
    out = str(home / "abstract.docx")
    pandoc_io.json_to_docx(doc(), out, "nature")
    with zipfile.ZipFile(out) as z:
        x = z.read("word/document.xml").decode()
    assert re.search(r'<w:ins [^>]*w:author="Nora".*?Comesin\.', x) and re.search(r'<w:del [^>]*w:author="Nora".*?Goesout\.', x)
    for text in (str(pandoc_io.json_to_typst(doc(), "nature", {})), str(pandoc_io.json_to_latex(doc(), "nature", {}))):
        assert "Comesin" in text and "Goesout" not in text


def test_what_combine_reads(home):
    """Review ▸ Combine's two sides: a prose copy with its settings and every reference (under this
    document's keys), and a Word file with the part it is."""
    from prose import docfile, exporting, pandoc_io
    from prose.app.api import Api
    ref = {"id": "lee", "type": "article-journal", "title": "Roots of trees in orchards", "author": [{"family": "Lee", "given": "A"}],
           "issued": {"date-parts": [[2020]]}, "DOI": "10.1000/roots", "volume": "4"}
    pd = {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [{"t": "Para", "c": [{"t": "Str", "c": "Text."}]}]}
    path = str(home / "copy.pwf")
    docfile.save(path, pandoc_io.json_to_md(pd), {"comments": {}}, [ref], {"id": "x", "journal": "cell"}, str(home), [], pd)
    api = Api()
    ws = api._new_workspace()
    got = api.combine_read(ws.id, path, [{**ref, "id": "mine", "volume": "3"}])
    assert got["settings"]["journal"] == "cell" and got["references"] == []
    assert [(r["id"], r["volume"]) for r in got["allReferences"]] == [("mine", "4")]
    word = str(home / "si.docx")
    pandoc_io.run(["-f", "markdown", "-o", word], "Some text.")
    assert api.combine_read(ws.id, word)["part"] is None
    exporting.word_stamp(word, "x/1", "supplement")
    got = api.combine_read(ws.id, word)
    assert (got["stamp"], got["part"]) == ("x/1", "supplement")
    api.close_document(ws.id)
