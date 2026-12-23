// A comment keeps its place when its words change (anchors.js): typed over, it moves onto the new
// words with a note of what it was on; deleted, it's detached where they were; cut and pasted, it
// goes with them; with Track Changes on, accepting or rejecting never loses it; ⌘Z and ⌘⇧Z take it
// back and forth; Backspace straight after a move puts it back; Attach to Selection; saved and
// opened again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { history, undo, redo } from "prosemirror-history";
import { suggestChanges, enableSuggestChanges } from "@handlewithcare/prosemirror-suggest-changes";
import { recordChanges } from "../src/trackrecord.js";
import { deleteSelection } from "prosemirror-commands";
import { schema } from "../src/schema.js";
import { acceptAll, rejectAll } from "../src/settle.js";
import { authorPlugin } from "../src/track.js";
import {
  commentAnchorsPlugin, commentSpans, detachedComments, undoMove, attachComment, restoreAnchors, savedAnchor, detachedOf, locate, relocate, EXTRA,
} from "../src/anchors.js";

const N = schema.nodes, M = schema.marks;

function make(track = false, para = null) {
  const doc = N.doc.create(null, [N.title.create(null, schema.text("T")),
    para || N.paragraph.create(null, [schema.text("The trees are "), schema.text("very tall", [M.comment.create({ id: "c1" })]), schema.text(" in May.")]),
    N.paragraph.create(null, schema.text("Second paragraph here."))]);
  let state = EditorState.create({ schema, doc, plugins: [history(), suggestChanges(), authorPlugin(() => "Ana"), commentAnchorsPlugin()] });
  const view = { get state() { return state; } };
  const raw = (tr) => { state = state.apply(tr); };
  const wrapped = recordChanges(raw, () => "Ana");
  const dispatch = (tr) => wrapped.call(view, tr);
  if (track) enableSuggestChanges(state, raw);
  return {
    get state() { return state; }, dispatch, raw,
    // (typing as the editor does it: the selection replaced by the first letter, then the rest at the cursor)
    type(text, from = state.selection.from, to = state.selection.to) {
      dispatch(state.tr.insertText(text[0], from, to));
      for (const ch of text.slice(1)) dispatch(state.tr.insertText(ch));
    },
    select(a, b = a) { dispatch(state.tr.setSelection(TextSelection.create(state.doc, a, b))); },
  };
}

// Where text is in the document (across marks), not counting tracked deletions unless asked
function find(doc, text, withDeleted = false) {
  const chars = [], at = [];
  doc.descendants((n, pos) => {
    if (n.isText && (withDeleted || !n.marks.some((m) => m.type.name === "deletion"))) for (let k = 0; k < n.text.length; k++) { chars.push(n.text[k]); at.push(pos + k); }
    else if (n.isBlock) { chars.push("\n"); at.push(-1); }
  });
  const i = chars.join("").indexOf(text);
  return i < 0 ? -1 : at[i];
}
const span = (s, id = "c1") => commentSpans(s.state.doc).get(id);
const words = (s, id = "c1") => { const sp = span(s, id); return sp ? sp.text : null; };
const detached = (s) => detachedComments(s.state);

test("1. selected exactly and typed over: the comment moves onto the new words, saying what it was on", () => {
  const s = make();
  const a = find(s.state.doc, "very tall");
  s.select(a, a + 9);
  s.type("short");
  assert.equal(s.state.doc.child(1).textContent, "The trees are short in May.");
  assert.equal(words(s), "short", "typing on straight after goes into it");
  assert.equal(span(s).was, "very tall");
  assert.equal(detached(s).size, 0);
  // (typing elsewhere afterwards doesn't join it)
  s.select(find(s.state.doc, "May"));
  s.type("late ");
  assert.equal(words(s), "short");
});

test("2. selected with a few words either side and typed over: moved; with a whole paragraph and more: detached", () => {
  const s = make();
  const a = find(s.state.doc, "are very tall in");
  s.select(a, a + "are very tall in".length);
  s.type("grow in");
  assert.equal(words(s), "grow in");
  assert.equal(span(s).was, "very tall");
  // (too much: a long paragraph typed over)
  const long = N.paragraph.create(null, [schema.text("x".repeat(EXTRA + 5) + " "), schema.text("tall", [M.comment.create({ id: "c1" })]), schema.text(" end.")]);
  const t = make(false, long);
  const p = find(t.state.doc, "xxx"), q = find(t.state.doc, "end.") + 4;
  t.select(p, q);
  t.type("New");
  assert.equal(span(t), undefined);
  assert.equal(detached(t).get("c1").text, "tall");
  // (across paragraphs: detached)
  const u = make();
  const b = find(u.state.doc, "very tall"), e = find(u.state.doc, "Second") + 6;
  u.select(b, e);
  u.type("Z");
  assert.equal(span(u), undefined);
  assert.ok(detached(u).has("c1"));
});

