"""History in prose (prose/history.py, the API's glue to the shared service): on by default (since
prose 0.3.0), saves and unsaved editing are checkpoints; off (the person's choice), nothing new is
kept and nothing of History is written, but for a copy sent as Word or to Google Docs and a file
changed outside prose before prose saves over it. The versions an earlier prose kept (up to 0.2.0)
are brought in at the start, History on or off, with their ids, and never changed; the Google Docs
/ Word round trips' named copies are found again by id either way, a Finder copy's first save
follows Settings ▸ History, Save As and Open as Copy carry the history, and a checkpoint loads back
with the document's own id. Scratch homes only."""
import hashlib
import json
import os
import shutil
import time
import zipfile

import pytest

import old_versions


@pytest.fixture()
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.app.api
    import prose.constants
    import prose.recovery
    import prose.versions
    import prose.workspace
    for m in (prose.constants, prose.workspace, prose.recovery, prose.versions, prose.app.api):
        importlib.reload(m)
    return tmp_path


def doc(text: str) -> dict:
    return {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [{"t": "Para", "c": [{"t": "Str", "c": text}]}]}


def payload(text: str, settings: dict | None = None, assets=()) -> dict:
    return {"pandoc": doc(text), "review": {"comments": {}}, "references": [], "settings": dict(settings or {"journal": "nature"}),
            "assets": list(assets), "words": len(text.split())}


def text_of(pandoc: dict) -> str:
    return pandoc["blocks"][0]["c"][0]["c"]


def api_():
    from prose.app.api import Api
    return Api()


def turn_on(api, **more):
    api.history("set_settings", {"changes": {"enabled": True, **more}})
    for _ in range(300):
        got = api.history("import")
        if not got["running"]:
            return got
        time.sleep(0.05)
    raise AssertionError("the import didn't finish")


def save(api, ws, text, path, settings=None, **kw):
    return api.save_document(ws, payload(text, settings), path, **kw)


def write_prefs(prefs: dict) -> None:
    """The settings file as an earlier prose left it (before this run reads it)."""
    from prose import constants
    os.makedirs(constants.SETTINGS_DIR, exist_ok=True)
    with open(os.path.join(constants.SETTINGS_DIR, "prefs.json"), "w", encoding="utf-8") as fh:
        json.dump(prefs, fh)


def wait_import(api):
    for _ in range(600):
        got = api.history("import")
        if not got["running"]:
            return got
        time.sleep(0.05)
    raise AssertionError("the import didn't finish")


def sha(path) -> str:
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


def an_earlier_prose_saved(home, text="Saved by an earlier prose.", versions=("First draft.", "Second draft."), labels=(None, "Sent to Sam")):
    """A document an earlier prose (0.2.0, History never turned on) saved: its file, with an id, and the
    versions it kept of each save (the newest the file as it is). (uid, path, [version entries])."""
    from prose import docfile, pandoc_io
    path = str(home / "paper.pwf")
    uid = "d" * 32
    assets = str(home / "old-assets")
    os.makedirs(assets, exist_ok=True)
    now = time.time() - 3 * 86400
    kept = []
    for i, (t, label) in enumerate(zip(versions + (text,), labels + (None,))):
        kept.append(old_versions.keep(uid, payload(t, {"journal": "nature", "id": uid}), path, "paper", assets,
                                      now=now + i * 600, label=label))
    pd = doc(text)
    docfile.save(path, pandoc_io.json_to_md(pd), {"comments": {}}, [], {"journal": "nature", "id": uid}, assets, [], pd)
    return uid, path, kept


