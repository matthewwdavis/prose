// Every change to a comment is a step of the document's history (commentsteps.js, threads.js): ⌘Z takes it
// back in its turn among the typing and ⇧⌘Z makes it again, exactly; Track Changes doesn't record it; each
// step goes to JSON and back and takes itself back; the threads being on the document redraws nothing and
// changes nothing in what's saved.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Step, Mapping, StepMap } from "prosemirror-transform";
import { isSuggestChangesEnabled, suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "../src/schema.js";
import { Room, sampleThreads } from "./together.mjs";
import { CommentStep } from "../src/commentsteps.js";
import { threadsOf } from "../src/threads.js";
import { detachedOf } from "../src/anchors.js";
import { clearComments } from "../src/commentclear.js";
import { acceptAll, rejectAll } from "../src/settle.js";

const one = (options) => new Room({ people: ["Ann"], ...options }).people[0];
const at = (p, word) => { let pos = -1; p.state.doc.descendants((n, x) => { if (pos < 0 && n.isText && n.text.includes(word)) pos = x + n.text.indexOf(word); }); return [pos, pos + word.length]; };
const all = (p) => JSON.stringify([p.state.doc.toJSON().content, p.comments.data(), [...detachedOf(p.state)]]);

const ACTIONS = {
  "a new comment and its words": (p) => { p.select(...at(p, "Roots")); p.comments.add(); p.comments.post(p.comments.active, "All of them?"); },
  "a new to-do": (p) => { p.select(...at(p, "Roots")); p.comments.add(true); p.comments.post(p.comments.active, "Cite."); },
  "a reply": (p) => p.comments.post("c2", "In mm."),
  "a message edited": (p) => { p.comments.startEdit("c1", "s1"); p.comments.saveEdit("c1", "Which leaves?"); },
  "resolved": (p) => p.comments.resolve("c1", true),
  "reopened": (p) => p.comments.resolve("c3", false),
  "ticked as a to-do": (p) => p.comments.setTodo("c1", true),
  "not a to-do any more": (p) => p.comments.setTodo("c4", false),
  "deleted": (p) => p.comments.remove("c1"),
  "a reply deleted": (p) => { p.comments.mine = () => true; p.comments.deleteMessage("c1", "s2"); },
  "Delete Outdated": (p) => { const o = p.comments.outdated(); p.comments.clear([...o.deleted, ...o.resolved], true); },
  "Attach to Selection": (p) => { p.select(...at(p, "crown")); p.comments.attach("c1"); },
  "its words deleted": (p) => { p.select(...at(p, "oldest leaves")); p.dispatch(p.state.tr.deleteSelection()); },
  "its words typed over": (p) => p.type("young", ...at(p, "deeper")),
};

for (const [name, act] of Object.entries(ACTIONS)) test(`⌘Z and ⇧⌘Z, in order with the typing: ${name}`, () => {
  const p = one();
  const looks = [all(p)];
  p.type("Tall ", 1);
  looks.push(all(p));
  act(p);
  looks.push(all(p));
  p.type("today ", at(p, "twice")[0]);
  looks.push(all(p));
  for (let i = 3; i--;) { assert.ok(p.undo()); assert.equal(all(p), looks[i], `back to ${i}`); }
  assert.equal(p.undo(), false, "one step each");
  for (let i = 1; i <= 3; i++) { assert.ok(p.redo()); assert.equal(all(p), looks[i], `again ${i}`); }
});

test("a comment then typing at once, or typing then a comment at once: two steps, the later one first", () => {
  const p = one(), text = () => p.state.doc.textContent, was = text();
  p.type("x", 1);
  p.comments.resolve("c1", true);
  p.type("y", 2);
  p.undo();
  assert.equal(p.comments.threads.c1.resolved, true);
  assert.equal(text(), "x" + was);
  p.undo();
  assert.equal(p.comments.threads.c1.resolved, false);
  assert.equal(text(), "x" + was);
  p.undo();
  assert.equal(text(), was);
});

test("the status bar says what ⌘Z took back in a comment, and nothing for the text's own", () => {
  const said = (name) => { const p = one(); ACTIONS[name](p); p.told.length = 0; p.undo(); p.redo(); return p.told; };
  assert.deepEqual(said("a new comment and its words"), ["Comment taken back", "Comment put back"]);
  assert.deepEqual(said("a reply"), ["Reply taken back", "Reply put back"]);
  assert.deepEqual(said("a message edited"), ["Edit to your comment undone", "Edit to your comment made again"]);
  assert.deepEqual(said("resolved"), ["Comment open again", "Comment resolved again"]);
  assert.deepEqual(said("ticked as a to-do"), ["To-do unticked again", "To-do ticked again"]);
  assert.deepEqual(said("deleted"), ["Comment put back", "Comment deleted again"]);
  assert.deepEqual(said("Attach to Selection"), ["Comment back where it was", "Comment attached again"]);
  assert.deepEqual(said("its words typed over"), []);
});

test("Track Changes records no comment action, and ⌘Z works the same with it on", () => {
  for (const [name, act] of Object.entries(ACTIONS)) {
    if (name.startsWith("its words")) continue;
    const p = one({ track: true }), before = all(p);
    assert.ok(isSuggestChangesEnabled(p.state));
    act(p);
    assert.notEqual(all(p), before, name);
    p.state.doc.descendants((n) => { for (const m of n.marks) assert.ok(!["insertion", "deletion", "modification"].includes(m.type.name), name); });
    assert.ok(p.undo());
    assert.equal(all(p), before, name);
  }
});

test("a comment action in one transaction with a change to the text, Track Changes on: the text tracked, the comment changed, one ⌘Z", () => {
  const p = one({ track: true }), before = all(p), [from, to] = at(p, "crown");
  p.dispatch(clearComments(p.state, ["c1"]).setMeta(suggestChangesKey, undefined).delete(from, to));
  assert.equal(p.comments.threads.c1, undefined);
  let struck = "";
  p.state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type.name === "deletion")) struck += n.text; });
  assert.equal(struck, "crown");
  assert.ok(p.undo());
  assert.equal(all(p), before);
});