test("2b. a comment only partly typed over keeps the words it has left", () => {
  const s = make();
  const a = find(s.state.doc, "tall in");
  s.select(a, a + "tall in".length);
  s.type("short at");
  assert.equal(words(s), "very ");
  assert.equal(span(s).was, null);
  assert.equal(detached(s).size, 0);
});

test("3. deleted with Backspace/Delete, then new text typed: detached where the words were, with what they were", () => {
  const s = make();
  const a = find(s.state.doc, "very tall");
  s.select(a, a + 9);
  deleteSelection(s.state, s.dispatch);
  s.type("short");
  assert.equal(span(s), undefined, "not put on what's typed next");
  const d = detached(s).get("c1");
  assert.equal(d.text, "very tall");
  assert.equal(d.pos, a, "at the place the words were");
  assert.equal(s.state.doc.resolve(d.pos).parent.textContent, "The trees are short in May.");
});

test("4. cut and pasted elsewhere: the comment goes with the words, not detached", () => {
  const s = make();
  const a = find(s.state.doc, "very tall");
  const slice = s.state.doc.slice(a, a + 9);
  s.select(a, a + 9);
  deleteSelection(s.state, s.dispatch);
  const b = find(s.state.doc, "here");
  s.select(b);
  s.dispatch(s.state.tr.replaceSelection(slice));
  assert.equal(words(s), "very tall");
  assert.equal(detached(s).size, 0);
  assert.equal(s.state.doc.resolve(span(s).from).parent.textContent, "Second paragraph very tallhere.");
});

test("5. Track Changes on, typed over: the old words a tracked deletion, the comment on the new words; accept keeps it there, reject puts it back", () => {
  for (const how of ["accept", "reject"]) {
    const s = make(true);
    const a = find(s.state.doc, "very tall");
    s.select(a, a + 9);
    s.type("short");
    const sp = span(s);
    assert.equal(sp.text, "short");
    assert.equal(sp.was, "very tall");
    assert.ok(sp.moved && sp.held, "its old words still hold it, struck out");
    assert.equal(s.state.doc.textBetween(sp.from, sp.to), "short", "the card at the new words");
    (how === "accept" ? acceptAll : rejectAll)(s.state, s.raw);
    if (how === "accept") {
      assert.equal(s.state.doc.child(1).textContent, "The trees are short in May.");
      assert.equal(words(s), "short");
      assert.equal(span(s).was, "very tall");
    } else {
      assert.equal(s.state.doc.child(1).textContent, "The trees are very tall in May.");
      assert.equal(words(s), "very tall");
      assert.equal(span(s).was, null, "the note goes");
    }
    assert.equal(detached(s).size, 0);
  }
});

test("5b. Track Changes on, with extra typed over; deleted only (stays on the struck words, as in Word; accepted: detached); cut and pasted", () => {
  const s = make(true);
  const a = find(s.state.doc, "are very tall in");
  s.select(a, a + "are very tall in".length);
  s.type("grow");
  assert.equal(words(s), "grow");
  assert.equal(span(s).was, "very tall");
  // (deleted, nothing typed: it stays, struck out; accepting the deletion detaches it)
  const u = make(true);
  const c = find(u.state.doc, "very tall");
  u.select(c, c + 9);
  deleteSelection(u.state, u.dispatch);
  assert.equal(span(u).text, "very tall");
  assert.ok(span(u).held && !span(u).live);
  u.type("short");
  assert.equal(words(u), "very tall", "typing after the deletion doesn't move it");
  acceptAll(u.state, u.raw);
  assert.equal(span(u), undefined);
  assert.equal(detached(u).get("c1").text, "very tall");
  // (cut and pasted: on the pasted words, not detached)
  const v = make(true);
  const d = find(v.state.doc, "very tall");
  const slice = v.state.doc.slice(d, d + 9);
  v.select(d, d + 9);
  deleteSelection(v.state, v.dispatch);
  v.select(find(v.state.doc, "here"));
  v.dispatch(v.state.tr.replaceSelection(slice));
  assert.ok(span(v).live);
  assert.equal(detached(v).size, 0);
});

