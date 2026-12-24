// Writing together: one window's editor joined to a session (liverelay.js carries it, encrypted; the relay keeps
// the changes in order). prosemirror-collab keeps your own changes on top of the ones that have come, makes
// them again after someone else's, and knows which haven't been sent.
//
//   const mine = startSession(app, { relay });            // this window's document, for others to join
//   const hers = joinSession(app, { relay, key });        // mine.key; hers.ready: the document is here
//   mine.leave();
//
// What's in the log, in this order: the document as it was when the session started (as "doc" notes: the text
// with its tracked changes and comments, what else a second editor needs: opened() below), then everyone's steps.
// The starter's prose also says how the settings and Document Info stand when they change ("settings").
//
// So far only the tests and the self-test load this: there's no button for it, and the shipped page can reach
// no relay (index.html's connect-src).

import { collab, sendableSteps, receiveTransaction, getVersion } from "prosemirror-collab";
import { Slice } from "prosemirror-model";
import { Selection, TextSelection } from "prosemirror-state";
import { Mapping, insertPoint } from "prosemirror-transform";
import { start, join, newKey } from "./liverelay.js";
import { stepToSend, stepReceived } from "./livesteps.js";
import { gentlePlugin, gentleHistory, whatsLeft } from "./gentlesteps.js";
import { anchorsKey, detachedOf } from "./anchors.js";
import { xrefMemory } from "./numbering.js";
import { foldRefs } from "./refsstep.js";
import { schema } from "./schema.js";

const PART = 200000;       // characters of the document in one message
const COMPOSING = 20000;   // how long an unfinished é or 漢 holds others' changes back, at most
const AGAIN = 60;          // before trying again what can't go in, or out, just now
const copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const json = (x) => JSON.stringify(x ?? null);

// (live: the connection, where it isn't to be liverelay.js's own: the tests')
export function startSession(app, { key = newKey(), live = null, ...options }) {
  const s = new LiveSession(app, live || start(key, options), true);
  s.key = key;
  const whole = json(asItIs(app)), parts = [];
  for (let i = 0; i < whole.length;) {
    // (never between the two halves of one character: each part is text of its own)
    let end = Math.min(whole.length, i + PART);
    if (end < whole.length && /[\ud800-\udbff]/.test(whole[end - 1])) end--;
    parts.push(whole.slice(i, end));
    i = end;
  }
  parts.forEach((text, i) => s.live.note("doc", { i, of: parts.length, text }));
  s.enter();
  gentleHistory(app.view.state);
  return s;
}

export const joinSession = (app, { key, live = null, ...options }) => new LiveSession(app, live || join(key, options), false);

// The document as someone joining needs it. Its text has the comments and Document Info's own step in it;
// where the comments on no words are, and the numbers of deleted figures, are kept beside it
function asItIs(app) {
  const { state } = app.view;
  return { format: 1, name: app.name, doc: state.doc.toJSON(), detached: [...detachedOf(state)], settings: app.settings, references: app.references,
    meta: { ...app.meta, "prose-xref-numbers": Object.fromEntries(xrefMemory.numbers), "prose-xref-gone": Object.fromEntries(xrefMemory.gone) } };
}

export class LiveSession {
  constructor(app, live, starter) {
    Object.assign(this, { app, live, starter, over: false, why: "", inbox: [], parts: [], sending: false });
    this.ready = new Promise((done) => { this.isReady = done; });
    this.said = json(this.settings());
    live.onNote((n) => this.note(n));
    live.onSteps((batch) => { this.inbox.push(batch); this.go(); });
    live.onStatus((s) => { if (s.state === "stopped") this.end(s.why); else if (s.state === "live") this.go(); });
  }

  // 1. In and out

  // The editor's own state goes on (its history, what's selected, Track Changes on or off), with the two
  // plugins that make it one of several
  enter() {
    const { app } = this, { state } = app.view;
    this.references0 = copy(app.references);
    app.live = this;
    app.view.updateState(state.reconfigure({ plugins: [...state.plugins, gentlePlugin(), collab({ clientID: this.live.me })] }));
    app.buildMenus?.();
    app.refreshUI();
    this.isReady(this);
  }

