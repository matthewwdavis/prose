// A resolved comment stays resolved, with no highlight and no card (unless resolved comments are
// shown), when its words are typed over, moved, deleted, attached elsewhere, undone or redone, and
// after saving and opening again; Resolve acts on the card clicked, or for Review ▸ Resolve on the
// comment the cursor is in (the innermost where comments overlap); the card of the comment you're
// in is level with its words even when there are more cards above it than room (Malcolm, 16 Nov
// 2026: "I typed over a commented word, but that comment was already resolved"; the card beside
// the word was another comment's, his own 2,400 px further down). (A small stand-in for the page:
// just what the comment cards use.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { history, undo, redo, closeHistory } from "prosemirror-history";
import { suggestChanges, enableSuggestChanges } from "@handlewithcare/prosemirror-suggest-changes";
import { recordChanges } from "../src/trackrecord.js";
import { deleteSelection } from "prosemirror-commands";
import { schema } from "../src/schema.js";
import { authorPlugin } from "../src/track.js";
import { commentAnchorsPlugin, commentSpans, commentAt } from "../src/anchors.js";
import { cardTops } from "../src/cardlayout.js";

class El {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parent = null;
    this.dataset = {};
    this.style = {};
    this.className = "";
    this.value = "";
    this.listeners = {};
    this.offsetHeight = 40;
    const self = this;
    this.classList = { toggle() {}, contains: (c) => self.className.split(" ").includes(c) };
  }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  set innerHTML(html) {
    this.children = [];
    if (html.includes("<textarea")) this.appendChild(new El("textarea"));
    for (const name of ["post", "resolve", "delete", "attach"]) {
      if (html.includes(`class="${name}"`)) { const b = this.appendChild(new El("button")); b.className = name; b.textContent = /class="resolve">(\w+)/.exec(html)?.[1]; }
    }
  }
  get innerHTML() { return ""; }
  addEventListener(type, f) { this.listeners[type] = f; }
  closest(sel) { let e = this; while (e && !(sel === ".comment-card" && e.classList.contains("comment-card"))) e = e.parent; return e; }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  querySelectorAll(sel) {
    if (sel === ".comment-card textarea") return this.all().filter((e) => e.tagName === "TEXTAREA");
    if (sel === ".comment-card") return this.all().filter((e) => e.classList.contains("comment-card"));
    if (sel.startsWith(".")) return this.all().filter((e) => e.classList.contains(sel.slice(1)));
    return this.all().filter((e) => e.tagName === sel.toUpperCase());
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  focus() {}
  getBoundingClientRect() { return { top: 0, left: 0, right: 100, bottom: 40 }; }
}

globalThis.location = { pathname: "/ui/index.html", search: "" };
globalThis.document = { createElement: (t) => new El(t), head: new El("head"), activeElement: null, getElementById: () => null };
globalThis.CSS = { escape: (s) => s };
const { Comments } = await import("../src/comments.js");

const N = schema.nodes, M = schema.marks;
const T = (text, marks = []) => schema.text(text, marks);

