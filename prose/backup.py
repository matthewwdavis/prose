"""History's GitHub backup (Settings ▸ History): each document's history kept in a private backup of
its own on the person's GitHub account. The shared History service (_labapp/historyservice.py,
_labapp/historysync.py) sends it, in the background, and asks `Backups.target(doc)` where to.

Signing in: prose's own GitHub sign-in, a code entered on GitHub (the device flow, as mosaic's update
sign-in), kept in the Mac's Keychain (Windows' Credential Manager; elsewhere, and with
PROSE_KEYSTORE=file as the tests set, a private file in the settings folder). It needs prose's GitHub
app: its client ID goes in data/backup.json (PROSE_BACKUP_CLIENT_ID overrides it, for the stand-in).
Until there is one, Settings ▸ History says backing up isn't set up, and nothing is sent. What the
app must be allowed: Contents and Administration, read and write (or, for an OAuth app, the "repo"
scope in data/backup.json); when GitHub refuses for want of one, the backup's line in File ▸
History… says which.

Each document's backup on GitHub is made the first time it's backed up: private and empty (GitHub
adds no README), named from the document ("prose-<its name>-<6 characters of its id>", kept when
the document is renamed), its description saying it's prose's backup of it. Which document goes
where is kept in prose's settings ("historyBackup": {document id: {"owner", "name", "id"}}), not in
the document. One renamed or moved on GitHub is followed (by its id); one deleted there is made
again (the next backup fills it). Nothing goes to GitHub until the person signs in and turns backups
on; the token goes only to GitHub's own address, and to the History service for one backup.

PROSE_GITHUB_API / PROSE_GITHUB_WEB point at a stand-in (the tests and the self-test:
_labapp/fakegithub.py's FakeGitHubSync).
"""
from __future__ import annotations

import json
import os
import re
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

from . import __version__

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "backup.json")
SIGNIN = "prose GitHub sign-in (backups)"   # (the name it's kept under in the Keychain)
PREF = "historyBackup"                       # (prose's settings: document id -> its backup on GitHub)
MARK = "backed up by prose"                  # (in each backup's description: how Restore from Backup finds them)

NOT_SET_UP = "Backing up to GitHub isn't set up in this copy of prose yet: it has no GitHub app to sign in with."


class BackupError(Exception):
    """Why a backup couldn't be made or found, in words for the person."""


class Offline(BackupError):
    pass


class NeedsSignIn(BackupError):
    pass


def missing(what: str, need: str) -> BackupError:
    """GitHub refused for want of a permission prose's GitHub app hasn't been given."""
    return BackupError(f"GitHub didn't let prose {what}: prose's GitHub app hasn't been allowed to {need} on your "
                       "account. Until it is, prose can't back up there.")


def api_base() -> str:
    return os.environ.get("PROSE_GITHUB_API", "https://api.github.com").rstrip("/")


def web_base() -> str:
    return os.environ.get("PROSE_GITHUB_WEB", "https://github.com").rstrip("/")


