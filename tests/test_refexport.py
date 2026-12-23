"""References ▸ Export References (refexport.py): the references a document cites as BibTeX, RIS or
CSL JSON, for reviewers and co-authors to import into their own reference managers (18 Nov
2026). Each file is read back by pandoc, as a reference manager would read it, and has to
give the same references: titles exactly as they were (no "Helianthus Annuus"), names with their
particles, DOIs and PubMed IDs."""
import json
import os
import sys

import pytest

from prose import pandoc_io, refexport

REFS = [
    {"id": "darwin1859", "type": "book", "title": "On the Origin of Species", "author": [{"family": "Darwin", "given": "Charles"}],
     "issued": {"date-parts": [[1859]]}, "publisher": "John Murray", "publisher-place": "London"},
    {"id": "watson1953", "type": "article-journal", "title": "Molecular structure of nucleic acids: a structure for deoxyribose nucleic acid",
     "author": [{"family": "Watson", "given": "J. D."}, {"family": "Crick", "given": "F. H. C."}], "container-title": "Nature",
     "volume": "171", "issue": "4356", "page": "737-738", "issued": {"date-parts": [[1953, 4, 25]]}, "DOI": "10.5555/nature.171737", "PMID": "13000017"},
    {"id": "muller2020", "type": "article-journal", "title": "Gène régulation in <i>Helianthus annuus</i> & 50% of_trees",
     "author": [{"family": "Müller", "given": "Jürgen"}, {"family": "Berg", "given": "Anke", "non-dropping-particle": "van der"},
                {"literal": "Sunflower Genome Consortium"}],
     "container-title": "Plant & Cell", "issued": {"date-parts": [[2020, 3]]}, "page": "1–10", "DOI": "10.1/abc_1",
     "_zotero_key": "ABCD1234"},
    {"id": "smith2024", "type": "article", "title": "Shade responses in a preprint", "author": [{"family": "Smith", "given": "Ann"}],
     "publisher": "bioRxiv", "issued": {"date-parts": [[2024, 11]]}, "DOI": "10.1101/2024.01.01.123"},
    {"id": "lee2019", "type": "chapter", "title": "Grafting", "author": [{"family": "Lee", "given": "Kim"}],
     "editor": [{"family": "Okafor", "given": "Grace"}], "container-title": "Sunflower Production Manual",
     "publisher": "UC ANR", "issued": {"date-parts": [[2019]]}, "page": "45-60"},
]


def by_id(items):
    return {r["id"]: r for r in items}


def test_bibtex_reads_back_the_same_references_titles_as_they_are():
    text = refexport.to_bibtex(REFS)
    back = by_id(pandoc_io.bibtex_to_csljson(text))
    assert set(back) == {r["id"] for r in REFS}
    # (titles exactly: sentence case kept, the species not capitalised)
    assert back["watson1953"]["title"] == REFS[1]["title"]
    assert back["muller2020"]["title"].replace("<i>", "").replace("</i>", "") == "Gène régulation in Helianthus annuus & 50% of_trees"
    assert back["darwin1859"]["title"] == "On the Origin of Species"
    # (names: particles kept, an organisation whole)
    names = back["muller2020"]["author"]
    # (BibTeX has one kind of particle, "von": read back as either of CSL's two)
    assert names[0]["family"] == "Müller" and names[1]["family"] == "Berg"
    assert (names[1].get("non-dropping-particle") or names[1].get("dropping-particle")) == "van der"
    assert names[2].get("literal") == "Sunflower Genome Consortium"
    # (where, when, pages, DOI)
    assert back["watson1953"]["container-title"] == "Nature"
    assert back["watson1953"]["volume"] == "171" and back["watson1953"]["issue"] == "4356"
    assert back["watson1953"]["page"] in ("737–738", "737-738")
    assert back["watson1953"]["DOI"] == "10.5555/nature.171737"
    assert back["muller2020"]["DOI"] == "10.1/abc_1"
    assert back["muller2020"]["container-title"] == "Plant & Cell"
    assert back["muller2020"]["issued"]["date-parts"][0][:2] == [2020, 3]
    assert back["lee2019"]["container-title"] == "Sunflower Production Manual"
    assert back["lee2019"]["editor"][0]["family"] == "Okafor"
    # (a preprint: its server as where it's published)
    assert back["smith2024"]["container-title"] == "bioRxiv"


