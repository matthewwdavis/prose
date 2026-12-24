"""Writing together, the parts outside the editor (editor/src/writetogether.js; docs/design.md, section 3; the
protocol: docs/live-protocol.md): the relay's address and starting code from Settings, whether the relay answers,
and the invitation, a small hidden file beside a shared document that lets whoever can open the document join.

Nothing here runs unless Settings ▸ Write together is on. The starting code is in the system's credential store.
The session's key is in the invitation's file only: it's never in the document, its History, a recovery copy,
prose's settings or its log, and the invitation goes when the session ends.
"""
from __future__ import annotations

import base64
import json
import os
import re
import socket
import ssl
import struct
import time
import uuid
from urllib.parse import urlsplit

from ._labapp import kept as _kept
from .presence import _hide, _same_name, _short

SUFFIX = ".prose-live"
CODE = "prose writing together (starting code)"
MOST = 8192             # bytes read of an invitation (a real one has under 600)
GONE = 2 * 86400.0      # s not written again: no session is behind it (a relay forgets one after a day)
WAIT = 10.0             # s for the relay's answer to Try the Connection


# 1. The relay ------------------------------------------------------------------------------------

_HOST = re.compile(r"^(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?|\[[0-9a-f:.]+\])$")
NOWHERE = "'none'"
HERE = ("localhost", "127.0.0.1", "[::1]")


def relay_address(typed: str | None) -> str | None:
    """A relay's address as it's used ("wss://relay.example.org"), or None when it can't be one: the same rule
    as the editor's (liverelay.js relayAddress). Without TLS only on this computer."""
    s = str(typed or "").strip()
    if not s:
        return None
    if not re.match(r"^[a-z][a-z0-9+.-]*://", s, re.I):
        s = "wss://" + s
    try:
        u = urlsplit(re.sub(r"^http", "ws", s, flags=re.I))
        port = u.port
    except ValueError:
        return None
    host = (u.hostname or "").lower()
    host = f"[{host}]" if ":" in host else host
    if u.username or u.password or u.query or u.fragment or not _HOST.match(host):
        return None
    scheme = u.scheme.lower()
    if scheme != "wss" and not (scheme == "ws" and host in HERE):
        return None
    if port is not None and port != (443 if scheme == "wss" else 80):
        host += f":{port}"
    path = u.path.rstrip("/")
    if path and not re.fullmatch(r"[A-Za-z0-9._~/%-]+", path):
        return None
    return f"{scheme}://{host}{path}"


def policy(prefs: dict) -> str:
    """The Content-Security-Policy of the one script that may reach a relay (ui/js/relaysocket.js, served as
    live/relaysocket.js): the relay in Settings, those of sessions you said yes to joining, and nothing else;
    nothing at all with "Write together" off. The editor's own page may reach none of them (index.html)."""
    joined = prefs.get("relaysJoined")
    given = [prefs.get("relay"), *(joined if isinstance(joined, list) else [])] if prefs.get("together") is True else []
    origins = []
    for at in filter(None, map(relay_address, (x for x in given if isinstance(x, str)))):
        scheme, rest = at.split("://", 1)
        origin = f"{scheme}://{rest.split('/', 1)[0]}"
        if origin not in origins:
            origins.append(origin)
    return f"default-src 'none'; connect-src {' '.join(origins) or NOWHERE}"


def _store():
    from .gdrive import _store as store   # (the credential store, set up as the other secrets')
    return store(CODE)


def code() -> str:
    try:
        return _store().get() or ""
    except OSError:
        return ""


def keep_code(text: str | None) -> None:
    text = str(text or "").strip()
    if text:
        _store().set(text)
    else:
        _store().delete()


# What Try the Connection found, and what to do about it: {why: (what happened, what to do)}
TRIED = {
    "ok": ("The relay at {host} answers, and you can start sessions through it.", ""),
    "empty": ("There’s no address yet.", "Type the relay’s address above, like relay.example.org. Whoever runs the relay has it."),
    "address": ("That isn’t a relay’s address.", "It looks like relay.example.org, and the connection has to be a secure one (wss://)."),
    "offline": ("prose found no computer called {host}.", "Check the address for a slip, and that this computer is online."),
    "unreachable": ("{host} is there, but nothing answers at that address.", "The relay may be switched off: ask whoever runs it. If it’s meant to be on, check the address."),
    "silent": ("{host} didn’t answer in {wait} seconds.", "Try again in a moment. If it stays like this, the relay may be off, or the network you’re on may be holding it back: try another network, such as your phone’s."),
    "blocked": ("The network you’re on is stopping the connection to {host}.", "Networks at work, in hospitals and in hotels sometimes do. Sign in to the network if it asks for that in a browser, try another network, such as your phone’s, or ask your IT service to allow {host}."),
    "forbidden": ("Something at {host} turned prose away before it reached a relay.", "Check the address first. If it’s right, the network you’re on may be stopping the connection: try another one, such as your phone’s, or ask your IT service to allow {host}."),
    "certificate": ("{host} answers, but its connection can’t be trusted as a secure one.", "Often that’s the network you’re on looking into connections: try another one, such as your phone’s. If it’s the same there, ask whoever runs the relay to look at its certificate. The date and time of this computer have to be right too."),
    "other": ("{host} answers, but it isn’t a relay for prose.", "Check the address: it’s whoever runs the relay who has it, without anything after the name."),
    "code": ("The relay answers, but that isn’t its starting code.", "Type the code again, or ask whoever runs the relay for it. Capitals count."),
    "nocode": ("The relay answers, and asks for a starting code.", "Type it above. Whoever runs the relay has it."),
    "version": ("The relay answers, but it’s made for another version of prose.", "Update prose (prose ▸ Check for Updates…). If it’s up to date, the relay needs an update: ask whoever runs it."),
    "busy": ("The relay answers, but it has as many sessions as it can take just now.", "Try again in a while."),
    "refused": ("The relay answers, but turned this away.", "Try again in a moment; if it stays like this, ask whoever runs the relay."),
}


