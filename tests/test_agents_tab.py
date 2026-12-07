"""The AI agents pane in prose (View ▸ AI Agents; Settings ▸ AI agents; the chat itself is labapp's,
_labapp/agentchat.py and agents/cli): off by default, and off it answers only that it's off and
imports no agent code; on, it chats with an agent program (here labapp's stand-in, tests/data/
fake_agent.py, as the custom command: never a real agent); switching it off, closing a window and
quitting stop the agents at work; the open document's stamp is the one open and save give. Scratch
homes only."""
import importlib
import json
import os
import subprocess
import sys
import time

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = os.path.join(HERE, "data", "fake_agent.py")
posix_only = pytest.mark.skipif(os.name == "nt", reason="the stand-in's process group check is POSIX's")


@pytest.fixture()
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    monkeypatch.setenv("FAKE_AGENT_PIDS", str(tmp_path / "pids"))
    monkeypatch.delenv("FAKE_AGENT_MODE", raising=False)
    import prose.app.api
    import prose.constants
    import prose.recovery
    import prose.versions
    import prose.workspace
    for m in (prose.constants, prose.workspace, prose.recovery, prose.versions, prose.app.api):
        importlib.reload(m)
    return tmp_path


def make_api(monkeypatch):
    """An Api whose chat looks for no agent program on this computer (as the self-test's): only the
    stand-in named as the custom command is found, so a real agent is never run."""
    from prose.app.api import Api
    monkeypatch.setenv("PROSE_SMOKE", "1")
    api = Api()
    monkeypatch.delenv("PROSE_SMOKE")
    return api


def stand_in(folder, name="myagent"):
    """A copy of labapp's stand-in agent (never a link), runnable as a program."""
    path = os.path.join(str(folder), name)
    with open(FAKE, encoding="utf-8") as src, open(path, "w", encoding="utf-8") as dst:
        dst.write(f"#!{sys.executable}\n" + src.read())
    os.chmod(path, 0o755)
    return path


def wait(api, cid, timeout=20.0):
    events, after, deadline = [], 0, time.time() + timeout
    while time.time() < deadline:
        p = api.agentchat("progress", {"conversation": cid, "after": after})
        events += p["events"]
        after = p["seq"]
        if p["state"] == "idle" and not p["more"] and events and events[-1]["kind"] == "done":
            return p, events
        time.sleep(0.05)
    raise AssertionError(f"still working after {timeout} s: {events}")


def alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    try:   # (a zombie child of this test's process counts as gone)
        return os.waitpid(pid, os.WNOHANG) == (0, 0)
    except ChildProcessError:
        return True


def gone(*pids, timeout=12.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if not any(alive(p) for p in pids):
            return True
        time.sleep(0.05)
    return False


def slow_turn(api, tmp_path, win):
    """A turn of the stand-in that waits (with a child of its own), started from window `win`."""
    pids = tmp_path / "pids"
    if pids.exists():
        pids.unlink()
    api._caller.win = win
    try:
        cid = api.agentchat("send", {"text": "wait", "context": {"app": "prose", "path": str(tmp_path / "paper.pwf"), "folder": str(tmp_path)}})["conversation"]
    finally:
        api._caller.win = None
    for _ in range(200):
        if pids.exists() and pids.read_text().strip():
            break
        time.sleep(0.05)
    leader, child = map(int, pids.read_text().split())
    assert alive(leader) and alive(child)
    return cid, leader, child


def turn_on(api, folder):
    api.prefs_set({"agents": True})
    return api.agentchat("settings", {"agent": "custom", "custom": {"name": "Stand-in", "command": stand_in(folder)}})


# Off -----------------------------------------------------------------------------------------------------------------

def test_off_by_default_answers_only_that_it_is_off(home, monkeypatch):
    from prose._labapp import agentchat
    from prose.app import api as api_module
    assert api_module.DEFAULT_PREFS["agents"] is False
    assert all(api_module.DEFAULT_PREFS[k] == v for k, v in agentchat.PREFS.items())
    api = make_api(monkeypatch)
    assert api.prefs_get()["agents"] is False
    assert api.agentchat("state") == {"on": False}
    for action in ("send", "progress", "detect", "settings", "activity"):
        got = api.agentchat(action, {"text": "hi"})
        assert got["on"] is False and "Settings ▸ AI agents" in got["error"]
    assert api.document_stamp("") is None
    api._stop_agents("1")
    api._stop_agents()
    assert not os.path.exists(os.path.join(str(home / "home"), "agents")), "nothing written while it's off"


def test_off_no_agent_code_is_imported(home):
    """prose started (its Api, its window module), used and closed with AI agents off: none of the
    agents' code is in the process."""
    code = ("import sys; from prose.app import api, window; a = api.Api(); a.prefs_set({'user_name': 'X'}); "
            "print(a.agentchat('state')); a.agentchat('send', {'text': 'hi'}); a._remove_window('1'); a._stop_agents(); "
            "print(sorted(m for m in sys.modules if '_labapp.agents' in m))")
    env = {**os.environ, "PROSE_HOME": str(home / "home2"), "PROSE_CACHE": str(home / "cache2")}
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, cwd=os.path.dirname(HERE), env=env, check=True)
    lines = out.stdout.splitlines()
    assert lines[-2] == "{'on': False}"
    assert lines[-1] == "[]", out.stdout + out.stderr
    # (and the settings file written meanwhile has the switch off)
    with open(os.path.join(str(home / "home2"), "prefs.json"), encoding="utf-8") as fh:
        assert json.load(fh)["agents"] is False


