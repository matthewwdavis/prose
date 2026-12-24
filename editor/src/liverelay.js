// Writing together: one session's connection to the relay (docs/live-protocol.md, sections 4 to 8). It seals and
// opens, keeps the log's order, comes back by itself after a broken connection, and stops when what the relay
// gives can't be the one true log. It knows nothing of the editor:
//
//   const key = newKey();
//   const live = start(key, { relay, code });          // or join(key, { relay })
//   live.onSteps(({ steps, clientID, version, mine }) => …);   // every batch in the log, in order, one's own too
//   live.onNote(({ name, data, mine }) => …);          // the same for what's kept but isn't a step
//   live.onPresence((people) => …);                    // who's here now: [{ id, data }]
//   live.onStatus((status) => …);                      // { state, why, since, tries, behind }
//   await live.send(steps, clientID, version);         // { accepted: true, n } or { accepted: false, reason }
//   live.note(name, data);  live.setPresence(data);  live.place();  live.close({ end: true });
//
// Callbacks are to be given in the same turn as start() or join(): nothing arrives before the next one.
// What's to be applied is what onSteps gives; send()'s answer only says when to try again. A batch whose
// answer was lost with the connection still comes through onSteps if it's in the log.
import { LOG, PRESENCE, b64, chain, fromB64, head, hex, missing, openFrame, random, same, sealFrame, sessionKeys, VERSION } from "./livecrypt.js";

export { newKey, missing } from "./livecrypt.js";

export const TIMING = {
  tick: 500,          // how often the clock is looked at (every message looks at it too: a hidden window's timers are held back)
  answer: 8000,       // for an answer from the relay
  beat: 5000,         // presence, when nothing changed
  presence: 150,      // between two presence messages
  gone: 20000,        // without a sign of life from a person
  turn: 100,          // before sending again what has to wait for another person's turn
  gap: 1500,          // before asking for a message another member says is there
  quiet: 15000,       // without anything from the relay before asking whether it's there
  retry: 500, retryMost: 30000,
  closing: 2000,      // for what's on its way when closing
};

// What the connection is made with: the window's own WebSocket. The one place to change should a window ever
// need another way (anything with a WebSocket's send, close, readyState and on… handlers does).
const CARRIER = (url) => new WebSocket(url);

/** A relay's address as it's used ("wss://relay.example.org"), from what a person typed; null when it
 *  can't be one. Without TLS only on this computer. */