def try_relay(address: str | None, given: str | None = None, wait: float = WAIT) -> dict:
    """Try the Connection: {"ok", "why" (a key of TRIED), "say"}. A session is started with the code, and
    forgotten at once. given: the code typed and not saved yet, else the one kept."""
    at = relay_address(address)
    host = (urlsplit(at).hostname or "") if at else ""

    def said(why: str) -> dict:
        return {"ok": why == "ok", "why": why, "say": " ".join(x for x in TRIED[why] if x).format(host=host, wait=f"{wait:.0f}")}
    if at is None:
        return said("address" if str(address or "").strip() else "empty")
    secret = (code() if given is None else str(given)).strip()
    try:
        with _Line(at, wait) as line:
            line.say(t="hello", versions=[1], auth=_b64(os.urandom(32)), sender=os.urandom(16).hex(), create=True,
                     **({"code": secret} if secret else {}))
            got = line.hear()
            if got.get("t") == "welcome":
                line.say(t="end")
                line.hear()
                return said("ok")
    except ssl.SSLCertVerificationError:
        return said("certificate")
    except ssl.SSLError:
        return said("blocked")   # (cut off, or answered with something else, before it was secure)
    except _NotARelay as exc:
        return said(exc.why)
    except socket.gaierror:
        return said("offline")
    except TimeoutError:
        return said("silent")
    except ConnectionResetError:
        return said("blocked")
    except (OSError, ValueError):
        return said("unreachable")
    why = got.get("code")
    return said(("code" if secret else "nocode") if why == "code" else why if why in ("version", "busy") else "refused")


# (a proxy's, a gateway's or a sign-in page's answer, rather than the relay's own computer's)
BLOCKS = re.compile(rb"HTTP/1\.[01] (?:30[12378]|407|451|511)\b")


class _NotARelay(OSError):
    """An answer that isn't a relay's. why: whose it may be (TRIED)."""

    def __init__(self, first: bytes):
        super().__init__(first[:60].decode("latin-1").strip() or "it hung up")
        self.why = "blocked" if BLOCKS.match(first) else "forbidden" if b" 403" in first[:13] else "other"


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


