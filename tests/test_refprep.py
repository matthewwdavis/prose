"""What a reference style reads (prose/refprep.py): copies of the records with known faults kept out of
the printed list, the document's own records unchanged. Made-up references."""
import copy

from prose import journals, refprep

NATURE = "nature"


def art(**kw):
    item = {"id": "a", "type": "article-journal", "title": "A made-up paper", "issued": {"date-parts": [[2020]]}}
    item.update(kw)
    return item


def short(item, form=NATURE):
    return refprep.prepare(item, form).get("container-title-short")


def test_junk_short_names_give_way_to_the_nlm_abbreviation():
    assert short(art(**{"container-title": "The Annals of Statistics", "container-title-short": "aos", "ISSN": "0090-5364"})) == "Ann. Stat."
    assert short(art(**{"container-title": "Cell Systems", "container-title-short": "cels"})) == "Cell Syst."
    # (a style whose form isn't known: only the junk one is replaced, by the NLM's as it is)
    assert short(art(**{"container-title": "Cell Systems", "container-title-short": "cels"}), None) == "Cell Syst"
    assert short(art(**{"container-title": "Cell Systems", "container-title-short": "Cell Syst."}), None) == "Cell Syst."


def test_one_form_in_the_nature_style():
    pnas = "Proceedings of the National Academy of Sciences of the United States of America"
    for given in ("Proc Natl Acad Sci U S A", "Proc. Natl. Acad. Sci. U. S. A.", None):
        item = art(**{"container-title": pnas})
        if given:
            item["container-title-short"] = given
        assert short(item) == "Proc. Natl Acad. Sci. USA", given
    assert short(art(**{"container-title": "Nature Methods", "container-title-short": "Nat Methods"})) == "Nat. Methods"
    assert short(art(**{"container-title": "Journal of experimental botany"})) == "J. Exp. Bot."
    # (the journal's own capitals)
    assert short(art(**{"container-title": "Elife", "container-title-short": "Elife"})) == "eLife"
    assert short(art(**{"container-title": "Gigascience", "container-title-short": "Gigascience"})) == "GigaScience"
    # (an old journal name the NLM doesn't list: left as the record has it)
    assert short(art(**{"container-title": "Contributions to Imaginary Botany", "container-title-short": "Contrib. Imag. Bot."})) == "Contrib. Imag. Bot."


def test_a_list_cut_short_prints_et_al():
    two = [{"family": "Alder", "given": "A."}, {"family": "Birch", "given": "B."}]
    # (BibTeX's "and others" in any capitals, or "et al." typed as a name: the list is cut short, "et
    # al." once at its end; never left out unsaid (review S2: "and Others" left out printed a list
    # that looked whole; the audit asks for the names, "author-list-incomplete")
    for etal in ({"literal": "others"}, {"literal": "Others"}, {"literal": "OTHERS"}, {"family": "others"}, {"family": "Others"},
                 {"literal": "et al."}, {"family": "Others", "given": "and"}, {"family": "al.", "given": "et"}, {"family": "Others", "given": "et al."},
                 {"literal": "et. al."}, {"literal": "u. a."}):
        assert refprep.prepare(art(author=two + [etal]))["author"] == two + [{"literal": "others"}], etal
    # (people, as labapp's format.is_et_al reads them (second review N6): never turned into "et al.")
    for person in ({"literal": "Other"}, {"family": "Others", "given": "Ann"}, {"family": "Al", "given": "Et"}, {"literal": "etc."}):
        assert refprep.prepare(art(author=two + [person]))["author"] == two + [person], person
    from prose._labapp.references import verify
    assert any(f["id"] == "author-list-incomplete" for f in verify.audit(art(author=two + [{"literal": "Others"}]))["findings"])


def test_article_number_prints_as_stored():
    # (review M2: an article number with a hyphen, in the article number and the pages)
    got = refprep.prepare(art(page="e00321-16", **{"article-number": "e00321-16"}))
    assert got["page"] == "e00321\\-16", "citeproc's escape: a hyphen, not a page range"
    assert refprep.prepare(art(page="1201-1209"))["page"] == "1201-1209", "a page range stays one"
    assert refprep.prepare(art(**{"article-number": "e1002"}))["page"] == "e1002"
    # (only in the pages, no article number: review S1's careful rule)
    assert refprep.prepare(art(page="e00321-16"))["page"] == "e00321\\-16"


