// Editing your own comments (commentedit.js, comments.js): whose a message is; Edit on yours only,
// Save/Cancel (⌘↩, Escape), the edited mark (its date kept); an unsaved edit kept when another card
// is made active; ⌘Z straight after; your replies deleted one by one; each message an id of its own,
// kept; Combine with a co-author's older copy matched message by message (an edited message's old
// text and a deleted reply don't come back, nothing twice); Word export and Response to Reviewers
// use the edited text. (A small stand-in for the page: just what the cards use.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { history, undo, redo } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { isMine, ensureIds, editedMessage, textHash, threadNews, editedWhen } from "../src/commentedit.js";
import { combineOne } from "../src/combine.js";
import { commentSections } from "../src/response.js";
import { docToPandoc } from "../src/pandoc.js";

class El {
  constructor(tag, attrs = "") {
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
    this.classes = new Set(((/class="([^"]*)"/.exec(attrs) || [])[1] || "").split(" ").filter(Boolean));
    const msg = /data-msg="([^"]*)"/.exec(attrs);
    if (msg) this.dataset.msg = msg[1];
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
  set innerHTML(html) {
    this.children = [];
    this.html = html;
    // (a card: its boxes and buttons, with their classes and the message they're for)
    for (const m of html.matchAll(/<(textarea|button)\b([^>]*)>/g)) this.appendChild(new El(m[1], m[2]));
  }
  get innerHTML() { return this.html || ""; }
  addEventListener(type, f) { (this.listeners[type] ||= []).push(f); }
  fire(type, e = {}) { for (const f of this.listeners[type] || []) f({ type, preventDefault() {}, target: this, ...e }); }
  click() { if (this.onclick) this.onclick({}); }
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

const ME = { name: "Malcolm Dawes", id: "u-mine" };

function setup({ me = ME } = {}) {
  const N = schema.nodes;
  const m = (id) => [schema.marks.comment.create({ id })];
  const doc = N.doc.create(null, [N.title.create(null, schema.text("Edits")),
    N.paragraph.create(null, [schema.text("Leaves", m("c1")), schema.text(" grow and "), schema.text("roots", m("c2")), schema.text(" spread.")])]);
  const view = { state: EditorState.create({ doc, plugins: [history()] }), dom: { isConnected: true }, coordsAtPos: () => ({ top: 0, bottom: 10 }), focus() {} };
  view.dispatch = (tr) => { view.state = view.state.apply(tr); c.follow(tr); };   // (as app.js baseDispatch)
  const flashes = [];
  let dirty = 0;
  const app = { view, docId: "x", author: () => me.name || "Unknown author", me: () => me, markDirty() { dirty++; }, scroller: null,
    flash: (s) => flashes.push(s), rawDispatch: (tr) => view.dispatch(tr) };
  const c = new Comments(app, new El("div"));
  c.load({ comments: {
    c1: { thread: [{ author: "Malcolm Dawes", date: "2026-11-10T09:00:00Z", text: "Which leaves?" },
      { author: "Nora", date: "2026-11-11T09:00:00Z", text: "The young ones." },
      { author: " malcolm dawes ", date: "2026-11-12T09:00:00Z", text: "Thanks." }], resolved: false },
    c2: { thread: [{ author: "Ann", date: "", text: "Which roots?" }], resolved: false } } });
  const at = (word) => { let p = null; view.state.doc.descendants((n, pos) => { if (p === null && n.isText && n.text.includes(word)) p = pos + n.text.indexOf(word); return p === null; }); return p; };
  // (a click in the text: the focus goes there from any box on a card, as in the window)
  const click = (word) => { globalThis.document.activeElement = null; view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at(word) + 1))); c.render(); };
  const card = (id) => c.el.querySelector(`.comment-card[data-id="${id}"]`);
  const msgs = (id) => c.threads[id].thread;
  return { c, app, view, click, card, msgs, flashes, dirty: () => dirty };
}

test("whose a message is: your name (spaces and capitals don't matter), this prose's id under an old name, imported under your name; not a co-author's, not an anonymous note", () => {
  assert.ok(isMine({ author: "Malcolm Dawes" }, ME));
  assert.ok(isMine({ author: "  malcolm   DAWES " }, ME), "trimmed, case-insensitive");
  assert.ok(isMine({ author: "Matt", authorId: "u-mine" }, ME), "typed here under a name since changed in Preferences");
  assert.ok(isMine({ author: "Malcolm Dawes", authorId: "u-laptop" }, ME), "your name from another computer, or a Word file");
  assert.ok(!isMine({ author: "Nora", authorId: "u-nora" }, ME));
  assert.ok(!isMine({ author: "", authorId: "u-mine" }, ME), "no author: nobody's");
  assert.ok(!isMine({ text: "A PDF note" }, ME));
  assert.ok(!isMine({ author: "Unknown author" }, { name: "", id: "u-mine" }), "no name set: only by id");
});