def test_bibtex_keeps_pubmed_ids_and_leaves_out_proses_own_notes():
    text = refexport.to_bibtex(REFS)
    assert "pmid = {13000017}" in text
    assert "ABCD1234" not in text and "_zotero_key" not in text
    assert "title = {{Molecular structure" in text   # (double braces: no manager or style changes its case)
    assert "pages = {737--738}" in text


def test_ris_reads_back_the_same_references():
    text = refexport.to_ris(REFS)
    assert text.count("TY  - ") == len(REFS) and text.count("ER  - ") == len(REFS)
    assert all(line.endswith("\r") or not line for line in text.split("\n"))   # (CR LF, as RIS has it)
    back = by_id(json.loads(pandoc_io.run(["-f", "ris", "-t", "csljson"], text) or b"[]"))
    assert set(back) == {r["id"] for r in REFS}
    assert back["watson1953"]["title"] == REFS[1]["title"]
    assert back["muller2020"]["title"] == "Gène régulation in Helianthus annuus & 50% of_trees"
    assert [a.get("family") for a in back["watson1953"]["author"]] == ["Watson", "Crick"]
    assert back["watson1953"]["DOI"] == "10.5555/nature.171737"
    assert back["watson1953"]["container-title"] == "Nature"
    assert back["watson1953"]["page"] in ("737–738", "737-738")
    assert back["smith2024"]["container-title"] == "bioRxiv"
    assert "AN  - 13000017" in text
    assert "DA  - 1953/04/25/" in text and "DA  - 2020/03//" in text
    assert "ABCD1234" not in text


def test_csl_json_is_the_references_as_kept_without_proses_notes():
    back = json.loads(refexport.to_csljson(REFS))
    assert back == refexport.clean(REFS)
    assert all(not k.startswith("_") for r in back for k in r)
    assert back[2]["title"] == REFS[2]["title"]


def test_write_puts_the_file_where_asked_whole(tmp_path):
    for fmt in refexport.FORMATS:
        path = tmp_path / f"refs.{fmt}"
        assert refexport.write(REFS, fmt, str(path)) == len(REFS)
        assert path.read_text(encoding="utf-8").strip()
        assert not (tmp_path / f"refs.{fmt}.tmp").exists()


def test_nothing_odd_breaks_it():
    odd = [{"id": "x y,{z}", "type": "unknown-type", "title": "", "author": [{}]}, "not a reference", None,
           {"id": "", "type": "thesis", "genre": "MSc thesis", "title": "T", "publisher": "Example University", "issued": {"literal": "Spring 2021"}}]
    bib = refexport.to_bibtex(odd)
    assert "@misc{xyz," in bib and "@mastersthesis{ref2," in bib and "school = {Example University}" in bib and "year = {2021}" in bib
    assert refexport.to_ris(odd).count("ER  - ") == 2
    assert refexport.to_bibtex([]) == "" and refexport.to_ris([]) == ""


def test_latex_package_bib_keeps_titles_and_genus_case():
    # (pandoc's BibTeX writer wrote "\emph{{Arabidopsis} Thaliana}" and "Mosaic": title case)
    items = [{"id": "Quill2015", "type": "article-journal", "author": [{"family": "Quill", "given": "A."}, {"literal": "others"}],
              "title": "Leaf curl of <i>Arabidopsis thaliana</i> on ‘ABC-1’ rootstock in Ontario", "container-title": "Plant Disease",
              "volume": "77", "page": "1201-1209", "issued": {"date-parts": [[2015]]}, "_verify": {"mark": {}}},
             {"id": "tool", "type": "software", "title": "leafcount", "version": "0.2.0", "author": [{"family": "Ferrow", "given": "B."}, {"literal": "Others"}],
              "URL": "https://github.com/example/leafcount", "issued": {"date-parts": [[2026]]}}]
    bib = refexport.for_latex(items)
    assert r"title = {{Leaf curl of \textit{Arabidopsis thaliana} on ‘ABC-1’ rootstock in Ontario}}" in bib
    assert "author = {Quill, A. and others}" in bib, "a list cut short: BibTeX's own et al."
    assert "author = {Ferrow, B. and others}" in bib, "'Others' in any capitals: the list cut short (review S2)"
    assert "title = {{leafcount}}" in bib and "_verify" not in bib
    assert "pages = {1201--1209}" in bib
    # (RIS: the names, and one note that the list is cut short, as labapp's exchange writes and reads it;
    # never an author called "others")
    ris = refexport.to_ris(items)
    assert "AU  - Quill, A.\r\n" in ris and "AU  - Ferrow, B.\r\n" in ris and "others" not in ris.lower().replace("authors: et al.", "")
    assert ris.count("N1  - Authors: et al. (the list is cut short)") == 2
    from prose._labapp.references import exchange
    back = exchange.from_ris(ris)
    assert back[0]["author"][-1] == {"literal": "others"} and back[1]["author"][-1] == {"literal": "others"}


