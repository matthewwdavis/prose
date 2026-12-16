"""The settings are read from their file once, whichever thread asks first: History's start asks from
a thread of its own (api.history_start) while the window's start asks too and sets your name. Two
reads at once each made settings of their own, and the slower one replaced the other's, losing what
had been set meanwhile: on GitHub's Linux runner the self-test's name ("Self-test") was gone, and its
comments were by "Unknown author"."""
import importlib
import json
import threading
import time

import pytest


@pytest.fixture
def api_module(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import prose.app.api
    import prose.constants
    for m in (prose.constants, prose.app.api):
        importlib.reload(m)
    return prose.app.api


def test_a_name_set_while_another_thread_reads_the_settings_is_kept(api_module, monkeypatch):
    api = api_module.Api()
    assert api._prefs is None   # (not read yet: the first prefs_get reads the file)
    real_settle = api_module.agentchat.settle
    calls = []

    def slow_first(*args, **kwargs):
        # (the first reader is held up half-way, after reading the file and before keeping what it read)
        calls.append(threading.current_thread().name)
        if len(calls) == 1:
            time.sleep(0.4)
        return real_settle(*args, **kwargs)
    monkeypatch.setattr(api_module.agentchat, "settle", slow_first)

    history = threading.Thread(target=api.prefs_get, name="history-start")
    history.start()
    time.sleep(0.1)   # (History's thread is reading now)
    api.prefs_get()
    api.prefs_set({"user_name": "Self-test"})
    history.join()

    assert api.prefs_get()["user_name"] == "Self-test"
    api.prefs_set({"other": 1})   # (a later change writes the file again: the name still in it)
    with open(api_module.PREFS_FILE, encoding="utf-8") as fh:
        assert json.load(fh)["user_name"] == "Self-test"
