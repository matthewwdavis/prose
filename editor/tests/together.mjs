// Several editors on one document, with no window and no network, for tests of what happens when people
// change it at once: the document's own schema, history, Track Changes and comments (the real Comments,
// comments.js), prosemirror-collab, and a small stand-in for whatever puts their changes in order.
//
//   const room = new Room({ doc, threads, people: ["Ann", "Ben"], plugins: () => [...], track: false });
//   const [ann, ben] = room.people;
//   ann.type(12, "new ");  ann.comments.post("c1", "Yes.");  ben.undo();
//   ben.send();  ann.fetch(1);              // (a few at a time, in any order)
//   room.settle();                          // everything sent and fetched
//   assert.deepEqual(room.differences(), []);
//
// randomSession(seed, options) does it at random and says what went wrong, if anything did ("" if
// nothing); options.actions adds to what people do or replaces it. The same seed is the same session.
// `node tests/together.mjs <seed>` tells one session's story, step by step.

import { EditorState, TextSelection } from "prosemirror-state";
import { Step } from "prosemirror-transform";
import { toggleMark, splitBlock, joinBackward } from "prosemirror-commands";
import { history, undo, redo } from "prosemirror-history";
import { collab, sendableSteps, receiveTransaction, getVersion } from "prosemirror-collab";
import { suggestChanges, enableSuggestChanges } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "../src/schema.js";
import { authorPlugin } from "../src/track.js";
import { recordChanges } from "../src/trackrecord.js";
import { commentAnchorsPlugin, anchorsKey, detachedOf, commentSpans, undoMove } from "../src/anchors.js";
import { threadsOf } from "../src/threads.js";

// (comments.js draws its cards on a page: here there's none, and it only keeps the comments)
const element = () => ({ querySelectorAll: () => [], querySelector: () => null, appendChild() {}, style: {} });
globalThis.document ??= { createElement: element, head: element() };
globalThis.location ??= { pathname: "/ui/index.html", search: "" };
globalThis.CSS ??= { escape: (s) => s };
const { Comments } = await import("../src/comments.js");

const N = schema.nodes;

// A step as it's sent. (prosemirror-transform 1.12.5 writes the reverse of some mark changes, common with Track
// Changes on, as a set of changes within a set, which it then refuses to read: "Invalid JSON for MarkSetStep".
// Whatever sends steps for real needs this too)
export function stepJSON(step) {
  const json = step.toJSON(), flat = (s) => (s.stepType === "markSet" ? s.steps.flatMap(flat) : [s]);
  return json.stepType === "markSet" ? { ...json, steps: flat(json) } : json;
}

// 1. The order of changes: a numbered list. Changes are taken only from someone who has all of it so far, as
// a relay takes them; they're kept as text, so what isn't in a step's JSON is lost here too
export class Authority {
  constructor() { this.list = []; }
  get length() { return this.list.length; }
  append(expected, steps, who) {
    if (expected !== this.list.length) return false;
    for (const s of steps) this.list.push({ who, step: JSON.stringify(s) });
    return true;
  }
  after(version, most = Infinity) { return this.list.slice(version, version + most); }
}

// 2. One person's editor
export class Person {
  constructor({ name, authority, doc, detached = [], plugins = [], track = false, log = null }) {
    Object.assign(this, { name, authority, log });
    this.state = EditorState.create({ doc, plugins: [history(), suggestChanges(), authorPlugin(() => name), commentAnchorsPlugin(), ...plugins, collab({ clientID: name })] });
    // (where the comments on no words are goes to someone who joins beside the document: it isn't in it)
    if (detached.length) this.state = this.state.apply(this.state.tr.setMeta(anchorsKey, { saved: detached }));
    const me = this;
    this.told = [];   // (what the status bar said)
    this.asked = new Set();   // (the comments a change of your own was to take something from, whether or not it could yet)
    const raw = (tr) => { for (const { op } of tr.getMeta("rebased") === undefined ? tr.steps : []) if (op && ["unsay", "remove", "put"].includes(op.do)) me.asked.add(op.id); me.state = me.state.apply(tr); me.comments?.follow(tr); };
    const dispatch = recordChanges(raw, () => name);
    this.view = { get state() { return me.state; }, dom: { isConnected: false }, focus() {}, coordsAtPos: () => ({ top: 0, bottom: 0 }), dispatch(tr) { dispatch.call(me.view, tr); } };
    this.comments = new Comments({ view: this.view, docId: "x", author: () => name, me: () => ({ name, id: `id-${name}` }), markDirty() {}, rawDispatch: raw, flash: (line) => me.told.push(line) }, element());
    if (track) enableSuggestChanges(this.state, raw);
  }

