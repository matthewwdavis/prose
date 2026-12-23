"""The relay for writing together (relay/relay.py, docs/live-protocol.md), as something hostile or broken would meet it: raw
connections, wrong tokens, the limits, forgetting, and stopping. What two copies of prose do through it is in
editor/tests/livetransport.test.mjs. Each relay here is a process of its own, on a port that was free."""
import base64
import hashlib
import importlib.util
import json
import os
import socket
import sqlite3
import struct
import subprocess
import sys
import threading
import time

import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RELAY = os.path.join(ROOT, "relay", "relay.py")
WAIT = 60   # s, for a slow machine: only reached when what's waited for never comes


class Relay:
    """read=False: its log isn't read after the first line, as when whatever reads it is stuck."""

    def __init__(self, folder, *more, env=None, read=True):
        self.folder, self.lines, self.errors = str(folder), [], []
        self.p = subprocess.Popen([sys.executable, RELAY, "--port", "0", "--data", self.folder, "--with-parent", *more],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env={**os.environ, **(env or {})})
        first = self.p.stdout.readline()
        assert first, self.p.stderr.read()
        self.port = json.loads(first)["port"]
        self.readers = [threading.Thread(target=self._read, args=(self.p.stderr, self.errors), daemon=True)]
        if read:
            self.readers.append(threading.Thread(target=self._read, args=(self.p.stdout, self.lines), daemon=True))
        for t in self.readers:
            t.start()

    @staticmethod
    def _read(pipe, into):
        for text in pipe:
            into.append(text)

    def stop(self):
        """Its log and what it said on standard error."""
        if not self.p.stdin.closed:
            self.p.stdin.close()
            assert self.p.wait(WAIT) == 0, self.state()
            for t in self.readers:
                t.join(WAIT)
            self.lines.extend(self.p.stdout if len(self.readers) == 1 else [])
            self.p.stdout.close()
            self.p.stderr.close()
        return [json.loads(line) for line in self.lines], "".join(self.errors)

    def state(self):
        """For a failure's message: is it running, and what did it say last?"""
        code = self.p.poll()
        return (f"the relay {'is running' if code is None else f'ended with {code}'}; the end of its log ({len(self.lines)} lines):\n"
                + "".join(self.lines[-12:]) + "standard error:\n" + "".join(self.errors[-30:]))


@pytest.fixture
def relays(tmp_path):
    made = []

    def make(*more, folder="data", **how):
        made.append(Relay(tmp_path / folder, *more, **how))
        return made[-1]
    yield make
    for r in made:
        log, err = r.stop()
        assert not err and not [e for e in log if e["event"] in ("error", "disk")], r.state()


class Line:
    """A WebSocket made by hand, so that it can also be made wrongly."""

    def __init__(self, relay, path="/v1/" + "ab" * 16, headers=None):
        self.relay = relay
        self.s = socket.create_connection(("127.0.0.1", relay.port), timeout=WAIT)
        self.f = self.s.makefile("rb")
        h = {"Host": "relay", "Upgrade": "websocket", "Connection": "keep-alive, Upgrade", "Sec-WebSocket-Version": "13",
             "Sec-WebSocket-Key": base64.b64encode(b"0123456789abcdef").decode(), **(headers or {})}
        self.s.sendall((f"GET {path} HTTP/1.1\r\n" + "".join(f"{k}: {v}\r\n" for k, v in h.items() if v is not None) + "\r\n").encode())
        try:
            first = self.f.readline()
        except TimeoutError:
            pytest.fail(f"no answer to the handshake in {WAIT} s; {relay.state()}")
        assert first, f"hung up before answering the handshake; {relay.state()}"
        self.status = int(first.split()[1])
        self.headers = {}
        while (line := self.f.readline().strip()):
            k, _, v = line.decode().partition(": ")
            self.headers[k.lower()] = v

    def send(self, data, op=None, fin=True, mask=True, rsv=0):
        op = op if op is not None else 1 if isinstance(data, str) else 2
        data = data.encode() if isinstance(data, str) else data
        n = len(data)
        size = bytes([n | mask << 7]) if n < 126 else bytes([126 | mask << 7]) + struct.pack("!H", n) if n < 65536 else bytes([127 | mask << 7]) + struct.pack("!Q", n)
        key = b"\x01\x02\x03\x04" if mask else b""
        body = bytes(b ^ key[i % 4] for i, b in enumerate(data)) if mask else data
        self.s.sendall(bytes([fin << 7 | rsv << 4 | op]) + size + key + body)

    def say(self, **m):
        self.send(json.dumps(m))

    def get(self):
        """The next message: a dict, bytes, or ("closed", code); code None: hung up with no goodbye. No answer at
        all is neither, and fails here."""
        while True:
            try:
                a, b = self.f.read(1), self.f.read(1)
                if not a or not b:
                    return ("closed", None)
                n = b[0]
                n = struct.unpack("!H", self.f.read(2))[0] if n == 126 else struct.unpack("!Q", self.f.read(8))[0] if n == 127 else n
                data = self.f.read(n)
            except TimeoutError:
                pytest.fail(f"no answer in {WAIT} s, and not hung up; {self.relay.state()}")
            except OSError:   # (reset)
                return ("closed", None)
            op = a[0] & 15
            if op == 9:
                self.send(data, op=10)
            elif op == 8:
                return ("closed", struct.unpack("!H", data[:2])[0] if data else None)
            elif op != 10:
                return json.loads(data) if op == 1 else data

    def join(self, sender="11" * 16, auth="A" * 43, create=True, **more):
        self.say(t="hello", versions=[1], auth=auth, sender=sender, create=create, **more)
        return self.get()

    def close(self):
        self.f.close()
        self.s.close()


