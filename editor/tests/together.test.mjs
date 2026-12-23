// Two (and three) editors on one document (together.mjs): thousands of random sessions of typing, comments and
// ⌘Z, with and without Track Changes, all ending the same on every side with nothing said lost or there twice;
// and what happens when two people change the same comment at once, rule by rule (commentsteps.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Plugin } from "prosemirror-state";
import { Room, randomSession, commentActions, textActions, historyActions } from "./together.mjs";
import { detachedOf } from "../src/anchors.js";

function sessions(from, to, options) {
  for (let seed = from; seed <= to; seed++) {
    const wrong = randomSession(seed, options);
    if (wrong) assert.fail(`session ${seed} ${JSON.stringify(options || {})} (node tests/together.mjs ${seed} tells it):\n${wrong}`);
  }
}

test("3,000 random sessions of two people: the same text and comments on both sides, nothing lost or doubled", () => sessions(1, 3000));
test("…with Track Changes on", () => sessions(1, 500, { track: true }));
// (⌘Z failed at the end of this one, on a place past the end of the text: a name had been added after an earlier ⌘Z)
test("…with Track Changes on, a long one with many ⌘Z", () => sessions(11889, 11889, { track: true, turns: 100 }));
test("…three people", () => sessions(1, 300, { people: ["Ann", "Ben", "Cy"] }));
test("…mostly comments, sent seldom", () => sessions(1, 300, { turns: 80, actions: { ...commentActions, ...historyActions, type: textActions.type } }));

test("Track Changes adds nothing after ⌘Z or ⇧⌘Z: the history would lose count when others' changes come in", () => {
  let undone = 0;
  const added = [];
  const watch = () => [new Plugin({ appendTransaction(trs) {
    if (!trs[0].getMeta("history$")) return null;
    undone++;
    if (trs.some((tr) => tr.docChanged && !tr.getMeta("history$"))) added.push(trs);
    return null;
  } })];
  sessions(501, 540, { track: true, turns: 100, plugins: watch });
  assert.ok(undone > 500, String(undone));
  assert.equal(added.length, 0);
});

test("the sessions would notice: a reply lost on one side, a mark on other words", () => {
  const room = new Room(), [ann, ben] = room.people;
  assert.deepEqual(room.differences(), []);
  ann.comments.post("c1", "Yes.");
  assert.equal(room.differences().length, 2, "the comments, and what's saved");
  room.settle();
  assert.deepEqual(room.differences(), []);
  ben.select(1, 5);
  ben.comments.attach("c1");
  assert.ok(room.differences().some((d) => d.startsWith("text ")));
});

// Ann and Ben each do something without having seen the other's; then both have it all. Tried with either's
// first: what's left must be right both ways
function atOnce(ann, ben, check, before = () => {}) {
  for (const first of [0, 1]) {
    const room = new Room(), [a, b] = room.people;
    before(a, b, room);
    room.settle();
    ann(a);
    ben(b);
    room.people[first].send();
    room.settle();
    assert.deepEqual(room.differences(), []);
    check(a.comments.threads, room, first);
  }
}
const texts = (t) => t.thread.map((m) => m.text);

test("two replies at once: both kept, in the same order everywhere", () => {
  atOnce((a) => a.comments.post("c2", "In mm."), (b) => b.comments.post("c2", "Each June."), (t, _, first) =>
    assert.deepEqual(texts(t.c2), first ? ["[s3]", "Each June.", "In mm."] : ["[s3]", "In mm.", "Each June."]));
});

test("a reply to a comment deleted meanwhile brings it back, on its words, with what was said", () => {
  atOnce((a) => a.comments.remove("c1"), (b) => b.comments.post("c1", "The young ones."), (t, room) => {
    assert.deepEqual(texts(t.c1), ["[s1]", "[s2]", "The young ones."]);
    assert.equal(room.people[0].comments.places().size > 0, true);
    let on = "";
    room.people[1].state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.attrs.id === "c1")) on += n.text; });
    assert.equal(on, "oldest leaves");
  });
});

test("…its words deleted too: it comes back as a comment whose words were deleted", () => {
  const cut = (p) => { let at = 0; p.state.doc.descendants((n, pos) => { if (n.text === "deeper") at = pos; }); p.select(at, at + 6); p.comments.remove("c4"); p.dispatch(p.state.tr.deleteSelection()); };
  atOnce(cut, (b) => b.comments.post("c4", "How deep?"), (t, room) => {
    assert.deepEqual(texts(t.c4), ["[s5]", "How deep?"]);
    for (const p of room.people) {
      assert.match(p.state.doc.textContent, /Roots reach  than/);
      assert.equal(detachedOf(p.state).get("c4").text, "deeper");
    }
  });
});