# On ------------------------------------------------------------------------------------------------------------------

def test_on_a_message_to_the_stand_in_agent_and_its_reply(home, monkeypatch, tmp_path):
    api = make_api(monkeypatch)
    st = turn_on(api, tmp_path)
    assert st["on"] is True and st["app"] == "prose" and st["agent"] == "custom"
    assert [a["id"] for a in st["agents"]] == ["claude", "codex", "gemini", "custom"]
    assert not any(a["found"] for a in st["agents"] if a["id"] != "custom"), "the self-test's chat looks for no real agent"
    doc = tmp_path / "Paper" / "paper.pwf"
    doc.parent.mkdir()
    doc.write_bytes(b"PK")
    api._windows["1"] = object()
    api._caller.win = "1"
    try:
        got = api.agentchat("send", {"text": "hello there", "context": {"app": "prose", "path": str(doc), "folder": str(doc.parent), "selection": "Methods"}})
    finally:
        api._caller.win = None
    cid = got["conversation"]
    assert api._agentchat_convs == {"1": {cid}}
    p, events = wait(api, cid)
    start = next(e for e in events if e["kind"] == "start")
    assert start["cwd"] == str(doc.parent), "it works in the open document's folder"
    said = "".join(e.get("text", "") for e in events if e["kind"] == "text")
    assert "HELLO" in said and "THERE" in said and "METHODS" in said, said   # (what's open, said at the top of the message)
    assert any(e["kind"] == "done" for e in events)
    entries = api.agentchat("activity", {"limit": 10})["entries"]
    assert entries and "hello" not in json.dumps(entries).lower(), "the activity list never keeps the message"
    assert api.prefs_get()["agentChatCustom"]["name"] == "Stand-in"


def test_a_document_never_saved_isnt_sent_anywhere(home, monkeypatch, tmp_path):
    """No document file, no folder: prose says to save it first, rather than run the agent in the
    home folder (the chat's own default)."""
    api = make_api(monkeypatch)
    turn_on(api, tmp_path)
    for context in ({}, {"app": "prose", "path": "", "folder": ""}, {"app": "prose", "folder": str(tmp_path)}):
        got = api.agentchat("send", {"text": "hello", "context": context})
        assert "Save the document first" in got["error"] and "conversation" not in got
    assert api._agentchat_gate._service.conversations == {}, "nothing was started"


def test_the_document_stamp_is_the_one_open_and_save_give(home, monkeypatch, tmp_path):
    from prose import datalinks
    api = make_api(monkeypatch)
    f = tmp_path / "a.pwf"
    f.write_bytes(b"one")
    first = api.document_stamp(str(f))
    assert first == datalinks.stamp(str(f))
    t = time.time() + 5
    os.utime(f, (t, t))
    assert api.document_stamp(str(f)) != first
    assert api.document_stamp(str(tmp_path / "gone.pwf")) is None


# Stopping ------------------------------------------------------------------------------------------------------------

@posix_only
def test_switching_off_stops_the_agent_at_work(home, monkeypatch, tmp_path):
    api = make_api(monkeypatch)
    turn_on(api, tmp_path)
    monkeypatch.setenv("FAKE_AGENT_MODE", "slow")
    _, leader, child = slow_turn(api, tmp_path, "1")
    api.prefs_set({"agents": False})
    assert gone(leader, child)
    assert api.agentchat("state") == {"on": False}


@posix_only
def test_closing_a_window_stops_its_agent_and_quitting_stops_the_rest(home, monkeypatch, tmp_path):
    api = make_api(monkeypatch)
    turn_on(api, tmp_path)
    monkeypatch.setenv("FAKE_AGENT_MODE", "slow")
    api._windows.update({"1": object(), "2": object()})
    _, leader1, child1 = slow_turn(api, tmp_path, "1")
    _, leader2, child2 = slow_turn(api, tmp_path, "2")
    api._remove_window("2")
    assert gone(leader2, child2)
    assert alive(leader1) and alive(child1), "the other window's agent carries on"
    api._stop_agents()   # (prose quitting: window.py's leaving())
    assert gone(leader1, child1)