def config() -> dict:
    try:
        with open(DATA, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        data = {}
    if os.environ.get("PROSE_BACKUP_CLIENT_ID"):
        data["client_id"] = os.environ["PROSE_BACKUP_CLIENT_ID"]
    return data


# Asking GitHub ----------------------------------------------------------------------------------------

class _NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None   # (followed by hand: the sign-in only ever goes to the host first asked)


_opener = urllib.request.build_opener(_NoRedirects)


def request(method: str, url: str, token: str | None = None, body=None, form: dict | None = None,
            accept: str = "application/vnd.github+json", timeout: float = 30):
    """(status, headers, the answer as JSON or None). A redirect to the same host is followed (a
    backup renamed or moved on GitHub); Offline when GitHub can't be reached."""
    host = urllib.parse.urlsplit(url).netloc
    for _ in range(5):
        headers = {"User-Agent": f"prose/{__version__}", "Accept": accept, "X-GitHub-Api-Version": "2022-11-28"}
        if token and urllib.parse.urlsplit(url).netloc == host:
            headers["Authorization"] = f"Bearer {token}"
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        elif form is not None:
            data = urllib.parse.urlencode(form).encode("ascii")
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            resp = _opener.open(req, timeout=timeout)
            with resp:
                status, got, raw = resp.status, resp.headers, resp.read()
        except urllib.error.HTTPError as err:
            status, got, raw = err.code, err.headers, err.read()
            err.close()
            if status in (301, 302, 307, 308) and got.get("Location"):
                url = urllib.parse.urljoin(url, got["Location"])
                if urllib.parse.urlsplit(url).netloc != host:
                    raise BackupError("GitHub sent prose to another address, so nothing was sent there.") from None
                continue
        except (urllib.error.URLError, OSError):
            raise Offline("GitHub couldn't be reached; check the internet connection.") from None
        try:
            parsed = json.loads(raw or b"null")
        except ValueError:
            parsed = None
        return status, got, parsed
    raise BackupError("GitHub kept sending prose somewhere else.")


def _message(status: int, data) -> str:
    return (data or {}).get("message") if isinstance(data, dict) and (data or {}).get("message") else f"GitHub answered {status}"


# The account ------------------------------------------------------------------------------------------

class Account:
    """The person's GitHub sign-in for backups (see the top of this file)."""

    def __init__(self):
        self._creds = ...
        self.lock = threading.Lock()
        self.signin: dict | None = None

    @property
    def keystore(self):
        from . import updates   # (configures labapp.updates with prose's names first)
        from ._labapp.updates import Keystore
        store = Keystore(SIGNIN, "prose")
        if store.backend == "file":   # (kept in the settings folder, made if prose hasn't yet)
            os.makedirs(updates._settings_dir(), exist_ok=True)
        return store

    def _load(self) -> dict | None:
        if self._creds is ...:
            try:
                text = self.keystore.get()
                self._creds = json.loads(text) if text else None
            except Exception:   # noqa: BLE001 (no keychain to ask, or unreadable: not signed in)
                self._creds = None
        return self._creds if isinstance(self._creds, dict) else None

    def signed_in(self) -> bool:
        return bool(self._load())

    def login(self) -> str | None:
        creds = self._load()
        return (creds or {}).get("login")

    def status(self) -> dict:
        """What Settings ▸ History shows: {"configured", "login", "signin"} (no question to GitHub)."""
        return {"configured": bool(config().get("client_id")), "login": self.login() if self.signed_in() else None,
                "signed_in": self.signed_in(),
                "signin": {k: v for k, v in (self.signin or {}).items() if k != "device_code"} or None}

    def _keep(self, data: dict, login: str | None = None) -> dict:
        now = time.time()
        creds = {"access_token": data["access_token"], "login": login}
        if data.get("expires_in"):
            creds["expires_at"] = now + int(data["expires_in"]) - 120
        if data.get("refresh_token"):
            creds["refresh_token"] = data["refresh_token"]
            creds["refresh_expires_at"] = now + int(data.get("refresh_token_expires_in") or 15897600) - 120
        if not login:
            status, _, got = request("GET", f"{api_base()}/user", creds["access_token"])
            creds["login"] = (got or {}).get("login") if status == 200 and isinstance(got, dict) else None
        self.keystore.set(json.dumps(creds))
        self._creds = creds
        return creds

    def _forget(self) -> None:
        try:
            self.keystore.delete()
        except Exception:   # noqa: BLE001 (nothing was kept)
            pass
        self._creds = None

    def token(self, refresh: bool = False) -> str | None:
        """The sign-in's token, renewed with its refresh token once it has run out (GitHub apps'
        last 8 hours). None: not signed in (or the sign-in ran out for good: forgotten)."""
        with self.lock:
            creds = self._load()
            if not creds:
                return None
            if not refresh and time.time() < creds.get("expires_at", float("inf")):
                return creds["access_token"]
            if creds.get("refresh_token") and time.time() < creds.get("refresh_expires_at", 0):
                status, _, data = request("POST", f"{web_base()}/login/oauth/access_token", accept="application/json",
                                          form={"client_id": config().get("client_id", ""), "grant_type": "refresh_token",
                                                "refresh_token": creds["refresh_token"]})
                if status == 200 and isinstance(data, dict) and data.get("access_token"):
                    return self._keep(data, creds.get("login"))["access_token"]
            if refresh or creds.get("expires_at"):
                self._forget()
                return None
            return creds["access_token"]

    def signin_start(self) -> dict:
        """A code to enter on GitHub; signing in finishes by itself once it has been entered."""
        cfg = config()
        client = cfg.get("client_id")
        if not client:
            raise BackupError(NOT_SET_UP)
        form = {"client_id": client, **({"scope": cfg["scope"]} if cfg.get("scope") else {})}
        status, _, data = request("POST", f"{web_base()}/login/device/code", accept="application/json", form=form)
        if status != 200 or not isinstance(data, dict) or not data.get("device_code"):
            raise BackupError(f"GitHub didn't start the sign-in ({(data or {}).get('error_description') or (data or {}).get('error') or status}).")
        s = {"user_code": data["user_code"], "uri": data.get("verification_uri") or f"{web_base()}/login/device",
             "device_code": data["device_code"], "expires": time.time() + float(data.get("expires_in") or 900),
             "interval": float(data.get("interval") or 5), "state": "waiting", "error": None, "login": None}
        self.signin = s
        threading.Thread(target=self._signin_wait, args=(s, client), name="prose-backup-signin", daemon=True).start()
        return {k: v for k, v in s.items() if k != "device_code"}

    def _signin_wait(self, s: dict, client: str) -> None:
        while self.signin is s and s["state"] == "waiting":
            time.sleep(s["interval"])
            if self.signin is not s:
                return
            if time.time() > s["expires"]:
                s["state"] = "expired"
                break
            try:
                status, _, data = request("POST", f"{web_base()}/login/oauth/access_token", accept="application/json",
                                          form={"client_id": client, "device_code": s["device_code"],
                                                "grant_type": "urn:ietf:params:oauth:grant-type:device_code"})
            except Offline:
                continue   # (a moment without a connection: asked again)
            data = data if isinstance(data, dict) else {}
            err = data.get("error")
            if data.get("access_token"):
                try:
                    s["login"] = self._keep(data).get("login")
                    s["state"] = "done"
                except (OSError, BackupError) as exc:
                    s["state"], s["error"] = "error", f"the sign-in couldn't be kept ({exc})"
            elif err == "authorization_pending":
                continue
            elif err == "slow_down":
                s["interval"] = float(data.get("interval") or s["interval"] + 5)
            else:
                s["state"] = {"expired_token": "expired", "token_expired": "expired", "access_denied": "denied"}.get(err, "error")
                s["error"] = data.get("error_description") or err or f"GitHub answered {status}"

    def signin_cancel(self) -> None:
        self.signin = None

    def signout(self) -> None:
        """The sign-in forgotten on this computer (the backups on GitHub stay)."""
        self._forget()
        self.signin = None

    def api(self, method: str, path: str, body=None):
        """(status, answer) of a request to GitHub's API, signed in; renewed once on a 401.
        NeedsSignIn when there's no sign-in, or GitHub no longer takes it; Offline."""
        token = self.token()
        if not token:
            raise NeedsSignIn("Sign in to GitHub again (Settings ▸ History) to back up.")
        status, _, data = request(method, f"{api_base()}/{path.lstrip('/')}", token, body=body)
        if status == 401:
            token = self.token(refresh=True)
            if not token:
                raise NeedsSignIn("The GitHub sign-in has run out: sign in again in Settings ▸ History.")
            status, _, data = request(method, f"{api_base()}/{path.lstrip('/')}", token, body=body)
            if status == 401:
                raise NeedsSignIn("GitHub didn't take prose's sign-in: sign in again in Settings ▸ History.")
        return status, data


# Each document's backup -------------------------------------------------------------------------------

def slug(name: str | None) -> str:
    """A document's name as a GitHub name: plain letters and digits, hyphens between."""
    text = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    text = re.sub(r"[^a-z0-9]+", "-", text).strip("-")[:40].strip("-")
    return text or "document"


def backup_name(doc: str, name: str | None) -> str:
    """What a document's backup is called on GitHub (made once; the document renamed later, it stays)."""
    return f"prose-{slug(name)}-{doc[:6]}"


def description(name: str | None) -> str:
    title = (name or "Untitled").strip() or "Untitled"
    if len(title) > 120:
        title = title[:119] + "…"
    return f"The history of “{title}”, {MARK}. prose writes it: keep it private."


class Backups:
    """Where each document's history is backed up on GitHub: `target(doc)`, for the History service."""

    def __init__(self, account: Account, prefs_get, prefs_set, doc_name=lambda doc: None, last_ok=lambda doc: None):
        self.account = account
        self._prefs_get, self._prefs_set = prefs_get, prefs_set
        self._doc_name, self._last_ok = doc_name, last_ok
        self._lock = threading.Lock()

    def connected(self) -> bool:
        """Signed in: Settings ▸ History offers backups, the panel shows the backup's line."""
        return self.account.signed_in()

    # (which document goes where: prose's settings)
    def mapping(self) -> dict:
        got = (self._prefs_get() or {}).get(PREF)
        return dict(got) if isinstance(got, dict) else {}

    def _remember(self, doc: str, entry: dict | None) -> None:
        with self._lock:
            m = self.mapping()
            if entry is None:
                m.pop(doc, None)
            else:
                m[doc] = entry
            self._prefs_set({PREF: m})

    def remember(self, doc: str, repo: dict) -> dict:
        """This document's backup is that one on GitHub (made here, or brought in by Restore from Backup)."""
        owner = (repo.get("owner") or {}).get("login") if isinstance(repo.get("owner"), dict) else repo.get("owner")
        entry = {"owner": owner, "name": repo["name"], **({"id": repo["id"]} if repo.get("id") is not None else {}),
                 **({"path": repo["path"]} if repo.get("path") else {})}
        old = self.mapping().get(doc) or {}
        for k in ("main_default", "path"):   # (what's known of it already, when it's the same backup)
            if old.get(k) and (old.get("owner"), old.get("name")) == (entry["owner"], entry["name"]):
                entry[k] = old[k]
        self._remember(doc, entry)
        return entry

    def forget(self, doc: str) -> None:
        self._remember(doc, None)

    def url(self, entry: dict) -> str:
        return f"{web_base()}/{entry['owner']}/{entry['name']}.git"

    def target(self, doc: str) -> dict | None:
        """{"url", "token"} for backing up this document (its backup on GitHub made the first time),
        or None while prose isn't signed in to GitHub (nothing is sent). BackupError in plain words
        when GitHub refuses or can't be reached: the History service keeps it for the panel and
        tries again later."""
        if not self.connected():
            return None
        if not self.account.token():
            return None   # (the sign-in ran out for good: forgotten; Settings asks to sign in again)
        entry = self.mapping().get(doc)
        repo = self._find(entry) if entry else None
        if repo is None:
            repo = self._make(doc, entry)
        entry = self.remember(doc, repo)
        self._main_default(doc, entry, repo)
        token = self.account.token()
        return {"url": self.url(entry), "token": token} if token else None

    def _find(self, entry: dict) -> dict | None:
        """The document's backup on GitHub as it is now: under its name (a rename or move followed),
        else by its id; None when it's gone (deleted there)."""
        status, data = self.account.api("GET", f"/repos/{entry['owner']}/{entry['name']}")
        if status == 200 and isinstance(data, dict):
            return data
        if status == 404 and entry.get("id") is not None:
            status, data = self.account.api("GET", f"/repositories/{entry['id']}")
            if status == 200 and isinstance(data, dict):
                return data
        if status in (403,):
            raise missing("read its backup", "read your private backups (Contents: read and write)")
        if status == 404:
            return None
        raise BackupError(f"GitHub didn't say where the backup is ({_message(status, data)}).")

    def _make(self, doc: str, entry: dict | None) -> dict:
        """A new private, empty backup for the document (its name kept from before when it was deleted
        on GitHub). One of that name already made by prose for this document (prose's settings lost) is used."""
        login = self.account.login()
        base = entry["name"] if entry else backup_name(doc, self._doc_name(doc))
        about = description(self._doc_name(doc))
        for n in range(1, 10):
            name = base if n == 1 else f"{base}-{n}"
            status, data = self.account.api("POST", "/user/repos", {
                "name": name, "private": True, "auto_init": False, "description": about,
                "has_issues": False, "has_projects": False, "has_wiki": False})
            if status == 201 and isinstance(data, dict):
                return data
            if status == 422:   # (that name is taken on the account: one prose made for this document is used)
                if login:
                    s2, there = self.account.api("GET", f"/repos/{login}/{name}")
                    if s2 == 200 and isinstance(there, dict) and MARK in (there.get("description") or "") and name.endswith(doc[:6]):
                        return there
                continue
            if status in (403, 404):
                raise missing("make a private backup", "make private backups (Administration: read and write)")
            raise BackupError(f"GitHub didn't make the private backup ({_message(status, data)}).")
        raise BackupError("GitHub has backups of that name already; rename the document and try again.")

    def _main_default(self, doc: str, entry: dict, repo: dict) -> None:
        """After the first backup, GitHub shows the Main draft first (GitHub makes the first branch
        sent its default; prose's backups send several at once)."""
        if entry.get("main_default") or not self._last_ok(doc):
            return
        branch = repo.get("default_branch")
        if branch and branch != "main":
            try:
                status, _ = self.account.api("PATCH", f"/repos/{entry['owner']}/{entry['name']}", {"default_branch": "main"})
            except BackupError:
                return
            if status != 200:
                return
        self._remember(doc, {**entry, "main_default": True})

    # Restore from Backup
    def list(self) -> list[dict]:
        """The account's backups made by prose, newest first: [{"owner", "name", "id", "title",
        "pushed", "url"}]."""
        out = []
        for page in range(1, 6):
            status, data = self.account.api("GET", f"/user/repos?per_page=100&affiliation=owner&sort=pushed&page={page}")
            if status != 200 or not isinstance(data, list):
                if status in (403,):
                    raise missing("list your backups", "read your private backups (Contents: read and write)")
                if page == 1:
                    raise BackupError(f"GitHub didn't list the backups ({_message(status, data)}).")
                break
            for r in data:
                about = r.get("description") or ""
                if MARK not in about or not str(r.get("name", "")).startswith("prose-"):
                    continue
                m = re.match(r"The history of “(.*)”, ", about)
                out.append({"owner": (r.get("owner") or {}).get("login"), "name": r["name"], "id": r.get("id"),
                            "title": m.group(1) if m else r["name"], "pushed": r.get("pushed_at"),
                            "url": f"{web_base()}/{(r.get('owner') or {}).get('login')}/{r['name']}.git"})
            if len(data) < 100:
                break
        return out
