"""References ▸ Export References (refexport.py): the references a document cites as BibTeX, RIS or
CSL JSON, for reviewers and co-authors to import into their own reference managers (18 Nov
2026). Each file is read back by pandoc, as a reference manager would read it, and has to
give the same references: titles exactly as they were (no "Helianthus Annuus"), names with their
particles, DOIs and PubMed IDs."""
import json

from prose import pandoc_io, refexport

REFS = [
    {"id": "darwin1859", "type": "book", "title": "On the Origin of Species", "author": [{"family": "Darwin", "given": "Charles"}],
     "issued": {"date-parts": [[1859]]}, "publisher": "John Murray", "publisher-place": "London"},
    {"id": "watson1953", "type": "article-journal", "title": "Molecular structure of nucleic acids: a structure for deoxyribose nucleic acid",
     "author": [{"family": "Watson", "given": "J. D."}, {"family": "Crick", "given": "F. H. C."}], "container-title": "Nature",
     "volume": "171", "issue": "4356", "page": "737-738", "issued": {"date-parts": [[1953, 4, 25]]}, "DOI": "10.1038/171737a0", "PMID": "13054692"},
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
    assert back["watson1953"]["DOI"] == "10.1038/171737a0"
    assert back["muller2020"]["DOI"] == "10.1/abc_1"
    assert back["muller2020"]["container-title"] == "Plant & Cell"
    assert back["muller2020"]["issued"]["date-parts"][0][:2] == [2020, 3]
    assert back["lee2019"]["container-title"] == "Sunflower Production Manual"
    assert back["lee2019"]["editor"][0]["family"] == "Okafor"
    # (a preprint: its server as where it's published)
    assert back["smith2024"]["container-title"] == "bioRxiv"


def test_bibtex_keeps_pubmed_ids_and_leaves_out_proses_own_notes():
    text = refexport.to_bibtex(REFS)
    assert "pmid = {13054692}" in text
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
    assert back["watson1953"]["DOI"] == "10.1038/171737a0"
    assert back["watson1953"]["container-title"] == "Nature"
    assert back["watson1953"]["page"] in ("737–738", "737-738")
    assert back["smith2024"]["container-title"] == "bioRxiv"
    assert "AN  - 13054692" in text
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
