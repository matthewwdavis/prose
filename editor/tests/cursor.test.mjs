// The cursor at the page and column marks (pages.js, breakcaret.js) and ⌘-click after ⌘C
// (cmdchord.js): which line a press in a mark's gap goes to; the place a mark sits leaning (the cursor
// drawn at the end of the line above it), kept while typing there and dropped when the cursor moves
// off; and a click with ⌘ still down from ⌘C counted as a plain click.
import { changedAbove } from "../src/holdplace.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, NodeSelection, TextSelection } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { pagesPlugin, pagesKey, keptLean, withLean, carryStart, pageAt } from "../src/pages.js";
import { bandSide, inBand, wordAround, multiClickRange } from "../src/breakcaret.js";
import { chordTracker } from "../src/cmdchord.js";

const N = schema.nodes;
const p = (text) => N.paragraph.create(null, schema.text(text));

test("a press between the line above a mark and the line below goes to the nearer line; on the label too", () => {
  const above = { top: 470, bottom: 487 }, below = { top: 501, bottom: 518 }, mark = { top: 493, bottom: 495 };
  assert.equal(bandSide(mark, above, below, 488), "above");
  assert.equal(bandSide(mark, above, below, 493.5), "above");
  assert.equal(bandSide(mark, above, below, 495), "below");
  assert.equal(bandSide(mark, above, below, 500), "below");
  // (no text above the mark, or none below: the other line)
  assert.equal(bandSide(mark, null, below, 480), "below");
  assert.equal(bandSide(mark, above, null, 510), "above");
  // In the band: the gap and the mark itself, not the lines' own boxes; its label wherever it reaches
  const label = { left: 828, right: 876, top: 485, bottom: 500 };
  assert.ok(inBand(mark, label, above, below, 300, 490));
  assert.ok(inBand(mark, label, above, below, 300, 494));
  assert.ok(!inBand(mark, label, above, below, 300, 480));
  assert.ok(!inBand(mark, label, above, below, 300, 505));
  assert.ok(inBand(mark, label, above, below, 850, 486));
  assert.ok(!inBand(mark, null, above, below, 850, 486));
  // Between two paragraphs, a figure before the mark ends the band at its edge, though its legend's
  // last line (the text above) is far up
  const legend = { top: 200, bottom: 217 }, figureEdge = { top: 480, bottom: 520 };
  assert.ok(inBand(mark, null, legend, below, 300, 300));
  assert.ok(!inBand(mark, null, legend, below, 300, 300, figureEdge));
  assert.ok(inBand(mark, null, legend, below, 300, 485, figureEdge));
});

function sample() {
  // "One two three four." with page 2 starting at "four"
  const doc = N.doc.create(null, [p("One two three four."), p("Five.")]);
  const at = 1 + "One two three ".length;
  let state = EditorState.create({ doc, plugins: [pagesPlugin(() => {})] });
  state = state.apply(state.tr.setMeta(pagesKey, { mode: "draft", starts: [{ page: 1, pos: 0 }, { page: 2, pos: at }], cols: [] }));
  return { state, at };
}

const widgets = (s) => pagesKey.get(s).props.decorations(s).find(0, s.doc.content.size).filter((d) => d.spec.key && d.spec.key.startsWith("pb2"));

