// What the live tests run against: the relay itself (relay/relay.py, a process of its own on a free port),
// the hosted one's Durable Object in a stand-in for its runtime, a bad network, and a dishonest relay.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { Session } from "../../relay/cloudflare/src/worker.js";

const RELAY = fileURLToPath(new URL("../../relay/relay.py", import.meta.url));
const PYTHON = process.env.PROSE_PYTHON || (process.platform === "win32" ? "python" : "python3");

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Wait for something to be so; fails after `limit` ms (long, for a slow test machine: it's only reached when it never comes). */
export async function until(what, name = String(what), limit = 60000) {
  const end = Date.now() + limit;
  for (;;) {
    const got = await what();
    if (got) return got;
    if (Date.now() > end) throw new Error(`never came: ${typeof name === "function" ? name() : name}`);
    await sleep(5);
  }
}

/** The reference relay on a free port, its data in a folder of its own; restart() keeps both. */
export async function relayProcess(...more) {
  const folder = mkdtempSync(join(tmpdir(), "prose-relay-test-"));
  const self = { log: [], port: 0, folder };
  const run = async () => {
    const child = spawn(PYTHON, [RELAY, "--port", String(self.port), "--data", folder, "--with-parent", "--rate", "100000", "--burst", "100000",
      "--per-address", "1000", "--new-sessions", "100000", "--turn", "0.3", ...more], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, PYTHONUNBUFFERED: "1" } });
    self.child = child;
    self.over = new Promise((done) => { child.on("close", done); });
    let rest = "", errors = "";
    child.stderr.on("data", (d) => { errors += d; });
    child.stdout.on("data", (d) => {
      const lines = (rest + d).split("\n");
      rest = lines.pop();
      for (const l of lines) self.log.push(JSON.parse(l));
    });
    const from = self.log.length;
    let started;
    try {
      started = await until(() => self.log.slice(from).find((l) => l.event === "started") || (child.exitCode !== null && "gone"), "the relay's start");
      if (started === "gone") throw new Error(`the relay didn't start: ${errors}`);
    } catch (error) { child.kill("SIGKILL"); await self.over; throw error; }   // (left running, it would keep the test's file from ending)
    self.port = started.port;
    self.errors = () => errors;
    self.address = `ws://127.0.0.1:${self.port}`;
  };
  self.stop = async () => { self.child.stdin.end(); await self.over; };          // (as asked to)
  self.kill = async () => { self.child.kill("SIGKILL"); await self.over; };       // (as in a power cut)
  self.start = run;
  self.close = async () => { await self.stop(); rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); };
  await run();
  return self;
}

/** A TCP pass-through that can cut every connection, in the middle of a message too. */
export async function wire(port) {
  const pairs = new Set();
  const self = { cutAfter: null, port: 0 };
  const server = net.createServer((near) => {
    const far = net.connect(port, "127.0.0.1");
    const pair = { near, far };
    pairs.add(pair);
    let left = self.cutAfter ? self.cutAfter() : Infinity;
    const end = () => { near.destroy(); far.destroy(); pairs.delete(pair); };
    for (const [a, b] of [[near, far], [far, near]]) {
      a.on("error", end);
      a.on("close", end);
      a.on("data", (d) => {
        if (d.length < left) { left -= d.length; b.write(d); } else { b.write(d.subarray(0, Math.floor(left)), end); left = 0; }
      });
    }
  });
  await new Promise((r) => { server.listen(0, "127.0.0.1", r); });
  self.port = server.address().port;
  self.address = `ws://127.0.0.1:${self.port}`;
  self.cut = () => { for (const { near, far } of [...pairs]) { near.destroy(); far.destroy(); } };
  self.close = async () => { self.cut(); await new Promise((r) => { server.close(r); }); };
  return self;
}

