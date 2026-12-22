"""The view's preference: Pages Beside for a new prose; prefs from before Pages Beside moved to it
once (the view they had kept for the first-time hint); a view chosen since, kept. Draft is no
more: prefs saved as Draft open in Pages Beside with the pages hidden."""
import importlib
import json
import os

import pytest


@pytest.fixture
def fresh(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import prose.app.api
    import prose.constants
    for m in (prose.constants, prose.app.api):
        importlib.reload(m)

    def make(saved=None):
        if saved is not None:
            os.makedirs(os.path.dirname(prose.app.api.PREFS_FILE), exist_ok=True)
            with open(prose.app.api.PREFS_FILE, "w", encoding="utf-8") as fh:
                json.dump(saved, fh)
        return prose.app.api.Api()
    return make


def test_a_new_prose_opens_in_pages_beside(fresh):
    view = fresh().prefs_get()["view"]
    assert view["layout"] == "beside"
    assert view["pagesFraction"] == 0.45
    assert view["layoutVersion"] == 2
    assert view["pagesHidden"] is False


def test_prefs_from_before_pages_beside_move_to_it_once(fresh):
    api = fresh({"user_name": "M", "view": {"layout": "print", "pages": True, "zoom": 1.11}})
    view = api.prefs_get()["view"]
    assert view["layout"] == "beside" and view["layoutBefore"] == "print" and view["zoom"] == 1.11
    assert not view["pagesHidden"]
    # Chosen again in View: kept from then on (written with this version's mark)
    api.prefs_set({"view": {"layout": "print"}})
    again = fresh(None).prefs_get()["view"]
    assert again["layout"] == "print" and again["layoutVersion"] == 2


@pytest.mark.parametrize("version", [None, 2])
def test_draft_prefs_open_in_pages_beside_with_the_pages_hidden(fresh, version):
    saved = {"layout": "draft", "pages": False, "pagesFraction": 0.3, "zoom": 1.2}
    if version:
        saved["layoutVersion"] = version
    api = fresh({"view": saved})
    view = api.prefs_get()["view"]
    assert view["layout"] == "beside" and view["pagesHidden"] is True
    assert view["layoutBefore"] == "draft" and view["draftMoved"] is True   # (the status bar says so once)
    assert view["pagesFraction"] == 0.3 and view["zoom"] == 1.2           # (the width remembered for showing them)
    # Saved: Pages Beside from then on; the pages shown again, kept
    api.prefs_set({"view": {"pagesHidden": False, "draftMoved": False}})
    again = fresh(None).prefs_get()["view"]
    assert again["layout"] == "beside" and again["pagesHidden"] is False and again["draftMoved"] is False


def test_a_view_chosen_since_is_kept(fresh):
    for layout in ("print", "beside"):
        view = fresh({"view": {"layout": layout, "layoutVersion": 2, "pagesFraction": 0.3, "pagesHidden": True}}).prefs_get()["view"]
        assert view["layout"] == layout and view["pagesFraction"] == 0.3 and view["pagesHidden"] is True


def test_prefs_with_no_view_at_all(fresh):
    assert fresh({"user_name": "M"}).prefs_get()["view"]["layout"] == "beside"
    assert fresh({"view": "nonsense"}).prefs_get()["view"]["layout"] == "beside"


def test_the_break_markers_show_until_turned_off_and_stay_off(fresh):
    api = fresh({"view": {"layout": "beside", "layoutVersion": 2, "zoom": 1.2}})   # (prefs saved before the switch came)
    assert api.prefs_get()["view"]["breakMarks"] is True
    api.prefs_set({"view": {"breakMarks": False}})
    again = fresh(None).prefs_get()["view"]
    assert again["breakMarks"] is False and again["layout"] == "beside" and again["zoom"] == 1.2
