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



def test_a_names_true_false_and_number_parts_are_kept(tmp_path):
    """A name's parts that aren't text in CSL (comma-suffix, static-ordering, parse-names: true/false,
    a number) reach the style as they are, so "John Doe, Jr." prints with its comma; a number in a text
    part (citeproc refuses one) becomes its text; a part of a manager's own as it is; no text, no name."""
    from prose import pandoc_io
    jr = {"family": "Doe", "given": "John", "suffix": "Jr.", "comma-suffix": True}
    assert refprep.printable_name(jr) == jr
    assert refprep.printable_name({"family": "Quill", "given": "Bo", "static-ordering": 1, "parse-names": False}) == \
        {"family": "Quill", "given": "Bo", "static-ordering": 1, "parse-names": False}
    assert refprep.printable_name({"family": "Alder", "given": 3}) == {"family": "Alder", "given": "3"}
    assert refprep.printable_name({"comma-suffix": True}) is None
    assert refprep.printable_name({"literal": "Quill Lab", "isInstitution": 1}) == {"literal": "Quill Lab", "isInstitution": 1}
    assert refprep.printable_name({"family": "Alder", "given": True}) == {"family": "Alder"}
    style = tmp_path / "display-order.csl"
    style.write_text('<?xml version="1.0" encoding="utf-8"?>\n<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" '
                     'version="1.0"><info><title>Made-up</title><id>made-up</id><updated>2026-01-01T00:00:00+00:00</updated></info>'
                     '<citation><layout><names variable="author"><name/></names></layout></citation></style>', encoding="utf-8")
    item = art(id="doe2020", author=[jr])
    assert refprep.for_style([item], None, None)[0]["author"] == [jr]
    assert pandoc_io.citation_texts([["doe2020"]], [item], str(style)) == ["John Doe, Jr."]


# A registry's markup in a stored text (Crossref's JATS, a publisher's HTML, MathML), on the copy -------

MARKUP = [
    ("Leaf curl in <jats:italic>Betula pendula</jats:italic> seedlings", "Leaf curl in <i>Betula pendula</i> seedlings"),
    ("<em>Alder</em> and <jats:bold>bark</jats:bold>: CO<jats:sub>2</jats:sub> per m<jats:sup>2</jats:sup>",
     "<i>Alder</i> and <b>bark</b>: CO<sub>2</sub> per m<sup>2</sup>"),
    ("<scp>Dna</scp> of <jats:sc>Quill</jats:sc> bark", '<span style="font-variant:small-caps;">Dna</span> of '
                                                       '<span style="font-variant:small-caps;">Quill</span> bark'),
    ('Growth at <mml:math xmlns:mml="http://www.w3.org/1998/Math/MathML" alttext="k=3"><mml:mi>k</mml:mi>\n  <mml:mo>=</mml:mo>\n'
     '  <mml:mn>3</mml:mn></mml:math> in bark', "Growth at k = 3 in bark"),
    ("Leaves of <jats:named-content content-type=\"genus\">Betula</jats:named-content> and <span style=\"color:red\">alder</span>",
     "Leaves of Betula and alder"),
    ("<I>Betula</I> and <i class=\"x\">alder</i>", "<i>Betula</i> and <i>alder</i>"),
    ("An <jats:italic>unclosed italic", "An <i>unclosed italic</i>"),
]


def test_a_registrys_markup_reaches_the_style_as_citeprocs_own():
    """Italics, bold, sub- and superscripts and small capitals as citeproc reads them (<i>, <b>, <sub>,
    <sup>, the small-caps span); MathML and any other tag: the tags out (their attributes with them, an
    alttext never doubling the formula), their text once, the spaces collapsed."""
    for raw, want in MARKUP:
        assert refprep.rich_text(raw) == want, raw


