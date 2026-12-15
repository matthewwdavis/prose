"""A Word picture's description (its alt text) when the figure has none of its own: the legend's
words as they read. A comment on the legend's words put the comment's own text into it (found
2026-12-09), as pandoc's Word writer takes every word under the picture's caption, the comment
marker's too; deleted words and footnotes the same way."""
import json
import os
import re
import zipfile

from prose import pandoc_io

API = [1, 23, 1]


def s(text):
    out = []
    for i, w in enumerate(text.split(" ")):
        if i:
            out.append({"t": "Space"})
        out.append({"t": "Str", "c": w})
    return out


def span(classes, kv, content):
    return {"t": "Span", "c": [["", classes, kv], content]}


def figure(fid, caption, kv=()):
    """A figure as the editor writes one (editor/src/pandoc.js): its legend also the picture's description."""
    img = {"t": "Image", "c": [["", [], [["page", "1"], ["width", "40mm"], *kv]], json.loads(json.dumps(caption)), ["assets/fig.png", ""]]}
    return {"t": "Figure", "c": [[fid, [], []], [None, [{"t": "Plain", "c": caption}]], [{"t": "Plain", "c": [img]}]]}


def picture(tmp_path):
    from PIL import Image
    os.makedirs(tmp_path / "assets", exist_ok=True)
    Image.new("RGB", (40, 20), "grey").save(tmp_path / "assets" / "fig.png")


def descriptions(tmp_path, blocks):
    picture(tmp_path)
    out = tmp_path / "out.docx"
    pandoc_io.json_to_docx({"pandoc-api-version": API, "meta": {}, "blocks": blocks}, str(out), "nature", None, None, cwd=str(tmp_path))
    with zipfile.ZipFile(out) as z:
        xml = z.read("word/document.xml").decode("utf-8")
        comments = z.read("word/comments.xml").decode("utf-8") if "word/comments.xml" in z.namelist() else ""
    return re.findall(r'<wp:docPr[^>]*descr="([^"]*)"', xml), comments


def test_comment_on_legend_not_in_description(tmp_path):
    # (a comment and its reply on "the trees", as the editor writes a thread: commentMarker)
    start = [span(["comment-start"], [["comment-id", "c1"], ["id", "0"], ["author", "Ann"]], s("Reviewer note: say which trees")),
             span(["comment-start"], [["comment-id", "c1"], ["id", "1"], ["author", "Bo"], ["reply-to", "0"]], s("Agreed"))]
    end = [span(["comment-end"], [["comment-id", "c1"], ["id", "0"]], []), span(["comment-end"], [["comment-id", "c1"], ["id", "1"]], [])]
    legend = s("Growth of") + [{"t": "Space"}] + start + s("the trees") + end + [{"t": "Str", "c": "."}]
    got, comments = descriptions(tmp_path, [figure("fig-a", legend)])
    assert got == ["Growth of the trees."], got
    assert "Reviewer note" in comments, "the comment itself is still in the Word file"


def test_deleted_words_and_footnotes_not_in_description(tmp_path):
    legend = (s("Growth of") + [{"t": "Space"}, span(["deletion"], [["author", "Ann"]], s("all")), {"t": "Space"}]
              + [span(["insertion"], [["author", "Ann"]], s("young"))] + [{"t": "Space"}] + s("trees.")
              + [{"t": "Note", "c": [{"t": "Para", "c": s("Measured weekly.")}]}])
    got, _ = descriptions(tmp_path, [figure("fig-a", legend)])
    assert len(got) == 1 and "all" not in got[0] and "Measured" not in got[0] and "young trees." in got[0], got


def test_own_alt_text_kept(tmp_path):
    start = span(["comment-start"], [["comment-id", "c1"], ["id", "0"], ["author", "Ann"]], s("Reviewer note"))
    end = span(["comment-end"], [["comment-id", "c1"], ["id", "0"]], [])
    legend = [start] + s("Growth of the trees.") + [end]
    got, _ = descriptions(tmp_path, [figure("fig-a", legend, [["alt", "Bar chart of height by week."]])])
    assert got == ["Bar chart of height by week."], got
