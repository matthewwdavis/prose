"""Google Docs, automatically (File ▸ Send to Google Docs, Bring Back from Google Docs): the document
sent to your Google Drive as a Google Doc, and fetched back as a Word file for Review ▸ Combine,
through Google's Drive API with your own Google key.

The key is an OAuth client of type "Desktop app" that you make once and give to prose (File ▸ Google
Docs Setup… walks through it: editor/src/googledocs.js). Google's Personal mode
(console.cloud.google.com/auth/overview/personal) makes one in a single step: it works only for the
account that made it, needs no review and shows no warning, and its sign-in doesn't run out after 7
days as a "test user" sign-in does.

What prose asks Google for: drive.file (the files prose itself puts in your Drive, nothing else
there) and your address (to show which account is signed in).

**Where the key and the sign-in are kept:** the Mac's Keychain, Windows' Credential Manager;
elsewhere (and with PROSE_KEYSTORE=file or a PROSE_HOME of its own, as the tests have) in files in the
settings folder that only you can read (labapp's Keystore). Never in a document, History, a backup,
the log or a problem report. The hour-long pass Google gives for each sign-in is only held in memory.
The key goes only to Google, and so does the sign-in: _open refuses any other address.

**Sending** is Drive's resumable upload, for a file of any size (Google describes the single-request
way only up to 5 MB): in pieces, so it can say how far it is, stop, and go on after a dropped
connection. A Google Doc sent before can have its text replaced instead (`update`): the same link, but
everything in it goes (Google: "the full contents of the document are replaced"), so the editor asks
first (`look`: what co-authors did there since).

**Bringing back** is files.export, which Google limits to 10 MB; past that, files.download (a job at
Google that ends in a link), and if that fails too, GoogleError "too_big_out" with the address that
downloads the Word file in a browser (exportLinks).

Every failure is a GoogleError in plain words, with a `kind` the editor acts on: "setup" (no key),
"signin" (sign in, again), "policy" (an organisation's administrator), "api_off" (Drive not turned on
for the key), "gone", "storage", "too_big_in", "too_big_out", "busy", "offline", or "".
"""
from __future__ import annotations

import base64
import hashlib
import http.client
import http.server
import json
import os
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser

from ._labapp import kept as _files   # (replace and remove, patient with Windows)
from .constants import SETTINGS_DIR

SCOPE = "https://www.googleapis.com/auth/drive.file"
AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
API = "https://www.googleapis.com"
DOCS_API = "https://docs.googleapis.com"
CONSOLE = "https://console.cloud.google.com"
BIBLIOGRAPHY = "archive-bibliography"   # (archive's Google Docs add-on: the named range around its reference list)
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
GDOC = "application/vnd.google-apps.document"
UA = {"User-Agent": "prose/1.0"}

KEY, SIGN_IN = "prose Google key", "prose Google sign-in"   # (what the credential store calls them)
IMPORT_LIMIT = 50 * 1024 * 1024   # bytes: the biggest Word file Google makes a Google Doc of
CHUNK = 8 * 1024 * 1024           # bytes in one piece of an upload (Drive: a multiple of 256 KB)
TRIES = 5                         # times one request is tried when Google is busy or the connection drops
PAUSE = 1.0                       # s before trying again, doubled each time
POLL_FOR = 600.0                  # s to wait for Google to make a big Word file
TIMEOUT = 120.0                   # s without a word from Google


class GoogleError(Exception):
    """Why something with Google couldn't be done, in words for the person; `kind` (above) and, when
    one helps, `link`: a page of Google's to open."""

    def __init__(self, text: str, kind: str = "", link: str | None = None):
        super().__init__(text)
        self.kind, self.link = kind, link

    def told(self) -> dict:
        return {"problem": self.kind or "other", "message": str(self), "link": self.link}


class _NoProgress:
    """Work nobody is following (exporting.Progress's calls)."""
    cancelled = False

    def begin(self, *_a) -> None: ...
    def part(self, *_a, **_k) -> None: ...
    def check(self) -> None: ...