def test_history_is_on_by_default_and_off_keeps_nothing_new(home):
    from prose import constants
    api = api_()
    rules = api.history("settings")["rules"]
    assert rules["enabled"] is True and rules["chosen"] is False, "on for someone new, by default"
    assert api.prefs_get()["history"]["enabled"] is True, "the editor's settings say so too (historyOn)"
    ws = api.new_document()["docId"]
    path = str(home / "a.pwf")
    res = save(api, ws, "First.", path)
    entries = api.history("list", {"doc": res["id"]})["entries"]
    assert [e["kind"] for e in entries] == ["save"], "a save is a checkpoint"
    assert not os.path.exists(os.path.join(constants.SETTINGS_DIR, "versions")), "prose keeps no versions of its own any more"
    # Turned off by the person: theirs from now on, and nothing new is kept when they save or edit
    api.history("set_settings", {"changes": {"enabled": False}})
    assert api.history("settings")["rules"]["chosen"] is True
    res2 = save(api, ws, "Second.", path, {"journal": "nature", "id": res["id"]}, expected=res["stamp"])
    assert "historyError" not in res2 and len(api.history("list", {"doc": res["id"]})["entries"]) == 1
    assert api.recovery_save(ws, payload("Unsaved.", {"journal": "nature", "id": res["id"]}), path, "a") is True
    assert len(api.history("list", {"doc": res["id"]})["entries"]) == 1
    assert not os.path.exists(os.path.join(constants.SETTINGS_DIR, "versions"))
    # ... and it stays off at the next start
    assert api_().history("settings")["rules"]["enabled"] is False


def test_switched_off_before_anything_is_kept_nothing_of_history_is_written(home):
    from prose import constants
    write_prefs({"history": {"enabled": False}})   # (turned off in an earlier prose)
    api = api_()
    assert api.history("settings")["rules"]["enabled"] is False and api.history("settings")["rules"]["chosen"] is True
    ws = api.new_document()["docId"]
    res = save(api, ws, "First.", str(home / "a.pwf"))
    assert api.history("list", {"doc": res["id"]})["enabled"] is False
    api.history_start().join(10)
    assert api.recovery_save(ws, payload("Unsaved.", {"journal": "nature", "id": res["id"]}), res["path"], "a") is True
    assert not os.path.exists(os.path.join(constants.SETTINGS_DIR, "history")), "nothing of History: no store, no import"
    assert not os.path.exists(os.path.join(constants.SETTINGS_DIR, "versions"))


@pytest.mark.parametrize("before", ["never set", "offer declined", "turned on", "turned off"])
def test_a_document_from_an_earlier_prose_loses_nothing(home, before):
    """Someone who used prose 0.2.0: its versions are brought into History at the start (History on
    or off), with their ids, times, names and words, and never changed; the document opens as it
    is; History is on unless they had turned it off, and one notice says which."""
    from prose import constants, docfile, versions
    uid, path, kept = an_earlier_prose_saved(home)
    prefs = {"never set": {"recent": [path]}, "offer declined": {"recent": [path], "historyOffered": True},
             "turned on": {"history": {"enabled": True}}, "turned off": {"history": {"enabled": False}, "historyOffered": True}}[before]
    write_prefs(prefs)
    old = os.path.join(constants.SETTINGS_DIR, "versions")
    print_before, file_before = old_versions.fingerprint(old), sha(path)
    api = api_()
    on = before != "turned off"
    assert api.history("settings")["rules"]["enabled"] is on
    assert "historyOffered" not in api.prefs_get(), "the old offer's flag is retired"
    api.history_start().join(30)
    got = wait_import(api)
    assert got["error"] is None
    entries = api.history("list", {"doc": uid})["entries"]
    assert sorted(e["id"] for e in entries) == sorted(v["id"] for v in kept), "every version, with its id"
    by_id = {e["id"]: e for e in entries}
    for v in kept:
        e = by_id[v["id"]]
        assert abs(e["t"] - v["t"]) < 0.01 and e["words"] == v["words"]
        assert e["named"] == bool(v.get("label")) and (e["note"] or None) == v.get("label")
    notices = api.history("notices")
    assert [n["kind"] for n in notices if n["kind"].startswith("history_")] == (["history_on"] if before in ("never set", "offer declined") else ["history_off"] if before == "turned off" else [])
    assert all("git" not in n["text"].lower() for n in notices)
    told = [n["text"] for n in notices if n["kind"].startswith("history_")]   # (its versions named: there were some)
    assert all("with the earlier versions it kept before" in t or "The ones it kept before" in t for t in told)
    # Opened as it is; nothing an earlier prose kept is changed, moved or removed
    opened = api.open_document(path)
    assert text_of(opened["pandoc"]) == "Saved by an earlier prose." and opened["settings"]["id"] == uid
    assert sha(path) == file_before
    assert old_versions.fingerprint(old) == print_before
    # Saved again: with History on a checkpoint, the old versions still as they were, and readable by an earlier prose
    res = api.save_document(opened["docId"], payload("Saved by this prose.", opened["settings"]), path, expected=opened.get("stamp"))
    assert res["id"] == uid and docfile.read_id(path) == uid
    assert len(api.history("list", {"doc": uid})["entries"]) == len(kept) + (1 if on else 0)
    assert old_versions.fingerprint(old) == print_before
    assert [v["id"] for v in versions.listing(uid)["versions"]] == [v["id"] for v in reversed(kept)]
    # A second start: nothing brought in twice, no second notice
    api2 = api_()
    api2.history_start().join(30)
    wait_import(api2)
    assert len(api2.history("list", {"doc": uid})["entries"]) == len(kept) + (1 if on else 0)
    assert not [n for n in api2.history("notices") if n["kind"].startswith("history_")]


