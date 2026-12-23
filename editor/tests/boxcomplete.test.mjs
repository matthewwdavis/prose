// Tab completion in plain text boxes (boxcomplete.js): a comment's reply box shows the grey rest of
// the word over the box (a see-through copy with the box's font, padding, width and scroll), Tab takes
// it and keeps the cursor in the box, Escape puts it away, the box's own Tab and Escape work when
// nothing shows, the Complete Words switch turns it off. (A small stand-in for the page.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { CompletionIndex } from "../src/completion.js";
import { typedInBox, ghostBox, layoutGhost, BoxCompletion, COPIED } from "../src/boxcomplete.js";

class Node0 {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.attrs = {};
    this.listeners = {};
    this.dataset = {};
    this.className = "";
    this._text = "";
    this.scrollTop = 0;
    this.scrollLeft = 0;
  }
  get isConnected() { let e = this; while (e.parentNode) e = e.parentNode; return e === this.ownerDocument.body; }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  insertBefore(c, ref) { c.parentNode = this; const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this); this.parentNode = null; }
  get nextSibling() { const s = this.parentNode && this.parentNode.children; return s ? s[s.indexOf(this) + 1] || null : null; }
  set textContent(t) { this.children = []; this._text = t; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(type, f) { (this.listeners[type] ||= []).push(f); }
  removeEventListener(type, f) { this.listeners[type] = (this.listeners[type] || []).filter((g) => g !== f); }
  dispatchEvent(e) {
    let stopped = false;
    e.stopImmediatePropagation = () => { stopped = true; e.stoppedImmediate = true; };
    e.stopPropagation ||= () => {};
    e.preventDefault = () => { e.defaultPrevented = true; };
    for (const f of [...(this.listeners[e.type] || [])]) { if (stopped) break; f(e); }
    return !e.defaultPrevented;
  }
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0 }; }
}

class TextArea extends Node0 {
  constructor(doc) {
    super("textarea", doc);
    this.value = "";
    this.selectionStart = 0;
    this.selectionEnd = 0;
    Object.assign(this, { offsetLeft: 10, offsetTop: 50, clientLeft: 1, clientTop: 1, clientWidth: 228, clientHeight: 40 });
  }
  focus() { this.ownerDocument.activeElement = this; }
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
  setRangeText(t, a, b, mode) { this.value = this.value.slice(0, a) + t + this.value.slice(b); if (mode === "end") this.selectionStart = this.selectionEnd = a + t.length; }
  // (as the card's box sits: 10 px in, 50 px down its card, which is at 100, 200)
  getBoundingClientRect() { return { left: 110, top: 250, right: 340, bottom: 292 }; }
}

function page() {
  const doc = { activeElement: null, defaultView: null, commands: [] };
  doc.body = new Node0("body", doc);
  doc.createElement = (t) => (t === "textarea" ? new TextArea(doc) : new Node0(t, doc));
  doc.createTextNode = (t) => { const n = new Node0("#text", doc); n._text = t; return n; };
  // (the web view's own typing: insertText at the cursor, an input event after)
  doc.execCommand = (cmd, _ui, text) => {
    const ta = doc.activeElement;
    if (cmd !== "insertText" || !(ta instanceof TextArea)) return false;
    doc.commands.push(text);
    ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, "end");
    ta.dispatchEvent({ type: "input", inputType: "insertText", data: text });
    return true;
  };
  const cs = { color: "rgb(20, 20, 20)", fontFamily: "Helvetica", fontSize: "12.5px", lineHeight: "17px", paddingTop: "4px", paddingRight: "6px",
    paddingBottom: "4px", paddingLeft: "6px", whiteSpace: "pre-wrap", overflowWrap: "break-word" };
  doc.defaultView = { getComputedStyle: () => cs, Event: class { constructor(type, o = {}) { this.type = type; Object.assign(this, o); } } };
  doc.defaultView.InputEvent = doc.defaultView.Event;
  const card = doc.body.appendChild(new Node0("div", doc));
  card.getBoundingClientRect = () => ({ left: 100, top: 200, right: 350, bottom: 320 });
  const ta = card.appendChild(new TextArea(doc));
  return { doc, card, ta, cs };
}

const index = () => {
  const idx = new CompletionIndex();
  idx.set("doc", [["chromoanagenesis", 6], ["chromosome", 2]]);
  idx.set("common", [["because", 7], ["become", 7]]);
  return idx;
};
// (setImmediate first: Node delivers later()'s messages before it runs, which a 5 ms timer alone
// doesn't promise on a busy machine, the CI's, where the timer can come due first)
const tick = () => new Promise((r) => setImmediate(() => setTimeout(r, 5)));
// (a letter typed as the web view types it: into the box, then an input event)
function type(ta, text) {
  for (const ch of text) {
    ta.setRangeText(ch, ta.selectionStart, ta.selectionEnd, "end");
    ta.dispatchEvent({ type: "input", inputType: "insertText", data: ch });
  }
}
const key = (ta, name, mods = {}) => {
  const e = { type: "keydown", key: name, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...mods };
  ta.dispatchEvent(e);
  return e;
};
const ghostOf = (ta) => (ta.__completion.el && ta.__completion.el.style.display !== "none" ? ta.__completion.el.children.find((c) => c.className === "completion-ghost")?.textContent || "" : "");