# 1. The key and the sign-in, in the system's credential store
def _store(name: str):
    from . import updates as _updates   # (configures Keystore: prose's settings folder and PROSE_KEYSTORE)
    store = _updates.Keystore(name, "prose")
    if os.environ.get("PROSE_HOME") and not os.environ.get("PROSE_KEYSTORE"):
        store.backend = "file"   # (a settings folder of its own, the self-test's: never the person's own sign-in)
    if store.backend == "file":
        os.makedirs(_updates._settings_dir(), exist_ok=True)
    return store


def _kept(name: str) -> dict:
    try:
        got = json.loads(_store(name).get() or "{}")
    except (OSError, ValueError):
        return {}
    return got if isinstance(got, dict) else {}


def _keep(name: str, data: dict) -> None:
    try:
        _store(name).set(json.dumps(data))
    except OSError as exc:
        raise GoogleError(f"prose couldn't keep it on this computer: {exc}.") from exc


def _from_files() -> None:
    """The key and sign-in an earlier prose kept as files (<settings>/google) moved into the
    credential store, and the files taken away once they're there."""
    folder = os.path.join(SETTINGS_DIR, "google")
    for file, name in (("client.json", KEY), ("token.json", SIGN_IN)):
        path = os.path.join(folder, file)
        try:
            with open(path, encoding="utf-8") as fh:
                data = json.load(fh)
        except (OSError, ValueError):
            continue
        data = _client_of(data) if name == KEY else {k: data.get(k) for k in ("refresh_token", "email")}
        try:
            if data and not _kept(name):
                _keep(name, data)
            if not data or _kept(name):
                _files.remove(path)
        except (GoogleError, OSError):
            continue


def _client_of(data) -> dict | None:
    inner = (data.get("installed") or data.get("web") or data) if isinstance(data, dict) else {}
    if not isinstance(inner, dict) or not inner.get("client_id") or not inner.get("client_secret"):
        return None
    return {k: str(inner[k]) for k in ("client_id", "client_secret", "project_id") if inner.get(k)}


def client() -> dict | None:
    """The key: {"client_id", "client_secret", "project_id"}, or None."""
    _from_files()
    return _client_of(_kept(KEY))


def set_client(text: str) -> dict:
    """Keep the key: the JSON Google gave (its text, or the path of the file)."""
    if len(text) < 4096 and os.path.isfile(text):
        try:
            with open(text, encoding="utf-8") as fh:
                text = fh.read(100_000)
        except (OSError, UnicodeDecodeError) as exc:
            raise GoogleError("prose couldn't read that file.") from exc
    try:
        data = json.loads(text)
    except ValueError as exc:
        raise GoogleError("That isn't the key file Google gives: its name starts with “client_secret” and ends in “.json”.") from exc
    if isinstance(data, dict) and data.get("web"):
        raise GoogleError("That key was made for a web application. Make another, choosing “Desktop app” as the application type.")
    if isinstance(data, dict) and data.get("type") == "service_account":
        raise GoogleError("That is a service account's key. prose needs an OAuth client whose application type is “Desktop app”.")
    new = _client_of(data)
    if not new:
        raise GoogleError("That file has no client ID and secret. It should be the one Google's Download JSON gave, for the application type “Desktop app”.")
    old = client()
    _keep(KEY, new)
    if not old or old["client_id"] != new["client_id"]:
        sign_out()   # (a sign-in belongs to the key it was made with)
    return status()


def forget_client() -> dict:
    """The key and the sign-in taken off this computer."""
    sign_out()
    _store(KEY).delete()
    return status()


def drive_page() -> str:
    """Google's page that turns the Drive API on for the key's project."""
    project = (client() or {}).get("project_id")
    return f"{CONSOLE}/apis/library/drive.googleapis.com" + (f"?project={urllib.parse.quote(project)}" if project else "")


