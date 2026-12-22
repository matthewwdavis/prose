"""History phases 3-6 in prose (prose/app/api.py, prose/backup.py): Combine another draft or a copy
into the open draft (three sides for the editor, the result kept so Undo Combine works), Export with
History and opening one (with History on, as it is unless turned off, and off, again, and a file
with no history), a file renamed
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


def turn_off(api):
    api.history("set_settings", {"changes": {"enabled": False}})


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
    # (another computer: a fresh home, History on as it is unless turned off: taken in on opening)
    monkeypatch.setenv("PROSE_HOME", str(home / "home3"))
    import importlib

    import prose.app.api
    import prose.constants
    for m in (prose.constants, prose.app.api):
        importlib.reload(m)
    fresh = api_()
    first = fresh.open_document(dest)
    assert first["history"]["status"] == "new" and first["history"]["doc"] == uid
    assert any(e["note"] == "Sent to Sam" for e in fresh.history("list", {"doc": uid})["entries"])
    fresh.history_close()
    # (another computer with History turned off, then on)
    monkeypatch.setenv("PROSE_HOME", str(home / "home2"))
    for m in (prose.constants, prose.app.api):
        importlib.reload(m)
    other = api_()
    turn_off(other)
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
    turn_off(api)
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
    """labapp's GitHub stand-in as the suite's GitHub App sees it: installed on alice's account (its
    rules on, as GitHub has them), each backup's id, renaming and deleting as on GitHub."""
    from prose._labapp.fakegithub import FakeGitHubSync

    gh = FakeGitHubSync(str(home / "github"), client_id="Iv1.test").start()
    gh.install("alice")
    monkeypatch.setenv("PROSE_GITHUB_API", gh.api)
    monkeypatch.setenv("PROSE_GITHUB_WEB", gh.web)
    monkeypatch.setenv("PROSE_BACKUP_CLIENT_ID", "Iv1.test")
    yield gh
    gh.stop()


def sign_in(api):
    got = api.history_backup("sign_in")
    assert got["state"] == "waiting" and got["signin"]["user_code"] == "WDJB-MJHT", got
    for _ in range(200):
        st = api.history_backup("status")
        if st["state"] != "waiting":
            break
        time.sleep(0.05)
    st = api.history_backup("status")
    assert st["state"] == "signed_in" and st["login"] == "alice" and st["signed_in"] is True, st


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
    st = api.history_backup("status")
    assert st["state"] == "not_set_up" and st["signed_in"] is False and st["login"] is None and not st["set_up"], st
    assert "isn't set up in this copy of prose" in st["text"]
    assert "on this computer only" in st["text"] and "File ▸ Export with History…" in st["text"], "what to do meanwhile (Settings ▸ History's line)"
    assert api.history("settings")["backup_available"] is False
    ws = api.new_document()["docId"]
    uid = save(api, ws, "Text.", str(home / "a.pwf"))["id"]
    assert api.history("list", {"doc": uid})["backup"]["available"] is False
    assert api.backups.target(uid) is None
    with pytest.raises(RuntimeError, match="isn't set up in this copy of prose yet"):
        api.history_backup("sign_in")
    with pytest.raises(RuntimeError, match="isn't set up"):
        api.backup_list()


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
    # (the next time it's asked, GitHub is told to show Main first, once: GitHub made another draft the first)
    github.meta("alice", name)["default_branch"] = "draft-2"
    api.backups.target(uid)
    assert github.meta("alice", name)["default_branch"] == "main" and api.prefs_get()["historyBackup"][uid].get("main") is True
    # (renamed on GitHub: found by its id)
    github.rename("alice", name, "renamed-on-github")
    save(api, ws, "More text.", path, {"journal": "nature", "id": uid})
    target = api.backups.target(uid)
    assert target["url"].endswith("/alice/renamed-on-github.git")
    assert api.prefs_get()["historyBackup"][uid]["name"] == "renamed-on-github"
    # (deleted on GitHub: made again, and filled)
    assert github.delete_repository("alice", "renamed-on-github")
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
    github.install("alice", permissions={"contents": "write", "metadata": "read"})
    with pytest.raises(Exception, match="hasn't been allowed to make new private backups"):
        api.backups.target(uid)
    api.history("backup_now", {"doc": uid})
    st = backed_up(api, uid)
    assert "“Repository creation”" in st["last_error"] and "Administration" not in st["last_error"] and not github.repos(), st   # (labapp main 43f13b5: named as Repository creation only)
    assert api.history_backup("check")["state"] == "missing_permission"
    github.install("alice")
    # (offline)
    github.offline = True
    with pytest.raises(Exception, match="couldn't be reached"):
        api.backups.target(uid)
    github.offline = False
    # (the token ran out: renewed with the refresh token)
    acc = api.backups.account
    creds = dict(acc._load(fresh=True))
    before = creds["access_token"]
    acc.store.set(json.dumps({**creds, "expires_at": time.time() - 10}))
    acc._load(fresh=True)
    assert api.backups.target(uid)["token"] != before
    # (the token kept only in the sign-in's own place, never in prose's settings)
    secret = os.path.join(os.environ["PROSE_HOME"], "prose-github-sign-in--backups-.secret")
    assert os.path.isfile(secret)
    with open(os.path.join(os.environ["PROSE_HOME"], "prefs.json"), encoding="utf-8") as fh:
        assert "ghu_" not in fh.read()
    # (signed out: nothing sent, nothing offered)
    api.history_backup("sign_out")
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
    turn_off(other)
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


def test_backup_entries_saved_before_the_shared_sign_in_still_work(home, github):
    """A document's place kept by prose's own backup code (round 3: "main_default", the restore's "path")
    is found as before, with no second backup made."""
    api = api_()
    turn_on(api, backup=True, backup_when="manual")
    ws = api.new_document()["docId"]
    uid = save(api, ws, "Text.", str(home / "old.pwf"))["id"]
    sign_in(api)
    api.history("backup_now", {"doc": uid})
    assert backed_up(api, uid)["last_ok"]
    entry = api.prefs_get()["historyBackup"][uid]
    old = {"owner": entry["owner"], "name": entry["name"], "id": entry["id"], "main_default": True, "path": str(home / "old.pwf")}
    api.prefs_set({"historyBackup": {uid: old}})
    target = api.backups.target(uid)
    assert target["url"].endswith(f"/{entry['owner']}/{entry['name']}.git")
    assert len(github.repos()) == 1
    assert api.prefs_get()["historyBackup"][uid]["id"] == entry["id"]


def test_history_closes_on_quit_after_a_save(home):
    """Quitting (window.py) closes History after the windows: its background work after a save
    stopped or finished, the store closed within about 5 s; opened again when next asked."""
    api = api_()
    turn_on(api)
    ws = api.new_document()["docId"]
    uid = save(api, ws, "Text.", str(home / "quit.pwf"))["id"]
    t0 = time.monotonic()
    assert api.history_service.close() is True
    assert time.monotonic() - t0 < 6
    assert api.history("list", {"doc": uid})["entries"], "opened again when asked"
