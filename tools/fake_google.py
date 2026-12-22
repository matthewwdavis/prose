"""A stand-in for Google, as far as prose talks to it (prose/gdrive.py), for the tests and the
self-test: the sign-in's token server, Drive v3 (resumable uploads, files.get, .update, .export and
.download, operations, comments) and Docs' documents.get. Written from Google's documentation (Dec
2026): the sizes it allows, its status codes and its names for errors. It is strict where Google's
documents are (pieces a multiple of 256 KB, the single-request upload only to 5 MB, the sign-in
wanted), so a mistake fails here first. It is not Google: what Google really does stays to be tried.

    g = FakeGoogle().start()
    g.use(gdrive)          gdrive's addresses pointed here (returns what puts them back)
    g.files["F1"]          {"name", "data", "modified", "comments", "trashed", "by"}
    g.trouble = {"revoked": True, ...}      what goes wrong: see TROUBLE
    g.stop()
"""
from __future__ import annotations

import http.server
import json
import re
import threading
import time
import urllib.parse

KB256 = 256 * 1024
EXPORT_LIMIT = 10 * 1024 * 1024
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
GDOC = "application/vnd.google-apps.document"
CLIENT = {"installed": {"client_id": "not-a-real-client.example", "client_secret": "not-a-real-secret", "project_id": "made-up-project"}}

TROUBLE = """
revoked       the refresh token isn't taken (invalid_grant)
stale         that many requests answered 401 (an access token that ran out)
policy        403 domainPolicy, a university's administrator
api_off       403 accessNotConfigured, the Drive API not enabled
full          403 storageQuotaExceeded
busy          that many requests answered 503
rate          that many requests answered 403 rateLimitExceeded
drop          that many upload pieces cut off half-way, the first 256 KBs of each kept
lost_session  that many upload sessions forgotten after their first piece (404)
lost_answer   that many finished uploads whose answer never arrives
too_large     uploads answered 413
no_long       files.download fails too
no_comments   comments.list refused
untick        the sign-in given without Drive's permission
"""


class FakeGoogle:
    def __init__(self, export_limit: int = EXPORT_LIMIT):
        self.export_limit = export_limit
        self.files: dict = {}
        self.sessions: dict = {}
        self.jobs: dict = {}
        self.trouble: dict = {}
        self.seen: list = []          # (method, path, Authorization, bytes of the body)
        self.docs: dict = {}          # documents.get's answers, by id (none: Docs API not enabled)
        self.token, self.n = "made-up-pass-1", 0
        self.token_extra: dict = {}
        self.clock = time.time()
        self.lock = threading.RLock()

    # what a co-author does there
    def now(self) -> str:
        self.clock += 1
        return time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(self.clock))

    def edit(self, fid: str, data: bytes | None = None, by: str = "Ana", later: float = 600, comments: int = 0) -> None:
        self.clock += later
        f = self.files[fid]
        f.update(modified=self.now(), by=by, comments=f["comments"] + comments, **({"data": data} if data is not None else {}))

    def start(self) -> "FakeGoogle":
        fake = self

        class Handler(_Handler):
            google = fake
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.base = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        return self

    def stop(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    def use(self, gdrive):
        """gdrive's addresses pointed at this; returns a function that puts them back."""
        new = {"API": self.base, "DOCS_API": self.base, "TOKEN_URL": self.base + "/token", "AUTH_URL": self.base + "/auth", "PAUSE": 0.01}
        old = {k: getattr(gdrive, k) for k in new}
        for k, v in new.items():
            setattr(gdrive, k, v)
        return lambda: [setattr(gdrive, k, v) for k, v in old.items()]

    def browser(self, url: str) -> bool:
        """The person in the browser, agreeing: Google's page sends the code back to prose's port."""
        import urllib.request
        q = {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlparse(url).query).items()}
        assert q["code_challenge_method"] == "S256" and "https://www.googleapis.com/auth/drive.file" in q["scope"].split()
        back = f"{q['redirect_uri']}/?" + urllib.parse.urlencode({"code": "made-up-code", "state": q["state"]})
        threading.Thread(target=lambda: urllib.request.urlopen(back, timeout=10).read(), daemon=True).start()
        return True

    def take(self, what: str) -> bool:
        """One of a trouble's times used up (True: forever)."""
        with self.lock:
            n = self.trouble.get(what)
            if n is True:
                return True
            if n:
                self.trouble[what] = n - 1
                return True
            return False