def status() -> dict:
    """{"client", "signed_in", "email", "ended" (Google ended the sign-in), "until" (when it will run
    out, for a key whose sign-ins do), "drive_page"}: nothing secret, nothing asked of Google."""
    has = client() is not None
    tok = _kept(SIGN_IN)
    return {"client": has, "signed_in": has and bool(tok.get("refresh_token")), "email": tok.get("email"),
            "ended": bool(tok.get("ended")), "until": tok.get("until"), "drive_page": drive_page()}


_pass: dict = {}   # the hour-long access token, in memory: {"for" (refresh token), "token", "until"}


def sign_out() -> dict:
    _from_files()
    _pass.clear()
    _store(SIGN_IN).delete()
    return status()


def _ended(tok: dict) -> GoogleError:
    """Google won't take the sign-in any more: forgotten, with who it was, so prose can say so."""
    _pass.clear()
    _keep(SIGN_IN, {"email": tok.get("email"), "ended": True})
    return GoogleError("Your Google sign-in has ended: it ran out, or prose's access was taken away in your Google account. Sign in again to go on.", "signin")


POLICY = ("The organisation that runs this Google account (a university or company) doesn't let prose use Google Drive. "
          "Ask its administrator, use a personal Google account, or use File ▸ Copy for Google Docs…, which needs no sign-in.")


def _token_error(exc: GoogleError, code: str) -> GoogleError:
    if code == "admin_policy_enforced":
        return GoogleError(POLICY, "policy")
    if code in ("invalid_client", "deleted_client", "unauthorized_client"):
        return GoogleError("Google doesn't know prose's key any more: it was deleted or changed in Google's console. Make a new one in File ▸ Google Docs Setup….", "setup")
    return exc


def _post(url: str, fields: dict) -> dict:
    """Google's sign-in server asked; GoogleError with .code its name for what's wrong."""
    got = _open("POST", url, None, urllib.parse.urlencode(fields).encode(), {"Content-Type": "application/x-www-form-urlencoded"}, timeout=30)
    with got:
        data = _as_json(got.read())
    if got.status == 200:
        return data
    code = str(data.get("error") or "") if not isinstance(data.get("error"), dict) else ""
    exc = _token_error(GoogleError(f"Google's sign-in answered with an error ({got.status}{': ' + code if code else ''}). Try again in a little while.", "busy" if got.status >= 500 else ""), code)
    exc.code = code
    raise exc


WAITING_HELP = ("If Google's page said an administrator hasn't allowed it (“admin_policy_enforced”), use a personal Google account, or File ▸ Copy for Google Docs…. "
                "If it said “client_user_mismatch”, choose the account that made the key.")
PAGE = ("<!DOCTYPE html><meta charset='utf-8'><title>prose</title>"
        "<p style='font: 15px -apple-system, \"Segoe UI\", sans-serif; margin: 3em'>{}</p>")


