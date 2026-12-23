"""Who has a document open (prose/presence.py): a small note beside the file for each person who has it open.
It says four things and no more; two people never write one file; a note left behind goes stale, whatever the
two computers' clocks say; prose takes its own away on closing and after a crash, never anyone else's; and
with the switch off nothing is written."""
import json
import os
import threading

import pytest

from prose import presence
from prose.presence import BEAT, GONE, STALE, Presence
from test_history import home  # noqa: F401
from test_shared_documents import Person, api_, paper  # noqa: F401


class Clocks:
    """A computer's clock (ahead or behind by `off`) and its steady one."""

    def __init__(self, off=0.0):
        self.t, self.off = 1_800_000_000.0, off

    def now(self):
        return self.t + self.off

    def steady(self):
        return self.t - 1_799_000_000.0


@pytest.fixture()
def folder(tmp_path):
    d = tmp_path / "shared"
    d.mkdir()
    (d / "Leaf paper.pwf").write_bytes(b"the document")
    return d


def prose(tmp_path, who, clocks):
    return Presence(str(tmp_path / f"{who}-settings"), "0.4.0", clock=clocks.now, steady=clocks.steady, beat=None)


def notes(folder):
    return sorted(n for n in os.listdir(folder) if n.endswith(presence.SUFFIX))


def test_a_note_says_who_since_when_and_the_version_and_goes_on_closing(tmp_path, folder):
    c = Clocks()
    dana, me, doc = prose(tmp_path, "dana", c), prose(tmp_path, "me", c), str(folder / "Leaf paper.pwf")
    assert dana.enter("d", doc, "Dana")
    (note,) = notes(folder)
    assert note.startswith(".Leaf paper.pwf.") and os.path.getsize(folder / note) < 200
    said = json.loads((folder / note).read_text("utf-8"))
    assert said == {"name": "Dana", "since": c.now(), "at": c.now(), "version": "0.4.0"}
    assert me.others(doc) == [{"name": "Dana", "since": c.now(), "maybe": False}]
    assert dana.others(doc) == [], "not one's own"
    dana.leave("d")
    assert notes(folder) == [] and me.others(doc) == []
    assert (folder / "Leaf paper.pwf").read_bytes() == b"the document"


def test_two_people_opening_at_one_moment_each_have_a_note(tmp_path, folder):
    c = Clocks()
    people, doc = {n: prose(tmp_path, n, c) for n in ("Dana", "Robin", "Ben")}, str(folder / "Leaf paper.pwf")
    go = threading.Barrier(3)

    def enter(n):
        go.wait()
        people[n].enter("k", doc, n)
    ts = [threading.Thread(target=enter, args=(n,)) for n in people]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert len(notes(folder)) == 3
    for n, p in people.items():
        assert {o["name"] for o in p.others(doc)} == set(people) - {n}


def test_no_name_chosen_is_not_given(tmp_path, folder):
    c = Clocks()
    dana, me, doc = prose(tmp_path, "dana", c), prose(tmp_path, "me", c), str(folder / "Leaf paper.pwf")
    dana.enter("d", doc, "")
    assert set(json.loads((folder / notes(folder)[0]).read_text("utf-8"))) == {"since", "at", "version"}
    assert me.others(doc)[0]["name"] == ""


@pytest.mark.parametrize("off", [0, -3 * 3600, 3 * 3600, -40 * 86400, 40 * 86400], ids=["same", "3 h behind", "3 h ahead", "40 days behind", "40 days ahead"])
def test_a_note_goes_stale_whatever_her_clock_says(tmp_path, folder, off):
    mine, hers = Clocks(), Clocks(off)
    dana, me, doc = prose(tmp_path, "dana", hers), prose(tmp_path, "me", mine), str(folder / "Leaf paper.pwf")
    dana.enter("d", doc, "Dana")
    me.others(doc)
    for _ in range(3):   # (seen to be written again: open, by this computer's own clock)
        mine.t += BEAT
        hers.t += BEAT
        dana.refresh()
        (o,) = me.others(doc)
        assert o["maybe"] is False and o["since"] <= mine.now()
    mine.t += STALE - 1
    assert me.others(doc)[0]["maybe"] is False
    mine.t += 2
    assert me.others(doc)[0]["maybe"] is True, "her prose stopped: she may still have it open"
    hers.t = mine.t
    dana.refresh()
    assert me.others(doc)[0]["maybe"] is False, "she's back"
    mine.t += GONE + 1
    assert me.others(doc) == [], "left behind: not mentioned"
    assert len(notes(folder)) == 1, "and hers is never removed"


def test_an_old_note_is_stale_when_first_seen(tmp_path, folder):
    c = Clocks()
    dana, me, doc = prose(tmp_path, "dana", c), prose(tmp_path, "me", c), str(folder / "Leaf paper.pwf")
    dana.enter("d", doc, "Dana")
    c.t += STALE + 60
    assert me.others(doc)[0]["maybe"] is True
    c.t += GONE
    assert prose(tmp_path, "ben", c).others(doc) == []