def test_a_list_cut_short_in_odd_shapes():
    """Second review P5: the word first ("others and Quill") is written last; a list that is only the
    word has no names to give, so BibTeX gets no author (never one called "others"); RIS the same."""
    items = [{"id": "first", "type": "article-journal", "title": "T", "author": [{"literal": "others"}, {"family": "Quill", "given": "A."}],
              "issued": {"date-parts": [[2019]]}},
             {"id": "only", "type": "article-journal", "title": "U", "author": [{"literal": "et al."}], "issued": {"date-parts": [[2019]]}}]
    for bib in (refexport.to_bibtex(items), refexport.for_latex(items)):
        entries = bib.split("@")[1:]
        assert "author = {Quill, A. and others}" in entries[0]
        assert "author" not in entries[1] and "others" not in entries[1]
    ris = refexport.to_ris(items).split("ER  - ")
    assert "AU  - Quill, A.\r" in ris[0] and "AU  - " not in ris[1] and "others" not in ris[1].lower().replace("authors: et al.", "")


# Article numbers and page ranges in every export (review M2, S1) ----------------------------------------

PAGES = [{"id": "Maple2016", "type": "article-journal", "title": "Leaf curl isolates of alder", "author": [{"family": "Maple", "given": "M."}],
          "container-title": "Imaginary Microbiology", "volume": "7", "page": "e00321-16", "article-number": "e00321-16", "issued": {"date-parts": [[2016]]}},
         {"id": "Maple2017", "type": "article-journal", "title": "More isolates", "author": [{"family": "Maple", "given": "M."}],
          "container-title": "Imaginary Microbiology", "volume": "8", "page": "e00654-17", "issued": {"date-parts": [[2017]]}},
         {"id": "Rowan2016", "type": "article-journal", "title": "Counting by hand", "author": [{"family": "Rowan", "given": "R."}],
          "container-title": "Current Protocols in Imaginary Botany", "volume": "9", "page": "12.7.1-12.7.20", "issued": {"date-parts": [[2016]]}},
         {"id": "Gum2017", "type": "article-journal", "title": "Doublets", "author": [{"family": "Gum", "given": "G."}],
          "container-title": "Cell Systems", "volume": "5", "page": "201-209.e5", "issued": {"date-parts": [[2017]]}},
         {"id": "Oak2020", "type": "article-journal", "title": "Number only", "author": [{"family": "Oak", "given": "O."}],
          "container-title": "Imaginary Microbiology", "volume": "11", "article-number": "e00987-20", "issued": {"date-parts": [[2020]]}}]


def test_latex_package_bib_writes_an_article_number_as_one_piece():
    """BibTeX's styles turn every "-" in pages into "--" (an en dash), braces or not: an identifier's
    hyphen is written \\symbol{45}, which prints "-"; real ranges, dotted or suffixed, stay ranges."""
    bib = refexport.for_latex(PAGES)
    assert r"pages = {e00321\symbol{45}16}" in bib          # (the article number, in both fields)
    assert r"pages = {e00654\symbol{45}17}" in bib          # (only in the pages: an identifier by its shape)
    assert "pages = {12.7.1--12.7.20}" in bib and "pages = {201--209.e5}" in bib
    assert r"pages = {e00987\symbol{45}20}" in bib          # (only an article number: where the pages go)
    assert "e00321--16" not in bib and "e00321-16" not in bib


