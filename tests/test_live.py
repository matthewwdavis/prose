"""Writing together, the parts outside the editor (prose/live.py, prose/app/api_live.py): the hidden invitation
beside a shared document, on every system's rules; the one address prose may reach, and nothing before the switch
is on; the starting code in the credential store; Try the Connection, against the relay itself; what a save made
by the other person's prose leaves here; and the session's key in none of the places prose writes to."""
import base64
import json
import os
import re
import socket
import ssl
import subprocess
import sys
import threading
import urllib.error
import urllib.request

import pytest

from prose import docfile, live, shared
from prose.app.server import start_server
from test_history import home, payload, text_of  # noqa: F401
from test_live_relay import relays  # noqa: F401
from test_shared_documents import Person, api_, paper  # noqa: F401

# (Windows' rules for a hidden file and for a lock somebody holds, on a Mac and Linux too: conftest.py)
pytestmark = pytest.mark.usefixtures("windows_hidden", "windows_locks")

KEY = base64.urlsafe_b64encode(bytes(range(32))).decode().rstrip("=")
RELAY = "wss://relay.example.org"


class Clocks:
    def __init__(self, off=0.0):
        self.t, self.off = 1_800_000_000.0, off

    def now(self):
        return self.t + self.off

    def steady(self):
        return self.t - 1_799_000_000.0


def note(at, key=KEY, relay=RELAY, by="Robin"):
    return json.dumps({"prose-live": 1, "relay": relay, "key": key, "from": None, "by": by, "since": at, "at": at}) + "\n"


def left(folder):
    return sorted(n for n in os.listdir(folder) if n.endswith(live.SUFFIX))


@pytest.fixture()
def folder(tmp_path):
    d = tmp_path / "shared"
    d.mkdir()
    (d / "Leaf paper.pwf").write_bytes(b"the document")
    return d


def on(api, relay=RELAY, **more):
    api.prefs_set({"together": True, "relay": relay, **more})
    return api


# 1. The invitation

def test_an_invitation_is_seen_written_again_and_gone(folder):
    c = Clocks()
    robin, dana, doc = live.Invitations(c.now, c.steady), live.Invitations(c.now, c.steady), str(folder / "Leaf paper.pwf")
    sid = robin.write("r", doc, note(c.now()))
    (name,) = left(folder)
    assert name == f".Leaf paper.pwf.{sid}.prose-live"
    assert dana.others("d", doc) == [{"sid": sid, "text": note(c.now()), "quiet": 0.0}]
    assert robin.others("r", doc) == [], "not one's own"
    # (written into, a shorter text after a longer one too: Windows makes no hidden file anew over itself)
    longer = note(c.now(), by="Robin of the very long name")
    assert robin.write("r", doc, longer) == sid and robin.write("r", doc, note(c.now())) == sid
    assert (folder / name).read_text("utf-8") == note(c.now()) and left(folder) == [name]
    assert robin.remove("r") and left(folder) == [] and dana.others("d", doc) == []
    assert (folder / "Leaf paper.pwf").read_bytes() == b"the document"


def test_an_old_or_half_written_invitation_isnt_one(folder):
    c, ahead = Clocks(), Clocks(off=5 * 86400.0)
    robin, dana, doc = live.Invitations(c.now, c.steady), live.Invitations(ahead.now, ahead.steady), str(folder / "Leaf paper.pwf")
    robin.write("r", doc, note(c.now()))
    # (whose clock is days ahead sees it as old, until it's seen to change: then it's fresh, whatever the clocks say)
    assert dana.others("d", doc) == []
    robin.write("r", doc, note(c.now() + 600))
    assert [x["quiet"] for x in dana.others("d", doc)] == [0.0]
    ahead.t += live.GONE + 1
    assert dana.others("d", doc) == []
    # (half of it here yet; written into, as Windows makes no hidden file anew over itself)
    with open(folder / left(folder)[0], "r+b") as fh:
        fh.truncate(40)
    assert live.Invitations().others("d", doc) == []