export function relayAddress(typed) {
  let s = String(typed ?? "").trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = "wss://" + s;
  let u;
  try { u = new URL(s.replace(/^http/i, "ws")); } catch { return null; }
  if (u.username || u.password || u.search || u.hash) return null;
  if (u.protocol !== "wss:" && !(u.protocol === "ws:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname))) return null;
  return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}`;
}

/** Start a session with a new key. */
export const start = (key, options) => new Live(key, { ...options, create: true });

/** Join one, or come back to it: options.place (from place()) goes on from there, not from the beginning. */
export const join = (key, options) => new Live(key, { ...options, create: false });

const AGAIN = new Set(["full", "slow", "busy", "replaced", "bad"]);   // (errors a later try may not get)

class Live {
  constructor(key, { relay, code, create, place, timing, carrier = CARRIER }) {
    this.time = { ...TIMING, ...timing };
    this.address = relayAddress(relay);
    this.code = code;
    this.create = create;
    this.carrier = carrier;
    this.sender = random(16);
    this.me = hex(this.sender);
    this.counter = 0;
    this.sealKeys = new Map();         // "kind sender" -> its key, once a message opened with it
    this.last = place?.n ?? 0;         // the last message of the log this has
    this.version = place?.version ?? 0;   // steps in the log up to there
    this.base = this.last;
    this.chains = [];                  // chain(base), chain(base + 1), …
    this.ahead = new Map();            // frames that came before their turn
    this.queue = [];                   // to go: { content, done, steps? }
    this.flying = null;                // on its way: { item, frame, n, at }
    this.asked = null;                 // a "since" without its "upto" yet
    this.q = 0;
    this.claims = new Map();           // sender -> { n, chain, at }: a place in the log another says it has, and this hasn't
    this.people = new Map();           // sender -> { counter, at, data, here }
    this.mine = { data: null, sent: 0, due: true };
    this.calls = { steps: [], note: [], presence: [], status: [] };
    this.status = { state: "connecting", why: "", detail: "", since: null, tries: 0, behind: 0 };
    this.work = Promise.resolve();
    this.after(async () => {
      if (!this.address) return this.stop("address");
      const lacks = missing();
      if (lacks) return this.stop("window", lacks);
      this.keys = await sessionKeys(key);
      this.chains.push(place ? fromB64(place.chain) : this.keys.start);
      this.clock = setInterval(() => this.tick(), this.time.tick);
      this.clock.unref?.();
      globalThis.addEventListener?.("online", this.now = () => this.retryNow());
      this.connect();
    });
  }

  // --- for the editor

  onSteps(call) { return this.on("steps", call); }
  onNote(call) { return this.on("note", call); }
  onPresence(call) { return this.on("presence", call); }
  onStatus(call) { return this.on("status", call); }

  /** Send steps (JSON), made on top of `version` steps. One batch at a time. Not accepted: "behind" (others
   *  came first: rebase and send again), "busy", "away", "too-big", "full" or "stopped". */
  send(steps, clientID, version) {
    const no = (reason) => Promise.resolve({ accepted: false, reason });
    if (this.status.state === "stopped") return no("stopped");
    if (this.status.state !== "live") return no("away");
    if (this.flying?.item.steps || this.queue.some((i) => i.steps)) return no("busy");
    if (version !== this.version) return no("behind");
    return this.add({ steps: true, content: { k: "s", v: version, c: clientID, s: steps } });
  }

  /** Put something that isn't a step in the log, in order; it waits while there's no connection. */
  note(name, data = null) {
    if (this.status.state === "stopped") return Promise.resolve({ accepted: false, reason: "stopped" });
    return this.add({ content: { k: "n", n: name, d: data } });
  }

  /** What the others see of this person: name, colour, cursor. A few hundred bytes. */
  setPresence(data) {
    this.mine.data = data;
    this.mine.due = true;
    this.tick();
  }

  /** Where this copy is in the log, to come back to with join(key, { place }); null before it has a key's worth. */
  place() { return !this.chains.length ? null : { n: this.last, version: this.version, chain: b64(this.chains[this.last - this.base]) }; }

  /** Try the relay at once rather than when it's next due. */
  // (the network is back: should the first try not get through yet, the next ones come soon again, not after half a minute)
  retryNow() { if (this.status.state === "live" || this.status.state === "stopped") return; this.status = { ...this.status, tries: 0 }; if (this.retryAt) { this.retryAt = 1; this.tick(); } }

  /** Leave, once what's on its way has arrived (or 2 s; five times that where the connection is gone for the moment and there's
   *  something to say). end: the relay forgets the session, for everyone. */
  async close({ end = false } = {}) {
    const start = Date.now(), waits = () => ["live", "away"].includes(this.status.state) && (this.flying || this.queue.length || (end && this.status.state !== "live"));
    while (waits() && Date.now() - start < this.time.closing * (this.status.state === "live" ? 1 : 5)) await new Promise((done) => { setTimeout(done, 10); });
    await this.after(async () => {
      if (this.status.state === "live") {
        if (end) this.say({ t: "end" });
        else await this.beat(true);
      }
      this.stop("closed");
    });
  }

  // --- plumbing

  on(what, call) {
    this.calls[what].push(call);
    return () => { this.calls[what] = this.calls[what].filter((c) => c !== call); };
  }

  tell(what, ...args) {
    for (const call of this.calls[what]) {
      // (an error in the editor's part is its own, and shows as any other does)
      try { call(...args); } catch (e) { setTimeout(() => { throw e; }); }
    }
  }

  // Everything that seals, opens or changes the log runs here, one after the other.
  after(what) {
    this.work = this.work.then(() => (this.status.state === "stopped" ? undefined : what()))
      .catch((e) => { this.stop("protocol", String(e?.message ?? e)); });
    return this.work;
  }

  set(more) {
    const was = this.status;
    this.status = { ...was, ...more };
    if (Object.keys(more).some((k) => was[k] !== more[k])) this.tell("status", this.status);
  }

  stop(why, detail = "") {
    if (this.status.state === "stopped") return;
    clearInterval(this.clock);
    globalThis.removeEventListener?.("online", this.now);
    this.hangUp();
    const waiting = [this.flying?.item, ...this.queue];
    this.flying = null;
    this.queue = [];
    this.set({ state: "stopped", why, detail, since: this.status.since ?? Date.now() });
    for (const item of waiting) item?.done({ accepted: false, reason: why === "full" ? "full" : "stopped" });
    if (this.people.size) { this.people.clear(); this.tell("presence", []); }
  }

  hangUp() {
    const s = this.socket;
    this.socket = null;
    this.asked = null;
    if (!s) return;
    s.onopen = s.onmessage = s.onclose = s.onerror = null;
    try { s.close(1000); } catch { /* it never opened */ }
  }

  // The connection is gone, or no use: try again later.
  drop(slow = false) {
    if (this.status.state === "stopped") return;
    this.hangUp();
    this.ahead.clear();
    const tries = slow ? Math.max(this.status.tries, 3) : this.status.tries;
    const wait = Math.min(this.time.retryMost, this.time.retry * 2 ** Math.min(tries, 20));
    this.retryAt = Date.now() + wait * (0.5 + Math.random() / 2);
    this.set({ tries: tries + 1, ...(this.status.state === "live" ? { state: "away", since: Date.now() } : {}) });
  }

  connect() {
    this.retryAt = 0;
    let s;
    try { s = this.carrier(`${this.address}/v1/${this.keys.id}`); } catch { return this.drop(); }
    this.socket = s;
    this.waiting = Date.now();   // (for the welcome, or an upto)
    this.heard = Date.now();
    s.binaryType = "arraybuffer";
    s.onopen = () => {
      this.say({ t: "hello", versions: [VERSION], auth: this.keys.auth, sender: this.me,
        ...(this.create ? { create: true, ...(this.code ? { code: this.code } : {}) } : {}) });
    };
    s.onmessage = (e) => {
      this.after(() => (this.socket === s ? this.take(e.data) : undefined));
      this.tick();
    };
    s.onclose = s.onerror = () => { this.after(() => { if (this.socket === s) this.drop(); }); };
  }

  say(message) { this.put(JSON.stringify(message)); }
  put(data) { if (this.socket?.readyState === 1) this.socket.send(data); }

  tick() {
    if (this.status.state === "stopped") return;
    const now = Date.now(), t = this.time;
    let left = false;
    for (const p of this.people.values()) {
      if (now - p.at > t.gone && p.here) { p.here = false; left = true; }   // (kept: its counter still counts)
    }
    if (left) this.showPeople();
    if (this.retryAt && now >= this.retryAt) { this.retryAt = 0; this.after(() => { if (!this.socket) this.connect(); }); }
    if (!this.socket) return;
    if (this.waiting && now - this.waiting > t.answer) return void this.after(() => this.drop());
    if (now - this.heard > t.quiet + t.answer) return void this.after(() => this.drop());
    if (this.status.state !== "live") return;
    if (now - this.heard > t.quiet && !(now - this.pinged < t.quiet)) { this.pinged = now; this.say({ t: "ping" }); }
    if (!this.asked) {
      if (this.flying && now - this.flying.at > t.answer) this.after(() => this.ask());
      for (const c of this.claims.values()) if (now - c.at > t.gap) { this.after(() => this.ask()); break; }
    }
    if (!this.beating && now - this.mine.sent >= (this.mine.due ? t.presence : t.beat)) {
      this.beating = true;
      this.after(() => this.beat()).then(() => { this.beating = false; });
    }
  }

  // --- what the relay says

  async take(data) {
    this.heard = Date.now();
    if (typeof data !== "string") return this.frame(new Uint8Array(data));
    let m;
    try { m = JSON.parse(data); } catch { m = null; }
    const whole = (...names) => names.every((n) => Number.isSafeInteger(m[n]) && m[n] >= 0);
    if (m?.t === "welcome") {
      if (m.version !== VERSION || !whole("last")) return this.stop("protocol", "welcome");
      if (this.greeted === this.socket) return undefined;   // (once for each connection)
      this.greeted = this.socket;
      this.most = m.limits?.message ?? 1048576;
      this.mostPresence = m.limits?.presence ?? 16384;
      if (m.last < this.last) return this.stop("lost");
      return this.ask();
    }
    if (m?.t === "upto" && whole("n", "last", "q")) return this.upto(m);
    if (m?.t === "ok" && whole("n")) return this.flying?.n === m.n ? this.landed() : undefined;
    if (m?.t === "refused" && whole("n", "last")) {
      if (this.flying?.n !== m.n) return undefined;
      if (m.why === "full") return this.stop("full");
      if (m.why === "turn") {   // (the number is free but someone else's for a moment: the same bytes again soon)
        const f = this.flying;
        setTimeout(() => { if (this.flying === f && this.status.state === "live") this.put(f.frame); }, this.time.turn);
        return undefined;
      }
      if (m.last < m.n - 1) return this.stop("lost");
      return this.asked ? undefined : this.ask();
    }
    if (m?.t === "pong") return undefined;
    if (m?.t === "error") {
      if (AGAIN.has(m.code)) { this.set({ detail: m.code }); return this.drop(true); }
      if (m.code === "no-session" && this.status.since) return this.stop("ended");
      return this.stop(["no-session", "code", "version", "ended"].includes(m.code) ? m.code : "protocol", String(m.code));
    }
    return this.stop("protocol", "not understood");
  }

  ask() {
    if (!this.socket) return;
    this.q += 1;
    this.asked = { q: this.q, n: this.last, claimed: Math.max(0, ...[...this.claims.values()].map((c) => c.n)) };
    this.waiting = Date.now();
    this.say({ t: "since", n: this.last, q: this.q });
  }

  upto(m) {
    if (this.asked?.q !== m.q) return undefined;
    const { n, claimed } = this.asked;
    this.asked = null;
    this.waiting = 0;
    if (m.last < n) return this.stop("lost");
    if (m.last < claimed) return this.stop("withheld");
    if (this.last < m.last) {   // (the log comes in pages; and what went missing on the way is asked for again)
      this.stuck = this.last > n ? 0 : (this.stuck ?? 0) + 1;
      if (this.stuck > 5) { this.stuck = 0; return this.drop(); }
      return this.ask();
    }
    this.stuck = 0;
    if (this.status.state !== "live") {
      this.create = false;   // (made: one the relay has forgotten since isn't to be made again, empty)
      this.mine.due = true;
      this.set({ state: "live", why: "", detail: "", since: null, tries: 0, behind: 0 });
    }
    if (this.flying) {   // (its answer never came, and it isn't in the log: the same bytes again)
      this.flying.again = (this.flying.again ?? 0) + 1;
      if (this.flying.again > 4) { this.flying.again = 0; return this.drop(true); }   // (this relay takes nothing: that isn't "live")
      this.flying.at = Date.now();
      this.put(this.flying.frame);
      return undefined;
    }
    return this.pump();
  }

  // --- the log

  async frame(f) {
    const h = head(f);
    if (!h) return this.stop("protocol", "frame");
    if (h.kind === PRESENCE) return this.presence(h, f);
    if (h.n <= this.last) {
      if (h.n <= this.base) return undefined;
      const at = h.n - this.base;
      return same(await chain(this.chains[at - 1], f), this.chains[at]) ? undefined : this.stop("forked");
    }
    if (h.n > this.last + 1) {
      if (this.ahead.size < 256) this.ahead.set(h.n, f);
      return this.asked ? undefined : this.ask();
    }
    for (let next = f; next; next = this.ahead.get(this.last + 1)) {
      this.ahead.delete(this.last + 1);
      await this.accept(next);
      if (this.status.state === "stopped") return undefined;
    }
    if (this.ahead.size) for (const n of this.ahead.keys()) if (n <= this.last) this.ahead.delete(n);
    return this.pump();
  }

  async accept(f) {
    const h = head(f);
    if (h.from === this.me) {
      // (one's own, given back after a broken connection; nobody else can be this sender)
      return this.flying && same(f, this.flying.frame) ? this.landed() : this.stop("protocol", "own name");
    }
    const content = await this.open(h, f, this.chains[this.last - this.base]);
    if (content === undefined) return this.stop("altered");
    return this.enter(f, content, h.from);
  }

  async open(h, f, before) {
    const name = `${h.kind} ${h.from}`;
    const key = this.sealKeys.get(name) ?? await this.keys.seal(h.kind, h.sender);
    const content = await openFrame(key, f, before);
    if (content !== undefined) this.sealKeys.set(name, key);
    return content;
  }

  async landed() {
    const { item, frame, n } = this.flying;
    this.flying = null;
    await this.enter(frame, item.content, this.me);
    item.done({ accepted: true, n });
    return this.pump();
  }

  // Message last + 1 is in the log: keep its chain and hand it on.
  async enter(f, content, from) {
    const mine = from === this.me, n = this.last + 1;
    const steps = content?.k === "s";
    if (steps ? !(content.v === this.version && Array.isArray(content.s) && content.s.length)
      : !(content?.k === "n" && typeof content.n === "string")) return this.stop("protocol", "content");
    const now = await chain(this.chains[this.last - this.base], f);
    this.chains.push(now);
    this.last = n;
    for (const [id, c] of this.claims) {
      if (c.n > n) continue;
      if (c.n === n && !same(c.chain, now)) return this.stop("forked");
      this.claims.delete(id);
    }
    if (this.status.behind && !this.claims.size) this.set({ behind: 0 });
    if (this.flying?.n === n) {   // (another was first)
      const { item } = this.flying;
      this.flying = null;
      if (item.steps) item.done({ accepted: false, reason: "behind" });
      else this.queue.unshift(item);
    }
    if (steps) {
      const version = this.version;
      this.version += content.s.length;
      this.tell("steps", { steps: content.s, clientID: content.c, version, n, from, mine });
    } else this.tell("note", { name: content.n, data: content.d, n, from, mine });
    return undefined;
  }

  add(item) {
    return new Promise((done) => {
      this.queue.push({ ...item, done });
      this.after(() => this.pump());
    });
  }

  async pump() {
    while (this.status.state === "live" && !this.flying && !this.asked && this.queue.length) {
      const item = this.queue.shift();
      if (item.steps && item.content.v !== this.version) { item.done({ accepted: false, reason: "behind" }); continue; }
      const n = this.last + 1;
      const frame = await this.seal(LOG, n, item.content, this.chains[this.last - this.base]);
      if (!frame || frame.length > this.most) { item.done({ accepted: false, reason: "too-big" }); continue; }
      this.flying = { item, frame, n, at: Date.now() };
      this.put(frame);
    }
  }

  async seal(kind, n, content, before) {
    const name = `${kind} ${this.me}`;
    if (!this.sealKeys.has(name)) this.sealKeys.set(name, await this.keys.seal(kind, this.sender));
    this.counter += 1;
    return sealFrame(this.sealKeys.get(name), { kind, n, sender: this.sender, counter: this.counter }, content, before);
  }

  // --- presence

  async beat(bye = false) {
    if (!this.socket || this.status.state !== "live") return;
    this.mine.due = false;
    this.mine.sent = Date.now();
    const heard = [...this.people].filter(([, p]) => Date.now() - p.at < this.time.gone).map(([id]) => id);
    const rest = { at: [this.last, b64(this.chains[this.last - this.base])], heard, ...(bye ? { bye: true } : {}) };
    let f = await this.seal(PRESENCE, 0, { d: this.mine.data, ...rest });
    if (f.length > this.mostPresence) f = await this.seal(PRESENCE, 0, { d: null, ...rest });
    this.put(f);
  }

  async presence(h, f) {
    const was = this.people.get(h.from);
    if (h.from === this.me || h.n !== 0 || (was && h.counter <= was.counter)) return undefined;
    const c = await this.open(h, f);
    const at = fromB64(c?.at?.[1]);
    if (!c || !Number.isSafeInteger(c.at[0]) || at?.length !== 32 || !Array.isArray(c.heard)) return undefined;   // (as if it had been lost)
    const here = c.heard.includes(this.me) && !c.bye;
    this.people.set(h.from, { counter: h.counter, at: Date.now(), data: c.d, here });
    if (!was) this.mine.due = true;   // (someone new: they wait to be told they were heard)
    if (here || was?.here) this.showPeople();
    const [n] = c.at;
    if (n > this.last) {
      if (!(this.claims.get(h.from)?.n >= n)) this.claims.set(h.from, { n, chain: at, at: this.claims.get(h.from)?.at ?? Date.now() });
      this.set({ behind: n - this.last });
    } else {
      this.set({ behind: 0 });
      if (n >= this.base && !same(at, this.chains[n - this.base])) return this.stop("forked");
    }
    return undefined;
  }

  showPeople() {
    this.tell("presence", [...this.people].filter(([, p]) => p.here).map(([id, p]) => ({ id, data: p.data })));
  }
}