def test_a_formula_given_twice_prints_once():
    """A formula a registry gives as TeX and as MathML (JATS's alternatives), or MathML with its TeX
    annotation: its text once."""
    alt = ("An <jats:inline-formula><jats:alternatives><jats:tex-math>$\\alpha$</jats:tex-math><mml:math><mml:mi>α</mml:mi>"
           "</mml:math></jats:alternatives></jats:inline-formula>-helix in bark")
    assert refprep.rich_text(alt) == "An α-helix in bark"
    ann = ("A <mml:math><mml:semantics><mml:mi>β</mml:mi><mml:annotation encoding=\"application/x-tex\">\\beta</mml:annotation>"
           "</mml:semantics></mml:math> sheet")
    assert refprep.rich_text(ann) == "A β sheet"


def test_citeprocs_own_markup_is_left_as_it_is():
    for text in ('Bark <i>in <span class="nocase">pH</span></i>  x < 3 and y > 2', "No markup  at all", "CO<sub>2</sub> <b>bark</b>",
                 '<sc>Alder</sc> <span style="font-variant:small-caps;">Quill</span> <u>u</u> <span class="nodecor">n</span>'):
        assert refprep.rich_text(text) == text


def test_markup_on_every_printed_text_of_the_copy_only():
    """Every text that prints (title, journal, series, publisher…) on the copy; the stored record, its
    identifiers and its names untouched."""
    item = art(id="alder2020", title=MARKUP[0][0], **{"container-title": "<jats:italic>Bark</jats:italic> Notes",
               "collection-title": "<scp>Leaf</scp> series", "publisher": "Quill <em>Press</em>", "DOI": "10.5555/leaf.<x>1",
               "author": [{"family": "<jats:italic>Alder</jats:italic>", "given": "Ann"}]})
    before = copy.deepcopy(item)
    out = refprep.for_style([item], None, None)[0]
    assert item == before
    assert out["title"] == MARKUP[0][1] and out["container-title"] == "<i>Bark</i> Notes"
    assert out["collection-title"] == '<span style="font-variant:small-caps;">Leaf</span> series' and out["publisher"] == "Quill <i>Press</i>"
    assert out["DOI"] == "10.5555/leaf.<x>1" and out["author"] == item["author"]


def test_markup_prints_as_formatting_not_as_tags(tmp_path):
    from prose import pandoc_io
    item = art(id="alder2020", title=MARKUP[1][0] + " with " + MARKUP[3][0])
    html = " ".join(e["html"] for e in pandoc_io.bibliography_html(["alder2020"], [item], journals.journal("plos_genetics")["csl"]))
    assert "jats" not in html and "mml" not in html and "&lt;" not in html, html
    assert "<em>Alder</em>" in html and "<strong>bark</strong>" in html and "CO<sub>2</sub>" in html and "k = 3" in html, html


def test_markup_reads_as_the_audit_reads_the_registrys_title():
    """The text a style prints from a stored title with a registry's markup is the text the audit
    compares (labapp verify._registry_title): the same words, characters and spaces."""
    import re
    from prose._labapp.references import verify
    for raw, _ in MARKUP:
        ours = re.sub(r"<[^>]+>", "", refprep.rich_text(raw))
        assert ours == re.sub(r"<[^>]+>", "", verify._registry_title({"title": raw})), raw


def test_an_italic_inside_an_italic_shows_upright_in_the_editor():
    """pandoc's HTML nests an italic inside an italic title (<em>…<em>Betula</em>…</em>), which a browser
    keeps italic; the pages print it upright. The editor's reference list, the References pane and the
    citation's card show it upright too (and a third level italic again): app.css. The editor's self-test
    checks the computed style."""
    import os
    import re
    css = open(os.path.join(os.path.dirname(refprep.__file__), "ui", "css", "app.css"), encoding="utf-8").read()
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    rules = {sel.strip(): body for sels, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css) for sel in sels.split(",")}
    for box in (".ref-list", ".rp-text", ".cp-text"):
        assert "font-style: normal" in rules.get(f"{box} em em", ""), box
        assert "font-style: italic" in rules.get(f"{box} em em em", ""), box
