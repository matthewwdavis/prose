// The relay for writing together in prose, for Cloudflare Workers: one Durable Object for each session, with
// the session's log in its own SQLite storage. The same protocol (docs/live-protocol.md) and the same rules as
// ../../relay.py, which is the reference; both are run through editor/tests/live*.test.mjs.
//
// The object sleeps between messages (WebSocket hibernation), so nothing may be kept in memory only: what it
// knows of a member is in the socket's attachment, what it knows of the session is in storage.

const VERSIONS = [1];
const HEAD = 34, LEAST = HEAD + 256 + 16;
const LOG = 1, PRESENCE = 2;
const LIMITS = { message: 1024 * 1024, presence: 16 * 1024, members: 2 };
const LOG_BYTES = 64 * 1024 * 1024, LOG_MESSAGES = 200000;
const PAGE = 2 * 1024 * 1024;
const RATE = 40, BURST = 400, SINCE_COST = 10;
const SILENT = 180e3;   // ms without a word after which a member's place can be taken (prose says something every minute, even hidden)
const TURN = 1000;      // ms the next number waits for someone who was refused
const KEEP = 86400e3;   // ms a session is kept after the last person left
const CLOSE = { slow: 4429, busy: 4429, full: 4409, "too-big": 1009, ended: 4410, "no-session": 4404, code: 4403,
  version: 4406, replaced: 4408, bad: 4400 };

const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const digest = async (data) => new Uint8Array(await crypto.subtle.digest("SHA-256", data));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const text = (s) => new TextEncoder().encode(s);

/** Compare two texts without telling by the time it takes where they differ. */
async function equal(a, b) {
  const [x, y] = [await digest(text(a)), await digest(text(b))];
  let d = 0;
  for (let i = 0; i < 32; i++) d |= x[i] ^ y[i];
  return d === 0;
}

const say = (event, more = {}) => console.log(JSON.stringify({ event, ...more }));

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (request.method === "GET" && pathname === "/health") {
      return Response.json({ ok: true, service: "prose-relay", versions: VERSIONS, code: !!env.RELAY_CODE },
        { headers: { "Cache-Control": "no-store" } });
    }
    const found = /^\/v1\/([0-9a-f]{32})$/.exec(pathname);
    if (request.method !== "GET" || !found) return new Response("Not here.\n", { status: 404 });
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("This address is for prose.\n", { status: 426 });
    const place = env.RELAY_PLACE ? env.SESSIONS.jurisdiction(env.RELAY_PLACE) : env.SESSIONS;
    return place.get(place.idFromName(found[1])).fetch(request);
  },
};

class Refuse extends Error {}