  dispatch(tr) { this.view.dispatch(tr); }
  run(command) { return command(this.state, (tr) => this.dispatch(tr)); }
  undo() { return this.run(undo); }
  redo() { return this.run(redo); }
  select(from, to = from) { this.dispatch(this.state.tr.setSelection(TextSelection.create(this.state.doc, from, to))); }
  // (typed over what's selected, as the editor does it)
  type(text, from = this.state.selection.from, to = from) { this.select(from, to); this.dispatch(this.state.tr.insertText(text)); }

  // What you've done that the others haven't been sent. false: someone else's came first, fetch those
  send() {
    const mine = sendableSteps(this.state);
    return !mine || this.authority.append(mine.version, mine.steps.map(stepJSON), this.name);
  }

  fetch(most = Infinity) {
    const got = this.authority.after(getVersion(this.state), most);
    if (!got.length) return false;
    this.dispatch(receiveTransaction(this.state, got.map((x) => Step.fromJSON(schema, JSON.parse(x.step))), got.map((x) => x.who), { mapSelectionBackward: true }));
    return true;
  }

  get behind() { return getVersion(this.state) < this.authority.length || !!sendableSteps(this.state); }
}

export class Room {
  constructor({ doc = sampleDoc(), threads = sampleThreads(), people = ["Ann", "Ben"], plugins = () => [], track = false, log = null } = {}) {
    this.authority = new Authority();
    this.log = log;
    // (the document as the one who starts has it open; the others get a copy)
    const first = new Person({ name: people[0], authority: this.authority, doc });
    first.comments.load({ comments: threads });
    this.start = first.state.doc;
    const text = JSON.stringify(this.start.toJSON()), detached = JSON.stringify([...detachedOf(first.state)]);
    this.people = people.map((name) => new Person({ name, authority: this.authority, doc: schema.nodeFromJSON(JSON.parse(text)), detached: JSON.parse(detached), plugins: plugins(name), track, log }));
  }

  settle() {
    for (let i = 0; i < 1000 && this.people.some((p) => p.behind); i++) for (const p of this.people) { p.fetch(); this.log?.(`${p.name} settles`, p, this); p.send(); }
    if (this.people.some((p) => p.behind)) throw new Error("never settled");
  }

  // How the copies differ (once settled, they shouldn't): the text and marks, the comments with all that's
  // kept of deleted ones, where the detached ones are, and what would be saved
  differences() {
    const of = (p) => {
      const { attrs, ...text } = p.state.doc.toJSON();
      return { text, "document's own": { ...attrs, comments: null }, comments: threadsOf(p.state.doc), detached: [...detachedOf(p.state)].sort((a, b) => (a[0] < b[0] ? -1 : 1)), saved: p.comments.data() };
    };
    const [a, ...rest] = this.people.map(of), out = [];
    rest.forEach((b, i) => { for (const k of Object.keys(a)) { const x = JSON.stringify(a[k]), y = JSON.stringify(b[k]); if (x !== y) out.push(`${k} of ${this.people[0].name} and ${this.people[i + 1].name}:\n  ${x}\n  ${y}`); } });
    for (const p of this.people) { try { p.state.doc.check(); } catch (e) { out.push(`${p.name}'s document: ${e.message}`); } }
    return out;
  }
}

// 3. A document to start from
const on = (...ids) => ids.map((id) => schema.marks.comment.create({ id }));
export function sampleDoc() {
  const t = (s, marks) => schema.text(s, marks);
  return N.doc.create(null, [N.title.create(null, t("Leaf area in birch")),
    N.paragraph.create(null, [t("The "), t("oldest leaves", on("c1")), t(" grow wide in "), t("wet", on("c2", "c3")), t(" summers", on("c3")), t(" and stay small in dry ones.")]),
    N.paragraph.create(null, [t("Roots reach "), t("deeper", on("c4")), t(" than the crown is wide.")]),
    N.paragraph.create(null, [t("We measured each tree twice.")])]);
}
export function sampleThreads() {
  const say = (id, author, text) => ({ id, author, authorId: `id-${author}`, date: "2026-12-01T10:00:00Z", text });
  return { c1: { thread: [say("s1", "Ann", "[s1]"), say("s2", "Ben", "[s2]")], resolved: false }, c2: { thread: [say("s3", "Ben", "[s3]")], resolved: false },
    c3: { thread: [say("s4", "Ann", "[s4]")], resolved: true }, c4: { thread: [say("s5", "Ben", "[s5]")], resolved: false, todo: true } };
}

// 4. At random. mulberry32: the same numbers for the same seed, everywhere
export function random(seed) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const below = (n) => Math.floor(next() * n);
  return { next, below, pick: (list) => list[below(list.length)], chance: (p) => next() < p };
}

