"""History phases 3-6 in prose (prose/app/api.py, prose/backup.py): Combine another draft or a copy
into the open draft (three sides for the editor, the result kept so Undo Combine works), Export with
History and opening one (with History on and off, again, and a file with no history), a file renamed
by prose taking its history along, and the GitHub backup against the stand-in (labapp's
FakeGitHubSync): signing in, a private empty backup made per document and found again when renamed
or deleted on GitHub, nothing sent while signed out, offline and refused permissions said plainly,
the sign-in renewed, and Restore from Backup on a second computer. Scratch homes only; no real GitHub."""
import json
import os
import time
import zipfile

import pytest

from test_history import api_, payload, save, text_of, turn_on


@pytest.fixture()
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    monkeypatch.setenv("PROSE_KEYSTORE", "file")
    for k in ("PROSE_GITHUB_API", "PROSE_GITHUB_WEB", "PROSE_BACKUP_CLIENT_ID"):
        monkeypatch.delenv(k, raising=False)
    import importlib

    import prose.app.api
    import prose.constants
    import prose.recovery
    import prose.versions
    import prose.workspace
    for m in (prose.constants, prose.workspace, prose.recovery, prose.versions, prose.app.api):
        importlib.reload(m)
    return tmp_path


def two_drafts(api, home):
    """A document with Main ("Main text.") and a draft "Long version" that went its own way."""
    ws = api.new_document()["docId"]
    path = str(home / "paper.pwf")
    uid = save(api, ws, "Shared start.", path)["id"]
    settings = {"journal": "nature", "id": uid}
    v2 = api.history("new_version", {"doc": uid, "name": "Long version"})
    vid = v2["version"] if isinstance(v2, dict) else v2
    save(api, ws, "Long text.", path, settings)
    api.history("switch_version", {"doc": uid, "version": "v1"})
    save(api, ws, "Main text.", path, settings)
    return ws, path, uid, settings, vid


# Combine --------------------------------------------------------------------------------------------

def test_combine_another_draft_gives_three_sides_and_undo_combine_brings_it_back(home):
    api = api_()
    turn_on(api)
    ws, path, uid, settings, vid = two_drafts(api, home)
    got = api.history_combine(ws, uid, version=vid)
    assert text_of(got["base"]["pandoc"]) == "Shared start."
    assert text_of(got["theirs"]["pandoc"]) == "Long text."
    assert got["name"] == "Long version"
    assert got["mine"]["id"] == api.history("list", {"doc": uid})["entries"][0]["id"]
    # (the editor merged; the document as it was is kept first, then the combine, then the save)
    api.history_keep_unsaved(ws, payload("Main text.", settings), path, "paper")
    e = api.history_combined(ws, payload("Main text. Long text.", settings), got["theirs"]["entry"]["id"], path=path, name="paper")
    assert e["kind"] == "combine" and "Long version" in e["note"]
    res = save(api, ws, "Main text. Long text.", path, settings)
    entries = api.history("list", {"doc": uid})["entries"]
    assert entries[0]["id"] == e["id"], "the save after the combine makes no second checkpoint"
    back = api.history("undo_combine", {"doc": uid, "id": e["id"]})
    assert text_of(api.history_load(ws, uid, back["id"])["pandoc"]) == "Main text."
    assert res["id"] == uid


def test_combine_refused_with_history_off_and_for_files_that_arent_copies(home):
    from prose.history import HistoryError
    api = api_()
    turn_on(api)
    ws, path, uid, settings, vid = two_drafts(api, home)
    # (a file prose knows nothing of, and the document itself)
    stranger = api.new_document()["docId"]
    api.history("set_settings", {"changes": {"enabled": False}})
    other = str(home / "stranger.pwf")
    save(api, stranger, "Unrelated.", other)
    api.history("set_settings", {"changes": {"enabled": True}})
    with pytest.raises(HistoryError, match="no history of"):
        api.history_combine_copy(uid, other)
    with pytest.raises(HistoryError, match="is this document"):
        api.history_combine_copy(uid, path)
    api.history("set_settings", {"changes": {"enabled": False}})
    with pytest.raises(HistoryError, match="History is off"):
        api.history_combine(ws, uid, version=vid)
    with pytest.raises(HistoryError, match="History is off"):
        api.history_combine_copy(uid, path)
    with pytest.raises(HistoryError, match="History is off"):
        api.history_combined(ws, payload("x", settings), "abc", path=path)