def frame(n, sender="11" * 16, size=306, kind=1, fill=b"x"):
    return bytes([1, kind]) + struct.pack("!Q", n) + bytes.fromhex(sender) + struct.pack("!Q", 1) + fill * (size - 34)


@pytest.fixture
def line(relays):
    made = []

    def make(relay, *a, **k):
        made.append(Line(relay, *a, **k))
        return made[-1]
    yield make
    for x in made:
        x.close()


def test_the_health_page_and_what_is_not_for_prose(relays, line):
    r = relays()
    x = line(r, "/health")
    assert x.status == 200
    assert json.loads(x.f.read()) == {"ok": True, "service": "prose-relay", "versions": [1], "code": False}
    assert line(r, "/").status == 404
    assert line(r, "/v1/short").status == 404
    assert line(r, "/v1/" + "AB" * 16).status == 404
    for wrong in ({"Upgrade": None}, {"Sec-WebSocket-Version": "8"}, {"Sec-WebSocket-Key": "abc"}, {"Connection": "close"}):
        assert line(r, headers=wrong).status == 426, wrong


def test_the_handshake_answers_with_the_standards_own_example(relays, line):
    x = line(relays(), headers={"Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ=="})   # (RFC 6455, section 1.3)
    assert x.status == 101 and x.headers["sec-websocket-accept"] == "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="


def test_messages_that_break_the_rules_end_the_connection_and_only_that(relays, line):
    r = relays()
    good = line(r)
    assert good.join()["t"] == "welcome"

    def wrong(what, code, joined=True, path="/v1/" + "cd" * 16):
        x = line(r, path)
        if joined:
            assert x.join()["t"] == "welcome"
        what(x)
        got = [x.get()]
        while not isinstance(got[-1], tuple):
            got.append(x.get())
        x.close()
        assert got[-1][1] in (code, None), f"{got}; {r.state()}"
        return got[0]
    wrong(lambda x: x.send("{}", mask=False), 1002)
    wrong(lambda x: x.send("{}", rsv=4), 1002)
    wrong(lambda x: x.send("{}", op=3), 1002)
    wrong(lambda x: x.send("x" * 126, op=9), 1002)
    wrong(lambda x: x.send("x", op=9, fin=False), 1002)
    wrong(lambda x: x.send("x", op=0), 1002)
    wrong(lambda x: (x.send("x", fin=False), x.send("y")), 1002)
    wrong(lambda x: x.send(b"\xff\xfe", op=1), 1007)
    wrong(lambda x: x.s.sendall(b"\x82\xff" + struct.pack("!Q", 2 ** 62) + b"abcd"), 1009)
    wrong(lambda x: x.send("", op=8), 1000)
    for text in ("", "[]", "{", "null", '{"t": 1}', '{"t": "nothing"}', '{"t": "since"}', '{"t": "since", "n": -1, "q": 1}', "[" * 4000,
                 '{"t": "since", "n": 1e400, "q": 1}', '{"t": "since", "n": true, "q": 1}', "x" * 5000):
        assert wrong(lambda x: x.send(text), 4400) == {"t": "error", "code": "bad"}, f"{text[:60]}; {r.state()}"
    for f in (b"", b"\x01", frame(1, size=305), frame(1, sender="22" * 16), frame(0), frame(1, kind=3), b"\x02" + frame(1)[1:],
              frame(0, kind=2, size=17000)):
        assert wrong(lambda x: x.send(f), 4400) == {"t": "error", "code": "bad"}, f"{f[:40]}; {r.state()}"
    for hello in ({}, {"t": "since", "n": 0, "q": 1}, {"t": "hello"}, {"t": "hello", "versions": [1], "auth": "é" * 43, "sender": "11" * 16},
                  {"t": "hello", "versions": 1, "auth": "A" * 43, "sender": "11" * 16}, {"t": "hello", "versions": [1], "auth": "A" * 43, "sender": "11"}):
        assert wrong(lambda x: x.say(**hello), 4400, joined=False)["code"] == "bad", hello
    assert wrong(lambda x: x.say(t="hello", versions=[2, 3], auth="A" * 43, sender="11" * 16), 4406, joined=False)["code"] == "version"
    good.say(t="ping")
    assert good.get() == {"t": "pong"}