def test_only_ones_own_are_taken_away_and_never_another_documents(folder):
    doc, other = str(folder / "Leaf paper.pwf"), str(folder / "Leaf paper 2.pwf")
    (folder / "Leaf paper 2.pwf").write_bytes(b"another")
    robin, dana = live.Invitations(), live.Invitations()
    a, b = robin.write("r", doc, note(1.0)), robin.write("s", other, note(1.0))
    assert not robin.drop(doc, a), "one this prose keeps up"
    assert not dana.drop(doc, b), "beside another document"
    assert dana.drop(doc, a) and left(folder) == [f".Leaf paper 2.pwf.{b}.prose-live"]
    robin.remove_all()
    assert left(folder) == []


def test_a_document_saved_elsewhere_takes_its_invitation_along(folder, tmp_path):
    robin = live.Invitations()
    robin.write("r", str(folder / "Leaf paper.pwf"), note(1.0))
    (tmp_path / "new").mkdir()
    robin.write("r", str(tmp_path / "new" / "Leaf paper.pwf"), note(1.0))
    assert left(folder) == [] and len(left(tmp_path / "new")) == 1


@pytest.mark.skipif(os.name == "nt" or (hasattr(os, "geteuid") and os.geteuid() == 0), reason="a folder's own rule against writing")
def test_a_folder_that_cant_be_written_to_has_none(folder):
    os.chmod(folder, 0o500)
    try:
        assert live.Invitations().write("r", str(folder / "Leaf paper.pwf"), note(1.0)) is None
    finally:
        os.chmod(folder, 0o700)


# 2. Off, and on

def test_off_is_how_it_comes_and_nothing_runs_then(paper):  # noqa: F811
    robin = Person("Robin", paper)
    api = robin.api
    assert api.live_settings() == {"on": False, "relay": None, "code": False}
    assert api.live_invite(robin.doc, robin.path, note(1.0)) is None and left(os.path.dirname(robin.path)) == []
    assert api.live_code() is None and api.live_invitations(robin.doc, robin.path) == []
    assert api.live_try("127.0.0.1:1")["say"] == "Turn on Write together first."
    assert live.policy(api.prefs_get()) == "default-src 'none'; connect-src 'none'"
    # (an address left in Settings with the switch off again reaches nothing either)
    api.prefs_set({"together": False, "relay": RELAY, "relaysJoined": ["wss://other.example"]})
    assert live.policy(api.prefs_get()) == "default-src 'none'; connect-src 'none'"


def test_the_invitation_goes_with_its_window(paper):  # noqa: F811
    robin = Person("Robin", paper)
    on(robin.api)
    folder = os.path.dirname(robin.path)
    assert robin.api.live_invite(robin.doc, robin.path, note(1.0)) and len(left(folder)) == 1
    robin.api.close_document(robin.doc)
    assert left(folder) == []


@pytest.mark.parametrize("typed, used", [
    ("relay.example.org", "wss://relay.example.org"), (" WSS://Relay.Example.org:443/ ", "wss://relay.example.org"),
    ("https://relay.example.org/prose", "wss://relay.example.org/prose"), ("wss://relay.example.org:8443", "wss://relay.example.org:8443"),
    ("ws://127.0.0.1:8787", "ws://127.0.0.1:8787"), ("ws://localhost", "ws://localhost"), ("ws://[::1]:9", "ws://[::1]:9"),
    ("ws://relay.example.org", None), ("http://relay.example.org", None), ("ws://127.0.0.1.example.org", None), ("wss://me:secret@relay.example.org", None),
    ("wss://relay.example.org?x=1", None), ("wss://*.example.org", None), ("wss://relay.example.org; script-src *", None), ("wss://a b", None),
    ("wss://relay.example.org/a b", None), ("wss://", None), ("*", None), ("ftp://relay.example.org", None), ("wss://x:99999", None), ("", None), (None, None)])
def test_an_address_is_a_secure_one_or_none(typed, used):
    assert live.relay_address(typed) == used


def test_the_policy_names_the_relay_and_those_joined_and_nothing_wider():
    p = live.policy({"together": True, "relay": "relay.example.org/prose", "relaysJoined": ["wss://dana.example:8443", RELAY, "wss://*", "ws://evil.example", 7, None]})
    assert p == "default-src 'none'; connect-src wss://relay.example.org wss://dana.example:8443"
    assert live.policy({"together": True}) == live.policy({"together": "yes", "relay": RELAY}) == "default-src 'none'; connect-src 'none'"


