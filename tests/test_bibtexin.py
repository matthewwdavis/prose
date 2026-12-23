"""BibTeX in (Paperpile's link, .bib files, a LaTeX project's .bib): titles kept as the file writes them,
names with their particles, @misc read as what it is (prose/bibtexin.py). Made-up references."""
import json
import os

import pytest

from prose import bibtexin, journals, pandoc_io
from test_reference_corpus import plain

BIB = r"""
@article{Alder2015-ab,
  title = "First report of Taphrina isolates causing leaf curl on '{ABC}-1' birch in Ontario and Quebec",
  author = "Alder, Ann and Birch, Ben and von Cedar, Carl",
  journal = "Plant Dis.", volume = 99, pages = "1468--1476", year = 2015
}
@misc{leafcount,
  title = {Leafcount: counting leaves in images},
  author = {Alder, Ann},
  year = {2021},
  publisher = {Zenodo},
  version = {v1.7.0},
  doi = {10.5281/zenodo.1234567}
}
@misc{Elm2025-pp,
  title = {A preprint about elms},
  author = {Elm, Eve and others},
  year = {2025},
  publisher = {bioRxiv},
  doi = {10.1101/2025.01.01.123456}
}
@misc{birchnote,
  title = {Birch notes from the field},
  author = {Birch, Ben},
  year = {2019},
  howpublished = {Workshop handout}
}
@manual{leafstat,
  title = {leafstat: Statistics for Leaves},
  author = {Alder, Ann},
  year = {2024},
  note = {R package version 1.1.4.1},
  url = {https://CRAN.R-project.org/package=leafstat}
}
@techreport{Hazel2011,
  title = {Leaf curl survey of 2010},
  author = {Hazel, Hal},
  institution = {Example Forest Service},
  number = {2251},
  year = {2011}
}
"""


@pytest.fixture(scope="module")
def items():
    return {i["id"]: i for i in bibtexin.read(BIB)}


def test_maths_in_titles_as_text():
    def title(t):
        return bibtexin.read("@article{a, title={" + t + "}, year=2020}")[0]["title"]
    assert title(r"C$_3$ and $^{13}$C in Na$^+$/H$^+$ exchange") == "C<sub>3</sub> and <sup>13</sup>C in Na<sup>+</sup>/H<sup>+</sup> exchange"
    assert title(r"$\sim$100 Mb at 25$^\circ$C, $\alpha$- and $\Omega$-forms, $\approx$3 $\mu$m") == "~100 Mb at 25°C, α- and Ω-forms, ≈3 μm"
    assert title(r"$\mathrm{CO}_2$ and $\frac{1}{2}$ of \$5") == "CO<sub>2</sub> and 1/2 of $5"
    assert title(r"an $\unknowncommand$ kept") == "an \\unknowncommand kept"   # (in sight, not lost)


def test_titles_keep_their_capitals_and_quotes(items):
    t = items["Alder2015-ab"]["title"]
    assert "Taphrina" in t and "Ontario and Quebec" in t, t
    assert "'ABC-1'" in t, t
    # (pandoc's reader, which prose used before, lower-cased them)
    old = {i["id"]: i for i in pandoc_io.bibtex_to_csljson(BIB)}["Alder2015-ab"]["title"]
    assert "taphrina" in old and "ontario" in old


def test_particles_stay_with_the_name(items):
    names = items["Alder2015-ab"]["author"]
    assert names[2] == {"family": "Cedar", "given": "Carl", "non-dropping-particle": "von"}


def test_misc_is_read_as_what_it_is(items):
    assert items["leafcount"]["type"] == "software"
    assert items["Elm2025-pp"]["type"] == "article"     # (a preprint: "Preprint at …")
    assert items["birchnote"]["type"] == "document"     # (not a preprint)
    assert items["leafstat"]["type"] == "software"      # (@manual with a package version and CRAN)
    assert items["Hazel2011"]["type"] == "report"       # (a report stays a report)


def test_a_version_note_or_data_on_zenodo_is_not_software():
    """First review's minor: @misc with note={Version 2} and a Zenodo "Data for leaves" were software."""
    got = {i["id"]: i["type"] for i in bibtexin.read(
        "@misc{notes, title={Birch notes}, author={Birch, Ben}, year={2019}, note={Version 2}}\n"
        "@misc{leafdata, title={Data for leaves}, author={Alder, Ann}, year={2022}, publisher={Zenodo}, doi={10.5281/zenodo.5550002}}\n"
        "@misc{leafkit, title={leafkit}, author={Alder, Ann}, year={2022}, publisher={Zenodo}, doi={10.5281/zenodo.5550003}}\n"
        "@misc{leafgit, title={leafgit}, author={Alder, Ann}, year={2022}, note={Version 2}, url={https://github.com/example/leafgit}}\n")}
    assert got == {"notes": "document", "leafdata": "document", "leafkit": "software", "leafgit": "software"}, got


def test_and_others_stays_marked(items):
    assert items["Elm2025-pp"]["author"][-1] == {"literal": "others"}


def test_printed_in_the_nature_style(items):
    csl = journals.journal("biorxiv_house")["csl"]
    got = {e["id"]: plain(e["html"]) for e in pandoc_io.bibliography_html(["Alder2015-ab", "leafcount"], list(items.values()), csl)}
    assert got["Alder2015-ab"] == ("Alder, A., Birch, B. & von Cedar, C. First report of Taphrina isolates causing leaf curl on "
                                   "‘ABC-1’ birch in Ontario and Quebec. _Plant Dis._ *99*, 1468–1476 (2015).")
    assert got["leafcount"] == "Alder, A. Leafcount: counting leaves in images v.1.7.0. _Zenodo_ https://doi.org/10.5281/zenodo.1234567 (2021)."


def test_the_paperpile_copy_made_by_the_old_reader_is_read_again(tmp_path, monkeypatch):
    """A Paperpile copy saved before (items from pandoc's reader, no "reader") is read again from its
    saved text, so a link that hasn't changed since (the server says 304) doesn't keep lower-cased titles."""
    import prose.citations as citations
    monkeypatch.setattr(citations, "CACHE_DIR", str(tmp_path))
    url = "https://example.org/library.bib"
    stale = pandoc_io.bibtex_to_csljson(BIB)
    import time
    with open(os.path.join(tmp_path, "paperpile.json"), "w", encoding="utf-8") as fh:
        json.dump({"url": url, "items": stale, "fetched": time.time(), "etag": "x", "modified": None, "changed": None,
                   "text": BIB}, fh)
    c = citations.Citations(lambda: {"paperpile_url": url})
    got = {i["id"]: i for i in c._paperpile_items()}
    assert "Taphrina" in got["Alder2015-ab"]["title"]