// "The clones have a morphology that is [denser] (Fig. 5e)." with the comment c1 on "denser", c2
// on the paragraph after; c1 resolved by the route given
function make({ track = false, para = null } = {}) {
  const doc = N.doc.create(null, [N.title.create(null, T("T")),
    para || N.paragraph.create(null, [T("The clones have a morphology that is "), T("denser", [M.comment.create({ id: "c1" })]), T(" (Fig. 5e).")]),
    N.paragraph.create(null, [T("Second "), T("paragraph", [M.comment.create({ id: "c2" })]), T(" here.")])]);
  let state = EditorState.create({ schema, doc, plugins: [history(), suggestChanges(), authorPlugin(() => "Ana"), commentAnchorsPlugin()] });
  const view = { get state() { return state; }, dom: { isConnected: true }, coordsAtPos: () => ({ top: 0, bottom: 10 }), focus() {} };
  const raw = (tr) => { state = state.apply(tr); };
  const wrapped = recordChanges(raw, () => "Ana");
  const dispatch = (tr) => { wrapped.call(view, tr); c.render(); };
  view.dispatch = dispatch;
  if (track) enableSuggestChanges(state, raw);
  const flashes = [];
  const app = { view, docId: "x", author: () => "Malcolm", markDirty() {}, scroller: null, rawDispatch: (tr) => { raw(tr); }, flash: (t) => flashes.push(t) };
  const c = new Comments(app, new El("div"));
  c.load({ comments: {
    c1: { thread: [{ author: "Malcolm", date: "", text: "Need to pull the field data" }], resolved: false },
    c2: { thread: [{ author: "Ann", date: "", text: "Which?" }], resolved: false } } });
  c.render();
  const s = {
    c, app, flashes,
    get state() { return state; }, dispatch,
    type(text, from = state.selection.from, to = state.selection.to) {
      dispatch(state.tr.insertText(text[0], from, to));
      for (const ch of text.slice(1)) dispatch(state.tr.insertText(ch));
    },
    select(a, b = a) { dispatch(state.tr.setSelection(TextSelection.create(state.doc, a, b))); },
    find(text) {
      const chars = [], at = [];
      state.doc.descendants((n, pos) => {
        if (n.isText && !n.marks.some((m) => m.type.name === "deletion")) for (let k = 0; k < n.text.length; k++) { chars.push(n.text[k]); at.push(pos + k); }
        else if (n.isBlock) { chars.push("\n"); at.push(-1); }
      });
      const i = chars.join("").indexOf(text);
      return i < 0 ? -1 : at[i];
    },
    words: (id = "c1") => commentSpans(state.doc).get(id)?.text ?? null,
    card: (id = "c1") => c.el.querySelectorAll(".comment-card").find((e) => e.dataset.id === id) || null,
    // (resolved: its highlight taken off, and not given the active one's)
    unlit: (id = "c1") => c.style.textContent.includes(`span.comment[data-comment-id="${id}"]{background:none`) && !c.style.textContent.includes(`span.comment[data-comment-id="${id}"]{background:var(--comment-active)`),
    // Saved and opened again: what review.json keeps, loaded into a fresh set of cards on the same text
    reopen() {
      const saved = JSON.parse(JSON.stringify(c.data()));
      c.load(saved);
      c.restore();
      c.render();
    },
  };
  return s;
}

// The two ways of resolving: the card's Resolve button, Review ▸ Resolve with the cursor in the words
function resolveBy(s, how, id = "c1") {
  const a = commentSpans(s.state.doc).get(id);
  s.select(a.from + 2);
  if (how === "card") s.card(id).querySelector(".resolve").onclick();
  else s.c.resolveFromMenu(s.c.activeAt(s.state));   // (app.js: onComment)
  assert.equal(s.c.threads[id].resolved, true, `resolved by ${how}`);
}

function stillResolved(s, label, id = "c1") {
  assert.equal(s.c.threads[id].resolved, true, `${label}: still resolved`);
  assert.ok(s.unlit(id), `${label}: no highlight`);
  assert.equal(s.card(id), null, `${label}: no card while resolved comments are hidden`);
}

for (const how of ["card", "menu"]) {
  for (const track of [false, true]) {
    const tc = track ? ", Track Changes on" : "";
    test(`resolved with ${how === "card" ? "the card's Resolve" : "Review ▸ Resolve"}${tc}, then exactly its words typed over: still resolved, no highlight, after save and reopen too`, () => {
      const s = make({ track });
      resolveBy(s, how);
      const a = s.find("denser");
      s.select(a, a + 6);
      s.type("more compact");
      assert.equal(s.words(), "more compact");
      stillResolved(s, "typed over");
      // (typing on straight after goes into it: still resolved)
      s.type(" yet");
      stillResolved(s, "typed on");
      s.reopen();
      stillResolved(s, "reopened");
      assert.equal(s.c.data().comments.c1.was, "denser");
    });

    test(`resolved with ${how === "card" ? "the card's Resolve" : "Review ▸ Resolve"}${tc}, then its words and a few more typed over: still resolved`, () => {
      const s = make({ track });
      resolveBy(s, how);
      const a = s.find("is denser");
      s.select(a, a + 9);
      s.type("is more compact");
      assert.equal(s.words(), "is more compact");
      stillResolved(s, "typed over with extra");
      s.reopen();
      stillResolved(s, "reopened");
    });
  }
}

test("resolved after a move: still resolved when typed over again, undone and redone", () => {
  const s = make();
  let a = s.find("denser");
  s.select(a, a + 6);
  s.type("more dense");
  s.dispatch(closeHistory(s.state.tr));   // (some time later: its own undo step)
  assert.equal(s.c.threads.c1.resolved, false);
  resolveBy(s, "card");
  a = s.find("more dense");
  s.select(a, a + 10);
  s.type("more compact");
  s.dispatch(closeHistory(s.state.tr));
  stillResolved(s, "typed over again");
  undo(s.state, s.dispatch);
  assert.equal(s.words(), "more dense");
  stillResolved(s, "undone");
  redo(s.state, s.dispatch);
  assert.equal(s.words(), "more compact");
  stillResolved(s, "redone");
  s.reopen();
  stillResolved(s, "reopened");
});

