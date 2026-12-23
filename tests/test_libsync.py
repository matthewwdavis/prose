"""Zotero and Paperpile kept in step: which papers each lacks (DOI, else title and year), Paperpile's
own entries into Zotero's importer (a bad one doesn't stop the rest), Zotero's own export into a file
for Paperpile, and nothing removed. Zotero and Paperpile are stand-ins served locally."""
import http.server
import json
import os
import threading
import time
from urllib.parse import parse_qs, urlparse

import pytest

PAPERPILE_BIB = """@article{Shared2020-aa,
  title = {A paper both libraries have},
  author = {Shared, Sam}, journal = {J}, year = {2020}, doi = {10.1/both}
}
@article{OnlyPP2021-bb,
  title = {Only in Paperpile},
  author = {Pile, Paula}, journal = {J}, year = {2021}, doi = {10.1/pp-only}
}
@article{Broken2022-cc,
  title = {BROKEN entry that Zotero refuses},
  author = {Bad, Bob}, journal = {J}, year = {2022}
}
@article{NoDoi2019-dd,
  title = {Matched by its title: Zotero's copy has no DOI},
  author = {Title, Tim}, journal = {J}, year = {2019}, doi = {10.1/title-match}
}
"""


def zot(key, csl, kind="journalArticle"):
    return {"key": key, "data": {"itemType": kind}, "csljson": json.dumps([csl])}


ZOTERO = [
    zot("AAAA1111", {"type": "article-journal", "title": "A paper both libraries have", "DOI": "https://doi.org/10.1/BOTH",
                     "author": [{"family": "Shared"}], "issued": {"date-parts": [[2020]]}}),
    zot("BBBB2222", {"type": "article-journal", "title": "Matched by its title — Zotero's copy has no DOI!",
                     "author": [{"family": "Title"}], "issued": {"date-parts": [[2019]]}}),
    zot("CCCC3333", {"type": "article-journal", "title": "Only in Zotero", "DOI": "10.1/z-only",
                     "author": [{"family": "Otero"}], "issued": {"date-parts": [[2023]]}}),
    zot("DDDD4444", {"type": "webpage", "title": "A web page only in Zotero", "issued": {"date-parts": [[2024]]}}),
    zot("NOTE0001", {"title": "a note"}, "note"),
]


def test_compare():
    from prose.libsync import compare
    pp = [{"id": "a", "title": "Same paper", "DOI": "10.1/X"}, {"id": "b", "title": "Lacking in Zotero", "DOI": "10.1/y"},
          {"id": "c", "title": "No DOI here", "issued": {"date-parts": [[2020]]}}, {"id": "a2", "title": "Same paper", "DOI": "10.1/x"},
          {"id": "e", "title": ""}]
    z = [{"title": "Same paper", "DOI": "doi:10.1/x"}, {"title": "no doi HERE", "issued": {"date-parts": [[2020]]}},
         {"title": "Lacking in Paperpile", "DOI": "10.1/z", "_zotero_key": "K1"}]
    d = compare(pp, z)
    assert d["both"] == 2 and [i["id"] for i in d["to_zotero"]] == ["b"] and d["skipped"] == ["e"]
    assert [i["_zotero_key"] for i in d["to_paperpile"]] == ["K1"]


def test_a_doi_folds_its_ascii_letters_only():
    """A DOI matched between libraries in any case, but never with a character outside ASCII folded into a
    plain one (labapp ids.ascii_lower): the Kelvin sign is another DOI."""
    from prose.libsync import doi
    assert doi({"DOI": "https://doi.org/10.5555/ABC.1"}) == "10.5555/abc.1"
    assert doi({"DOI": "10.5555/\u212aAB.1"}) == "10.5555/\u212aab.1" != doi({"DOI": "10.5555/KAB.1"})
    assert doi({"URL": "https://example.org/doi/10.5555/XY.2"}) == "10.5555/xy.2"


def test_bibtex_entries():
    from prose.libsync import bibtex_entries
    got = bibtex_entries(PAPERPILE_BIB)
    assert list(got) == ["Shared2020-aa", "OnlyPP2021-bb", "Broken2022-cc", "NoDoi2019-dd"]
    assert got["OnlyPP2021-bb"].startswith("@article{OnlyPP2021-bb,") and "Only in Paperpile" in got["OnlyPP2021-bb"]


