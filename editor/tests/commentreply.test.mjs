// A comment's reply box is empty after posting (Reply, or ⌘↩): the words posted aren't put back
// as a draft when the cards are drawn again. (A small stand-in for the page: just what the
// comment cards use.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { schema } from "../src/schema.js";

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
    this.selectionStart = 0;
    this.selectionEnd = 0;
    const self = this;
    this.classList = { toggle() {}, contains: (c) => self.className.split(" ").includes(c) };
  }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  set innerHTML(html) {
    this.children = [];
    // (a card: its reply box and buttons)
    if (html.includes("<textarea")) this.appendChild(new El("textarea"));
    for (const name of ["post", "resolve", "delete"]) {
      if (html.includes(`class="${name}"`)) { const b = this.appendChild(new El("button")); b.className = name; }
    }
  }
  get innerHTML() { return ""; }
  addEventListener(type, f) { this.listeners[type] = f; }
  closest(sel) { let e = this; while (e && !(sel === ".comment-card" && e.classList.contains("comment-card"))) e = e.parent; return e; }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  matches(sel) {
    if (sel === "textarea") return this.tagName === "TEXTAREA";
    if (sel.startsWith(".")) return this.classList.contains(sel.slice(1));
    return false;
  }
  querySelectorAll(sel) {
    if (sel === ".comment-card textarea") return this.all().filter((e) => e.matches("textarea") && e.closest(".comment-card"));
    return this.all().filter((e) => e.matches(sel));
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  focus() { globalThis.document.activeElement = this; }
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
  getBoundingClientRect() { return { top: 0, left: 0, right: 100, bottom: 40 }; }
}

globalThis.location = { pathname: "/ui/index.html", search: "" };
globalThis.document = { createElement: (t) => new El(t), head: new El("head"), activeElement: null, getElementById: () => null };
const { Comments } = await import("../src/comments.js");

function setup() {
  const N = schema.nodes;
  const doc = N.doc.create(null, [N.title.create(null, schema.text("Reply")),
    N.paragraph.create(null, [schema.text("Leaves ", [schema.marks.comment.create({ id: "c1" })]), schema.text("grow.")])]);
  const view = { state: EditorState.create({ doc }), dom: { isConnected: true }, coordsAtPos: () => ({ top: 0, bottom: 10 }), focus() {} };
  const app = { view, docId: "x", author: () => "Malcolm", markDirty() {}, scroller: null, rawDispatch: (tr) => { view.state = view.state.apply(tr); } };
  const c = new Comments(app, new El("div"));
  c.load({ comments: { c1: { thread: [{ author: "Ann", date: "", text: "Which trees?" }], resolved: false } } });
  c.render();
  const box = () => c.el.querySelector(".comment-card textarea");
  return { c, box };
}

test("Reply: the reply box is empty after posting", () => {
  const { c, box } = setup();
  box().value = "The sunflowers.";
  c.el.querySelector(".post").onclick();
  assert.equal(c.threads.c1.thread.length, 2);
  assert.equal(c.threads.c1.thread[1].text, "The sunflowers.");
  assert.equal(box().value, "", "the new reply box is empty");
  // (and stays empty when the cards are drawn again)
  c.builtKey = null;
  c.render();
  assert.equal(box().value, "");
});

test("⌘↩: the reply box is empty after posting, and keeps the focus", () => {
  const { c, box } = setup();
  box().focus();
  box().value = "All of them.";
  box().listeners.keydown({ key: "Enter", metaKey: true, preventDefault() {} });
  assert.equal(c.threads.c1.thread.length, 2);
  assert.equal(box().value, "");
  assert.equal(globalThis.document.activeElement, box(), "still typing in the new reply box");
});

test("a reply being typed, not posted, survives the cards being drawn again", () => {
  const { c, box } = setup();
  box().value = "Half a thought";
  c.builtKey = null;
  c.render();
  assert.equal(box().value, "Half a thought");
});