def test_combine_a_save_as_copy_back_into_its_original(home):
    api = api_()
    turn_on(api)
    ws = api.new_document()["docId"]
    path = str(home / "paper.pwf")
    uid = save(api, ws, "Shared start.", path)["id"]
    settings = {"journal": "nature", "id": uid}
    # (Save As: a new document whose history starts with the original's)
    copy = str(home / "paper for Sam.pwf")
    cws = api.new_document()["docId"]
    api._selftest_save = copy   # (the save box's answer)
    cid = api.save_document(cws, payload("Shared start.", settings), path, save_as=True)["id"]
    assert cid != uid
    save(api, cws, "Sam's text.", copy, {"journal": "nature", "id": cid})
    save(api, ws, "My text.", path, settings)
    pick = api.history_combine_copy(uid, copy)
    assert pick["other"] == cid and pick["name"] == "paper for Sam"
    got = api.history_combine(ws, uid, theirs=pick["theirs"], other=cid)
    assert text_of(got["base"]["pandoc"]) == "Shared start."
    assert text_of(got["theirs"]["pandoc"]) == "Sam's text."
    assert got["name"] == "paper for Sam"
    api.history_keep_unsaved(ws, payload("My text.", settings), path, "paper")
    e = api.history_combined(ws, payload("My text. Sam's text.", settings), pick["theirs"], other=cid, path=path, name="paper")
    assert "paper for Sam" in e["note"]


# Export with History ----------------------------------------------------------------------------------

def test_export_with_history_opens_elsewhere_with_its_history(home, monkeypatch):
    api = api_()
    turn_on(api)
    ws, path, uid, settings, vid = two_drafts(api, home)
    api.history_checkpoint(ws, payload("Main text.", settings), "Sent to Sam", path, "paper")
    dest = str(home / "out" / "paper with history.pwf")
    os.makedirs(os.path.dirname(dest))
    got = api.history_export(uid, path, "paper", dest)
    assert got["path"] == dest and got["bytes"] > 0
    with zipfile.ZipFile(dest) as z:
        assert "history.bundle" in z.namelist() and "document.md" in z.namelist()
    # (opened here again: nothing new)
    again = api.open_document(dest)
    assert again["history"]["status"] == "unchanged"
    # (another computer: a fresh home, History off, then on)
    monkeypatch.setenv("PROSE_HOME", str(home / "home2"))
    import importlib

    import prose.app.api
    import prose.constants
    for m in (prose.constants, prose.app.api):
        importlib.reload(m)
    other = api_()
    opened = other.open_document(dest)
    assert opened["history"] == {"status": "off", "doc": None}
    assert not os.path.exists(os.path.join(str(home / "home2"), "history")), "History off: nothing written"
    turn_on(other)
    took = other.history_import(dest)
    assert took["status"] == "new" and took["doc"] == uid
    assert took["drafts"] == ["Long version"]
    listed = other.history("list", {"doc": uid})
    assert any(e["note"] == "Sent to Sam" for e in listed["entries"])
    assert {v["name"] for v in listed["versions"]} >= {"Main", "Long version"}
    # (saved here, the file keeps its id and loses the bundle: a fresh file)
    res = other.save_document(opened["docId"], payload("Main text.", opened["settings"]), dest)
    assert res["id"] == uid
    with zipfile.ZipFile(dest) as z:
        assert "history.bundle" not in z.namelist()


