// Comment cards as in Google Docs (comments.js, app.css): only the active card shows its reply box and
// buttons; clicking into another comment's words makes its card the active one; a reply typed and not
// posted is kept when another card is made active, and the card says so; an inactive card's Reply (on
// hover) makes it active with its box focused; a new comment not posted yet keeps its box; every reply
// box gets prose's spelling (boxspell.js). (A small stand-in for the page: just what the cards use.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { schema } from "../src/schema.js";

class El {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parent = null;
    this.dataset = {};
    this.style = {};
    this.value = "";
    this.listeners = {};
    this.offsetHeight = 40;
    this.selectionStart = 0;
    this.selectionEnd = 0;
    this.classes = new Set();
    const self = this;
    this.classList = {
      toggle(c, on = !self.classes.has(c)) { if (on) self.classes.add(c); else self.classes.delete(c); return on; },
      contains: (c) => self.classes.has(c),
      add: (c) => self.classes.add(c),
    };
  }
  set className(v) { this.classes = new Set(String(v).split(" ").filter(Boolean)); }
  get className() { return [...this.classes].join(" "); }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  set innerHTML(html) {
    this.children = [];
    this.html = html;
    // (a card: its reply box and buttons)
    if (html.includes("<textarea")) this.appendChild(new El("textarea"));
    for (const name of ["post", "resolve", "delete", "attach", "comment-hover-reply"]) {
      if (html.includes(`class="${name}"`)) { const b = this.appendChild(new El("button")); b.className = name; }
    }
  }
  get innerHTML() { return this.html || ""; }
  addEventListener(type, f) { (this.listeners[type] ||= []).push(f); }
  fire(type, e = {}) { for (const f of this.listeners[type] || []) f({ type, preventDefault() {}, target: this, ...e }); }
  closest(sel) { let e = this; while (e && !(sel === ".comment-card" && e.classList.contains("comment-card"))) e = e.parent; return e; }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  matches(sel) {
    if (sel === "textarea") return this.tagName === "TEXTAREA";
    const m = /^\.comment-card\[data-id="(.+)"\]$/.exec(sel);
    if (m) return this.classList.contains("comment-card") && this.dataset.id === m[1];
    if (sel.startsWith(".")) return sel.slice(1).split(".").every((c) => this.classList.contains(c));
    return false;
  }
  querySelectorAll(sel) {
    const sub = /^(.+\]) (textarea)$/.exec(sel) || /^(\.comment-card) (textarea)$/.exec(sel);
    if (sub) return this.all().filter((e) => e.matches(sub[1])).flatMap((c) => c.all().filter((e) => e.matches(sub[2])));
    return this.all().filter((e) => e.matches(sel));
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  focus() { globalThis.document.activeElement = this; }
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
  getBoundingClientRect() { return { top: 0, left: 0, right: 100, bottom: 40 }; }
}

globalThis.location = { pathname: "/ui/index.html", search: "" };
globalThis.document = { createElement: (t) => new El(t), head: new El("head"), activeElement: null, getElementById: () => null };
globalThis.CSS ??= { escape: (s) => s };
const { Comments } = await import("../src/comments.js");

function setup() {
  const N = schema.nodes;
  const m = (id) => [schema.marks.comment.create({ id })];
  const doc = N.doc.create(null, [N.title.create(null, schema.text("Cards")),
    N.paragraph.create(null, [schema.text("Leaves", m("c1")), schema.text(" grow and "), schema.text("roots", m("c2")), schema.text(" spread "), schema.text("fast", m("c3")), schema.text(".")])]);
  const view = { state: EditorState.create({ doc }), dom: { isConnected: true }, coordsAtPos: () => ({ top: 0, bottom: 10 }), focus() {} };
  view.dispatch = (tr) => { view.state = view.state.apply(tr); };
  const boxes = [];
  const app = { view, docId: "x", author: () => "Malcolm", markDirty() {}, scroller: null, rawDispatch: (tr) => { view.state = view.state.apply(tr); }, grammar: { box: (ta) => boxes.push(ta) } };
  const c = new Comments(app, new El("div"));
  c.load({ comments: { c1: { thread: [{ author: "Ann", date: "", text: "Which leaves?" }], resolved: false },
    c2: { thread: [{ author: "Ann", date: "", text: "Which roots?" }], resolved: false }, c3: { thread: [], resolved: false } } });
  const at = (word) => { let p = null; view.state.doc.descendants((n, pos) => { if (p === null && n.isText && n.text.includes(word)) p = pos + n.text.indexOf(word); return p === null; }); return p; };
  const click = (word) => { view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at(word) + 1))); c.render(); };
  const card = (id) => c.el.querySelector(`.comment-card[data-id="${id}"]`);
  const box = (id) => card(id).querySelector("textarea");
  return { c, click, card, box, boxes };
}

