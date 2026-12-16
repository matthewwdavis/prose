"""A built-in journal's id that has changed (_labapp/journallibrary.py RENAMED_IDS: the in-house
bioRxiv template has been "biorxiv_house" since 2026-12-15, shown as "bioRxiv (house style)"; OLD
below is its id before): a document saved with the old id opens in the same journal, with its template,
contributions wording and layout, and is saved with the new id; the journal last chosen, saved
under the old id, is that journal; and the journals of your own are left as they are.

The old id is written only here (in these tests' saved files) and in labapp's table."""
import json
import os
import zipfile

import pytest

from prose import docfile, journals, myjournals, pandoc_io

OLD, NEW = "biorxiv_monroe", "biorxiv_house"


@pytest.fixture()
def api(tmp_path, monkeypatch):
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
    return prose.app.api.Api()


def payload(settings: dict) -> dict:
    doc = {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [{"t": "Para", "c": [{"t": "Str", "c": "Text."}]}]}
    return {"pandoc": doc, "review": {"comments": {}}, "references": [], "settings": settings, "assets": [], "words": 1,
            "suggestedName": "Preprint"}


def saved_with_old_id(path, settings: dict | None = None) -> None:
    """A document as prose saved it before the rename: its settings carry the old id."""
    settings = {"journal": OLD, "submission": False, "id": "a1b2c3", **(settings or {})}
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("document.md", "Text.\n")
        z.writestr("settings.json", json.dumps(settings))
        z.writestr("references.json", "[]")
        z.writestr("review.json", json.dumps({"comments": {}}))


def test_the_table_has_the_rename_and_the_editor_is_sent_it(api):
    assert journals.RENAMED == {OLD: NEW} and journals.current_key(OLD) == NEW
    assert journals.current_key("nature") == "nature" and journals.current_key(None) is None
    assert journals.current_key("my_" + OLD) == "my_" + OLD   # (a journal of your own: its own id, never mapped)
    assert api.hello()["renamedJournals"] == {OLD: NEW}   # (editor/src/journalids.js maps a document's ids with it)
    assert OLD not in journals.JOURNALS and NEW in journals.JOURNALS and journals.JOURNALS[NEW]["name"] == "bioRxiv (house style)"


def test_a_document_saved_with_the_old_id_opens_as_bioRxiv_house_style(tmp_path):
    path = tmp_path / "Preprint.pwf"
    saved_with_old_id(path, {"forJournal": OLD, "versions": {"list": [{"name": "Preprint", "journal": OLD}, {"name": "Paper", "journal": "nature"}],
                                                            "shown": "Paper", "all": OLD}})
    got = docfile.load(str(path), str(tmp_path / "assets"))["settings"]
    assert got["journal"] == NEW and got["forJournal"] == NEW
    assert got["versions"]["all"] == NEW and [v["journal"] for v in got["versions"]["list"]] == [NEW, "nature"]
    # Its journal, not Nature's (journals.journal falls back to Nature for an id it doesn't have)
    j = journals.journal(got["journal"])
    assert journals.journal(OLD) is j and j["key"] == NEW and j["name"] == "bioRxiv (house style)" and j["house"]
    # Its template: the starter, the LaTeX files and the Word reference in the renamed folder
    folder = os.path.join(pandoc_io.TEMPLATES, NEW)
    assert j["starter"] == os.path.join(folder, "starter.md") and os.path.isfile(j["starter"])
    assert pandoc_io.template(OLD, "journal.latex") == os.path.join(folder, "journal.latex") and journals.has_latex(OLD)
    assert journals.template_spec(OLD) == journals.template_spec(NEW) is not None
    assert j["word"] and os.path.isfile(j["word"])
    # Its contributions wording (CRediT by role, with initials) and equal-contribution marks
    assert journals.credit_policy(OLD) == journals.credit_policy(NEW) == {"system": "credit", "by": "role", "names": "initials"}
    assert journals.equal_policy(OLD) == journals.equal_policy(NEW) and journals.statement_forms(OLD) == journals.statement_forms(NEW)
    # Its layout: US Letter, two columns on the pages, the same Typst variables as the new id's
    assert j["paper"] == "letter" and j["look"]["columns"]["count"] == 2
    assert journals.typst_variables(OLD, False, None) == journals.typst_variables(NEW, False, None)
    assert journals.mosaic_name(OLD) == journals.mosaic_name(NEW) == "bioRxiv"


def test_opening_and_saving_writes_the_new_id(api, tmp_path):
    path = str(tmp_path / "Preprint.pwf")
    saved_with_old_id(path)
    opened = api.open_document(path)
    assert opened["settings"]["journal"] == NEW
    res = api.save_document(opened["docId"], payload(opened["settings"]), path, expected=opened["stamp"])
    assert res["path"] == path
    with zipfile.ZipFile(path) as z:
        assert json.loads(z.read("settings.json"))["journal"] == NEW
    # (settings sent with the old id, from anywhere, are saved with the new one too)
    res = api.save_document(opened["docId"], payload({"journal": OLD}), path, expected=res["stamp"])
    with zipfile.ZipFile(path) as z:
        assert json.loads(z.read("settings.json"))["journal"] == NEW


def test_the_journal_last_chosen_under_the_old_id_resolves(api):
    from prose.constants import SETTINGS_DIR
    os.makedirs(SETTINGS_DIR, exist_ok=True)
    with open(os.path.join(SETTINGS_DIR, "prefs.json"), "w", encoding="utf-8") as fh:
        json.dump({"last_journal": OLD}, fh)
    assert api.prefs_get()["last_journal"] == NEW
    # (File ▸ New starts in it: editor/src/app.js newDocument; a Word file or LaTeX project opened as
    # a new document takes it too: import_word, open_latex)
    assert journals.journal(api.prefs_get()["last_journal"])["name"] == "bioRxiv (house style)"


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setattr(myjournals, "_get", lambda url: None)
    journals.refresh_user()
    yield tmp_path / "home"
    monkeypatch.delenv("PROSE_HOME")
    journals.refresh_user()


def test_journals_of_your_own_and_the_old_id(home, tmp_path):
    # One of your own whose id happens to be the old one (from its name) stays yours, under its own key
    mine = OLD.replace("_", " ").title()
    got = myjournals.save({"name": mine, "depth_mm": 230, "types": [{"name": "Column", "width_mm": 85}],
                           "manuscript": {"paper": "a4", "csl": {"name": "nature"}}})
    assert got["key"] == "my_" + OLD
    pub = journals.refresh_user()
    assert pub["my_" + OLD]["user"] and pub["my_" + OLD]["name"] == mine
    assert journals.journal("my_" + OLD)["name"] == mine and journals.journal("my_" + OLD)["key"] == "my_" + OLD
    path = tmp_path / "Mine.pwf"
    saved_with_old_id(path, {"journal": "my_" + OLD})
    assert docfile.load(str(path), None)["settings"]["journal"] == "my_" + OLD
    # The built-in journal's file passed on under its old id is the built-in one, as under its new id
    myjournals.delete(OLD)
    j = json.loads(json.dumps(journals.FILES[NEW]))
    j.update({"id": OLD, "name": "bioRxiv preprint (copy)"})
    f = tmp_path / "old.prosejournal"
    f.write_text(json.dumps(j), encoding="utf-8")
    with pytest.raises(ValueError, match="one of the journals prose has already"):
        myjournals.import_(str(f))