def sign_in(timeout: float = 300, open_browser=None, progress=None) -> dict:
    """Google's sign-in in the browser (its own page, a code back to a port on this computer), the
    sign-in kept. PKCE, so the code is no use to anyone else."""
    progress = progress or _NoProgress()
    c = client()
    if not c:
        raise GoogleError("Give prose your Google key first (File ▸ Google Docs Setup…).", "setup")
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    state = secrets.token_urlsafe(16)
    got: dict = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        timeout = 5   # (a browser may open a connection ahead and send nothing on it)

        def do_GET(self):   # noqa: N802 (http.server's name)
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            if q.get("state", [""])[0] != state:   # (the browser asking for an icon, or another program)
                self.send_error(404)
                return
            got["code"] = q.get("code", [None])[0]
            got["error"] = q.get("error", [None])[0]
            body = PAGE.format("Google has answered. Go back to prose, which finishes signing in; you can close this tab." if got["code"]
                               else "Google didn't sign prose in. Go back to prose to try again; you can close this tab.").encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
    try:
        redirect = f"http://127.0.0.1:{server.server_port}"
        params = {"client_id": c["client_id"], "redirect_uri": redirect, "response_type": "code", "scope": f"{SCOPE} email",
                  "code_challenge": challenge, "code_challenge_method": "S256", "state": state, "access_type": "offline", "prompt": "consent"}
        (open_browser or webbrowser.open)(f"{AUTH_URL}?{urllib.parse.urlencode(params)}")
        server.timeout = 0.5
        end = time.monotonic() + timeout
        while not got and time.monotonic() < end:
            progress.check()
            server.handle_request()
    finally:
        server.server_close()
    if not got:
        raise GoogleError(f"Google's sign-in didn't finish in {round(timeout / 60)} minutes. {WAITING_HELP}")
    if not got.get("code"):
        if got.get("error") == "access_denied":
            raise GoogleError("prose wasn't given permission: Cancel was chosen on Google's page.")
        raise _token_error(GoogleError(f"Google's sign-in didn't finish ({str(got.get('error'))[:80]})."), str(got.get("error")))
    progress.check()
    tok = _post(TOKEN_URL, {"client_id": c["client_id"], "client_secret": c["client_secret"], "code": got["code"], "code_verifier": verifier,
                            "grant_type": "authorization_code", "redirect_uri": redirect})
    if tok.get("scope") and SCOPE not in tok["scope"].split():
        raise GoogleError("Google signed you in, but without the permission to put files in your Drive. Sign in again, and tick the box for Google Drive on Google's page.")
    if not tok.get("refresh_token") or not tok.get("access_token"):
        raise GoogleError("Google's answer had no sign-in to keep. Try signing in again.")
    email = None
    try:
        email = _get_json(f"{API}/oauth2/v3/userinfo", tok["access_token"]).get("email")
    except GoogleError:
        pass   # (only shown: who's signed in)
    # (a sign-in that runs out: a key left in Google's "Testing", 7 days)
    ends = tok.get("refresh_token_expires_in")
    _keep(SIGN_IN, {"refresh_token": tok["refresh_token"], "email": email, **({"until": time.time() + float(ends)} if ends else {})})
    _hold(tok["refresh_token"], tok)
    return status()


def _hold(refresh: str, got: dict) -> str:
    _pass.update({"for": refresh, "token": got["access_token"], "until": time.time() + float(got.get("expires_in", 3600)) - 60})
    return got["access_token"]


def _token() -> str:
    """The pass for one request: the one in memory, or a new one for the sign-in."""
    c = client()
    if not c:
        raise GoogleError("prose has no Google key yet: File ▸ Google Docs Setup….", "setup")
    tok = _kept(SIGN_IN)
    refresh = tok.get("refresh_token")
    if not refresh:
        raise _ended(tok) if tok.get("ended") else GoogleError("Sign in to Google first (File ▸ Google Docs Setup…).", "signin")
    if _pass.get("for") == refresh and time.time() < _pass["until"]:
        return _pass["token"]
    try:
        got = _post(TOKEN_URL, {"client_id": c["client_id"], "client_secret": c["client_secret"], "refresh_token": refresh, "grant_type": "refresh_token"})
    except GoogleError as exc:
        if getattr(exc, "code", "") == "invalid_grant":
            raise _ended(tok) from exc
        raise
    return _hold(refresh, got)


# 2. Asking Google
class _NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None   # (followed by hand, to Google only; Drive's 308 isn't a redirect)


_opener = urllib.request.build_opener(_NoRedirects)


def google_address(url: str) -> bool:
    """Whether an address is Google's own (https), or the stand-in the tests set."""
    to = urllib.parse.urlsplit(url or "")
    if to.netloc and any((to.scheme, to.netloc) == urllib.parse.urlsplit(u)[:2] for u in (API, DOCS_API, TOKEN_URL)):
        return True
    host = (to.hostname or "").lower()
    return to.scheme == "https" and any(host == d or host.endswith("." + d) for d in ("google.com", "googleapis.com", "googleusercontent.com"))