@pytest.fixture()
def services(tmp_path, monkeypatch):
    """Stand-ins: Paperpile's BibTeX link, and Zotero's local API and connector."""
    seen = {"imports": []}

    class Handler(http.server.BaseHTTPRequestHandler):
        def reply(self, code, body, kind="application/json"):
            data = body.encode() if isinstance(body, str) else body
            self.send_response(code)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            u = urlparse(self.path)
            q = parse_qs(u.query)
            if u.path == "/paperpile.bib":
                return self.reply(200, PAPERPILE_BIB, "application/x-bibtex")
            if u.path == "/api/users/0/items/top":
                start = int(q.get("start", ["0"])[0])
                return self.reply(200, json.dumps(ZOTERO[start:start + 100]))
            if u.path == "/api/users/0/items" and q.get("format") == ["bibtex"]:
                keys = q["itemKey"][0].split(",")
                return self.reply(200, "".join(f"@article{{zotero_{k},\n  title = {{From Zotero {k}}}\n}}\n" for k in keys), "text/plain")
            if u.path == "/api/users/0/items":
                return self.reply(200, "[]")
            return self.reply(404, "no")

        def do_POST(self):
            body = self.rfile.read(int(self.headers.get("Content-Length", "0"))).decode()
            if self.path == "/connector/getSelectedCollection":
                return self.reply(200, json.dumps({"libraryName": "My Library", "name": "From Paperpile", "id": 7}))
            if self.path.startswith("/connector/import"):
                # As Zotero does: each import needs a save session of its own
                session = parse_qs(urlparse(self.path).query).get("session", [None])[0]
                if not session or session in seen.setdefault("sessions", set()):
                    return self.reply(409, json.dumps({"error": "SESSION_EXISTS"}))
                seen["sessions"].add(session)
                if "BROKEN" in body:
                    return self.reply(500, "translation failed")
                seen["imports"].append(body)
                return self.reply(201, json.dumps([{"title": "x"}] * body.count("@article")))
            return self.reply(404, "no")

        def log_message(self, *a):
            pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.app.api
    import prose.citations
    import prose.constants
    import prose.libsync
    import prose.recovery
    import prose.versions
    import prose.workspace
    for m in (prose.constants, prose.workspace, prose.recovery, prose.versions, prose.citations, prose.libsync, prose.app.api):
        importlib.reload(m)
    monkeypatch.setattr(prose.citations, "ZOTERO", f"{base}/api")
    monkeypatch.setattr(prose.libsync, "CONNECTOR", f"{base}/connector")
    api = prose.app.api.Api()
    api.prefs_set({"paperpile_url": f"{base}/paperpile.bib"})
    seen["api"] = api
    yield seen
    srv.shutdown()


def test_sync(services, tmp_path):
    api = services["api"]
    plan = api.library_compare()
    assert (plan["both"], plan["toZotero"], plan["toPaperpile"]) == (2, 2, 2)
    assert plan["target"] == "From Paperpile (in My Library)" and plan["someToZotero"][0].startswith("Pile 2021 ·")
    out = str(tmp_path / "for-paperpile.bib")
    job = api.library_sync_start(out)
    for _ in range(200):
        st = api.export_status(job["job"])
        if st["done"]:
            break
        time.sleep(0.05)
    r = st["result"]
    # Into Zotero: Paperpile's own entry; the one Zotero refuses is tried alone and named, the rest go in
    assert r["addedToZotero"] == 1 and r["failed"] == ["@article{Broken2022-cc,"]
    assert any("@article{OnlyPP2021-bb," in body and "Only in Paperpile" in body for body in services["imports"])
    # Into a file for Paperpile: Zotero's own export of the two papers Paperpile lacks (not the note)
    text = open(out).read()
    assert "zotero_CCCC3333" in text and "zotero_DDDD4444" in text and "NOTE0001" not in text and r["file"] == out
    assert not os.path.exists(out + ".tmp")


def test_zotero_closed_is_known_at_once(monkeypatch):
    """Nothing on Zotero's port: None straight away, without waiting for the connection to be
    refused (Windows takes about 2 s to refuse one on a closed local port, and Add by DOI's box
    waits for this)."""
    import socket

    import prose.libsync
    with socket.socket() as s:   # (a port nothing listens on)
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    monkeypatch.setattr(prose.libsync, "CONNECTOR", f"http://127.0.0.1:{port}/connector")
    asked = []
    monkeypatch.setattr(prose.libsync, "_connector", lambda *a, **k: asked.append(a) or (200, b"{}"))
    t = time.monotonic()
    assert prose.libsync.zotero_target() is None
    assert time.monotonic() - t < 1 and asked == []