def test_export_references_keep_article_numbers_as_stored():
    bib = refexport.to_bibtex(PAGES)
    assert "pages = {e00321-16}" in bib and "pages = {e00654-17}" in bib and "pages = {e00987-20}" in bib
    assert "pages = {12.7.1--12.7.20}" in bib and "pages = {201--209.e5}" in bib
    back = by_id(pandoc_io.bibtex_to_csljson(bib))
    assert back["Maple2016"]["page"] == "e00321-16" and back["Maple2017"]["page"] == "e00654-17"
    ris = refexport.to_ris(PAGES)
    one = ris.split("ER  - ")
    assert "SP  - e00321-16\r" in one[0] and "EP  - " not in one[0]
    assert "SP  - e00654-17\r" in one[1] and "EP  - " not in one[1]
    assert "SP  - 12.7.1\r" in one[2] and "EP  - 12.7.20\r" in one[2]
    assert "SP  - 201\r" in one[3] and "EP  - 209.e5\r" in one[3]
    back = by_id(json.loads(pandoc_io.run(["-f", "ris", "-t", "csljson"], ris) or b"[]"))
    assert back["Maple2016"]["page"] == "e00321-16"
    # (CSL JSON: the records as kept, the article number in its own field)
    js = by_id(json.loads(refexport.to_csljson(PAGES)))
    assert js["Maple2016"]["article-number"] == "e00321-16" and js["Maple2016"]["page"] == "e00321-16"


# The document's choice of journal names in every export (review S8) ---------------------------------

def test_journal_names_reach_bibtex_and_ris():
    from prose import journals
    nature = journals.journal("nature")["csl"]
    items = [{"id": "Hazel2024", "type": "article-journal", "title": "Somatic changes", "author": [{"family": "Hazel", "given": "H."}],
              "container-title": "Proceedings of the National Academy of Sciences", "container-title-short": "Proc Natl Acad Sci USA",
              "volume": "121", "page": "e2400001121", "issued": {"date-parts": [[2024]]}},
             {"id": "Gum2017", "type": "article-journal", "title": "Doublets", "container-title": "Cell Systems", "container-title-short": "cels",
              "volume": "5", "page": "201-209.e5", "issued": {"date-parts": [[2017]]}}]
    for bib in (refexport.for_latex(items, nature, "abbreviated"), refexport.render(items, "bib", nature, "abbreviated")):
        assert "journal = {Proc. Natl Acad. Sci. USA}" in bib and "fjournal = {Proceedings of the National Academy of Sciences}" in bib
        assert "journal = {Cell Syst.}" in bib and "cels" not in bib
    for bib in (refexport.for_latex(items, nature, "full"), refexport.render(items, "bib", nature, "full")):
        assert "journal = {Proceedings of the National Academy of Sciences}" in bib and "shortjournal = {Proc. Natl Acad. Sci. USA}" in bib
        assert "journal = {Cell Systems}" in bib
    ris = refexport.render(items, "ris", nature, "abbreviated")
    assert "T2  - Proceedings of the National Academy of Sciences\r" in ris and "J2  - Proc. Natl Acad. Sci. USA\r" in ris
    assert "J2  - Cell Syst.\r" in ris and "cels" not in ris
    # (CSL JSON: the records as kept; a reference manager forms the names itself)
    assert json.loads(refexport.render(items, "json", nature, "abbreviated"))[1]["container-title-short"] == "cels"


def test_word_and_the_latex_package_print_the_article_number_as_stored(tmp_path, monkeypatch):
    """Review M2 end to end: the Word file (also what Google Docs is sent) and the LaTeX package's
    references.bib, from a document citing an article number with a hyphen, with abbreviated names."""
    import importlib
    import re
    import zipfile
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import prose.constants
    importlib.reload(prose.constants)
    import prose.workspace
    importlib.reload(prose.workspace)
    from prose import exporting
    ws = prose.workspace.Workspace()
    try:
        doc = pandoc_io.md_to_json("See [@Maple2016; @Gum2017].\n")
        settings = {"journal": "nature", "cites": True, "journalNames": "abbreviated"}
        docx = tmp_path / "out.docx"
        exporting.export_docx(ws, doc, settings, PAGES, str(docx))
        with zipfile.ZipFile(docx) as z:
            text = re.sub(r"<[^>]+>", "", z.read("word/document.xml").decode("utf-8"))
        assert "e00321-16" in text and "e00321–16" not in text
        assert "201–209.e5" in text and "Cell Syst." in text
        zp = tmp_path / "pkg.zip"
        exporting.export_latex(ws, doc, settings, PAGES, str(zp), build_pdf=False)
        with zipfile.ZipFile(zp) as z:
            bib = z.read(next(n for n in z.namelist() if n.endswith("references.bib"))).decode("utf-8")
        assert r"pages = {e00321\symbol{45}16}" in bib and "pages = {201--209.e5}" in bib
        assert "journal = {Cell Syst.}" in bib and "fjournal = {Cell Systems}" in bib
    finally:
        ws.close()


# The page rule in both .bib files, RIS and back (second review P4) -----------------------------------