  // The last part of the document has come: it's opened here as it is, with nothing put right (whoever
  // started has done that), so the next steps find what they were made on
  opened(whole) {
    const { app } = this, s = JSON.parse(whole);
    if (s.format !== 1) return this.end("format");
    app.load({ docId: app.docId, path: null, name: s.name, doc: schema.nodeFromJSON(s.doc), meta: s.meta, settings: s.settings, references: s.references, shared: true });
    app.view.dispatch(app.view.state.tr.setMeta(anchorsKey, { saved: s.detached }).setMeta("addToHistory", false).setMeta("noDirty", true));
    this.enter();
  }

  // (end: for everyone. What's not sent yet goes first, if it can)
  async leave(options) { if (this.over) return; const { live } = this; this.push(); this.end("left", false); await live.close(options); }

  // The document stays as it is here, an ordinary one again: with ⌘Z for your own changes
  end(why, close = true) {
    if (this.over) return;
    Object.assign(this, { over: true, why });
    clearTimeout(this.timer);
    if (close) this.live.stop("closed");
    const { app } = this;
    if (app.live === this) {
      app.live = null;
      const gone = new Set(["collab$", "gentle$"]), { state } = app.view;
      app.view.updateState(state.reconfigure({ plugins: state.plugins.filter((p) => !gone.has(p.key)) }));
      app.buildMenus?.();
      app.refreshUI();
    }
    this.isReady(null);
  }

  // 2. Notes, in the log's order with the steps
  note({ name, data, mine }) {
    if (name === "doc" && !this.starter && this.app.live !== this) {
      this.parts[data.i] = data.text;
      if (this.parts.filter((x) => x !== undefined).length === data.of) this.opened(this.parts.join(""));
    }
    if (name === "settings" && !mine) { this.inbox.push({ settings: data }); this.go(); }
  }

  // 3. Others' changes in, yours out. Held while a word's being composed (é, 漢: taken in the middle of it, the
  // letters go) and while a dialog or a menu is open, which has the place it was opened for in mind
  get held() {
    const { app } = this, { view } = app;
    if (view.composing) { this.composingSince ??= Date.now(); if (Date.now() - this.composingSince < COMPOSING) return "composing"; } else this.composingSince = null;
    return app.asking() ? "asking" : null;
  }

  soon(ms = 0) { if (this.timer || this.over) return; this.timer = setTimeout(() => { this.timer = null; this.go(); }, ms); }

  go() {
    if (this.over || this.app.live !== this) return;
    while (this.inbox.length) {
      if (this.held) return this.soon(AGAIN);
      const batch = this.inbox.shift();
      try { if (batch.settings) this.settled(batch.settings); else this.take(batch); } catch (e) {
        // (a step this prose doesn't know, or that doesn't fit: the copies aren't one document any more)
        console.error("Writing together stopped:", e);
        return this.end("differs");
      }
    }
    this.push();
  }

  take({ steps, clientID }) {
    const { view } = this.app, { state } = view, got = steps.map(stepReceived);
    this.references0 = foldRefs(this.references0, got);
    const tr = receiveTransaction(state, got, steps.map(() => clientID), { mapSelectionBackward: true });
    // (a figure or a cell that was selected and is gone: the library looks for it, and throws)
    if (!(state.selection instanceof TextSelection)) try { void tr.selection; } catch { tr.setSelection(Selection.near(tr.doc.resolve(Math.min(tr.mapping.map(state.selection.from), tr.doc.content.size)))); }
    if (state.storedMarks) tr.setStoredMarks(state.storedMarks);   // (⌘B pressed, nothing typed yet)
    const kept = unplaced(state, tr);
    view.dispatch(tr);
    for (const [pos, inline] of kept.reverse()) putBack(view, pos, inline);
    // (a table that their change and one of yours left a cell short: filled up by one of you, turns.js)
    if (this.starter && tr.docChanged) view.dispatch(view.state.tr.setMeta("addToHistory", false));
  }