class _Line:
    """A WebSocket for a few short messages, by the standard library alone (Try the Connection; the editor's
    own is the web view's)."""

    def __init__(self, at: str, wait: float):
        u = urlsplit(at)
        self.end = time.monotonic() + wait
        tls = u.scheme == "wss"
        s = socket.create_connection((u.hostname, u.port or (443 if tls else 80)), timeout=wait)
        try:
            self.s = ssl.create_default_context().wrap_socket(s, server_hostname=u.hostname) if tls else s
            self.f = self.s.makefile("rb")
            self.s.sendall((f"GET {u.path}/v1/{uuid.uuid4().hex} HTTP/1.1\r\nHost: {u.netloc}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                            f"Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\n\r\n").encode("ascii"))
            first = self._line()
            if not re.match(rb"HTTP/1\.1 101\b", first):
                raise _NotARelay(first)
            for _ in range(100):
                if not self._line().strip():
                    break
        except BaseException:
            s.close()
            raise

    def _line(self) -> bytes:
        self._left()
        return self.f.readline(8192)

    def _left(self) -> None:
        left = self.end - time.monotonic()
        if left <= 0:
            raise TimeoutError()
        self.s.settimeout(left)

    def say(self, **message) -> None:
        data, mask = json.dumps(message).encode(), os.urandom(4)
        head = bytes([0x81]) + (bytes([0x80 | len(data)]) if len(data) < 126 else bytes([0x80 | 126]) + struct.pack("!H", len(data)))
        self._left()
        self.s.sendall(head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def hear(self) -> dict:
        """The relay's next message ({"t": "closed"} when it hung up)."""
        while True:
            self._left()
            a = self.f.read(2)
            if len(a) < 2:
                return {"t": "closed"}
            n = a[1] & 0x7F
            n = struct.unpack("!H", self.f.read(2))[0] if n == 126 else n
            if n == 127 or n > 65535:
                raise _NotARelay("not what a relay says")
            data = self.f.read(n)
            if a[0] & 15 == 8:
                return {"t": "closed"}
            if a[0] & 15 == 1:
                try:
                    got = json.loads(data)
                except ValueError:
                    got = None
                if not isinstance(got, dict):
                    raise _NotARelay("not what a relay says")
                return got

    def __enter__(self):
        return self

    def __exit__(self, *_):
        for x in (self.f, self.s):
            try:
                x.close()
            except OSError:
                pass


# 2. The invitation beside a shared document ---------------------------------------------------------

_FILE = re.compile(r"^\.(?P<doc>.+)\.(?P<sid>[0-9a-f]{8})" + re.escape(SUFFIX) + "$")


class Invitations:
    """This prose's own invitations, and those beside a document. One file for each session, written into and
    never made anew over itself (as presence.py's notes, whose rules for a sync service and for Windows' hidden
    files hold here too). Its text is the editor's (livedoor.js writeInvitation)."""

    def __init__(self, clock=time.time, steady=time.monotonic):
        self.clock, self.steady = clock, steady
        self._mine: dict[str, dict] = {}    # a working folder's id -> {"path", "file", "sid"}
        self._seen: dict[str, dict] = {}    # a file -> {"text", "from": steady time, "age": then}

    def write(self, key: str, path: str, text: str, sid: str | None = None) -> str | None:
        """The invitation of the document open as `key`, now `text`; its name's letters, or None when the folder
        can't be written to. sid: one this computer left there itself (after a crash), taken up again."""
        path = os.path.abspath(path)
        mine = self._mine.get(key)
        if mine and mine["path"] != path:
            self.remove(key)
            mine = None
        if mine is None:
            sid = sid if sid and re.fullmatch(r"[0-9a-f]{8}", sid) else uuid.uuid4().hex[:8]
            mine = {"path": path, "sid": sid, "file": os.path.join(os.path.dirname(path), f".{_short(os.path.basename(path))}.{sid}{SUFFIX}")}
        data = text.encode("utf-8")
        try:
            try:
                with open(mine["file"], "r+b") as fh:
                    fh.write(data)
                    fh.truncate()
            except FileNotFoundError:
                # (the key's in it: on this computer for its owner alone; a shared folder has its own rules)
                fd = os.open(mine["file"], os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0), 0o666)
                with os.fdopen(fd, "wb") as fh:
                    fh.write(data)
                _hide(mine["file"])
        except OSError:
            if not os.path.exists(mine["file"]):
                return None
        self._mine[key] = mine
        return mine["sid"]

    def remove(self, key: str) -> bool:
        """The session's over, or handed on: this prose's invitation taken away. Whether it's gone."""
        mine = self._mine.pop(key, None)
        return _kept.discard(mine["file"], wait=2.0) if mine else True

    def let_go(self, key: str) -> None:
        """The document closed with its session to come back to (after a crash, or an update): the file stays."""
        self._mine.pop(key, None)

    def remove_all(self) -> None:
        for key in list(self._mine):
            self.remove(key)

    def drop(self, path: str, sid: str) -> bool:
        """An invitation whose session the relay doesn't have any more, taken away by whoever found it so."""
        for file, s in self.beside(path).items():
            if s == sid and file not in {m["file"] for m in self._mine.values()}:
                return _kept.discard(file, wait=0.5)
        return False

    @staticmethod
    def beside(path: str, names=None) -> dict[str, str]:
        folder = os.path.dirname(path) or "."
        if names is None:
            try:
                names = os.listdir(folder)
            except OSError:
                return {}
        want = _short(os.path.basename(path))
        out = {}
        for n in names:
            m = _FILE.match(n) if n.endswith(SUFFIX) else None
            if m and _same_name(m["doc"], want):
                out[os.path.join(folder, n)] = m["sid"]
        return out

    def others(self, key: str | None, path: str, names=None) -> list[dict]:
        """The invitations beside a document, this window's own aside: [{"sid", "text", "quiet": seconds since it
        was seen to change}]. As with the notes, how long ago is this computer's own steady clock's to say once
        the file has been seen; one half here yet isn't one."""
        mine = (self._mine.get(key) or {}).get("file")
        beside, out = self.beside(path, names), []
        for file, sid in beside.items():
            if file == mine:
                continue
            try:
                with open(file, "rb") as fh:
                    text = fh.read(MOST).decode("utf-8")
                at = float(json.loads(text)["at"])
            except (OSError, ValueError, KeyError, TypeError):
                continue
            seen = self._seen.get(file)
            if seen is None:
                self._seen[file] = seen = {"text": text, "from": self.steady(), "age": max(0.0, self.clock() - at)}
            elif seen["text"] != text:
                seen.update(text=text, age=0.0, **{"from": self.steady()})
            quiet = seen["age"] + self.steady() - seen["from"]
            if quiet < GONE:
                out.append({"sid": sid, "text": text, "quiet": round(quiet, 1)})
        for file in [f for f in self._seen if os.path.dirname(f) == os.path.dirname(path) and f not in beside]:
            self._seen.pop(file, None)
        return sorted(out, key=lambda x: x["sid"])