@pytest.mark.parametrize("before", ["never set", "turned off"])
def test_the_notice_names_no_earlier_versions_when_prose_kept_none(home, before):
    """Someone who used prose before (a settings file) but whose prose kept no versions: the one
    notice says History is on (or stays off) without claiming earlier versions were brought in."""
    from prose import constants
    write_prefs({"never set": {"recent": []}, "turned off": {"history": {"enabled": False}}}[before])
    assert not os.path.exists(os.path.join(constants.SETTINGS_DIR, "versions"))
    api = api_()
    api.history_start().join(30)
    wait_import(api)
    told = [n for n in api.history("notices") if n["kind"].startswith("history_")]
    assert [n["kind"] for n in told] == (["history_on"] if before == "never set" else ["history_off"])
    text = told[0]["text"]
    assert ("History is now on" in text) if before == "never set" else ("History stays off" in text)
    assert "earlier versions" not in text and "kept before" not in text, text


def test_the_file_as_it_is_kept_before_its_first_save_with_history(home):
    """A document whose file History doesn't have as it is (saved by an earlier prose whose versions
    aren't brought in yet, or changed since): its first save with History keeps the file first."""
    from prose import docfile, pandoc_io
    path = str(home / "paper.pwf")
    uid = "e" * 32
    pd = doc("Written before History.")
    docfile.save(path, pandoc_io.json_to_md(pd), {"comments": {}}, [], {"journal": "nature", "id": uid}, str(home / "none"), [], pd)
    api = api_()
    opened = api.open_document(path)
    res = api.save_document(opened["docId"], payload("Saved with History.", opened["settings"]), path, expected=opened.get("stamp"))
    assert res["id"] == uid
    entries = api.history("list", {"doc": uid})["entries"]
    texts = [text_of(api.version_pandoc(opened["docId"], uid, e["id"])["pandoc"]) for e in entries]
    assert texts == ["Saved with History.", "Written before History."], "the file as it was, then the save"
    # (only the first time)
    save(api, opened["docId"], "Again.", path, opened["settings"], expected=res["stamp"])
    assert len(api.history("list", {"doc": uid})["entries"]) == 3


@pytest.mark.parametrize("on", [True, False])
def test_a_file_changed_outside_prose_is_kept_before_replace_it_saves_over_it(home, on):
    from prose import docfile, pandoc_io
    api = api_()
    ws = api.new_document()["docId"]
    path = str(home / "paper.pwf")
    res = save(api, ws, "Mine.", path)
    uid = res["id"]
    if not on:
        api.history("set_settings", {"changes": {"enabled": False}})
    time.sleep(0.01)
    pd = doc("Changed on another computer.")
    docfile.save(path, pandoc_io.json_to_md(pd), {"comments": {}}, [], {"journal": "nature", "id": uid}, str(home / "none"), [], pd)
    conflict = save(api, ws, "Mine, edited.", path, {"journal": "nature", "id": uid}, expected=res["stamp"])
    assert conflict.get("conflict") is True, "asked first"
    replaced = save(api, ws, "Mine, edited.", path, {"journal": "nature", "id": uid}, expected=res["stamp"], force=True)
    assert replaced["outside"] is True
    kept = [e for e in api.history("list", {"doc": uid})["entries"] if e["named"]]
    assert len(kept) == 1 and "changed outside prose" in kept[0]["note"]
    assert text_of(api.version_pandoc(ws, uid, kept[0]["id"])["pandoc"]) == "Changed on another computer."
    assert (api.history("list", {"doc": uid})["entries"][0]["named"]) is (not on), "off: that's all that's kept"


