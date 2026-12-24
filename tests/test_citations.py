"""Citation sources without the real services: a Paperpile link (served locally) and a .bib file."""
import http.server
import json
import threading

import pytest

BIB = """@article{Smith2020-ab,
  title = {A made-up study of leaves},
  author = {Smith, Alice and Brown, Bob},
  journal = {Journal of Examples},
  year = {2020},
  doi = {10.1234/example.1}
}
@book{Jones2019-cd,
  title = {Orchards of imagination},
  author = {Jones, Carol},
  publisher = {Example Press},
  year = {2019}
}
"""


@pytest.fixture()
def paperpile_url():
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            body = BIB.encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}/paperpile.bib"
    srv.shutdown()


def test_paperpile_and_bib_search(tmp_path, monkeypatch, paperpile_url):
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.citations
    importlib.reload(prose.citations)
    bib = tmp_path / "mine.bib"
    bib.write_text(BIB.replace("Smith2020-ab", "smith2020own"))
    prefs = {"paperpile_url": paperpile_url, "bib_files": [str(bib)]}
    c = prose.citations.Citations(lambda: prefs)
    monkeypatch.setattr(c, "zotero_search", lambda q, limit=25: [])
    monkeypatch.setattr(c, "_zotero_library", lambda: [])   # (not the real Zotero's)
    found = c.search("smith leaves")
    sources = sorted(f["source"] for f in found)
    assert sources == ["Paperpile", "mine.bib"]
    pp = next(f for f in found if f["source"] == "Paperpile")
    assert pp["key"] == "Smith2020-ab" and pp["year"] == "2020" and pp["authors"] == "Smith & Brown"
    assert pp["csl"]["DOI"] == "10.1234/example.1"
    assert c.status()["paperpile"].startswith("2 references")
    assert c.search("orchards")[0]["title"] == "Orchards of imagination"


def test_citation_keys():
    from prose.citations import make_key
    assert make_key({"author": [{"family": "Li"}], "issued": {"date-parts": [[2009]]}, "title": "Fast and accurate short read alignment"}) == "li2009fast"
    assert make_key({"title": "No author"}) == "anonauthor"


def test_github_links():
    from prose.citations import source_url
    assert source_url("https://github.com/lab/refs/blob/main/bib/paperpile.bib") == "https://raw.githubusercontent.com/lab/refs/main/bib/paperpile.bib"
    assert source_url("https://github.com/lab/refs/raw/main/paperpile.bib?raw=true") == "https://raw.githubusercontent.com/lab/refs/main/paperpile.bib"
    assert source_url(" https://paperpile.com/eb/AbCd ") == "https://paperpile.com/eb/AbCd"


@pytest.fixture()
def changing_link():
    """A BibTeX link that says when it last changed, answers "not changed" (304), and can be
    switched to a web page; it notes what each request asked."""
    state = {"body": BIB, "modified": "Fri, 13 Nov 2026 10:00:00 GMT", "asks": [], "html": False}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            state["asks"].append(self.headers.get("If-Modified-Since"))
            if state["html"]:
                body = b"<!doctype html><html><body>Sign in</body></html>"
            elif self.headers.get("If-Modified-Since") == state["modified"]:
                self.send_response(304)
                self.end_headers()
                return
            else:
                body = state["body"].encode()
            self.send_response(200)
            self.send_header("Last-Modified", state["modified"])
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    state["url"] = f"http://127.0.0.1:{srv.server_address[1]}/paperpile.bib"
    yield state
    srv.shutdown()


def test_checks_every_minute_downloads_only_changes(tmp_path, monkeypatch, changing_link):
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.citations
    import prose.constants
    importlib.reload(prose.constants)
    importlib.reload(prose.citations)
    from prose import citations
    c = citations.Citations(lambda: {"paperpile_url": changing_link["url"]})
    assert len(c._paperpile_items()) == 2
    first = c.paperpile["changed"]
    # Within the minute: no request at all
    c._paperpile_items()
    assert len(changing_link["asks"]) == 1
    # A minute later: "changed since?" — no, so the copy stays as it was
    c.paperpile["fetched"] -= citations.CHECK_EVERY + 1
    c._paperpile_items()
    assert changing_link["asks"][-1] == changing_link["modified"] and c.paperpile["changed"] == first
    # A new paper in Paperpile: the next check downloads it
    changing_link["body"] = BIB + "@article{New2026-ef, title={A new one}, author={New, Nina}, journal={J}, year={2026}}\n"
    changing_link["modified"] = "Fri, 13 Nov 2026 11:00:00 GMT"
    c.paperpile["fetched"] -= citations.CHECK_EVERY + 1
    assert len(c._paperpile_items()) == 3
    # Update Now: always a full download, and the state for the Sources dialog
    st = c.refresh()
    assert changing_link["asks"][-1] is None and st["paperpileCount"] == 3 and st["paperpileChanged"] and not st["paperpileError"]
    # A web page instead of BibTeX (a sign-in page): the last good copy stays, and why is said
    changing_link["html"] = True
    st = c.refresh()
    assert st["paperpileCount"] == 3 and "web page, not a BibTeX file" in st["paperpileError"]