def test_a_note_not_all_there_changes_nothing(tmp_path, folder, windows_hidden):
    c = Clocks()
    dana, me, doc = prose(tmp_path, "dana", c), prose(tmp_path, "me", c), str(folder / "Leaf paper.pwf")
    dana.enter("d", doc, "Dana")
    (note,) = notes(folder)
    seen = me.others(doc)
    whole = (folder / note).read_bytes()
    for part in (b"", whole[:20], b"{}", b'{"since": "x", "at": 1}', b"\xff\xfe"):
        with open(folder / note, "r+b") as fh:   # (written into, as a service that brings it bit by bit does)
            fh.write(part)
            fh.truncate()
        assert me.others(doc) == seen, "as it was"
        assert prose(tmp_path, "ben", c).others(doc) == [], "never seen whole: nothing said"


def test_a_note_taken_away_since_the_folder_was_listed_is_gone(tmp_path, folder):
    c = Clocks()
    doc = str(folder / "Leaf paper.pwf")
    me, dana = prose(tmp_path, "me", c), prose(tmp_path, "dana", c)
    dana.enter("d", doc, "Dana")
    names = notes(folder)
    assert [o["name"] for o in me.others(doc, names)] == ["Dana"]
    dana.leave("d")
    assert me.others(doc, names) == []


def test_a_crash_leaves_a_note_the_next_start_takes_away_and_only_ones_own(tmp_path, folder):
    c = Clocks()
    doc = str(folder / "Leaf paper.pwf")
    me, dana = prose(tmp_path, "me", c), prose(tmp_path, "dana", c)
    me.enter("m", doc, "Robin")
    dana.enter("d", doc, "Dana")
    running = prose(tmp_path, "me", c)
    assert running.tidy() == 0 and len(notes(folder)) == 2, "one of a prose still running stays"
    for f in list(me._owner.held):   # (it stopped: the system frees its lock)
        me._owner.release(f)
    again = prose(tmp_path, "me", c)
    assert again.tidy() == 1
    assert [o["name"] for o in again.others(doc)] == ["Dana"]
    assert os.listdir(tmp_path / "me-settings") == []


def test_tidy_removes_nothing_that_isnt_a_note(tmp_path, folder):
    c = Clocks()
    me = prose(tmp_path, "me", c)
    d = tmp_path / "me-settings" / "abc"
    d.mkdir(parents=True)
    odd = folder / f".Leaf paper.pwf.12345678{presence.SUFFIX}"
    odd.write_text("someone's own words")
    (d / "notes.json").write_text(json.dumps([str(folder / "Leaf paper.pwf"), str(odd), 5]))
    assert me.tidy() == 0
    assert odd.exists() and (folder / "Leaf paper.pwf").exists()


def test_the_note_follows_a_renamed_document_and_comes_back_if_removed(tmp_path, folder):
    c = Clocks()
    me, dana, doc = prose(tmp_path, "me", c), prose(tmp_path, "dana", c), str(folder / "Leaf paper.pwf")
    me.enter("m", doc, "Robin")
    os.remove(folder / notes(folder)[0])
    me.refresh()
    assert len(notes(folder)) == 1, "written again at the next beat"
    new = str(folder / "Böök.pwf")
    me.enter("m", new, "Robin")
    assert len(notes(folder)) == 1 and dana.others(doc) == []
    import unicodedata
    assert dana.others(str(folder / unicodedata.normalize("NFD", "Böök.pwf")))[0]["name"] == "Robin", "however the name is spelled"


def test_a_folder_that_cant_be_written_to_stops_nothing(tmp_path):
    c = Clocks()
    me = prose(tmp_path, "me", c)
    assert me.enter("m", str(tmp_path / "gone" / "Leaf paper.pwf"), "Robin") is False
    assert me.others(str(tmp_path / "gone" / "Leaf paper.pwf")) == []


def test_a_very_long_name(tmp_path, folder):
    c = Clocks()
    me, dana = prose(tmp_path, "me", c), prose(tmp_path, "dana", c)
    doc = str(folder / ("é" * 110 + ".pwf"))
    assert me.enter("m", doc, "Robin") and dana.others(doc)[0]["name"] == "Robin"


# The switch, through the API ------------------------------------------------------------------------

def test_the_app_writes_a_note_while_the_document_is_open(paper):  # noqa: F811
    me, dana = Person("Robin", paper), Person("Dana", paper)
    uid = me.settings["id"]
    assert dana.api.shared_present(dana.doc, dana.path, uid) is True
    assert [o["name"] for o in me.look()["others"]] == ["Dana"]
    dana.api.close_document(dana.doc)
    assert me.look()["others"] == [] and notes(paper.parent) == []


def test_switched_off_nothing_is_written_beside_the_file(paper):  # noqa: F811
    me = Person("Robin", paper)
    uid = me.settings["id"]
    me.api.shared_present(me.doc, me.path, uid)
    assert len(notes(paper.parent)) == 1
    me.api.prefs_set({"openNotesOff": [uid]})   # (for this document)
    assert me.api.shared_present(me.doc, me.path, uid) is False
    assert sorted(os.listdir(paper.parent)) == [paper.name]
    me.api.prefs_set({"openNotesOff": [], "openNotes": False})   # (for every one)
    assert me.api.shared_present(me.doc, me.path, uid) is False
    me.save("Leaves grow well.")
    me.look()
    assert sorted(os.listdir(paper.parent)) == [paper.name]


def test_quitting_takes_every_note_away(paper):  # noqa: F811
    me = Person("Robin", paper)
    me.api.shared_present(me.doc, me.path, me.settings["id"])
    me.api.close_all()
    assert sorted(os.listdir(paper.parent)) == [paper.name]