def test_a_message_in_parts_and_bytes_that_mean_nothing(relays, line):
    r = relays()
    x = line(r)
    x.join()
    x.send('{"t":', fin=False)
    x.send("", op=9)
    x.send(' "ping"', op=0, fin=False)
    x.send("}", op=0)
    assert x.get() == {"t": "pong"}
    noise = hashlib.sha256(b"noise").digest()
    for i in range(60):   # (the same each time)
        noise = hashlib.sha256(noise).digest()
        y = line(r, f"/v1/{i:032x}")
        try:
            y.s.sendall(noise * (1 + i % 7))
        except OSError:
            pass
        y.close()
    x.say(t="ping")
    assert x.get() == {"t": "pong"}


def test_a_log_nobody_reads_holds_nobody_up(relays, line):
    r = relays(read=False)
    x = line(r)
    x.join()
    times = 700   # (two lines each, some 130 KB: more than the pipe to a reader that has stopped holds anywhere)
    for i in range(times):
        y = line(r)
        assert y.join(sender="22" * 16)["t"] == "welcome", i
        y.send("", op=8)
        assert y.get() == ("closed", 1000), i
        y.close()
    x.say(t="ping")
    assert x.get() == {"t": "pong"}
    # (asked to stop, it doesn't wait for the reader for ever either: stop() reads only what's left once it has ended)
    log, _ = r.stop()
    assert log and len(log) < 2 * times


def test_a_log_whose_reader_has_gone_is_done_without(relays, line):
    r = relays(read=False)
    r.p.stdout.close()
    for _ in range(3):
        x = line(r)
        assert x.join()["t"] == "welcome"
        x.close()
    x = line(r)
    x.join()
    x.say(t="ping")
    assert x.get() == {"t": "pong"}
    x.close()
    r.p.stdin.close()
    assert r.p.wait(WAIT) == 0


def left_out(got):
    """The lines of a log (numbered "n") that came, the sum of those it says it left out, and where what it
    says isn't what is missing: between two that came, as many are missing as it says there."""
    kept, said, wrong, since = [], 0, [], 0
    for e in got:
        if e["event"] == "log-lines-lost":
            since += e["lines"]
        elif e["event"] == "a line":
            missing = e["n"] - (kept[-1] + 1 if kept else 0)
            if missing != since:
                wrong.append(f"{missing} missing before line {e['n']}, {since} said")
            kept.append(e["n"])
            said, since = said + since, 0
    return kept, said + since, wrong


@pytest.mark.parametrize("last", [True, False], ids=["another line after", "stopped at once"])
def test_the_log_says_how_many_lines_it_left_out(last):
    # (which lines are left out, and in how many goes, is up to the system: how much its pipes hold, and when the
    # writing thread has its turn. That each is either there or counted, in its place, isn't)
    spec = importlib.util.spec_from_file_location("relay_itself", RELAY)
    relay = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(relay)
    out, into = os.pipe()
    log = relay.Lines(into, most=5)
    text, data, times = "x" * 1000, [], 250
    for part in range(2):   # (250 KB each time, into a pipe that nobody reads just then)
        for i in range(times):
            log.add(json.dumps({"event": "a line", "n": part * times + i, "text": text}))
        if part == 0:
            while log.lines.qsize():   # (read until there's room again)
                data.append(os.read(out, 65536))

    def rest():
        while more := os.read(out, 65536):
            data.append(more)
    reader = threading.Thread(target=rest, daemon=True)
    if last:
        reader.start()
        end = time.monotonic() + WAIT
        while log.lines.qsize():
            assert time.monotonic() < end, "the log isn't written though it's read"
            time.sleep(0.01)
        log.add(json.dumps({"event": "the last"}))
        log.finish(WAIT)
    else:
        stop = threading.Thread(target=log.finish, args=(WAIT,), daemon=True)   # (the lines left out last are still told)
        stop.start()
        reader.start()
        stop.join(2 * WAIT)
        assert not stop.is_alive()
    os.close(into)
    reader.join(WAIT)
    assert not reader.is_alive()
    os.close(out)
    got = [json.loads(line) for line in b"".join(data).splitlines()]
    kept, said, wrong = left_out(got)
    seen = [(e["event"], e.get("n", e.get("lines"))) for e in got]
    assert not wrong, (wrong, seen)
    assert said > 0 and len(kept) + said == 2 * times, seen
    assert [e["event"] for e in got].count("the last") == last and (not last or got[-1]["event"] == "the last"), seen


