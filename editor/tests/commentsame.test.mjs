// A new comment on words that already have one: its own box gets the cursor, not the old comment's
// Reply box (26 Nov 2026: "a new comment box opens but the cursor is in the old comment
// reply instead"). Two comments on the same words: the one whose card was clicked is the active one.
// (A small stand-in for the page: just what the comment cards use.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { commentAt } from "../src/anchors.js";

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
    this.classList = {
      toggle(c, on) { const has = self.className.split(" ").includes(c); if (on ?? !has) { if (!has) self.className += ` ${c}`; } else self.className = self.className.split(" ").filter((x) => x !== c).join(" "); },
      contains: (c) => self.className.split(" ").includes(c),
    };
  }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  set innerHTML(html) {
    this.children = [];
    // (a card: its reply box and buttons)
    if (html.includes("<textarea")) { const t = this.appendChild(new El("textarea")); t.className = "comment-reply"; }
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
  getBoundingClientRect() { return { top: 0, left: 0, right: 100, bottom: 40, height: 40 }; }
}

globalThis.location = { pathname: "/ui/index.html", search: "" };
globalThis.CSS = { escape: (s) => s };
globalThis.document = { createElement: (t) => new El(t), head: new El("head"), activeElement: null, getElementById: () => null };
const { Comments } = await import("../src/comments.js");

const tick = () => new Promise((r) => setTimeout(r, 5));

// "Leaves grow early." with a comment (c1, answered) on "Leaves"; extra: more comments' marks
function setup(extra = []) {
  const N = schema.nodes, M = schema.marks.comment;
  const marks = [M.create({ id: "c1" }), ...extra.map((id) => M.create({ id }))];
  const doc = N.doc.create(null, [N.title.create(null, schema.text("Same words")),
    N.paragraph.create(null, [schema.text("Leaves", marks), schema.text(" grow early.")])]);
  const editor = new El("div");
  const view = {
    state: EditorState.create({ doc }), dom: { isConnected: true },
    coordsAtPos: () => ({ top: 0, bottom: 10 }),
    focus() { globalThis.document.activeElement = editor; },
    dispatch(tr) { this.state = this.state.apply(tr); app.comments?.render(); },
  };
  const app = { view, docId: "x", author: () => "Malcolm", markDirty() {}, scroller: null, rawDispatch: (tr) => { view.state = view.state.apply(tr); } };
  const c = new Comments(app, new El("div"));
  app.comments = c;
  const threads = { c1: { thread: [{ author: "Ann", date: "", text: "Which leaves?" }], resolved: false } };
  for (const id of extra) threads[id] = { thread: [{ author: "Ben", date: "", text: `Note ${id}` }], resolved: false };
  c.load({ comments: threads });
  view.focus();
  c.render();
  const p = 1 + doc.child(0).nodeSize;   // (the paragraph's start)
  const select = (from, to = from) => { view.state = view.state.apply(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to))); };
  const box = (id) => c.cards.find((x) => x.id === id)?.ta;
  const activeCard = () => c.cards.filter((x) => x.card.classList.contains("active")).map((x) => x.id);
  return { c, view, p, select, box, activeCard, editor };
}

test("a new comment on exactly the words of another: the cursor goes to its own box", async () => {
  const s = setup();
  s.select(s.p + 1, s.p + 7);           // ("Leaves", c1's words)
  s.c.render();
  assert.equal(s.c.active, "c1");
  s.c.add();
  const id = Object.keys(s.c.threads).find((k) => k !== "c1");
  assert.equal(s.c.active, id, "the new comment is the active one");
  await tick();
  assert.equal(globalThis.document.activeElement, s.box(id), "typing goes in the new comment's box");
  assert.notEqual(globalThis.document.activeElement, s.box("c1"), "not c1's Reply box");
  // (and it stays the active one as the window redraws the cards while it's typed in)
  s.c.render();
  s.c.render();
  assert.equal(s.c.active, id);
  assert.deepEqual(s.activeCard(), [id]);
  // (posted: still that one, its Reply box still the one with the cursor)
  s.box(id).value = "Only the young ones.";
  s.box(id).listeners.keydown({ key: "Enter", metaKey: true, preventDefault() {} });
  assert.equal(s.c.threads[id].thread.length, 1);
  assert.equal(s.c.active, id);
  assert.equal(globalThis.document.activeElement, s.box(id));
});

test("a new comment on words starting where another's do, and longer: the cursor goes to its own box", async () => {
  const s = setup();
  s.select(s.p + 1, s.p + 12);          // ("Leaves grow": c1 is the inner one at the cursor)
  s.c.add();
  const id = Object.keys(s.c.threads).find((k) => k !== "c1");
  assert.equal(s.c.active, id);
  await tick();
  assert.equal(globalThis.document.activeElement, s.box(id));
  s.c.render();
  assert.equal(s.c.active, id, "kept while its box is typed in");
});

test("clicked back into the text: the comment there is the active one again", async () => {
  const s = setup();
  s.select(s.p + 1, s.p + 12);
  s.c.add();
  await tick();
  s.view.focus();                         // (the click puts the focus back in the text)
  s.c.movedByYou = true;
  s.select(s.p + 3);
  s.c.render();
  assert.equal(s.c.active, "c1", "the innermost comment at the cursor, as before");
});

test("two comments on the same words: clicking either card makes that one active", () => {
  const s = setup(["c2"]);
  s.select(s.p + 3);
  s.c.render();
  const first = s.c.active;
  assert.ok(first === "c1" || first === "c2");
  const other = first === "c1" ? "c2" : "c1";
  s.c.goTo(other);
  assert.equal(s.c.active, other, "the clicked card's comment");
  assert.deepEqual(s.activeCard(), [other]);
  assert.equal(s.c.activeAt(s.view.state), other, "Review ▸ Reply/Resolve/Delete act on it too");
  s.c.render();
  assert.equal(s.c.active, other, "kept as the window redraws");
  s.c.goTo(first);
  assert.equal(s.c.active, first);
});

test("commentAt: a preferred comment only breaks a tie, the innermost still wins", () => {
  const N = schema.nodes, M = schema.marks.comment;
  const a = M.create({ id: "a" }), b = M.create({ id: "b" }), o = M.create({ id: "o" });
  const doc = N.doc.create(null, [N.paragraph.create(null, [schema.text("x "), schema.text("same", [o, a, b]), schema.text(" more", [o])])]);
  const at = (pos, prefer) => commentAt(EditorState.create({ doc, selection: TextSelection.create(doc, pos) }), prefer);
  assert.equal(at(4), "a", "a tie, nothing preferred: the first, as before");
  assert.equal(at(4, "b"), "b");
  assert.equal(at(4, "a"), "a");
  assert.equal(at(4, "o"), "a", "o is longer: the inner ones still win");
  assert.equal(at(4, "zz"), "a");
});