def _open(method: str, url: str, token: str | None, data=None, headers: dict | None = None, timeout: float | None = None):
    """The answer, whatever its status (.status, .headers, .read()): the caller closes it. GoogleError
    "offline" when there was none. Goes to Google's own addresses and nowhere else."""
    if not google_address(url):
        raise GoogleError("Google's answer pointed somewhere that isn't Google's, so prose didn't go on.")
    req = urllib.request.Request(url, data=data, method=method, headers={**UA, **({"Authorization": f"Bearer {token}"} if token else {}), **(headers or {})})
    try:
        return _opener.open(req, timeout=timeout or TIMEOUT)
    except urllib.error.HTTPError as exc:   # (an answer all the same)
        return exc
    except (urllib.error.URLError, http.client.HTTPException, OSError) as exc:
        raise GoogleError(f"prose couldn't reach Google ({getattr(exc, 'reason', None) or exc.__class__.__name__}). Check the internet connection and try again.", "offline") from exc


def _as_json(body: bytes) -> dict:
    try:
        got = json.loads(body or b"{}")
    except ValueError:
        return {}
    return got if isinstance(got, dict) else {}


def _reasons(data: dict) -> set:
    """Google's names for what's wrong (Drive's errors[].reason, or details[].reason and status)."""
    err = data.get("error") if isinstance(data.get("error"), dict) else {}
    return {str(e.get("reason")) for key in ("errors", "details") for e in (err.get(key) or []) if isinstance(e, dict) and e.get("reason")} | {str(err.get("status") or "")}


BUSY = {"rateLimitExceeded", "userRateLimitExceeded", "RATE_LIMIT_EXCEEDED"}


def _busy(status: int, data: dict) -> bool:
    return status == 429 or status >= 500 or (status == 403 and bool(_reasons(data) & BUSY))


def _refusal(status: int, data: dict) -> GoogleError:
    """Google's refusal in plain words."""
    why = _reasons(data)
    said = str((data.get("error") or {}).get("message") or "") if isinstance(data.get("error"), dict) else ""
    if why & {"accessNotConfigured", "SERVICE_DISABLED"} or "has not been used in project" in said:
        return GoogleError("Google Drive isn't turned on for your key yet. Open Google's page, click Enable, wait a minute, and try again.", "api_off", drive_page())
    if why & {"exportSizeLimitExceeded"} or "too large to be exported" in said:
        return GoogleError("This Google Doc is over 10 MB as a Word file, more than Google hands over this way.", "too_big_out")
    if why & {"domainPolicy", "admin_policy_enforced"}:
        return GoogleError(POLICY, "policy")
    if why & {"storageQuotaExceeded"}:
        return GoogleError("Your Google Drive is full. Make room there, then send it again.", "storage")
    if _busy(status, data):
        return GoogleError("Google is busy, or has had a lot of requests from you. Try again in a few minutes.", "busy")
    if status == 401:
        return GoogleError("Google didn't accept the sign-in. Sign in again to go on.", "signin")
    if status == 404 or why & {"appNotAuthorizedToFile"}:
        return GoogleError("That Google Doc isn't where prose can reach it: it was deleted, or sent with another Google account or key.", "gone")
    if status == 413:
        return GoogleError(TOO_BIG_IN, "too_big_in")
    if why & {"insufficientFilePermissions"}:
        return GoogleError("Your Google account may not change that Google Doc.", "policy")
    return GoogleError(f"Google Drive answered with an error ({status}){': ' + said[:200] if said else ''}.")


def _pause(seconds: float, progress) -> None:
    end = time.monotonic() + seconds
    while True:
        progress.check()
        left = end - time.monotonic()
        if left <= 0:
            return
        time.sleep(min(left, 0.1))


