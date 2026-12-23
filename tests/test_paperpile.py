"""Paperpile's citations in a Word file from Google Docs: read as names and years, found in the
library, made into citations (choosing between papers with the same names and year), and the rest
of the import tidied (comment replies into their threads, empty headings out)."""
import os

import pytest


@pytest.fixture()
def api(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.app.api
    import prose.constants
    import prose.recovery
    import prose.versions
    import prose.workspace
    for m in (prose.constants, prose.workspace, prose.recovery, prose.versions, prose.app.api):
        importlib.reload(m)
    a = prose.app.api.Api()
    yield a
    for w in list(a.workspaces.values()):
        w.close()


def test_labels():
    from prose.paperpile import parse_label, plain_label, split_labels
    assert split_labels("(Lindqvist et al. 2015; Okafor et al. 2020)") == ["Lindqvist et al. 2015", "Okafor et al. 2020"]
    assert parse_label("Lindqvist et al. 2015") == {"names": ["Lindqvist"], "et_al": True, "year": "2015", "letter": ""}
    assert parse_label("Marsh and Ibarra 1984")["names"] == ["Marsh", "Ibarra"]
    assert parse_label("Darwin, 1859") == {"names": ["Darwin"], "et_al": False, "year": "1859", "letter": ""}
    assert parse_label("Smith et al. 2020b")["letter"] == "b"
    assert parse_label("Sunflower Leaf Area Approved for USDA...") == {"title": "Sunflower Leaf Area Approved for USDA"}
    assert not plain_label("e.g. Smith 2020") and plain_label("Holm-Sandvik et al. 2017")


def cites(pd):
    out = []

    def walk(x):
        if isinstance(x, dict):
            if x.get("t") == "Cite":
                out.append([c["citationId"] for c in x["c"][0]])
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
    walk(pd["blocks"])
    return out


def test_import_from_google_docs(api):
    from prose.paperpile import stringify
    files = api.selftest_paperpile_docx()
    api.prefs_set({"bib_files": [files["bib"]]})
    res = api.import_word(files["docx"])
    # Tidied: the reply is in its thread, the empty heading is gone
    assert res["tidied"] == {"emptyHeadings": 1, "replies": 1}
    thread = res["review"]["comments"]["0"]
    assert [(e["author"], e["text"]) for e in thread["thread"]] == [("Ada", "Cite more here"), ("Ben", "Agreed, adding two")]
    # Paperpile: the citation whose papers are all found became one; the two Lindqvist et al. 2015
    # papers wait for a choice; Darwin isn't in the library
    r = res["paperpile"]
    assert (r["links"], r["converted"], r["library"]) == (4, 1, 5)
    assert cites(res["pandoc"]) == [["brandt2019", "marsh1984"]]
    assert [g["label"] for g in r["ambiguous"]] == ["Lindqvist et al. 2015"]
    assert [c["code"] for c in r["ambiguous"][0]["codes"]] == ["DocA/AAAA", "DocA/BBBB"]
    assert r["ambiguous"][0]["codes"][0]["context"].endswith("Leaf area spreads (Lindqvist et al. 2015)")
    assert [m["label"] for m in r["missing"]] == ["Darwin, 1859"]
    assert sorted(x["id"] for x in res["references"]) == ["brandt2019", "marsh1984", "okafor2020"]
    # The old reference list's entry for Brandt went (prose makes the list); the heading stays
    text = " ".join(stringify(b.get("c")) for b in res["pandoc"]["blocks"])
    assert "Growing sunflowers. Tree Journal" not in text and "References" in text
    # The choice: the first is the orchard paper, the second the seedlots one
    again = api.paperpile_link(res["pandoc"], {"DocA/AAAA": "lindqvistA", "DocA/BBBB": "lindqvistB"})
    assert again["paperpile"]["converted"] == 2 and again["paperpile"]["ambiguous"] == []
    assert cites(again["pandoc"]) == [["lindqvistA"], ["lindqvistA", "lindqvistB", "okafor2020"], ["brandt2019", "marsh1984"]]
    assert sorted(x["id"] for x in again["references"]) == ["lindqvistA", "lindqvistB", "okafor2020"]
    # Darwin stays as the linked text it was
    assert "(Darwin, 1859)" in " ".join(stringify(b.get("c")) for b in again["pandoc"]["blocks"])


def test_no_library_yet(api):
    files = api.selftest_paperpile_docx()
    res = api.import_word(files["docx"])
    r = res["paperpile"]
    assert (r["links"], r["converted"], r["library"]) == (4, 0, 0)
    assert cites(res["pandoc"]) == []


def test_numbered_labels():
    from prose.paperpile import numbered_label
    assert all(numbered_label(s) for s in ("2", "1,5,6", "12–14", "13,15–18", "[3]", "(4)"))
    assert not any(numbered_label(s) for s in ("Smith 2020", "(Lindqvist et al. 2015)", "Sunflower Leaf Area"))


def _numbered_doc():
    """A Google Doc in Nature's style, as pandoc reads it: superscript numbers linked to Paperpile,
    and the reference list, each entry linked to its paper. (1) Lindqvist A; (1–3) Lindqvist A,
    Lindqvist B, Halvorsen; (3,4) Halvorsen and Darwin, who isn't in the library."""
    def s(text):
        out = []
        for i, w in enumerate(text.split(" ")):
            out += ([{"t": "Space"}] if i else []) + [{"t": "Str", "c": w}]
        return out

    def cite(codes, num):
        return {"t": "Link", "c": [["", [], []], [{"t": "Superscript", "c": [{"t": "Str", "c": num}]}],
                                   [f"https://paperpile.com/c/DocN/{codes}", ""]]}

    def entry(code, text):
        return {"t": "Para", "c": [{"t": "Link", "c": [["", [], []], s(text), [f"http://paperpile.com/b/DocN/{code}", ""]]}]}
    return {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [
        {"t": "Para", "c": s("Since 2011, leaf area spreads") + [cite("AAAA", "1")] + s(" through orchards")
         + [cite("AAAA+BBBB+CCCC", "1–3")] + [{"t": "Str", "c": "."}]},
        {"t": "Para", "c": s("Leaves curl in the shade") + [cite("CCCC+DDDD", "3,4")] + [{"t": "Str", "c": "."}]},
        {"t": "Header", "c": [1, ["references", [], []], s("References")]},
        entry("AAAA", "1. Lindqvist, R. et al. Leaf area in sunflower orchards. Plant Dis. 99, 1–2 (2015)."),
        entry("BBBB", "2. Lindqvist, R. et al. Light quality and sunflower seedlings. Phytopathology 105, 3–4 (2015)."),
        entry("CCCC", "3. Halvorsen, M. et al. Shade-specific leaf curl in plants. Genome Biol. 12, 88 (2024)."),
        entry("DDDD", "4. Darwin, C. On the Origin of Species. (Murray, 1859)."),
    ]}


def test_numbered_citations(api, tmp_path):
    """Numbered citations say nothing about the paper: each is found by its entry in the old
    reference list (by title; the published paper over its preprint when the entry names the
    journal). An entry a citation left as text still needs stays, so it links later."""
    from prose.paperpile import find, resolve, stringify
    lib = ("@article{lindqvistA, author={Lindqvist, R. and Other, B. and Third, C.}, title={Leaf area in sunflower orchards}, journal={Plant Dis.}, year={2015}}\n"
           "@article{lindqvistB, author={Lindqvist, R. and Fourth, D. and Fifth, E.}, title={Light quality and sunflower seedlings}, journal={Phytopathology}, year={2015}}\n"
           "@article{halvorsenPre, author={Halvorsen, M. and Other, B. and Third, C.}, title={Shade-specific leaf curl in plants}, journal={bioRxiv}, year={2024}}\n"
           "@article{halvorsenPub, author={Halvorsen, M. and Other, B. and Third, C.}, title={Shade-specific leaf curl in plants}, journal={Genome Biol.}, year={2024}}\n")
    bib = tmp_path / "library.bib"
    bib.write_text(lib)
    api.prefs_set({"bib_files": [str(bib)]})
    pd = _numbered_doc()
    found = find(pd)
    # The sentence up to each citation (not up to the "1" in "2011")
    assert found[0]["context"].endswith("leaf area spreads1")
    res = api.paperpile_link(pd)
    r = res["paperpile"]
    assert (r["links"], r["converted"], r["found"]) == (3, 2, 3) and r["ambiguous"] == []
    assert cites(res["pandoc"]) == [["lindqvistA"], ["lindqvistA", "lindqvistB", "halvorsenPub"]]
    assert [m["label"] for m in r["missing"]] == ["Darwin, C. On the Origin of Species. (Murray, 1859)."]
    assert r["missing"][0]["context"].endswith("in the shade3,4")
    # Lindqvist's entries went; Halvorsen's stays beside Darwin's, for the citation still as text
    text = " ".join(stringify(b.get("c")) for b in res["pandoc"]["blocks"])
    assert "Leaf area in sunflower orchards. Plant Dis." not in text and "Light quality and sunflower seedlings." not in text
    assert "Halvorsen, M. et al." in text and "Darwin, C." in text
    # Darwin added to the library: Link Paperpile Citations finds both by their entries now
    bib2 = tmp_path / "library2.bib"
    bib2.write_text(lib + "@book{darwin1859, author={Darwin, C.}, title={On the Origin of Species}, publisher={Murray}, year={1859}}\n")
    api.prefs_set({"bib_files": [str(bib2)]})
    again = api.paperpile_link(res["pandoc"])
    assert again["paperpile"]["converted"] == 1 and again["paperpile"]["missing"] == []
    assert cites(again["pandoc"])[-1] == ["halvorsenPub", "darwin1859"]
    text = " ".join(stringify(b.get("c")) for b in again["pandoc"]["blocks"])
    assert "Halvorsen, M." not in text and "Darwin, C." not in text


def test_numbered_without_a_reference_list():
    from prose.paperpile import find, resolve
    pd = _numbered_doc()
    pd["blocks"] = pd["blocks"][:2]
    _, r = resolve(find(pd), [])
    assert {m["label"] for m in r["missing"]} == {"(a numbered citation the document's reference list doesn't have)"}


def test_a_genome_research_paper_is_no_preprint():
    """14 Dec: the rule archive uses (labapp preprintrule), not a word in the journal's name."""
    from prose import paperpile
    assert paperpile.is_preprint({"container-title": "bioRxiv", "DOI": "10.1101/2023.01.01.000001"})
    assert not paperpile.is_preprint({"type": "article-journal", "container-title": "Genome Research", "DOI": "10.1101/gr.000002.116"})
    assert not paperpile.is_preprint({"type": "article-journal", "container-title": "Genome Biol.", "volume": "25", "page": "194"})


def test_an_entry_is_matched_by_a_doi_in_any_case_but_never_by_a_lookalike():
    """A reference-list entry's DOI finds the library's paper in any case; a DOI written with a character
    outside ASCII that looks like a letter (the Kelvin sign) is never taken for it (labapp ids.ascii_lower)."""
    from prose.paperpile import from_entry
    items = [{"id": "Quill2021", "DOI": "10.5555/QUILL.2021.1", "title": "Branching in an imaginary orchard"}]
    assert from_entry("Quill, A. Branching. J. 1, 1 (2021). doi:10.5555/quill.2021.1", items) == items
    assert from_entry("Quill, A. Something else. J. 1, 1 (2021). doi:10.5555/QUI\u212aL.2021.1", items) == []