def test_the_order_is_the_first_to_arrive_and_the_other_has_the_next_number(relays, line):
    r = relays("--turn", "30")
    a, b = line(r), line(r)
    assert a.join() == {"t": "welcome", "version": 1, "last": 0, "limits": {"message": 1048576, "presence": 16384, "members": 2}}
    b.join(sender="22" * 16)
    for x in (a, b):
        x.say(t="since", n=0, q=7)
        assert x.get() == {"t": "upto", "n": 0, "last": 0, "q": 7}
    one, two = frame(1), frame(1, sender="22" * 16)
    a.send(one)
    assert a.get() == {"t": "ok", "n": 1}
    assert b.get() == one
    b.send(two)
    assert b.get() == {"t": "refused", "n": 1, "last": 1}
    a.send(frame(2))
    assert a.get() == {"t": "refused", "n": 2, "last": 1, "why": "turn"}
    b.send(frame(2, sender="22" * 16))
    assert b.get() == {"t": "ok", "n": 2}
    a.get()
    a.send(one)   # (again, as after a broken connection)
    assert a.get() == {"t": "ok", "n": 1}
    a.send(frame(9))
    assert a.get() == {"t": "refused", "n": 9, "last": 2}


def test_a_long_log_comes_in_pages(relays, line):
    r = relays()
    a = line(r)
    a.join()
    for n in range(1, 6):
        a.send(frame(n, size=1000000))
        assert a.get() == {"t": "ok", "n": n}
    b = line(r)
    b.join(sender="22" * 16)
    got, n = [], 0
    while n < 5:
        b.say(t="since", n=n, q=n)
        while isinstance(m := b.get(), bytes):
            got.append(struct.unpack("!Q", m[2:10])[0])
        assert m["last"] == 5 and m["q"] == n and m["n"] > n
        n = m["n"]
    assert got == [1, 2, 3, 4, 5]


def test_who_gets_in(relays, line):
    r = relays("--code", "hazelnut")
    assert line(r).join(create=False)["code"] == "no-session"
    assert line(r).join()["code"] == "code"
    assert line(r).join(code="hazel")["code"] == "code"
    a = line(r)
    assert a.join(code="hazelnut")["t"] == "welcome"
    assert line(r).join(auth="B" * 43)["code"] == "no-session"
    assert line(r).join(sender="22" * 16, create=False)["t"] == "welcome"   # (joining needs no code)
    assert line(r).join(sender="33" * 16, create=False)["code"] == "full"
    again = line(r)
    assert again.join(create=False)["t"] == "welcome"   # (the same prose, its old connection still open)
    assert a.get() == {"t": "error", "code": "replaced"}


def test_the_limits(relays, line):
    r = relays("--rate", "1", "--burst", "20", "--log-messages", "2", "--new-sessions", "3", "--per-address", "4", "--sessions", "2")
    a = line(r)
    a.join()
    for n in (1, 2):
        a.send(frame(n))
        assert a.get() == {"t": "ok", "n": n}
    a.send(frame(3))
    assert a.get() == {"t": "refused", "n": 3, "last": 2, "why": "full"}
    for _ in range(30):
        a.say(t="ping")
    got = a.get()
    while got == {"t": "pong"}:
        got = a.get()
    assert got == {"t": "error", "code": "slow"}
    a.close()
    b = line(r, "/v1/" + "01" * 16)
    assert b.join()["t"] == "welcome"
    assert line(r, "/v1/" + "02" * 16).join()["code"] == "busy"     # (two are kept already)
    held = [line(r) for _ in range(6)]
    assert 429 in [x.status for x in held]