test("6. undone and redone: ⌘Z takes the edit and the move back together, ⌘⇧Z does both again; deleted words the same", () => {
  const s = make();
  const a = find(s.state.doc, "very tall");
  s.select(a, a + 9);
  s.type("short");
  undo(s.state, s.raw);
  assert.equal(s.state.doc.child(1).textContent, "The trees are very tall in May.");
  assert.equal(words(s), "very tall");
  assert.equal(span(s).was, null);
  redo(s.state, s.raw);
  assert.equal(words(s), "short");
  assert.equal(span(s).was, "very tall");
  // (deleted: ⌘Z brings the words and the comment back; ⌘⇧Z detaches it again)
  const t = make();
  t.select(a, a + 9);
  deleteSelection(t.state, t.dispatch);
  assert.ok(detached(t).has("c1"));
  undo(t.state, t.raw);
  assert.equal(words(t), "very tall");
  assert.equal(detached(t).size, 0);
  redo(t.state, t.raw);
  assert.ok(detached(t).has("c1"));
  // (Track Changes: the same)
  const u = make(true);
  u.select(a, a + 9);
  u.type("short");
  undo(u.state, u.raw);
  assert.equal(u.state.doc.child(1).textContent, "The trees are very tall in May.");
  assert.equal(words(u), "very tall");
  assert.ok(!span(u).held);
});

test("Backspace straight after a move: the typing stays, the comment goes back (detached without Track Changes; on the struck words with it)", () => {
  const s = make();
  const a = find(s.state.doc, "very tall");
  s.select(a, a + 9);
  s.type("s");
  assert.ok(undoMove(s.state, s.dispatch));
  assert.equal(s.state.doc.child(1).textContent, "The trees are s in May.");
  assert.equal(span(s), undefined);
  assert.equal(detached(s).get("c1").text, "very tall");
  assert.ok(!undoMove(s.state, s.dispatch), "once");
  // (⌘Z then puts the move back)
  undo(s.state, s.raw);
  assert.equal(words(s), "s");
  // (not after typing on)
  const t = make();
  t.select(a, a + 9);
  t.type("sh");
  assert.ok(!undoMove(t.state, t.dispatch));
  // (Track Changes on: back on the struck-out old words, no note; rejecting then leaves it there)
  const u = make(true);
  u.select(a, a + 9);
  u.type("s");
  assert.ok(undoMove(u.state, u.dispatch));
  assert.equal(span(u).text, "very tall");
  assert.ok(!span(u).live);
  assert.equal(span(u).was, null);
  rejectAll(u.state, u.raw);
  assert.equal(words(u), "very tall");
  assert.equal(detached(u).size, 0);
});

test("Attach to Selection: a detached comment put on the words selected, in one step (⌘Z detaches it again); a comment with words moved", () => {
  const s = make();
  const a = find(s.state.doc, "very tall");
  s.select(a, a + 9);
  deleteSelection(s.state, s.dispatch);
  const b = find(s.state.doc, "Second");
  s.select(b, b + 6);
  s.raw(attachComment(s.state, "c1"));
  assert.equal(words(s), "Second");
  assert.equal(detached(s).size, 0);
  undo(s.state, s.raw);
  assert.equal(span(s), undefined);
  assert.ok(detached(s).has("c1"));
  // (one with words, and a note: moved, the note gone)
  const t = make();
  t.select(a, a + 9);
  t.type("short");
  const c = find(t.state.doc, "paragraph");
  t.select(c, c + 9);
  t.raw(attachComment(t.state, "c1"));
  assert.equal(words(t), "paragraph");
  assert.equal(span(t).was, null);
  assert.equal(t.state.doc.child(1).textContent, "The trees are short in May.");
});

