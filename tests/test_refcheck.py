"""References (refcheck.py), against stand-ins for doi.org, NCBI, Crossref, bioRxiv and the
Retraction Watch list: a paper added by its DOI or PMID; the list of retracted papers read as it
downloads, kept a week as a small index; and each reference's health (the same paper twice, retracted,
an expression of concern, a preprint since published, a DOI found by its title)."""
import gzip
import http.server
import json
import os
import sys
import threading
import urllib.parse

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

RW_CSV = (
    "Record ID,Title,Subject,Institution,Journal,Publisher,Country,Author,URLS,ArticleType,RetractionDate,RetractionDOI,"
    "RetractionPubMedID,OriginalPaperDate,OriginalPaperDOI,OriginalPaperPubMedID,RetractionNature,Reason,Paywalled,Notes,\n"
    '1,"A bad paper, with a comma",(BLS) Biology;,"Somewhere; Elsewhere",J,P,US,A Author,,Research Article;,3/2/2021 0:00,10.9/notice1,0,1/1/2020 0:00,10.1/BAD,0,Retraction,"Fake data;",No,,\n'
    "2,A doubtful paper,(BLS) Biology;,X,J,P,US,B Author,,Research Article;,5/6/2022 0:00,10.9/notice2,0,1/1/2019 0:00,10.1/doubt,0,Expression of concern,Doubts;,No,,\n"
    "3,A corrected paper,(BLS) Biology;,X,J,P,US,C Author,,Research Article;,5/6/2022 0:00,10.9/notice3,0,1/1/2019 0:00,10.1/fixed,0,Correction,Typo;,No,,\n"
)


class Fake(http.server.BaseHTTPRequestHandler):
    hits = []

    def _send(self, body, ctype="application/json", code=200):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):   # noqa: N802
        Fake.hits.append(self.path)
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        if u.path.startswith("/doi/"):
            assert "citationstyles.csl+json" in self.headers.get("Accept", "")
            doi = urllib.parse.unquote(u.path[len("/doi/"):]).lower()
            if doi == "10.1038/s41586-024-00001-1":
                return self._send({"type": "article-journal", "title": "Shade responses in <i>Helianthus</i>", "DOI": "10.1038/S41586-024-00001-1",
                                   "author": [{"family": "Lee", "given": "Ann"}], "issued": {"date-parts": [[2024, 5]]},
                                   "container-title": "Nature", "reference": [{"key": "r1"}] * 50, "license": [{"URL": "x"}]})
            return self._send({}, code=404)
        if u.path.startswith("/ncbi/pubmed/"):
            assert q["format"] == ["csl"]
            return self._send({"type": "article-journal", "title": "Leaf area in nurseries", "PMID": q["id"][0], "DOI": "10.1/shade",
                               "author": [{"family": "Jones", "given": "B"}], "issued": {"date-parts": [[2021]]}})
        if u.path == "/rw.csv":
            return self._send(RW_CSV.encode(), "text/csv")
        if u.path.startswith("/biorxiv/pubs/biorxiv/"):
            doi = urllib.parse.unquote(u.path[len("/biorxiv/pubs/biorxiv/"):])
            if doi == "10.1101/2023.01.01.000001":
                return self._send({"collection": [{"biorxiv_doi": doi, "published_doi": "10.1038/s41586-024-00001-1", "published_journal": "Nature",
                                                   "published_date": "2024-05-01"}]})
            return self._send({"collection": []})
        if u.path.startswith("/biorxiv/pubs/medrxiv/"):
            return self._send({"collection": []})
        if u.path.startswith("/crossref/works/"):
            doi = urllib.parse.unquote(u.path[len("/crossref/works/"):])
            if doi == "10.21203/rs.3.rs-1/v1":
                return self._send({"message": {"relation": {"is-preprint-of": [{"id": "10.1/published", "id-type": "doi"}]}}})
            if doi == "10.1101/2023.02.02.000002":   # (bioRxiv's API names none: Crossref does)
                return self._send({"message": {"relation": {"is-preprint-of": [{"id": "10.2/later", "id-type": "doi"}]}}})
            if doi == "10.64898/2025.01.01.000003":   # (a preprint "published" as another preprint: not offered)
                return self._send({"message": {"relation": {"is-preprint-of": [{"id": "10.1101/2024.01.01.000009", "id-type": "doi"}]}}})
            return self._send({"message": {}})
        if u.path == "/crossref/works":
            title = q["query.bibliographic"][0]
            assert "author" not in self.path, "the title alone"
            if title.lower().startswith("leaves of sunflower"):
                return self._send({"message": {"items": [{"DOI": "10.5/Leaves", "title": ["Leaves of sunflower trees in summer"], "issued": {"date-parts": [[2020]]}},
                                                         {"DOI": "10.5/other", "title": ["Something else entirely"]}]}})
            return self._send({"message": {"items": []}})
        self._send({}, code=404)

    def log_message(self, *a):
        pass