test("Edit only on your own messages; the edit box saves with Save or ⌘↩, the text changed and marked edited, the date kept", () => {
  const { c, click, card, msgs, dirty } = setup();
  click("Leaves");
  const [mine, theirs, reply] = msgs("c1");
  assert.ok(mine.id && theirs.id && reply.id, "each message an id");
  const edits = card("c1").querySelectorAll(".comment-msg-edit").map((b) => b.dataset.msg);
  assert.deepEqual(edits, [mine.id, reply.id], "yours, not Nora's");
  assert.deepEqual(card("c1").querySelectorAll(".comment-msg-delete").map((b) => b.dataset.msg), [reply.id], "Delete on your reply only (the first message is the comment: the card's Delete)");
  assert.equal(card("c2").querySelectorAll(".comment-msg-edit").length, 0, "Ann's comment: none");
  assert.equal(c.startEdit("c1", theirs.id), false, "someone else's can't be edited");
  // Edit, then Save
  card("c1").querySelector(".comment-msg-edit").click();
  const box = card("c1").querySelector(".comment-edit-box");
  assert.ok(box, "an edit box");
  assert.equal(box.value, "Which leaves?");
  assert.equal(card("c1").querySelectorAll(".comment-msg-edit").length, 0, "no more Edit links while one is open");
  box.value = "Which leaves, the young or the old?";
  box.fire("input");
  card("c1").querySelector(".edit-save").click();
  const now = msgs("c1")[0], said = () => msgs("c1")[2];
  assert.equal(now.id, mine.id);
  assert.equal(now.text, "Which leaves, the young or the old?");
  assert.equal(now.date, "2026-11-10T09:00:00Z", "the date stays the original");
  assert.ok(now.edited && !Number.isNaN(Date.parse(now.edited)), "edited: when");
  assert.deepEqual(now.earlier, [textHash("Which leaves?")], "the old text's fingerprint only");
  assert.ok(!JSON.stringify(c.data()).includes("Which leaves?\""), "the old words aren't kept in the file");
  assert.ok(dirty() > 0);
  assert.equal(card("c1").querySelector(".comment-edit-box"), null, "the box closed");
  assert.match(card("c1").innerHTML, /class="comment-edited" title="Edited \d+ \w{3}( \d{4})? \d\d:\d\d">edited</);
  // ⌘↩ in the box saves, Escape cancels
  c.startEdit("c1", reply.id);
  const b2 = card("c1").querySelector(".comment-edit-box");
  b2.value = "Thanks, Nora.";
  b2.fire("keydown", { key: "Enter", metaKey: true });
  assert.equal(said().text, "Thanks, Nora.");
  c.startEdit("c1", reply.id);
  const b3 = card("c1").querySelector(".comment-edit-box");
  b3.value = "Something else";
  b3.fire("keydown", { key: "Escape" });
  assert.equal(said().text, "Thanks, Nora.", "Escape: nothing changed");
  assert.equal(c.editing.size, 0);
  // Saved unchanged: no edited mark
  c.startEdit("c1", reply.id);
  const edited = said().edited;
  c.saveEdit("c1");
  assert.equal(said().edited, edited);
  // Empty: refused (Delete is for that)
  c.startEdit("c1", reply.id);
  assert.equal(c.saveEdit("c1", "  "), false);
  assert.equal(said().text, "Thanks, Nora.");
  c.cancelEdit("c1");
});

test("an unsaved edit survives another card being made active and the cards drawn again; the closed card says so", () => {
  const { c, click, card, msgs } = setup();
  click("Leaves");
  c.startEdit("c1", msgs("c1")[0].id);
  const box = card("c1").querySelector(".comment-edit-box");
  box.value = "Which leaves exactly";
  box.fire("input");
  assert.ok(card("c1").classList.contains("has-edit-draft"));
  click("roots");
  assert.ok(!card("c1").classList.contains("active"));
  c.builtKey = null;
  c.render();
  assert.equal(card("c1").querySelector(".comment-edit-box").value, "Which leaves exactly", "kept through a redraw");
  assert.ok(card("c1").classList.contains("has-edit-draft"), "the card says an edit isn't saved yet");
  assert.equal(msgs("c1")[0].text, "Which leaves?", "not saved by itself");
  click("Leaves");
  assert.equal(card("c1").querySelector(".comment-edit-box").value, "Which leaves exactly", "back when it's the active card again");
  c.saveEdit("c1");
  assert.equal(msgs("c1")[0].text, "Which leaves exactly");
  assert.ok(!card("c1").classList.contains("has-edit-draft"));
});

