"""Send to Google Docs and Bring Back from Google Docs (prose/gdrive.py), against a stand-in for Google
(tools/fake_google.py, written from Google's documentation): the key and where it's kept, signing in
and a sign-in that ended, files of any size sent in pieces (Cancel, dropped connections, a busy
Google), a Google Doc's text replaced, and the way back past Google's 10 MB. Every key here is made up."""
import json
import os
import subprocess
import sys
import time
import urllib.parse
import urllib.request

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path[:0] = [ROOT, os.path.join(ROOT, "tools")]

from fake_google import CLIENT, DOCX, FakeGoogle  # noqa: E402

from prose import exporting, gdrive  # noqa: E402

MB = 1024 * 1024
SECRET = CLIENT["installed"]["client_secret"]


@pytest.fixture()
def home(tmp_path, monkeypatch):
    folder = tmp_path / "home"
    monkeypatch.setenv("PROSE_HOME", str(folder))
    monkeypatch.setenv("PROSE_KEYSTORE", "file")
    monkeypatch.setattr(gdrive, "SETTINGS_DIR", str(folder))
    gdrive._pass.clear()
    yield folder
    gdrive._pass.clear()


@pytest.fixture()
def google(home):
    g = FakeGoogle().start()
    back = g.use(gdrive)
    yield g
    back()
    g.stop()


@pytest.fixture()
def signed_in(google):
    gdrive.set_client(json.dumps(CLIENT))
    gdrive.sign_in(timeout=20, open_browser=google.browser)
    google.seen.clear()
    return google


