"""Figures that are pages of one PDF of several pages: each exported figure file (the LaTeX package's
figures/figN.pdf, the Submission Package's figure files) holds only the page its figure shows, with only
the pictures that page uses, and looks exactly as it did as a page of the whole PDF."""
import io
import os
import sys
import zipfile

import pikepdf
import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from pikepdf import Array, Dictionary, Name  # noqa: E402

from prose import exporting  # noqa: E402

PAGES, PICTURE = 4, 300_000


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


def many_pages(path, pages=PAGES):
    """A PDF whose pages each show a picture of their own (noise: it doesn't compress) of PICTURE
    bytes and their number in words, all the pictures on one list every page shares, the pages' size
    said once for all of them, each page linking to the last one, and a layer hidden to start with."""
    with pikepdf.new() as pdf:
        pictures = Dictionary()
        for i in range(pages):
            pictures[f"/Im{i}"] = pdf.make_stream(os.urandom(PICTURE), Type=Name.XObject, Subtype=Name.Image, Width=1000,
                                                  Height=PICTURE // 3000, ColorSpace=Name.DeviceRGB, BitsPerComponent=8)
        layer = pdf.make_indirect(Dictionary(Type=Name.OCG, Name=pikepdf.String("Guides")))
        shared = pdf.make_indirect(Dictionary(
            XObject=pictures, Properties=Dictionary(L0=layer),
            Font=Dictionary(F0=Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.Helvetica))))
        for i in range(pages):
            pdf.add_blank_page(page_size=(400, 300))
            page = pdf.pages[i].obj
            page.Resources = shared
            page.Contents = pdf.make_stream(
                b"q 300 0 0 200 %d 50 cm /Im%d Do Q BT /F0 20 Tf 60 20 Td (Trees on page %d) Tj ET\n"
                b"/OC /L0 BDC 1 0 0 rg 0 0 40 300 re f EMC" % (20 + 15 * i, i, i + 1))
        for page in pdf.pages:
            page.obj.Annots = Array([Dictionary(Type=Name.Annot, Subtype=Name.Link, Rect=Array([0, 0, 9, 9]),
                                                Dest=Array([pdf.pages[-1].obj, Name.Fit]))])
            del page.obj["/MediaBox"]
        pdf.Root.Pages.MediaBox = Array([0, 0, 400, 300])
        pdf.Root.OCProperties = Dictionary(OCGs=Array([layer]), D=Dictionary(Order=Array([layer]), OFF=Array([layer])))
        pdf.save(path)


def drawn(src, page=1):
    """A page as a picture (src: a path or the PDF's bytes)."""
    from prose import pdfengine
    return pdfengine.render_pil(src, page, scale=3)


def document(asset, pages, crop=()):
    """A document with a figure for each of these pages of the PDF asset."""
    blocks = [{"t": "Para", "c": [{"t": "Str", "c": "Text."}]}]
    for i, p in enumerate(pages):
        kv = [["page", str(p)], ["width", "141.11mm"], ["height", "105.83mm"], *crop]
        img = {"t": "Image", "c": [["", [], kv], [{"t": "Str", "c": "Trees"}], [f"assets/{asset}", ""]]}
        blocks.append({"t": "Figure", "c": [[f"fig-{i}", [], []], [None, [{"t": "Plain", "c": [{"t": "Str", "c": "Trees"}]}]],
                                            [{"t": "Plain", "c": [img]}]]})
    return {"pandoc-api-version": [1, 23, 1], "meta": {"title": {"t": "MetaInlines", "c": [{"t": "Str", "c": "Trees"}]}}, "blocks": blocks}


def test_a_page_of_its_own(tmp_path):
    """The page looks the same, its words still words; the other pages' pictures and its links stay
    behind; the layer hidden in the whole PDF is hidden in it; the same file each time."""
    whole, one, again = (str(tmp_path / n) for n in ("whole.pdf", "one.pdf", "again.pdf"))
    many_pages(whole)
    for p in range(1, PAGES + 1):
        assert exporting.one_page_pdf(whole, p, one)
        assert PICTURE < os.path.getsize(one) < PICTURE * 1.1
        from prose import pdfengine
        assert pdfengine.sizes(one) == [pdfengine.page_size(whole, p)]
        assert drawn(one).tobytes() == drawn(whole, p).tobytes()
        assert drawn(one).getpixel((10, 10)) == (255, 255, 255), "the hidden layer isn't drawn"
        assert f"page {p}" in pdfengine.text_bounded(one, {1: (0, 0, 400, 300)})[1]
    with pikepdf.open(one) as pdf:
        assert "/Annots" not in pdf.pages[0].obj and len(pdf.Root.OCProperties.OCGs) == 1
    assert exporting.one_page_pdf(whole, PAGES, again)
    with open(one, "rb") as a, open(again, "rb") as b:
        assert a.read() == b.read()
    os.replace(again, whole)   # (nothing of either is still open: Windows would refuse)