def test_zotero_local_api(monkeypatch):
    """Zotero 7's local API, as it answers: each item's CSL JSON as JSON text holding a list of
    one; the same paper entered twice is listed once, with a key that stays the same."""
    item = {"type": "article-journal", "title": "Leaf curl spreads through birch seedlings",
            "author": [{"family": "Hallett", "given": "Vera"}, {"family": "Ostrow", "given": "Mira"}, {"family": "Aldous", "given": "Sally"}],
            "issued": {"date-parts": [[2019]]}, "container-title": "Evolution Letters", "DOI": "10.5555/evl.2019.121"}

    def entry(key, csl, kind="journalArticle"):
        return {"key": key, "data": {"itemType": kind}, "csljson": json.dumps([{**csl, "id": f"http://zotero.org/users/1/items/{key}"}])}
    answer = [entry("U86WRY3C", item), entry("WIGX6D4Q", item), entry("ATTACH01", {"title": "PDF"}, "attachment")]

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            body = json.dumps(answer if "q=" in self.path else answer[:1]).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        from prose import citations
        monkeypatch.setattr(citations, "ZOTERO", f"http://127.0.0.1:{srv.server_address[1]}/api")
        c = citations.Citations(lambda: {})
        assert c.zotero_status() == "connected"
        found = c.zotero_search("Hallett 2019")
        assert len(found) == 1 and found[0]["source"] == "Zotero" and found[0]["csl"]["DOI"] == "10.5555/evl.2019.121"
        assert found[0]["key"] == citations.zotero_key(item) and found[0]["key"].startswith("hallett2019leaf-")
        assert found[0]["authors"] == "Hallett et al." and found[0]["year"] == "2019"
    finally:
        srv.shutdown()
    # The web API's shape (the item itself) reads the same
    from prose.citations import zotero_csl
    assert zotero_csl(item) == item and zotero_csl("not json") == {} and zotero_csl([]) == {}


# Searching (22 Nov 2026): the searches that missed in a real Paperpile library, and the
# same rules as the document's own references (editor/tests/citesearch.test.mjs)
ENTRIES = [
    {"id": "Bradai2019-yf", "title": "Somatic embryogenesis in olive", "container-title": "Sci. Hortic. (Amsterdam)",
     "author": [{"family": "Bradaï", "given": "Fatiha"}, {"family": "Sánchez-Romero", "given": "Carolina"}], "issued": {"date-parts": [[2019]]}},
    {"id": "DAmico2022", "title": "Genetic diversity of hazel", "author": [{"family": "D’Amico-Ferrante", "given": "Lucia"}],
     "issued": {"date-parts": [[2022]]}, "DOI": "10.5555/hr.2022.001"},
    {"id": "Ost2012", "title": "Growth rings in 21 birch trees", "container-title": "Journal of Tree Cell Studies",
     "author": [{"family": "Ost-Halvorsen"}, {"family": "Fjellerød"}, {"family": "Bøllingsen-Vik"}], "issued": {"date-parts": [[2012]]}},
    {"id": "Wang2019", "title": "Climate and lipid profiles", "author": [{"family": "Wang"}], "issued": {"date-parts": [[2019]]}},
    {"id": "Li2020", "title": "Leaf development", "author": [{"family": "Li", "given": "Wei"}, {"family": "Zhu"}],
     "issued": {"date-parts": [[2020]]}, "container-title": "Ann. Bot."},
]


def _searcher(monkeypatch, paperpile=ENTRIES, zotero=()):
    from prose import citations
    c = citations.Citations(lambda: {})
    monkeypatch.setattr(c, "_paperpile_items", lambda force=False: list(paperpile))
    monkeypatch.setattr(c, "_bib_items", lambda: [])
    monkeypatch.setattr(c, "zotero_search", lambda q, limit=25: [])
    monkeypatch.setattr(c, "_zotero_library", lambda: list(zotero))
    return c