test("saved and opened again: the note on the moved comment's words, a detached comment where it was (found by the words either side if the text moved)", () => {
  const s = make();
  const a = find(s.state.doc, "very tall");
  s.select(a, a + 9);
  s.type("short");
  const saved = { c1: { thread: [{ author: "Ana", text: "Sure?" }], ...savedAnchor(s.state.doc, commentSpans(s.state.doc), detachedOf(s.state), "c1") } };
  assert.equal(saved.c1.was, "very tall");
  // (the marks as a saved document has them: no note)
  let fresh = EditorState.create({ schema, doc: stripWas(s.state.doc), plugins: [history(), commentAnchorsPlugin()] });
  assert.equal(commentSpans(fresh.doc).get("c1").was, null);
  fresh = fresh.apply(restoreAnchors(fresh, saved));
  assert.equal(commentSpans(fresh.doc).get("c1").was, "very tall");
  // Detached
  const t = make();
  t.select(a, a + 9);
  deleteSelection(t.state, t.dispatch);
  const kept = savedAnchor(t.state.doc, commentSpans(t.state.doc), detachedOf(t.state), "c1");
  assert.equal(kept.detached.text, "very tall");
  assert.equal(kept.detached.at.before, "The trees are ");
  let again = EditorState.create({ schema, doc: t.state.doc, plugins: [commentAnchorsPlugin()] });
  again = again.apply(restoreAnchors(again, { c1: { thread: [], ...kept } }));
  assert.equal(detachedComments(again).get("c1").pos, a);
  // (the text before it edited outside prose: found by its neighbours)
  const edited = N.doc.create(null, [N.title.create(null, schema.text("Title, longer")), t.state.doc.child(1), t.state.doc.child(2)]);
  const pos = relocate(edited, kept.detached.at);
  assert.equal(locate(edited, pos).before, "The trees are ");
  assert.equal(pos, a + "Title, longer".length - 1);
});

function stripWas(doc) {
  const tr = EditorState.create({ schema, doc }).tr;
  doc.descendants((n, pos) => {
    for (const m of n.marks) if (m.type === M.comment && m.attrs.was) tr.removeMark(pos, pos + n.nodeSize, m).addMark(pos, pos + n.nodeSize, M.comment.create({ id: m.attrs.id }));
  });
  return tr.doc;
}

test("Word export: a moved comment on its new words, \"(was: …)\" at the start of its first comment; a detached one a zero-length comment where its words were", async () => {
  globalThis.document = globalThis.document || { createElement: () => ({ textContent: "" }), head: { appendChild() {} } };
  globalThis.location = globalThis.location || { pathname: "/ui/index.html", search: "" };
  const { Comments } = await import("../src/comments.js");
  const { docToPandoc } = await import("../src/pandoc.js");
  const s = make();
  const a = find(s.state.doc, "very tall");
  s.select(a, a + 9);
  s.type("short");
  // (a second comment, on "Second", its words then deleted)
  const b = find(s.state.doc, "Second");
  s.raw(s.state.tr.addMark(b, b + 6, M.comment.create({ id: "c2" })));
  s.select(b, b + 7);
  deleteSelection(s.state, s.dispatch);
  const app = { view: { get state() { return s.state; } }, rawDispatch: (tr) => s.raw(tr) };
  const comments = new Comments(app, null);
  comments.load({ comments: { c1: { thread: [{ author: "Ana", text: "Sure?" }, { author: "Ben", text: "Yes." }], resolved: false }, c2: { thread: [{ author: "Ana", text: "Which?" }], resolved: false } } });
  assert.equal(comments.threadFor("c1").messages[0].text, "(was: very tall) Sure?");
  assert.equal(comments.threadFor("c1").messages[1].text, "Yes.", "only the first comment");
  assert.equal(comments.threadFor("c2").messages[0].text, "(text deleted: “Second”) Which?");
  const pd = docToPandoc(s.state.doc, {}, { commentThread: (id) => comments.threadFor(id), detachedComments: comments.detachedAt(s.state.doc) });
  const flat = (inl) => inl.map((x) => (x.t === "Str" ? x.c : x.t === "Space" ? " " : x.t === "Span" ? `[${x.c[0][1][0]}:${(x.c[0][2].find(([k]) => k === "comment-id") || [])[1]}]` : "")).join("");
  assert.equal(flat(pd.blocks[0].c), "The trees are [comment-start:c1][comment-start:c1]short[comment-end:c1][comment-end:c1] in May.");
  assert.equal(flat(pd.blocks[1].c), "[comment-start:c2][comment-end:c2]paragraph here.", "zero-length, where its words were");
  // (in the middle of a text)
  const t = make();
  t.select(a, a + 9);
  deleteSelection(t.state, t.dispatch);
  const app2 = { view: { get state() { return t.state; } }, rawDispatch: (tr) => t.raw(tr) };
  const c2 = new Comments(app2, null);
  c2.load({ comments: { c1: { thread: [{ author: "Ana", text: "Sure?" }], resolved: false } } });
  const pd2 = docToPandoc(t.state.doc, {}, { commentThread: (id) => c2.threadFor(id), detachedComments: c2.detachedAt(t.state.doc) });
  assert.equal(flat(pd2.blocks[0].c), "The trees are [comment-start:c1][comment-end:c1] in May.");
  // (the saved document: no detached comment in its text, and none without detachedComments)
  assert.equal(flat(docToPandoc(t.state.doc, {}).blocks[0].c), "The trees are in May.");
  // What's saved beside the text
  const saved = c2.data().comments.c1;
  assert.equal(saved.detached.text, "very tall");
  assert.deepEqual(saved.thread.map(({ id, ...m }) => m), [{ author: "Ana", text: "Sure?" }]);
  assert.equal(comments.data().comments.c1.was, "very tall");
  // Check for Submission: each detached comment, where it is
  const list = c2.detachedList();
  assert.equal(list.length, 1);
  assert.equal(list[0].pos, a);
  const { checkDocument } = await import("../src/check.js");
  const issues = checkDocument({ doc: t.state.doc, journal: { name: "Nature" }, detachedComments: list }).filter((i) => /lost its words/.test(i.text));
  assert.equal(issues.length, 1);
  assert.equal(issues[0].pos, a);
  assert.match(issues[0].text, /“very tall”/);
});