def _ask(method: str, url: str, token: str | None = None, data: bytes | None = None, headers: dict | None = None, progress=None):
    """An open answer (200) from Google: tried again when Google is busy or the connection drops, with
    a new pass when the old one isn't taken, following Google's own redirects. token: that one, as is."""
    progress = progress or _NoProgress()
    renewed, wait = False, PAUSE
    for n in range(1, TRIES + 1):
        progress.check()
        with_token = token or _token()
        try:
            got = _open(method, url, with_token, data, headers)
            hops = 0
            while got.status in (301, 302, 303, 307) and got.headers.get("Location") and method == "GET" and hops < 5:
                to = urllib.parse.urljoin(url, got.headers["Location"])
                got.close()
                hops += 1
                got = _open(method, to, with_token, None, headers)
        except GoogleError as exc:
            if exc.kind != "offline" or n >= 3:
                raise
            _pause(wait, progress)
            wait *= 2
            continue
        if got.status in (200, 201):
            return got
        with got:
            said = _as_json(got.read())
        if got.status == 401 and not token:
            if renewed:
                raise _ended(_kept(SIGN_IN))
            renewed = True
            _pass.clear()
            continue
        if not _busy(got.status, said) or n == TRIES:
            raise _refusal(got.status, said)
        _pause(wait, progress)
        wait *= 2
    raise GoogleError("Google is busy. Try again in a few minutes.", "busy")


def _get_json(url: str, token: str | None = None, progress=None) -> dict:
    with _ask("GET", url, token, progress=progress) as got:
        return _as_json(got.read())


def _file(file_id: str, more: str = "") -> str:
    return f"{API}/drive/v3/files/{urllib.parse.quote(file_id, safe='')}{more}"


# 3. Sending
TOO_BIG_IN = ("This manuscript's Word file is bigger than Google makes a Google Doc of (50 MB). Most of it is the figures' pictures: "
              "File ▸ Export as Word can leave them out (tick For Google Docs too), and you upload that file in Google Drive yourself.")


class _Piece:
    """Bytes start..end of the open file, read as they're sent: how far it is said, and Cancel heard."""

    def __init__(self, fh, start: int, end: int, size: int, progress):
        self.fh, self.at, self.end, self.size, self.progress = fh, start, end, size, progress
        fh.seek(start)

    def read(self, n: int = -1) -> bytes:
        self.progress.check()
        left = self.end - self.at
        block = self.fh.read(min(n, left) if n and n > 0 else left)
        self.at += len(block)
        self.progress.part(self.at / self.size, step=None if block else "Google is making the Google Doc" if self.at == self.size else None)
        return block


class _Restart(Exception):
    """Google has let the upload go: it starts again from the beginning."""


def _received(headers) -> int:
    """How many bytes Google has, from a 308's Range (none: nothing yet)."""
    m = re.match(r"bytes=0-(\d+)$", headers.get("Range") or "")
    return int(m.group(1)) + 1 if m else 0


def _send_pieces(session: str, path: str, progress) -> dict:
    """The file sent to an upload session, piece by piece from wherever Google says it has got to. The
    session's address is itself the permission (Google's own example sends no sign-in with it)."""
    size = os.path.getsize(path)
    at, failed, wait, ask = 0, 0, PAUSE, False
    with open(path, "rb") as fh:
        while True:
            progress.check()
            end = min(at + CHUNK, size)
            try:
                if ask:   # (what has it got? after a dropped connection or a busy answer)
                    got = _open("PUT", session, None, b"", {"Content-Range": f"bytes */{size}", "Content-Length": "0"})
                else:
                    got = _open("PUT", session, None, _Piece(fh, at, end, size, progress), {
                        "Content-Type": DOCX, "Content-Length": str(end - at), "Content-Range": f"bytes {at}-{end - 1}/{size}"}, timeout=300)
                with got:
                    data = _as_json(got.read())
                    status, headers = got.status, got.headers
            except GoogleError as exc:
                if exc.kind != "offline":
                    raise
                status, headers, data, lost = 0, {}, {}, exc
            except (http.client.HTTPException, OSError) as exc:   # (the answer cut short)
                status, headers, data = 0, {}, {}
                lost = GoogleError("The connection to Google dropped. Try again.", "offline")
                lost.__cause__ = exc
            if status in (200, 201):
                return data
            if status == 308 and (_received(headers) > at or ask):
                on = _received(headers) > at
                at, ask = _received(headers), False
                if on:
                    failed, wait = 0, PAUSE
                continue
            if status in (404, 410):
                raise _Restart()
            if status and status != 308 and not _busy(status, data):
                raise _refusal(status, data)
            failed += 1
            if failed >= TRIES:
                raise lost if not status else GoogleError("Google stopped taking the file part-way. Try again in a few minutes.", "busy")
            _pause(wait, progress)
            wait *= 2
            ask = True


