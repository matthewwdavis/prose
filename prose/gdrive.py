"""Google Docs, automatically (File ▸ Send to Google Docs, Bring Back from Google Docs): the document
sent to your Google Drive as a Google Doc, and fetched back as a Word file for Review ▸ Combine,
through Google's Drive API with your own Google Cloud key.

Setting it up (once, File ▸ Google Docs Setup…):
  1. In the Google Cloud console (console.cloud.google.com): a project, with the Google Drive API
     turned on (APIs & Services ▸ Library).
  2. APIs & Services ▸ OAuth consent screen: External, your own address as a test user.
  3. APIs & Services ▸ Credentials ▸ Create credentials ▸ OAuth client ID ▸ Desktop app; download its
     JSON and give it to prose.
  4. Sign In: your browser asks Google's permission, once.
prose asks only for drive.file (the files prose itself puts in your Drive, nothing else there) and
your address (to show which account is signed in). The sign-in stays on this Mac (SETTINGS_DIR/google,
readable only by you).
"""
from __future__ import annotations

import base64
import hashlib
import http.server
import json
import os
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import webbrowser

from .constants import SETTINGS_DIR

SCOPE = "https://www.googleapis.com/auth/drive.file"
AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
API = "https://www.googleapis.com"
DOCS_API = "https://docs.googleapis.com"
BIBLIOGRAPHY = "archive-bibliography"   # (archive's Google Docs add-on: the named range around its reference list)
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
GDOC = "application/vnd.google-apps.document"
UA = {"User-Agent": "prose/1.0"}


class GoogleError(Exception):
    pass


def _dir() -> str:
    d = os.path.join(SETTINGS_DIR, "google")
    os.makedirs(d, exist_ok=True)
    return d


def _write_private(path: str, data: dict) -> None:
    tmp = path + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(data, fh)
    os.replace(tmp, path)


def _read(path: str) -> dict | None:
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


# 1. The key and the sign-in
def client() -> dict | None:
    """The OAuth client (Google's "Desktop app" JSON, as downloaded): {"client_id", "client_secret"}."""
    c = _read(os.path.join(_dir(), "client.json"))
    if not c:
        return None
    c = c.get("installed") or c.get("web") or c
    return {"client_id": c.get("client_id"), "client_secret": c.get("client_secret")} if c.get("client_id") else None


def set_client(text: str) -> dict:
    """Keep the client JSON (its text, or the path of the file Google gave you)."""
    if os.path.isfile(text):
        with open(text, encoding="utf-8") as fh:
            text = fh.read()
    try:
        data = json.loads(text)
    except ValueError as exc:
        raise GoogleError("That isn't the JSON file Google gives for an OAuth client.") from exc
    inner = data.get("installed") or data.get("web") or data
    if not inner.get("client_id") or not inner.get("client_secret"):
        raise GoogleError("That file has no client ID and secret: it should be an OAuth client of type “Desktop app”.")
    _write_private(os.path.join(_dir(), "client.json"), data)
    return status()


def status() -> dict:
    tok = _read(os.path.join(_dir(), "token.json")) or {}
    return {"client": client() is not None, "signed_in": bool(tok.get("refresh_token")), "email": tok.get("email")}


def sign_out() -> dict:
    try:
        os.remove(os.path.join(_dir(), "token.json"))
    except OSError:
        pass
    return status()


