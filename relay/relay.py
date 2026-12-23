#!/usr/bin/env python3
"""The relay for writing together in prose: puts two people's sealed messages in one order, keeps them
for whoever comes back, and never has the key to read them. The protocol: docs/live-protocol.md.

    python3 relay.py                      on this computer only, port 8787, data in ./relay-data
    python3 relay.py --help               the settings (each can also be given as RELAY_<NAME>)

One file, Python 3.11 or newer, nothing to install. It speaks plain HTTP and WebSocket: put a web server
that does TLS before it (README.md says how), since prose refuses a relay without TLS.

What is written down: for each session its id, the SHA-256 of its access token, when the last person left,
and the sealed messages. The log (one line of JSON for each event, on standard output) holds a short hash of
the session's id, counts and reasons; never a message, a token, a whole id or an address.
"""
from __future__ import annotations

import argparse
import asyncio
import base64
import binascii
import contextlib
import hashlib
import hmac
import ipaddress
import json
import os
import queue
import re
import signal
import sqlite3
import struct
import sys
import threading
import time

VERSIONS = (1,)
HEAD = 34                       # bytes before the ciphertext
LEAST = HEAD + 256 + 16         # the smallest sealed message: one block of padding and the tag
LOG, PRESENCE = 1, 2
PRESENCE_MOST = 16 * 1024
PAGE = 2 * 1024 * 1024          # bytes of log sent for one "since"; the member asks again
BUFFER_MOST = 8 * 1024 * 1024   # bytes waiting for a member that doesn't read: then it's let go
SINCE_COST = 10                 # a "since" counts as this many messages


class Lines:
    """The relay's log, written by a thread of its own. Whatever reads standard output may stop reading (a paused
    terminal, a stuck log collector, a pipe nobody empties: 4 KB fill one on Windows, 64 KB elsewhere), and
    then a write waits, for ever if need be. The people writing together mustn't wait with it: past `most`
    waiting lines the newest are left out, and the log says how many once there's room again. If its reader has
    gone, the relay goes on without a log."""

    def __init__(self, fd: int | None, most: int = 10000):
        self.fd, self.lost = fd, 0
        self.lines: queue.Queue = queue.Queue(most)
        self.thread = threading.Thread(target=self._write, daemon=True)
        if fd is not None:
            self.thread.start()

    def add(self, line: str) -> None:   # (called by the relay's one thread only)
        if self.fd is None:
            return
        try:
            if self.lost:
                self.lines.put_nowait(entry("log-lines-lost", {"lines": self.lost}))
                self.lost = 0
            self.lines.put_nowait(line)
        except queue.Full:
            self.lost += 1

    def _write(self) -> None:
        # (os.write, not print: a thread stuck in print holds sys.stdout's lock, which Python wants as it stops)
        while (line := self.lines.get()) is not None:
            data = (line + "\n").encode()
            try:
                while data:
                    data = data[os.write(self.fd, data):]
            except OSError:
                self.fd = None
                return

    def finish(self, wait: float = 2) -> None:
        """Give what's left the time to be written, but not for ever; with it, how many lines were left out last."""
        if self.fd is not None:
            with contextlib.suppress(queue.Full):
                if self.lost:
                    self.lines.put(entry("log-lines-lost", {"lines": self.lost}), timeout=wait)
                    self.lost = 0
                self.lines.put(None, timeout=wait)
                self.thread.join(wait)


def entry(event: str, more: dict) -> str:
    return json.dumps({"at": round(time.time(), 3), "event": event, **more})


def standard_output() -> int | None:
    try:
        return sys.stdout.fileno()
    except (AttributeError, OSError, ValueError):   # (started without one)
        return None


log: Lines | None = None


def say(event: str, **more) -> None:
    global log
    if log is None:
        log = Lines(standard_output())
    log.add(entry(event, more))


def fault(about: dict) -> str:
    error = about.get("exception")
    if error is None:
        return str(about.get("message"))
    at = error.__traceback__
    while at is not None and at.tb_next is not None:
        at = at.tb_next
    return type(error).__name__ + (f" at {os.path.basename(at.tb_frame.f_code.co_filename)}:{at.tb_lineno}" if at else "")