// (a stretch of text in one paragraph: {from, to}; most: how long at most)
function stretch(p, r, most = 12) {
  const blocks = [];
  p.state.doc.descendants((n, pos) => { if (n.isTextblock) blocks.push([pos + 1, n.content.size]); return !n.isTextblock; });
  const [start, size] = r.pick(blocks), from = r.below(size + 1);
  return { from: start + from, to: start + Math.min(size, from + r.below(most + 1)) };
}
const somePiece = (p, r) => { const all = [...commentSpans(p.state.doc).values()].map((s) => s.live).filter(Boolean); return all.length ? r.pick(all) : null; };
const someComment = (p, r) => { const ids = Object.keys(p.comments.threads); return ids.length ? r.pick(ids) : null; };
const someOwn = (p, r, first = true) => {
  const all = Object.entries(p.comments.threads).flatMap(([id, t]) => t.thread.slice(first ? 0 : 1).filter((m) => p.comments.mine(m)).map((m) => [id, m.id]));
  return all.length ? r.pick(all) : null;
};

// What people do: name → [how often, (person, random, word) => …]. word(): a word never used before, so what
// becomes of it can be followed
export const textActions = {
  type: [10, (p, r, word) => p.type(`${word()} `, stretch(p, r).from)],
  delete: [6, (p, r) => { const { from, to } = stretch(p, r); if (to > from) { p.select(from, to); p.dispatch(p.state.tr.deleteSelection()); } }],
  replace: [4, (p, r, word) => { const { from, to } = stretch(p, r); p.type(word(), from, to); }],
  deleteFar: [1, (p, r) => { const a = stretch(p, r).from, b = stretch(p, r).to; if (a !== b) { p.select(Math.min(a, b), Math.max(a, b)); p.dispatch(p.state.tr.deleteSelection()); } }],
  split: [2, (p, r) => { p.select(stretch(p, r).from); p.run(splitBlock); }],
  join: [2, (p, r) => { p.select(p.state.doc.resolve(stretch(p, r).from).start()); p.run(joinBackward); }],
  bold: [2, (p, r) => { const { from, to } = stretch(p, r); if (to > from) { p.select(from, to); p.run(toggleMark(schema.marks.strong)); } }],
  move: [2, (p, r) => { const { from, to } = stretch(p, r), cut = p.state.doc.slice(from, to); if (to > from) { p.dispatch(p.state.tr.delete(from, to)); const at = stretch(p, r).from; p.dispatch(p.state.tr.replace(at, at, cut)); } }],
};
export const commentActions = {
  "new comment": [4, (p, r, word) => { const { from, to } = stretch(p, r); if (to === from) return; p.select(from, to); if (p.comments.add(r.chance(0.2)) && r.chance(0.85)) p.comments.post(p.comments.active, `[${word()}]`); }],
  reply: [6, (p, r, word) => { const id = someComment(p, r); if (id) p.comments.post(id, `[${word()}]`); }],
  edit: [5, (p, r, word) => { const m = someOwn(p, r); if (m && p.comments.startEdit(...m)) p.comments.saveEdit(m[0], `[${word()}]`); }],
  resolve: [3, (p, r) => { const id = someComment(p, r); if (id) p.comments.resolve(id, r.chance(0.6)); }],
  todo: [2, (p, r) => { const id = someComment(p, r); if (id) p.comments.setTodo(id, r.chance(0.6)); }],
  "delete comment": [3, (p, r) => { const id = someComment(p, r); if (id) p.comments.remove(id); }],
  "delete reply": [2, (p, r) => { const m = someOwn(p, r, false); if (m) p.comments.deleteMessage(...m); }],
  "delete outdated": [1, (p) => { const o = p.comments.outdated(); p.comments.clear([...o.deleted, ...o.resolved], true); }],
  attach: [2, (p, r) => { const id = someComment(p, r), { from, to } = stretch(p, r); if (id && to > from) { p.select(from, to); p.comments.attach(id); } }],
  "type over a comment": [4, (p, r, word) => { const s = somePiece(p, r); if (!s) return; p.type(word(), s.from, s.to); if (r.chance(0.4)) p.dispatch(p.state.tr.insertText(" too")); if (r.chance(0.3)) p.run(undoMove); }],
  "delete a comment's words": [3, (p, r) => { const s = somePiece(p, r); if (s) { p.select(s.from, s.to); p.dispatch(p.state.tr.deleteSelection()); } }],
};
export const historyActions = { undo: [8, (p) => p.undo()], redo: [4, (p) => p.redo()] };

const wordsIn = (p, ids = null) => Object.entries(p.comments.threads).filter(([id]) => !ids || ids.has(id)).flatMap(([, t]) => t.thread.flatMap((m) => [...String(m.text).matchAll(/\[(\w+)\]/g)].map((x) => x[1])));