test("only the active card is marked active (its reply box and buttons shown); clicking into another comment's words moves it", () => {
  const { c, click, card } = setup();
  click("Leaves");
  assert.equal(c.active, "c1");
  assert.ok(card("c1").classList.contains("active"));
  assert.ok(!card("c2").classList.contains("active"));
  click("roots");
  assert.ok(card("c2").classList.contains("active"), "the other comment's card is the active one now");
  assert.ok(!card("c1").classList.contains("active"));
  assert.equal(c.el.querySelectorAll(".comment-card.active").length, 1, "one active card, so one Resolve on show");
});

test("a reply typed but not posted survives another card being made active, and the cards being drawn again", () => {
  const { c, click, card, box } = setup();
  click("Leaves");
  box("c1").value = "The old ones";
  box("c1").fire("input");
  assert.ok(card("c1").classList.contains("has-draft"));
  click("roots");
  assert.equal(box("c1").value, "The old ones", "kept in its (now hidden) box");
  assert.ok(card("c1").classList.contains("has-draft"), "the card says a reply isn't posted yet");
  c.builtKey = null;
  c.render();
  assert.equal(box("c1").value, "The old ones", "drawn again: still there");
  assert.ok(card("c1").classList.contains("has-draft"));
  click("Leaves");
  assert.ok(card("c1").classList.contains("active"));
  assert.equal(box("c1").value, "The old ones", "back when it's the active card again");
});

test("an inactive card's Reply (on hover) makes it the active one, its words selected and its box focused", () => {
  const { c, click, card, box } = setup();
  click("Leaves");
  assert.ok(card("c2").querySelector(".comment-hover-reply"), "a Reply for hovering");
  card("c2").querySelector(".comment-hover-reply").onclick();
  assert.equal(c.active, "c2");
  assert.ok(card("c2").classList.contains("active"));
  assert.equal(globalThis.document.activeElement, box("c2"));
  const { from, to } = c.app.view.state.selection;
  assert.equal(c.app.view.state.doc.textBetween(from, to), "roots");
});

test("a new comment not posted yet keeps its box (nothing else to show); it has no Reply on hover", () => {
  const { click, card } = setup();
  click("Leaves");
  assert.ok(card("c3").classList.contains("empty"));
  assert.ok(!card("c1").classList.contains("empty"));
  assert.equal(card("c3").querySelector(".comment-hover-reply"), null);
});

test("every reply box gets prose's own spelling, after its draft is put back", () => {
  const { c, click, box, boxes } = setup();
  click("Leaves");
  assert.equal(boxes.length, 3);
  box("c2").value = "teh draft";
  c.builtKey = null;
  const values = [];
  c.app.grammar.box = (ta) => values.push(ta.value);
  c.render();
  assert.equal(values.length, 3);
  assert.ok(values.includes("teh draft"), "the box already holds the draft when spelling is attached");
});

test("Resolve, on the active card, acts on that card's comment", () => {
  const { c, click, card } = setup();
  click("roots");
  card("c2").querySelector(".resolve").onclick();
  assert.equal(c.threads.c2.resolved, true);
  assert.equal(c.threads.c1.resolved, false);
});

test("a comment's highlight shows only while it, or its words, is selected or clicked: one just made, or whose card was opened, loses it when you click away in the text", () => {
  const { c, click, card } = setup();
  const lit = (id) => c.style.textContent.includes(`[data-comment-id="${id}"]{background:var(--comment-active)}`);
  click("Leaves");
  assert.ok(lit("c1"), "the cursor in its words: highlighted");
  // Its card's Reply opened on another comment: it stays lit while you type in the box (no move in the text)
  card("c2").querySelector(".comment-hover-reply").onclick();
  c.render();
  assert.ok(lit("c2") && c.active === "c2");
  globalThis.document.activeElement = null;   // (a click in the text takes the focus from its box)
  // A comment made (the active one, the cursor on its words)… then a click in plain text
  click("fast");
  c.render(true);
  assert.ok(lit("c3"), "just made: highlighted");
  const view = c.app.view;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 3)));   // (not by you: Find, a pane's Go To)
  c.render();
  assert.ok(lit("c3"), "the cursor moved, but not by you: still highlighted");
  c.movedByYou = true;   // (app.js: your own click or arrow key in the text)
  click("grow");
  assert.equal(c.active, null, "clicked away: no comment active");
  assert.ok(!lit("c3") && !lit("c2"), "and no highlight left on");
  assert.ok(!card("c3").classList.contains("active"));
});

test("a card's box clicked into straight away (a new comment's, after clicking elsewhere) makes that card the active one", () => {
  const { c, click, card, box } = setup();
  click("Leaves");
  assert.equal(c.active, "c1");
  c.movedByYou = true;
  click("grow");   // (clicked away: no card active)
  assert.equal(c.active, null);
  box("c3").focus();
  box("c3").fire("focus");
  assert.equal(c.active, "c3", "the card being typed in");
  assert.ok(card("c3").classList.contains("active"), "on top of the others, and they make room as it grows");
  globalThis.document.activeElement = null;
});