// A Word file's own comment on no words (Word can make one at a place): it came in as a thread with no
// card; now a detached comment's card where it was, "Not on any words", to attach or delete
test("Word import: a comment on no words comes in as a detached comment where it was, with its card", async () => {
  globalThis.document = globalThis.document || { createElement: () => ({ textContent: "" }), head: { appendChild() {} } };
  globalThis.location = globalThis.location || { pathname: "/ui/index.html", search: "" };
  const { Comments } = await import("../src/comments.js");
  const { pandocToDoc } = await import("../src/pandoc.js");
  const str = (s) => s.split(/( )/).filter(Boolean).map((w) => (w === " " ? { t: "Space" } : { t: "Str", c: w }));
  const start = (id, text) => ({ t: "Span", c: [[id, ["comment-start"], [["author", "Ann"], ["date", "2026-12-01"]]], str(text)] });
  const end = (id) => ({ t: "Span", c: [[id, ["comment-end"], []], []] });
  const pd = { "pandoc-api-version": [1, 23, 1], meta: {}, blocks: [
    { t: "Para", c: [...str("The trees are "), start("0", "Why here?"), end("0"), ...str("tall in May.")] },
    { t: "Para", c: [start("1", "Fine."), ...str("Second"), end("1"), ...str(" paragraph.")] }] };
  const { doc, comments } = pandocToDoc(pd);
  assert.equal(doc.textContent, "The trees are tall in May.Second paragraph.", "nothing added to the text");
  assert.ok(comments["0"].at && !comments["1"].at, "only the comment on no words has a place of its own");
  let state = EditorState.create({ schema, doc, plugins: [history(), commentAnchorsPlugin()] });
  const app = { view: { get state() { return state; } }, rawDispatch: (tr) => { state = state.apply(tr); } };
  const c = new Comments(app, null);
  c.load({ comments: {} }, comments);
  const d = c.detached();
  assert.deepEqual([...d.keys()], ["0"]);
  assert.equal(d.get("0").pos, find(state.doc, "tall"), "where it was, before “tall”");
  assert.equal(commentSpans(state.doc).get("1").text, "Second");
  assert.equal(c.threads["0"].thread[0].text, "Why here?");
  // (Check for Submission lists it, in its own words; Word gets it back as a comment with no prefix)
  const { checkDocument } = await import("../src/check.js");
  const issues = checkDocument({ doc: state.doc, journal: { name: "Nature" }, detachedComments: c.detachedList() }).filter((i) => /on no words/.test(i.text));
  assert.equal(issues.length, 1);
  assert.equal(c.threadFor("0").messages[0].text, "Why here?");
});