test("the place a page starts leans while the cursor is put there from the line above: its mark draws after the cursor", () => {
  let { state, at } = sample();
  assert.equal(widgets(state)[0].spec.side, -1);
  // Put there, leaning: the mark goes after the cursor
  state = state.apply(withLean(state.tr.setSelection(TextSelection.create(state.doc, at)), at));
  assert.equal(pagesKey.getState(state).lean, at);
  assert.equal(widgets(state)[0].spec.side, 1);
  assert.match(widgets(state)[0].spec.key, /-lean$/);
  // Typing there goes on the line above: the page's start moves on with the text
  state = state.apply(state.tr.insertText("and "));
  assert.equal(pagesKey.getState(state).lean, at + 4);
  assert.equal(pagesKey.getState(state).starts[1].pos, at + 4);
  assert.equal(widgets(state)[0].from, at + 4);
  assert.equal(state.doc.textBetween(at, at + 4), "and ");
  // The cursor moved off: the mark draws the cursor below it again, and stays where it is
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at + 6)));
  assert.equal(pagesKey.getState(state).lean, null);
  assert.equal(widgets(state)[0].spec.side, -1);
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at + 4)));
  state = state.apply(state.tr.insertText("x"));
  assert.equal(pagesKey.getState(state).starts[1].pos, at + 4);   // (typed below the mark, without a lean)
});

test("a lean holds only at a page's or column's start inside a paragraph, with the cursor alone there; a new render keeps it", () => {
  let { state, at } = sample();
  const sel = (a, b = a) => TextSelection.create(state.doc, a, b);
  const starts = pagesKey.getState(state).starts;
  assert.equal(keptLean(at, sel(at), starts, [], state.doc), at);
  assert.equal(keptLean(at, sel(at - 2, at), starts, [], state.doc), null);
  assert.equal(keptLean(at - 1, sel(at - 1), starts, [], state.doc), null);
  assert.equal(keptLean(at - 1, sel(at - 1), starts, [{ page: 1, pos: at - 1 }], state.doc), at - 1);
  // (between two paragraphs: no place for a cursor to lean)
  const between = state.doc.firstChild.nodeSize;
  assert.equal(keptLean(between, { empty: true, head: between }, [{ page: 2, pos: between }], [], state.doc), null);
  // The pages typeset again with the page still starting there: still leaning
  state = state.apply(withLean(state.tr.setSelection(sel(at)), at));
  state = state.apply(state.tr.setMeta(pagesKey, { starts: [{ page: 1, pos: 0 }, { page: 2, pos: at }], cols: [] }));
  assert.equal(pagesKey.getState(state).lean, at);
  // ... and starting elsewhere now: not
  state = state.apply(state.tr.setMeta(pagesKey, { starts: [{ page: 1, pos: 0 }, { page: 2, pos: at - 4 }], cols: [] }));
  assert.equal(pagesKey.getState(state).lean, null);
});