MIXED = [{"id": "Twin2016", "type": "article-journal", "title": "Two pieces", "author": [{"family": "Twin", "given": "T."}],
          "container-title": "Imaginary Microbiology", "volume": "7", "page": "e00321-16, 4-9", "issued": {"date-parts": [[2016]]}},
         {"id": "Pad2016", "type": "article-journal", "title": "Padded", "author": [{"family": "Pad", "given": "P."}],
          "container-title": "Imaginary Journal", "volume": "7", "page": "0123-0130", "issued": {"date-parts": [[2016]]}},
         {"id": "Loc2016", "type": "article-journal", "title": "Locator", "author": [{"family": "Loc", "given": "L."}],
          "container-title": "Imaginary Journal", "volume": "7", "page": "e12-3", "issued": {"date-parts": [[2016]]}},
         {"id": "Label2016", "type": "article-journal", "title": "Labelled", "author": [{"family": "Label", "given": "L."}],
          "container-title": "Imaginary Journal", "volume": "7", "page": "pp. 12-19", "issued": {"date-parts": [[2016]]}}]


def test_both_bib_files_and_ris_read_the_one_page_rule():
    """Each piece by itself (an identifier beside a range keeps the range's "--"); a zero-padded pair
    a range; an e-locator one piece; a label left off. The LaTeX package's .bib writes an identifier's
    hyphen \\symbol{45} (typeset: "-"); Export References' .bib, for reference managers, a plain "-"."""
    pkg, exp = refexport.for_latex(MIXED), refexport.to_bibtex(MIXED)
    assert r"pages = {e00321\symbol{45}16, 4--9}" in pkg and "pages = {e00321-16, 4--9}" in exp
    for bib in (pkg, exp):
        assert "pages = {0123--0130}" in bib and "pages = {12--19}" in bib and "pp." not in bib
    assert r"pages = {e12\symbol{45}3}" in pkg and "pages = {e12-3}" in exp
    one = refexport.to_ris(MIXED).split("ER  - ")
    assert "SP  - e00321-16, 4-9\r" in one[0] and "EP  - " not in one[0]
    assert "SP  - 0123\r" in one[1] and "EP  - 0130\r" in one[1]
    assert "SP  - e12-3\r" in one[2] and "EP  - " not in one[2]
    assert "SP  - 12\r" in one[3] and "EP  - 19\r" in one[3]


def test_a_bib_file_comes_back_with_its_hyphens():
    """prose's own reader (a LaTeX project's .bib, References ▸ Sources) takes the LaTeX package's
    \\symbol{45} back as "-": both .bib files read back as the records were stored."""
    from prose import bibtexin
    for bib in (refexport.for_latex(MIXED + PAGES), refexport.to_bibtex(MIXED + PAGES)):
        back = by_id(bibtexin.read(bib))
        assert back["Twin2016"]["page"] == "e00321-16, 4-9" and back["Maple2016"]["page"] == "e00321-16"
        assert back["Loc2016"]["page"] == "e12-3" and back["Pad2016"]["page"] == "0123-0130" and back["Oak2020"]["page"] == "e00987-20"
    assert bibtexin.read("@article{a, title={T}, pages={e1{\\char45}2}}")[0]["page"] == "e1-2"


@pytest.mark.skipif(not (__import__("shutil").which("tectonic") or os.path.exists(os.path.join(os.path.dirname(sys.executable), "tectonic"))),
                    reason="Tectonic isn't installed")
def test_bibtex_itself_prints_the_identifiers_hyphen_from_the_latex_package(tmp_path):
    """A real BibTeX run (Tectonic, natbib's plainnat): the LaTeX package's .bib reaches the page with
    the identifier's hyphen as \\symbol{45} and the range as "--"; Export References' plain "-" is made
    a range's "--" by BibTeX, as the guide says."""
    import subprocess
    tectonic = __import__("shutil").which("tectonic") or os.path.join(os.path.dirname(sys.executable), "tectonic")
    bbl = {}
    for name, text in (("pkg", refexport.for_latex(MIXED)), ("exp", refexport.to_bibtex(MIXED))):
        (tmp_path / f"{name}.bib").write_text(text, encoding="utf-8")
        (tmp_path / f"{name}.tex").write_text("\\documentclass{article}\n\\usepackage[T1]{fontenc}\n\\usepackage{natbib}\n\\begin{document}\n"
                                              f"\\nocite{{*}}\n\\bibliographystyle{{plainnat}}\n\\bibliography{{{name}}}\n\\end{{document}}\n")
        run = subprocess.run([tectonic, "-X", "compile", f"{name}.tex", "--keep-intermediates"], cwd=tmp_path, capture_output=True, text=True, timeout=600)
        if run.returncode != 0 and not (tmp_path / f"{name}.bbl").exists():
            pytest.skip("Tectonic couldn't build (offline, its files not yet fetched?): " + run.stderr[-300:])
        bbl[name] = (tmp_path / f"{name}.bbl").read_text(encoding="utf-8")
    assert r"e00321\symbol{45}16, 4--9" in bbl["pkg"] and r"e12\symbol{45}3" in bbl["pkg"] and "0123--0130" in bbl["pkg"]
    assert "e00321--16" not in bbl["pkg"] and "e12--3" not in bbl["pkg"]
    assert "e00321--16, 4--9" in bbl["exp"]   # (the interchange file: BibTeX's en dash, by choice)