def test_only_the_one_script_has_that_policy_and_the_page_keeps_its_own(paper):  # noqa: F811
    api = api_("Robin")
    srv = start_server(api)
    try:
        def got(rest):
            with urllib.request.urlopen(srv.url + rest, timeout=30) as r:
                return r.headers.get("Content-Security-Policy"), r.read().decode("utf-8")
        before = got("index.html")[1]
        assert got("live/relaysocket.js")[0] == "default-src 'none'; connect-src 'none'"
        on(api)
        assert got("live/relaysocket.js")[0] == f"default-src 'none'; connect-src {RELAY}"
        page = got("index.html")[1]
        assert page == before
        (allowed,) = re.findall(r"connect-src ([^;]*);", page)
        assert allowed == "'self' blob: data:"
    finally:
        srv.shutdown()
        srv.server_close()


# 3. The starting code

def test_the_code_is_in_the_credential_store_and_never_in_settings(home):  # noqa: F811
    api = on(api_("Robin"))
    api.live_code_set("  birch-4417-lantern ")
    assert api.live_code() == "birch-4417-lantern" and api.live_settings()["code"] is True
    assert "birch-4417-lantern" not in json.dumps([api.prefs_get(), api.live_settings()])
    settings = [os.path.join(d, f) for d, _, files in os.walk(home / "home") for f in files if f.endswith((".json", ".log"))]
    assert settings and not any(b"birch-4417-lantern" in open(f, "rb").read() for f in settings)
    api.prefs_set({"together": False})
    assert api.live_code() is None and api.live_settings()["code"] is False
    api.prefs_set({"together": True})
    api.live_code_set("")
    assert api.live_code() is None


# 4. Try the Connection

def test_the_connection_tried_against_the_relay_itself(home, relays):  # noqa: F811
    at = f"ws://127.0.0.1:{relays().port}"
    assert live.try_relay(at) == {"ok": True, "why": "ok", "say": "The relay at 127.0.0.1 answers, and you can start sessions through it."}
    locked = f"ws://127.0.0.1:{relays(folder='locked', env={'RELAY_CODE': 'birch'}).port}"
    assert live.try_relay(locked, "")["why"] == "nocode"
    assert live.try_relay(locked, "oak")["why"] == "code"
    assert live.try_relay(locked, "birch")["ok"] is True


def test_what_isnt_a_relay_is_said_plainly(home, paper):  # noqa: F811
    assert live.try_relay("ws://relay.example.org")["why"] == "address"
    assert live.try_relay(" ")["why"] == live.try_relay(None)["why"] == "empty"
    s = socket.create_server(("127.0.0.1", 0))
    port = s.getsockname()[1]
    try:
        assert live.try_relay(f"ws://127.0.0.1:{port}", wait=0.4)["why"] == "silent"
    finally:
        s.close()
    assert live.try_relay(f"ws://127.0.0.1:{port}", wait=20)["why"] in ("unreachable", "silent")   # (Windows tries a closed port for a while)
    srv = start_server(api_("Robin"))
    try:
        assert live.try_relay(f"ws://127.0.0.1:{srv.server_address[1]}")["why"] == "forbidden"
    finally:
        srv.shutdown()
        srv.server_close()


# 5. One prose writes the file, for both

@pytest.mark.parametrize("answer, why", [
    (b"HTTP/1.1 403 Forbidden\r\n\r\n", "forbidden"), (b"HTTP/1.1 302 Found\r\nLocation: http://login.example\r\n\r\n", "blocked"),
    (b"HTTP/1.0 407 Proxy Authentication Required\r\n\r\n", "blocked"), (b"HTTP/1.1 511 Network Authentication Required\r\n\r\n", "blocked"),
    (b"HTTP/1.1 200 OK\r\n\r\n<html>", "other"), (b"HTTP/1.1 426 Upgrade Required\r\n\r\n", "other"), (b"", "other")])
def test_what_a_network_in_between_answers_is_told_from_another_server(home, answer, why):  # noqa: F811
    with socket.create_server(("127.0.0.1", 0)) as srv:
        def once():
            s, _ = srv.accept()
            with s:
                s.recv(4096)
                s.sendall(answer)
        t = threading.Thread(target=once, daemon=True)
        t.start()
        got = live.try_relay(f"ws://127.0.0.1:{srv.getsockname()[1]}", "")
        t.join(10)
    assert got["why"] == why and got["say"].count(".") >= 2