export class Session {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.queue = Promise.resolve();
    this.turn = { sender: "", until: 0 };   // (who goes next after being refused; forgotten in a sleep, which harms nothing)
  }

  fetch() {
    const [theirs, ours] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(ours);
    this.note(ours, { at: Date.now(), left: BURST });
    return new Response(null, { status: 101, webSocket: theirs });
  }

  // (a socket's own notes: { sender, following } once it's in, and its allowance: left messages at time `at`)
  note(ws, more) { ws.serializeAttachment({ ...(ws.deserializeAttachment() ?? {}), ...more }); }
  members() { return this.ctx.getWebSockets().filter((ws) => ws.readyState === 1 && ws.deserializeAttachment()?.sender); }

  tables() {
    this.sql.exec("CREATE TABLE IF NOT EXISTS session (k INTEGER PRIMARY KEY, auth TEXT NOT NULL, name TEXT NOT NULL)");
    // (size: the bytes of the log up to and with this message, so that each message writes one row only: rows written are what a
    // free plan runs out of first)
    this.sql.exec("CREATE TABLE IF NOT EXISTS log (n INTEGER PRIMARY KEY, size INTEGER NOT NULL, frame BLOB NOT NULL)");
  }

  /** The session as it's stored: { auth, name, size, last }, or null before it's made and after it's forgotten. */
  stored() {
    const there = this.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'session'").toArray().length;
    const row = there && this.sql.exec("SELECT auth, name FROM session").toArray()[0];
    if (!row) return null;
    const end = this.sql.exec("SELECT n, size FROM log ORDER BY n DESC LIMIT 1").toArray()[0];
    return { ...row, last: end?.n ?? 0, size: end?.size ?? 0 };
  }

  say(ws, message) { ws.send(JSON.stringify(message)); }
  hangUp(ws, code) {
    this.say(ws, { t: "error", code });
    this.note(ws, { sender: null });
    ws.close(CLOSE[code], code);
  }

  // One message after another, also across the waits for a digest or the storage.
  webSocketMessage(ws, message) {
    this.queue = this.queue.then(() => this.message(ws, message)).catch((e) => {
      const code = e instanceof Refuse ? e.message : "bad";
      say(e instanceof Refuse ? "refused" : "error", { why: e instanceof Refuse ? code : String(e?.name) });
      try { this.hangUp(ws, code); } catch { /* it has gone already */ }
    });
    return this.queue;
  }

  async message(ws, message) {
    if (ws.readyState !== 1) return;
    const me = ws.deserializeAttachment() ?? {};
    const binary = typeof message !== "string";
    let m = null;
    if (!binary) {
      try { m = message.length <= 4096 ? JSON.parse(message) : null; } catch { /* below */ }
      if (typeof m?.t !== "string") throw new Refuse("bad");
    }
    const now = Date.now();
    const left = Math.min(BURST, me.left + (now - me.at) * RATE / 1000) - (m?.t === "since" ? SINCE_COST : 1);
    if (left < 0) throw new Refuse("slow");
    this.note(ws, { left, at: now });
    if (!me.sender) return this.enter(ws, m);
    if (binary) return this.sealed(ws, me, new Uint8Array(message));
    if (m.t === "since") return this.since(ws, m);
    if (m.t === "ping") return this.say(ws, { t: "pong" });
    if (m.t === "end") return this.end();
    throw new Refuse("bad");
  }

  async enter(ws, m) {
    if (m?.t !== "hello" || !Array.isArray(m.versions) || !/^[A-Za-z0-9_-]{43}$/.test(m.auth) || !/^[0-9a-f]{32}$/.test(m.sender)) {
      throw new Refuse("bad");
    }
    const version = Math.max(...VERSIONS.filter((v) => m.versions.includes(v)));
    if (!Number.isFinite(version)) throw new Refuse("version");
    const proof = hex(await digest(Uint8Array.from(atob(m.auth.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0))));
    let s = this.stored();
    if (!s) {
      if (m.create !== true) throw new Refuse("no-session");
      if (this.env.RELAY_CODE && !(await equal(String(m.code ?? ""), this.env.RELAY_CODE))) throw new Refuse("code");
      this.tables();
      const name = hex(crypto.getRandomValues(new Uint8Array(4)));
      this.sql.exec("INSERT INTO session (k, auth, name) VALUES (1, ?, ?)", proof, name);
      s = this.stored();
      say("made", { session: name });
    }
    if (!(await equal(s.auth, proof))) throw new Refuse("no-session");
    for (const other of this.members()) if (other.deserializeAttachment().sender === m.sender) this.hangUp(other, "replaced");
    if (this.members().length >= LIMITS.members) {
      // (one whose computer went to sleep or lost its network may never have said goodbye)
      const silent = this.members().find((ws) => Date.now() - ws.deserializeAttachment().at > SILENT);
      if (!silent) throw new Refuse("full");
      this.hangUp(silent, "replaced");
    }
    this.note(ws, { sender: m.sender, following: false });
    // (looks once a day whether anyone is still there: alarm())
    if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(Date.now() + KEEP);
    say("join", { session: s.name, members: this.members().length, last: s.last });
    this.say(ws, { t: "welcome", version, last: s.last, limits: LIMITS });
  }

  sealed(ws, me, f) {
    if (f.length > LIMITS.message) throw new Refuse("too-big");
    if (f.length < LEAST || !VERSIONS.includes(f[0]) || hex(f.subarray(10, 26)) !== me.sender) throw new Refuse("bad");
    const view = new DataView(f.buffer, f.byteOffset);
    const n = view.getUint32(2) * 2 ** 32 + view.getUint32(6);
    if (f[1] === PRESENCE && n === 0 && f.length <= LIMITS.presence) {
      for (const other of this.members()) if (other !== ws) other.send(f);
      return undefined;
    }
    if (f[1] !== LOG || n === 0 || !Number.isSafeInteger(n)) throw new Refuse("bad");
    const s = this.stored();
    if (!s) throw new Refuse("ended");
    if (n !== s.last + 1) {
      const had = n <= s.last && this.sql.exec("SELECT frame FROM log WHERE n = ?", n).toArray()[0];
      if (had && same(new Uint8Array(had.frame), f)) return this.say(ws, { t: "ok", n });
      this.turn = { sender: me.sender, until: Date.now() + TURN };
      return this.say(ws, { t: "refused", n, last: s.last });
    }
    if (this.turn.sender !== me.sender && Date.now() < this.turn.until) return this.say(ws, { t: "refused", n, last: s.last, why: "turn" });
    if (s.size + f.length > LOG_BYTES || n > LOG_MESSAGES) { this.say(ws, { t: "refused", n, last: s.last, why: "full" }); return undefined; }
    this.turn.until = 0;
    // (nothing that's sent leaves before the write is safely stored: Durable Objects hold it back)
    this.sql.exec("INSERT INTO log (n, size, frame) VALUES (?, ?, ?)", n, s.size + f.length, f);
    this.say(ws, { t: "ok", n });
    for (const other of this.members()) if (other !== ws && other.deserializeAttachment().following) other.send(f);
    return undefined;
  }

  since(ws, m) {
    if (!Number.isSafeInteger(m.n) || m.n < 0 || !Number.isSafeInteger(m.q)) throw new Refuse("bad");
    const s = this.stored();
    if (!s) throw new Refuse("ended");
    let n = Math.min(m.n, s.last), size = 0;
    for (const row of this.sql.exec("SELECT n, frame FROM log WHERE n > ? ORDER BY n", m.n)) {
      ws.send(row.frame);
      n = row.n;
      size += row.frame.byteLength;
      if (size >= PAGE) break;
    }
    this.note(ws, { following: n >= s.last });
    this.say(ws, { t: "upto", n, last: s.last, q: m.q });
  }

  async end() {
    const s = this.stored();
    for (const ws of this.members()) this.hangUp(ws, "ended");
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    say("ended", { session: s?.name, last: s?.last });
  }

  async webSocketClose(ws, code) {
    const was = ws.deserializeAttachment()?.sender;
    this.note(ws, { sender: null });
    try { ws.close(code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code) ? code : 1000); } catch { /* closed */ }
    if (was && !this.members().length) await this.ctx.storage.setAlarm(Date.now() + KEEP);   // (the last person left)
  }

  webSocketError(ws) { return this.webSocketClose(ws, 1006); }

  async alarm() {
    if (this.members().length) { await this.ctx.storage.setAlarm(Date.now() + KEEP); return; }
    say("forgotten", { session: this.stored()?.name });
    await this.ctx.storage.deleteAll();
  }
}