def test_export_without_history_and_an_ordinary_file_opened(home):
    from prose.history import HistoryError
    api = api_()
    ws = api.new_document()["docId"]
    path = str(home / "plain.pwf")
    res = save(api, ws, "Plain.", path)
    with pytest.raises(HistoryError, match="no history yet"):
        api.history_export(res["id"], path, "plain", str(home / "x.pwf"))
    assert "history" not in api.open_document(path)
    # (a damaged history member: the document opens, the trouble said)
    bad = str(home / "bad.pwf")
    with zipfile.ZipFile(path) as z, zipfile.ZipFile(bad, "w") as out:
        for n in z.namelist():
            out.writestr(n, z.read(n))
        out.writestr("history.bundle", b"not a bundle")
    turn_on(api)
    got = api.open_document(bad)
    assert got["history"]["status"] == "error" and got["history"]["error"]
    assert text_of(got["pandoc"]) == "Plain."


# Rename ------------------------------------------------------------------------------------------------

def test_renaming_a_file_in_prose_takes_its_history_along(home):
    api = api_()
    turn_on(api)
    ws = api.new_document()["docId"]
    path = str(home / "old name.pwf")
    uid = save(api, ws, "Text.", path)["id"]
    got = api.rename_document(path, "new name")
    assert got["path"].endswith("new name.pwf")
    rec = api.history_service.store.record(uid)
    assert os.path.basename(rec["path"]) == "new name.pwf"
    # (History off: it follows all the same)
    api.history("set_settings", {"changes": {"enabled": False}})
    got = api.rename_document(got["path"], "third name")
    assert os.path.basename(api.history_service.store.record(uid)["path"]) == "third name.pwf"


# GitHub backup ------------------------------------------------------------------------------------------

@pytest.fixture()
def github(home, monkeypatch):
    """labapp's GitHub stand-in, with what prose's backups also ask of GitHub: a backup's id, finding it
    by id once renamed, its default branch, and refusing to make backups (a GitHub app without the
    permission)."""
    from http.server import ThreadingHTTPServer
    import threading

    from prose._labapp import fakegithub as fg

    class Handler(fg._GitHubSync):
        def _route(self, method):
            fake = self.server.fake
            path = self.path.split("?")[0]
            token, login = self._login()
            if login and not fake.offline and not (path.endswith(".git") or ".git/" in path):
                parts = [p for p in path.split("/") if p]
                if path == "/user/repos" and method == "POST" and fake.refuse_make:
                    return self._json(403, {"message": "Resource not accessible by integration"})
                if parts[:1] == ["repositories"] and len(parts) == 2 and method == "GET":
                    for o, n in fake.repos():
                        if fake.repo_id(o, n) == int(parts[1]) and fake.access(o, n, login):
                            return self._json(200, fake.repo_view(o, n, login))
                    return self._json(404, {"message": "Not Found"})
                if len(parts) == 3 and parts[0] == "repos" and method == "PATCH" and fake.exists(parts[1], parts[2]):
                    body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
                    if "default_branch" in body:
                        fake.meta(parts[1], parts[2])["default_branch"] = body["default_branch"]
                        fake.save_meta(parts[1], parts[2])
                    return self._json(200, fake.repo_view(parts[1], parts[2], login))
            return super()._route(method)

    class Fake(fg.FakeGitHubSync):
        refuse_make = False

        def repo_id(self, owner, name):
            return self.meta(owner, name).setdefault("id", abs(hash((owner, name))) % 10 ** 8)

        def repo_view(self, owner, name, login):
            view = super().repo_view(owner, name, login)
            view["id"] = self.repo_id(owner, name)
            view["default_branch"] = self.meta(owner, name).get("default_branch", "draft-2")
            view["pushed_at"] = "2026-12-07T10:00:00Z"
            return view

        def rename(self, owner, name, new):
            self.repo_id(owner, name)
            self.save_meta(owner, name)
            with self.git_lock:   # (what git requests opened closed first: Windows won't move an open pack)
                self._close_opened()
                os.rename(self._repo_dir(owner, name), self._repo_dir(owner, new))
            self._metas.pop((owner, name), None)

        def delete(self, owner, name):
            assert self.delete_repository(owner, name)   # (the stand-in's own: closes what's open, retries on Windows)

        def start(self):
            os.makedirs(os.path.join(self.folder, "repos"), exist_ok=True)
            self._web = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
            self._obj = ThreadingHTTPServer(("127.0.0.1", 0), fg._ObjectsSync)
            for srv in (self._web, self._obj):
                srv.fake = self
                threading.Thread(target=srv.serve_forever, daemon=True).start()
            self.api = self.web = f"http://127.0.0.1:{self._web.server_address[1]}"
            self.objects = f"http://localhost:{self._obj.server_address[1]}"
            return self

    gh = Fake(str(home / "github"), client_id="Iv1.test").start()
    monkeypatch.setenv("PROSE_GITHUB_API", gh.api)
    monkeypatch.setenv("PROSE_GITHUB_WEB", gh.web)
    monkeypatch.setenv("PROSE_BACKUP_CLIENT_ID", "Iv1.test")
    yield gh
    gh.stop()