// One session: what went wrong ("" if nothing). Each does what they like, sends when they like and fetches
// some of what's there; then everything is sent and fetched, everyone takes back all they can, and again.
// - The copies end the same, comments and all (Room.differences).
// - Nothing said in a comment is there twice, or gone unless someone who had it before them took it
//   away; ⌘Z takes away nobody else's words.
// - Every comment is on words, or has a place of its own.
export function randomSession(seed, { people = ["Ann", "Ben"], turns = 40, actions = { ...textActions, ...commentActions, ...historyActions }, log = null, ...options } = {}) {
  const r = random(seed), restore = setClock(r), room = new Room({ people, log, ...options });
  const lot = Object.entries(actions).flatMap(([name, [often, run]]) => Array(often).fill([name, run]));
  const by = new Map(["s1", "s4"].map((w) => [w, "Ann"]).concat(["s2", "s3", "s5"].map((w) => [w, "Ben"]))), taken = new Set(), wrong = [];
  let n = 0;
  const act = (p, name, run) => {
    const before = wordsIn(p);
    const word = () => { const w = `w${++n}`; by.set(w, p.name); return w; };
    p.asked.clear();
    const had = new Map(Object.keys(p.comments.threads).map((id) => [id, wordsIn(p, new Set([id]))]));
    run(p, r, word);
    // (your own words taken back, but kept while someone's answer to them is there: they go when it does)
    for (const id of p.asked) for (const w of had.get(id) || []) if (by.get(w) === p.name) taken.add(w);
    const after = new Set(wordsIn(p));
    for (const w of before) if (!after.has(w)) { if (name === "undo" && by.get(w) !== p.name && !taken.has(w)) wrong.push(`${p.name}'s Undo took ${by.get(w)}'s [${w}]`); taken.add(w); }
    if (log) log(`${p.name}: ${name}`, p, room);
  };
  const check = (when) => {
    room.settle();
    wrong.push(...room.differences().map((d) => `${when}: ${d}`));
    const p = room.people[0], there = wordsIn(p), spans = commentSpans(p.state.doc), off = detachedOf(p.state), said = new Set(there);
    for (const w of said) if (there.filter((x) => x === w).length > 1) wrong.push(`${when}: [${w}] is there twice`);
    for (const w of spoken) if (!said.has(w) && !taken.has(w)) wrong.push(`${when}: ${by.get(w)}'s [${w}] is lost`);
    for (const [id, t] of Object.entries(p.comments.threads)) if (t.thread.length && !spans.has(id) && !off.has(id)) wrong.push(`${when}: the comment ${id} is nowhere`);
  };
  const spoken = new Set(wordsIn(room.people[0]));
  const hear = (p) => { for (const w of wordsIn(p)) spoken.add(w); };
  try {
    for (let i = 0; i < turns; i++) {
      const p = r.pick(room.people);
      act(p, ...r.pick(lot));
      hear(p);
      if (r.chance(0.35)) { const q = r.pick(room.people); q.fetch(1 + r.below(6)); if (log) log(`${q.name} fetches`, q, room); }
      if (r.chance(0.35)) { const q = r.pick(room.people), ok = q.send(); if (log) log(`${q.name} ${ok ? "sends" : "can't send yet"}`, q, room); }
    }
    check("at the end");
    for (const p of room.people) for (let i = 0; i < 200 && p.state["history$"].done.eventCount; i++) { act(p, "undo", (x) => x.undo()); if (r.chance(0.2)) { p.fetch(); p.send(); } }
    check("all taken back");
  } catch (e) { wrong.push(e.stack); } finally { restore(); }
  return wrong.join("\n");
}

// The time and the random part of new ids from the seed too, so a session is the same whenever it's run (the
// time decides what one ⌘Z takes back)
function setClock(r) {
  const Real = globalThis.Date, random = crypto.getRandomValues;
  let t = 1.8e12;
  globalThis.Date = class extends Real { constructor(...at) { if (at.length) super(...at); else super(Date.now()); } static now() { return (t += r.below(3) ? 40 : 700); } };
  crypto.getRandomValues = (to) => { for (let i = 0; i < to.length; i++) to[i] = r.below(2 ** 32); return to; };
  return () => { globalThis.Date = Real; crypto.getRandomValues = random; };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop()) && process.argv[2]) {
  const tell = (what, p) => console.log(what.padEnd(28), JSON.stringify(p.state.doc.textBetween(0, p.state.doc.content.size, "|")), JSON.stringify(Object.fromEntries(Object.entries(p.comments.threads).map(([id, t]) => [id.slice(-4), t.thread.map((m) => m.text).join(" ")]))));
  console.log(randomSession(Number(process.argv[2]), { log: tell }) || "nothing wrong");
}