def word_file(tmp_path, size, name="a.docx"):
    path = tmp_path / name
    path.write_bytes((b"PK\x03\x04" + os.urandom(64 * 1024) * (size // (64 * 1024) + 1))[:size])
    return str(path)


def fails(kind, fn, *args, **kw):
    with pytest.raises(gdrive.GoogleError) as e:
        fn(*args, **kw)
    assert e.value.kind == kind, (e.value.kind, str(e.value))
    assert "{" not in str(e.value) and SECRET not in str(e.value), "in words, not Google's raw answer"
    return e.value


# 1. The key and the sign-in
def test_key_and_sign_in(google, home):
    assert gdrive.status()["client"] is False and gdrive.status()["signed_in"] is False
    fails("setup", gdrive.sign_in, open_browser=google.browser)
    st = gdrive.set_client(json.dumps(CLIENT))
    assert st["client"] and not st["signed_in"]
    assert st["drive_page"].endswith("/apis/library/drive.googleapis.com?project=made-up-project"), "Google's page for this key's own project"
    st = gdrive.sign_in(timeout=20, open_browser=google.browser)
    assert st["signed_in"] and st["email"] == "someone@example.org" and st["until"] is None
    assert SECRET not in json.dumps(st), "what the editor is told holds nothing secret"
    # (on a computer with no credential store: files only the person can read)
    kept = sorted(p.name for p in home.iterdir())
    assert kept == ["prose-google-key.secret", "prose-google-sign-in.secret"]
    for name in kept:
        assert os.name == "nt" or (home / name).stat().st_mode & 0o777 == 0o600
    assert "made-up-pass" not in (home / kept[1]).read_text(encoding="utf-8"), "the hour-long pass isn't written down"
    st = gdrive.sign_out()
    assert st["client"] and not st["signed_in"] and st["email"] is None
    assert gdrive.forget_client()["client"] is False and list(home.iterdir()) == []


@pytest.mark.parametrize("text, says", [
    ("not json", "isn't the key file"), ('{"installed": {"client_id": "x"}}', "no client ID and secret"), ("[1]", "no client ID and secret"),
    ('{"web": {"client_id": "x", "client_secret": "y"}}', "Desktop app"), ('{"type": "service_account", "client_id": "x"}', "service account")])
def test_a_wrong_key_file_says_what_to_do(home, text, says):
    assert says in str(fails("", gdrive.set_client, text))
    assert not gdrive.status()["client"]


def test_the_key_file_given_by_its_path_and_another_key_ends_the_sign_in(signed_in, tmp_path):
    path = tmp_path / "client_secret_made_up.json"
    path.write_text(json.dumps(CLIENT), encoding="utf-8")
    assert gdrive.set_client(str(path))["signed_in"], "the same key again: still signed in"
    other = {"installed": {**CLIENT["installed"], "client_id": "another-made-up-client.example"}}
    assert gdrive.set_client(json.dumps(other))["signed_in"] is False


def test_a_key_kept_as_files_by_an_earlier_prose_moves(google, home):
    old = home / "google"
    old.mkdir(parents=True)
    (old / "client.json").write_text(json.dumps(CLIENT), encoding="utf-8")
    (old / "token.json").write_text(json.dumps({"refresh_token": "made-up-refresh-0", "access_token": "made-up-old", "email": "someone@example.org"}), encoding="utf-8")
    st = gdrive.status()
    assert st["client"] and st["signed_in"] and st["email"] == "someone@example.org"
    assert list(old.iterdir()) == [], "no copy left in plain files"


def test_the_system_credential_store_is_used(monkeypatch):
    """The Mac's Keychain and Windows' Credential Manager, but never from a settings folder of its own."""
    monkeypatch.delenv("PROSE_KEYSTORE", raising=False)
    monkeypatch.delenv("PROSE_HOME", raising=False)
    here = {"darwin": "keychain", "win32": "windows"}.get(sys.platform, "file")
    from prose import updates
    monkeypatch.setattr(updates, "_settings_dir", lambda: os.devnull)
    monkeypatch.setattr(os, "makedirs", lambda *a, **k: None)
    assert gdrive._store(gdrive.KEY).backend == here
    monkeypatch.setenv("PROSE_HOME", "somewhere")
    assert gdrive._store(gdrive.KEY).backend == "file"


def test_sign_in_that_goes_wrong(google, home):
    gdrive.set_client(json.dumps(CLIENT))

    def answers(**params):
        def browser(url):
            q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
            import threading
            to = f"{q['redirect_uri'][0]}/?" + urllib.parse.urlencode({"state": q["state"][0], **params})
            threading.Thread(target=lambda: urllib.request.urlopen(to, timeout=10).read(), daemon=True).start()
        return browser
    assert "Cancel was chosen" in str(fails("", gdrive.sign_in, open_browser=answers(error="access_denied")))
    fails("policy", gdrive.sign_in, open_browser=answers(error="admin_policy_enforced"))
    # (Google stops on its own page and nothing comes back: said when prose gives up waiting)
    said = str(fails("", gdrive.sign_in, timeout=0.2, open_browser=lambda url: True))
    assert "admin_policy_enforced" in said and "client_user_mismatch" in said
    google.trouble["untick"] = True
    assert "tick the box" in str(fails("", gdrive.sign_in, open_browser=google.browser))
    assert not gdrive.status()["signed_in"]
    # (another program's request to the port isn't taken for Google's)
    google.trouble.clear()

    def stranger_first(url):
        port = urllib.parse.urlparse(urllib.parse.parse_qs(urllib.parse.urlparse(url).query)["redirect_uri"][0]).port
        import threading

        def go():
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/?code=evil&state=guess", timeout=10)
            except urllib.error.HTTPError as exc:
                assert exc.code == 404
            google.browser(url)
        threading.Thread(target=go, daemon=True).start()
    assert gdrive.sign_in(timeout=20, open_browser=stranger_first)["signed_in"]


def test_cancel_while_the_browser_waits(google, home):
    gdrive.set_client(json.dumps(CLIENT))
    p = exporting.Progress()
    t = time.monotonic()
    with pytest.raises(exporting.Cancelled):
        gdrive.sign_in(open_browser=lambda url: p.cancel(), progress=p)
    assert time.monotonic() - t < 5


def test_a_sign_in_that_runs_out_says_when(google, home):
    """A key left in Google's "Testing": its sign-in ends after 7 days, and Google says so as it signs in."""
    google.token_extra = {"refresh_token_expires_in": 604799}
    gdrive.set_client(json.dumps(CLIENT))
    st = gdrive.sign_in(timeout=20, open_browser=google.browser)
    assert 6.9 < (st["until"] - time.time()) / 86400 < 7.1


def test_an_ended_sign_in_asks_for_another(signed_in, tmp_path):
    g = signed_in
    gdrive._pass.clear()   # (an hour later)
    g.trouble["revoked"] = True
    e = fails("signin", gdrive.upload_docx, word_file(tmp_path, 1000), "Leaves")
    assert "Sign in again" in str(e)
    st = gdrive.status()
    assert st["client"] and not st["signed_in"] and st["ended"] and st["email"] == "someone@example.org"
    fails("signin", gdrive.look, "FILE1")
    st = gdrive.sign_in(timeout=20, open_browser=g.browser)
    assert st["signed_in"] and not st["ended"]
    assert gdrive.upload_docx(word_file(tmp_path, 1000), "Leaves")["id"]


def test_a_pass_that_ran_out_early_is_renewed(signed_in, tmp_path):
    signed_in.trouble["stale"] = 1
    assert gdrive.upload_docx(word_file(tmp_path, 1000), "Leaves")["id"] == "FILE1"
    assert [s[1] for s in signed_in.seen].count("/token") == 1


# 2. Sending
@pytest.mark.parametrize("size", [1000, 8 * MB, 8 * MB + 1, 23 * MB])
def test_send_any_size_in_pieces(signed_in, tmp_path, size):
    path = word_file(tmp_path, size)
    heard = []
    p = exporting.Progress(on_change=lambda f, step: heard.append((f, step)))
    p.begin("Sending it to Google", 0.0, 1.0)
    sent = gdrive.upload_docx(path, "Leaves of birch", progress=p)
    assert sent["id"] == "FILE1" and sent["name"] == "Leaves of birch" and sent["link"].endswith("/FILE1/edit") and sent["modified"]
    with open(path, "rb") as fh:
        assert signed_in.files["FILE1"]["data"] == fh.read(), "whole, in order"
    pieces = [s for s in signed_in.seen if s[0] == "PUT"]
    assert len(pieces) == -(-size // gdrive.CHUNK) and gdrive.CHUNK % (256 * 1024) == 0
    fs = [f for f, _ in heard]
    assert fs == sorted(fs) and heard[-1] == (1.0, "Google is making the Google Doc")
    assert size < MB or len({round(f, 1) for f in fs}) > 5, "it says how far it is as it goes"


def test_one_request_is_not_enough_past_5_mb(signed_in, tmp_path):
    """The way prose sent before: the stand-in refuses it as Google documents it."""
    got = gdrive._open("POST", gdrive.API + "/upload/drive/v3/files?uploadType=multipart", gdrive._token(), b"x" * (5 * MB + 1), {"Content-Type": "multipart/related"})
    with got:
        assert got.status == 413


@pytest.mark.parametrize("trouble", [{"drop": 1}, {"drop": 3}, {"busy": 2}, {"rate": 2}, {"lost_session": 1}, {"lost_answer": 1}, {"drop": 1, "lost_answer": 1}])
def test_dropped_connections_and_a_busy_google(signed_in, tmp_path, trouble):
    g = signed_in
    g.trouble.update(trouble)
    path = word_file(tmp_path, 20 * MB)
    assert gdrive.upload_docx(path, "Leaves")["id"] == "FILE1"
    with open(path, "rb") as fh:
        assert g.files["FILE1"]["data"] == fh.read()
    assert list(g.files) == ["FILE1"], "one Google Doc, not two"
    if "drop" in trouble:
        ranges = [s[3].decode() for s in g.seen if s[0] == "PUT"]
        assert f"bytes */{20 * MB}" in ranges and not any(r.startswith("bytes 0-") for r in ranges[1:]), "gone on with, not begun again"


def test_google_unreachable(signed_in, tmp_path, monkeypatch):
    path = word_file(tmp_path, 1000)
    signed_in.trouble["drop"] = True
    fails("offline", gdrive.upload_docx, path, "Leaves")
    signed_in.stop()
    assert "internet connection" in str(fails("offline", gdrive.upload_docx, path, "Leaves"))


def test_cancel_part_way(signed_in, tmp_path):
    p = exporting.Progress(on_change=lambda f, step: p.cancel() if f > 0.5 else None)
    p.begin("Sending it to Google", 0.0, 1.0)
    with pytest.raises(exporting.Cancelled):
        gdrive.upload_docx(word_file(tmp_path, 20 * MB), "Leaves", progress=p)
    assert signed_in.files == {}, "no Google Doc made"


def test_cancel_as_google_finishes_puts_it_in_the_bin(signed_in, tmp_path):
    p = exporting.Progress(on_change=lambda f, step: p.cancel() if step.startswith("Google is making") else None)
    p.begin("Sending it to Google", 0.0, 1.0)
    with pytest.raises(exporting.Cancelled):
        gdrive.upload_docx(word_file(tmp_path, 1000), "Leaves", progress=p)
    assert signed_in.files["FILE1"]["trashed"]


@pytest.mark.parametrize("trouble, kind, says", [
    ("api_off", "api_off", "click Enable"), ("policy", "policy", "Copy for Google Docs"), ("full", "storage", "is full"),
    ("busy", "busy", "few minutes"), ("too_large", "too_big_in", "50 MB")])
def test_what_google_refuses_in_plain_words(signed_in, tmp_path, trouble, kind, says):
    signed_in.trouble[trouble] = True
    e = fails(kind, gdrive.upload_docx, word_file(tmp_path, 1000), "Leaves")
    assert says in str(e)
    assert kind != "api_off" or e.link == gdrive.drive_page()


def test_too_big_for_a_google_doc_is_said_before_sending(signed_in, tmp_path, monkeypatch):
    monkeypatch.setattr(gdrive, "IMPORT_LIMIT", 1000)
    fails("too_big_in", gdrive.upload_docx, word_file(tmp_path, 1001), "Leaves")
    assert signed_in.seen == [], "nothing asked of Google"


def test_newer_style_errors():
    """Google's other shape of error (the Docs API's, and Cloud's)."""
    said = {"error": {"code": 403, "status": "PERMISSION_DENIED", "message": "Google Drive API has not been used in project 1",
                      "details": [{"@type": "type.googleapis.com/google.rpc.ErrorInfo", "reason": "SERVICE_DISABLED"}]}}
    assert gdrive._refusal(403, said).kind == "api_off"
    assert gdrive._refusal(400, {}).kind == "" and gdrive._refusal(502, {}).kind == "busy"


def test_the_sign_in_goes_to_google_only():
    for url in ("https://www.googleapis.com/x", "https://docs.google.com/feeds/x", "https://doc-1.googleusercontent.com/x"):
        assert gdrive.google_address(url)
    for url in ("http://www.googleapis.com/x", "https://googleapis.com.example.org/x", "https://notgoogle.com/x", "file:///etc/hosts", ""):
        assert not gdrive.google_address(url)
        with pytest.raises(gdrive.GoogleError):
            gdrive._open("GET", url, "made-up")


# 3. Replacing the text of one sent before
def test_replace_the_text_of_one_sent_before(signed_in, tmp_path):
    g = signed_in
    first = gdrive.upload_docx(word_file(tmp_path, 1000), "Leaves")
    g.files["FILE1"]["name"] = "Leaves (Ana's name for it)"
    look = gdrive.look("FILE1")
    assert look == {"name": "Leaves (Ana's name for it)", "modified": first["modified"], "by": None, "trashed": False, "can_change": True, "comments": 0}
    g.edit("FILE1", by="Ana", comments=103)
    look = gdrive.look("FILE1")
    assert look["by"] == "Ana" and look["comments"] == 103 and look["modified"] > first["modified"]
    g.trouble["no_comments"] = True
    assert gdrive.look("FILE1")["comments"] is None
    path = word_file(tmp_path, 9 * MB, "b.docx")
    again = gdrive.upload_docx(path, "Leaves", update="FILE1")
    assert again["id"] == "FILE1" and again["link"] == first["link"] and list(g.files) == ["FILE1"]
    assert again["name"] == "Leaves (Ana's name for it)", "their name for it kept"
    assert len(g.files["FILE1"]["data"]) == 9 * MB
    fails("gone", gdrive.upload_docx, path, "Leaves", update="ELSEWHERE")
    fails("gone", gdrive.look, "ELSEWHERE")


# 4. Bringing back
def test_bring_back(signed_in, tmp_path):
    g, out = signed_in, str(tmp_path / "back.docx")
    path = word_file(tmp_path, 3 * MB)
    gdrive.upload_docx(path, "Leaves")
    g.edit("FILE1", b"PK their words", by="Ana")
    got = gdrive.fetch_docx("FILE1", out)
    assert got == {"path": out, "modified": g.files["FILE1"]["modified"], "by": "Ana", "name": "Leaves"}
    with open(out, "rb") as fh:
        assert fh.read() == b"PK their words"
    assert not any("/download" in s[1] for s in g.seen)
    fails("gone", gdrive.fetch_docx, "ELSEWHERE", out)
    # (a page saying something, not a Word file: what was there stays)
    g.files["FILE1"]["data"] = b"<html>Sorry</html>"
    fails("busy", gdrive.fetch_docx, "FILE1", out)
    with open(out, "rb") as fh:
        assert fh.read() == b"PK their words"
    assert not os.path.exists(out + ".part")


def test_bring_back_past_10_mb(signed_in, tmp_path):
    """files.export's limit: the longer way (a job at Google, asked after, then a link that sends on)."""
    g, out = signed_in, str(tmp_path / "back.docx")
    path = word_file(tmp_path, 12 * MB)
    gdrive.upload_docx(path, "Leaves")
    p = exporting.Progress()
    assert gdrive.fetch_docx("FILE1", out, progress=p)["path"] == out
    with open(out, "rb") as fh, open(path, "rb") as fh2:
        assert fh.read() == fh2.read()
    assert [s[1].split("?")[0] for s in g.seen][-5:] == ["/drive/v3/files/FILE1/download", "/drive/v3/operations/job1", "/drive/v3/operations/job1", "/made/FILE1", "/made/FILE1/there"]


def test_too_big_to_bring_back_any_way_gives_the_browsers(signed_in, tmp_path):
    g, out = signed_in, str(tmp_path / "back.docx")
    gdrive.upload_docx(word_file(tmp_path, 12 * MB), "Leaves")
    g.trouble["no_long"] = True
    e = fails("too_big_out", gdrive.fetch_docx, "FILE1", out)
    assert "10 MB" in str(e) and e.link.startswith("https://docs.google.com/feeds/download/documents/export/") and e.told()["problem"] == "too_big_out"
    assert not os.path.exists(out)


# 5. What the editor calls
@pytest.fixture()
def api(signed_in, monkeypatch, tmp_path):
    from prose.app import api as api_module
    a = api_module.Api()
    monkeypatch.setattr(gdrive.webbrowser, "open", signed_in.browser)
    return a


def finished(api, job, wait=60):
    end = time.monotonic() + wait
    while time.monotonic() < end:
        st = api.export_status(job["job"])
        if st["done"]:
            return st
        time.sleep(0.02)
    raise AssertionError("not finished")


PANDOC = {"pandoc-api-version": [1, 23, 1], "meta": {}, "blocks": [{"t": "Para", "c": [{"t": "Str", "c": "Leaves."}]}]}


def test_the_editors_jobs(api, signed_in):
    g, doc = signed_in, api.new_document()["docId"]
    send = lambda update=None: finished(api, api.google_send_start(doc, PANDOC, {"journal": "nature"}, [], "Leaves", "d/v", update))   # noqa: E731
    st = send()
    assert st["result"]["id"] == "FILE1" and exporting.word_stamp_of(os.path.join(api.workspace(doc).dir, "for-google.docx")) == "d/v"
    assert send("FILE1")["result"]["id"] == "FILE1" and list(g.files) == ["FILE1"]
    got = finished(api, api.google_fetch_start(doc, "FILE1"))["result"]
    assert exporting.word_stamp_of(got["path"]) == "d/v"
    assert api.google_look("FILE1")["comments"] == 0 and api.google_look("NONE")["problem"] == "gone"
    # Google's no comes as a result with its kind; the editor offers to sign in, and it goes on
    gdrive._pass.clear()
    g.trouble["revoked"] = True
    st = send()
    assert st["error"] is None and st["result"]["problem"] == "signin"
    assert api.google_status()["ended"]
    assert finished(api, api.google_sign_in_start())["result"]["signed_in"]
    assert send()["result"]["id"] == "FILE2"
    assert not api.google_forget_client()["client"]


def test_nothing_secret_is_logged_or_kept_with_a_document(api, signed_in, home, capfd, windows_locks):
    """The key, the sign-in and the upload's address: not in the log (stderr), not in any file but the
    credential store's, whatever goes wrong."""
    doc = api.new_document()["docId"]
    signed_in.trouble["full"] = True
    finished(api, api.google_send_start(doc, PANDOC, {"journal": "nature"}, [], "Leaves", None, None))
    signed_in.trouble.clear()
    finished(api, api.google_send_start(doc, PANDOC, {"journal": "nature"}, [], "Leaves", None, None))
    out = "".join(capfd.readouterr())
    secrets = (SECRET, "made-up-refresh", "made-up-pass", "upload_id")
    assert not any(s in out for s in secrets)
    for folder in (home, api.workspace(doc).dir):
        for where, _dirs, files in os.walk(folder):
            for name in files:
                if name.endswith(".secret"):
                    continue
                if name == "owner.lock":   # (held while the document is open: Windows lets nobody read it, but says its size)
                    assert os.path.getsize(os.path.join(where, name)) == 0, "a lock file holds nothing"
                    continue
                with open(os.path.join(where, name), "rb") as fh:
                    data = fh.read()
                assert not any(s.encode() in data for s in secrets), name


def test_no_google_key_in_the_repository():
    """Google's keys and sign-ins, by shape: none in the tree (a person's key is theirs, given to prose)."""
    import re
    shape = re.compile(rb"GOCSPX-[\w-]{10,}|\bya29\.[\w-]{20,}|\b1//0[\w-]{30,}|\b\d{6,}-[a-z0-9]{20,}\.apps\.googleusercontent\.com")
    try:
        names = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True).stdout.decode().split("\0")
    except (OSError, subprocess.CalledProcessError):
        pytest.skip("not a git checkout")
    for name in filter(None, names):
        path = os.path.join(ROOT, name)
        if os.path.isfile(path):
            with open(path, "rb") as fh:
                assert not shape.search(fh.read()), name


def test_the_stand_in_keeps_words_types():
    assert DOCX == gdrive.DOCX
