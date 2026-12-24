"""A document two people save (prose/shared.py, prose/app/api_shared.py): two copies of prose with settings
folders of their own and one folder between them, standing in for a synced one. A save never goes over a
co-author's, whenever it comes in; a file that isn't all there is never read as whole nor written over; both
sides started from a version that's kept, through a crash too, or nothing is guessed; the "conflicted copy"
files a sync service makes are found, and only those of this document."""
import json
import io
import os
import subprocess
import sys
import threading
import time
import zipfile

import pytest

from prose import datalinks, docfile, shared
from prose.app import api_shared
from prose.presence import Presence
from test_history import home, payload, text_of  # noqa: F401 (home: a settings folder of each test's own)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def api_(name="Robin"):
    from prose.app.api import Api
    api = Api()
    api.prefs_set({"user_name": name})
    return api


class Person:
    """One person's prose with the document open: what the editor holds for it (its stamp and base)."""

    def __init__(self, name, path):
        self.api, self.path = api_(name), str(path)
        self.open()

    def open(self):
        got = self.api.open_document(self.path)
        self.doc, self.stamp, self.base, self.settings = got["docId"], got["stamp"], got["base"], got["settings"]
        self.text = text_of(got["pandoc"])
        return got

    def save(self, text, **kw):
        res = self.api.save_document(self.doc, payload(text, self.settings), self.path, expected=self.stamp, base=self.base, **kw)
        if not res.get("conflict"):
            self.stamp, self.base, self.text = res["stamp"], res["base"], text
        return res

    def look(self):
        return self.api.shared_look(self.doc, self.path, self.stamp, self.base, self.settings["id"])

    def read(self, text, copy=None):
        got = self.api.shared_read(self.doc, payload(text, self.settings), self.path, "paper", self.base, copy)
        if got["state"] == "ok" and not copy:
            self.stamp, self.base = got["stamp"], got["token"]
        if got["state"] == "ok":
            self.api.shared_combined(self.doc, got["token"])
        return got

    def whole(self, limit=60):
        """The editor's wait (sharing.js whole): the file looked at until it's all there, then on with the save."""
        end = time.monotonic() + limit
        while self.look()["state"] == "arriving":
            assert time.monotonic() < end, "still arriving"
            time.sleep(0.05)

    def combine(self, text, tries=5):
        """What the editor does at a save (sharing.js), its three-way merge stood in for by words added."""
        for _ in range(tries):
            res = self.save(text)
            if not res.get("conflict"):
                return res
            got = self.read(text) if res["state"] != "arriving" else res
            if got["state"] == "arriving":   # (another's save going in as it was read)
                self.whole()
                continue
            assert got["state"] == "ok", got
            was = text_of(got["base"]["pandoc"]).split()
            text = " ".join(text.split() + [w for w in text_of(got["theirs"]["pandoc"]).split() if w not in was and w not in text.split()])
        raise AssertionError("still changing")


def on_disk(path):
    got = docfile.load(str(path), None)
    return text_of(got["pandoc"])


@pytest.fixture()
def paper(home):  # noqa: F811
    folder = home / "Dropbox stand-in"
    folder.mkdir()
    path = folder / "Leaf paper.pwf"
    first = api_("Robin")
    ws = first.new_document()["docId"]
    first.save_document(ws, payload("Leaves grow."), str(path))
    first.close_document(ws)
    return path


def test_a_coauthors_save_is_noticed_named_and_never_written_over(paper):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    assert me.look()["state"] == "same"
    assert not dana.save("Leaves grow fast.").get("conflict")
    seen = me.look()
    assert (seen["state"], seen["by"]) == ("changed", "Dana") and abs(seen["t"] - time.time()) < 60
    res = me.save("Green leaves grow.")
    assert res["conflict"] and res["by"] == "Dana" and res["state"] == "changed"
    assert on_disk(paper) == "Leaves grow fast.", "nothing written"
    got = me.read("Green leaves grow.")
    assert text_of(got["base"]["pandoc"]) == "Leaves grow." and text_of(got["theirs"]["pandoc"]) == "Leaves grow fast."
    assert not me.save("Green leaves grow fast.").get("conflict"), "the file is the one combined"
    assert on_disk(paper) == "Green leaves grow fast."