test("⌘Z puts the old text back in its turn, after typing in the text too; ⇧⌘Z makes the edit again; the status bar says so", () => {
  const { c, view, click, msgs, flashes } = setup();
  click("Leaves");
  const before = JSON.stringify(c.data()), m = () => msgs("c1")[0], text = view.state.doc.textContent;
  c.startEdit("c1", m().id);
  c.saveEdit("c1", "Which leaves now?");
  c.startEdit("c1", m().id);
  c.saveEdit("c1", "Which leaves, then?");
  view.dispatch(view.state.tr.insertText("x", view.state.doc.content.size - 2));
  const z = () => undo(view.state, view.dispatch), again = () => redo(view.state, view.dispatch);
  assert.ok(z());
  assert.equal(view.state.doc.textContent, text, "the typing first");
  assert.equal(m().text, "Which leaves, then?");
  assert.ok(z());
  assert.equal(m().text, "Which leaves now?", "then one edit");
  assert.match(flashes.at(-1), /Edit to your comment undone/);
  assert.ok(z());
  assert.equal(JSON.stringify(c.data()), before, "then the other: as it was, no edited mark");
  assert.equal(z(), false);
  assert.ok(again() && again());
  assert.equal(m().text, "Which leaves, then?");
  assert.ok(m().edited);
});

test("your reply deleted on its own (⌘Z puts it back); others' can't be; the first message deletes the comment, as the card's Delete", () => {
  const { c, view, click, msgs, flashes } = setup();
  click("Leaves");
  const [first, theirs, reply] = msgs("c1");
  assert.equal(c.deleteMessage("c1", theirs.id), false, "Nora's");
  assert.equal(c.deleteMessage("c1", reply.id), true);
  assert.deepEqual(msgs("c1").map((m) => m.text), ["Which leaves?", "The young ones."]);
  assert.deepEqual(c.threads.c1.removed, [{ id: reply.id, h: textHash("Thanks.") }]);
  assert.match(flashes.at(-1), /(⌘|Ctrl\+)Z/);
  assert.ok(undo(view.state, view.dispatch));
  assert.deepEqual(msgs("c1").map((m) => m.text), ["Which leaves?", "The young ones.", "Thanks."], "back where it was");
  assert.equal(c.threads.c1.removed, undefined);
  assert.equal(c.deleteMessage("c1", first.id), true);
  assert.equal(c.threads.c1, undefined, "the whole comment");
});

test("each message's id is kept: saved, opened again, the same; a reply you post has one, with this prose's id", () => {
  const { c, app, msgs } = setup();
  const ids = msgs("c1").map((m) => m.id);
  const view = { state: EditorState.create({ doc: app.view.state.doc.type.create(null, app.view.state.doc.content) }) };
  const again = new Comments({ ...app, view, rawDispatch: (tr) => { view.state = view.state.apply(tr); } }, new El("div"));
  again.load(JSON.parse(JSON.stringify(c.data())));
  assert.deepEqual(again.threads.c1.thread.map((m) => m.id), ids);
  c.post("c1", "One more.");
  const posted = msgs("c1").at(-1);
  assert.ok(posted.id && !ids.includes(posted.id));
  assert.equal(posted.authorId, "u-mine");
  // Saved with what an edit adds
  c.startEdit("c1", posted.id);
  c.saveEdit("c1", "One more thing.");
  const saved = JSON.parse(JSON.stringify(c.data())).comments.c1.thread.at(-1);
  assert.equal(saved.text, "One more thing.");
  assert.ok(saved.edited);
  const ensure = { a: { thread: [{ author: "X", text: "y" }] } };
  assert.equal(ensureIds(ensure), 1);
  assert.equal(ensureIds(ensure), 0, "given once");
});

test("Word export and Response to Reviewers use the edited text; Word has no edited marker", () => {
  const { c, view, msgs } = setup();
  c.startEdit("c1", msgs("c1")[0].id);
  c.saveEdit("c1", "Which leaves, exactly?");
  assert.equal(c.threadFor("c1").messages[0].text, "Which leaves, exactly?");
  const pd = JSON.stringify(docToPandoc(view.state.doc, {}, { commentThread: (id) => c.threadFor(id) }));
  const words = [...pd.matchAll(/"t":"Str","c":"([^"]*)"/g)].map((x) => x[1]).join(" ");
  assert.ok(words.includes("Which leaves, exactly?") && !words.includes("Which leaves?"), "the edited words in the Word comment");
  assert.ok(!/edited/i.test(pd));
  const cs = commentSections(c.threads, c.anchors(view.state.doc), view.state.doc, () => "page 1");
  assert.match(cs.find((s) => /Malcolm/.test(s.name)).groups[0].points[0].text, /^Which leaves, exactly\?/);
});