def test_every_answer_to_try_the_connection_says_what_to_do(home, monkeypatch):  # noqa: F811
    for exc, why in ((ssl.SSLCertVerificationError(1, "self-signed"), "certificate"), (ssl.SSLEOFError(8, "eof"), "blocked"), (socket.gaierror(8, "no"), "offline"),
                     (ConnectionResetError(), "blocked"), (ConnectionRefusedError(), "unreachable"), (TimeoutError(), "silent")):
        def fail(*_a, exc=exc):
            raise exc
        monkeypatch.setattr(live, "_Line", fail)
        assert live.try_relay("relay.example.org", "")["why"] == why
    for why, (what, do) in live.TRIED.items():
        assert what.endswith(".") and (do.endswith(".") or why == "ok"), why


def test_the_others_save_is_known_here_as_ones_own_would_be(paper):  # noqa: F811
    robin, dana = Person("Robin", paper), Person("Dana", paper)
    on(robin.api), on(dana.api)
    res = robin.api.save_document(robin.doc, {**payload("Leaves fall. Dana says early.", robin.settings), "together": "Dana"}, robin.path, expected=robin.stamp, base=robin.base)
    assert not res.get("conflict")
    got = dana.api.live_saved(dana.doc, dana.path, {**payload("Leaves fall. Dana says early.", dana.settings), "together": "Robin"}, res["base"], res["saved"])
    assert got["stamp"], "the file here is that version already"
    dana.stamp, dana.base = got["stamp"], res["base"]
    assert dana.look()["state"] == "same"
    # (the duties are Dana's now: her save follows on from it, with nothing to ask or combine)
    assert not dana.save("Leaves fall early. Dana says so.").get("conflict")
    assert robin.look()["state"] == "changed"


def test_the_file_from_before_a_save_on_its_way_isnt_a_change(paper, tmp_path):  # noqa: F811
    robin, dana = Person("Robin", paper), Person("Dana", paper)
    on(robin.api), on(dana.api)
    late = open(paper, "rb").read()   # (the sync service hasn't brought Robin's save to Dana's computer yet)
    res = robin.save("Leaves fall early.")
    said = shared.examine(str(paper))["saved"]
    with open(paper, "r+b") as fh:
        fh.write(late)
        fh.truncate()
    got = dana.api.live_saved(dana.doc, dana.path, payload("Leaves fall early.", dana.settings), res["base"], said)
    assert got["stamp"] is None
    dana.base = res["base"]
    assert dana.api.shared_look(dana.doc, dana.path, None, dana.base, dana.settings["id"])["state"] == "same"


def test_checkpoints_while_two_write_are_by_both(paper):  # noqa: F811
    robin = Person("Robin", paper)
    on(robin.api)
    robin.save("Leaves fall early. By Robin alone.")
    robin.api.save_document(robin.doc, {**payload("Leaves fall early.", robin.settings), "together": "Dana"}, robin.path, expected=robin.stamp, base=robin.base)
    store, uid = robin.api.history_service.store, robin.settings["id"]
    by = [store._commit_of(uid, e["id"]).author.decode() for e in store.entries(uid)]   # (newest first)
    assert by[0].startswith("Robin and Dana ") and by[1].startswith("Robin ") and "Dana" not in by[1]


def test_the_newest_version_both_have(paper):  # noqa: F811
    robin, dana = Person("Robin", paper), Person("Dana", paper)
    robin.save("Leaves fall early.")
    session = robin.api.live_line(robin.doc)
    got = dana.api.live_common(dana.doc, dana.settings["id"], session)
    assert got["ahead"] is False and text_of(got["base"]["pandoc"]) == dana.text
    # (Dana, by turns, combined and saved over it: hers is ahead, and what both had is Robin's)
    dana.read("x")
    dana.save("Leaves fall early, and so do needles.")
    got = dana.api.live_common(dana.doc, dana.settings["id"], session)
    assert got["ahead"] is True and text_of(got["base"]["pandoc"]) == "Leaves fall early."
    assert dana.api.live_common(dana.doc, dana.settings["id"], ["nothing", "of", "hers"])["base"] is None


