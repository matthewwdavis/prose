// Review ▸ Delete Outdated (commentclear.js, comments.js): the comments whose text was deleted and the
// resolved ones deleted together, replies and all, in one step of the history (⌘Z puts them back where
// they were, ⇧⌘Z takes them again), the question it asks first. And a text-deleted comment's card: a
// click anywhere on it opens it, as any card, even with its place inside another comment's words; the
// keys can come to it. (A small stand-in for the page: just what the cards use.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { history, undo, redo } from "prosemirror-history";
import { Step } from "prosemirror-transform";
import { suggestChanges, withSuggestChanges, enableSuggestChanges } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "../src/schema.js";
import { commentAnchorsPlugin, commentSpans, detachedOf, CommentsStep } from "../src/anchors.js";
import { outdatedQuestion } from "../src/commentclear.js";

class El {
  constructor(tag, attrs = "") {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parent = null;
    this.dataset = {};
    this.style = {};
    this.value = "";
    this.listeners = {};
    this.className = (/class="([^"]*)"/.exec(attrs) || [])[1] || "";
    const self = this;
    this.classList = {
      toggle(c, on = !self.classes.has(c)) { if (on) self.classes.add(c); else self.classes.delete(c); return on; },
      contains: (c) => self.classes.has(c), add: (c) => self.classes.add(c),
    };
  }
  set className(v) { this.classes = new Set(String(v).split(" ").filter(Boolean)); }
  get className() { return [...this.classes].join(" "); }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  set innerHTML(html) {
    this.children = [];
    this.html = html;
    for (const m of html.matchAll(/<(textarea|button|div)\b([^>]*)>/g)) this.appendChild(new El(m[1], m[2]));
  }
  get innerHTML() { return this.html || ""; }
  setAttribute(k, v) { (this.attrs ||= {})[k] = v; }
  addEventListener(type, f) { (this.listeners[type] ||= []).push(f); }
  // (up from what was clicked to the card, as the page's events go)
  fire(type, e = {}) { const ev = { type, button: 0, preventDefault() {}, target: this, ...e }; for (let el = this; el; el = el.parent) for (const f of el.listeners[type] || []) f(ev); }
  closest(sel) { const names = sel.split(",").map((s) => s.trim()); let e = this; while (e && !names.some((s) => e.matches(s))) e = e.parent; return e; }
  contains(x) { for (let e = x; e; e = e.parent) if (e === this) return true; return false; }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  matches(sel) {
    const m = /^\.comment-card\[data-id="(.+)"\]$/.exec(sel);
    if (m) return this.classList.contains("comment-card") && this.dataset.id === m[1];
    return sel.startsWith(".") ? sel.slice(1).split(".").every((c) => this.classList.contains(c)) : this.tagName === sel.toUpperCase();
  }
  querySelectorAll(sel) { const last = sel.split(" ").pop(); return this.all().filter((e) => e.matches(last)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  focus() { globalThis.document.activeElement = this; for (const f of this.listeners.focus || []) f({ target: this }); }
  setSelectionRange() {}
  getBoundingClientRect() { return { top: 0, left: 0, right: 100, bottom: 40, height: 40 }; }
}

globalThis.location = { pathname: "/ui/index.html", search: "" };
globalThis.window = { getSelection: () => null };
globalThis.document = { createElement: (t) => new El(t), head: new El("head"), activeElement: null, getElementById: () => null };
globalThis.CSS ??= { escape: (s) => s };
const { Comments } = await import("../src/comments.js");

const N = schema.nodes;
const on = (...ids) => ids.map((id) => schema.marks.comment.create({ id }));
const say = (...texts) => ({ thread: texts.map((text) => ({ author: "Ann", date: "", text })), resolved: false });

// "Leaves [c1] grow wide [c2, inside c3] and fast. / Roots [c4, resolved] spread out [c5]."
function setup(track = false) {
  const doc = N.doc.create(null, [N.title.create(null, schema.text("Cards")),
    N.paragraph.create(null, [schema.text("Leaves", on("c1")), schema.text(" grow "), schema.text("very ", on("c3")), schema.text("wide", on("c2", "c3")), schema.text(" indeed", on("c3")), schema.text(" and fast.")]),
    N.paragraph.create(null, [schema.text("Roots", on("c4")), schema.text(" spread "), schema.text("out", on("c5")), schema.text(".")])]);
  let state = EditorState.create({ doc, plugins: [history(), suggestChanges(), commentAnchorsPlugin()] });
  const app = { docId: "x", author: () => "Malcolm", markDirty() {}, scroller: null };
  const raw = (tr) => { state = state.apply(tr); c.follow(tr); };
  const view = { get state() { return state; }, dom: { isConnected: true }, coordsAtPos: () => ({ top: 0, bottom: 10 }), focus() { globalThis.document.activeElement = null; } };
  const wrapped = withSuggestChanges(raw);
  view.dispatch = (tr) => wrapped.call(view, tr);
  app.view = view;
  app.rawDispatch = raw;
  const c = new Comments(app, new El("div"));
  c.load({ comments: { c1: say("Which leaves?"), c2: say("How wide?", "In cm"), c3: say("Rewrite this"), c4: { ...say("Which roots?", "Lateral ones"), resolved: true }, c5: say("Out of what?") } });
  const at = (word) => { let p = null; state.doc.descendants((n, pos) => { if (p === null && n.isText && n.text.includes(word)) p = pos + n.text.indexOf(word); return p === null; }); return p; };
  const cut = (word) => { view.dispatch(state.tr.delete(at(word), at(word) + word.length)); c.render(); };
  const card = (id) => c.el.querySelector(`.comment-card[data-id="${id}"]`);
  const type = (text, pos) => { view.dispatch(state.tr.insertText(text, pos)); c.render(); };
  if (track) enableSuggestChanges(state, raw);
  return { c, view, at, cut, card, type, undo: () => undo(state, view.dispatch), redo: () => redo(state, view.dispatch) };
}

test("outdated: the comments whose text was deleted and the resolved ones, one that's both counted once; not one on words, nor a Word file's own on a spot", () => {
  const { c, view, cut } = setup();
  assert.deepEqual(c.outdated(), { deleted: [], resolved: ["c4"] });
  cut("wide");
  cut("Roots");
  assert.deepEqual(c.outdated(), { deleted: ["c2", "c4"], resolved: [] }, "text deleted and resolved: under text deleted");
  c.merge({ w1: { ...say("A thought about this spot"), detached: { text: "", at: { pos: 9 } } }, w2: { ...say("(text deleted: “old words”) Why?"), detached: { text: "", at: { pos: 9 } } } });
  assert.equal(detachedOf(view.state).has("w1"), true);
  assert.ok(!c.outdated().deleted.includes("w1"), "“Not on any words”, from Word: kept");
  assert.ok(c.outdated().deleted.includes("w2"), "one whose text was deleted, back from Word");
});

test("the question: how many in all, and of each", () => {
  const q = (d, r) => outdatedQuestion({ deleted: Array(d).fill("x"), resolved: Array(r).fill("y") });
  assert.equal(q(5, 2), "Delete 7 comments? 5 whose text was deleted, 2 resolved.");
  assert.equal(q(1, 0), "Delete 1 comment? 1 whose text was deleted.");
  assert.equal(q(0, 3), "Delete 3 comments? 3 resolved.");
});

for (const track of [false, true]) test(`deleted together, replies too, and one ⌘Z puts them all back; typing after is a step of its own${track ? " (Track Changes on)" : ""}`, () => {
  const { c, view, at, cut, type, undo, redo } = setup();
  cut("wide");
  if (track) enableSuggestChanges(view.state, view.dispatch);
  const place = detachedOf(view.state).get("c2").pos, before = JSON.parse(JSON.stringify(c.data()));
  const o = c.outdated();
  c.clear([...o.deleted, ...o.resolved]);
  assert.deepEqual(Object.keys(c.threads).sort(), ["c1", "c3", "c5"]);
  assert.equal(commentSpans(view.state.doc).has("c4"), false, "the resolved one's mark is off its words");
  assert.equal(detachedOf(view.state).size, 0);
  assert.deepEqual(Object.keys(c.data().comments).sort(), ["c1", "c3", "c5"], "nor saved");
  assert.deepEqual(c.outdated(), { deleted: [], resolved: [] });
  // (typed since, before their places: ⌘Z takes the typing back first, then the deletion)
  type("New ", at("Leaves"));
  assert.ok(undo());
  assert.equal(c.threads.c2, undefined, "the typing alone taken back");
  assert.ok(undo());
  assert.deepEqual(JSON.parse(JSON.stringify(c.data())), before, "all back: threads, replies, resolved, places");
  assert.equal(detachedOf(view.state).get("c2").pos, place);
  assert.equal(c.threads.c2.thread.length, 2);
  // (a reply since: kept through ⇧⌘Z and ⌘Z)
  c.post("c2", "In mm, sorry");
  assert.ok(redo());
  assert.deepEqual(Object.keys(c.threads).sort(), ["c1", "c3", "c5"]);
  assert.ok(undo());
  assert.equal(c.threads.c2.thread.length, 3);
});

test("the step: its places follow changes before them, and it goes to JSON and back", () => {
  const { view } = setup();
  const step = new CommentsStep(["c2"], [["c2", { pos: 20, text: "wide", was: null }]]);
  const moved = step.map(view.state.tr.insertText("New ", 9).mapping);
  assert.equal(moved.detached[0][1].pos, 24);
  const back = Step.fromJSON(schema, JSON.parse(JSON.stringify(step.invert())));
  assert.ok(back instanceof CommentsStep && back.back);
  assert.deepEqual(back.detached, step.detached);
});

test("a text-deleted comment's card: a click on its message, its name or its note opens it, inside another comment's words too; moving away closes it", () => {
  const { c, view, at, cut, card } = setup();
  cut("wide");
  const go = (pos, moved = false) => { view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))); c.movedByYou = moved; c.render(); };
  for (const part of ["comment-text", "comment-who", "comment-note"]) {
    go(at("spread") + 2, true);
    assert.ok(!card("c2").classList.contains("active"));
    const el = card("c2").querySelector(`.${part}`);
    el.fire("mousedown");
    el.fire("click");
    c.render();
    assert.equal(c.active, "c2", part);
    assert.ok(card("c2").classList.contains("active"), `${part}: its buttons show`);
    assert.ok(!card("c3").classList.contains("active"), "not the comment whose words are round it");
    assert.equal(c.activeAt(view.state), "c2", "Review ▸ Delete and Resolve act on the card that's open");
  }
  // (a click in the text at that very place: the comment there)
  go(view.state.selection.from, true);
  assert.equal(c.active, "c3");
  // (its text dragged across, to copy: no jump)
  go(at("spread") + 2, true);
  globalThis.window.getSelection = () => ({ isCollapsed: false, anchorNode: card("c2").querySelector(".comment-text") });
  card("c2").querySelector(".comment-text").fire("click");
  globalThis.window.getSelection = () => null;
  c.render();
  assert.notEqual(c.active, "c2");
});

test("the keys on a text-deleted comment's card open it, and stay on it when the cards are drawn again; Escape goes back to the text", () => {
  const { c, view, at, cut, card } = setup();
  cut("wide");
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at("Leaves") + 2)));
  c.render();
  assert.equal(card("c2").tabIndex, 0);
  card("c2").focus();
  assert.ok(card("c2").classList.contains("active"), "open, though the cursor is in another comment");
  c.resolve("c5");
  assert.equal(globalThis.document.activeElement, card("c2"), "drawn again: still on it");
  assert.ok(card("c2").classList.contains("active"));
  card("c2").fire("keydown", { key: "Escape" });
  assert.equal(globalThis.document.activeElement, null);
  // (pressed with the mouse: opened by the click, not before it, or the card would move from under it)
  c.render();
  card("c2").querySelector(".comment-text").fire("mousedown");
  card("c2").focus();
  assert.ok(!card("c2").classList.contains("active"));
});