def arrives(paper, dana, text, monkeypatch):
    """Dana's save made on her computer, and brought here by the service at the worst moment: after prose has
    looked at the file for a save of its own, before the new file goes in place."""
    st, before = os.stat(paper), paper.read_bytes()
    dana.save(text)
    hers = paper.read_bytes()
    paper.write_bytes(before)
    os.utime(paper, ns=(st.st_atime_ns, st.st_mtime_ns))
    real, came = docfile._put, []

    def put(tmp, path, check=None, wait=2.0):
        if not came:
            came.append(1)
            paper.write_bytes(hers)
        return real(tmp, path, check, wait)
    monkeypatch.setattr(docfile, "_put", put)


def test_a_save_that_comes_in_while_one_is_being_written_is_not_written_over(paper, monkeypatch):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    arrives(paper, dana, "Leaves grow fast.", monkeypatch)
    res = me.save("Green leaves grow.")
    assert res["conflict"] and res["by"] == "Dana"
    assert on_disk(paper) == "Leaves grow fast."
    assert sorted(os.listdir(paper.parent)) == [paper.name], "the file that didn't go in place is gone"


def test_replace_it_doesnt_go_over_a_later_save_either(paper, monkeypatch):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    dana.save("Leaves grow fast.")
    arrives(paper, dana, "Leaves grow very fast.", monkeypatch)
    assert me.save("Mine.", force=True)["conflict"]
    assert on_disk(paper) == "Leaves grow very fast."


def test_two_people_saving_over_and_over_lose_nothing(paper):
    people = [Person("Robin", paper), Person("Dana", paper), Person("Ben", paper)]
    failed = []

    def work(p, letter):
        try:
            for i in range(6):
                p.combine(f"{p.text} {letter}{i}", tries=60)
                p.text = on_disk(paper) if p.look()["state"] == "same" else p.text
        except BaseException as exc:   # noqa: BLE001
            failed.append(repr(exc))
    threads = [threading.Thread(target=work, args=(p, letter)) for p, letter in zip(people, "MDB")]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert not failed, failed
    words = on_disk(paper).split()
    want = [f"{letter}{i}" for letter in "MDB" for i in range(6)]
    assert sorted(set(want) - set(words)) == [], "every word each of them saved is in the file"


def test_two_copies_of_prose_on_one_computer_take_turns(paper):
    """In another process: its save waits while this one's is between its last look and the new file."""
    code = ("import sys, time\nfrom prose import shared\nprint('up', flush=True)\n"
            "with shared.saving(sys.argv[1]):\n    print(time.time(), flush=True)\n")
    with shared.saving(str(paper)):
        p = subprocess.Popen([sys.executable, "-c", code, str(paper)], cwd=ROOT, stdout=subprocess.PIPE, text=True, env=dict(os.environ))
        assert p.stdout.readline().strip() == "up"
        time.sleep(0.5)
        free = time.time()
    assert float(p.communicate(timeout=60)[0]) >= free - 0.05