def label(sid: str) -> str:
    return hashlib.sha256(sid.encode()).hexdigest()[:8]


# --- WebSocket (RFC 6455), the server's side ------------------------------------------------------------

class Gone(Exception):
    """The connection is over; code: what to close it with, None when it's already closed."""

    def __init__(self, code: int | None = None, why: str = ""):
        super().__init__(why)
        self.code, self.why = code, why


def unmask(data: bytes, mask: bytes) -> bytes:
    n = len(data)
    key = (mask * (n // 4 + 1))[:n]
    return (int.from_bytes(data, "little") ^ int.from_bytes(key, "little")).to_bytes(n, "little")


class Socket:
    """One WebSocket after its handshake. No extensions are agreed to, so a set RSV bit is an error."""

    def __init__(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter, most: int):
        self.reader, self.writer, self.most = reader, writer, most
        self.heard = time.monotonic()
        self.closing = False

    async def _frame(self) -> tuple[bool, int, bytes]:
        try:
            a, b = await self.reader.readexactly(2)
            fin, op, size = bool(a & 0x80), a & 0x0F, b & 0x7F
            if a & 0x70 or op not in (0, 1, 2, 8, 9, 10):
                raise Gone(1002, "a frame with unknown bits")
            if not b & 0x80:
                raise Gone(1002, "a frame without a mask")
            if op >= 8 and (size > 125 or not fin):
                raise Gone(1002, "a control frame too long or in parts")
            if size == 126:
                size = struct.unpack("!H", await self.reader.readexactly(2))[0]
            elif size == 127:
                size = struct.unpack("!Q", await self.reader.readexactly(8))[0]
            if size > self.most:
                raise Gone(1009, "too big")
            mask = await self.reader.readexactly(4)
            data = unmask(await self.reader.readexactly(size), mask)
        except (asyncio.IncompleteReadError, OSError):
            raise Gone() from None
        self.heard = time.monotonic()
        return fin, op, data

    async def receive(self) -> str | bytes:
        """The next whole message: str for text, bytes for binary."""
        parts: list[bytes] = []
        kind = 0
        while True:
            fin, op, data = await self._frame()
            if op == 8:
                raise Gone(1000)
            if self.closing:
                continue
            if op == 9:
                self._send(10, data)
                continue
            if op == 10:
                continue
            if (op == 0) != bool(kind):
                raise Gone(1002, "parts out of order")
            kind = kind or op
            parts.append(data)
            if sum(map(len, parts)) > self.most or len(parts) > 1024:
                raise Gone(1009, "too big")
            if fin:
                whole = b"".join(parts)
                if kind == 2:
                    return whole
                try:
                    return whole.decode("utf-8")
                except UnicodeDecodeError:
                    raise Gone(1007, "text that isn't UTF-8") from None

    def _send(self, op: int, data: bytes) -> None:
        if self.closing or self.writer.is_closing():
            return
        n = len(data)
        head = bytes([0x80 | op]) + (bytes([n]) if n < 126 else b"\x7e" + struct.pack("!H", n) if n < 65536
                                     else b"\x7f" + struct.pack("!Q", n))
        self.writer.write(head + data)

    def json(self, **message) -> None:
        self._send(1, json.dumps(message, separators=(",", ":")).encode())

    def bytes(self, data: bytes) -> None:
        self._send(2, data)

    def ping(self) -> None:
        self._send(9, b"")

    @property
    def waiting(self) -> int:
        return self.writer.transport.get_write_buffer_size()

    async def drain(self) -> None:
        try:
            await asyncio.wait_for(self.writer.drain(), 30)
        except (OSError, asyncio.TimeoutError):
            raise Gone() from None

    def close(self, code: int = 1000) -> None:
        """Say goodbye. The other side answers, which ends receive(); one that doesn't is cut off. (Hanging
        up at once would throw away what was just said, if anything of theirs is still unread.)"""
        if not self.closing:
            self._send(8, struct.pack("!H", code))
            self.closing = True
            asyncio.get_running_loop().call_later(3, self.writer.transport.abort)

    async def over(self, lost: bool = False) -> None:
        """After close(): read on, ignoring it, until the other side has said goodbye too. lost: what comes
        can't be read as frames any more (one was too big), so until it hangs up."""
        with contextlib.suppress(Gone, OSError):
            while await self.reader.read(65536) if lost else (await self._frame())[1] != 8:
                pass

    def drop(self) -> None:
        self.closing = True
        self.writer.transport.abort()


# --- what's kept on disk --------------------------------------------------------------------------------

class Store:
    """The sessions and their logs, in one SQLite file. A frame is on disk (synchronous=FULL) before
    add() returns, so before anyone is told of it."""

    def __init__(self, folder: str):
        os.makedirs(folder, mode=0o700, exist_ok=True)
        path = os.path.join(folder, "relay.sqlite3")
        os.close(os.open(path, os.O_CREAT | os.O_RDWR, 0o600))
        self.db = sqlite3.connect(path, isolation_level=None)
        # (one relay at a time on one folder: a second would give the same number twice)
        self.db.execute("PRAGMA locking_mode=EXCLUSIVE")
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.execute("PRAGMA secure_delete=ON")
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.execute("CREATE TABLE IF NOT EXISTS sessions (k INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, "
                        "auth BLOB NOT NULL, empty_since REAL)")
        self.db.execute("CREATE TABLE IF NOT EXISTS log (k INTEGER NOT NULL REFERENCES sessions ON DELETE CASCADE, "
                        "n INTEGER NOT NULL, frame BLOB NOT NULL, PRIMARY KEY (k, n))")
        # (whoever was in a session when the relay stopped has left it now)
        self.db.execute("UPDATE sessions SET empty_since = ? WHERE empty_since IS NULL", (time.time(),))

    def find(self, sid: str):
        return self.db.execute("SELECT s.k, s.auth, COALESCE(MAX(l.n), 0), COALESCE(SUM(LENGTH(l.frame)), 0) "
                               "FROM sessions s LEFT JOIN log l ON l.k = s.k WHERE s.id = ? GROUP BY s.k",
                               (sid,)).fetchone()

    def create(self, sid: str, auth: bytes) -> None:
        self.db.execute("INSERT INTO sessions (id, auth, empty_since) VALUES (?, ?, ?)", (sid, auth, time.time()))

    def add(self, k: int, n: int, frame: bytes) -> None:
        self.db.execute("INSERT INTO log (k, n, frame) VALUES (?, ?, ?)", (k, n, frame))

    def frame(self, k: int, n: int) -> bytes | None:
        row = self.db.execute("SELECT frame FROM log WHERE k = ? AND n = ?", (k, n)).fetchone()
        return row[0] if row else None

    def after(self, k: int, n: int, most: int):
        """The frames after n, in order, stopping once they come to `most` bytes."""
        out, size = [], 0
        for m, frame in self.db.execute("SELECT n, frame FROM log WHERE k = ? AND n > ? ORDER BY n", (k, n)):
            out.append((m, frame))
            size += len(frame)
            if size >= most:
                break
        return out

    def left(self, k: int, when: float | None) -> None:
        self.db.execute("UPDATE sessions SET empty_since = ? WHERE k = ?", (when, k))

    def delete(self, k: int) -> None:
        self.db.execute("DELETE FROM sessions WHERE k = ?", (k,))

    def old(self, before: float):
        return self.db.execute("SELECT k, id FROM sessions WHERE empty_since < ?", (before,)).fetchall()

    def count(self) -> int:
        return self.db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0]

    def close(self) -> None:
        self.db.close()


# --- the relay ------------------------------------------------------------------------------------------

class Session:
    def __init__(self, sid: str, k: int, auth: bytes, last: int, size: int):
        self.sid, self.k, self.auth, self.last, self.size = sid, k, auth, last, size
        self.members: dict[bytes, Member] = {}
        self.turn: tuple[bytes, float] = (b"", 0.0)   # who goes next, until when (after being refused)


class Member:
    def __init__(self, socket: Socket, sender: bytes):
        self.socket, self.sender = socket, sender
        self.following = False   # it has the whole log: new frames go to it as they come


class Bucket:
    """`rate` a second, `burst` at once."""

    def __init__(self, rate: float, burst: float):
        self.rate, self.burst, self.left, self.at = rate, burst, burst, time.monotonic()

    def take(self, n: float = 1) -> bool:
        now = time.monotonic()
        self.left = min(self.burst, self.left + (now - self.at) * self.rate)
        self.at = now
        if self.left < n:
            return False
        self.left -= n
        return True


class Refuse(Exception):
    """An error for the member: said, then the connection closes."""


ERROR_CLOSE = {"slow": 4429, "busy": 4429, "full": 4409, "too-big": 1009, "ended": 4410, "no-session": 4404,
               "code": 4403, "version": 4406, "replaced": 4408, "bad": 4400}


class Relay:
    def __init__(self, options: argparse.Namespace):
        self.o = options
        self.store = Store(options.data)
        self.sessions: dict[str, Session] = {}     # (those with someone in them)
        self.addresses: dict[str, int] = {}        # connections now
        self.makers: dict[str, Bucket] = {}        # sessions made lately
        self.sockets: set[Socket] = set()
        self.tasks: set[asyncio.Task] = set()

    # -- a connection

    async def connection(self, reader, writer) -> None:
        task = asyncio.current_task()
        self.tasks.add(task)
        address = None
        try:
            try:
                raw = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), 10)
            except (asyncio.TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError, OSError):
                return
            method, path, headers = self.request(raw)
            if method == "GET" and path == "/health":
                return self.answer(writer, 200, json.dumps({"ok": True, "service": "prose-relay", "versions": list(VERSIONS),
                                                            "code": bool(self.o.code)}),
                                   "application/json")
            found = re.fullmatch(r"/v1/([0-9a-f]{32})", path)
            if method != "GET" or not found:
                return self.answer(writer, 404, "Not here.\n")
            accept = self.handshake(headers)
            if accept is None:
                return self.answer(writer, 426, "This address is for prose.\n", more="Upgrade: websocket\r\n")
            where = self.address(writer, headers)
            if self.addresses.get(where, 0) >= self.o.per_address:
                say("turned-away", why="connections")
                return self.answer(writer, 429, "Too many connections.\n")
            address = where
            self.addresses[address] = self.addresses.get(address, 0) + 1
            writer.write(b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                         b"Sec-WebSocket-Accept: " + accept + b"\r\n\r\n")
            await self.member(Socket(reader, writer, self.o.message), found.group(1), address)
        finally:
            self.tasks.discard(task)
            if address is not None:
                self.addresses[address] -= 1
                if not self.addresses[address]:
                    del self.addresses[address]
            with contextlib.suppress(Exception):
                writer.close()

    @staticmethod
    def request(raw: bytes) -> tuple[str, str, dict[str, str]]:
        lines = raw.decode("latin-1").split("\r\n")
        first = lines[0].split(" ")
        headers: dict[str, str] = {}
        for line in lines[1:]:
            name, colon, value = line.partition(":")
            if colon:
                name = name.strip().lower()
                headers[name] = f"{headers[name]}, {value.strip()}" if name in headers else value.strip()
        return (first[0], first[1].split("?")[0], headers) if len(first) == 3 else ("", "", headers)

    @staticmethod
    def handshake(headers: dict[str, str]) -> bytes | None:
        key = headers.get("sec-websocket-key", "")
        try:
            sound = len(base64.b64decode(key, validate=True)) == 16
        except (binascii.Error, ValueError):
            sound = False
        if (not sound or headers.get("upgrade", "").lower() != "websocket" or headers.get("sec-websocket-version") != "13"
                or "upgrade" not in [x.strip() for x in headers.get("connection", "").lower().split(",")]):
            return None
        return base64.b64encode(hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest())

    def address(self, writer, headers: dict[str, str]) -> str:
        """Who is counted for the limits: the connection's address or, behind a proxy, the last one the proxy
        added. An IPv6 address counts by its /64, which one home or lab has whole."""
        text = str((writer.get_extra_info("peername") or ("?",))[0])
        if self.o.behind_proxy and headers.get("x-forwarded-for"):
            text = headers["x-forwarded-for"].split(",")[-1].strip()
        try:
            ip = ipaddress.ip_address(text.split("%")[0])
        except ValueError:
            return "?"
        return str(ipaddress.ip_network((ip, 64), strict=False)) if ip.version == 6 else str(ip)

    @staticmethod
    def answer(writer, status: int, body: str, kind: str = "text/plain; charset=utf-8", more: str = "") -> None:
        words = {200: "OK", 404: "Not Found", 426: "Upgrade Required", 429: "Too Many Requests"}
        data = body.encode()
        writer.write(f"HTTP/1.1 {status} {words[status]}\r\nContent-Type: {kind}\r\nContent-Length: {len(data)}\r\n"
                     f"Cache-Control: no-store\r\n{more}Connection: close\r\n\r\n".encode() + data)

    # -- a member

    async def member(self, socket: Socket, sid: str, address: str) -> None:
        self.sockets.add(socket)
        session = member = None
        bucket = Bucket(self.o.rate, self.o.burst)
        try:
            try:
                hello = self.control(await asyncio.wait_for(socket.receive(), 10))
            except asyncio.TimeoutError:
                raise Refuse("bad") from None
            session, member = self.enter(socket, sid, hello, address)
            socket.json(t="welcome", version=max(set(VERSIONS) & set(hello["versions"])), last=session.last,
                        limits={"message": self.o.message, "presence": PRESENCE_MOST, "members": self.o.members})
            while True:
                message = await socket.receive()
                if isinstance(message, bytes):
                    if not bucket.take():
                        raise Refuse("slow")
                    self.sealed(session, member, message)
                else:
                    message = self.control(message)
                    if not bucket.take(SINCE_COST if message["t"] == "since" else 1):
                        raise Refuse("slow")
                    if message["t"] == "since":
                        await self.since(session, member, message)
                    elif message["t"] == "ping":
                        socket.json(t="pong")
                    elif message["t"] == "end":
                        self.end(session)
                    else:
                        raise Refuse("bad")
                if socket.waiting > 65536:
                    await socket.drain()
        except Refuse as error:
            code = str(error)
            say("refused", why=code, **({"session": label(sid)} if session else {}))
            socket.json(t="error", code=code)
            socket.close(ERROR_CLOSE[code])
            await socket.over()
        except sqlite3.Error as error:   # (a full disk, most likely: nobody was told the frame was kept)
            say("disk", why=type(error).__name__ + ": " + str(error))
            socket.close(1011)
            await socket.over()
        except Gone as gone:
            if gone.code == 1009:
                socket.json(t="error", code="too-big")
            if gone.why:
                say("cut", why=gone.why)
            if gone.code:
                socket.close(gone.code)
                if gone.code != 1000:
                    await socket.over(lost=True)
        finally:
            self.sockets.discard(socket)
            if member is not None:
                self.leave(session, member)

    @staticmethod
    def control(text) -> dict:
        if not isinstance(text, str) or len(text) > 4096:
            raise Refuse("bad")
        try:
            message = json.loads(text)
        except (ValueError, RecursionError):
            raise Refuse("bad") from None
        if not isinstance(message, dict) or not isinstance(message.get("t"), str):
            raise Refuse("bad")
        return message

    def enter(self, socket: Socket, sid: str, hello: dict, address: str) -> tuple[Session, Member]:
        versions, auth, sender = hello.get("versions"), hello.get("auth"), hello.get("sender")
        if (hello["t"] != "hello" or not isinstance(versions, list) or not all(type(v) is int for v in versions)
                or not isinstance(auth, str) or not re.fullmatch(r"[A-Za-z0-9_-]{43}", auth)
                or not isinstance(sender, str) or not re.fullmatch(r"[0-9a-f]{32}", sender)):
            raise Refuse("bad")
        if not set(VERSIONS) & set(versions):
            raise Refuse("version")
        proof = hashlib.sha256(base64.urlsafe_b64decode(auth + "=")).digest()
        session = self.sessions.get(sid)
        if session is None:
            row = self.store.find(sid)
            if row is None:
                if hello.get("create") is not True:
                    raise Refuse("no-session")
                self.make(sid, proof, hello, address)
                row = self.store.find(sid)
            session = Session(sid, *row)
        if not hmac.compare_digest(session.auth, proof):
            raise Refuse("no-session")
        who = bytes.fromhex(sender)
        before = session.members.pop(who, None)
        if before is not None:   # (the same prose again: its old connection hasn't noticed yet that it's dead)
            before.socket.json(t="error", code="replaced")
            before.socket.close(ERROR_CLOSE["replaced"])
        if len(session.members) >= self.o.members:
            raise Refuse("full")
        if not session.members:
            self.store.left(session.k, None)
        self.sessions[sid] = session
        member = session.members[who] = Member(socket, who)
        say("join", session=label(sid), members=len(session.members), last=session.last)
        return session, member

    def make(self, sid: str, proof: bytes, hello: dict, address: str) -> None:
        if self.o.code and not hmac.compare_digest(str(hello.get("code") or "").encode(), self.o.code.encode()):
            raise Refuse("code")
        if len(self.makers) > 10000:
            self.makers.clear()
        maker = self.makers.setdefault(address, Bucket(self.o.new_sessions / 3600, self.o.new_sessions))
        if not maker.take() or self.store.count() >= self.o.sessions:
            raise Refuse("busy")
        self.store.create(sid, proof)
        say("made", session=label(sid))

    def leave(self, session: Session, member: Member) -> None:
        if session.members.get(member.sender) is not member:
            return   # (replaced, or the session has ended)
        del session.members[member.sender]
        if not session.members:
            self.store.left(session.k, time.time())
            self.sessions.pop(session.sid, None)
        say("leave", session=label(session.sid), members=len(session.members), last=session.last)

    def end(self, session: Session) -> None:
        members, session.members = list(session.members.values()), {}
        self.sessions.pop(session.sid, None)
        self.store.delete(session.k)
        say("ended", session=label(session.sid), last=session.last)
        for m in members:
            m.socket.json(t="error", code="ended")
            m.socket.close(ERROR_CLOSE["ended"])

    def sealed(self, session: Session, member: Member, frame: bytes) -> None:
        """A sealed message: into the log if its number is the next one, or passed on."""
        if len(frame) < LEAST or frame[0] not in VERSIONS or frame[10:26] != member.sender:
            raise Refuse("bad")
        kind, n = frame[1], int.from_bytes(frame[2:10], "big")
        if session.members.get(member.sender) is not member:
            raise Gone(1000)   # (it was replaced, or the session ended, while this was on its way)
        if kind == PRESENCE and n == 0 and len(frame) <= PRESENCE_MOST:
            for m in session.members.values():
                if m is not member and m.socket.waiting < 65536:
                    m.socket.bytes(frame)
            return
        if kind != LOG or not n:
            raise Refuse("bad")
        if n != session.last + 1:
            if n <= session.last and self.store.frame(session.k, n) == frame:
                member.socket.json(t="ok", n=n)   # (sent again after a broken connection)
            else:
                # (someone was first; the next number is theirs if they come for it soon, or a person far away
                # would never get a word in between two of somebody near)
                session.turn = (member.sender, time.monotonic() + self.o.turn)
                member.socket.json(t="refused", n=n, last=session.last)
            return
        if session.turn[0] != member.sender and time.monotonic() < session.turn[1]:
            member.socket.json(t="refused", n=n, last=session.last, why="turn")
            return
        if session.size + len(frame) > self.o.log_bytes or n > self.o.log_messages:
            member.socket.json(t="refused", n=n, last=session.last, why="full")
            return
        self.store.add(session.k, n, frame)
        session.last, session.size, session.turn = n, session.size + len(frame), (b"", 0.0)
        member.socket.json(t="ok", n=n)
        for m in list(session.members.values()):
            if m is member or not m.following:
                continue
            if m.socket.waiting > BUFFER_MOST:   # (it doesn't read: it comes back and asks for the rest)
                m.socket.drop()
            else:
                m.socket.bytes(frame)

    async def since(self, session: Session, member: Member, message: dict) -> None:
        n, q = message.get("n"), message.get("q")
        if type(n) is not int or not 0 <= n < 2 ** 53 or type(q) is not int:
            raise Refuse("bad")
        member.following = False
        for n, frame in self.store.after(session.k, n, PAGE):
            member.socket.bytes(frame)
            if member.socket.waiting > 262144:
                await member.socket.drain()
        # (nothing is awaited from here on, so no frame can come between this and following)
        member.following = n >= session.last
        member.socket.json(t="upto", n=min(n, session.last), last=session.last, q=q)

    # -- in the background

    async def tend(self) -> None:
        """Ask the quiet connections for a sign of life, and forget the sessions nobody has come back to."""
        swept = 0.0
        while True:
            await asyncio.sleep(min(self.o.ping, 20))
            now = time.monotonic()
            for s in list(self.sockets):
                if now - s.heard > self.o.ping * 3:
                    s.drop()
                elif now - s.heard > self.o.ping:
                    s.ping()
            if now - swept > 60 or self.o.keep < 60:
                swept = now
                self.sweep()

    def sweep(self) -> None:
        for k, sid in self.store.old(time.time() - self.o.keep):
            if sid not in self.sessions:
                self.store.delete(k)
                say("forgotten", session=label(sid))

    async def run(self) -> None:
        loop = asyncio.get_running_loop()
        stop = asyncio.Event()
        # (a fault of the relay's own, said where the rest is said and as briefly: asyncio would print it with a
        # trace on standard error, which can be full as well)
        loop.set_exception_handler(lambda _, about: say("error", why=fault(about)))

        def quit(*_):
            loop.call_soon_threadsafe(stop.set)

        for name in ("SIGINT", "SIGTERM", "SIGBREAK"):
            if hasattr(signal, name):
                signal.signal(getattr(signal, name), quit)
        if self.o.with_parent:
            threading.Thread(target=lambda: (sys.stdin.buffer.read(), quit()), daemon=True).start()
        self.sweep()
        server = await asyncio.start_server(self.connection, self.o.host, self.o.port, limit=65536)
        say("started", port=server.sockets[0].getsockname()[1], sessions=self.store.count())
        tending = asyncio.create_task(self.tend())
        try:
            await stop.wait()
        finally:
            server.close()
            tending.cancel()
            for s in list(self.sockets):
                s.close(1012)   # (the relay restarts: prose comes back by itself)
            if self.tasks:
                await asyncio.wait(list(self.tasks), timeout=5)
            self.store.close()
            say("stopped")
            log.finish()


