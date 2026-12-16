"""Document Info's Short title: the running head is "<first author> et al. <Short title>" (else the
title's first six words; Document Info's whole running head, the old field, replaces both), in the
bioRxiv (house style) template's pages, LaTeX and Word."""
import re
import zipfile

from test_house import KEY, api, starter_with_figure   # noqa: F401 (pytest fixture)

from prose.journals import running_head, short_title


def text(s: str) -> dict:
    """Text as pandoc's metadata has it (words and spaces)."""
    out = []
    for w in s.split():
        out += [{"t": "Space"}, {"t": "Str", "c": w}] if out else [{"t": "Str", "c": w}]
    return {"t": "MetaInlines", "c": out}


def person(given: str, family: str) -> dict:
    return {"t": "MetaMap", "c": {"given": text(given), "family": text(family)}}


TWO = {"t": "MetaList", "c": [person("Malcolm", "Dawes"), person("Dana", "Park")]}
TITLE = text("Seasonal shoot elongation drives leaf curl disease in sunflower orchards")


def test_short_title_follows_the_first_author():
    meta = {"authors": TWO, "title": TITLE, "short-title": text("Shoot elongation in sunflower")}
    assert running_head(meta) == "Dawes et al. Shoot elongation in sunflower"
    # (one author: no "et al."; none: the short title alone)
    assert running_head({**meta, "authors": {"t": "MetaList", "c": [person("Malcolm", "Dawes")]}}) == "Dawes Shoot elongation in sunflower"
    assert running_head({"title": TITLE, "short-title": text("Shoot elongation in sunflower")}) == "Shoot elongation in sunflower"
    # (a MetaString, as a document's YAML can give it, and spaces tidied)
    assert running_head({"authors": TWO, "short-title": {"t": "MetaString", "c": "  Shoot  elongation "}}) == "Dawes et al. Shoot elongation"


def test_without_a_short_title_the_title_s_first_six_words():
    assert running_head({"authors": TWO, "title": TITLE}) == "Dawes et al. Seasonal shoot elongation drives leaf curl…"
    assert running_head({"authors": TWO, "title": TITLE, "short-title": text("")}) == "Dawes et al. Seasonal shoot elongation drives leaf curl…"


def test_the_whole_running_head_still_replaces_everything():
    """Documents from before the Short title keep exactly what they printed."""
    meta = {"authors": TWO, "title": TITLE, "running-head": text("Dawes et al. Leaf area")}
    assert running_head(meta) == "Dawes et al. Leaf area"
    assert running_head({**meta, "short-title": text("Shoot elongation in sunflower")}) == "Dawes et al. Leaf area"


def test_short_title_text_and_journal_limits():
    from prose import journals
    assert short_title({}) == "" and short_title({"short-title": text("Leaf area")}) == "Leaf area"
    # (the journals that ask for a running title: a character limit the Short title is checked against)
    limits = {k: s["running_title"]["chars"] for k, s in journals.STRUCTURE.items() if s and s.get("running_title")}
    assert limits and set(limits.values()) <= {50, 70}


def with_short_title(api) -> dict:
    pd = starter_with_figure(api)
    pd["meta"]["short-title"] = text("Shoot elongation in sunflower")
    return pd


def test_pages(api):
    from prose.render import Renderer
    ws = api.workspace(api.doc_id)
    ws.renderer = Renderer(ws)
    res = ws.renderer.render(with_short_title(api), [], {"journal": KEY}, [])
    assert "error" not in res, res.get("error")
    assert "Dawes et al. Shoot elongation in sunflower" in ws.renderer.last_source
    # (read off the first page's top margin, where the header prints)
    from prose import pdf as _pdf
    w, h = ws.renderer.sizes[0]
    top = 19.05 / 25.4 * 72
    head = _pdf.text_bounded(ws.renderer.pdf, {1: (0, h - top, w, h)})[1]
    assert "Dawes et al. Shoot elongation in sunflower" in " ".join(head.split())


def test_latex_and_word(api, tmp_path):
    from prose import exporting
    pd = with_short_title(api)
    ws = api.workspace(api.doc_id)
    out = tmp_path / "lab.zip"
    result = exporting.export_latex(ws, pd, {"journal": KEY}, [], str(out))
    tex = zipfile.ZipFile(out).read("manuscript/manuscript.tex").decode()
    assert result["pdf"], result["log"][-1500:]
    assert r"\fancyhead[L]{\small Dawes et al. Shoot elongation in sunflower}" in tex
    docx = tmp_path / "lab.docx"
    exporting.export_docx(ws, pd, {"journal": KEY}, [], str(docx))
    w = zipfile.ZipFile(docx)
    headers = " ".join(w.read(n).decode() for n in w.namelist() if re.match(r"word/header\d*\.xml$", n))
    assert "Dawes et al. Shoot elongation in sunflower" in headers and "Short Title" not in headers


def test_a_short_title_with_latex_s_special_characters(api, tmp_path):
    """A short title reaches the journals' classes too (\\title[short]{…}, which none of them prints
    in its running heads): typed & and % don't break the LaTeX."""
    from prose import exporting
    pd = starter_with_figure(api)
    pd["meta"]["short-title"] = text("Mutation & disease: 50% of trees")
    ws = api.workspace(api.doc_id)
    out = tmp_path / "lab.zip"
    result = exporting.export_latex(ws, pd, {"journal": KEY}, [], str(out))
    tex = zipfile.ZipFile(out).read("manuscript/manuscript.tex").decode()
    assert result["pdf"], result["log"][-1500:]
    assert r"Dawes et al. Mutation \& disease: 50\% of trees" in tex


def test_the_starter_says_where_the_short_title_goes(api):
    """bioRxiv's starter document has a line about the Short title, which Check notes until it's deleted."""
    from prose import journals
    from prose.paperpile import stringify
    paras = [stringify(b["c"]).strip() for b in api.journal_starter(KEY)["blocks"] if b["t"] == "Para"]
    line = next(p for p in paras if p.startswith("Short title"))
    assert "Layout ▸ Document Info ▸ Short title" in line and "double-click the running head" in line
    assert line in journals.placeholders()
