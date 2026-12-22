"""Figures given a position (right-click ▸ Position on Page: placing.py) in the exports that ask what
to leave out and who they're for (exportchoices.js): For Google Docs, without the figures' pictures,
their legends, or both. A position is dropped where there is nothing to place, or no way to: the same
words and pictures as with none set, and no error, "??" or word of its own left behind."""
import copy
import os
import re
import sys

import pytest

import test_figureless as F
import test_word_google as G
from test_columns import KEY, sample
from test_figureless import ws  # noqa: F401 (the fixture)

# Every kind of place, on the main text's, Extended Data and supplementary figures
PLACES = {
    "ends": {"fig-main01": {"place": "bottom"}, "fig-main02": {"place": "top"}, "fig-ed01": {"place": "bottom"}, "fig-supp01": {"place": "bottom"}},
    "pages": {"fig-main01": {"place": "bottom", "place-page": "1", "place-col": "right"}, "fig-main02": {"place": "top", "place-page": "2"},
              "fig-ed01": {"place": "top", "place-page": "9"}, "fig-supp01": {"place": "top", "place-page": "1"}},
    "here": {"fig-main01": {"pin": "true", "place-col": "left"}, "fig-main02": {"pin": "true"}},
}
CHOICES = [(False, False), (True, False), (False, True), (True, True)]
LEFTOVERS = re.compile(r"\?\?|prose-(?:at|home|put|placed|figure|placing)|place-(?:page|col)")


def placed(doc, places):
    """The document with these places, every one of them given to a figure it has."""
    doc, left = copy.deepcopy(doc), dict(places)

    def walk(x, fid=None):
        if isinstance(x, dict):
            if x.get("t") == "Figure":
                fid = x["c"][0][0]
            if x.get("t") == "Image" and fid in left:
                x["c"][0][2] += [[k, v] for k, v in left.pop(fid).items()]
            for v in x.values():
                walk(v, fid)
        elif isinstance(x, list):
            for v in x:
                walk(v, fid)
    walk(doc["blocks"])
    assert not left, left
    return doc


def words(t):
    # (sorted, as a figure's place moves its legend; not LaTeX's own [tbp], which is the place)
    return sorted(re.findall(r"[A-Za-z]{3,}", re.sub(r"(\\begin\{figure\*?\})\[[^\]]*\]", r"\1", t)))


@pytest.mark.parametrize("choice", CHOICES, ids=["whole", "no pictures", "no legends", "neither"])
@pytest.mark.parametrize("kind", ["pdf", "docx", "latex"])
@pytest.mark.parametrize("key", F.KEYS)
def test_a_place_changes_no_word_whatever_is_left_out(ws, tmp_path, monkeypatch, key, kind, choice):  # noqa: F811
    was = F.document(key)
    monkeypatch.setattr(F, "document", lambda _key: was)
    plain, pics, _ = F.made(ws, tmp_path, key, kind, *choice)
    for name, places in PLACES.items():
        doc = placed(was, places)
        monkeypatch.setattr(F, "document", lambda _key, doc=doc: doc)
        t, now, raw = F.made(ws, tmp_path, key, kind, *choice)
        assert now == pics, name
        assert not LEFTOVERS.search(t), (name, t)
        if kind != "pdf":
            assert not LEFTOVERS.search(raw), name
        assert words(t) == words(plain), (name, t, plain)
        if kind == "pdf" and not choice[0]:
            assert drawn(raw) == drawn_plain(ws, tmp_path, was, key, choice), name


def drawn(pdf):
    """How many pictures the pages show."""
    import pypdfium2 as pdfium
    import pypdfium2.raw as raw
    d = pdfium.PdfDocument(pdf)
    return sum(1 for i in range(len(d)) for o in d[i].get_objects(max_depth=1) if o.type == raw.FPDF_PAGEOBJ_FORM or o.type == raw.FPDF_PAGEOBJ_IMAGE)


def drawn_plain(ws, tmp_path, doc, key, choice):  # noqa: F811
    from prose import exporting
    out = str(tmp_path / "plain.pdf")
    exporting.export_pdf(ws, doc, {"journal": key, "leavePictures": choice[0], "leaveLegends": choice[1]}, [], out)
    with open(out, "rb") as fh:
        return drawn(fh.read())


@pytest.mark.parametrize("places", [{"fig-wide": {"place": "top"}, "fig-narrow": {"place": "bottom", "place-col": "right"}},
                                    {"fig-wide": {"place": "bottom", "place-page": "2"}, "fig-narrow": {"place": "top", "place-page": "3", "place-col": "left"}}])
@pytest.mark.parametrize("key", [KEY, "nature", "pnas"])
def test_for_google_docs_a_place_makes_no_frame(ws, tmp_path, key, places):  # noqa: F811
    plain, z = G.export(ws, tmp_path, key, sample(), "plain.docx"), G.export(ws, tmp_path, key, placed(sample(), places))
    assert not G.hostile(z)
    a, b = G.paragraphs(plain), G.paragraphs(z)
    assert [G.text(p) for p in a] == [G.text(p) for p in b], "each figure in the text where it's typed"
    assert ["<w:drawing" in p for p in a] == ["<w:drawing" in p for p in b]


@pytest.mark.parametrize("key", [KEY, "nature"])
def test_word_itself_floats_every_figure_once_one_has_a_place(ws, tmp_path, key):  # noqa: F811
    """As many frames as with none placed: the others float too, from prose's own pages. Without its
    legends each picture still floats, its label with it."""
    frames = lambda z: sum(1 for p in G.paragraphs(z) if "<w:drawing" in p and "<w:framePr" in p)   # noqa: E731
    doc = placed(sample(), {"fig-narrow": {"place": "bottom"}})
    for extra in ({}, {"leaveLegends": True}):
        plain = G.export(ws, tmp_path, key, sample(), "plain.docx", forGoogle=False, **extra)
        z = G.export(ws, tmp_path, key, doc, "word.docx", forGoogle=False, **extra)
        assert frames(z) == frames(plain) == 2, extra
        at = next(re.search(r"<w:framePr\b[^>]*>", p).group(0) for p in reversed(G.paragraphs(z)) if "<w:drawing" in p)
        assert 'w:yAlign="bottom"' in at, (extra, at)


def test_latex_with_places_compiles_whatever_is_left_out(ws, tmp_path):  # noqa: F811
    from prose import exporting
    from prose.tools import tool
    if not (tool("tectonic") or os.path.exists(os.path.join(os.path.dirname(sys.executable), "tectonic"))):
        pytest.skip("Tectonic isn't installed")
    doc = placed(F.document(KEY), PLACES["pages"])
    for n, (pictures, legends) in enumerate(CHOICES):
        res = exporting.export_latex(ws, doc, {"journal": KEY, "leavePictures": pictures, "leaveLegends": legends}, [], str(tmp_path / f"{n}.zip"))
        assert res["pdf"], (pictures, legends, res["log"][-1500:])