test("an edit to a message deleted meanwhile brings it back as edited", () => {
  atOnce((a) => a.comments.remove("c2"), (b) => { b.comments.startEdit("c2", "s3"); b.comments.saveEdit("c2", "Which summers?"); },
    (t) => assert.deepEqual(texts(t.c2), ["Which summers?"]));
});

test("one message edited in two places: the later words, with the others after them", () => {
  const edit = (text) => (p) => { p.comments.startEdit("c1", "s1"); p.comments.saveEdit("c1", text); };
  // (the same person at two computers: only your own can be edited)
  for (const first of [0, 1]) {
    const room = new Room({ people: ["Ann", "Ann 2"] }), [a, b] = room.people;
    b.comments.mine = () => true;
    edit("Which leaves?")(a);
    edit("Whose leaves?")(b);
    room.people[first].send();
    room.settle();
    assert.deepEqual(room.differences(), []);
    const [late, early] = first ? ["Which leaves?", "Whose leaves?"] : ["Whose leaves?", "Which leaves?"];
    assert.equal(a.comments.threads.c1.thread[0].text, `${late}\n(edited at the same time to: “${early}”)`);
  }
});

test("resolved twice, deleted twice: once; resolved here and reopened there: the later one", () => {
  atOnce((a) => a.comments.resolve("c1", true), (b) => b.comments.resolve("c1", true), (t) => assert.equal(t.c1.resolved, true));
  atOnce((a) => a.comments.remove("c1"), (b) => b.comments.remove("c1"), (t) => assert.equal(t.c1, undefined));
  atOnce((a) => { a.comments.resolve("c1", true); a.comments.resolve("c1", false); a.comments.resolve("c1", true); }, (b) => { b.comments.resolve("c1", true); b.comments.resolve("c1", false); },
    (t, _, first) => assert.equal(t.c1.resolved, first === 1));
});

test("Delete Outdated leaves a comment reopened, or answered, meanwhile", () => {
  const outdated = (p) => { const o = p.comments.outdated(); p.comments.clear([...o.deleted, ...o.resolved], true); };
  atOnce(outdated, (b) => b.comments.resolve("c3", false), (t, _, first) => { if (first) assert.ok(t.c3); });
  atOnce(outdated, (b) => b.comments.post("c3", "Not yet."), (t) => assert.deepEqual(texts(t.c3), ["[s4]", "Not yet."]));
});

test("a new comment taken back with ⌘Z after someone answered it stays; it goes when the answer does", () => {
  const room = new Room(), [ann, ben] = room.people;
  ann.select(1, 5);
  ann.comments.add();
  const id = ann.comments.active;
  ann.comments.post(id, "A better title?");
  room.settle();
  ben.comments.post(id, "Yes.");
  ben.send();
  ann.undo();
  room.settle();
  assert.deepEqual(room.differences(), []);
  assert.deepEqual(texts(ben.comments.threads[id]), ["A better title?", "Yes."]);
  ben.undo();
  room.settle();
  assert.deepEqual(room.differences(), []);
});

test("⌘Z takes back your own change only, whatever came since", () => {
  const room = new Room(), [ann, ben] = room.people;
  ann.comments.post("c2", "In mm.");
  room.settle();
  ben.comments.post("c2", "Each June.");
  ben.comments.resolve("c1", true);
  ben.type("Tall ", 1);
  room.settle();
  assert.ok(ann.undo());
  room.settle();
  assert.deepEqual(room.differences(), []);
  assert.deepEqual(texts(ann.comments.threads.c2), ["[s3]", "Each June."]);
  assert.equal(ann.comments.threads.c1.resolved, true);
  assert.match(ann.state.doc.textContent, /^Tall /);
  assert.equal(ann.undo(), false);
});

test("ids: the same old message gets the same one on every computer; new ones made at the same moment differ", () => {
  const threads = { c1: { thread: [{ author: "Ann", date: "", text: "Which leaves?" }, { author: "Ann", date: "", text: "Which leaves?" }], resolved: false } };
  const ids = () => new Room({ threads, people: ["Ann"] }).people[0].comments.threads.c1.thread.map((m) => m.id);
  assert.deepEqual(ids(), ids());
  assert.equal(new Set(ids()).size, 2);
  const now = Date.now;
  Date.now = () => 1.8e12;
  try {
    const made = [];
    for (let i = 0; i < 500; i++) { const [p] = new Room({ people: ["Ann"] }).people; p.select(1, 5); p.comments.add(); const id = p.comments.active; p.comments.post(id, "x"); made.push(id, p.comments.threads[id].thread[0].id); }
    assert.equal(new Set(made).size, 1000);
  } finally { Date.now = now; }
});