# A DOI however it was stored, once and as itself in every export (second review P3) -------------------

def test_a_doi_prints_once_in_the_list_and_every_export():
    from prose import journals
    from test_reference_corpus import plain
    stored = ["https://doi.org/10.5555/jcb.2019.101", "DOI: 10.5555/jcb.2019.102", "doi:10.5555/jcb.2019.103", "10.5555/jcb.2019.104."]
    refs = [{"id": f"d{i}", "type": "article-journal", "title": f"Case {i}", "author": [{"family": "Quill", "given": "A."}],
             "container-title": "Nature Methods", "issued": {"date-parts": [[2019]]}, "DOI": d} for i, d in enumerate(stored)]
    want = [f"10.5555/jcb.2019.10{i + 1}" for i in range(len(stored))]
    csl = journals.journal("nature")["csl"]
    listed = {e["id"]: plain(e["html"]) for e in pandoc_io.bibliography_html([r["id"] for r in refs], refs, csl, "full")}
    for i, doi in enumerate(want):
        assert listed[f"d{i}"].count("doi.org") == 1 and f"https://doi.org/{doi} (2019)." in listed[f"d{i}"], listed[f"d{i}"]
    for bib in (refexport.render(refs, "bib", csl, "full"), refexport.for_latex(refs, csl, "full")):
        assert [line.strip().rstrip(",") for line in bib.splitlines() if line.strip().startswith("doi")] == [f"doi = {{{d}}}" for d in want]
    assert [line[6:] for line in refexport.render(refs, "ris").replace("\r", "").splitlines() if line.startswith("DO  - ")] == want
    assert [r["DOI"] for r in json.loads(refexport.render(refs, "json"))] == want
    assert [r["DOI"] for r in refs] == stored, "the document's own records unchanged"


def test_an_entry_that_isnt_a_name_prints_as_held_and_never_stops_the_list():
    """labapp's name-unreadable (fourth review F4) holds the record until it is fixed; meanwhile the list
    still prints (citeproc refused the whole list for one name part that wasn't text) and every export
    writes the entry as it is held, never dropping it."""
    from prose import journals, refprep
    odd = {"id": "odd2020", "type": "article-journal", "title": "Odd names", "container-title": "Journal of Imaginary Botany",
           "issued": {"date-parts": [[2020]]}, "author": [{"family": "Quill", "given": "Amara"}, "Ferrow, Bastian", {"family": "Hart", "given": 12}, None]}
    fine = {"id": "fine2021", "type": "article-journal", "title": "Fine names", "container-title": "Journal of Imaginary Botany",
            "issued": {"date-parts": [[2021]]}, "author": [{"family": "Lin", "given": "B."}]}
    assert refprep.prepare(odd)["author"] == [{"family": "Quill", "given": "Amara"}, {"literal": "Ferrow, Bastian"}, {"family": "Hart", "given": "12"}]
    got = {e["id"]: e["html"] for e in pandoc_io.bibliography_html(["odd2020", "fine2021"], [odd, fine], journals.journal("nature")["csl"])}
    assert "Ferrow, Bastian" in got["odd2020"] and "Lin" in got["fine2021"]
    bib = refexport.bibtex_entry(odd)
    assert "Quill, Amara and {Ferrow, Bastian} and Hart, 12" in bib
    ris = refexport.ris_entry(odd)
    assert "AU  - Ferrow, Bastian" in ris and "AU  - Hart, 12" in ris
    assert "AU  - Okafor" in refexport.ris_entry({**fine, "author": {"family": "Okafor", "given": "Ada"}})   # (one name, not in a list)

