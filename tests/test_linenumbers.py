"""Line numbers for a Response to Reviewers: where each passage it refers to lands in the
manuscript's line-numbered copy (render.line_numbers): a passage's first and last lines, across a
page, mid-paragraph; and in the copy with the changes shown, where deleted text still takes lines."""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

FILLER = "Irrigated trees lose apical dominance and grow many short shoots in every season of the year " * 3


def para(words):
    out = []
    for w in words.split():
        out += [{"t": "Str", "c": w}, {"t": "Space"}]
    return {"t": "Para", "c": out[:-1]}


def marked(blocks, b, word_start, word_end, ident, nth_end=1):
    c = blocks[b]["c"]
    i = next(i for i, x in enumerate(c) if x.get("c") == word_start)
    j = [k for k, x in enumerate(c) if x.get("c") == word_end][nth_end - 1]
    c.insert(j + 1, {"t": "Span", "c": [["", ["lineref-end"], [["lr-id", ident]]], []]})
    c.insert(i, {"t": "Span", "c": [["", ["lineref-start"], [["lr-id", ident]]], []]})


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


def doc_with(blocks):
    return {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": blocks}


def test_passages_lines(ws):
    from prose import render
    blocks = [para(f"Paragraph {k}. " + FILLER) for k in range(12)]
    marked(blocks, 3, "Paragraph", "year", "lr-b", 3)        # all of paragraph 3
    marked(blocks, 7, "Paragraph", "year", "lr-c", 3)        # paragraph 7, across the page
    marked(blocks, 10, "dominance", "dominance", "lr-d", 2)  # mid-line to mid-line
    got = render.line_numbers(ws, doc_with(blocks), {"journal": "nature"}, [])
    assert got["lr-b"]["from"] == 13 and got["lr-b"]["to"] == 16
    assert (got["lr-c"]["from"], got["lr-c"]["to"], got["lr-c"]["page"]) == (29, 32, 1)
    assert (got["lr-d"]["from"], got["lr-d"]["to"]) == (41, 42)


def test_changes_shown_take_lines(ws):
    from prose import render
    blocks = [para(f"Paragraph {k}. " + FILLER) for k in range(6)]
    # (a deleted paragraph's worth of text before the passage: gone from the clean copy, struck in the other)
    gone = para(FILLER + FILLER)
    blocks.insert(1, {"t": "Para", "c": [{"t": "Span", "c": [["", ["deletion"], [["author", "Nora"]]], gone["c"]]}]})
    marked(blocks, 4, "Paragraph", "year", "lr-x", 3)
    clean = render.line_numbers(ws, doc_with(blocks), {"journal": "nature"}, [])
    shown = doc_with(blocks)
    shown["meta"]["prose-markup"] = {"t": "MetaString", "c": "show"}
    with_changes = render.line_numbers(ws, shown, {"journal": "nature"}, [])
    assert with_changes["lr-x"]["from"] > clean["lr-x"]["from"] + 3, (clean, with_changes)