class _Handler(http.server.BaseHTTPRequestHandler):
    google: FakeGoogle
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def answer(self, data=None, code: int = 200, headers: dict | None = None, raw: bytes | None = None):
        body = raw if raw is not None else (b"" if data is None else json.dumps(data).encode())
        self.send_response(code)
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def no(self, code: int, reason: str, message: str):
        self.answer({"error": {"errors": [{"domain": "global", "reason": reason, "message": message}], "code": code, "message": message}}, code)

    def body(self) -> bytes:
        return self.rfile.read(int(self.headers.get("Content-Length") or 0))

    def do_GET(self):   # noqa: N802
        self.handle_one("GET")

    def do_POST(self):   # noqa: N802
        self.handle_one("POST")

    def do_PATCH(self):   # noqa: N802
        self.handle_one("PATCH")

    def do_PUT(self):   # noqa: N802
        self.handle_one("PUT")

    def handle_one(self, method: str):
        g = self.google
        url = urllib.parse.urlparse(self.path)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
        if method == "PUT" and q.get("upload_id"):
            return self.piece(q["upload_id"])
        data = self.body()
        g.seen.append((method, self.path, self.headers.get("Authorization"), data))
        if url.path == "/token":
            return self.sign_in({k: v[0] for k, v in urllib.parse.parse_qs(data.decode()).items()})
        if self.headers.get("Authorization") != f"Bearer {g.token}" or g.take("stale"):
            return self.no(401, "authError", "Invalid Credentials")
        if url.path == "/oauth2/v3/userinfo":
            return self.answer({"email": "someone@example.org"})
        for name, args in (("api_off", (403, "accessNotConfigured", "Google Drive API has not been used in project 1234 before or it is disabled.")),
                           ("policy", (403, "domainPolicy", "The domain administrators have disabled Drive apps.")),
                           ("busy", (503, "backendError", "Service Unavailable")),
                           ("rate", (403, "userRateLimitExceeded", "User Rate Limit Exceeded"))):
            if g.take(name):
                return self.no(*args)
        if url.path.startswith("/upload/drive/v3/files"):
            return self.upload(method, url.path, q, data)
        if m := re.fullmatch(r"/drive/v3/operations/(\w+)", url.path):
            return self.operation(m.group(1))
        if m := re.fullmatch(r"/v1/documents/(\w+)", url.path):
            return self.answer(g.docs[m.group(1)]) if m.group(1) in g.docs else self.no(403, "accessNotConfigured", "Google Docs API has not been used in project 1234 before or it is disabled.")
        if m := re.fullmatch(r"/made/(\w+)(/there)?", url.path):   # (a download link: "initially return a redirect")
            if not m.group(2):
                return self.answer(None, 302, {"Location": f"{g.base}/made/{m.group(1)}/there"})
            return self.answer(raw=g.files[m.group(1)]["data"])
        if m := re.fullmatch(r"/drive/v3/files/(\w+)(/\w+)?", url.path):
            return self.file(method, m.group(1), m.group(2), q, data)
        self.no(404, "notFound", "Not found")

    def sign_in(self, f: dict):
        g = self.google
        if f.get("client_id") != CLIENT["installed"]["client_id"] or f.get("client_secret") != CLIENT["installed"]["client_secret"]:
            return self.answer({"error": "invalid_client", "error_description": "The OAuth client was not found."}, 401)
        scope = "openid https://www.googleapis.com/auth/userinfo.email" + ("" if g.trouble.get("untick") else " https://www.googleapis.com/auth/drive.file")
        g.n += 1
        if f.get("grant_type") == "authorization_code":
            if f.get("code") != "made-up-code" or not f.get("code_verifier"):
                return self.answer({"error": "invalid_grant"}, 400)
            g.trouble.pop("revoked", None)
            g.token = f"made-up-pass-{g.n}"
            return self.answer({"access_token": g.token, "refresh_token": f"made-up-refresh-{g.n}", "expires_in": 3600, "scope": scope, **g.token_extra})
        if g.trouble.get("revoked"):
            return self.answer({"error": "invalid_grant", "error_description": "Token has been expired or revoked."}, 400)
        g.token = f"made-up-pass-{g.n}"
        self.answer({"access_token": g.token, "expires_in": 3600, "scope": scope})

    def upload(self, method: str, path: str, q: dict, data: bytes):
        g = self.google
        if g.trouble.get("full"):
            return self.no(403, "storageQuotaExceeded", "The user's Drive storage quota has been exceeded.")
        fid = path.removeprefix("/upload/drive/v3/files").strip("/") or None
        if (method == "PATCH") != bool(fid) or (fid and fid not in g.files):
            return self.no(404, "notFound", f"File not found: {fid}.")
        if q.get("uploadType") != "resumable":
            return self.no(413 if len(data) > 5 * 1024 * 1024 else 400, "uploadTooLarge", "Only a resumable upload is taken here.")
        meta, size = json.loads(data or b"{}"), int(self.headers.get("X-Upload-Content-Length") or 0)
        if meta.get("mimeType") != GDOC or self.headers.get("X-Upload-Content-Type") != DOCX or (not fid and not meta.get("name")):
            return self.no(400, "badRequest", "Not a Word file to make a Google Doc of.")
        if g.trouble.get("too_large"):
            return self.no(413, "uploadTooLarge", "Request Entity Too Large")
        g.n += 1
        sid = f"session{g.n}"
        g.sessions[sid] = {"size": size, "got": bytearray(), "file": fid, "name": meta.get("name"), "made": None, "pieces": 0}
        self.answer(None, 200, {"Location": f"{g.base}/upload/drive/v3/files?uploadType=resumable&upload_id={sid}"})

    def piece(self, sid: str):
        g = self.google
        s, said = g.sessions.get(sid), self.headers.get("Content-Range") or ""
        n = int(self.headers.get("Content-Length") or 0)
        g.seen.append(("PUT", self.path, self.headers.get("Authorization"), said.encode()))
        if s is None or (s["pieces"] and g.take("lost_session")):
            g.sessions.pop(sid, None)
            self.rfile.read(n)
            return self.no(404, "notFound", "Upload session not found")
        if said == f"bytes */{s['size']}":
            return self.answer(s["made"]) if s["made"] else self.more(s)
        m = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)", said)
        a, b, size = map(int, m.groups()) if m else (-1, -1, -1)
        if not m or size != s["size"] or b - a + 1 != n or a != len(s["got"]) or (b + 1 != size and n % KB256):
            self.rfile.read(n)
            return self.no(400, "badRequest", f"Failed to parse Content-Range header: {said}")
        if g.take("drop"):
            s["got"] += self.rfile.read(n // 2 // KB256 * KB256)
            self.close_connection = True
            self.connection.close()
            return None
        left = n
        while left:
            block = self.rfile.read(min(left, 64 * 1024))
            if not block:   # (prose stopped: Cancel)
                self.close_connection = True
                return None
            s["got"] += block
            left -= len(block)
        s["pieces"] += 1
        if len(s["got"]) < size:
            return self.more(s)
        fid = s["file"] or f"FILE{len(g.files) + 1}"
        f = g.files.setdefault(fid, {"name": s["name"], "comments": 0, "trashed": False, "can_change": True})
        f.update(data=bytes(s["got"]), modified=g.now(), by=None)
        s["made"] = {"id": fid, "name": f["name"], "webViewLink": f"https://docs.google.com/document/d/{fid}/edit", "modifiedTime": f["modified"]}
        if g.take("lost_answer"):
            self.close_connection = True
            self.connection.close()
            return None
        return self.answer(s["made"])

    def more(self, s: dict):
        self.answer(None, 308, {"Range": f"bytes=0-{len(s['got']) - 1}"} if s["got"] else {})

    def operation(self, name: str):
        job = self.google.jobs[name]
        job["asked"] += 1
        if job["asked"] < 2:
            return self.answer({"name": name})
        self.answer({"name": name, "done": True, "response": {"@type": "type.googleapis.com/google.apps.drive.v3.DownloadFileResponse", "downloadUri": f"{self.google.base}/made/{job['file']}"}})

    def file(self, method: str, fid: str, what: str | None, q: dict, data: bytes):
        g = self.google
        f = g.files.get(fid)
        if f is None:
            return self.no(404, "notFound", f"File not found: {fid}.")
        if method == "PATCH" and not what:
            f["trashed"] = bool(json.loads(data).get("trashed", f["trashed"]))
            return self.answer({"id": fid})
        if method == "GET" and not what:
            return self.answer({"name": f["name"], "modifiedTime": f["modified"], "trashed": f["trashed"], "capabilities": {"canModifyContent": f["can_change"]},
                                "webViewLink": f"https://docs.google.com/document/d/{fid}/edit",
                                "exportLinks": {DOCX: f"https://docs.google.com/feeds/download/documents/export/Export?id={fid}&exportFormat=docx"},
                                "lastModifyingUser": {"displayName": f["by"] or "Someone", "me": not f["by"]}})
        if method == "GET" and what == "/comments":
            if "fields" not in q or g.trouble.get("no_comments"):
                return self.no(400, "required", "The 'fields' parameter is required for this method.")
            at = int(q.get("pageToken") or 0)
            here = min(f["comments"] - at, int(q.get("pageSize") or 20))
            return self.answer({"comments": [{"id": f"C{at + i}"} for i in range(here)], **({"nextPageToken": str(at + here)} if at + here < f["comments"] else {})})
        if method == "GET" and what == "/export":
            if len(f["data"]) > g.export_limit:
                return self.no(403, "exportSizeLimitExceeded", "This file is too large to be exported.")
            return self.answer(raw=f["data"], headers={"Content-Type": DOCX})
        if method == "POST" and what == "/download":
            if g.trouble.get("no_long"):
                return self.no(403, "exportSizeLimitExceeded", "This file is too large to be exported.")
            name = f"job{len(g.jobs) + 1}"
            g.jobs[name] = {"file": fid, "asked": 0}
            return self.answer({"name": name})
        return self.no(400, "badRequest", "Not a request this stand-in knows")