test("⌘-click selects the sentence only when ⌘ went down for it: still down from ⌘C or ⌘X, the click is a plain click", () => {
  const t = chordTracker(true);
  const key = (type, k, meta) => t.key({ type, key: k, metaKey: meta, ctrlKey: false });
  const click = (meta) => ({ metaKey: meta, ctrlKey: false });
  // ⌘ pressed, clicked: a ⌘-click
  key("keydown", "Meta", true);
  assert.ok(t.commandClick(click(true)));
  assert.ok(!t.staleCommand(click(true)));
  // ⌘C with it, ⌘ still down: a plain click
  key("keydown", "c", true);
  assert.ok(!t.commandClick(click(true)));
  assert.ok(t.staleCommand(click(true)));
  // let go and pressed again: a ⌘-click again
  key("keyup", "Meta", false);
  assert.ok(!t.commandClick(click(true)));
  key("keydown", "Meta", true);
  assert.ok(t.commandClick(click(true)));
  // ⌘X, then the window lost the keyboard: not a ⌘-click until ⌘ is pressed again
  key("keydown", "x", true);
  assert.ok(!t.commandClick(click(true)));
  key("keydown", "Meta", true);
  t.blur();
  assert.ok(!t.commandClick(click(true)));
  // ⌘ pressed, the button down, ⌘ let go before the button comes up: still a ⌘-click
  key("keydown", "Meta", true);
  t.press();
  key("keyup", "Meta", false);
  assert.ok(t.commandClick(click(true)));
  // ... but not the next click, with ⌘ still down after ⌘C
  key("keydown", "Meta", true);
  key("keydown", "c", true);
  t.press();
  assert.ok(!t.commandClick(click(true)) && t.staleCommand(click(true)));
  // A click without ⌘ is neither
  assert.ok(!t.commandClick(click(false)) && !t.staleCommand(click(false)));
  // (27 Nov 2026) ⌘ let go reaching the page before the click it was pressed for (WebKit's key and
  // mouse queues; the page busy, or the self-test's clicks): the click says ⌘ is down, the press was
  // fresh, so it's a ⌘-click; after ⌘C it isn't; nor a second after the press
  let ms = 0;
  const r = chordTracker(true, () => ms);
  const rkey = (type, k, meta) => r.key({ type, key: k, metaKey: meta, ctrlKey: false });
  rkey("keydown", "Meta", true);
  ms += 5;
  rkey("keyup", "Meta", false);
  ms += 5;
  r.press();
  assert.ok(r.commandClick(click(true)) && !r.staleCommand(click(true)), "the release came first");
  rkey("keydown", "Meta", true);
  rkey("keydown", "c", true);
  rkey("keyup", "Meta", false);
  r.press();
  assert.ok(!r.commandClick(click(true)) && r.staleCommand(click(true)), "after ⌘C: plain");
  rkey("keydown", "Meta", true);
  rkey("keyup", "Meta", false);
  ms += 1500;
  r.press();
  assert.ok(!r.commandClick(click(true)), "a second and more after: not that press's");
  // (the window losing the keyboard forgets it)
  rkey("keydown", "Meta", true);
  rkey("keyup", "Meta", false);
  r.blur();
  r.press();
  assert.ok(!r.commandClick(click(true)));
  // Off the Mac: Ctrl, the same way (⌘ isn't it)
  const w = chordTracker(false);
  w.key({ type: "keydown", key: "Control", ctrlKey: true, metaKey: false });
  assert.ok(w.commandClick({ ctrlKey: true, metaKey: false }));
  w.key({ type: "keydown", key: "c", ctrlKey: true, metaKey: false });
  assert.ok(!w.commandClick({ ctrlKey: true, metaKey: false }) && w.staleCommand({ ctrlKey: true, metaKey: false }));
});

// A double- or triple-click on a page mark, its label or its gap (breakcaret.js multiClickOnMark):
// the word at the spot a click puts the cursor, or the paragraph (WebKit's own selected nothing there)
test("a double-click's word: the word the spot is in or at the end of, its punctuation left out", () => {
  const t = "Shoots branch, at node’s end-points (Fig. 2).";
  assert.deepEqual(wordAround(t, 2), [0, 6]);           // in "Shoots"
  assert.deepEqual(wordAround(t, 6), [0, 6]);           // at its end
  assert.deepEqual(wordAround(t, 7), [7, 13]);          // at "branch"'s start
  assert.equal(wordAround(t, 14), null);                // between ", " and "at"? on the space
  assert.deepEqual(wordAround(t, 20), [18, 24]);        // "node’s", apostrophe kept inside
  assert.deepEqual(wordAround(t, 27), [25, 35]);        // "end-points", hyphen inside
  assert.equal(wordAround("", 0), null);
});

test("a double-click on a mark selects the nearer line's word; a triple-click the whole paragraph, both sides of the mark", () => {
  const N = schema.nodes;
  const doc = N.doc.create(null, [N.paragraph.create(null, schema.text("Leaves grow early. Its sentences run on over a page."))]);
  const at = (word) => 1 + doc.textContent.indexOf(word);
  assert.deepEqual(multiClickRange(doc, at("early") + 2, 2), { from: at("early"), to: at("early") + 5 });
  assert.deepEqual(multiClickRange(doc, at("Its"), 2), { from: at("Its"), to: at("Its") + 3 });
  // (on a space: the cursor there, nothing selected)
  assert.deepEqual(multiClickRange(doc, at(" Its"), 2), { from: at(" Its"), to: at(" Its") });
  assert.deepEqual(multiClickRange(doc, at("Its"), 3), { from: 1, to: 1 + doc.textContent.length });
});