def test_a_page_range_is_one_only_when_both_sides_are_pages():
    """Review S1: a page value is a range only if both its sides are page-like and the record has no
    article number equal to it. Dotted and suffixed pages are real ranges."""
    ranges = ["1201-1209", "1201-09", "12.7.1-12.7.20", "12.7.1-20", "201-209.e5", "S1-S10", "i-ii", "xii-xiv", "12a-12b", "e1-e12"]
    for page in ranges:
        assert refprep.is_range(page, None), page
        assert refprep.prepare(art(page=page))["page"] == page, page
    identifiers = ["e00321-16", "e10001-19", "A-12", "2016-15", "1209-1201", "09-12"]
    for page in identifiers:
        assert not refprep.is_range(page, None), page
        assert refprep.prepare(art(page=page))["page"] == page.replace("-", "\\-"), page
    # (the record's article number the same as its pages: an identifier however it looks)
    assert not refprep.is_range("1-16", "1-16")
    assert refprep.prepare(art(page="1-16", **{"article-number": "1-16"}))["page"] == "1\\-16"
    # (several ranges, an en dash, a double hyphen, one already escaped: as they are)
    for page in ("1-5, 10-12", "1–10", "1--10", "e00321\\-16"):
        assert refprep.prepare(art(page=page))["page"] == page, page
    assert refprep.prepare(art(page="e00321-16, 4-9"))["page"] == "e00321\\-16, 4-9"
    assert refprep.page_is_identifier(art(page="e00321-16")) and not refprep.page_is_identifier(art(page="201-209.e5"))


def test_the_page_rule_every_route_reads():
    """Second review P4: one rule (page_pieces) for the list, the pages, Word, both .bib files and RIS.
    A zero-padded pair of plain numbers is a range ("0123-0130"); an e-locator with its "e" left off the
    last ("e12-3") is not; a label before the pages ("pp. 12-19") is the style's, left off; pages
    joined by commas each by itself."""
    assert refprep.page_pieces("0123-0130") == [("range", "0123-0130")]
    assert refprep.prepare(art(page="0123-0130"))["page"] == "0123-0130"
    for page in ("0130-0123", "0123-130", "09-12", "e12-3", "e12-15", "e00463-17"):
        assert refprep.page_pieces(page) == [("identifier", page)], page
        assert refprep.prepare(art(page=page))["page"] == page.replace("-", "\\-"), page
    for page in ("e1-e12", "S12-S20", "P12-P20", "12-3", "iv-xii", "331-339.e4"):
        assert refprep.page_pieces(page) == [("range", page)], page
    assert refprep.page_pieces("pp. 12-19") == [("range", "12-19")] and refprep.prepare(art(page="pp. 12-19"))["page"] == "12-19"
    assert refprep.page_pieces("p. 4") == [("page", "4")] and refprep.page_pieces("pages iv-xii") == [("range", "iv-xii")]
    assert refprep.page_pieces("e00321-16, 4-9") == [("identifier", "e00321-16"), ("sep", ", "), ("range", "4-9")]
    assert refprep.page_pieces("1-16", "1-16") == [("identifier", "1-16")] and refprep.page_pieces("R123") == [("page", "R123")]
    assert refprep.page_pieces("") == [] and refprep.page_pieces("1--10") == [("page", "1--10")]
    assert refprep.page_is_identifier(art(page="4-9, e00321-16")) and not refprep.page_is_identifier(art(page="pp. 12-19"))


def test_a_doi_reaches_the_style_bare():
    """Second review P3: a DOI stored as an address, with a label or with a full stop after it reaches
    the style as the DOI itself, so it prints once and as itself: labapp's ids.bare_doi, the form its
    writers give, capitals as stored."""
    for stored in ("10.5555/jcb.2019.101", "https://doi.org/10.5555/jcb.2019.101", "http://dx.doi.org/10.5555/jcb.2019.101",
                   "doi.org/10.5555/jcb.2019.101", "DOI: 10.5555/jcb.2019.101", "doi:10.5555/jcb.2019.101", "doi 10.5555/jcb.2019.101",
                   "10.5555/jcb.2019.101.", " https://doi.org/10.5555/jcb.2019.101. ", "urn:doi:10.5555/jcb.2019.101"):
        assert refprep.bare_doi(stored) == "10.5555/jcb.2019.101", stored
        assert refprep.prepare(art(DOI=stored))["DOI"] == "10.5555/jcb.2019.101", stored
    assert refprep.bare_doi("https://doi.org/10.5555/ABC%2F12") == "10.5555/ABC/12"
    assert refprep.bare_doi("10.5555/ABC.12") == "10.5555/ABC.12"
    from prose._labapp.references import ids
    for stored in ("https://doi.org/10.5555/JCB.2019.101", "doi:10.5555/jcb.2019.101", "DOI: 10.5555/JCB.2019.101", "10.5555/JCB.2019.101."):
        assert refprep.bare_doi(stored) == ids.bare_doi(stored), stored
    assert refprep.bare_doi("10.5555/(sici)12(3)") == "10.5555/(sici)12(3)" and refprep.bare_doi("10.5555/x12)") == "10.5555/x12"
    assert refprep.bare_doi("not a doi") == "not a doi" and refprep.bare_doi("") == "" and refprep.bare_doi(None) == ""
    assert "DOI" not in refprep.prepare(art(DOI="  "))