test("the word being typed in a box: at the end of a word, three letters or more, nothing else on its line", () => {
  assert.deepEqual(typedInBox("We saw chr", 10), { typed: "chr", at: 10 });
  assert.deepEqual(typedInBox("We saw chr\nnext line", 10), { typed: "chr", at: 10 }, "the line after doesn't matter");
  assert.deepEqual(typedInBox("chr   ", 3), { typed: "chr", at: 3 }, "spaces after it: nothing covered");
  assert.equal(typedInBox("We saw ch", 9), null, "two letters");
  assert.equal(typedInBox("We saw chr here", 10), null, "words after it on the line: the grey would cover them");
  assert.equal(typedInBox("chromo", 3), null, "in the middle of a word");
  assert.equal(typedInBox("We saw chr", 7, 10), null, "letters selected");
  assert.equal(typedInBox("Wild-", 5), null, "a hyphen last");
});

test("the see-through copy: over the box's inside, its font, padding, wrapping and scroll; the text to the cursor invisible, the rest grey", () => {
  const { doc, ta, cs } = page();
  ta.value = "We saw chr";
  ta.scrollTop = 17;
  assert.deepEqual(ghostBox(ta), { left: 11, top: 51, width: 228, height: 40 }, "inside the border, not over the scroll bar");
  const el = doc.createElement("div");
  const g = layoutGhost(ta, el, "We saw chr", "omoanagenesis", cs);
  assert.equal(el.style.left, "11px");
  assert.equal(el.style.top, "51px");
  assert.equal(el.style.width, "228px");
  assert.equal(el.style.boxSizing, "border-box");
  for (const k of ["fontFamily", "fontSize", "lineHeight", "paddingLeft", "paddingTop", "whiteSpace", "overflowWrap"]) assert.equal(el.style[k], cs[k], k);
  assert.ok(COPIED.includes("letterSpacing") && COPIED.includes("wordBreak"));
  assert.equal(el.style.color, "transparent", "the typed text invisible (the box's own shows)");
  assert.equal(el.style.pointerEvents, "none", "clicks go to the box");
  assert.equal(el.scrollTop, 17, "scrolled as the box is");
  assert.deepEqual(el.children.map((c) => c.tagName), ["#TEXT", "WBR", "SPAN"], "a line may break just before the grey");
  assert.equal(el.children[0].textContent, "We saw chr");
  assert.equal(g.textContent, "omoanagenesis");
  assert.equal(g.style.color, cs.color, "the grey in the box's own colour (faded by .completion-ghost)");
});

test("typing in a box: the grey after the cursor; Tab takes it and stays in the box; Escape puts it away", async () => {
  const { doc, card, ta } = page();
  const idx = index();
  let escapes = 0, tabs = 0;
  const stats = { jobs: 0, ms: 0, shown: 0 };
  new BoxCompletion(ta, { lookup: (t) => idx.lookup(t), stats });
  // (the comment card's own keys, added after: Escape leaves the box)
  ta.addEventListener("keydown", (e) => { if (e.key === "Escape") escapes++; if (e.key === "Tab") tabs++; });
  ta.focus();
  type(ta, "We saw chr");
  assert.equal(ghostOf(ta), "", "not during the keystroke");
  await tick();
  assert.equal(ghostOf(ta), "omoanagenesis");
  assert.equal(ta.__completion.el.parentNode, card, "laid in the card, right after the box");
  assert.equal(card.children[1], ta.__completion.el);
  assert.equal(ta.value, "We saw chr", "not in the box's text");
  assert.equal(stats.shown, 1);
  // (Shift, as for a capital, keeps it)
  key(ta, "Shift", { shiftKey: true });
  assert.equal(ghostOf(ta), "omoanagenesis");
  const e = key(ta, "Tab");
  assert.ok(e.defaultPrevented, "Tab doesn't move on to the next button");
  assert.ok(e.stoppedImmediate);
  assert.equal(tabs, 0);
  assert.equal(ta.value, "We saw chromoanagenesis");
  assert.equal(ta.selectionStart, ta.value.length, "the cursor after the word");
  assert.equal(doc.activeElement, ta, "still in the box");
  assert.deepEqual(doc.commands, ["omoanagenesis"], "typed in as the web view types (its Undo takes it back)");
  await tick();
  assert.equal(ghostOf(ta), "", "nothing new straight after");
  // Escape: the grey goes, the box's own Escape doesn't run
  type(ta, " and chr");
  await tick();
  assert.equal(ghostOf(ta), "omoanagenesis");
  const esc = key(ta, "Escape");
  assert.ok(esc.defaultPrevented);
  assert.equal(ghostOf(ta), "");
  assert.equal(escapes, 0, "the card's Escape not run while the grey showed");
  assert.equal(ta.value, "We saw chromoanagenesis and chr");
  // With nothing showing, Tab and Escape are the box's
  const t2 = key(ta, "Tab");
  assert.ok(!t2.defaultPrevented, "Tab moves on as usual");
  key(ta, "Escape");
  assert.equal(escapes, 1);
});