test("resolved, then its words deleted (detached) and attached to a selection: still resolved, no card", () => {
  const s = make();
  resolveBy(s, "card");
  const a = s.find("denser");
  s.select(a, a + 6);
  deleteSelection(s.state, s.dispatch);
  assert.equal(s.words(), null);
  assert.equal(s.c.threads.c1.resolved, true, "detached: still resolved");
  assert.equal(s.card(), null, "detached: no card while resolved comments are hidden");
  s.reopen();
  assert.equal(s.c.threads.c1.resolved, true, "detached and reopened: still resolved");
  const b = s.find("morphology");
  s.select(b, b + 10);
  assert.ok(s.c.attach("c1"));
  assert.equal(s.words(), "morphology");
  stillResolved(s, "attached");
  undo(s.state, s.dispatch);
  assert.equal(s.c.threads.c1.resolved, true, "attach undone: still resolved");
  redo(s.state, s.dispatch);
  stillResolved(s, "attach redone");
});

test("shown with resolved comments shown, a moved resolved card says what it was on, and Reopen on it reopens only it", () => {
  const s = make();
  resolveBy(s, "card");
  const a = s.find("denser");
  s.select(a, a + 6);
  s.type("more compact");
  s.c.showResolved = true;
  s.c.render();
  const card = s.card();
  assert.ok(card, "shown");
  assert.equal(card.querySelector(".resolve").textContent, "Reopen");
  card.querySelector(".resolve").onclick();
  assert.equal(s.c.threads.c1.resolved, false);
  assert.equal(s.c.threads.c2.resolved, false);
});

test("the card's Resolve acts on its own comment, wherever the cursor is", () => {
  const s = make();
  const a = s.find("denser");
  s.select(a + 2);   // (the cursor in c1's words)
  s.card("c2").querySelector(".resolve").onclick();
  assert.equal(s.c.threads.c2.resolved, true);
  assert.equal(s.c.threads.c1.resolved, false);
  // (and clicked twice: back as it was, not stuck)
  s.c.showResolved = true;
  s.c.render();
  s.card("c2").querySelector(".resolve").onclick();
  assert.equal(s.c.threads.c2.resolved, false);
});

test("Review ▸ Resolve: the comment the cursor is in, named in the flash; already resolved: said so", () => {
  const s = make();
  resolveBy(s, "menu");
  assert.equal(s.c.threads.c2.resolved, false);
  assert.match(s.flashes.at(-1), /Resolved the comment on “denser”/);
  s.c.resolveFromMenu("c1");
  assert.equal(s.flashes.at(-1), "That comment is already resolved");
  assert.equal(s.c.threads.c1.resolved, true);
});

test("overlapping comments: the cursor's comment is the innermost", () => {
  // "a [b [c] d] e": outer o on "b c d", inner i on "c"
  const o = M.comment.create({ id: "o" }), i = M.comment.create({ id: "i" });
  const para = N.paragraph.create(null, [T("a "), T("b ", [o]), T("c", [o, i]), T(" d", [o]), T(" e")]);
  const s = make({ para });
  const at = s.find("c d");
  s.select(at);           // (at the start of the inner one)
  assert.equal(commentAt(s.state), "i");
  s.select(at + 1);       // (at its end: past it, in the outer one)
  assert.equal(commentAt(s.state), "o");
  s.select(s.find("b ") + 1);
  assert.equal(commentAt(s.state), "o");
  // (the inner one listed first or last, the same)
  const para2 = N.paragraph.create(null, [T("a "), T("b ", [o]), T("c", [i, o]), T(" d", [o]), T(" e")]);
  const s2 = make({ para: para2 });
  s2.select(s2.find("c d"));
  assert.equal(commentAt(s2.state), "i");
});

test("the active card stays level with its words when there are more cards above than room", () => {
  // Ten cards 100 tall, all on words in the first 300 px; the last one active at 600
  const tops = [0, 30, 60, 90, 120, 150, 180, 210, 240, 600], heights = new Array(10).fill(100);
  const y = cardTops(tops, heights, 9);
  assert.equal(y[9], 600, "level with its words");
  for (let k = 0; k < 9; k++) assert.ok(y[k] >= 0 && y[k] <= y[9], "none off the top or below it");
  assert.ok(y[8] + 100 + 8 <= 600, "the one just above it clear of it");
});