def test_the_records_own_short_name_capitals():
    assert short(art(**{"container-title": "PLOS ONE", "container-title-short": "PLoS ONE", "ISSN": "1932-6203"})) == "PLoS ONE"


def test_abbreviated_names_one_dotted_form_in_a_set_order():
    """Review S3: abbreviated, every journal prints in one dotted Nature form: the record's own short
    name (formed), else the NLM's by ISSN, title, or a variant of the title, else none (its full name,
    and the audit says so); never half-abbreviated or undotted."""
    pnas_crossref = "Proceedings of the National Academy of Sciences"
    # 1. The record's own, put in Nature's form
    assert refprep._abbreviate(art(**{"container-title": pnas_crossref, "container-title-short": "Proc Natl Acad Sci USA"}), NATURE) \
        == ("Proc. Natl Acad. Sci. USA", "own")
    # 2. None of its own: the NLM's, from the title Crossref gives (no "of the United States of America")
    assert refprep._abbreviate(art(**{"container-title": pnas_crossref}), NATURE) == ("Proc. Natl Acad. Sci. USA", "nlm")
    assert refprep._abbreviate(art(**{"container-title": "Theoretical and Applied Genetics"}), NATURE) == ("Theor. Appl. Genet.", "nlm")
    assert refprep._abbreviate(art(**{"container-title": "Proceedings of the Royal Society B: Biological Sciences"}), NATURE)[0] == "Proc. Biol. Sci."
    # (a half-written short name of its own isn't printed: the NLM's instead)
    assert refprep._abbreviate(art(**{"container-title": "Journal of Experimental Botany", "container-title-short": "Journal of Exp. Bot."}), NATURE) \
        == ("J. Exp. Bot.", "nlm")
    # 3. None known: none (the full name prints), said by the audit
    assert refprep._abbreviate(art(**{"container-title": "Imaginary Science Bulletin"}), NATURE) == (None, "none")
    items = [art(id="x", **{"container-title": "Imaginary Science Bulletin"}), art(id="y", **{"container-title": "Nature Methods"})]
    nature_csl = journals.journal("nature")["csl"]
    assert refprep.unabbreviated(items, nature_csl, "abbreviated") == [{"key": "x", "journal": "Imaginary Science Bulletin"}]
    assert refprep.unabbreviated(items, nature_csl, "full") == []
    from prose import refaudit
    notes = refaudit.print_notes(items, nature_csl, "abbreviated")
    assert [(n["id"], n["keys"]) for n in notes] == [("journal-unabbreviated", ["x"])] and "Imaginary Science Bulletin" in notes[0]["text"]


def test_one_journal_prints_one_way_in_a_list():
    """Review S3: the same journal written two ways in a list ("Proc Natl Acad Sci USA" on one record,
    none on another) prints one way."""
    pnas = "Proceedings of the National Academy of Sciences"
    items = [art(id="a", **{"container-title": pnas, "container-title-short": "Proc Natl Acad Sci USA"}),
             art(id="b", **{"container-title": pnas}),
             art(id="c", **{"container-title": pnas, "container-title-short": "Proc. Natl. Acad. Sci. U.S.A."})]
    got = refprep.for_style(items, journals.journal("nature")["csl"], "abbreviated")
    assert {g["container-title-short"] for g in got} == {"Proc. Natl Acad. Sci. USA"}
    assert all("." in g["container-title-short"] for g in got)


def test_software_publisher_repository_or_organisation():
    r = {"id": "r", "type": "software", "title": "Leaf", "publisher": "Leaf Foundation", "URL": "https://leaf.example/"}
    assert refprep.prepare(r, "nature")["publisher"] == "Leaf Foundation" and "container-title" not in refprep.prepare(r, "nature")
    g = refprep.prepare({**r, "publisher": "CRAN", "URL": "https://CRAN.R-project.org/package=leaf"}, "nature")
    assert g["container-title"] == "CRAN" and "publisher" not in g


def test_protocols_io_is_not_a_preprint():
    got = refprep.prepare({"id": "p", "type": "article", "title": "A protocol", "container-title": "protocols.io", "DOI": "10.17504/protocols.io.x1"})
    assert got["type"] == "webpage" and got["container-title"] == "protocols.io"
    assert refprep.prepare({"id": "p", "type": "article", "title": "A preprint", "DOI": "10.1101/2025.01.01.1"})["type"] == "article"