def test_no_git_on_the_computer_no_errors_and_no_nagging(home, monkeypatch):
    """Windows (and many Macs) have no git: History keeps, packs, exports and imports with its own
    code (dulwich), and says nothing about it."""
    from prose._labapp import history as engine
    monkeypatch.setattr(engine, "find_git", lambda: None)
    monkeypatch.setitem(engine._GIT, "path", None)
    uid, path, kept = an_earlier_prose_saved(home)
    write_prefs({"recent": [path]})
    api = api_()
    lines = []
    monkeypatch.setattr(api.history_service, "_log", lines.append)
    api.history_start().join(30)
    wait_import(api)
    opened = api.open_document(path)
    res = api.save_document(opened["docId"], payload("Saved without git.", opened["settings"]), path, expected=opened.get("stamp"))
    assert "historyError" not in res
    api.history_service._mark_upkeep(0)   # (the day's upkeep due: packing without git)
    save(api, opened["docId"], "Again without git.", path, opened["settings"], expected=res["stamp"])
    out = api.history_export(uid, path, dest=str(home / "with history.pwf"))
    assert out and os.path.getsize(out["path"]) > 0
    assert api.history_service.close() is True
    assert not [x for x in lines if "failed" in x or "Error" in x], lines
    kinds = [n["kind"] for n in api.history("notices")]
    assert kinds == ["history_on"], kinds   # (the one notice that it's on: nothing about git)
    again = api_()
    assert len(again.history("list", {"doc": uid})["entries"]) == len(kept) + 2


def test_round_trips_named_copies_found_by_id_on_and_off(home):
    from prose import constants
    uid, path, kept = an_earlier_prose_saved(home)
    api = api_()
    ws = api.open_document(path)["docId"]
    # A copy sent as Word by an earlier prose: found where it was kept, before the import brings it in
    sent_before = old_versions.keep(uid, payload("Sent before.", {"journal": "nature", "id": uid}), path, "paper",
                                    str(home / "old-assets"), label="Sent as Word")["id"]
    assert not os.path.exists(os.path.join(constants.SETTINGS_DIR, "history"))
    assert text_of(api.version_pandoc(ws, uid, sent_before)["pandoc"]) == "Sent before."
    assert any(v["id"] == sent_before and v["label"] == "Sent as Word" for v in api.versions_list(uid)["versions"])
    api.history_start().join(30)
    wait_import(api)
    # An id stamped before History (brought in) resolves with it on
    assert text_of(api.version_pandoc(ws, uid, sent_before)["pandoc"]) == "Sent before."
    vid = api.keep_version(ws, uid, payload("Sent to Google.", {"journal": "nature", "id": uid}), "Sent to Google Docs", path, "paper")
    entry = next(e for e in api.history("list", {"doc": uid})["entries"] if e["id"] == vid)
    # Sent again unchanged, under another name: both names kept
    again = api.keep_version(ws, uid, payload("Sent to Google.", {"journal": "nature", "id": uid}), "Sent as Word", path, "paper")
    notes = {e["id"]: e["note"] for e in api.history("list", {"doc": uid})["entries"] if e["named"]}
    assert again != vid and notes[vid] == "Sent to Google Docs" and notes[again] == "Sent as Word"
    assert entry["named"] and entry["note"] == "Sent to Google Docs"
    assert text_of(api.version_pandoc(ws, uid, vid)["pandoc"]) == "Sent to Google."
    listed = api.versions_list(uid)["versions"]
    assert any(v["id"] == vid and v["label"] == "Sent to Google Docs" for v in listed), "Combine's list of sent versions"
    # History off: the checkpoint's id still resolves (and the old version's)
    api.history("set_settings", {"changes": {"enabled": False}})
    assert text_of(api.version_pandoc(ws, uid, vid)["pandoc"]) == "Sent to Google."
    assert text_of(api.version_pandoc(ws, uid, sent_before)["pandoc"]) == "Sent before."
    # ... and a copy sent with it off is kept all the same, a named checkpoint (no version of its own)
    off = api.keep_version(ws, uid, payload("Off.", {"journal": "nature", "id": uid}), "Sent as Word", path, "paper")
    entry = next(e for e in api.history("list", {"doc": uid})["entries"] if e["id"] == off)
    assert entry["named"] and entry["note"] == "Sent as Word"
    assert text_of(api.version_pandoc(ws, uid, off)["pandoc"]) == "Off."
    from prose import versions
    assert off not in {v["id"] for v in versions.listing(uid)["versions"]}