def upload_docx(path: str, name: str, update: str | None = None, progress=None) -> dict:
    """A Word file into your Drive as a Google Doc, or (update: a Google Doc's id) in place of all that
    Google Doc holds, its link and sharing kept: {"id", "name", "link", "modified"}. Cancel stops it;
    a new Google Doc Google had already made by then goes to Drive's bin."""
    progress = progress or _NoProgress()
    size = os.path.getsize(path)
    if size > IMPORT_LIMIT:
        raise GoogleError(TOO_BIG_IN, "too_big_in")
    meta = json.dumps({"mimeType": GDOC} if update else {"name": name, "mimeType": GDOC}).encode()
    where = f"/{urllib.parse.quote(update, safe='')}" if update else ""
    start = f"{API}/upload/drive/v3/files{where}?uploadType=resumable&supportsAllDrives=true&fields=id,name,webViewLink,modifiedTime"
    for again in (True, False):
        with _ask("PATCH" if update else "POST", start, None, meta, {"Content-Type": "application/json; charset=UTF-8",
                  "X-Upload-Content-Type": DOCX, "X-Upload-Content-Length": str(size)}, progress) as got:
            session = got.headers.get("Location")
        if not session:
            raise GoogleError("Google didn't say where to send the file. Try again in a few minutes.", "busy")
        try:
            made = _send_pieces(session, path, progress)
            break
        except _Restart:
            if not again:
                raise GoogleError("Google let go of the file part-way, twice. Try again in a few minutes.", "busy") from None
    if not made.get("id"):
        raise GoogleError("Google took the file but didn't say what it made of it. Look in your Google Drive before sending it again.")
    if progress.cancelled and not update:
        _bin(made["id"])
        progress.check()
    return {"id": made["id"], "name": made.get("name") or name, "modified": made.get("modifiedTime"),
            "link": made.get("webViewLink") or f"https://docs.google.com/document/d/{made['id']}/edit"}


def _bin(file_id: str) -> None:
    try:
        _ask("PATCH", _file(file_id, "?supportsAllDrives=true&fields=id"), None, b'{"trashed": true}', {"Content-Type": "application/json; charset=UTF-8"}).close()
    except GoogleError:
        pass   # (it stays in Drive: nothing of anyone's lost)


def look(file_id: str) -> dict:
    """What became of a Google Doc sent before, asked before its text is replaced: {"name", "modified",
    "by" (who changed it last, if not you), "trashed", "can_change", "comments" (how many, resolved
    ones too; None when Google wouldn't say)}. Google has no way to ask for suggestions here; making
    one changes "modified"."""
    info = _get_json(_file(file_id, "?supportsAllDrives=true&fields=name,modifiedTime,trashed,capabilities(canModifyContent),lastModifyingUser(displayName,me)"))
    comments, page = 0, ""
    try:
        while True:
            got = _get_json(_file(file_id, "/comments?pageSize=100&fields=nextPageToken,comments(id)" + (f"&pageToken={urllib.parse.quote(page)}" if page else "")))
            comments += len(got.get("comments") or [])
            page = got.get("nextPageToken")
            if not page:
                break
    except GoogleError as exc:
        if exc.kind in ("signin", "offline"):
            raise
        comments = None
    last = info.get("lastModifyingUser") or {}
    return {"name": info.get("name"), "modified": info.get("modifiedTime"), "by": None if last.get("me") else last.get("displayName"),
            "trashed": bool(info.get("trashed")), "can_change": (info.get("capabilities") or {}).get("canModifyContent") is not False, "comments": comments}