def sign_in(api):
    got = api.backup_sign_in()
    assert got["user_code"] == "WDJB-MJHT"
    for _ in range(200):
        st = api.backup_account()
        if st["signin"] and st["signin"]["state"] != "waiting":
            break
        time.sleep(0.05)
    assert api.backup_account()["login"] == "alice", api.backup_account()["signin"]


def backed_up(api, uid):
    for _ in range(400):
        st = api.history("backup_state", {"doc": uid})
        if not st.get("running") and (st.get("last_ok") or st.get("last_error")):
            return st
        time.sleep(0.05)
    raise AssertionError("no backup")


def test_no_account_nothing_offered_and_nothing_sent(home):
    api = api_()
    turn_on(api)
    st = api.backup_account()
    assert st == {"configured": False, "login": None, "signed_in": False, "signin": None}
    assert api.history("settings")["backup_available"] is False
    ws = api.new_document()["docId"]
    uid = save(api, ws, "Text.", str(home / "a.pwf"))["id"]
    assert api.history("list", {"doc": uid})["backup"]["available"] is False
    assert api.backups.target(uid) is None
    with pytest.raises(RuntimeError, match="isn't set up"):
        api.backup_sign_in()


def test_backup_made_private_and_empty_then_followed_when_renamed_or_deleted(home, github):
    api = api_()
    turn_on(api, backup=True, backup_when="manual")
    ws = api.new_document()["docId"]
    path = str(home / "Leaf paper, draft (1).pwf")   # (no colon: Windows refuses one in a file name)
    uid = save(api, ws, "Text.", path)["id"]
    assert api.history("settings")["backup_available"] is False, "not signed in: not offered"
    sign_in(api)
    assert api.history("settings")["backup_available"] is True
    assert api.history("list", {"doc": uid})["backup"]["available"] is True
    api.history("backup_now", {"doc": uid})
    st = backed_up(api, uid)
    assert st["last_ok"] and not st.get("last_error"), st
    name = f"prose-leaf-paper-draft-1-{uid[:6]}"
    assert github.exists("alice", name)
    meta = github.meta("alice", name)
    assert meta["private"] is True and "backed up by prose" in meta["description"]
    assert github.head("alice", name) is not None, "Main sent as main"
    assert api.prefs_get()["historyBackup"][uid]["name"] == name
    # (the next time it's asked, GitHub is told to show Main first)
    api.backups.target(uid)
    assert github.meta("alice", name)["default_branch"] == "main"
    # (renamed on GitHub: found by its id)
    github.rename("alice", name, "renamed-on-github")
    save(api, ws, "More text.", path, {"journal": "nature", "id": uid})
    target = api.backups.target(uid)
    assert target["url"].endswith("/alice/renamed-on-github.git")
    assert api.prefs_get()["historyBackup"][uid]["name"] == "renamed-on-github"
    # (deleted on GitHub: made again, and filled)
    github.delete("alice", "renamed-on-github")
    api.history("backup_now", {"doc": uid})
    time.sleep(0.2)
    st = backed_up(api, uid)
    assert github.exists("alice", "renamed-on-github") and github.head("alice", "renamed-on-github")