def finder_copy(home, api, rule):
    from prose import docfile
    turn_on(api, duplicates=rule)
    ws = api.new_document()["docId"]
    path = str(home / "paper.pwf")
    uid = save(api, ws, "Original.", path)["id"]
    first = api.history("list", {"doc": uid})["entries"][0]["id"]
    copy = str(home / "paper copy.pwf")
    shutil.copyfile(path, copy)
    opened = api.open_document(copy)
    assert opened["settings"]["id"] == uid and docfile.read_id(copy) == uid
    return uid, first, copy, opened


@pytest.mark.parametrize("rule", ["own", "share", "empty"])
def test_a_finder_copy_follows_the_rule(home, rule):
    from prose import docfile
    api = api_()
    uid, first, copy, opened = finder_copy(home, api, rule)
    res = api.save_document(opened["docId"], payload("Copy's own.", opened["settings"]), copy)
    if rule == "share":
        assert res["id"] == uid
        return
    assert res["id"] != uid and docfile.read_id(copy) == res["id"]
    ids = [e["id"] for e in api.history("list", {"doc": res["id"]})["entries"]]
    assert (first in ids) == (rule == "own"), "own: starts with the original's; empty: from nothing"
    assert first in [e["id"] for e in api.history("list", {"doc": uid})["entries"]]
    assert not any(e["name"] == "paper copy" for e in api.history("list", {"doc": uid})["entries"]), "the copy's checkpoints aren't the original's"


def test_a_finder_copy_asked_first(home):
    api = api_()
    uid, first, copy, opened = finder_copy(home, api, "ask")
    before = os.path.getmtime(copy)
    res = api.save_document(opened["docId"], payload("Copy.", opened["settings"]), copy)
    assert res == {"ask": "duplicate", "path": os.path.abspath(copy), "name": "paper copy"}
    assert os.path.getmtime(copy) == before, "nothing written until they choose"
    res = api.save_document(opened["docId"], payload("Copy.", opened["settings"]), copy, history_choice="own")
    assert res["id"] != uid and first in [e["id"] for e in api.history("list", {"doc": res["id"]})["entries"]]


def test_unsaved_copy_keeps_its_editing_out_of_the_original(home):
    api = api_()
    uid, first, copy, opened = finder_copy(home, api, "own")
    assert api.recovery_save(opened["docId"], payload("Copy edits.", opened["settings"]), copy, "paper copy") is True
    assert api.history_keep_unsaved(opened["docId"], payload("Copy edits.", opened["settings"]), copy, "paper copy") is None
    assert [e["id"] for e in api.history("list", {"doc": uid})["entries"]] == [first]
    assert api.history_service.store.record(uid)["path"] == str(home / "paper.pwf")


def test_save_checkpoint_on_an_unsaved_copy_leaves_the_original_alone(home):
    """A Finder copy made, the original saved on, then Save Checkpoint in the copy's window before
    it's ever saved: the checkpoint mustn't go into the original's history and move its record to
    the copy's file (the original's next save would then be taken for the copy, and get a new id).
    The editor saves the copy first; with the rule "share" the two share one history anyway."""
    from prose import docfile
    from prose.history import HistoryError
    api = api_()
    uid, first, copy, opened = finder_copy(home, api, "own")
    path = str(home / "paper.pwf")
    ws = api.new_document()["docId"]
    res = save(api, ws, "Original, moved on.", path, {"journal": "nature", "id": uid})
    assert api.history_copy_unsaved(uid, copy) is True and api.history_copy_unsaved(uid, path) is False
    with pytest.raises(HistoryError):
        api.history_checkpoint(opened["docId"], payload("Original.", opened["settings"]), "From the copy", copy, "paper copy")
    assert api.history_service.store.record(uid)["path"] == path
    assert not any(e["named"] for e in api.history("list", {"doc": uid})["entries"])
    again = save(api, ws, "Original, saved again.", path, {"journal": "nature", "id": uid}, expected=res["stamp"])
    assert again["id"] == uid and docfile.read_id(path) == uid, "the original keeps its id"
    # Saved (as the editor does first), the copy has its own id and the checkpoint is its own
    mine = api.save_document(opened["docId"], payload("Original.", opened["settings"]), copy)
    assert mine["id"] != uid and api.history_copy_unsaved(mine["id"], copy) is False
    entry = api.history_checkpoint(opened["docId"], payload("Original.", {**opened["settings"], "id": mine["id"]}), "From the copy", copy, "paper copy")
    assert entry["named"] and api.history_service.store.record(mine["id"])["path"] == os.path.abspath(copy)
    # (shared histories: nothing to save first)
    api.history("set_settings", {"changes": {"duplicates": "share"}})
    shutil.copyfile(path, str(home / "shared.pwf"))
    assert api.history_copy_unsaved(uid, str(home / "shared.pwf")) is False