// 21 Dec 2026: the cursor hopping at the marks again, once the pages catch up with the typing
test("a render that puts a page's start on the cursor keeps the cursor at the end of the line it's on; one already below its mark stays below", () => {
  const { at } = sample();
  const doc = N.doc.create(null, [p("One two three four."), p("Five.")]);
  let state = EditorState.create({ doc, plugins: [pagesPlugin(() => {})] });
  const render = (pos, cols = []) => { state = state.apply(state.tr.setMeta(pagesKey, { starts: [{ page: 1, pos: 0 }, { page: 2, pos }], cols })); return pagesKey.getState(state).lean; };
  render(at - 4);
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at)));
  // The page's start moves onto the cursor: it stays on its line, the mark after it
  assert.equal(render(at), at);
  assert.equal(widgets(state)[0].spec.side, 1);
  // ... a column's start too
  render(at - 4);
  assert.equal(render(at - 4, [{ page: 1, pos: at }]), at);
  // Clicked at the start of the page's first line, below the mark: the next render leaves it there
  render(at);
  state = state.apply(withLean(state.tr.setSelection(TextSelection.create(state.doc, at)), null));
  assert.equal(render(at), null);
  // Text selected: nothing leans
  render(at - 4);
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at, at + 2)));
  assert.equal(render(at), null);
});

test("text typed at the end of a page while the pages are being typeset stays on that page when they come back", () => {
  const { at } = sample();
  const doc = N.doc.create(null, [p("One two three four."), p("Five.")]);
  let state = EditorState.create({ doc, plugins: [pagesPlugin(() => {})] });
  const run = (leaning) => {
    const steps = [];
    let s = state.apply(state.tr.setMeta(pagesKey, { starts: [{ page: 1, pos: 0 }, { page: 2, pos: at }] }));
    s = s.apply(withLean(s.tr.setSelection(TextSelection.create(s.doc, at)), leaning ? at : null));
    for (const ch of "and ") { const tr = s.tr.insertText(ch); steps.push({ mapping: tr.mapping, lean: pagesKey.getState(s).lean }); s = s.apply(tr); }
    const pos = carryStart(at, steps);
    s = s.apply(s.tr.setMeta(pagesKey, { starts: [{ page: 1, pos: 0 }, { page: 2, pos }] }));
    return { pos, head: s.selection.head, lean: pagesKey.getState(s).lean, page: pageAt(s, s.selection.head) };
  };
  assert.deepEqual(run(true), { pos: at + 4, head: at + 4, lean: at + 4, page: 1 });   // (typed on the line above)
  assert.deepEqual(run(false), { pos: at, head: at + 4, lean: null, page: 2 });        // (typed at the start of the page)
});

test("Break Markers off: no page or column lines in the text, Print Layout's sheets kept, the pages still known; on again, they're back", () => {
  const { at } = sample();
  const doc = N.doc.create(null, [p("One two three four."), p("Five.")]);
  const keys = (s) => pagesKey.get(s).props.decorations(s).find().map((d) => d.spec.key).filter((k) => /^p[bc]\d/.test(k)).map((k) => k.slice(0, 3)).sort();
  let state = EditorState.create({ doc, plugins: [pagesPlugin(() => {}, { marks: () => false })] });
  const set = (meta) => { state = state.apply(state.tr.setMeta(pagesKey, meta)); };
  set({ mode: "draft", starts: [{ page: 1, pos: 0 }, { page: 2, pos: at }], cols: [{ page: 1, pos: 5 }] });
  assert.deepEqual(keys(state), []);
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at + 1)));
  assert.equal(pageAt(state, state.selection.head), 2);
  set({ mode: "print" });
  assert.deepEqual(keys(state), ["pb2"]);
  set({ mode: "draft", marks: true });
  assert.deepEqual(keys(state), ["pb2", "pc1"]);
  // (typing, and a new render, keep the choice)
  set({ marks: false });
  state = state.apply(state.tr.insertText("x", 2));
  set({ starts: [{ page: 1, pos: 0 }, { page: 2, pos: at + 1 }] });
  assert.deepEqual(keys(state), []);
});

