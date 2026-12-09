// To-dos (todos.js): a comment ticked To-do, listed while open, Done closes it (resolved), Reopen opens
// it again; Check for Submission lists each open one as an error (Go To, Done); kept in the saved
// threads. (A small stand-in for the page, as in commentcards.test.mjs.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { checkDocument } from "../src/check.js";
import { setTodo, todoList, todoIssues, openLine, isOpenTodo } from "../src/todos.js";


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

const N = schema.nodes;
const m = (id) => [schema.marks.comment.create({ id })];
function setup() {
  const doc = N.doc.create(null, [N.title.create(null, schema.text("To-dos")),
    N.paragraph.create(null, [schema.text("The "), schema.text("roots", m("c2")), schema.text(" grew "), schema.text("23 plants", m("c1")), schema.text(" in shade.")])]);
  const view = { state: EditorState.create({ doc }), dom: { isConnected: true }, coordsAtPos: () => ({ top: 0, bottom: 10 }), focus() {} };
  view.dispatch = (tr) => { view.state = view.state.apply(tr); };
  let soon = 0, flashed = "";
  const app = { view, docId: "x", author: () => "Matthew", markDirty() {}, scroller: null, rawDispatch: (tr) => view.dispatch(tr),
    flash: (t) => { flashed = t; }, todoPane: { soon: () => { soon++; } } };
  const c = new Comments(app, new El("div"));
  c.load({ comments: { c1: { thread: [{ author: "Ann", date: "", text: "Check this number" }], resolved: false, todo: true },
    c2: { thread: [{ author: "Ben", date: "", text: "Which roots?" }], resolved: false } } });
  return { c, view, app, soon: () => soon, flashed: () => flashed };
}

test("A comment ticked To-do: in the list while open, in the document's order; Done (resolved) takes it off; untick takes it out", () => {
  const { c, view, soon } = setup();
  const list = () => todoList(c.threads, c.places(), view.state.doc);
  assert.deepEqual(list().map((t) => [t.id, t.text, t.words, t.author]), [["c1", "Check this number", "23 plants", "Ann"]]);
  c.setTodo("c2", true);
  assert.deepEqual(list().map((t) => t.id), ["c2", "c1"], "in the order they come in the text");
  assert.ok(soon() > 0, "the To-do List is told");
  c.resolve("c1", true);
  assert.deepEqual(list().map((t) => t.id), ["c2"]);
  assert.deepEqual(todoList(c.threads, c.places(), view.state.doc, "done").map((t) => t.id), ["c1"]);
  c.resolve("c1", false);
  assert.equal(list().length, 2, "Reopen: open again");
  c.setTodo("c2", false);
  assert.equal(c.threads.c2.todo, undefined, "not a to-do: nothing kept for it");
  assert.equal(setTodo(c.threads, "c2", false), false, "nothing changed");
  assert.equal(setTodo(c.threads, "nope", true), false);
  // (a new comment, not written yet, isn't a to-do to list)
  assert.equal(isOpenTodo({ todo: true, thread: [], resolved: false }), false);
  assert.equal(openLine(1), "1 to-do still open");
  assert.equal(openLine(3), "3 to-dos still open");
});

test("Kept in the saved threads; a to-do card says To-do and its Resolve reads Done", () => {
  const { c, view } = setup();
  assert.equal(c.data().comments.c1.todo, true);
  assert.equal(c.data().comments.c2.todo, undefined);
  const at = (w) => { let p = null; view.state.doc.descendants((n, pos) => { if (p === null && n.isText && n.text.includes(w)) p = pos + n.text.indexOf(w); return p === null; }); return p; };
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at("23") + 1)));
  c.render();
  const card = (id) => c.el.querySelector(`.comment-card[data-id="${id}"]`);
  assert.ok(card("c1").classList.contains("todo"));
  assert.match(card("c1").innerHTML, /comment-todo-tag">To-do</);
  assert.match(card("c1").innerHTML, /class="resolve">Done</);
  assert.match(card("c1").innerHTML, /comment-todo-box"[^>]*><input type="checkbox" checked> To-do/);
  assert.match(card("c2").innerHTML, /class="resolve">Resolve</);
  assert.doesNotMatch(card("c2").innerHTML, /comment-todo-tag/);
  // (done: resolved, its card hidden with the resolved ones; shown, it says it's done and Reopen)
  c.resolve("c1", true);
  assert.equal(card("c1"), null);
  c.showResolved = true;
  c.render();
  assert.match(card("c1").innerHTML, /To-do: done/);
  assert.match(card("c1").innerHTML, /class="resolve">Reopen</);
});

test("New To-do: a comment on the selection, ticked To-do; nothing selected and no word there: says so", () => {
  const { c, view, flashed } = setup();
  const p = view.state.doc.child(1);
  const start = view.state.doc.child(0).nodeSize + 1;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start + p.textContent.indexOf("shade"), start + p.textContent.indexOf("shade") + 5)));
  assert.ok(c.addTodo());
  assert.equal(c.threads[c.active].todo, true);
  // (an empty paragraph: no words for it)
  const doc2 = N.doc.create(null, [N.title.create(null, schema.text("T")), N.paragraph.create()]);
  view.state = EditorState.create({ doc: doc2, selection: TextSelection.create(doc2, 4) });
  assert.equal(c.addTodo(), false);
  assert.match(flashed(), /Select the words/);
});

test("Check for Submission: each open to-do an error with Go To and Done; none when all are done", () => {
  const doc = N.doc.create(null, [N.title.create(null, schema.text("Roots")), N.paragraph.create(null, schema.text("Text."))]);
  const J = { name: "General", label: "Fig.", look: {}, figure_widths_mm: {}, figure_refs: { main: ["Fig.", "Figs."] } };
  const todos = [{ id: "c1", pos: 9, words: "23 plants", text: "Check this number", author: "Ann" }, { id: "c9", pos: null, words: "", text: "", author: "" }];
  const out = checkDocument({ doc, journal: J, meta: {}, references: [], placeholders: new Set(), limits: null, openTodos: todos });
  const mine = out.filter((i) => i.fix && i.fix.key === "todoDone");
  assert.equal(mine.length, 2);
  assert.equal(mine[0].severity, "error");
  assert.equal(mine[0].text, "To-do still open: “Check this number” (on “23 plants”), from Ann. Tick Done when it’s done.");
  assert.equal(mine[0].pos, 9);
  assert.deepEqual(mine[0].fix, { key: "todoDone", label: "Done", id: "c1" });
  assert.equal("pos" in mine[1], false, "a to-do with nowhere to go to: Done only");
  const none = checkDocument({ doc, journal: J, meta: {}, references: [], placeholders: new Set(), limits: null, openTodos: [] });
  assert.equal(none.filter((i) => i.fix && i.fix.key === "todoDone").length, 0);
  assert.deepEqual(todoIssues(undefined), []);
});
