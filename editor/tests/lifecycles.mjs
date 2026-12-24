// Whole lives of writing together, at random, by two of prose's own editors (fullapp.mjs) with the parts of the app
// around them that take part: starting, joining from the file or by a link, saving, dropping out for a moment or for
// long, handing over, a crash and coming back, someone outside saving the shared file, leaving and ending
// (writetogether.js), through the real relay on this computer. Python is stood in for by the shared folder below: what it
// answers here, tests/test_live.py and tests/test_shared_documents.py hold the real one to.
//
//   node tests/lifecycles.mjs <port> <first seed> <how many> '{"say":true}'
import { createHash } from "node:crypto";
import { fullApp, schema, N, within } from "./fullapp.mjs";
import { Transform } from "prosemirror-transform";
import { random } from "./together.mjs";
import { KINDS, differences, t, p } from "./fulllive.mjs";
import { sleep, through, until, wire } from "./liverelays.mjs";
import { Sharing } from "../src/sharing.js";
import { Together } from "../src/writetogether.js";
import { LONG } from "../src/livestates.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { threadsOf } from "../src/threads.js";

export const QUICK = { tick: 10, answer: 5000, beat: 100, presence: 10, gone: 1200, turn: 3, gap: 100, quiet: 1500, retry: 5, retryMost: 40, closing: 300 };
const TIMES = { tick: 15, take: 250, first: 1200, alike: 60, awaySave: 60, answer: 6000, due: 20 };
const clone = (x) => JSON.parse(JSON.stringify(x));
const inOrder = (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
const plain = (x) => JSON.stringify(x, inOrder);   // (the order of a comment's fields is no difference)
const hash = (x) => createHash("sha256").update(plain(x)).digest("hex").slice(0, 24);

// 1. The questions prose asks, answered as they come: by their title, else the button that's the usual one
export const answers = [[/^Invite by link/, "Close"], [/^Asking to come in/, "wait"], [/^Save the changes/, "Don't Save"]];
const plainElement = document.createElement;
document.createElement = (tag) => {
  if (tag !== "dialog") return plainElement(tag);
  const parts = new Map(), heard = {}, buttons = [];
  const part = (c) => { if (!parts.has(c)) parts.set(c, { ...plainElement("div"), appendChild: (b) => { if (c === ".dialog-buttons") buttons.push(b); }, focus() {} }); return parts.get(c); };
  const d = { style: {}, set innerHTML(h) { d.html = h; }, querySelector: part, querySelectorAll: () => [], addEventListener: (k, f) => { heard[k] = f; }, dispatchEvent: (e) => heard[e.type]?.(e), close() {}, remove() {},
    showModal() {
      const title = /<h2>(.*?)<\/h2>/.exec(d.html)[1], text = part(".dialog-body").innerHTML || "";
      d.said = `${title}: ${String(text).replace(/<[^>]+>/g, " ")}`;
      const rule = answers.find(([re]) => re.test(d.said)), label = rule ? rule[1] : null;
      asked.push(d.said);
      if (label === "wait") return;
      queueMicrotask(() => { const b = buttons.find((x) => x.textContent === label) || buttons.find((x) => x.className === "primary") || buttons[0]; b.onclick(); });
    } };
  return d;
};
globalThis.Event ??= class { constructor(type) { this.type = type; } preventDefault() {} };
export const asked = [];

// 2. The shared folder and each computer's Python: what's kept for each document open, by its working folder's name
export class World {
  constructor({ relay, key }) { Object.assign(this, { relay, folder: `/shared/${key}`, file: `/shared/${key}/Birch.pwf`, files: new Map(), hidden: new Map(), here: new Map(), n: 0, log: [], recovery: new Map(), stopped: new Set(), wrong: [] }); }
  computer(name) { return { name, prefs: { user_name: name, user_id: `id-${name}`, view: {}, together: true, relay: this.relay, relaysJoined: [this.relay] } }; }
  track(doc) { if (!this.here.has(doc)) this.here.set(doc, { line: [], kept: new Map(), awaited: null, both: null }); return this.here.get(doc); }
  has(track, saved) { for (const x of [saved.id, ...saved.line]) if (!track.line.includes(x)) track.line.push(x); track.line = [saved.id, ...saved.line, ...track.line].filter((x, i, a) => a.indexOf(x) === i).slice(0, 60); this.reaches(track, saved.both); }
  reaches(track, both) { if (both && !(track.both && track.both.s === both.s && track.both.v >= both.v)) track.both = both; }
  put(path, parts, saved, by) {
    const kept = clone({ pandoc: parts.pandoc, review: parts.review, references: parts.references, settings: parts.settings }), { id, ...own } = kept.settings;
    void own;
    const mark = hash([kept.pandoc, kept.review, kept.references, id]), was = this.files.get(path);
    const file = { ...kept, mark, saved: was?.mark === mark ? was.saved : saved, stamp: `s${++this.n}`, by };
    this.files.set(path, file);
    return file;
  }
  look(track, path, seen, base) {
    const f = this.files.get(path);
    if (!f) return { state: "gone" };
    if (f.stamp === seen) return { state: "same", stamp: f.stamp };
    if (base && f.mark === base) { track.awaited = null; return { state: "same", stamp: f.stamp }; }
    if (track.awaited && track.awaited === base && track.line.includes(f.saved.id)) return { state: "same", stamp: f.stamp };
    return { state: "changed", stamp: f.stamp, by: f.saved.by, how: "prose", t: 1 };
  }
  call(method, a) {
    const w = this;
    const python = {
      live_settings: () => ({ on: true, relay: w.relay, code: false }), live_code: () => null, live_awake: (on) => on, log_error: (x) => { w.wrong.push(`logged: ${x}`); return true; },
      set_window: () => true, shared_present: () => true, copy_text: () => true, close_document: (d) => { w.hidden.delete(d); return true; }, new_document: () => ({ docId: `doc-new${++w.n}` }),
      live_line: (d) => w.track(d).line,
      live_invitations: (d) => [...w.hidden].filter(([k]) => k !== d).map(([, x]) => ({ sid: x.sid, text: x.text, quiet: 1 })),
      live_invite: (d, path, text, sid) => { const x = { sid: sid || w.hidden.get(d)?.sid || `sid${++w.n}`, text }; for (const [k, y] of w.hidden) if (y.sid === x.sid) w.hidden.delete(k); w.hidden.set(d, x); w.invitations = (w.invitations || 0) + 1; return x.sid; },
      live_uninvite: (d) => { w.hidden.delete(d); return true; },
      live_invitation_over: (path, sid) => { for (const [k, x] of w.hidden) if (x.sid === sid) w.hidden.delete(k); return true; },
      live_common: (d, uid, line) => {
        const tr = w.track(d), id = tr.line.find((x) => line.includes(x) && [...tr.kept.values()].some((v) => v.saved.id === x));
        return { ahead: tr.line.length > 0 && !line.includes(tr.line[0]), base: id ? [...tr.kept.values()].find((v) => v.saved.id === id) : null, baseBoth: id ? [...tr.kept.values()].find((v) => v.saved.id === id).saved.both || null : null };
      },
      live_saved: (d, path, payload, mark, saved) => { const tr = w.track(d); tr.kept.set(mark, clone({ ...payload, saved, mark })); w.has(tr, saved); tr.awaited = mark; const f = w.files.get(path); if (f?.mark === mark) { tr.awaited = null; return { stamp: f.stamp }; } return { stamp: null }; },
      live_copy: () => null,
      shared_look: (d, path, seen, base) => ({ ...w.look(w.track(d), path, seen, base), others: [], copies: [] }),
      save_document: (d, payload, path, saveAs, expected, force, choice, base) => {
        const tr = w.track(d);
        if (!path) { path = `${w.folder}/own copy of ${d}.pwf`; payload.settings.id = `copy-${d}`; tr.line = []; tr.both = null; }
        else if (expected) { const now = w.look(tr, path, expected, base); if (now.state === "changed" && !force) return { conflict: true, path, changed: 1, ...now }; }
        w.reaches(tr, payload.both);
        const f = w.put(path, payload, { id: `v${++w.n}`, line: tr.line.slice(0, 60), by: d, ...(tr.both ? { both: tr.both } : {}) }, d);
        w.has(tr, f.saved);
        tr.kept.set(f.mark, clone({ ...payload, saved: f.saved, mark: f.mark }));
        w.recovery.delete(d);
        return { path, name: "Birch", id: payload.settings.id || "paper-1", stamp: f.stamp, base: f.mark, saved: f.saved };
      },
      shared_read: (d, payload, path, name, base) => {
        const tr = w.track(d), f = w.files.get(path), kept = [...tr.kept.values()], last = tr.kept.get(base);
        const both = f.saved.line.filter((x) => tr.line.includes(x)), from = last && both[0] === last.saved.id ? last : kept.find((v) => both.includes(v.saved.id)) || null;
        if (!from) return { state: "nobase", by: f.saved.by };
        tr.kept.set(f.mark, clone(f));
        return clone({ state: "ok", stamp: f.stamp, token: f.mark, mark: f.mark, kept: true, by: f.saved.by, how: "prose", t: 1, renamed: [], base: from, both: f.saved.both || null, baseBoth: from.saved.both || null, theirs: { pandoc: f.pandoc, review: f.review, references: [], allReferences: f.references, settings: f.settings } });
      },
      shared_combined: (d, token, forget) => { const tr = w.track(d); if (forget) tr.line = tr.before || tr.line; else { tr.before = [...tr.line]; w.has(tr, tr.kept.get(token).saved); } return tr.line; },
      recovery_save: (d, payload, path, name) => { w.recovery.set(d, clone({ payload, path, name, line: w.track(d).line, both: w.track(d).both, kept: w.track(d).kept.get(payload.shared?.base) || null })); return true; },
      prefs_set: (x) => x,
    };
    if (!python[method]) throw new Error(`no ${method} here`);
    return python[method](...a);
  }
}
let world = null;
/** Two people with one shared document, saved and open at both; nobody has started. (writetogether.test.mjs) */
export async function pair(relay, key, { settings = {} } = {}) {
  const w = new World({ relay, key });
  worlds.set(key, w);
  world ??= w;
  const ann = new Person(w, "Ann", key), ben = new Person(w, "Ben", key);
  ann.app = ann.editor(`${key}-Ann`, { doc: startDoc(), settings: { id: "paper-1", ...settings }, references: [] });
  ann.app.path = w.file;
  await ann.app.save(false);
  ben.open();
  return { w, ann, ben, over() { for (const x of [ann, ben]) { x.app.live?.end("test over"); x.drop(); } worlds.delete(key); } };
}
const worlds = new Map();   // (a document's working folder, or the relay's own: which world a call is for)
globalThis.fetch = async (url, { body }) => {
  const { method, args } = JSON.parse(body), w = [...worlds].find(([k]) => JSON.stringify(args).includes(k))?.[1] || world;
  await null;
  let out;
  if (w?.stopped.has(args[0])) return new Promise(() => {});   // (a prose that has stopped asks for nothing more: a save it was in the middle of)
  try { out = { result: w.call(method, clone(args)) ?? null }; } catch (e) { out = { error: e.message }; }
  return { json: async () => clone(out) };
};

// 3. Someone at a computer: an editor, its network, and what they do
const letter = (n) => String.fromCodePoint(0x4e00 + n), letters = (n, many) => Array.from({ length: many }, (_, i) => letter(n + i)).join("");
const startDoc = () => N.doc.create(null, [N.title.create(null, t(letters(0, 8))), ...[0, 1, 2, 3, 4].map((i) => p([0, 3, 6, 9, 12, 15, 18, 21].map((k) => letters(10 + i * 30 + k, 3)).join(" ")))]);
// (standing: not crossed out)
const standing = (doc) => { const seen = new Map(); doc.descendants((n) => { if (n.marks.some((m) => m.type.name === "deletion")) return false; if (n.isText) for (const c of n.text) seen.set(c, (seen.get(c) || 0) + 1); return true; }); return seen; };
export const lettersIn = (doc) => { const seen = new Map(); doc.descendants((n) => { if (n.isText) for (const c of n.text) if (c >= letter(0)) seen.set(c, (seen.get(c) || 0) + 1); }); return seen; };

export class Person {
  constructor(w, name, key) { Object.assign(this, { w, name, key, sockets: new Set(), down: false, crashes: 0 }); this.app = this.editor(`${key}-${name}`); }
  editor(docId, more = {}) {
    const app = fullApp(this.name, more), me = this;
    app.docId = docId;
    app.prefs = { ...this.w.computer(this.name).prefs };
    app.sharing = new Sharing(app);
    app.sharing.draw = () => {};
    app.together = new Together(app, { carrier: (url) => me.connect(url), timing: QUICK, times: TIMES });
    app.figureSet ??= () => "";
    app.addReferenceRecords ??= () => {};
    // (what made it unsaved last, for a failure's message)
    let unsaved = !!app.dirty;
    Object.defineProperty(app, "dirty", { get: () => unsaved, set: (v) => { if (v && !unsaved) app.why = new Error().stack.split("\n").slice(2, 7).map((x) => x.replace(/.*editor\//, "").trim()).join(" < "); unsaved = v; } });
    app.newDocument = async () => { within(() => app.load({ docId: `${docId}-new`, path: null, name: "Untitled", doc: N.doc.create(null, [N.title.create(), N.paragraph.create()]), meta: {}, settings: {}, references: [], review: { comments: {} }, imported: {} })); app.dirty = false; };
    return app;
  }
  connect(url) {
    if (this.down) throw new Error("no network");
    const s = this.w.fate ? through(this.w.fate)(url) : new WebSocket(url);
    this.sockets.add(s);
    return s;
  }
  drop() { this.down = true; for (const s of this.sockets) { const { onclose } = s; try { s.onmessage = null; s.close(); } catch { /* not open yet */ } onclose?.({ code: 1006 }); } this.sockets.clear(); }
  back() { this.down = false; this.app.live?.live.retryNow(); }
  get live() { return this.app.together.state === "live" && this.app.live === this.app.together.session; }
  get doc() { return this.app.state.doc; }
  // Opened from the shared file, as File ▸ Open does
  open() {
    const f = clone(this.w.files.get(this.w.file)), app = this.app, tr = this.w.track(app.docId);
    within(() => app.loadResult({ docId: app.docId, path: this.w.file, name: "Birch", pandoc: f.pandoc, review: f.review, references: f.references, settings: f.settings, stamp: f.stamp, base: f.mark }, false));
    tr.kept.set(f.mark, f);
    this.w.has(tr, f.saved);
  }
  // prose stops, and is opened again: with its last recovery copy, or the file where there's none
  async crash() {
    const { app, w } = this, s = app.together.session, copy = w.recovery.get(app.docId);
    this.drop();
    if (s) { s.hooks = {}; s.end("killed"); }
    app.together.session = null;
    w.stopped.add(app.docId);
    for (const x of ["baseDispatch"]) app[x] = () => {};
    this.crashes++;
    const docId = `${this.key}-${this.name}-${this.crashes}`, left = w.hidden.get(app.docId);
    if (left) { w.hidden.delete(app.docId); w.hidden.set(`left ${app.docId}`, left); }
    this.app = this.editor(docId);
    this.watch?.(this.app);
    this.down = false;
    if (!copy) { this.open(); return null; }
    const tr = w.track(docId);
    tr.line = copy.line;
    tr.both = copy.both;
    if (copy.kept) tr.kept.set(copy.payload.shared.base, copy.kept);
    const { payload } = copy;
    within(() => this.app.loadResult({ docId, path: copy.path, name: copy.name, pandoc: payload.pandoc, review: payload.review, references: payload.references, settings: payload.settings, stamp: payload.shared.stamp, base: payload.shared.base }, true));
    return payload.live || null;
  }
}

// 4. One life. "" if nothing went wrong
export async function lifecycle(seed, { fate = null, rough = !!fate, relay, say = null, stats = {}, turns = 26 } = {}) {
  const r = random(seed), key = `w${seed}#`, w = Object.assign(new World({ relay, key }), { fate }), wrong = w.wrong, count = (k, n = 1) => { stats[k] = (stats[k] || 0) + n; };
  worlds.set(key, w);
  world ??= w;
  let n = 300, stage = "before";
  let everSeen = new Set(), byTurns = null;
  const touched = new Set(), struck = new Set(), every = new Set(), out = new Set(), excused = new Set(), told = [];
  const tell = (what) => { told.push(what); say?.(`${seed} ${what}`); };
  const watch = (app) => {
    const goes = app.baseDispatch.bind(app);
    app.baseDispatch = (tr) => {
      const had = tr.docChanged && !tr.getMeta("collab$") && !app.bringing ? lettersIn(app.state.doc) : null, done = goes(tr);
      if (!had) return done;
      const now = lettersIn(app.state.doc), stands = standing(app.state.doc);
      for (const c of now.keys()) if (stands.has(c)) struck.delete(c); else struck.add(c);
      for (const c of had.keys()) if (!now.has(c)) { out.add(c); touched.add(c); }
      for (const c of now.keys()) if (!had.has(c)) { out.delete(c); every.add(c); touched.add(c); }
      return done;
    };
  };
  const word = () => { n += 4; return letters(n, 4); };
  const people = ["Ann", "Ben"].map((name) => { const x = new Person(w, name, key); x.watch = watch; return x; });
  const [ann, ben] = people;
  const lot = Object.entries(KINDS.letters).flatMap(([name, [often, run]]) => Array(Math.ceil(often * 2)).fill([name, run]));
  // (a text as it's written, marks and all: for `say`)
  const show = (doc) => { const o = []; doc.descendants((m) => { if (m.isText) o.push(m.marks.length ? `[${m.marks.map((k) => `${{ insertion: "+", deletion: "-" }[k.type.name] || "~"}${(k.attrs.author || "")[0] || ""}`).join("")} ${m.text}]` : m.text); else if (m.isTextblock) o.push(" | "); return true; }); return o.join(""); };
  const act = async (x) => { const [name, run] = r.pick(lot); tell(`${x.name}: ${name}`); await run(x.app, r, word); await sleep(0); };
  const errors = [], error = console.error;
  console.error = (...x) => errors.push(x.map((y) => y?.stack || String(y)).join(" "));
  const both = () => people.every((x) => x.live);
  const settle = async (what) => {
    for (const x of people) if (x.down) x.back();
    await until(() => people.every((x) => !x.app.together.session || (x.live && !x.app.live.waiting && !x.app.live.back)) && (!both() || (ann.app.live.live.version === ben.app.live.live.version && ann.app.live.live.last === ben.app.live.live.last && people.every((x) => x.app.live.other && !x.app.live.other.left))),
      () => `${what}: everything there: ${JSON.stringify(people.map((x) => [x.name, x.app.together.state, x.app.live?.live.status, x.app.live?.version, x.app.live?.live.version, x.app.live?.live.last, x.app.live?.unsent, x.app.live?.inbox.length, x.app.live?.held, x.app.live?.back, x.app.live?.sending, x.app.live?.shut, x.app.live?.keeper]))}`, 20000);
  };
  const check = async (what) => {
    stage = what;
    await settle(what);
    if (both()) {
      const apps = people.map((x) => x.app), unlike = differences(apps);
      for (const d of unlike) wrong.push(`${what}: ${d}`);
      const keepers = people.filter((x) => x.app.live.starter);
      if (keepers.length !== 1) await until(() => people.filter((x) => x.app.live?.starter).length === 1, () => `${what}: one of them has the duties: ${people.map((x) => { const l = x.app.live; return l ? `${x.name} is ${l.live.me.slice(0, 5)}, keeper ${l.keeper?.slice(0, 5)}, taking ${l.taking}, shut ${l.shut} ${l.closing}, busy ${l.busy}, ${l.live.status.state}, there ${l.here.map((h) => h.id.slice(0, 5))}, sees keeper ${Date.now() - l.keeperSeen} ago, inbox ${l.inbox.map((i) => i.name || "batch")}, held ${l.held}, paused ${l.paused}, sending ${l.live.flying ? JSON.stringify(l.live.flying.item?.content || l.live.flying).slice(0, 80) : ""}` : x.app.together.state; })}`, 10000);
    }
    everSeen = new Set(every);
    const had = lettersIn(ann.doc), stand = standing(ann.doc);
    if (say) for (const x of people) tell(`   ${x.name} has ${show(x.doc)}`);
    for (const x of people) { const s = standing(x.doc); for (const c of lettersIn(x.doc).keys()) if (!s.has(c)) struck.add(c); }
    const noted = JSON.stringify([ann.app.comments.data(), ben.app.comments.data()]), dropped = JSON.stringify(people.map((x) => x.app.sharing.dropped || []));
    if (both()) for (const c of every) {
      const many = had.get(c) || 0;
      if (many > 1) excused.add(c);   // (its old words and its new ones: each of you can take one of them out)
      if (stand.get(c) > 1) { count("letters there twice"); tell(`${what}: ${c} ${many} times`); }
      if (!many && noted.includes(c)) { if (!out.has(c)) count("letters in a note, their place gone"); excused.add(c); continue; }
      if (!many && struck.has(c)) continue;   // (crossed out by someone, then gone with what it was in)
      if (!many && dropped.includes(c)) { if (!out.has(c)) count("letters asked about, their place gone"); excused.add(c); continue; }
      if (!many && !out.has(c) && !excused.has(c)) { count("letters gone"); count(`letters gone, seed ${seed}: ${what}`); excused.add(c); tell(`${what}: ${c} is gone`); }
      if (many && out.has(c)) count("letters back that someone took out");
    }
  };
  const session = async (x) => { await until(() => x.live || x.app.together.state === "ended", () => `${x.name} in: ${x.app.together.state} ${JSON.stringify(x.app.live?.live.status)}`, 20000); return x.live; };
  const start = async (x) => { tell(`${x.name} starts`); await x.app.together.start(); await session(x); };
  const joins = async (x, y, how) => {
    tell(`${x.name} joins ${how}`);
    if (say) { tell(`   ${x.name} had ${show(x.doc)}`); tell(`   the file: ${show(pandocToDoc(clone(w.files.get(w.file)).pandoc).doc)}`); tell(`   ${y.name} has ${show(y.doc)}`); }
    if (how === "by a link") {
      const link = await y.app.together.link();
      const got = await x.app.together.joinLink(link);
      tell(`the link: ${got} ${asked.slice(-3)} ${JSON.stringify(y.app.together.door?.live.status ?? null)}`);
    } else {
      await until(async () => (await x.app.together.look()), `${y.name}'s invitation`, 20000);
      await x.app.together.join();
    }
    count(`joined ${how}`);
    if (!(await session(x))) { if (rough) throw new Error(`never came: ${x.name} into it ${how}: ${x.app.together.why}`); wrong.push(`${x.name} didn't join ${how}: ${x.app.together.why} ${x.app.together.state} ${x.app.together.said} ${asked.slice(-2)}`); return false; }
    return true;
  };
  try {
    ann.app = ann.editor(`${key}-Ann`, { doc: startDoc(), settings: { id: "paper-1" }, references: [] });
    for (const c of lettersIn(ann.doc).keys()) every.add(c);
    everSeen = new Set(every);   // (what it begins with is nobody's: without the relay the first check may be of two who never met)
    watch(ann.app);
    ann.app.path = w.file;
    await ann.app.save(false);
    ben.app.baseDispatch = ben.app.baseDispatch.bind(ben.app);
    ben.open();
    watch(ben.app);
    stage = "starting";
    let [a, b] = r.chance(0.5) ? [ann, ben] : [ben, ann];
    const done = () => { count("lives"); return wrong.join("\n"); };
    // (the relay is gone for good: what each goes on writing is kept, and they're back to taking turns with the file)
    // over: it ended with something of someone's not in the file, on a network that kept going: the same, by turns
    const alone = async (over = false) => {
      const last = people.map((x) => x.app.together.has()), agreed = last[0]?.s === last[1]?.s ? last[0]?.ring.find((x) => x.version === Math.min(...last.map((h) => h.v)))?.doc : null;
      count(over ? "ended by turns" : "the relay gone for good");
      if (!over) {
        tell("the relay is gone");
        for (const x of people) x.drop();
        for (let j = 2 + r.below(5); j >= 0; j--) await act(r.pick(people));
      } else {
        for (const x of people) if (x.app.live) { x.app.live.end("left"); x.app.together.state = "ended"; }
        w.hidden.clear();   // (a day old, for whoever meets one: prose/live.py)
      }
      for (const x of over ? [] : people) { await until(() => x.app.together.state === "away", () => `${x.name} is away: ${x.app.together.state}`); x.app.live.awayAt = Date.now() - LONG.minutes * 60000 - 1000; x.app.together.tick(); }
      const [x, y] = r.chance(0.5) ? [ann, ben] : [ben, ann], texts = people.map((g) => g.doc), had = texts.map(standing), words = (m) => [...m.keys()].filter((c) => c >= letter(0));
      // (a prose that stopped has the session's text from where it came back only: what the file has from before that is read
      // against the version of the file both know, as without a session, and may be there twice, tracked)
      const inFile = w.files.get(w.file).saved?.both?.v ?? null, short = inFile !== null && people.some((g) => !g.app.together.has()?.ring.some((h) => h.version <= inFile));
      const asks = people.some((g) => g.app.sharing.undone().length);   // (someone's changes taken back out: a save asks, and may bring them in again)
      for (const g of over ? [x, y, x] : [x, y]) if (!(await g.app.save(false))) wrong.push(`${stage}: ${g.name}'s save: ${g.app.together.said} ${asked.slice(-2)}`);
      for (const g of people) if (g.app.live || !["ended", "alone"].includes(g.app.together.state)) wrong.push(`${stage}: ${g.name} is still in it: ${g.app.together.state}`);
      const f = lettersIn(pandocToDoc(clone(w.files.get(w.file)).pandoc).doc), said = JSON.stringify(people.map((g) => [g.app.comments.data(), g.app.sharing.dropped || []]));
      const lack = words(had[0]).filter((c) => had[1].has(c) && !f.has(c) && !said.includes(c));
      if (lack.length) wrong.push(`${stage}: in both their texts, and not in the file: ${lack.join("")}`);
      // (nor anything there twice that was once with each who had it. In a paragraph one of them has written in since,
      // Combine may read what's left of it as a new one, and keeps both: said in a note on it, mostly. Counted, and
      // seldom: lifecycles.test.mjs. One neither has touched is never there twice)
      const end = pandocToDoc(clone(w.files.get(w.file)).pandoc).doc, now = standing(end), twice = words(now).filter((c) => now.get(c) > Math.max(...had.map((m) => m.get(c) || 0), 1));
      // (its text and marks, and whether it's run together with the one before or after by a deletion that waits)
      const cut = (n) => !!n?.marks.some((m) => m.type.name === "deletion"), run = (x, y) => !!(x && y) && cut(x.lastChild) && cut(y.firstChild);
      const where = (doc, c) => { const out = []; doc.descendants((n, _, above, i) => { if (n.isTextblock && n.textContent.includes(c)) out.push([run(above.maybeChild(i - 1), n), show(N.doc.create(null, n)), run(n, above.maybeChild(i + 1))].join()); return !n.isTextblock; }); return out.join("|"); };
      const untouched = asks || short ? [] : twice.filter((c) => !agreed || texts.every((d) => where(d, c) === where(agreed, c)));
      if (twice.length) count("a paragraph written in, twice");
      if (untouched.length) wrong.push(`${stage}: in the file twice, and neither had touched it: ${untouched.join("")}\n  ${[agreed, ...texts, end].map((d) => d && show(d)).join("\n  ")}`);
      for (const g of people) { const mine = words(had[people.indexOf(g)]).filter((c) => !everSeen.has(c) && !f.has(c) && !said.includes(c)); if (mine.length) wrong.push(`${stage}: ${g.name} wrote it meanwhile, and it isn't in the file: ${mine.join("")}`); }
      // (one left by a prose that stopped is nobody's to take away here: with no relay to ask, it may be a live one. It's passed
      // over in two days, or taken away by whoever tries it: the relay has no such session)
      await until(() => ![...w.hidden.keys()].some((k) => !k.startsWith("left ")), "no invitation left", 2000).catch(() => wrong.push(`${stage}: ${w.hidden.size} invitations left`));
    };
    byTurns = b.app.path ? alone : null;
    if (r.chance(0.3)) await act(a);
    await start(a);
    if (!a.live) throw new Error(`${a.name} didn't start: ${a.app.together.said} ${asked.slice(-2)}`);
    const linked = r.chance(0.25);
    if (r.chance(0.5)) for (let i = r.below(5); i >= 0; i--) await act(a);
    if (r.chance(0.3)) { if (linked) b.app.dirty = false; else { for (let i = r.below(4); i >= 0; i--) await act(b); count("joined with something unsaved"); } }
    stage = "joining";
    if (linked) b.app.dirty = false;
    await joins(b, a, linked ? "by a link" : "from the file");
    if (!linked) await check("joined");
    for (let i = 0; i < turns; i++) {
      stage = `turn ${i}`;
      const x = r.pick(people), y = x === ann ? ben : ann, k = r.below(100);
      const file = x.app.live?.file;
      if (k < 66 || !both()) { if (!both()) await settle(stage); await act(x); if (r.chance(0.3)) await sleep(r.below(8)); }
      // (rough: the relay may be stopped over and over as it's asked. They're told, and the rest of the life sees that nothing's lost by it)
      else if (k < 72) { tell(`${x.name} saves`); const at = x.app.save(false); if (r.chance(0.5)) await act(y); const res = await at; count(res ? "saves" : "saves not made"); if (!res && !(rough && x.app.together.said.startsWith("Not saved yet"))) wrong.push(`${stage}: ${x.name}'s save: ${x.app.together.said}`); if (file) { await settle(stage); } }
      else if (k < 79) {
        // (gone for a moment, or long enough: both of them at times)
        const long = r.chance(0.4), gone = r.chance(0.25) ? people : [x];
        tell(`${gone.map((g) => g.name)} away${long ? " for long" : ""}`);
        count(long ? "long times away" : "short times away");
        for (const g of gone) g.drop();
        for (let j = 1 + r.below(5); j >= 0; j--) await act(r.pick(people));
        if (long) { await sleep(5); for (const g of gone) if (g.app.live) g.app.live.awayAt = Date.now() - LONG.minutes * 60000 - 1000; } else if (r.chance(0.3)) await sleep(30);
        for (const g of gone) g.back();
        await check(`${stage}, back${long ? " after long" : ""}`);
        for (const g of gone) if (long && [...g.app.sharing.merges.values()].some((m) => m.quiet && m.on)) count("came back tracked");
      } else if (k < 83) { tell(`${x.name} switches Track Changes`); x.app.run("trackToggle"); await settle(stage); }
      else if (k < 87) {
        tell("someone outside saves the file");
        const f = clone(w.files.get(w.file)), { doc, meta } = pandocToDoc(f.pandoc), at = [];
        doc.forEach((c, pos) => { if (c.type === N.paragraph && !c.marks.length) at.push(pos + 1); });   // (one that waits to be deleted isn't written in)
        if (!at.length) continue;
        const add = word(), tr = new Transform(doc);
        tr.insert(r.pick(at), schema.text(add));
        for (const c of add) every.add(c);
        tell(`   the file: ${show(doc)}\n   Cleo's: ${show(tr.doc)}`);
        w.put(w.file, { ...f, pandoc: docToPandoc(tr.doc, meta, {}) }, { id: `v${++w.n}`, line: [f.saved.id, ...f.saved.line], by: "Cleo", ...(f.saved.both ? { both: f.saved.both } : {}) }, "Cleo");
        // (whoever joined by a link has no file to save: only while the other's cut off can they have the duties)
        await until(() => people.some((g) => g.app.live?.starter && g.app.live.file), "someone with the file has the duties", 20000);
        const saver = people.find((g) => g.app.live.starter && g.app.live.file);
        await act(y);
        let put = await saver.app.save(false);
        // (not connected that moment, or the duties just moved: saved again, as it says)
        for (let j = 0; j < 6 && rough && !put; j++) { await sleep(300); for (const g of people) g.app.live?.live.retryNow(); put = await (people.find((g) => g.app.live?.starter && g.app.live.file) || saver).app.save(false); }
        if (!put) wrong.push(`${stage}: the save after Cleo's: ${saver.app.together.said} ${asked.slice(-2)}`);
        await check(`${stage}, someone outside's changes in`);
        count("saves by someone outside");
        // (someone a cut has just put out of it has them from the file, by turns: alone() sees to that)
        // (nor does whoever's left in it have them, where the one who saved was cut off just then and went on by themselves)
        for (const g of rough ? people.filter((o) => o === saver || (o.app.live && saver.app.live)) : people) { const has = lettersIn(g.doc), said = JSON.stringify([g.app.comments.data(), people.map((o) => o.app.sharing.dropped || [])]);   // (words that can't go in are asked about: sharing.js)
          for (const c of add) if (!has.has(c) && !out.has(c) && !said.includes(c)) wrong.push(`${stage}: ${g.name} hasn't what Cleo wrote (${c})`); }
      } else if (k < 92 && !linked) {
        const copied = r.chance(0.7);
        tell(`${x.name}'s prose stops${copied ? ", a copy kept" : ""}`);
        count("crashes");
        if (copied) { x.app.recoveredRev = null; x.app.dirty = true; if (!(await x.app.writeRecovery())) wrong.push(`${stage}: no recovery copy`); } else w.recovery.delete(x.app.docId);
        if (r.chance(0.6)) { touched.clear(); if (r.chance(0.5)) x.drop(); for (let j = r.below(4); j >= 0; j--) await act(x); for (const c of touched) excused.add(c); }
        if (!copied) for (const c of lettersIn(x.doc).keys()) excused.add(c);
        const live = await x.crash(), long = r.chance(0.3);
        if (r.chance(0.5)) await act(y);
        if (r.chance(0.3)) await until(() => y.app.live?.starter, `${y.name} has the duties`, 20000);
        if (live) {
          if (long) live.t = 1;
          if (!(await x.app.together.recovered(live))) { wrong.push(`${stage}: ${x.name} didn't come back: ${x.app.together.why} ${x.app.together.state} ${w.hidden.size} ${asked.slice(-2)} ${x.app.together.said}`); break; }
          count("came back after a crash");
        } else await joins(x, y, "from the file");
        await check(`${stage}, back after a crash`);
      } else if (!linked) {
        tell(`${x.name} leaves`);
        const was = x.app.live.starter;
        x.others = x.app.live.others;
        if (!(await x.app.together.leave())) wrong.push(`${stage}: ${x.name} couldn't leave`);
        count(was ? "handed over" : "left");
        await until(() => y.app.live?.starter, () => `${y.name} has the duties: ${y.app.live?.keeper} ${y.app.together.state} ${y.app.together.why}; ${x.app.together.why} ${JSON.stringify(x.others)}`, 20000);
        await until(async () => w.hidden.size === 1, () => `one invitation: ${w.hidden.size}`, 20000);
        // (gone from the relay that moment: it's an ordinary document with something unsaved, and says so)
        if (!rough && x.app.dirty) wrong.push(`${stage}: ${x.name} left with something unsaved (${was ? "had" : "hadn't"} the duties; ${x.app.together.said}):\n  ${show(x.doc)}\n  ${show(pandocToDoc(clone(w.files.get(w.file)).pandoc).doc)}\n  ${show(y.doc)}`);
        if (r.chance(0.4)) for (let j = r.below(4); j >= 0; j--) await act(x);
        await act(y);
        await joins(x, y, "from the file");
        await check(`${stage}, back again`);
      }
    }
    await check("at the end");
    if (!linked && r.chance(0.12)) { stage = "the relay gone"; await alone(); return done(); }
    stage = "ending";
    const last = r.pick(people);
    const a0 = people.find((x) => x.app.live?.starter)?.name;
    tell(`${last.name} ends it`);
    let ended = await last.app.together.end();
    // (a bad network: the duties move about, and the other's save asked about: pressed again, as anyone would)
    for (let j = 0; j < 3 && rough && !ended && last.app.live; j++) ended = await last.app.together.end();
    await until(() => people.every((x) => !x.app.live && x.app.together.state === "ended"), () => `both out of it (${last.name} ended it: ${ended}; the duties: ${a0}): ${people.map((x) => `${x.name} ${x.app.together.state} ${x.app.live?.why} keeps ${x.app.live?.starter} going ${x.app.live?.going} shut ${x.app.live?.shut} dirty ${x.app.dirty} ${x.app.live?.live.status.state} ${JSON.stringify(x.app.together.said)}`)} ${asked.slice(-2)}`, 20000);
    // (the file is what both have, and it's saved for both)
    if (rough) await until(() => !people.some((x) => x.app.dirty), "saved", 2000).catch(() => {});
    if (rough && linked && a.app.dirty) { count("ended by turns"); if (!(await a.app.save(false))) wrong.push(`the end: ${a.name}'s save`); return done(); }
    // (or saved, with something in it the other never got before the cut: their prose sees the file has changed)
    const news = async () => { for (const x of people) if ((await x.app.sharing.lookNow())?.state !== "same") return true; return false; };
    if (rough && !linked && (people.some((x) => x.app.dirty) || await news())) { await alone(true); return done(); }
    const f = w.files.get(w.file), same = (x) => plain(clone(x));
    for (const x of people) {
      // (cut off as it ended, whoever came by a link has no file to take turns with: what they wrote is theirs still,
      // unsaved, and they're told it's over: writetogether.test.mjs)
      if (rough && linked && x === b && x.app.dirty && x.app.together.why !== "closed" && /everything you wrote|You have everything up to then/.test(x.app.together.said)) { count("ended with words of the one who came by a link"); continue; }
      if (linked && x === b) { if (JSON.stringify(x.doc.toJSON()) !== JSON.stringify(a.doc.toJSON())) wrong.push(`the end: ${x.name}'s text isn't ${a.name}'s (${x.app.dirty ? "unsaved" : "saved"}, ${x.app.together.why}, “${x.app.together.said}”; ${last.name} ended it)\n  ${show(x.doc)}\n  ${show(a.doc)}`); continue; }
      const now = x.app.payload(x.doc);
      if (same(now.pandoc) !== same(f.pandoc)) wrong.push(`the end: the file isn't what ${x.name} has (saved by ${f.by}, ${f.stamp}; ${last.name} ended it; the duties: ${a0}):\n  ${show(x.doc)}\n  ${show(pandocToDoc(clone(f.pandoc)).doc)}`);
      // (the card of a comment whose words are all gone, too: one place for everyone, livesession.js placeCards)
      if (same(now.review) !== same(f.review)) wrong.push(`the end: the file's comments aren't ${x.name}'s`);
      if (x.app.dirty) wrong.push(`the end: something unsaved at ${x.name}'s: ${x.app.why} (the duties: ${a0}; ${x.app.together.said})`);
      const seen = await x.app.sharing.lookNow();
      if (seen?.state !== "same") wrong.push(`the end: ${x.name}'s prose thinks the file is ${seen?.state}`);
      if (x.app.sharing.model().line) { const { text } = x.app.sharing.model().line; if (!/ended writing together|came in as tracked|came in with/.test(text) && !/Everything is in/.test(text)) tell(`line: ${text}`); }
    }
    await until(() => !w.hidden.size, "no invitation left", 2000).catch(() => {});
    if (w.hidden.size) wrong.push(`the end: ${w.hidden.size} invitations left: ${JSON.stringify([...w.hidden].map(([k, x]) => [k, x.sid, x.text.slice(0, 200)]))} ${people.map((x) => [x.app.docId, x.app.together.sid])}`);
    if (/"key"|clientID|prose-live/.test(JSON.stringify([...w.files.values()]))) wrong.push("the end: something of the session in the file");
    for (const x of people) if (x.app.state.plugins.some((q) => /collab|gentle/.test(q.key))) wrong.push(`the end: ${x.name}'s editor still has the session's parts`);
    count("lives");
  } catch (e) {
    // (rough: someone left alone in it, or shut out, by a cut at the wrong moment. They're told, and it's by turns again:
    // counted, and nothing's lost by it)
    if (rough && !wrong.length && byTurns && /^never came/.test(e.message)) {
      tell(`${stage}: ${e.message}`);
      try { stage = `${stage}, then by turns`; await byTurns(true); count("lives"); } catch (e2) { wrong.push(`${stage}: ${e2.stack}`); }
    } else wrong.push(`${stage}: ${e.stack}`);
  } finally {
    wrong.push(...errors.filter((x) => !/no Python here/.test(x)));
    console.error = error;
    for (const x of people) { x.app.live?.end("test over"); x.drop(); }
    worlds.delete(key);
    if (wrong.length && !say) wrong.push(`what happened: ${told.filter((x) => !/ times$| is gone$/.test(x)).join("; ")}`);
  }
  return wrong.join("\n");
}

// 5. Many, a process of its own (lifecycles.test.mjs starts several): `node tests/lifecycles.mjs <port> <first seed> <how
// many> <options>` says {wrong: [[seed, what]], stats} at the end. bad: a network that delays, doubles and loses messages,
// and cuts connections in the middle of one. say: what happens, as it does
if (process.argv[1]?.endsWith("lifecycles.mjs") && process.argv[2]) {
  const [port, from, many, given] = process.argv.slice(2), { say, bad, atOnce = 1, ...options } = JSON.parse(given || "{}"), stats = {}, wrong = [];
  process.stdin.on("end", () => process.exit(1)).on("error", () => process.exit(1)).resume();
  const r = random(Number(from)), line = bad ? await wire(Number(port)) : null;
  const fate = bad ? (m) => (r.chance(0.02) ? [] : r.chance(0.04) ? [[m, 0], [m, r.below(12)]] : [[m, r.chance(0.3) ? r.below(15) : 0]]) : null;
  if (bad) { line.cutAfter = () => (r.chance(0.3) ? 1500 + r.below(60000) : Infinity); setInterval(() => { if (r.chance(0.5)) line.cut(); }, 400).unref(); }
  let next = Number(from);
  const one = async () => {
    while (next < Number(from) + Number(many)) {
      const seed = next++, what = await lifecycle(seed, { ...options, fate, stats, relay: `ws://127.0.0.1:${line ? line.port : port}`, say: say ? console.log : null });
      if (what) wrong.push([seed, what.slice(0, 6000)]);
    }
  };
  await Promise.all(Array.from({ length: atOnce }, one));
  process.stdout.write(`\n${JSON.stringify({ wrong, stats })}\n`, () => process.exit(0));
}