/** A small random number maker with a seed, so a failure can be run again. */
export function dice(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** A WebSocket whose messages, both ways, go through `fate(message, up)`: a list of [message, ms to wait]. */
export const through = (fate, inner = (url) => new WebSocket(url)) => (url) => {
  const real = inner(url);
  const later = (ms, what) => (ms ? setTimeout(what, ms) : what());
  const s = {
    get readyState() { return real.readyState; },
    set binaryType(t) { real.binaryType = t; },
    send(data) { for (const [m, ms] of fate(data, true)) later(ms, () => { if (real.readyState === 1) real.send(m); }); },
    close(code) { real.close(code); },
  };
  real.onopen = (e) => s.onopen?.(e);
  real.onclose = (e) => s.onclose?.(e);
  real.onerror = (e) => s.onerror?.(e);
  real.onmessage = (e) => { for (const [m, ms] of fate(e.data, false)) later(ms, () => s.onmessage?.({ data: m })); };
  return s;
};

// --- the hosted relay's Durable Object, without its runtime ------------------------------------------

/** Where a hosted relay is: its rules in the stand-in below or, with LIVE_HOSTED=ws://127.0.0.1:8787, a real one
 *  (`npx wrangler dev` in relay/cloudflare runs it on this computer). */
export const hosted = () => (process.env.LIVE_HOSTED ? { relay: process.env.LIVE_HOSTED } : { relay: "ws://localhost", carrier: new HostedRelay().carrier });

/** The object for one session, with the parts of the runtime it uses. connect() is what a WebSocket to it would be. */
export class HostedRelay {
  // (its log lines aren't for the tests' output)
  static quiet = (() => {
    const log = console.log;
    console.log = (...a) => { if (!String(a[0]).startsWith('{"event":')) log(...a); };
  })();

  constructor(env = {}, Kind = Session) {
    this.sessions = new Map();
    this.env = env;
    this.Kind = Kind;
    this.carrier = (url) => this.connect(url);
  }

  object(id) {
    if (this.sessions.has(id)) return this.sessions.get(id);
    const db = new DatabaseSync(":memory:");
    const sockets = [];
    const state = { alarm: null };
    const ctx = {
      acceptWebSocket: (ws) => sockets.push(ws),
      getWebSockets: () => sockets.filter((ws) => ws.readyState < 3),
      storage: {
        sql: {
          exec(q, ...args) {
            const rows = db.prepare(q).all(...args).map((r) => (r.frame ? { ...r, frame: Uint8Array.from(r.frame).buffer } : r));
            return Object.assign(rows, { toArray: () => rows });
          },
        },
        getAlarm: async () => state.alarm,
        setAlarm: async (t) => { state.alarm = t; },
        deleteAlarm: async () => { state.alarm = null; },
        deleteAll: async () => { db.exec("DROP TABLE IF EXISTS log; DROP TABLE IF EXISTS session"); },
      },
    };
    const o = { state, db, sockets, session: new this.Kind(ctx, this.env) };
    this.sessions.set(id, o);
    return o;
  }

  connect(url) {
    const o = this.object(url.split("/").at(-1));
    let kept = null;
    const near = { readyState: 0, send: (d) => soon(() => { if (far.readyState === 1) o.session.webSocketMessage(far, copy(d)); }),
      close: (code = 1000) => { if (near.readyState < 2) { near.readyState = 3; soon(() => shut(code)); } } };
    const far = { readyState: 1, serializeAttachment: (x) => { kept = structuredClone(x); }, deserializeAttachment: () => structuredClone(kept),
      send: (d) => soon(() => { if (near.readyState === 1) near.onmessage?.({ data: copy(d) }); }),
      close: (code) => { if (far.readyState < 3) { far.readyState = 3; soon(() => { near.readyState = 3; near.onclose?.({ code }); }); } } };
    const shut = (code) => { if (far.readyState < 3) { far.readyState = 3; o.session.webSocketClose(far, code); } };
    // (the runtime's socket pair, for the object's fetch(): it's called in the same turn, so no other can come between)
    globalThis.WebSocketPair = class { constructor() { this[0] = {}; this[1] = far; } };
    const answer = globalThis.Response;
    globalThis.Response = class { };
    try { o.session.fetch(); } finally { globalThis.Response = answer; delete globalThis.WebSocketPair; }
    soon(() => { if (near.readyState === 0) { near.readyState = 1; near.onopen?.({}); } });
    return near;
  }
}

const soon = (what) => setImmediate(what);
const copy = (d) => (typeof d === "string" ? d : Uint8Array.from(d instanceof ArrayBuffer ? new Uint8Array(d) : d).buffer);