@pytest.fixture()
def rc(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.refcheck
    importlib.reload(prose.refcheck)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    m = prose.refcheck
    monkeypatch.setattr(m, "DOI_ORG", base + "/doi")
    monkeypatch.setattr(m, "NCBI", base + "/ncbi")
    monkeypatch.setattr(m, "CROSSREF", base + "/crossref")
    monkeypatch.setattr(m, "BIORXIV", base + "/biorxiv")
    monkeypatch.setattr(m, "RETRACTION_WATCH", base + "/rw.csv")
    Fake.hits = []
    yield m
    server.shutdown()


def test_parse_ids(rc):
    assert rc.parse_id("https://doi.org/10.1093/plcell/KOAB123.") == ("doi", "10.1093/plcell/koab123")
    assert rc.parse_id("doi: 10.1101/2023.01.01.000001") == ("doi", "10.1101/2023.01.01.000001")
    assert rc.parse_id("PMID: 34567890") == ("pmid", "34567890")
    assert rc.parse_id("https://pubmed.ncbi.nlm.nih.gov/34567890/") == ("pmid", "34567890")
    assert rc.parse_id("pmc1234567") == ("pmcid", "PMC1234567")
    assert rc.parse_id("sunflower") is None


def test_lookup(rc):
    got = rc.lookup("10.1038/s41586-024-00001-1")
    assert got["title"] == "Shade responses in <i>Helianthus</i>" and got["DOI"] == "10.1038/s41586-024-00001-1"
    assert "reference" not in got and "license" not in got, "only what a citation style uses"
    got = rc.lookup("PMID 34567890")
    assert got["PMID"] == "34567890" and got["author"][0]["family"] == "Jones"
    with pytest.raises(rc.LookupError_):
        rc.lookup("10.1/missing")


def test_retraction_list_downloaded_and_kept(rc):
    dois = rc.retractions()
    assert dois["10.1/bad"]["nature"] == "Retraction" and dois["10.1/bad"]["date"] == "2021-03-02" and dois["10.1/bad"]["notice"] == "10.9/notice1"
    assert dois["10.1/doubt"]["nature"] == "Expression of concern" and "10.1/fixed" not in dois, "a correction isn't a retraction"
    path = rc._rw_path()
    assert os.path.getsize(path) < 2000 and not any(f.endswith(".csv") for f in os.listdir(os.path.dirname(path))), "only the small index kept"
    with gzip.open(path, "rt") as fh:
        assert json.load(fh)["dois"] == dois
    n = len([h for h in Fake.hits if h == "/rw.csv"])
    rc.retractions()
    assert len([h for h in Fake.hits if h == "/rw.csv"]) == n, "kept a week"
    rc.retractions(force=True)
    assert len([h for h in Fake.hits if h == "/rw.csv"]) == n + 1


def test_health(rc):
    items = [
        {"id": "bad2020", "DOI": "10.1/BAD", "title": "A bad paper", "author": [{"family": "Author"}]},
        {"id": "doubt2019", "DOI": "https://doi.org/10.1/doubt", "title": "A doubtful paper"},
        {"id": "pre2023", "DOI": "10.1101/2023.01.01.000001", "type": "posted-content", "title": "Shade responses (preprint)"},
        {"id": "rs2022", "DOI": "10.21203/rs.3.rs-1/v1", "type": "posted-content", "title": "A Research Square preprint"},
        {"id": "smith2020", "title": "Leaves of sunflower trees in summer", "issued": {"date-parts": [[2020]]}, "author": [{"family": "Smith"}]},
        {"id": "smith2020a", "title": "Leaves of Sunflower Trees in Summer.", "issued": {"date-parts": [[2020]]}},
        {"id": "dup1", "DOI": "10.7/same", "title": "One"}, {"id": "dup2", "DOI": "10.7/SAME", "title": "One again"},
    ]
    res = rc.health(items)
    kinds = {(i["kind"], i.get("key") or tuple(i["keys"])) for i in res["issues"]}
    assert ("retracted", "bad2020") in kinds and ("concern", "doubt2019") in kinds
    assert ("duplicate", ("dup1", "dup2")) in kinds and ("duplicate", ("smith2020", "smith2020a")) in kinds
    pub = next(i for i in res["issues"] if i["kind"] == "published" and i["key"] == "pre2023")
    assert pub["doi"] == "10.1038/s41586-024-00001-1" and pub["journal"] == "Nature"
    assert any(i["kind"] == "published" and i["key"] == "rs2022" and i["doi"] == "10.1/published" for i in res["issues"]), "Crossref's is-preprint-of"
    found = [i for i in res["issues"] if i["kind"] == "doi"]
    assert {i["key"] for i in found} == {"smith2020", "smith2020a"} and found[0]["doi"] == "10.5/leaves"
    assert res["checked"] == len(items) and res["retractions"] == "fresh"
    # Offline: only what's kept here
    off = rc.health(items[:1], online=False)
    assert [i["kind"] for i in off["issues"]] == ["retracted"]


def test_api_key_for_a_paper(rc, monkeypatch):
    from prose.app import api as api_mod
    monkeypatch.setattr(api_mod, "refcheck", rc)
    a = api_mod.Api.__new__(api_mod.Api)
    got = a.lookup_reference("10.1038/s41586-024-00001-1", ["lee2024shade"])
    assert got["id"] == "lee2024shadea", "a letter when the key is taken"
    assert "error" in a.lookup_reference("10.1/missing", [])


def test_only_preprints_are_checked_for_a_published_version(rc):
    """14 Dec: Genome Research's DOIs are bioRxiv's prefix (10.1101/gr.…) and a software record is
    typed "article": neither is a preprint (labapp preprintrule, the rule archive uses), so neither is
    looked up for a published version. bioRxiv's API naming none, Crossref is asked."""
    items = [
        {"id": "gr2017", "DOI": "10.1101/gr.209601.116", "type": "article-journal", "container-title": "Genome Research", "title": "Somatic variants"},
        {"id": "agat", "type": "article", "publisher": "Zenodo", "DOI": "10.5281/zenodo.3552717", "title": "AGAT: another GTF/GFF analysis toolkit"},
        {"id": "pre2023b", "DOI": "10.1101/2023.02.02.000002", "type": "posted-content", "title": "Shoot counts (preprint)"},
        {"id": "srv2025", "DOI": "10.64898/2025.01.01.000003", "type": "posted-content", "title": "A new server's preprint"},
    ]
    assert [rc._preprint(i) for i in items] == [False, False, True, True]
    res = rc.health(items)
    pub = {i["key"]: i["doi"] for i in res["issues"] if i["kind"] == "published"}
    assert pub == {"pre2023b": "10.2/later"}
    assert not any("gr.209601" in h or "zenodo" in h for h in Fake.hits), "neither looked up as a preprint"
