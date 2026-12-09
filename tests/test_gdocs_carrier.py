"""A document through Google Docs with archive's Google Docs add-on and back (Bring Back from Google
Docs): Google's Word file keeps the citations as the carrier's links (read back as citations, as
test_word_carrier checks) and the add-on's reference list as ordinary paragraphs, which prose
leaves out by asking the Docs API where the add-on's named range "archive-bibliography" is."""
import http.server
import json
import os
import re
import threading
import zipfile

import pytest

from test_word_carrier import CITATION_CARRIER, REFS, api, cites, export, needs_carrier, text_of, word_into  # noqa: F401  (the fixture too)

BIB = ["1.\tSmith, A. Roots in dry soil. J Plants (2020).", "2.\tJones, B. A book on leaves. (P, 2019)."]


def through_google(path, out, bibliography=BIB):
    """prose's Word file as Google gives it back after the add-on worked on it: the controls and the
    part gone, the links kept, the add-on's reference list (in place of prose's) as plain paragraphs
    at the end."""
    from prose import wordimport
    mine = path + ".nobib.docx"
    if wordimport.strip_carrier_bibliography(path, mine):
        path = mine
    with zipfile.ZipFile(path) as z, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as o:
        for i in z.infolist():
            if i.filename.startswith("customXml/"):
                continue
            data = z.read(i.filename)
            if i.filename == "word/document.xml":
                xml = data.decode()
                xml = re.sub(r"<w:sdt><w:sdtPr>.*?</w:sdtPr><w:sdtContent>", "", xml, flags=re.S).replace("</w:sdtContent></w:sdt>", "")
                paras = "".join(f'<w:p><w:r><w:t xml:space="preserve">{t.split(chr(9))[0]}</w:t></w:r><w:r><w:tab/></w:r>'
                                f'<w:r><w:t xml:space="preserve">{t.split(chr(9))[1].replace("&", "&amp;")}</w:t></w:r></w:p>' for t in bibliography)
                xml = xml.replace("<w:sectPr", paras + "<w:sectPr", 1)
                data = xml.encode()
            o.writestr(i, data)


class Google(http.server.BaseHTTPRequestHandler):
    docx = b""
    doc = {}
    seen = []

    def do_GET(self):   # noqa: N802
        Google.seen.append(self.path)
        if self.path.startswith("/drive/v3/files/FILE1/export"):
            self.send_response(200)
            self.end_headers()
            self.wfile.write(Google.docx)
            return
        if self.path.startswith("/drive/v3/files/FILE1"):
            return self._json({"name": "Leaf area", "modifiedTime": "2026-12-08T10:00:00Z", "lastModifyingUser": {"displayName": "Nora"}})
        if self.path.startswith("/v1/documents/FILE1"):
            if Google.doc is None:
                return self._json({"error": {"code": 403, "message": "Google Docs API has not been used in project"}}, 403)
            return self._json(Google.doc)
        self._json({}, 404)

    def _json(self, data, code=200):
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


@pytest.fixture()
def google(monkeypatch):
    from prose import gdrive
    server = http.server.HTTPServer(("127.0.0.1", 0), Google)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    monkeypatch.setattr(gdrive, "API", base)
    monkeypatch.setattr(gdrive, "DOCS_API", base)
    monkeypatch.setattr(gdrive, "_token", lambda: "tok")
    Google.seen = []
    yield gdrive
    server.shutdown()


def docs_api(text_before, bibliography=BIB):
    """documents.get's answer (the fields prose asks for): the body's paragraphs with their indexes,
    the add-on's named range over the reference list."""
    content = [{"startIndex": 0, "endIndex": 1, "sectionBreak": {}}]
    at = 1
    for t in [text_before, *bibliography, ""]:
        end = at + len(t) + 1
        content.append({"startIndex": at, "endIndex": end, "paragraph": {"elements": [{"textRun": {"content": t + "\n"}}]}})
        at = end
    first = content[2]["startIndex"]
    last = content[1 + len(bibliography)]["endIndex"]
    return {"namedRanges": {"archive-bibliography": {"name": "archive-bibliography", "namedRanges": [
        {"namedRangeId": "kix.1", "name": "archive-bibliography", "ranges": [{"startIndex": first, "endIndex": last}]}]}},
        "body": {"content": content}}