def options(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="The relay for writing together in prose. Each setting can also be given in the "
                                            "environment, as RELAY_ and its name (RELAY_PORT, RELAY_CODE, RELAY_PER_ADDRESS …).")

    def add(name: str, default, help: str):
        env = os.environ.get("RELAY_" + name.upper().replace("-", "_"))
        p.add_argument("--" + name, type=type(default), default=type(default)(env) if env else default,
                       help=f"{help} ({default})" if default != "" else help)

    add("host", "127.0.0.1", "the address to listen on; 0.0.0.0 in a container, with TLS before it")
    add("port", 8787, "the port; 0 takes a free one")
    add("data", "relay-data", "the folder for the sessions")
    add("code", "", "a code that starting a session needs (joining one doesn't); better given as RELAY_CODE, since other "
                    "programs can see a command's words")
    add("keep", 86400.0, "seconds a session is kept after the last person left")
    add("members", 2, "people in a session")
    add("message", 1024 * 1024, "bytes in one message")
    add("log-bytes", 64 * 1024 * 1024, "bytes in a session's log")
    add("log-messages", 200000, "messages in a session's log")
    add("rate", 40.0, "messages a second from one person")
    add("burst", 400.0, "messages at once from one person")
    add("turn", 1.0, "seconds the next number waits for someone who was refused")
    add("per-address", 20, "connections from one internet address")
    add("new-sessions", 30.0, "sessions an hour started from one internet address")
    add("sessions", 500, "sessions kept at once")
    add("ping", 20.0, "seconds of silence before a connection is asked for a sign of life")
    on = os.environ.get("RELAY_BEHIND_PROXY", "").lower() in ("1", "true", "yes")
    p.add_argument("--behind-proxy", action="store_true", default=on,
                   help="take people's addresses from X-Forwarded-For; only when every connection comes through your own proxy")
    p.add_argument("--with-parent", action="store_true", help="stop when standard input closes (for tests)")
    return p.parse_args(argv)


if __name__ == "__main__":
    asyncio.run(Relay(options()).run())
    if log is not None and log.fd is not None and log.thread.is_alive():
        os._exit(0)   # (its reader is stuck, and everything else is done and closed: don't wait for that write)