def test_editing_checkpoints_when_due(home):
    api = api_()
    turn_on(api, every_minutes=5)
    ws = api.new_document()["docId"]
    path = str(home / "paper.pwf")
    uid = save(api, ws, "Saved.", path)["id"]
    settings = {"journal": "nature", "id": uid}
    api.recovery_save(ws, payload("Edited.", settings), path, "paper")
    assert len(api.history("list", {"doc": uid})["entries"]) == 1, "not due: saved a moment ago"
    api.history_service._last[uid] -= 6 * 60   # (six minutes on)
    api.recovery_save(ws, payload("Edited more.", settings), path, "paper")
    entries = api.history("list", {"doc": uid})["entries"]
    assert len(entries) == 2 and entries[0]["kind"] == "editing"
    # Before the panel changes what's open: the unsaved work kept at once
    kept = api.history_keep_unsaved(ws, payload("Even more.", settings), path, "paper")
    assert kept["kind"] == "editing" and api.history("list", {"doc": uid})["entries"][0]["id"] == kept["id"]


def test_checkpoint_restore_load_and_versions(home):
    api = api_()
    turn_on(api)
    ws = api.new_document()["docId"]
    fig = os.path.join(api.workspace(ws).assets, "abc.png")
    with open(fig, "wb") as fh:
        fh.write(b"\x89PNG figure")
    path = str(home / "paper.pwf")
    uid = save(api, ws, "First draft.", path)["id"]
    settings = {"journal": "nature", "id": uid}
    named = api.history_checkpoint(ws, payload("Submitted.", settings, ["abc.png"]), "  Submitted to Nature ", path, "paper")
    assert named["named"] and named["note"] == "Submitted to Nature"
    save(api, ws, "Revised.", path, settings)
    # Restore the named one, into another working copy (its figure there too), with this document's id
    restored = api.history("restore", {"doc": uid, "id": named["id"]})
    other = api.new_document()["docId"]
    got = api.history_load(other, uid, restored["id"])
    assert text_of(got["pandoc"]) == "Submitted." and got["settings"]["id"] == uid and got["assets"] == ["abc.png"]
    assert open(os.path.join(api.workspace(other).assets, "abc.png"), "rb").read() == b"\x89PNG figure"
    # A checkpoint whose settings carry another id (from before a Save As) still loads with this one's
    api._selftest_save = str(home / "renamed.pwf")   # (the save box's answer)
    copy = save(api, ws, "Revised.", path, settings, save_as=True)
    assert copy["id"] != uid
    assert named["id"] in [e["id"] for e in api.history("list", {"doc": copy["id"]})["entries"]], "Save As carries the history"
    assert api.history_load(other, copy["id"], named["id"])["settings"]["id"] == copy["id"]
    # An alternate version from the named checkpoint, then back
    vid = api.history("new_version", {"doc": uid, "name": "Shorter", "from": named["id"]})
    assert api.history("list", {"doc": uid})["current"] == vid
    latest = api.history("switch_version", {"doc": uid, "version": "v1"})
    assert latest["id"] == restored["id"]