test("Combine with a co-author's older copy: your edited message's old text and your deleted reply don't come back, nothing twice; their new reply joins; their own edit comes in", () => {
  const N = schema.nodes, M = schema.marks;
  const t = (s, marks) => schema.text(s, marks);
  const p = (...c) => N.paragraph.create(null, c.map((x) => (typeof x === "string" ? t(x) : x)));
  const doc = (...blocks) => N.doc.create(null, [N.title.create(null, t("Leaf area")), ...blocks]);
  const sent = { c1: { thread: [
    { id: "m1", author: "Malcolm", date: "2026-11-10T10:00:00Z", text: "How tall?" },
    { id: "m2", author: "Nora", date: "2026-11-10T11:00:00Z", text: "About 4 m." },
    { id: "m3", author: "Malcolm", date: "2026-11-10T12:00:00Z", text: "Measured how?" }], resolved: false } };
  // Yours since: the first edited, your reply deleted
  const ours = JSON.parse(JSON.stringify(sent));
  ours.c1.thread[0] = editedMessage(ours.c1.thread[0], "How tall, on average?", "2026-11-12T10:00:00Z");
  ours.c1.thread.splice(2, 1);
  ours.c1.removed = [{ id: "m3", h: textHash("Measured how?") }];
  const base = doc(p(t("Trees grow "), t("tall", [M.comment.create({ id: "c1" })]), t(".")));
  // (a prose copy: their thread as sent, plus a reply of theirs; Nora's own message edited by her)
  const copy = JSON.parse(JSON.stringify(sent));
  copy.c1.thread[1] = { ...copy.c1.thread[1], text: "About 4.2 m.", edited: "2026-11-13T09:00:00Z" };
  copy.c1.thread.push({ id: "m9", author: "Nora", date: "2026-11-13T09:01:00Z", text: "With a laser." });
  const res = combineOne(base, base, base, { author: "Nora", threads: copy, ours });
  assert.equal(res.comments.length, 0, "not added a second time");
  assert.deepEqual(res.replies.map((r) => r.messages.map((m) => m.text)), [["With a laser."]], "only their new reply");
  assert.deepEqual(res.replies[0].edits.map((e) => [e.msgId, e.text]), [["m2", "About 4.2 m."]]);
  // Applied (Comments.mergeReplies): the edited first message stays yours
  const view = { state: EditorState.create({ doc: base }) };
  const app = { view, author: () => "Malcolm", markDirty() {}, rawDispatch: (tr) => { view.state = view.state.apply(tr); } };
  const c = new Comments(app, null);
  c.load({ comments: ours });
  const tr = view.state.tr;
  for (const r of res.replies) c.mergeReplies(r, tr);
  app.rawDispatch(tr);
  assert.deepEqual(c.threads.c1.thread.map((m) => m.text), ["How tall, on average?", "About 4.2 m.", "With a laser."]);
  // (a Word copy: Word's own comment numbers, no message ids: matched by the old words' fingerprint)
  const word = doc(p(t("Trees grow "), t("tall", [M.comment.create({ id: "0" })]), t(".")));
  const threads = { 0: { thread: [{ author: "Malcolm", text: "How tall?" }, { author: "Nora", text: "About 4 m." }, { author: "Malcolm", text: "Measured how?" }, { author: "Nora", text: "By eye." }] } };
  const w = combineOne(base, base, word, { author: "Nora", threads, ours });
  assert.equal(w.comments.length, 0, "your edited comment isn't added again under its old words");
  assert.deepEqual(w.replies, [{ id: "c1", messages: [{ author: "Nora", text: "By eye." }] }], "your deleted reply stays deleted");
  // (an older copy of yours where you'd not yet edited: ours newer, so nothing changes)
  const news = threadNews(ours.c1, sent.c1);
  assert.deepEqual(news, { messages: [], edits: [] });
});

test("the edited mark's time: day, month, 24-hour time; the year when not this year", () => {
  const d = new Date(2026, 10, 16, 20, 41);
  assert.equal(editedWhen(d.toISOString(), new Date(2026, 10, 17)), "16 Nov 20:41");
  assert.equal(editedWhen(d.toISOString(), new Date(2027, 0, 2)), "16 Nov 2026 20:41");
  assert.equal(editedWhen("not a date"), "");
});