@pytest.mark.parametrize("how", ["short", "zeros", "middle", "empty", "text"])
def test_a_file_not_all_there_is_never_whole_nor_written_over(paper, how):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    dana.save("Leaves grow fast.")
    whole = paper.read_bytes()
    part = {"short": whole[: len(whole) // 2], "zeros": whole[: len(whole) // 2] + bytes(len(whole) - len(whole) // 2),
            "middle": whole[:60] + bytes(40) + whole[100:], "empty": b"", "text": b"not a document"}[how]
    paper.write_bytes(part)
    assert shared.examine(str(paper))["state"] == "arriving"
    assert me.look()["state"] == "arriving"
    for force in (False, True):
        res = me.save("Mine.", force=force)
        assert res["conflict"] and res["state"] == "arriving"
    assert me.read("Mine.")["state"] == "arriving"
    assert paper.read_bytes() == part, "left as it is"
    paper.write_bytes(whole)   # (the rest came)
    assert me.save("Mine.")["state"] == "changed"
    assert me.read("Mine.")["state"] == "ok"


def test_a_file_still_in_the_cloud_is_asked_for_not_waited_for(paper, monkeypatch):
    me = Person("Robin", paper)
    asked = []
    monkeypatch.setattr(shared, "away", lambda p: p == str(paper))
    monkeypatch.setattr(shared, "fetch", asked.append)
    me.stamp = "0:0"   # (changed)
    assert me.look() | {"others": 0, "copies": 0} == {"state": "arriving", "stamp": datalinks.stamp(str(paper)), "why": "away", "others": 0, "copies": 0}
    assert me.save("Mine.", force=True)["why"] == "away"
    assert asked and set(asked) == {str(paper)}


def test_icloud_stand_in_for_a_file_not_downloaded(tmp_path):
    (tmp_path / ".Paper.pwf.icloud").write_bytes(b"bplist")
    assert shared.away(str(tmp_path / "Paper.pwf")) and not shared.away(str(tmp_path / "Other.pwf"))


def test_a_file_held_by_another_program_is_waited_for(paper, monkeypatch):
    """Windows: a file another program has open can't be read, nor replaced, just then."""
    me, dana = Person("Robin", paper), Person("Dana", paper)
    dana.save("Leaves grow fast.")
    import builtins
    real = builtins.open

    def held(p, *a, **k):
        if str(p) == str(paper):
            raise PermissionError(13, "in use")
        return real(p, *a, **k)
    monkeypatch.setattr(builtins, "open", held)
    assert me.look()["why"] == "held"
    monkeypatch.setattr(builtins, "open", real)
    assert me.look()["state"] == "changed", "looked at again"


def test_a_replace_windows_refuses_is_tried_again_and_looked_at_again(tmp_path, monkeypatch):
    from prose._labapp import kept
    monkeypatch.setattr(kept, "ON_WINDOWS", True)
    (tmp_path / "new").write_text("new")
    (tmp_path / "old").write_text("old")
    tries, looks, real = [], [], os.replace

    def refuse(a, b):
        tries.append(1)
        if len(tries) < 4:
            raise PermissionError(13, "in use")
        real(a, b)
    monkeypatch.setattr(docfile.os, "replace", refuse)
    docfile._put(str(tmp_path / "new"), str(tmp_path / "old"), lambda: looks.append(1))
    assert (tmp_path / "old").read_text() == "new" and len(looks) == len(tries) == 4


def test_a_save_with_nothing_changed_is_the_same_file_and_no_change_to_anyone(paper):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    dana.save("Leaves grow fast.")
    me.combine("Leaves grow fast.")
    with open(paper, "rb") as fh:
        was = fh.read()
    said = docfile.load(paper, None)["saved"]
    os.utime(paper, (time.time() - 60, time.time() - 60))
    me.open()
    assert not me.save("Leaves grow fast.").get("conflict")
    got = docfile.load(paper, None)["saved"]
    assert (got, got["by"]) == (said, "Dana"), "still the version Dana saved, when she did"
    with zipfile.ZipFile(paper) as z, zipfile.ZipFile(io.BytesIO(was)) as old:
        assert {i.filename: i.CRC for i in z.infolist()} == {i.filename: i.CRC for i in old.infolist()}
    assert dana.look()["state"] == "same"
    # (something changed: a version of its own, after it)
    me.save("Leaves grow very fast.")
    new = docfile.load(paper, None)["saved"]
    assert new["id"] != said["id"] and new["line"][0] == said["id"] and new["by"] == "Robin"
    assert dana.look()["state"] == "changed"


def test_which_layout_version_shows_is_no_change_to_a_coauthor(paper):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    v = {"list": [{"name": "Short", "journal": "cell"}], "shown": None, "all": None}
    me.settings = {**me.settings, "journal": "nature", "versions": v}
    me.save("Leaves grow.")
    dana.open()
    said = docfile.load(paper, None)["saved"]
    me.settings = {**me.settings, "journal": "cell", "versions": {**v, "shown": "Short", "all": "nature"}}
    me.save("Leaves grow.")
    got = docfile.load(paper, None)
    assert got["saved"] == said and got["settings"]["versions"]["shown"] == "Short", "kept in the file all the same"
    assert dana.look()["state"] == "same"
    me.settings = {**me.settings, "versions": {**v, "shown": "Short", "all": "science"}}   # (the document's own journal is another)
    me.save("Leaves grow.")
    assert docfile.load(paper, None)["saved"] != said and dana.look()["state"] == "changed"


def test_names_switched_off_take_yours_off_a_file_nothing_else_changed_in(paper):
    me = Person("Robin", paper)
    me.save("Leaves grow fast.")
    said = docfile.load(paper, None)["saved"]
    me.api.prefs_set({"openNotes": False})
    me.save("Leaves grow fast.")
    assert docfile.load(paper, None)["saved"] == {k: v for k, v in said.items() if k != "by"}


def test_a_file_only_touched_is_no_change(paper):
    me = Person("Robin", paper)
    os.utime(paper, (time.time() + 90, time.time() + 90))   # (a service set its own time)
    seen = me.look()
    assert seen["state"] == "same" and seen["stamp"] != me.stamp
    assert not me.save("Leaves grow well.").get("conflict")


def test_the_base_is_the_one_behind_both_when_two_saves_met_in_the_service(paper):
    """Robin saved, then the service put Dana's save, made from the version before, in its place: against
    his own last save hers would read as deleting his words."""
    me, dana = Person("Robin", paper), Person("Dana", paper)
    before = paper.read_bytes()
    me.save("Green leaves grow.")
    paper.write_bytes(before)
    dana.stamp = datalinks.stamp(str(paper))
    dana.save("Leaves grow fast.")
    got = me.read("Green leaves grow.")
    assert got["state"] == "ok" and text_of(got["base"]["pandoc"]) == "Leaves grow."


def test_nothing_is_guessed_when_the_version_both_started_from_is_gone(paper):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    dana.save("Leaves grow fast.")
    folder = me.api._track(me.api.workspace(me.doc)).folder
    for n in os.listdir(folder):   # (damaged, as a disk that filled up leaves it)
        with open(os.path.join(folder, n), "r+b") as fh:
            fh.seek(80)
            fh.write(b"xx")
    assert me.save("Mine.")["conflict"]
    from prose import constants
    ledger = os.path.join(constants.SETTINGS_DIR, "history-saved.json")
    os.rename(ledger, ledger + ".away")   # (nor does History know it)
    assert me.read("Mine.")["state"] == "nobase"
    assert on_disk(paper) == "Leaves grow fast."
    os.rename(ledger + ".away", ledger)
    got = me.read("Mine.")
    assert got["state"] == "ok" and text_of(got["base"]["pandoc"]) == "Leaves grow.", "History has it: the same version, not a guess"


def test_a_crash_keeps_the_version_the_changes_were_made_on(paper):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    me.api.recovery_save(me.doc, {**payload("Green leaves grow.", me.settings), "shared": {"stamp": me.stamp, "base": me.base}}, me.path, "paper")
    dana.save("Leaves grow fast.")
    from prose import recovery
    recovery._unlock(me.doc)   # (prose stopped: its lock is free)
    back = api_("Robin")
    left = [e for e in back.recovery_left() if e["path"] == me.path]
    assert len(left) == 1
    got = back.recovery_restore(left[0]["session"])
    assert (got["stamp"], got["base"]) == (me.stamp, me.base)
    res = back.save_document(got["docId"], payload("Green leaves grow.", got["settings"]), me.path, expected=got["stamp"], base=got["base"])
    assert res["conflict"], "not written over"
    both = back.shared_read(got["docId"], payload("Green leaves grow.", got["settings"]), me.path, "paper", got["base"])
    assert text_of(both["base"]["pandoc"]) == "Leaves grow." and text_of(both["theirs"]["pandoc"]) == "Leaves grow fast."


def test_a_crash_keeps_how_far_the_document_had_what_two_wrote_together(paper):
    me, here = Person("Robin", paper), {"s": "0123456789abcdef", "v": 12}
    writes(me, "Leaves grow in spring.", here)
    me.api.recovery_save(me.doc, {**payload("Green leaves grow in spring.", me.settings), "shared": {"stamp": me.stamp, "base": me.base}}, me.path, "paper")
    from prose import recovery
    recovery._unlock(me.doc)   # (prose stopped: its lock is free)
    back = api_("Robin")
    got = back.recovery_restore([e for e in back.recovery_left() if e["path"] == me.path][0]["session"])
    assert back._track(back.workspace(got["docId"])).both == here
    assert not back.save_document(got["docId"], payload("Green leaves grow in spring.", got["settings"]), me.path, expected=got["stamp"], base=got["base"]).get("conflict")
    assert saved_in(paper)["both"] == here


def test_a_recovery_copy_is_kept_though_the_version_behind_it_cant_be(paper, monkeypatch):
    from prose import recovery, shared
    me, dana = Person("Robin", paper), Person("Dana", paper)

    def full(*_):
        raise OSError(28, "No space left on device")
    monkeypatch.setattr(shared.Track, "copy_to", full)
    assert me.api.recovery_save(me.doc, {**payload("Green leaves grow.", me.settings), "shared": {"stamp": me.stamp, "base": me.base}}, me.path, "paper")
    dana.save("Leaves grow fast.")
    recovery._unlock(me.doc)
    back = api_("Robin")
    got = back.recovery_restore([e for e in back.recovery_left() if e["path"] == me.path][0]["session"])
    assert text_of(got["pandoc"]) == "Green leaves grow."
    assert back.save_document(got["docId"], payload("Green leaves grow.", got["settings"]), me.path, expected=got["stamp"], base=got["base"])["conflict"], "asked about, not written over"


def test_a_combine_taken_back_after_it_was_saved_is_asked_about_after_a_crash_too(paper):
    from prose import recovery
    me = Person("Robin", paper)
    undone = [{"by": "Dana", "t": 1.0, "inHistory": True}]
    me.api.recovery_save(me.doc, {**payload("Green leaves grow.", me.settings), "shared": {"stamp": me.stamp, "base": me.base, "undone": undone}}, me.path, "paper")
    recovery._unlock(me.doc)
    back = api_("Robin")
    assert back.recovery_restore([e for e in back.recovery_left() if e["path"] == me.path][0]["session"])["undone"] == undone


def test_a_file_that_doesnt_say_who_says_how_it_was_saved(paper):
    """A prose with no name, or something that isn't prose (or doesn't say): the two can be given names apart."""
    me, dana = Person("Robin", paper), Person("Dana", paper)
    dana.api.prefs_set({"openNotes": False})
    dana.save("Leaves grow fast.")
    got = me.read("Leaves grow.")
    assert (got["by"], got["how"]) == ("", "prose")
    other = api_("Robin")
    opened = other.open_document(paper)
    with zipfile.ZipFile(paper) as z:
        parts = {n: z.read(n) for n in z.namelist()}
    with zipfile.ZipFile(paper, "w") as z:   # (an AI agent, say, leaving the settings as they were)
        for n, data in parts.items():
            z.writestr(n, data.replace(b"fast", b"slowly"))
    res = other.save_document(opened["docId"], payload("Leaves grow.", opened["settings"]), paper, expected=opened["stamp"], base=opened["base"])
    assert (res["conflict"], res["by"], res["how"]) == (True, "", "program")


def test_a_crash_between_the_combine_and_the_save_leaves_both_sides(paper):
    """Combined in the editor, a recovery copy of it kept, and prose stops before the file is written."""
    me, dana = Person("Robin", paper), Person("Dana", paper)
    dana.save("Leaves grow fast.")
    assert me.save("Green leaves grow.")["conflict"]
    assert me.read("Green leaves grow.")["state"] == "ok"
    me.api.recovery_save(me.doc, {**payload("Green leaves grow fast.", me.settings), "shared": {"stamp": me.stamp, "base": me.base}}, me.path, "paper")
    assert on_disk(paper) == "Leaves grow fast.", "Dana's file as she saved it"
    from prose import recovery
    recovery._unlock(me.doc)
    back = api_("Robin")
    got = back.recovery_restore(back.recovery_left()[0]["session"])
    res = back.save_document(got["docId"], payload("Green leaves grow fast.", got["settings"]), me.path, expected=got["stamp"], base=got["base"])
    assert not res.get("conflict"), "hers is in it already: nothing to combine twice"
    assert on_disk(paper) == "Green leaves grow fast."


def test_a_recovery_copy_of_an_earlier_prose_asks_when_the_file_was_saved_since(paper):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    me.api.recovery_save(me.doc, payload("Green leaves grow.", me.settings), me.path, "paper")   # (it says nothing of the file)
    from prose import recovery
    recovery._unlock(me.doc)
    dana.save("Leaves grow fast.")
    os.utime(paper, (time.time() + 5, time.time() + 5))
    back = api_("Robin")
    got = back.recovery_restore(back.recovery_left()[0]["session"])
    res = back.save_document(got["docId"], payload("Mine.", got["settings"]), me.path, expected=got["stamp"], base=got["base"])
    assert res["conflict"]
    assert on_disk(paper) == "Leaves grow fast."


COPIES = ["Leaf paper (Dana's conflicted copy 2026-12-22).pwf", "Leaf paper (Kopie in Konflikt von Dana 2026-12-22).pwf",
          "Leaf paper 2.pwf", "Leaf paper-DANAS-LAPTOP.pwf", "Leaf paper (1).pwf", "Leaf paper.sync-conflict-20261222-143200-ABCDEFG.pwf"]


@pytest.mark.parametrize("name", COPIES)
def test_a_conflicted_copy_is_found_and_combined_from_the_version_behind_both(paper, name):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    before = paper.read_bytes()
    dana.save("Leaves grow fast.")
    hers = paper.read_bytes()
    paper.write_bytes(before)
    me.stamp = datalinks.stamp(str(paper))
    me.save("Green leaves grow.")
    (paper.parent / name).write_bytes(hers)
    copies = me.look()["copies"]
    assert [(c["name"], c["by"]) for c in copies] == [(name, "Dana")]
    got = me.read("Green leaves grow.", copy=copies[0]["path"])
    assert got["state"] == "ok" and text_of(got["base"]["pandoc"]) == "Leaves grow." and text_of(got["theirs"]["pandoc"]) == "Leaves grow fast."
    assert me.look()["copies"] == [], "in the document now: not offered again"
    assert (paper.parent / name).read_bytes() == hers, "the copy is left for its owners to delete"
    me.save("Green leaves grow fast.")
    assert Person("Dana", paper).look()["copies"] == [], "nor offered to Dana, once she has the combined file"


def test_files_that_only_look_like_a_copy_are_left_alone(paper):
    me = Person("Robin", paper)
    data = paper.read_bytes()
    for name in ("Leaf paper copy.pwf", "Leaf paper - Copy.pwf", "Leaf papers.pwf", "Other (1).pwf"):   # (made by hand, or another's)
        (paper.parent / name).write_bytes(data)
    other = api_("Dana")
    ws = other.new_document()["docId"]
    other.save_document(ws, payload("Another paper."), str(paper.parent / "Leaf paper 3.pwf"))
    assert me.look()["copies"] == []


def test_a_conflicted_copy_found_in_a_later_session_has_its_base_in_history(paper):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    me.save("Leaves grow well.")
    dana.open()
    before = paper.read_bytes()
    dana.save("Leaves grow well and fast.")
    hers = paper.read_bytes()
    paper.write_bytes(before)
    me.stamp = datalinks.stamp(str(paper))
    me.save("Green leaves grow well.")
    me.api.close_document(me.doc)
    (paper.parent / COPIES[0]).write_bytes(hers)
    later = Person("Robin", paper)
    got = later.read("Green leaves grow well.", copy=later.look()["copies"][0]["path"])
    assert got["state"] == "ok" and text_of(got["base"]["pandoc"]) == "Leaves grow well."


def test_a_copy_whose_start_isnt_known_is_asked_about(paper):
    me = Person("Robin", paper)
    got = docfile.load(str(paper), None)
    p = paper.parent / COPIES[2]
    pd = payload("Something else.")["pandoc"]
    docfile.save(str(p), "Something else.", {}, [], got["settings"], str(paper.parent), [], pd)   # (an earlier prose's: it doesn't say)
    assert me.read("Mine.", copy=me.look()["copies"][0]["path"])["state"] == "nobase"


def test_another_document_put_in_its_place_is_not_combined(paper):
    me = Person("Robin", paper)
    other = api_("Dana")
    ws = other.new_document()["docId"]
    p = str(paper.parent / "tmp.pwf")
    other.save_document(ws, payload("Another paper."), p)
    os.replace(p, paper)
    assert me.save("Mine.")["conflict"] and me.read("Mine.")["state"] == "other"


def test_figures_of_both_sides_are_in_the_combined_file(paper):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    names = {}
    for who, person in (("mine", me), ("hers", dana)):
        names[who] = (("a" if who == "mine" else "b") * 64) + ".png"
        with open(os.path.join(person.api.workspace(person.doc).assets, names[who]), "wb") as fh:
            fh.write(who.encode())
    figure = lambda n: {"t": "Para", "c": [{"t": "Image", "c": [["", [], []], [], [f"assets/{n}", ""]]}]}   # noqa: E731
    p = payload("Leaves grow.", dana.settings, [names["hers"]])
    p["pandoc"]["blocks"].append(figure(names["hers"]))
    dana.api.save_document(dana.doc, p, dana.path, expected=dana.stamp, base=dana.base)
    mine = payload("Leaves grow.", me.settings, [names["mine"]])
    assert me.api.save_document(me.doc, mine, me.path, expected=me.stamp, base=me.base)["conflict"]
    got = me.read("Leaves grow.")
    both = payload("Leaves grow.", me.settings, list(names.values()))
    both["pandoc"]["blocks"] += [figure(n) for n in names.values()]
    assert not me.api.save_document(me.doc, both, me.path, expected=got["stamp"], base=got["token"]).get("conflict")
    with zipfile.ZipFile(paper) as z:
        assert {z.read(f"assets/{n}") for n in names.values()} == {b"mine", b"hers"}


@pytest.mark.parametrize("on", [True, False])
def test_history_has_both_sides_before_and_the_combined_document_after(paper, on):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    me.api.history("set_settings", {"changes": {"enabled": on}})
    dana.save("Leaves grow fast.")
    me.combine("Green leaves grow.")
    entries = me.api.history_service.store.entries(me.settings["id"])
    texts = [text_of(me.api.history_load(me.doc, me.settings["id"], e["id"])["pandoc"]) for e in entries]
    assert {"Leaves grow fast.", "Green leaves grow."} <= set(texts), f"both sides, with History off too: {texts}"
    if on:
        assert texts[0] == on_disk(paper) and texts[1:3] == ["Leaves grow fast.", "Green leaves grow."], texts


def test_the_file_says_its_version_and_who_saved_it_and_nothing_more(paper):
    me = Person("Robin", paper)
    me.save("Leaves grow well.")
    with zipfile.ZipFile(paper) as z:
        said = json.loads(z.read("settings.json"))["saved"]
    assert set(said) == {"id", "line", "t", "by"} and said["by"] == "Robin"
    assert "saved" not in me.open()["settings"], "kept from the editor and from History"
    me.api.prefs_set({"openNotes": False})
    me.save("Leaves grow very well.")
    with zipfile.ZipFile(paper) as z:
        assert set(json.loads(z.read("settings.json"))["saved"]) == {"id", "line", "t"}, "no name while it's off"


def saved_in(path):
    with zipfile.ZipFile(path) as z:
        return json.loads(z.read("settings.json"))["saved"]


def writes(person, text, both, path=None):
    """A save of a text that has a session's up to `both` (writetogether.js)."""
    res = person.api.save_document(person.doc, {**payload(text, person.settings), "both": both}, path or person.path, expected=None if path else person.stamp, base=None if path else person.base)
    assert not res.get("conflict"), res
    if path is None:
        person.stamp, person.base, person.text = res["stamp"], res["base"], text
    return res


def test_a_file_says_how_far_it_has_what_two_wrote_together_and_goes_on_saying_it(paper):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    here = {"s": "0123456789abcdef", "v": 12}
    writes(me, "Leaves grow in spring.", here)
    assert saved_in(paper)["both"] == here
    got = dana.read("Leaves grow. Roots too.")
    assert (got["both"], got["baseBoth"]) == (here, None), "theirs has it, the version behind both hasn't"
    # (combined into Dana's: hers has it now, saved by a prose that says nothing of a session)
    assert not dana.save("Leaves grow in spring. Roots too.").get("conflict")
    assert saved_in(paper)["both"] == here
    kim = Person("Kim", paper)
    kim.save("Leaves grow in spring. Roots too. Stems.")
    assert saved_in(paper)["both"] == here, "whoever opens the file and saves it carries it on"
    # (of one session the furthest; another session's instead; and nothing that isn't one)
    writes(kim, "Leaves grow in spring. Roots.", {**here, "v": 9})
    assert saved_in(paper)["both"]["v"] == 12
    writes(kim, "Leaves grow in spring. Roots", {**here, "v": 30})
    assert saved_in(paper)["both"]["v"] == 30
    writes(kim, "Leaves grow in spring", {"s": "fedcba9876543210", "v": 2})
    assert saved_in(paper)["both"] == {"s": "fedcba9876543210", "v": 2}
    for i, bad in enumerate(("x", {"s": 5, "v": 1}, {"s": "a", "v": -1}, {"s": "a", "v": True}, {"s": "a"}, [])):
        writes(kim, f"Leaves grow {i}.", bad)
        assert saved_in(paper)["both"] == {"s": "fedcba9876543210", "v": 2}, bad


def test_a_combine_that_wasnt_kept_leaves_how_far_it_was_and_a_copy_starts_anew(paper, tmp_path):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    here = {"s": "0123456789abcdef", "v": 12}
    writes(me, "Leaves grow in spring.", here)
    track = dana.api._track(dana.api.workspace(dana.doc))
    dana.read("Leaves grow. Roots too.")
    assert track.both == here
    dana.api.shared_combined(dana.doc, dana.base, True)
    assert track.both is None, "taken back"
    writes(me, "Leaves grow in spring.", None, str(tmp_path / "Own.pwf"))
    assert "both" not in saved_in(tmp_path / "Own.pwf"), "a document of its own"


def test_an_agents_change_to_the_file_isnt_put_down_to_who_saved_it_last(paper):
    me, dana = Person("Robin", paper), Person("Dana", paper)
    dana.save("Leaves grow fast.")
    me.open()
    got = docfile.load(str(paper), None)
    pd = payload("Leaves grow fast now.")["pandoc"]
    docfile.save(str(paper), "x", {}, [], got["settings"], str(paper.parent), [], pd, saved=got["saved"])   # (what it said, left in)
    assert (me.look()["state"], me.look()["by"]) == ("changed", "")
    assert me.read("Mine.")["state"] == "ok"


DANA = """
import json, sys, time
from prose.app.api import Api
from test_history import payload, text_of
api = Api()
api.prefs_set({"user_name": "Dana"})
got = api.open_document(sys.argv[1])
api.shared_present(got["docId"], got["path"], got["settings"]["id"])
print("open", flush=True)
sys.stdin.readline()
res = api.save_document(got["docId"], payload("Leaves grow fast.", got["settings"]), got["path"], expected=got["stamp"], base=got["base"])
print("saved" if not res.get("conflict") else "conflict", flush=True)
if sys.stdin.readline().strip() == "close":
    api.close_document(got["docId"])
    print("closed", flush=True)
    sys.stdin.readline()
import os
os._exit(1)
"""


def test_only_a_folder_slow_to_list_twice_running_is_listed_once_a_minute(paper, monkeypatch):
    me, dana, clock = Person("Robin", paper), Presence(str(paper.parent.parent / "hers"), "0.4.0", beat=None), [1000.0]
    real, slow, listed = os.listdir, [], []

    def listdir(folder):
        listed.append(folder)
        clock[0] += 0.4 if slow and slow.pop(0) else 0.01
        return real(folder)
    # (this module's own names for them, so nothing else is slowed)
    monkeypatch.setattr(api_shared, "os", type("os", (), {**vars(os), "listdir": staticmethod(listdir)}))
    monkeypatch.setattr(api_shared, "time", type("time", (), {**vars(time), "monotonic": staticmethod(lambda: clock[0])}))

    def names():
        return [o["name"] for o in me.look()["others"]]
    dana.enter("d", str(paper), "Dana")
    slow[:] = [True]   # (once, the computer busy)
    assert names() == ["Dana"]
    dana.leave("d")
    assert names() == []
    dana.enter("d", str(paper), "Ben")
    assert names() == ["Ben"] and len(listed) == 3

    slow[:] = [True, True, True]
    assert (names(), names(), len(listed)) == (["Ben"], ["Ben"], 5)
    dana.enter("d2", str(paper), "Cleo")
    clock[0] += 50
    assert names() == ["Ben"] and len(listed) == 5, "not listed again yet"
    dana.leave("d")
    assert names() == [], "gone is seen at once all the same"
    clock[0] += 20
    assert names() == ["Cleo"] and len(listed) == 6, "a minute on"
    assert names() == ["Cleo"] and len(listed) == 6, "still slow: once a minute"


@pytest.mark.parametrize("how", ["close", "crash"])
def test_dana_in_a_prose_of_her_own_with_settings_of_her_own(paper, tmp_path, how):
    """The whole of it between two processes with nothing in common but the folder."""
    env = {**os.environ, "PROSE_HOME": str(tmp_path / "hers"), "PROSE_CACHE": str(tmp_path / "hers-cache"),
           "PYTHONPATH": os.pathsep.join([ROOT, os.path.join(ROOT, "tests")])}
    me = Person("Robin", paper)
    p = subprocess.Popen([sys.executable, "-c", DANA, str(paper)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, env=env)

    def say(line):
        p.stdin.write(line + "\n")
        p.stdin.flush()
        return p.stdout.readline().strip()
    try:
        assert p.stdout.readline().strip() == "open"
        assert [(o["name"], o["maybe"]) for o in me.look()["others"]] == [("Dana", False)]
        assert say("save") == "saved"
        assert (me.look()["state"], me.look()["by"]) == ("changed", "Dana")
        got = me.read("Green leaves grow.")
        assert text_of(got["base"]["pandoc"]) == "Leaves grow."
        assert not me.save("Green leaves grow fast.").get("conflict")
        if how == "close":
            assert say("close") == "closed"
            assert me.look()["others"] == []
        else:
            p.kill()
            p.wait(30)
            assert len(me.look()["others"]) == 1, "left behind: it goes stale (test_open_notes.py)"
    finally:
        p.kill()
        p.communicate(timeout=30)