def test_a_copy_of_the_session_is_a_document_of_its_own(paper, tmp_path):  # noqa: F811
    robin = Person("Robin", paper)
    of = {"name": "Leaf paper", "n": 41, "version": 12, "t": 1_800_000_000}
    got = robin.api.live_copy(robin.doc, payload("As it was.", {**robin.settings, "copyOf": of}), str(tmp_path / "mine"))
    copy = docfile.load(got["path"], None)
    assert copy["settings"]["copyOf"] == of and copy["settings"]["id"] != robin.settings["id"] and text_of(copy["pandoc"]) == "As it was."
    assert on_disk_text(paper) == robin.text


def on_disk_text(path):
    return text_of(docfile.load(str(path), None)["pandoc"])


# The self-test's listener (selftest-live.js: what the editor can't reach): it hears every connection, one that asks for
# nothing too, or its silence would say nothing

def test_the_listener_of_the_self_test_hears_every_connection(paper):  # noqa: F811
    import time
    api = Person("Robin", paper).api
    assert api.selftest_live_listener("seen") == {"seen": None}
    port = int(api.selftest_live_listener("open")["address"].rsplit(":", 1)[1])
    try:
        assert api.selftest_live_listener("seen") == {"seen": []}
        with pytest.raises(urllib.error.HTTPError) as said:
            urllib.request.urlopen(f"http://127.0.0.1:{port}/the-relay", timeout=30)
        assert said.value.code == 403
        said.value.close()
        socket.create_connection(("127.0.0.1", port), timeout=30).close()
        end = time.monotonic() + 30
        while len(api.selftest_live_listener("seen")["seen"]) < 2 and time.monotonic() < end:
            time.sleep(0.02)
        assert api.selftest_live_listener("seen") == {"seen": ["/the-relay", ""]}
    finally:
        api.selftest_live_listener("close")


# 6. After a crash, and where the key is

def test_a_recovery_copy_has_the_way_back_and_the_key_is_only_in_the_invitation(paper, home):  # noqa: F811
    robin = Person("Robin", paper)
    api = on(robin.api)
    folder = os.path.dirname(robin.path)
    api.live_invite(robin.doc, robin.path, note(1.0))
    back = {"id": "session", "me": "abc", "place": {"n": 9, "version": 4}, "steps": [{"stepType": "replace"}]}
    api.recovery_save(robin.doc, {**payload("Leaves fall early.", robin.settings), "live": back}, robin.path, "Leaf paper")
    robin.save("Leaves fall early.")
    raw, sealed = bytes(range(32)), KEY.encode()
    where = [os.path.join(d, f) for top in (home / "home", home / "cache", folder) for d, _, files in os.walk(top) for f in files]
    held = [f for f in where if f.endswith("lock")]   # (Windows lets nobody read a lock that's held, but says its size)
    assert all(os.path.getsize(f) == 0 for f in held), "a lock file holds nothing"
    has = []
    for f in where:
        if f not in held:
            with open(f, "rb") as fh:
                data = fh.read()
            if sealed in data or raw in data:
                has.append(f)
    assert has == [os.path.join(folder, left(folder)[0])]
    api.recovery_save(robin.doc, {**payload("Leaves fall early!", robin.settings), "live": back}, robin.path, "Leaf paper")
    from prose import recovery
    assert api.recovery_left() == [], "a document that's open isn't offered"
    recovery._unlock(robin.doc)   # (prose stopped: its lock is free)
    later = on(api_("Robin"))
    assert [e["session"] for e in later.recovery_left()] == [robin.doc]
    assert later.recovery_restore(robin.doc)["live"] == back


# 7. Someone who joined by a link has no figures' files: their places show, and the pages come out all the same

