"""Crash protection: recovery copies of unsaved changes (found again only when the prose that kept
them has stopped), the versions an earlier prose kept (read only, since History keeps each save),
document ids, and renaming a document's file."""
import datetime as dt
import gzip
import json
import os
import shutil
import subprocess
import sys
import time

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


@pytest.fixture()
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.constants
    import prose.recovery
    import prose.versions
    import prose.workspace
    for m in (prose.constants, prose.workspace, prose.recovery, prose.versions):
        importlib.reload(m)
    return tmp_path


def payload(text: str, assets=()):
    doc = {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [{"t": "Para", "c": [{"t": "Str", "c": text}]}]}
    return {"pandoc": doc, "review": {"comments": {}}, "references": [], "settings": {"journal": "nature"},
            "assets": list(assets), "words": len(text.split())}


def figure(folder: str, name: str = "abc123.png", data: bytes = b"\x89PNG fake figure") -> str:
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, name), "wb") as fh:
        fh.write(data)
    return name


def run_prose_python(code: str, wait: bool = True):
    """Python in another process with the same settings folder, as another prose would be."""
    proc = subprocess.Popen([sys.executable, "-c", code], cwd=ROOT, env=os.environ.copy(),
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if wait:
        out, err = proc.communicate(timeout=60)
        assert proc.returncode == 0, err
    return proc


def test_copy_kept_beside_the_figures(home):
    from prose import recovery
    assets = str(home / "work" / "assets")
    name = figure(assets)
    recovery.save_copy("doc1", payload("Unsaved words.", [name]), "/x/paper.prose", "paper", assets)
    d = recovery.folder("doc1")
    copy = json.load(open(os.path.join(d, "copy.json")))
    assert copy["pandoc"]["blocks"][0]["c"][0]["c"] == "Unsaved words."
    assert os.stat(os.path.join(d, "assets", name)).st_ino == os.stat(os.path.join(assets, name)).st_ino, "a hard link"
    assert recovery.left_behind() == [], "this prose still has it open"
    # A figure taken out of the document goes from the copy too
    recovery.save_copy("doc1", payload("No figure now."), "/x/paper.prose", "paper", assets)
    assert os.listdir(os.path.join(d, "assets")) == []
    recovery.discard("doc1")
    assert not os.path.exists(d)


def test_a_crashed_proses_copy_is_offered_and_taken_over(home):
    from prose import recovery
    # Another prose keeps a copy, then stops without closing the document (os._exit: no clean-up)
    run_prose_python(
        "import os; from prose import recovery, workspace\n"
        "a = os.path.join(os.environ['PROSE_CACHE'], 'other'); os.makedirs(a, exist_ok=True)\n"
        "open(os.path.join(a, 'fig9.pdf'), 'wb').write(b'%PDF fake')\n"
        "doc = {'pandoc-api-version': [1, 23, 1], 'meta': {}, 'blocks': [{'t': 'Para', 'c': [{'t': 'Str', 'c': 'Crash'}]}]}\n"
        "recovery.save_copy('crashed', {'pandoc': doc, 'assets': ['fig9.pdf'], 'words': 1}, None, 'Untitled', a)\n"
        "os._exit(0)\n")
    left = recovery.left_behind()
    assert [e["session"] for e in left] == ["crashed"] and left[0]["name"] == "Untitled" and left[0]["path"] is None
    new_assets = str(home / "new" / "assets")
    got = recovery.restore("crashed", "newdoc", new_assets)
    assert got["pandoc"]["blocks"][0]["c"][0]["c"] == "Crash"
    assert os.path.isfile(os.path.join(new_assets, "fig9.pdf"))
    assert os.path.isdir(recovery.folder("newdoc")) and not os.path.exists(recovery.folder("crashed"))
    assert recovery.left_behind() == [], "taken over: this prose holds it now"


def test_a_copy_someone_is_reading_just_then_is_taken_over_all_the_same(home, monkeypatch, windows_locks):
    """Windows moves no folder with a file open in it: another prose looking whether the lock is free, or a
    virus scanner, holds one for a moment. Taking the copy over waits for that, and has lost nothing if it lasts."""
    import threading
    from prose import recovery
    from prose._labapp import kept
    from prose._labapp.oslock import try_lock
    monkeypatch.setattr(kept, "ON_WINDOWS", True)
    recovery.save_copy("crashed", payload("Unsaved words."), None, "Untitled", str(home / "assets"))
    recovery._unlock("crashed")
    lock = os.path.join(recovery.folder("crashed"), "owner.lock")

    def hold(seconds):
        fd = os.open(lock, os.O_RDWR)
        assert try_lock(fd)
        t = threading.Timer(seconds, os.close, [fd])
        t.start()
        return t
    monkeypatch.setattr(kept.replace, "__defaults__", (0.1,))
    t = hold(1)
    with pytest.raises(PermissionError):
        recovery.restore("crashed", "newdoc", str(home / "new"))
    t.join()
    assert [e["session"] for e in recovery.left_behind()] == ["crashed"], "still there, and offered"
    monkeypatch.setattr(kept.replace, "__defaults__", (30.0,))
    t = hold(0.3)
    got = recovery.restore("crashed", "newdoc", str(home / "new"))
    t.join()
    assert got["pandoc"]["blocks"][0]["c"][0]["c"] == "Unsaved words."
    assert recovery.left_behind() == [] and not os.path.exists(recovery.folder("crashed"))


def test_a_running_proses_copy_is_left_alone(home):
    from prose import recovery
    proc = run_prose_python(
        "import os, time; from prose import recovery\n"
        "doc = {'pandoc-api-version': [1, 23, 1], 'meta': {}, 'blocks': []}\n"
        "recovery.save_copy('running', {'pandoc': doc, 'assets': []}, None, 'Busy', os.environ['PROSE_CACHE'])\n"
        "print('kept', flush=True); time.sleep(30)\n", wait=False)
    try:
        assert proc.stdout.readline().strip() == "kept"
        assert recovery.left_behind() == []
    finally:
        proc.kill()
        proc.wait()
    assert [e["session"] for e in recovery.left_behind()] == ["running"], "once it stops, it's offered"


def test_a_killed_proses_copy_is_offered_at_once(home, monkeypatch):
    """A prose killed outright (SIGKILL: no clean-up at all) holding a copy: offered as soon as
    prose looks again, each decision in the log; the checks after start-up offer it once."""
    import types

    from prose import recovery
    from prose.app.api import Api
    said = []
    monkeypatch.setattr(recovery, "_log", said.append)
    proc = run_prose_python(
        "import os, time; from prose import recovery\n"
        "doc = {'pandoc-api-version': [1, 23, 1], 'meta': {}, 'blocks': [{'t': 'Para', 'c': [{'t': 'Str', 'c': 'Typed'}]}]}\n"
        "recovery.save_copy('killed', {'pandoc': doc, 'assets': [], 'words': 1}, '/x/paper.prose', 'paper', os.environ['PROSE_CACHE'])\n"
        "print('kept', flush=True); time.sleep(60)\n", wait=False)
    try:
        assert proc.stdout.readline().strip() == "kept"
        api = types.SimpleNamespace()
        assert Api.recovery_left(api, True) == [], "held by a running prose"
        assert any("killed skipped: a running prose holds it" in s for s in said)
    finally:
        proc.kill()   # (SIGKILL; on Windows, TerminateProcess)
        proc.wait()
    t0 = time.monotonic()
    left = Api.recovery_left(api, True)
    assert [e["session"] for e in left] == ["killed"] and left[0]["name"] == "paper" and time.monotonic() - t0 < 1
    assert any("killed left by a prose that stopped" in s for s in said)
    assert Api.recovery_left(api, True) == [], "offered once by the checks after start-up"
    assert [e["session"] for e in Api.recovery_left(api)] == ["killed"], "File ▸ Recover Unsaved Changes… lists it still"
    recovery.discard("killed")
    assert any("killed removed" in s for s in said) and recovery.left_behind() == []


def test_a_copy_that_cant_be_kept_is_said(home, monkeypatch):
    """recovery_save without the document's working folder: False (the editor tries again), and
    said in the log."""
    import types

    from prose import recovery
    from prose.app.api import Api
    said = []
    monkeypatch.setattr(recovery, "_log", said.append)
    assert Api.recovery_save(types.SimpleNamespace(workspaces={}), "gone1", payload("x"), None, "x") is False
    assert said and "gone1: no copy kept" in said[0]


def local(y, mo, d, h, mi):
    return dt.datetime(y, mo, d, h, mi).timestamp()


def test_versions_an_earlier_prose_kept_are_read_where_they_are(home):
    import old_versions
    from prose import versions
    assert not hasattr(versions, "keep") and not hasattr(versions, "delete"), "prose keeps no versions of its own any more"
    assets = str(home / "work" / "assets")
    a, b = figure(assets, "aaa.png"), figure(assets, "bbb.png", b"\x89PNG other")
    now = time.time()
    old_versions.keep("doc-id", payload("First draft.", [a]), "/x/paper.prose", "paper", assets, now=now - 7200)
    old_versions.keep("doc-id", payload("Second draft here.", [a]), "/x/paper.prose", "paper", assets, now=now - 60)
    old_versions.keep("doc-id", payload("Third draft, now with more.", [a, b]), "/x/paper2.prose", "paper2", assets, now=now)
    before = old_versions.fingerprint(versions.folder("doc-id"))
    got = versions.listing("doc-id")
    assert [v["words"] for v in got["versions"]] == [5, 3, 2], "newest first"
    assert got["versions"][0]["name"] == "paper2" and got["bytes"] > 0
    assert sorted(os.listdir(os.path.join(versions.folder("doc-id"), "assets"))) == ["aaa.png", "bbb.png"], "each figure once"
    out = str(home / "open" / "assets")
    first = versions.load("doc-id", got["versions"][2]["id"], out)
    assert first["pandoc"]["blocks"][0]["c"][0]["c"] == "First draft."
    assert os.listdir(out) == ["aaa.png"]
    assert versions.last_path("doc-id") == "/x/paper2.prose"
    assert old_versions.fingerprint(versions.folder("doc-id")) == before, "only read"


def test_save_keeps_ids_and_rename(home, monkeypatch):
    import importlib

    import prose.app.api
    importlib.reload(prose.app.api)
    from prose import constants
    from prose.app.api import Api
    api = Api()
    ws_id = api.new_document()["docId"]
    p1 = str(home / "paper.prose")
    res = api.save_document(ws_id, payload("One."), p1)
    doc_id = res["id"]
    assert res["path"] == p1 and doc_id
    res2 = api.save_document(ws_id, {**payload("Two words."), "settings": {"journal": "nature", "id": doc_id}}, p1)
    assert res2["id"] == doc_id, "the same file keeps its id"
    assert [e["words"] for e in api.history("list", {"doc": doc_id})["entries"]] == [2, 1], "each save a checkpoint (History)"
    assert not os.path.exists(os.path.join(constants.SETTINGS_DIR, "versions")), "no versions of prose's own"
    # Save As somewhere else: a new file, with a history of its own
    p2 = str(home / "copy.prose")
    monkeypatch.setattr(api, "_dialog_save", lambda name, types: p2)
    res3 = api.save_document(ws_id, {**payload("Copy."), "settings": {"journal": "nature", "id": doc_id}}, p1, save_as=True)
    assert res3["path"] == p2 and res3["id"] != doc_id
    # A copy of the file (a Finder duplicate) starts a history of its own when it's saved; the
    # original keeps its own
    dup = str(home / "paper copy.prose")
    shutil.copyfile(p1, dup)
    res_dup = api.save_document(ws_id, {**payload("Dup."), "settings": {"journal": "nature", "id": doc_id}}, dup)
    assert res_dup["id"] != doc_id
    assert api.save_document(ws_id, {**payload("Three more words."), "settings": {"journal": "nature", "id": doc_id}}, p1)["id"] == doc_id
    # Renaming: in the same folder; a name already taken, or one with a slash, says why
    assert api.rename_document(p1, "copy")["error"].startswith("There's already a file")
    assert "can't start" in api.rename_document(p1, "a/b")["error"]
    got = api.rename_document(p1, "Final paper.prose")
    assert got == {"path": str(home / "Final paper.prose"), "name": "Final paper"}
    assert os.path.isfile(got["path"]) and not os.path.exists(p1)
    assert api.prefs_get()["recent"][0] == got["path"] and p1 not in api.prefs_get()["recent"]
    assert api.rename_document(got["path"], "final paper")["name"] == "final paper", "a change of case"
    # The renamed file's history follows it: its id didn't change
    assert api.history_service.store.record(doc_id)["path"] == os.path.abspath(str(home / "final paper.prose"))


def test_a_checkpoint_not_kept_is_said(home, monkeypatch):
    """The save works; the checkpoint that couldn't be kept (a full disk, a locked folder) comes back
    with it, for the editor to say."""
    import importlib

    import prose.app.api
    importlib.reload(prose.app.api)
    from prose.app.api import Api
    api = Api()
    ws_id = api.new_document()["docId"]

    def full(*a, **k):
        raise OSError(28, "No space left on device")
    monkeypatch.setattr(api.history_service, "saved", full)
    res = api.save_document(ws_id, payload("Saved anyway."), str(home / "full.prose"))
    assert os.path.isfile(res["path"]) and "No space left" in res["historyError"]


def test_save_checks_the_file_hasnt_changed_since(home):
    """A file changed on disk since it was opened or saved here (a sync from another computer, the
    same file saved from another window) isn't written over without asking: the save says so."""
    import importlib

    import prose.app.api
    importlib.reload(prose.app.api)
    from prose.app.api import Api
    api = Api()
    ws_id = api.new_document()["docId"]
    p = str(home / "synced.prose")
    first = api.save_document(ws_id, payload("One."), p)
    assert first["stamp"]
    opened = api.open_document(p)
    assert opened["stamp"] == first["stamp"]
    again = api.save_document(ws_id, {**payload("Two."), "settings": {"journal": "nature", "id": first["id"]}}, p, False, first["stamp"])
    assert "conflict" not in again and again["stamp"] != first["stamp"]
    # Another computer's change arrives (Dropbox)
    time.sleep(0.01)
    other = Api()
    ws2 = other.new_document()["docId"]
    other.save_document(ws2, {**payload("Their words."), "settings": {"journal": "nature", "id": first["id"]}}, p)
    clash = api.save_document(ws_id, {**payload("Mine."), "settings": {"journal": "nature", "id": first["id"]}}, p, False, again["stamp"])
    assert clash["conflict"] and clash["path"] == p
    assert "Their words." in api.open_document(p)["pandoc"]["blocks"][0]["c"][0]["c"] or "Their" in json.dumps(api.open_document(p)["pandoc"]), "not written over"
    forced = api.save_document(ws_id, {**payload("Mine."), "settings": {"journal": "nature", "id": first["id"]}}, p, False, again["stamp"], True)
    assert "conflict" not in forced and "Mine." in json.dumps(api.open_document(p)["pandoc"])