def test_a_turned_and_cropped_page(tmp_path):
    """A page's turn and its visible box, said for all the pages at once, go with it."""
    whole, one = str(tmp_path / "whole.pdf"), str(tmp_path / "one.pdf")
    many_pages(str(tmp_path / "plain.pdf"))
    with pikepdf.open(tmp_path / "plain.pdf") as pdf:
        pdf.Root.Pages.Rotate = 90
        pdf.Root.Pages.CropBox = Array([10, 20, 390, 280])
        pdf.save(whole)
    assert exporting.one_page_pdf(whole, 2, one)
    a, b = drawn(one), drawn(whole, 2)
    assert a.size == b.size == (780, 1140) and a.tobytes() == b.tobytes()


def test_a_pdf_used_whole(tmp_path):
    """One page already, no such page, a password, or not a PDF that can be taken apart: no file is made."""
    single, many, broken, locked, out = (str(tmp_path / n) for n in ("single.pdf", "many.pdf", "broken.pdf", "locked.pdf", "out.pdf"))
    many_pages(single, 1)
    many_pages(many)
    with open(broken, "wb") as fh:
        fh.write(b"%PDF-1.5\nnothing more")
    with pikepdf.open(many) as pdf:
        pdf.save(locked, encryption=pikepdf.Encryption(user="secret", owner="secret"))
    for src, page in ((single, 1), (many, PAGES + 1), (many, 0), (broken, 1), (locked, 1)):
        assert exporting.one_page_pdf(src, page, out) is False and not os.path.exists(out)


@pytest.mark.skipif(not __import__("prose.tools", fromlist=["tool"]).tool("tectonic"), reason="Tectonic isn't installed")
@pytest.mark.parametrize("crop", [(), (["crop-top", "5mm"], ["crop-bottom", "10mm"], ["crop-left", "4mm"])])
def test_the_latex_package(ws, tmp_path, monkeypatch, crop):
    """Each figN.pdf is one small page, the package compiles, and its pages are to the pixel those of
    the package with the whole PDF copied for every figure."""
    many_pages(os.path.join(ws.assets, "trees.pdf"))
    doc = document("trees.pdf", [3, 1, 4], crop)
    out = tmp_path / "paper.zip"
    result = exporting.export_latex(ws, doc, {"journal": "nature"}, [], str(out))
    assert result["pdf"], result["log"][-1500:]
    with zipfile.ZipFile(out) as z:
        figures = {n: z.read(n) for n in z.namelist() if "/figures/" in n}
        tex, new = z.read("manuscript/manuscript.tex").decode(), z.read("manuscript/manuscript.pdf")
    assert sorted(figures) == [f"manuscript/figures/fig{n}.pdf" for n in (1, 2, 3)]
    for (name, data), page in zip(sorted(figures.items()), (3, 1, 4)):
        with pikepdf.open(io.BytesIO(data)) as pdf:
            assert len(pdf.pages) == 1, name
        assert len(data) < PICTURE * 1.1, name
        assert drawn(data).tobytes() == drawn(os.path.join(ws.assets, "trees.pdf"), page).tobytes()
    assert tex.count("page=1") == 3 and "page=3" not in tex and "page=4" not in tex
    assert ("trim=4mm 10mm 0 5mm,clip" in tex) == bool(crop)
    monkeypatch.setattr(exporting, "one_page_pdf", lambda *a: False)
    exporting.export_latex(ws, doc, {"journal": "nature"}, [], str(out))
    with zipfile.ZipFile(out) as z:
        old = z.read("manuscript/manuscript.pdf")
        assert "page=4" in z.read("manuscript/manuscript.tex").decode()
    from prose import pdfengine
    assert pdfengine.sizes(new) == pdfengine.sizes(old)
    for p in range(1, pdfengine.page_count(new) + 1):
        assert drawn(new, p).tobytes() == drawn(old, p).tobytes(), f"page {p}"


def test_a_figure_file_of_the_submission_package(ws, tmp_path):
    """A figure as a file of its own: small though the PDF's pages share one list of pictures, and
    nothing is left in the working folder."""
    many_pages(os.path.join(ws.assets, "trees.pdf"))
    before = sorted(os.listdir(ws.dir))
    out = str(tmp_path / "Fig2.pdf")
    exporting.figure_file(ws, "assets/trees.pdf", {"page": "2", "width": "141.11mm", "height": "105.83mm", "crop-top": "5mm"}, "pdf", 600, out)
    assert os.path.getsize(out) < PICTURE * 1.2
    from prose import pdfengine
    assert pdfengine.page_count(out) == 1 and "page 2" in pdfengine.text_bounded(out, {1: (0, 0, 400, 300)})[1]
    assert sorted(os.listdir(ws.dir)) == before
