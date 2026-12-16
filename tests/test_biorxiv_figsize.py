"""bioRxiv (house style): a figure of any size on a US Letter page's text area (7 x 9.5 in, 0.75 in
margins), up to 180 mm wide (Nature's double column, as preprints are often posted). One wider
than the 177.8 mm text width, or deeper than the 241.3 mm text height, is printed scaled down to fit,
in the pages, the LaTeX package and Word. Panel letters are lower case: legends (a), references
"Fig. 2b". The sizes and labels come from the table mosaic shares (labapp journals, "bioRxiv")."""
import re
import zipfile

import pypdfium2 as pdfium
import typst

from prose import journals, pandoc_io

KEY = "biorxiv_house"
FILL = (60, 120, 200)


def inl(text):
    out = []
    for i, w in enumerate(text.split()):
        out += ([{"t": "Space"}] if i else []) + [{"t": "Str", "c": w}]
    return out


def figure(fid, asset, width, height=100, **crops):
    attrs = [["page", "1"], ["width", f"{width}mm"], ["height", f"{height}mm"]] + [[k.replace("_", "-"), f"{v}mm"] for k, v in crops.items()]
    img = {"t": "Image", "c": [["", [], attrs], [], [f"assets/{asset}", ""]]}
    return {"t": "Figure", "c": [[fid, [], []], [None, [{"t": "Plain", "c": inl(f"Legend of {fid}.")}]], [{"t": "Plain", "c": [img]}]]}


def doc(*blocks):
    return {"pandoc-api-version": [1, 23, 1], "meta": {"title": {"t": "MetaInlines", "c": inl("Sizes")}}, "blocks": list(blocks)}


def picture(folder, name, w, h):
    (folder / "assets").mkdir(exist_ok=True)
    src = folder / f"{name}.typ"
    src.write_text(f"#set page(width: {w}mm, height: {h}mm, margin: 0pt)\n#rect(width: 100%, height: 100%, fill: rgb{FILL})")
    (folder / "assets" / name).write_bytes(typst.compile(str(src), format="pdf"))


def test_biorxiv_takes_any_size_up_to_180_mm_and_its_text_height():
    j = journals.public()[KEY]
    assert j["figure_widths_mm"] == {"one column": 85.7, "full width": 177.8}, "presets: 3.375 in and 7 in"
    assert j["figure_any_width"] is True and j["figure_max_width_mm"] == 180.0 and j["figure_depth_mm"] == 241.3
    assert j["figure_fit_mm"] == [177.8, 241.3], "8.5 x 11 in less 0.75 in margins"
    assert j["mosaic_name"] == "bioRxiv", "relabelled and checked by mosaic's bioRxiv entry"
    # Every other journal keeps its fixed widths, at their true size
    others = [k for k, v in journals.public().items() if k != KEY and (v["figure_any_width"] or v["figure_fit_mm"])]
    assert others == []


def test_biorxiv_panel_letters_are_lower_case():
    j = journals.public()[KEY]
    assert j["figure_refs"]["main"] == ["Fig.", "Figs."] and j["figure_refs"]["start"] == ["Figure", "Figures"]
    assert j["figure_refs"]["panels"]["case"] == "lower" and j["figure_refs"]["panels"]["style"]["one"] == "closed"   # Fig. 2b
    p = j["legends"]["panels"]
    assert (p["open"], p["close"], p["bold"], p["case"]) == ("(", ")", "letter", "lower")   # (a), the letter bold
    assert j["label"] == "Figure", "the legends still begin Figure 1."
    from prose._labapp import journals as table
    labels = next(e for e in table.JOURNALS if e["name"] == "bioRxiv")["labels"]
    assert labels["case"] == "lower" and labels["bold"] and labels["size"] == 8.0 and labels["font"] == "Helvetica"


def test_a_figure_wider_than_the_text_is_scaled_to_fit_it_in_typst_source():
    d = doc(figure("fig-a", "a.pdf", 180, crop_bottom=10), figure("fig-b", "b.pdf", 120), figure("fig-c", "c.pdf", 177.8),
            figure("fig-d", "d.pdf", 100, 260))
    src = pandoc_io.json_to_typst(d, KEY, journals.typst_variables(KEY, False, {}))
    calls = {m.group(1): m.group(0) for m in re.finditer(r'truesize\("assets/(\w)\.pdf"[^)]*\)', src)}
    s = 177.8 / 180
    assert f"width: {180 * s:.3f}mm" in calls["a"] and f"crop-bottom: {10 * s:.3f}mm" in calls["a"]
    assert "width: 120mm" in calls["b"] and "width: 177.8mm" in calls["c"], "at their true size"
    assert f"width: {100 * 241.3 / 260:.3f}mm" in calls["d"], "deeper than the text: scaled to its height"
    # Another journal prints the same figure at its true size
    nature = pandoc_io.json_to_typst(d, "nature", journals.typst_variables("nature", False, {}))
    assert 'truesize("assets/a.pdf", width: 180mm' in nature


def test_a_180_mm_figure_fills_the_text_width_on_the_pages(tmp_path):
    picture(tmp_path, "a.pdf", 180, 90)
    src = pandoc_io.json_to_typst(doc(figure("fig-a", "a.pdf", 180, 90)), KEY, journals.typst_variables(KEY, False, {}))
    (tmp_path / "main.typ").write_text(src, encoding="utf-8")
    pdf = pdfium.PdfDocument(typst.compile(str(tmp_path / "main.typ"), format="pdf"))
    for i in range(len(pdf)):
        im = pdf[i].render(scale=4).to_pil().convert("RGB")
        px = im.load()
        xs = [x for x in range(im.width) for y in range(0, im.height, 25) if all(abs(a - b) <= 8 for a, b in zip(px[x, y], FILL))]
        if xs:
            w_pt = pdf[i].get_size()[0]
            left, right = min(xs) / im.width * w_pt / 72 * 25.4, (max(xs) + 1) / im.width * w_pt / 72 * 25.4
            assert abs(left - 19.05) < 0.3 and abs(right - (215.9 - 19.05)) < 0.3, (left, right)
            return
    raise AssertionError("the figure isn't on the pages")


def test_latex_and_word_scale_it_too(tmp_path):
    d = doc(figure("fig-a", "a.pdf", 180, crop_left=2), figure("fig-b", "b.png", 180))
    tex = pandoc_io.json_to_latex(d, KEY, {})
    assert re.search(r"\\includegraphics\[page=1,scale=0\.99888,trim=2mm ", tex), "a PDF page scaled by LaTeX, its trim as it was"
    assert "width=177.800mm" in tex, "a picture given its width"
    out = tmp_path / "a.docx"
    picture(tmp_path, "a.pdf", 180, 100)
    from PIL import Image
    Image.new("RGB", (100, 50), FILL).save(tmp_path / "assets" / "b.png")
    pandoc_io.json_to_docx(doc(figure("fig-b", "b.png", 180, 90)), str(out), KEY, cwd=str(tmp_path))
    xml = zipfile.ZipFile(out).read("word/document.xml").decode()
    cx = int(re.search(r'<wp:extent cx="(\d+)"', xml).group(1))
    assert abs(cx / 36000 - 177.8) < 0.05, cx / 36000   # (EMU: 36,000 to the millimetre)
