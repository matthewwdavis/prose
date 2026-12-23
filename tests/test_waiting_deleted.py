"""A co-author's inserted words that someone else deleted, waiting under both names (the editor's
trackrecord.js): in a Word file and back, on the pages, and in the LaTeX."""
import re
import zipfile

from prose import pandoc_io

META = {"pandoc-api-version": [1, 23, 1], "meta": {}}
ANN, BEN = [["author", "Ann"], ["date", "2026-12-01T10:00:00Z"], ["sid", "7000000000001"]], [["author", "Ben"], ["date", "2026-12-02T10:00:00Z"], ["sid", "7000000000002"]]


def s(text):
    return {"t": "Str", "c": text}


def marked(tag, kind, kv, content, classes=()):
    return {"t": tag, "c": [["", [kind, *classes], kv], content]}


def doc():
    """The [brown](+Ann)(-Ben) [old](-Ben) leaves; a paragraph and a list's item of hers, deleted whole."""
    words = [s("The"), {"t": "Space"}, marked("Span", "deletion", BEN, [marked("Span", "insertion", ANN, [s("brown")]), s("old")]), {"t": "Space"}, s("leaves.")]

    def block(word, classes=()):
        return marked("Div", "insertion", ANN, [marked("Div", "deletion", BEN, [{"t": "Para", "c": [s(word)]}], classes)], classes)
    return {**META, "blocks": [{"t": "Para", "c": words}, block("Paragraph"), {"t": "BulletList", "c": [[{"t": "Para", "c": [s("First")]}], [block("Second", ["prose-item"])]]}, {"t": "Para", "c": [s("End.")]}]}


def test_word_has_both(tmp_path):
    out = tmp_path / "out.docx"
    pandoc_io.json_to_docx(doc(), str(out), "nature", None, None, cwd=str(tmp_path))
    with zipfile.ZipFile(out) as z:
        xml = z.read("word/document.xml").decode("utf-8")
    ins = re.search(r'<w:ins [^>]*w:author="Ann"[^>]*>((?:(?!</w:ins>).)*brown.*?)</w:ins>', xml, re.S)
    assert ins and re.search(r'<w:del [^>]*w:author="Ben"', ins.group(1)), xml[-3000:]
    assert re.search(r"<w:delText[^>]*>brown</w:delText>", xml)
    assert re.search(r"<w:delText[^>]*>old</w:delText>", xml)
    # (and read again)
    back = str(pandoc_io.docx_to_json(str(out), str(tmp_path / "media")))
    assert "'insertion'" in back and "'deletion'" in back and "brown" in back


def test_pages_and_latex_leave_them_out(tmp_path):
    for text in (pandoc_io.json_to_typst(doc(), "nature", {}), pandoc_io.json_to_latex(doc(), "nature", {}, cwd=str(tmp_path))):
        text = str(text)
        for word in ("brown", "Paragraph", "Second"):
            assert not re.search(rf"\b{word}\b", text.split("End.")[0][-900:]), (word, text[-900:])
        assert "First" in text and "leaves" in text and "End." in text