def test_pages_without_a_figures_file_show_its_place(paper):  # noqa: F811
    robin = Person("Robin", paper)
    ws = robin.api.workspace(robin.doc)
    if ws.renderer is None:
        from prose.render import Renderer
        ws.renderer = Renderer(ws)
    attr = [["fig-a", [], []], [None, [{"t": "Plain", "c": [{"t": "Str", "c": "Leaves"}]}]],
            [{"t": "Plain", "c": [{"t": "Image", "c": [["", [], [["width", "80mm"], ["height", "50mm"], ["page", "1"]]], [], ["assets/" + "ab" * 32 + ".pdf", ""]]}]}]]
    doc = payload("Leaves fall.", robin.settings)["pandoc"]
    doc["blocks"].append({"t": "Figure", "c": attr})
    source = ws.renderer.typst_source(doc, robin.settings, [])
    assert 'truesize("assets/' not in source and 'truesize("figures-away/' in source
    import typst
    main = os.path.join(ws.dir, "away.typ")
    with open(main, "w", encoding="utf-8") as fh:
        fh.write(source)
    assert typst.compile(main, root=ws.dir, format="pdf")[:5] == b"%PDF-"
    assert os.listdir(ws.assets) == [], "nothing is put where the document's own figures are"


# What waits, in the Mac's menu bar ------------------------------------------------------------------

@pytest.mark.skipif(sys.platform != "darwin", reason="the Mac's menu bar")
def test_a_greyed_menu_item_has_its_reason_as_its_help_tag(tmp_path):
    script = """
import AppKit
app = AppKit.NSApplication.sharedApplication()
from prose.app import macmenu
macmenu.build(None, None, [{"title": "File", "items": [{"title": "New", "action": "new"}, "-", {"title": "More", "items": [
    {"title": "Compare", "action": "compare", "enabled": False, "why": "Waits, inside"}]}, {"title": "Restore", "action": "r", "enabled": False, "why": "Waits"}]}], [])
m = app.mainMenu().itemAtIndex_(1).submenu()
print([m.itemAtIndex_(i).toolTip() for i in range(m.numberOfItems())], m.itemAtIndex_(2).submenu().itemAtIndex_(0).toolTip())
"""
    env = {**os.environ, "PROSE_HOME": str(tmp_path / "home"), "PROSE_CACHE": str(tmp_path / "cache"), "PROSE_KEYSTORE": "file", "PYTHONPATH": os.path.dirname(os.path.dirname(os.path.abspath(__file__)))}
    out = subprocess.run([sys.executable, "-c", script], env=env, capture_output=True, text=True, timeout=120)
    assert out.stdout.strip() == "[None, None, None, 'Waits'] Waits, inside", out.stderr


# A window kept awake while it's hidden -------------------------------------------------------------

def test_a_window_is_kept_awake_only_in_a_session_and_with_the_switch_on(home, monkeypatch):  # noqa: F811
    from prose.app import awake
    api, asked = api_("Ana"), []
    monkeypatch.setattr(awake, "awake", lambda win, on, webview=None: asked.append((win, on)) or on)
    assert api.live_awake(True) is False and asked == []   # (no window)
    api._add_window("1", object())
    assert api.live_awake(True) is False and asked == [("1", False)]   # (Write together is off)
    api.prefs_set({"together": True})
    assert api.live_awake(True) is True and api.live_awake(False) is False
    api._remove_window("1")
    assert asked[1:] == [("1", True), ("1", False), ("1", False)]


def test_the_mac_is_told_once_and_let_go():
    from prose.app import awake
    mac = sys.platform == "darwin"
    assert awake.awake("9", True) is mac and awake.awake("9", True) is mac
    assert len(awake._held) == (1 if mac else 0)
    assert awake.awake("9", False) is False and not awake._held


@pytest.mark.skipif(sys.platform != "darwin", reason="only macOS slows a hidden page")
def test_the_page_has_a_script_waited_on_from_beginning_to_end(monkeypatch):
    from prose._labapp import mac
    from prose.app import awake
    said = []

    class Page:   # (its preferences too)
        def configuration(self): return self
        def preferences(self): return self
        def setValue_forKey_(self, value, key): said.append(value)
        def callAsyncJavaScript_arguments_inFrame_inContentWorld_completionHandler_(self, script, *_): said.append(script)
    monkeypatch.setattr(mac, "on_main", lambda fn, timeout=5: fn())
    assert awake.awake("9", True, Page) is True and awake.awake("9", False, Page) is False
    assert said == [False, False, awake._WAIT, True, True, awake._REST]