def test_search_finds_what_it_missed(monkeypatch):
    c = _searcher(monkeypatch)
    keys = lambda q: [r["key"] for r in c.search(q)]   # noqa: E731
    for q in ("Bradai", "Sanchez-Romero", "sanchez", "Carolina Sanchez", "Bradaï, 2019", "Bradai et al. 2019",
              "olive embryo", "Sci Hortic", "2019 bradai"):
        assert keys(q) == ["Bradai2019-yf"], q
    assert keys("Fjellerod") == keys("Bollingsen") == keys("cell birch") == ["Ost2012"]
    assert keys("D'Amico") == keys("damico") == keys("https://doi.org/10.5555/hr.2022.001") == ["DAmico2022"]
    assert keys("(Li and Zhu, 2020)") == ["Li2020"]
    # (the paper by Li before those with "li" inside a word)
    assert keys("li")[0] == "Li2020" and "Wang2019" in keys("li")
    assert keys("nothing like it") == [] and keys("  ") == []


def test_search_looks_in_zoteros_whole_library(monkeypatch):
    """Zotero's own search looks only in titles, names and years, word for word; prose searches
    its copy of the library the same way as the others, keyed as Zotero's papers are."""
    from prose import citations
    item = {"type": "article-journal", "title": "Leaf curl in birches", "author": [{"family": "Hallett"}],
            "issued": {"date-parts": [[2019]]}, "container-title": "Evolution Letters", "DOI": "10.5555/evl.2019.121"}
    c = _searcher(monkeypatch, paperpile=[], zotero=[{**item, "id": citations.zotero_key(item)}])
    got = c.search("evolution letters")
    assert [r["source"] for r in got] == ["Zotero"] and got[0]["key"] == citations.zotero_key(item)
    # (Zotero's own answer and prose's copy: the paper once)
    monkeypatch.setattr(c, "zotero_search", lambda q, limit=25: [citations.summary({**item, "id": citations.zotero_key(item)}, "Zotero")])
    assert len(c.search("hallett")) == 1


def test_zotero_library_read_in_the_background_when_it_changes(monkeypatch):
    from prose import citations
    c = citations.Citations(lambda: {})
    calls = {"items": 0}
    version = {"v": "5"}
    monkeypatch.setattr(c, "_zotero_version", lambda: version["v"])

    def items():
        calls["items"] += 1
        return [{"title": f"read {calls['items']}"}]
    monkeypatch.setattr(c, "zotero_items", items)
    monkeypatch.setattr(threading, "Thread", lambda target, daemon=True: type("T", (), {"start": lambda self: target()})())
    assert c._zotero_library()[0]["title"] == "read 1"
    assert c._zotero_library()[0]["title"] == "read 1" and calls["items"] == 1   # (looked a moment ago)
    c.zotero["checked"] = 0
    assert c._zotero_library()[0]["title"] == "read 1" and calls["items"] == 1   # (the same version)
    c.zotero["checked"] = 0
    version["v"] = "6"
    assert c._zotero_library()[0]["title"] == "read 2"


def test_prose_and_labapp_make_the_same_zotero_key_for_every_item():
    """Final review S1: archive finds a document's references by the keys prose would have given them
    (labapp keys.prose_zotero_key, "must stay equal to prose's"). The same key for every item here,
    capitals, prefixes, characters outside ASCII and no DOI included; and the keys of 0.1.0 kept."""
    from prose._labapp.references import keys
    from prose.citations import zotero_key
    base = {"type": "article-journal", "title": "Leaf shape in coastal grasses", "author": [{"family": "Smith", "given": "Jane"}],
            "issued": {"date-parts": [[2019]]}}
    dois = ["10.5555/jcb.2019.101", "10.5555/JCB.2019.101", "https://doi.org/10.5555/jcb.2019.101", " 10.5555/jcb.2019.101 ",
            "10.5555/\u212acb.2019.101", "10.5555/kcb.2019.101", "10.5555/\u00c9cb", "10.5555/\u00e9cb", "10.5555/j\u0441b", "   ", "", None]
    items = [{**base, "DOI": d} for d in dois] + [
        {**base, "title": "\u00dcber Bl\u00e4tter"}, {**base, "title": "\u00dcBER BL\u00c4TTER"}, {**base, "issued": None},
        {**base, "title": "  Leaf  "}, {"type": "book"}, {"title": "Only a title"}]
    assert [zotero_key(it) for it in items] == [keys.prose_zotero_key(it) for it in items]
    # (0.1.0's key for an ASCII DOI, unchanged: capitals and spaces folded as ever)
    assert zotero_key(items[0]) == zotero_key(items[1]) == zotero_key(items[3])