def test_open_as_copy(home):
    from prose import docfile
    api = api_()
    turn_on(api)
    ws = api.new_document()["docId"]
    with open(os.path.join(api.workspace(ws).assets, "f1.png"), "wb") as fh:
        fh.write(b"\x89PNG one")
    path = str(home / "paper.pwf")
    uid = save(api, ws, "Old text.", path, {"journal": "nature"})["id"]
    old = api.history_checkpoint(ws, payload("Old text.", {"journal": "nature", "id": uid}, ["f1.png"]), "With the figure", path, "paper")
    save(api, ws, "New text.", path, {"journal": "nature", "id": uid})
    out = str(home / "old copy")
    res = api.history_open_copy(uid, old["id"], "paper (old)", out)
    assert res["path"] == out + ".pwf" and res["name"] == "old copy" and res["id"] != uid
    got = docfile.load(res["path"], str(home / "check"))
    assert text_of(got["pandoc"]) == "Old text." and got["settings"]["id"] == res["id"]
    with zipfile.ZipFile(res["path"]) as z:
        assert "assets/f1.png" in z.namelist()
    ids = [e["id"] for e in api.history("list", {"doc": res["id"]})["entries"]]
    assert ids[0] == old["id"], "its history: the original's up to that checkpoint"
    first = api.history("list", {"doc": res["id"]})["entries"][0]
    assert first["named"] and first["note"] == "With the figure", "with its name"
    rec = api.history_service.store.record(res["id"])
    assert rec["parent"] == {"doc": uid, "checkpoint": old["id"]} and rec["path"] == res["path"]
    # Its first save stays its own
    opened = api.open_document(res["path"])
    again = api.save_document(opened["docId"], payload("Copy edited.", opened["settings"]), res["path"])
    assert again["id"] == res["id"]


def test_author_and_problem_report(home):
    from prose import diagnostics
    api = api_()
    api.prefs_set({"user_name": "Settings Name"})
    assert api._history_author() == "Settings Name"
    api.prefs_set({"letterhead": {"name": "Details Name"}})
    assert api._history_author() == "Details Name"
    shown = diagnostics.settings_shown({"history": {"enabled": True, "duplicates": "own", "every_minutes": 10}})
    assert shown["history"] == {"enabled": True, "duplicates": "own", "every_minutes": 10}


def test_two_checkpoints_compared_and_one_with_the_document_as_it_is(home):
    """File ▸ History… ▸ Compare…: the older version's text as the original and the newer's as the
    revised, each side's name, and how to show them, handed to the editor (one window)."""
    api = api_()
    ws = api.new_document()["docId"]
    path = str(home / "paper.pwf")
    res = save(api, ws, "First.", path)
    turn_on(api)
    settings = {"journal": "nature", "id": res["id"]}
    save(api, ws, "Second.", path, settings)
    save(api, ws, "Third.", path, settings)
    entries = api.history("list", {"doc": res["id"]})["entries"]
    by_text = {text_of(api.version_pandoc(ws, res["id"], e["id"])["pandoc"]): e["id"] for e in entries}
    assert {"First.", "Second.", "Third."} <= set(by_text)
    names = {"old": "paper, earlier", "new": "paper, later"}
    job = api.history_compare(ws, res["id"], by_text["First."], by_text["Second."], doc("Unsaved."), [], settings, names, "Ann", True, "beside")
    assert (text_of(job["original"]), text_of(job["revised"])) == ("First.", "Second.")
    assert (job["oldName"], job["newName"], job["view"], job["author"]) == ("paper, earlier", "paper, later", "beside", "Ann")
    assert job["docId"] != ws and job["docId"] in api.workspaces, "a document of its own for the comparison"
    # (with no newer checkpoint: the document as it is, unsaved changes and all)
    now = api.history_compare(ws, res["id"], by_text["Second."], None, doc("Unsaved."), [], settings, names, "", True)
    assert (text_of(now["original"]), text_of(now["revised"]), now["view"]) == ("Second.", "Unsaved.", "tracked")
    # (a checkpoint that isn't there: said, and no document left behind)
    before = set(api.workspaces)
    with pytest.raises(Exception):
        api.history_compare(ws, res["id"], "0" * 40, None, doc("Unsaved."), [], settings, names, "", True)
    assert set(api.workspaces) == before