def test_a_session_is_forgotten_after_its_time_and_not_before(relays, line):
    r = relays("--keep", "0.5", "--ping", "0.2")
    a = line(r)
    a.join()
    a.send(frame(1, fill=b"\xa7"))
    a.get()
    end = time.monotonic() + 1.5
    while time.monotonic() < end:   # (someone's in it: it stays, past its time)
        a.say(t="ping")
        assert a.get() == {"t": "pong"}
        time.sleep(0.05)
    a.close()
    end = time.monotonic() + WAIT
    while True:
        x = line(r)
        got = x.join(create=False)
        if got.get("code") == "no-session":
            break
        assert got["last"] == 1 and time.monotonic() < end
        x.close()
        time.sleep(1)
    log, _ = r.stop()
    assert "forgotten" in [e["event"] for e in log]
    with open(os.path.join(r.folder, "relay.sqlite3"), "rb") as fh:
        assert b"\xa7" * 50 not in fh.read()


def test_a_silent_connection_is_let_go(relays, line):
    r = relays("--ping", "0.2")
    a = line(r)
    a.join()
    a.s.settimeout(WAIT)
    seen = b""
    while (d := a.s.recv(100)):   # (never answers a ping)
        seen += d
    assert b"\x89\x00" in seen


def test_one_relay_at_a_time_on_a_folder(relays):
    r = relays()
    second = subprocess.run([sys.executable, RELAY, "--port", "0", "--data", r.folder], capture_output=True, text=True, timeout=WAIT, stdin=subprocess.DEVNULL)
    assert second.returncode and "locked" in second.stderr


def test_its_settings_from_the_environment(relays, line):
    r = relays(env={"RELAY_CODE": "hazelnut", "RELAY_MEMBERS": "1", "RELAY_BEHIND_PROXY": "1", "RELAY_PER_ADDRESS": "1"})
    a = line(r, headers={"X-Forwarded-For": "10.0.0.9, 192.0.2.1"})
    assert a.join(code="hazelnut")["limits"]["members"] == 1
    assert line(r, headers={"X-Forwarded-For": "192.0.2.1"}).status == 429       # (the address the proxy added counts)
    assert line(r, headers={"X-Forwarded-For": "192.0.2.1, 192.0.2.2"}).status == 101
    assert line(r, headers={"X-Forwarded-For": "2001:db8:1:2::3"}).status == 101
    assert line(r, headers={"X-Forwarded-For": "2001:db8:1:2:ffff::4"}).status == 429   # (one home's /64)


@pytest.mark.skipif(os.name == "nt", reason="file modes are POSIX's")
def test_its_folder_is_its_owners_only(relays):
    r = relays()
    assert os.stat(r.folder).st_mode & 0o77 == 0
    assert os.stat(os.path.join(r.folder, "relay.sqlite3")).st_mode & 0o77 == 0


def test_the_protocol_as_written_with_another_library():
    """The document's keys, frame and chain worked out here with Python's cryptography, against the values
    that prose's side is held to as well (editor/tests/fixtures/live-vector.json)."""
    with open(os.path.join(ROOT, "editor", "tests", "fixtures", "live-vector.json"), encoding="utf-8") as fh:
        want = json.load(fh)

    def key(info, n=32):
        return HKDF(algorithm=hashes.SHA256(), length=n, salt=b"prose-live/1", info=info).derive(bytes([7]) * 32)
    sid, sender = key(b"session id", 16), bytes([1]) * 16
    start = hashlib.sha256(b"prose-live/1 chain start" + sid).digest()
    head = bytes([1, 1]) + struct.pack("!Q", 1) + sender + struct.pack("!Q", 1)
    text = b'{"k":"n","n":"x","d":null}'
    plain = (b"\0" + struct.pack("!I", len(text)) + text).ljust(256, b"\0")
    sealed = head + AESGCM(key(b"log key" + sender)).encrypt(bytes(4) + struct.pack("!Q", 1), plain, head + start)
    assert want == {"id": sid.hex(), "auth": base64.urlsafe_b64encode(key(b"access")).decode().rstrip("="), "start": start.hex(),
                    "frame": sealed.hex(), "chain": hashlib.sha256(b"prose-live/1 chain" + start + sealed).hexdigest()}


def test_the_relay_is_not_in_what_people_download():
    files = subprocess.run(["git", "ls-files", "relay"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split()
    said = subprocess.run(["git", "check-attr", "export-ignore", "--", *files], cwd=ROOT, capture_output=True, text=True, check=True).stdout.splitlines()
    assert files and all(line.endswith("export-ignore: set") for line in said), said
    with sqlite3.connect(":memory:") as db:   # (what the relay needs of SQLite is in this Python)
        db.execute("PRAGMA secure_delete=ON")