  push() {
    if (this.sending || this.over) return;
    if (this.starter) this.tellSettings();
    const mine = sendableSteps(this.app.view.state);
    if (!mine || mine.version !== this.live.version) return;   // (others' first: they're on their way in)
    const all = mine.steps.map(stepToSend);
    // (as many as go in one message: a long time away, a large paste)
    let n = 0, size = 0;
    while (n < all.length && (!n || size + json(all[n]).length < (this.most || PART * 2))) size += json(all[n++]).length;
    this.sending = true;
    this.live.send(all.slice(0, n), mine.clientID, mine.version).then(({ accepted, reason }) => {
      this.sending = false;
      if (reason === "too-big") { if (n === 1) return this.end("too-big"); this.most = size / 2; }
      // (taken: it comes in like everyone's, and the rest goes then. Behind: others' are coming. Away: when it's back)
      if (!accepted && reason !== "stopped") this.soon(reason === "away" ? 500 : AGAIN);
      else if (accepted) this.soon();
    });
  }

  // 4. What isn't in the text. The starter's settings and Document Info go to everyone as they change
  settings() { const { settings, meta, name } = this.app; return { settings, meta, name }; }
  tellSettings() {
    const now = json(this.settings());
    if (now === this.said) return;
    this.said = now;
    this.live.note("settings", JSON.parse(now));
  }
  settled({ settings, meta, name }) {
    Object.assign(this.app, { meta, name });
    this.app.liveSettings(settings);
  }

  // The references after a change to them (refsstep.js): those everyone has, then yours not sent yet on top
  references(tr) {
    if (tr.getMeta("collab$") === undefined) return foldRefs(this.app.references, tr.steps);
    return foldRefs(this.references0, sendableSteps(this.app.view.state)?.steps || []);
  }

  get version() { return getVersion(this.app.view.state); }
  get waiting() { return this.inbox.length > 0 || !!sendableSteps(this.app.view.state) || this.version !== this.live.version; }
}

// What you wrote that isn't anywhere now: in a paragraph, a caption or a cell that someone else took out whole at
// that moment. [[where it was, the words]], places after their change
function unplaced(state, tr) {
  const mine = sendableSteps(state)?.steps || [], left = [];
  if (!tr.docChanged) return left;
  const maps = mine.map((s) => s.getMap()), wrote = [];
  // (not what gives way by itself: a word replaced by the thousand, an undo)
  maps.forEach((m, i) => mine[i].back || m.forEach((a, b, from, to) => { if (to > from) wrote.push(...whatsLeft(from, to, new Mapping(maps.slice(i + 1)))); }));
  wrote.sort((a, b) => a[0] - b[0]);
  let last = 0;
  for (let [from, to] of wrote) {
    from = Math.max(from, last);
    last = Math.max(last, to);
    if (to <= from) continue;
    state.doc.nodesBetween(from, to, (n, pos) => {
      if (!n.isTextblock) return true;
      const f = Math.max(from, pos + 1), t = Math.min(to, pos + 1 + n.content.size);
      if (t <= f || whatsLeft(f, t, tr.mapping).length) return false;
      const words = n.content.cut(f - pos - 1, t - pos - 1), before = left[left.length - 1];
      if (before && before[2] === f) { before[1] = before[1].append(words); before[2] = t; } else left.push([tr.mapping.map(f), words, t]);
      return false;
    });
  }
  return left;
}
// Put back where it was: in the words there, or as a paragraph of its own; after the table where it was in a row
// or a column that's gone
function putBack(view, pos, inline) {
  const { state } = view, { tr, schema } = state, $at = state.doc.resolve(pos);
  if ($at.parent.inlineContent) tr.replace(pos, pos, new Slice(inline, 0, 0));
  else {
    let at = insertPoint(state.doc, pos, schema.nodes.paragraph);
    for (let d = $at.depth; d > 0 && at === null; d--) at = insertPoint(state.doc, $at.after(d), schema.nodes.paragraph);
    if (at !== null) tr.insert(at, schema.nodes.paragraph.create(null, inline));
  }
  if (tr.docChanged) view.dispatch(tr);
}