@needs_carrier
def test_bring_back_leaves_out_the_add_ons_bibliography_and_keeps_live_citations(api, google, tmp_path):  # noqa: F811
    path = export(api, tmp_path)
    back_file = str(tmp_path / "google.docx")
    through_google(path, back_file)
    Google.docx = open(back_file, "rb").read()
    Google.doc = docs_api("Plants grow (Smith 2020).")
    assert google.bibliography_texts("FILE1") == BIB
    doc_id = api.new_document()["docId"]
    got = api.google_fetch(doc_id, "FILE1")
    assert any(p.startswith("/v1/documents/FILE1?fields=") for p in Google.seen)
    back = word_into(api, got["path"], [REFS[0]])
    assert [[c[0] for c in cite] for cite in cites(back["pandoc"])] == [["smith2020"], ["jones2019"], ["smith2020", "jones2019"]]
    text = text_of(back["pandoc"])
    assert "Roots in dry soil. J Plants" not in text and "A book on leaves. (P" not in text
    assert not os.path.exists(got["path"] + ".tmp")


@needs_carrier
def test_without_the_docs_api_the_list_stays_and_the_citations_still_come_back(api, google, tmp_path):  # noqa: F811
    path = export(api, tmp_path)
    back_file = str(tmp_path / "google.docx")
    through_google(path, back_file)
    Google.docx = open(back_file, "rb").read()
    Google.doc = None   # (the Docs API not switched on in the person's Google project)
    assert google.bibliography_texts("FILE1") == []
    got = api.google_fetch(api.new_document()["docId"], "FILE1")
    back = word_into(api, got["path"], [REFS[0]])
    assert len(cites(back["pandoc"])) == 3
    assert "Roots in dry soil. J Plants" in text_of(back["pandoc"])


def test_strip_paragraphs_only_takes_the_list_out_when_it_is_all_there(tmp_path):
    from prose import wordimport
    src = str(tmp_path / "a.docx")
    body = "".join(f"<w:p><w:r><w:t>{t}</w:t></w:r></w:p>" for t in ["Intro.", "A &amp; B", "C"])
    with zipfile.ZipFile(src, "w") as z:
        z.writestr("word/document.xml", f'<w:document xmlns:w="w"><w:body>{body}<w:sectPr/></w:body></w:document>')
    out = str(tmp_path / "b.docx")
    assert wordimport.strip_paragraphs(src, out, ["A & B", "C"])
    with zipfile.ZipFile(out) as z:
        xml = z.read("word/document.xml").decode()
    assert "Intro." in xml and "A &amp; B" not in xml and "<w:t>C</w:t>" not in xml
    assert not wordimport.strip_paragraphs(src, str(tmp_path / "c.docx"), ["C", "A & B"])
    assert not os.path.exists(str(tmp_path / "c.docx"))
    assert not wordimport.strip_paragraphs(src, str(tmp_path / "d.docx"), [])


@pytest.mark.skipif(CITATION_CARRIER, reason="the carrier is in: the tests above")
def test_with_the_carrier_waiting_bring_back_is_as_before(api, google, tmp_path):  # noqa: F811
    """The carrier off: Bring Back asks the Docs API nothing and leaves every paragraph, the add-on's
    list too (its citations couldn't come back as citations without the carrier)."""
    path = export(api, tmp_path)
    back_file = str(tmp_path / "google.docx")
    through_google(path, back_file)
    Google.docx = open(back_file, "rb").read()
    Google.doc = docs_api("Plants grow (Smith 2020).")
    got = api.google_fetch(api.new_document()["docId"], "FILE1")
    assert not any(p.startswith("/v1/documents/") for p in Google.seen)
    back = word_into(api, got["path"], [REFS[0]])
    assert "Roots in dry soil. J Plants" in text_of(back["pandoc"])