test("…a deletion across a paragraph break beside an earlier one, with a comment's change before it, after it or not at all: Accept All joins the paragraphs", () => {
  const paragraphs = (doc) => { const out = []; doc.descendants((n) => { if (n.isTextblock) out.push(n.textContent); return !n.isTextblock; }); return out; };
  for (const when of ["none", "before", "after"]) {
    const p = one({ track: true }), was = paragraphs(p.state.doc), from = at(p, "crown")[0], to = at(p, "measured")[0];
    p.dispatch(p.state.tr.delete(from, to));
    const tr = when === "before" ? clearComments(p.state, ["c1"]).setMeta(suggestChangesKey, undefined) : p.state.tr;
    tr.delete(from, at(p, "wide.")[1]);
    p.dispatch(when === "after" ? clearComments(p.state, ["c1"], { tr }).setMeta(suggestChangesKey, undefined) : tr);
    assert.equal(p.comments.threads.c1 === undefined, when !== "none", when);
    let doc;
    rejectAll(p.state, (t) => { doc = t.doc; });
    assert.deepEqual(paragraphs(doc), was, when);
    acceptAll(p.state, (t) => { doc = t.doc; });
    assert.deepEqual(paragraphs(doc).slice(2), ["Roots reach deeper than the measured each tree twice."], when);
  }
});

test("each step: to JSON and back, small, taking itself back, mapped with the text", () => {
  for (const [name, act] of Object.entries(ACTIONS)) {
    const p = one(), steps = [];
    const seen = (tr) => tr.steps.forEach((s, i) => { if (s instanceof CommentStep) steps.push([s, tr.docs[i]]); });
    const apply = p.state.constructor.prototype.applyInner;
    p.state.constructor.prototype.applyInner = function (tr) { seen(tr); return apply.call(this, tr); };
    try { act(p); } finally { p.state.constructor.prototype.applyInner = apply; }
    // (words deleted say themselves which comments they were on: no step beside)
    assert.equal(steps.length > 0, name !== "its words deleted", name);
    for (const [step, doc] of steps) {
      const json = JSON.stringify(step), again = Step.fromJSON(schema, JSON.parse(json));
      assert.ok(again instanceof CommentStep);
      assert.equal(JSON.stringify(again), json);
      assert.ok(json.length < 700, `${name}: ${json.length} characters`);
      const next = again.apply(doc).doc, back = step.invert(doc).apply(next).doc;
      assert.equal(JSON.stringify(back.toJSON().content), JSON.stringify(doc.toJSON().content), name);
      assert.deepEqual(threadsOf(back).live, threadsOf(doc).live, name);
      assert.equal(step.getMap().ranges.length, 0);
      // (five characters typed before everything, and that taken away again)
      const five = new StepMap([0, 0, 5]);
      assert.equal(JSON.stringify(step.map(new Mapping([five])).map(new Mapping([five.invert()]))), json);
    }
  }
  assert.throws(() => Step.fromJSON(schema, { stepType: "proseComment", do: "constructor" }), RangeError);
});

test("the threads are on the document without changing it: nothing to draw again, nothing more saved", () => {
  const p = one();
  p.comments.setTodo("c2", true);
  const doc = p.state.doc;
  p.comments.resolve("c1", true);
  assert.ok(p.state.doc.eq(doc), "the same document to whatever draws it");
  assert.ok(p.state.doc.content === doc.content);
  assert.ok(!JSON.stringify(p.comments.data()).includes("rank"));
  assert.throws(() => { p.comments.threads.c1.resolved = false; }, TypeError, "changed by a step only");
});

test("old threads open and save as they were (their messages given ids)", () => {
  const p = one({ threads: { ...sampleThreads(), c9: { thread: [{ author: "Cy", date: "", text: "Gone?" }], resolved: false, detached: { text: "the pond", was: "a lake", at: { block: 1, offset: 4 } }, more: { kept: [1, 2] } } } });
  const saved = p.comments.data().comments;
  for (const [id, t] of Object.entries(sampleThreads())) assert.deepEqual(saved[id], t);
  const { id, ...m } = saved.c9.thread[0];
  assert.ok(id);
  assert.deepEqual(m, { author: "Cy", date: "", text: "Gone?" });
  assert.deepEqual(saved.c9.more, { kept: [1, 2] }, "what a newer version added is kept");
  assert.equal(saved.c9.detached.text, "the pond");
  assert.deepEqual(Object.keys(saved), ["c1", "c2", "c3", "c4", "c9"], "in the same order");
});