def test_journal_names_full():
    items = [art(**{"container-title": "Nature Methods", "container-title-short": "Nat. Methods", "ISSN": "1548-7091"}),
             art(**{"container-title": "Nat. Methods", "ISSN": "1548-7091"}),
             art(**{"container-title": "Imag. J. Breed."})]
    got = refprep.for_style(items, None, "full")
    assert [g.get("container-title") for g in got] == ["Nature Methods", "Nature Methods", "Imag. J. Breed."]
    assert all("container-title-short" not in g for g in got)
    assert items[1]["container-title"] == "Nat. Methods", "the document's records unchanged"
    from prose import journals
    assert refprep.journal_names({}, journals.journal("biorxiv_house")) == "full"
    assert refprep.journal_names({}, journals.journal("nature")) == "abbreviated"
    assert refprep.journal_names({"journalNames": "abbreviated"}, journals.journal("biorxiv_house")) == "abbreviated"
    assert refprep.journal_names({"journalNames": "full"}, journals.journal("genetics")) == "full"


def test_software_prints_as_software():
    # (typed as a preprint, with a Zenodo DOI and a version)
    got = refprep.prepare({"id": "s", "type": "article", "title": "Leafcount: counting leaves", "version": "v1.7.0",
                           "DOI": "10.5281/zenodo.example1234567", "issued": {"date-parts": [[2021]]}})
    assert got["type"] == "software" and got["version"] == "1.7.0" and got["publisher"] == "Zenodo"
    # (typed as a report, with the version in its note)
    got = refprep.prepare({"id": "s", "type": "report", "title": "leafstat: Statistics for Leaves", "note": "R package version 1.1.4.1",
                           "URL": "https://CRAN.R-project.org/package=leafstat"})
    assert got["type"] == "software" and got["version"] == "1.1.4.1" and got["publisher"] == "CRAN"
    # (software with no publisher: its repository from its address; a version already in the title isn't repeated)
    got = refprep.prepare({"id": "s", "type": "software", "title": "leafcount 2.0", "version": "2.0",
                           "URL": "https://github.com/example/leafcount"})
    assert got["publisher"] == "GitHub" and "version" not in got
    # (a report with a Zenodo DOI and nothing else of software: a report)
    assert refprep.prepare({"id": "r", "type": "report", "title": "Survey", "DOI": "10.5281/zenodo.example7654321"})["type"] == "report"
    # (a preprint or a dataset never)
    assert refprep.prepare({"id": "p", "type": "article", "title": "Elms", "version": "2", "DOI": "10.1101/2025.01.01.1"})["type"] == "article"
    assert refprep.prepare({"id": "d", "type": "article", "title": "Leaf data set", "DOI": "10.5281/zenodo.1"})["type"] == "article"


def test_article_number_where_the_pages_go():
    assert refprep.prepare(art(volume="25", **{"article-number": "194"}))["page"] == "194"
    assert refprep.prepare(art(volume="25", page="1-9", **{"article-number": "194"}))["page"] == "1-9"


def test_the_records_themselves_are_not_changed():
    item = art(author=[{"family": "Alder", "given": "A."}, {"literal": "Others"}],
               **{"container-title": "Cell Systems", "container-title-short": "cels"})
    before = copy.deepcopy(item)
    refprep.for_style([item], journals.journal("biorxiv_house")["csl"])
    assert item == before


def test_the_style_form_is_found_by_the_styles_id():
    assert refprep.STYLE_FORMS.get(refprep.style_id(journals.journal("biorxiv_house")["csl"])) == NATURE
    assert refprep.STYLE_FORMS.get(refprep.style_id(journals.journal("general")["csl"])) == NATURE


def test_the_same_doi_is_one_rule_with_the_editor():
    """Final review S2: one rule for "the same DOI" (refprep.doi_key / same_doi), the editor's
    citesearch.js doiKey / sameDoi checked against the same list (tests/data/doi_cases.json, which
    this test holds Python to): spaces, %2F, a closing bracket, ">", ":", "'", capitals, what's
    written before it, characters outside ASCII, values that aren't DOIs."""
    import json
    import os
    data = json.load(open(os.path.join(os.path.dirname(__file__), "data", "doi_cases.json"), encoding="utf-8"))
    wrong = [(c["input"], refprep.doi_key(c["input"]), c["key"]) for c in data["cases"]
             if refprep.doi_key(c["input"]) != c["key"] or (refprep.bare_doi(c["input"]) if c["key"] else "") != c["bare"]]
    assert wrong == []
    for a, b, same in data["same"]:
        assert refprep.same_doi(a, b) is same, (a, b)
    assert not refprep.same_doi("10.5555/a b", "10.5555/a c")
    # (every other DOI comparison in prose is this one: Add by DOI, library sync)
    from prose import libsync, refcheck
    for c in data["cases"]:
        assert refcheck.norm_doi(c["input"]) == c["key"]
        if isinstance(c["input"], str):
            assert libsync.doi({"DOI": c["input"]}) == c["key"] or not c["key"]