def test_backup_signed_out_offline_refused_and_renewed(home, github):
    api = api_()
    turn_on(api, backup=True, backup_when="manual")
    ws = api.new_document()["docId"]
    uid = save(api, ws, "Text.", str(home / "a.pwf"))["id"]
    sign_in(api)
    # (GitHub won't let prose's app make backups: said plainly)
    github.refuse_make = True
    with pytest.raises(Exception, match="hasn't been allowed to make private backups"):
        api.backups.target(uid)
    api.history("backup_now", {"doc": uid})
    st = backed_up(api, uid)
    assert "Administration" in st["last_error"] and not github.repos()
    github.refuse_make = False
    # (offline)
    github.offline = True
    with pytest.raises(Exception, match="couldn't be reached"):
        api.backups.target(uid)
    github.offline = False
    # (the token ran out: renewed with the refresh token)
    creds = api.backups.account._load()
    creds["expires_at"] = time.time() - 10
    before = creds["access_token"]
    assert api.backups.target(uid)["token"] != before
    # (the token kept only in the sign-in's own place, never in prose's settings)
    secret = os.path.join(os.environ["PROSE_HOME"], "prose-github-sign-in--backups-.secret")
    assert os.path.isfile(secret)
    with open(os.path.join(os.environ["PROSE_HOME"], "prefs.json"), encoding="utf-8") as fh:
        assert "ghu_" not in fh.read()
    # (signed out: nothing sent, nothing offered)
    api.backup_sign_out()
    assert api.backups.target(uid) is None
    assert api.history("settings")["backup_available"] is False
    assert not os.path.exists(secret)


def test_restore_from_backup_on_another_computer(home, github, monkeypatch):
    api = api_()
    turn_on(api, backup=True, backup_when="manual")
    ws = api.new_document()["docId"]
    path = str(home / "paper.pwf")
    uid = save(api, ws, "Text kept.", path)["id"]
    api.history_checkpoint(ws, payload("Text kept.", {"journal": "nature", "id": uid}), "Submitted", path, "paper")
    sign_in(api)
    api.history("backup_now", {"doc": uid})
    assert backed_up(api, uid)["last_ok"]
    # (a new computer)
    monkeypatch.setenv("PROSE_HOME", str(home / "home2"))
    import importlib

    import prose.app.api
    import prose.constants
    for m in (prose.constants, prose.app.api):
        importlib.reload(m)
    other = api_()
    with pytest.raises(RuntimeError, match="Sign in"):
        other.backup_list()
    sign_in(other)
    listed = other.backup_list()
    assert [b["title"] for b in listed] == ["paper"]
    from prose.history import HistoryError
    with pytest.raises(HistoryError, match="History is off"):
        other.backup_restore(listed[0]["owner"], listed[0]["name"])
    turn_on(other)
    dest = str(home / "restored.pwf")
    got = other.backup_restore(listed[0]["owner"], listed[0]["name"], listed[0]["id"], dest=dest)
    assert got["path"] == dest and got["doc"] == uid and got["status"] == "new"
    opened = other.open_document(dest)
    assert opened["settings"]["id"] == uid and text_of(opened["pandoc"]) == "Text kept."
    assert any(e["note"] == "Submitted" for e in other.history("list", {"doc": uid})["entries"])
    assert other.prefs_get()["historyBackup"][uid]["name"] == listed[0]["name"]
    # (brought in again: its file is there now, nothing asked)
    again = other.backup_restore(listed[0]["owner"], listed[0]["name"])
    assert again["existing"] is True and again["status"] == "unchanged"


def test_open_as_copy_says_whether_a_sent_copy_was_kept_whole(home):
    """(the editor warns, as for a Restore, when a copy kept when sending 2-7 Dec 2026 isn't whole)"""
    api = api_()
    turn_on(api)
    ws = api.new_document()["docId"]
    path = str(home / "paper.pwf")
    uid = save(api, ws, "Text.", path)["id"]
    whole = api.keep_version(ws, uid, payload("Text.", {"journal": "nature", "id": uid, "sentVersion": None}), "Sent as Word", path, "paper")
    older = api.keep_version(ws, uid, payload("Text, then.", {"journal": "nature", "id": uid}), "Sent as Word", path, "paper")
    assert api.history_open_copy(uid, whole, "a", str(home / "a.pwf"))["whole"] is True
    assert api.history_open_copy(uid, older, "b", str(home / "b.pwf"))["whole"] is False