test("after a copy, a ⌘ pressed again early for the ⌘V to come doesn't make the click a sentence's; the same spot twice, or typing first, does", () => {
  const t = chordTracker(true);
  const key = (type, k, meta) => t.key({ type, key: k, metaKey: meta, ctrlKey: false });
  const e = { metaKey: true, ctrlKey: false };
  const press = () => { key("keydown", "Meta", true); t.press(); };
  // ⌘-click: the sentence
  press();
  assert.ok(t.sentenceClick(e, 40, 10));
  key("keyup", "Meta", false);
  // ⌘C, ⌘ let go, pressed again, a click: the cursor only. Following a reference still works
  key("keydown", "Meta", true); key("keydown", "c", true); t.clipboard(); key("keyup", "Meta", false);
  press();
  assert.ok(!t.sentenceClick(e, 40, 10));
  assert.ok(t.commandClick(e));
  key("keyup", "Meta", false);
  // The same spot again: the sentence after all; another spot: the cursor
  press();
  assert.ok(t.sentenceClick(e, 40, 40));
  assert.ok(!t.sentenceClick(e, 70, 40));
  // Pasted, and on to the next place to paste it: the cursor again
  key("keydown", "v", true); t.clipboard(); key("keyup", "Meta", false);
  press();
  assert.ok(!t.sentenceClick(e, 90, 80));
  key("keyup", "Meta", false);
  // Typed since: a ⌘-click selects the sentence
  key("keydown", "a", false);
  press();
  assert.ok(t.sentenceClick(e, 90, 91));
});

test("⌘V before the ⌘ of a ⌘-click is let go goes in where the click was, not over the sentence it selected", () => {
  const t = chordTracker(true);
  const key = (type, k, meta) => t.key({ type, key: k, metaKey: meta, ctrlKey: false });
  key("keydown", "Meta", true);
  t.press();
  t.picked(40, 20, 90);
  key("keydown", "v", true);
  assert.equal(t.pasteAt(20, 90), 40);
  assert.equal(t.pasteAt(20, 90), null);     // (once)
  t.picked(40, 20, 90);
  assert.equal(t.pasteAt(30, 90), null);     // (something else selected since)
  // ⌘ let go, then ⌘V: over the sentence, as chosen
  t.picked(40, 20, 90);
  key("keyup", "Meta", false);
  key("keydown", "Meta", true); key("keydown", "v", true);
  assert.equal(t.pasteAt(20, 90), null);
});

test("typing in the cursor's own paragraph isn't measured for keeping the text still; a change above it is", () => {
  const doc = N.doc.create(null, [p("One two."), p("Three four."), p("Five.")]);
  const at = doc.child(0).nodeSize + 4;
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, at) });
  assert.equal(changedAbove(state.tr.insertText("x"), state.selection), false);
  assert.equal(changedAbove(state.tr.insertText("x", doc.content.size - 1), state.selection), false);
  assert.equal(changedAbove(state.tr.setSelection(TextSelection.create(doc, 1)), state.selection), false);
  assert.equal(changedAbove(state.tr.insertText("x", 2), state.selection), true);
  assert.equal(changedAbove(state.tr.insertText("x").insertText("y", 2), state.selection), true);
  // (a figure selected whole: no line is being typed in, so any change to the text keeps the window's text still,
  // as one dragged further down does)
  const whole = NodeSelection.create(doc, doc.child(0).nodeSize);
  assert.equal(changedAbove(state.tr.delete(whole.from, whole.to), whole), true);
  assert.equal(changedAbove(state.tr.setSelection(TextSelection.create(doc, 1)), whole), false);
});