def test_before_a_change_the_document_is_kept_with_history_off_too(home):
    """The panel's beforeChange (history_keep_unsaved → keep_current): with History off, a document
    that has a history still gets the document as it is kept before a restore, so the restore can be
    undone; History off lets the panel look, restore and undo, but not name or change drafts."""
    from prose import constants
    from prose.history import HistoryError
    api = api_()
    ws = api.new_document()["docId"]
    path = str(home / "paper.pwf")
    turn_on(api)
    uid = save(api, ws, "First.", path)["id"]
    settings = {"journal": "nature", "id": uid}
    res = save(api, ws, "Second.", path, settings)
    first = api.history("list", {"doc": uid})["entries"][-1]["id"]
    api.history("set_settings", {"changes": {"enabled": False}})
    save(api, ws, "Third, saved with History off.", path, settings, expected=res["stamp"])
    kept = api.history_keep_unsaved(ws, payload("Third, saved with History off.", settings), path, "paper")
    assert kept and kept["kind"] == "editing", "the file as it is, kept before the restore"
    assert api.history_keep_unsaved(ws, payload("Third, saved with History off.", settings), path, "paper")["id"] == kept["id"], "not twice"
    restored = api.history("restore", {"doc": uid, "id": first})
    undone = api.history("undo_restore", {"doc": uid, "id": restored["id"]})
    assert text_of(api.history_load(ws, uid, undone["id"])["pandoc"]) == "Third, saved with History off."
    with pytest.raises(HistoryError):
        api.history("new_version", {"doc": uid, "name": "Off"})
    # (a document with no history: nothing kept, no store made)
    other = api_()
    other.history_service.root = str(home / "elsewhere")
    ows = other.new_document()["docId"]
    assert other.history_keep_unsaved(ows, payload("New.", {"journal": "nature", "id": "f" * 32}), None, "x") is None
    assert not os.path.exists(str(home / "elsewhere"))
    assert os.path.isdir(os.path.join(constants.SETTINGS_DIR, "history"))


def test_the_draft_open_is_said_outside_the_panel(home):
    from prose import constants
    api = api_()
    assert api.history_draft("a" * 32) is None and not os.path.exists(os.path.join(constants.SETTINGS_DIR, "history")), "no store made for asking"
    turn_on(api)
    ws = api.new_document()["docId"]
    uid = save(api, ws, "Text.", str(home / "paper.pwf"))["id"]
    assert api.history_draft(uid) is None, "the first draft (Main): nothing said"
    api.history("new_version", {"doc": uid, "name": "Shorter abstract"})
    assert api.history_draft(uid)["name"] == "Shorter abstract"
    api.history("switch_version", {"doc": uid, "version": "v1"})
    assert api.history_draft(uid) is None


@pytest.mark.parametrize("on", [True, False])
def test_a_copy_kept_when_sending_says_which_layout_version_was_sent(home, on):
    api = api_()
    ws = api.new_document()["docId"]
    path = str(home / "paper.pwf")
    uid = save(api, ws, "Text.", path)["id"]
    if on:
        turn_on(api)
    else:
        api.history("set_settings", {"changes": {"enabled": False}})
    sent = api.keep_version(ws, uid, payload("Text.", {"journal": "nature", "id": uid, "sentVersion": "Paper"}), "Sent as Word", path, "paper")
    assert api.version_pandoc(ws, uid, sent)["sentVersion"] == "Paper"
    every = api.keep_version(ws, uid, payload("Text, all.", {"journal": "nature", "id": uid, "sentVersion": None}), "Sent to Google Docs", path, "paper")
    assert "sentVersion" in api.version_pandoc(ws, uid, every) and api.version_pandoc(ws, uid, every)["sentVersion"] is None
    older = api.keep_version(ws, uid, payload("Text, before.", {"journal": "nature", "id": uid}), "Sent as Word", path, "paper")
    assert "sentVersion" not in api.version_pandoc(ws, uid, older), "kept before 7 Dec 2026: not said"


def test_sending_from_an_unsaved_copy_is_refused_until_it_is_saved(home):
    from prose.history import HistoryError
    api = api_()
    uid, first, copy, opened = finder_copy(home, api, "own")
    with pytest.raises(HistoryError):
        api.keep_version(opened["docId"], uid, payload("Original.", opened["settings"]), "Sent as Word", copy, "paper copy")
    assert not any(e["named"] for e in api.history("list", {"doc": uid})["entries"])


def test_history_notices_reach_a_window(home):
    api = api_()
    assert api.history_service._notify == api._history_notify
    api._history_notify({"kind": "size", "text": "History now takes 3 GB"})   # (no window: nothing to tell yet)
    shown = []

    class Win:
        def evaluate_js(self, js):
            shown.append(js)
    api._windows["1"] = Win()
    api._history_notify({"kind": "size", "text": "History now takes 3 GB"})
    assert shown and "takeHistoryNotices" in shown[0]