def _post(url: str, fields: dict) -> dict:
    req = urllib.request.Request(url, data=urllib.parse.urlencode(fields).encode(), headers={**UA, "Content-Type": "application/x-www-form-urlencoded"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as exc:
        raise GoogleError(f"Google said no ({exc.code}): {exc.read().decode('utf-8', 'replace')[:300]}") from exc
    except urllib.error.URLError as exc:
        raise GoogleError(f"Couldn't reach Google: {exc.reason}") from exc


def sign_in(timeout: float = 240, open_browser=webbrowser.open) -> dict:
    """Google's sign-in in the browser (its own page, a code back to a port on this Mac), the tokens
    kept. PKCE, so the code is no use to anyone else."""
    c = client()
    if not c:
        raise GoogleError("Give prose your Google Cloud key first (File ▸ Google Docs Setup…).")
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    state = secrets.token_urlsafe(16)
    got: dict = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):   # noqa: N802 (http.server's name)
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            if q.get("state", [""])[0] == state:
                got["code"] = q.get("code", [None])[0]
                got["error"] = q.get("error", [None])[0]
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write("<p style='font: 15px -apple-system, sans-serif'>prose is signed in to Google. You can close this tab.</p>".encode())

        def log_message(self, *args):
            pass

    server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
    redirect = f"http://127.0.0.1:{server.server_port}"
    params = {"client_id": c["client_id"], "redirect_uri": redirect, "response_type": "code", "scope": f"{SCOPE} email",
              "code_challenge": challenge, "code_challenge_method": "S256", "state": state, "access_type": "offline", "prompt": "consent"}
    open_browser(f"{AUTH_URL}?{urllib.parse.urlencode(params)}")
    server.timeout = 1
    end = time.time() + timeout
    try:
        while "code" not in got and "error" not in got and time.time() < end:
            server.handle_request()
    finally:
        server.server_close()
    if not got.get("code"):
        raise GoogleError("Google's sign-in didn't finish" + (f": {got['error']}." if got.get("error") else " (it timed out)."))
    tok = _post(TOKEN_URL, {"client_id": c["client_id"], "client_secret": c["client_secret"], "code": got["code"], "code_verifier": verifier,
                            "grant_type": "authorization_code", "redirect_uri": redirect})
    tok["expires_at"] = time.time() + float(tok.get("expires_in", 3600)) - 60
    try:
        info = _get_json(f"{API}/oauth2/v3/userinfo", tok["access_token"])
        tok["email"] = info.get("email")
    except GoogleError:
        pass
    _write_private(os.path.join(_dir(), "token.json"), tok)
    return status()


def _token() -> str:
    path = os.path.join(_dir(), "token.json")
    tok = _read(path)
    if not tok or not tok.get("refresh_token"):
        raise GoogleError("Sign in to Google first (File ▸ Google Docs Setup…).")
    if time.time() < float(tok.get("expires_at", 0)) and tok.get("access_token"):
        return tok["access_token"]
    c = client()
    if not c:
        raise GoogleError("prose's Google Cloud key is missing: File ▸ Google Docs Setup….")
    new = _post(TOKEN_URL, {"client_id": c["client_id"], "client_secret": c["client_secret"], "refresh_token": tok["refresh_token"],
                            "grant_type": "refresh_token"})
    tok.update({"access_token": new["access_token"], "expires_at": time.time() + float(new.get("expires_in", 3600)) - 60})
    _write_private(path, tok)
    return tok["access_token"]


def _request(method: str, url: str, token: str, data: bytes | None = None, headers: dict | None = None) -> bytes:
    req = urllib.request.Request(url, data=data, method=method, headers={**UA, "Authorization": f"Bearer {token}", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.read()
    except urllib.error.HTTPError as exc:
        raise GoogleError(f"Google Drive said no ({exc.code}): {exc.read().decode('utf-8', 'replace')[:300]}") from exc
    except urllib.error.URLError as exc:
        raise GoogleError(f"Couldn't reach Google Drive: {exc.reason}") from exc


def _get_json(url: str, token: str) -> dict:
    return json.loads(_request("GET", url, token))


# 2. Sending and fetching
def upload_docx(path: str, name: str, token: str | None = None) -> dict:
    """A Word file into your Drive as a Google Doc: {"id", "link", "name"}."""
    token = token or _token()
    boundary = f"prose-{uuid.uuid4().hex}"
    meta = json.dumps({"name": name, "mimeType": GDOC}).encode()
    with open(path, "rb") as fh:
        media = fh.read()
    body = (f"--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n".encode() + meta
            + f"\r\n--{boundary}\r\nContent-Type: {DOCX}\r\n\r\n".encode() + media + f"\r\n--{boundary}--\r\n".encode())
    got = json.loads(_request("POST", f"{API}/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink", token, body,
                              {"Content-Type": f"multipart/related; boundary={boundary}"}))
    return {"id": got["id"], "name": got.get("name", name), "link": got.get("webViewLink") or f"https://docs.google.com/document/d/{got['id']}/edit"}


def fetch_docx(file_id: str, out: str, token: str | None = None) -> dict:
    """The Google Doc as a Word file (its comments, and its suggestions as tracked changes):
    {"path", "modified", "by"}."""
    token = token or _token()
    info = _get_json(f"{API}/drive/v3/files/{urllib.parse.quote(file_id)}?fields=name,modifiedTime,lastModifyingUser(displayName)", token)
    data = _request("GET", f"{API}/drive/v3/files/{urllib.parse.quote(file_id)}/export?mimeType={urllib.parse.quote(DOCX)}", token)
    with open(out, "wb") as fh:
        fh.write(data)
    return {"path": out, "modified": info.get("modifiedTime"), "by": (info.get("lastModifyingUser") or {}).get("displayName"), "name": info.get("name")}


def bibliography_texts(file_id: str, token: str | None = None) -> list:
    """The paragraphs of the reference list archive's Google Docs add-on made in the Google Doc (its
    named range "archive-bibliography", read with the Google Docs API), in order: Google's Word file
    keeps them as ordinary paragraphs, and prose makes its own list. [] when there is none, or when
    the Docs API can't be asked (it is switched on in the person's Google Cloud project, beside the
    Drive API; prose's sign-in for its own files, drive.file, is enough for it)."""
    try:
        token = token or _token()
        fields = "namedRanges,body.content(startIndex,endIndex,paragraph(elements(textRun(content))))"
        doc = _get_json(f"{DOCS_API}/v1/documents/{urllib.parse.quote(file_id)}?fields={urllib.parse.quote(fields)}", token)
    except (GoogleError, ValueError):
        return []
    named = ((doc.get("namedRanges") or {}).get(BIBLIOGRAPHY) or {}).get("namedRanges") or []
    spans = [(int(r.get("startIndex") or 0), int(r.get("endIndex") or 0)) for nr in named for r in (nr.get("ranges") or [])
             if not r.get("segmentId")]
    out = []
    for el in ((doc.get("body") or {}).get("content") or []):
        para = el.get("paragraph")
        if not para:
            continue
        s, e = int(el.get("startIndex") or 0), int(el.get("endIndex") or 0)
        if any(s < end and start < e for start, end in spans):
            out.append("".join(((x.get("textRun") or {}).get("content") or "") for x in (para.get("elements") or [])).rstrip("\n"))
    return out