# 4. Bringing back
def _save(got, out: str, progress) -> None:
    """An answer's Word file at out, whole or not at all."""
    size, done, part = int(got.headers.get("Content-Length") or 0), 0, out + ".part"
    try:
        with got, open(part, "wb") as fh:
            while True:
                progress.check()
                block = got.read(256 * 1024)
                if not block:
                    break
                if not done and not block.startswith(b"PK"):   # (a page that says something, not a Word file)
                    raise GoogleError("Google didn't hand over a Word file. Try again in a few minutes.", "busy")
                fh.write(block)
                done += len(block)
                if size:
                    progress.part(done / size)
        if not done or (size and done < size):
            raise GoogleError("The Google Doc didn't come down whole. Try again.", "offline")
        _files.replace(part, out)
    except (http.client.HTTPException, OSError) as exc:
        raise GoogleError("The Google Doc didn't come down whole. Try again.", "offline") from exc
    finally:
        if os.path.exists(part):
            _files.remove(part)


def _fetch_long(file_id: str, out: str, progress) -> None:
    """The Word file through files.download: a job at Google, asked after until it's done, then the
    address it gives. (Google's 10 MB limit is stated for files.export alone.)"""
    with _ask("POST", _file(file_id, f"/download?mimeType={urllib.parse.quote(DOCX, safe='')}"), None, b"", {"Content-Length": "0"}, progress) as got:
        job = _as_json(got.read())
    end, wait = time.monotonic() + POLL_FOR, PAUSE
    while not job.get("done"):
        name = str(job.get("name") or "")
        if not name or time.monotonic() > end:
            raise GoogleError("Google didn't finish making the Word file.", "busy")
        _pause(wait, progress)
        wait = min(wait * 2, 10 * PAUSE)
        job = _get_json(f"{API}/drive/v3/operations/{urllib.parse.quote(name.removeprefix('operations/'), safe='')}", progress=progress)
    where = (job.get("response") or {}).get("downloadUri")
    if job.get("error") or not where:
        raise GoogleError("Google couldn't make the Word file.", "too_big_out")
    _save(_ask("GET", where, progress=progress), out, progress)


def fetch_docx(file_id: str, out: str, progress=None) -> dict:
    """The Google Doc as a Word file (its comments, and its suggestions as tracked changes):
    {"path", "modified", "by", "name"}."""
    progress = progress or _NoProgress()
    progress.begin("Asking Google for the document", 0.0, 0.1)
    info = _get_json(_file(file_id, "?supportsAllDrives=true&fields=name,modifiedTime,exportLinks,lastModifyingUser(displayName)"), progress=progress)
    progress.begin("Downloading the document and its pictures", 0.1, 0.5)
    try:
        _save(_ask("GET", _file(file_id, f"/export?mimeType={urllib.parse.quote(DOCX, safe='')}"), progress=progress), out, progress)
    except GoogleError as exc:
        if exc.kind != "too_big_out":
            raise
        progress.begin("It's a big one: Google is making the Word file", 0.5, 0.95)
        try:
            _fetch_long(file_id, out, progress)
        except GoogleError as why:
            if why.kind in ("signin", "offline"):
                raise
            link = (info.get("exportLinks") or {}).get(DOCX)   # (Google's way for a browser)
            raise GoogleError(str(exc), "too_big_out", link if link and google_address(link) else None) from why
    return {"path": out, "modified": info.get("modifiedTime"), "by": (info.get("lastModifyingUser") or {}).get("displayName"), "name": info.get("name")}


def bibliography_texts(file_id: str, token: str | None = None) -> list:
    """The paragraphs of the reference list archive's Google Docs add-on made in the Google Doc (its
    named range "archive-bibliography", read with the Google Docs API), in order: Google's Word file
    keeps them as ordinary paragraphs, and prose makes its own list. [] when there is none, or when
    the Docs API can't be asked (it is switched on in the person's Google Cloud project, beside the
    Drive API; prose's sign-in for its own files, drive.file, is enough for it)."""
    try:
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