test("in a box: the grey's next letter typed keeps it, a letter shorter; an arrow key, a click or leaving the box puts it away", async () => {
  const { ta } = page();
  const idx = index();
  new BoxCompletion(ta, { lookup: (t) => idx.lookup(t) });
  ta.focus();
  type(ta, "chr");
  await tick();
  assert.equal(ghostOf(ta), "omoanagenesis");
  type(ta, "o");
  assert.equal(ghostOf(ta), "moanagenesis", "no flicker: shorter at once");
  type(ta, "x");
  assert.equal(ghostOf(ta), "", "another letter: gone");
  ta.setRangeText("", 4, 5, "end");
  ta.dispatchEvent({ type: "input", inputType: "deleteContentBackward" });
  await tick();
  assert.equal(ghostOf(ta), "", "deleting doesn't offer");
  type(ta, "m");
  await tick();
  assert.equal(ghostOf(ta), "oanagenesis");
  key(ta, "ArrowLeft");
  assert.equal(ghostOf(ta), "");
  type(ta, "o");
  await tick();
  ta.dispatchEvent({ type: "blur" });
  assert.equal(ghostOf(ta), "");
});

test("in a box: nothing with Complete Words off, words after the cursor, or the box left before the lookup", async () => {
  const { doc, ta } = page();
  const idx = index();
  let on = false;
  new BoxCompletion(ta, { lookup: (t) => idx.lookup(t), on: () => on });
  ta.focus();
  type(ta, "chr");
  await tick();
  assert.equal(ghostOf(ta), "", "switched off");
  on = true;
  ta.value = "chr here";
  ta.setSelectionRange(3, 3);
  type(ta, "o");
  await tick();
  assert.equal(ghostOf(ta), "", "words after it on the line");
  ta.value = "";
  ta.setSelectionRange(0, 0);
  type(ta, "chr");
  doc.activeElement = null;
  await tick();
  assert.equal(ghostOf(ta), "", "the box was left");
  const tab = key(ta, "Tab");
  assert.ok(!tab.defaultPrevented);
});

test("a comment card's reply box gets completion before its own keys (Escape, ⌘↩)", async () => {
  // (a stand-in for the page, just what the comment cards use)
  const { doc } = page();
  doc.head = new Node0("head", doc);
  doc.getElementById = () => null;
  const parseCard = (el, html) => {
    el.children = [];
    if (html.includes("<textarea")) el.appendChild(new TextArea(doc));
    for (const name of ["post", "resolve", "delete"]) if (html.includes(`class="${name}"`)) { const b = el.appendChild(new Node0("button", doc)); b.className = name; }
  };
  const all = (el) => el.children.flatMap((c) => [c, ...all(c)]);
  const decorate = (el) => {
    Object.defineProperty(el, "innerHTML", { set: (h) => parseCard(el, h), get: () => "", configurable: true });
    el.classList = { toggle() {}, contains: (c) => el.className.split(" ").includes(c) };
    el.querySelectorAll = (sel) => all(el).filter((e) => (sel.endsWith("textarea") ? e.tagName === "TEXTAREA" : sel.startsWith(".") && (e.className || "").split(" ").includes(sel.slice(1))));
    el.querySelector = (sel) => el.querySelectorAll(sel)[0] || null;
    el.offsetHeight = 40;
    el.closest = () => el;
    return el;
  };
  const make = doc.createElement;
  doc.createElement = (t) => decorate(make(t));
  globalThis.location = { pathname: "/ui/index.html", search: "" };
  globalThis.document = doc;
  const { Comments } = await import("../src/comments.js");
  const N = schema.nodes;
  const pm = N.doc.create(null, [N.title.create(null, schema.text("Reply")),
    N.paragraph.create(null, [schema.text("Leaves ", [schema.marks.comment.create({ id: "c1" })]), schema.text("grow.")])]);
  const view = { state: EditorState.create({ doc: pm }), dom: { isConnected: true }, coordsAtPos: () => ({ top: 0, bottom: 10 }), focus() {} };
  const boxes = [];
  const app = { view, docId: "x", author: () => "Malcolm", markDirty() {}, scroller: null, rawDispatch: (tr) => { view.state = view.state.apply(tr); },
    completion: { box: (ta) => boxes.push({ ta, keysBefore: (ta.listeners.keydown || []).length }) } };
  const c = new Comments(app, doc.createElement("div"));
  c.load({ comments: { c1: { thread: [{ author: "Ann", date: "", text: "Which trees?" }], resolved: false } } });
  c.render();
  const ta = c.el.querySelector(".comment-card textarea");
  assert.ok(ta, "the reply box");
  assert.equal(boxes.length, 1);
  assert.equal(boxes[0].ta, ta);
  assert.equal(boxes[0].keysBefore, 0, "its Tab and Escape come before the card's");
  delete globalThis.document;
});
