// Comments: marks on the text (each with an id) and their threads, which are part of the document
// (threads.js; review.json in the .prose file). Shown as cards in the margin, level with what they're
// about. Every change to one is a step of the document's history (commentsteps.js), so ⌘Z takes it back
// in its turn.
// A comment keeps its place when its words change (anchors.js): typed over, it moves onto the new
// words, its card saying what it was on ("was: …"); its words deleted, it's detached: a card of its
// own where they were, until it's attached to other words (Attach to Selection) or deleted.
// Your own messages can be edited (Edit under its words, on the active card) and your replies
// deleted; other people's can't (commentedit.js: whose a message is).

import { TextSelection } from "prosemirror-state";
import { assetUrl } from "./rpc.js";
import { columnPlaces } from "./cardlayout.js";
import { BoxGrow } from "./boxgrow.js";
import { commentSpans, detachedComments, attachComment, restoreAnchors, savedAnchor, savedPlace, noteWas, placeOf, commentAt, detachedOf } from "./anchors.js";
import { CommentStep, piecesOf } from "./commentsteps.js";
import { Threads, threadsOf } from "./threads.js";
import { outdatedComments, clearComments, clearReply, ownStep } from "./commentclear.js";
import { isMine, ensureIds, withIds, newMessageId, newCommentId, findMessage, editedWhen } from "./commentedit.js";
import { keyLabel } from "./keys.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export class Comments {
  constructor(app, el) {
    this.app = app;
    this.el = el;
    this.active = null;
    // (the detached comment whose card was clicked last, {id, pos}: goTo, pickedAt)
    this.picked = null;
    // (messages being edited, by comment: id -> {msgId, value, focused, start, end}; kept when
    // another card is made active, as a reply being typed is)
    this.editing = new Map();
    this.style = document.createElement("style");
    document.head.appendChild(this.style);
    // (the reply and edit boxes as tall as their words: a box that scrolls blurs the whole column at
    // any zoom but 100%, boxgrow.js. A card grown: the cards under it moved down: placeGrown)
    this.grow = new BoxGrow(() => this.placeGrown());
  }

  // The document's comments, {id: {thread: [messages], resolved, todo…}}. Never changed in place (they
  // can't be: threads.js): a change is a step (change)
  get threads() {
    return this.app.view ? threadsOf(this.app.view.state.doc).live : {};
  }

  // A document just opened, in the editor already: its threads (review.json) put on it, a moved comment's
  // note on its words, a detached one where it was. Nothing to undo, nothing to save
  load(review, imported = {}) {
    const threads = JSON.parse(JSON.stringify(review?.comments || {})), saved = {};
    for (const [id, t] of Object.entries(threads)) {
      if (t.was || t.detached) saved[id] = { was: t.was || null, detached: t.detached || null };
      delete t.was;
      delete t.detached;
    }
    // Comments from a Word file become threads
    for (const [id, c] of Object.entries(imported)) {
      if (threads[id]) continue;
      threads[id] = { thread: [{ author: c.author || "Word", date: c.date || "", text: c.text || "" }], resolved: false };
      // (one on no words: a detached comment's card where it was, to attach to words: pandoc.js pandocToDoc)
      if (c.at) saved[id] = { was: null, detached: { text: "", at: c.at } };
    }
    // (each message an id of its own, kept from then on: commentedit.js)
    ensureIds(threads);
    this.fresh();
    const { state } = this.app.view;
    if (!Object.keys(threads).length && !threadsOf(state.doc).size) return;
    this.app.rawDispatch(restoreAnchors(state, saved, state.tr.step(new CommentStep({ do: "open", state: Threads.from(threads).toJSON() }))));
  }

  // Another document's: nothing being written or chosen
  fresh() {
    this.editing = new Map();
    this.picked = null;
    this.made = null;
  }

  // Threads from another file (the supplement brought back in, their words in this transaction): added,
  // with their notes and places
  merge(threads, tr = null) {
    const own = tr || this.app.view.state.tr, live = threadsOf(own.doc).live;
    for (const [id, t0] of Object.entries(threads || {})) {
      if (live[id]) continue;
      const { was, detached, ...t } = JSON.parse(JSON.stringify(t0));
      this.addStep(own, id, t, detached ? { on: [], ...savedPlace(own.doc, detached) } : null);
      if (was) noteWas(own, id, was);
    }
    if (tr) return tr;
    this.app.rawDispatch(ownStep(own).setMeta("addToHistory", false));
    this.app.markDirty?.();
    this.render();
    return own;
  }

  // A new comment's step on a transaction. place: null where its marks are on the text already
  addStep(tr, id, thread, place = null) {
    withIds(id, thread.thread);
    return tr.step(new CommentStep({ do: "add", id, thread, rank: threadsOf(tr.doc).nextRank(), place }));
  }

  // The comments changed ({do, …}: commentsteps.js), a step of their own for ⌘Z; after: the transaction
  // this goes with (one ⌘Z for both)
  change(ops, after = null) {
    const tr = this.app.view.state.tr;
    for (const op of [ops].flat()) tr.step(new CommentStep(op));
    ownStep(tr);
    if (after) tr.setMeta("closeHistory$", false).setMeta("appendedTransaction", after);
    this.app.rawDispatch(tr);
    this.app.markDirty();
    this.render();
    return tr;
  }

  // What's saved (review.json): each thread, with a moved comment's note (was) or a detached one's
  // words and place (detached)
  data(doc = this.app.view ? this.app.view.state.doc : null) {
    const state = this.app.view ? this.app.view.state : null;
    const spans = doc ? commentSpans(doc) : new Map();
    const det = state && doc === state.doc ? detachedComments(state, spans) : new Map();
    const comments = {};
    // (a version of the text from a moment ago has the threads it had then: writing together saves one)
    for (const [id, t] of Object.entries(doc?.attrs.comments ? threadsOf(doc).live : this.threads)) comments[id] = { ...t, ...(doc ? savedAnchor(doc, spans, det, id) : {}) };
    return { comments };
  }

  // The stretch of text each comment is on: id -> {from, to} (a comment typed over with Track
  // Changes on: its new words; anchors.js commentSpans)
  anchors(doc) {
    const out = new Map();
    for (const [id, s] of commentSpans(doc)) out.set(id, { from: s.from, to: s.to });
    return out;
  }

  // The detached comments with a thread to show: id -> {pos, text, was}
  detached(state = this.app.view.state, spans = undefined) {
    const out = new Map();
    for (const [id, d] of detachedComments(state, spans)) if (this.threads[id] && this.threads[id].thread.length) out.set(id, d);
    return out;
  }

  // For Check for Submission: each detached comment, where it is and whose
  detachedList() {
    if (!this.app.view) return [];
    return [...this.detached()].map(([id, d]) => ({ id, pos: d.pos, text: d.text, author: this.threads[id].thread[0].author || "", resolved: !!this.threads[id].resolved }))
      .sort((a, b) => a.pos - b.pos);
  }

  // For Word: where each detached comment goes, as a zero-length comment: Map(textblock -> [{offset, id}])
  detachedAt(doc) {
    const out = new Map();
    if (!this.app.view || doc !== this.app.view.state.doc) return out;
    for (const [id, d] of this.detached()) {
      const $p = doc.resolve(Math.min(d.pos, doc.content.size));
      if (!$p.parent.inlineContent) continue;
      if (!out.has($p.parent)) out.set($p.parent, []);
      out.get($p.parent).push({ offset: $p.parentOffset, id });
    }
    return out;
  }

  // What a Word reader is told a comment was on, at the start of its first comment
  notePrefix(id) {
    const view = this.app.view;
    if (!view) return "";
    const s = commentSpans(view.state.doc).get(id);
    if (s && s.was) return `(was: ${s.was}) `;
    const d = !s && this.detached().get(id);
    return d && d.text ? `(text deleted: “${d.text}”) ` : "";
  }

  // Attach to Selection: the comment onto the words selected, detached or not (one step; its
  // replies and whether it's resolved go with it)
  attach(id) {
    const view = this.app.view;
    if (!id || !this.threads[id]) return false;
    if (view.state.selection.empty) { this.app.flash?.("Select the words to attach the comment to first"); return false; }
    const tr = attachComment(view.state, id);
    if (!tr) return false;
    this.app.rawDispatch(tr.scrollIntoView());
    this.active = id;
    this.app.markDirty();
    this.render(true);
    return true;
  }

  // For Word: a comment's text, author and date (replies follow the first comment)
  // A thread as Word keeps one (pandoc.js writes each reply as a comment of its own, tied to the
  // first: exporting.word_comment_threads): {messages: [{author, date, text}], resolved}
  threadFor(id) {
    const t = this.threads[id];
    if (!t || !t.thread.length) return null;
    const say = (m) => `${m.text || ""}${m.image ? (m.handwriting ? " (handwritten)" : " [a drawing: in the prose document]") : ""}`.trim();
    // (a moved or detached comment: what it was on, at the start of its first comment, as Word has
    // nowhere else for it)
    const note = this.notePrefix(id);
    return { messages: t.thread.map((m, k) => ({ author: m.author, date: m.date, text: (k ? "" : note) + say(m) })), resolved: !!t.resolved };
  }

  textFor(id) {
    const t = this.threads[id];
    if (!t || !t.thread.length) return null;
    const [first, ...replies] = t.thread;
    const say = (m) => `${m.text || ""}${m.image ? (m.handwriting ? " (handwritten)" : " [a drawing: in the prose document]") : ""}`.trim();
    const text = this.notePrefix(id) + [say(first), ...replies.map((r) => `${r.author}: ${say(r)}`)].join(" — ");
    return { author: first.author, date: first.date, text };
  }

  // 1. New comment on the selection (or the word at the cursor); todo: ticked as a to-do
  add(todo = false) {
    const view = this.app.view;
    let { from, to, empty } = view.state.selection;
    if (empty) {
      const $p = view.state.selection.$from;
      const text = $p.parent.textContent;
      let s = $p.parentOffset, e = $p.parentOffset;
      while (s > 0 && /\w/.test(text[s - 1])) s--;
      while (e < text.length && /\w/.test(text[e])) e++;
      if (s === e) return false;
      from = $p.start() + s; to = $p.start() + e;
    }
    const id = newCommentId(), text = view.state.doc.textBetween(from, to, " ", " ");
    const tr = this.addStep(view.state.tr, id, { thread: [], resolved: false, ...(todo ? { todo } : {}) }, { on: [[from, to, null]], pos: from, text, was: null });
    if (!piecesOf(tr.doc, id).length) return false;   // (nothing there a comment can be on)
    this.app.rawDispatch(ownStep(tr));
    this.made = { id, tr, doc: view.state.doc };
    this.active = id;
    this.app.markDirty();
    this.render(true);
    return true;
  }

  // (a new comment's first words, straight after New Comment: one ⌘Z for both)
  post(id, text) {
    if (!text.trim() || !this.threads[id]) return;
    // (posted: no draft left, and the card's reply box emptied first, or render would keep what's
    // in it as a draft and put the posted words back in the new box)
    if (this.drafts) this.drafts.delete(id);
    const card = [...this.el.querySelectorAll(".comment-card")].find((c) => c.dataset.id === id);
    const box = card && replyBox(card);
    if (box) box.value = "";
    const me = this.me(), state = this.app.view.state, made = this.made && this.made.id === id && this.made.doc === state.doc ? this.made.tr : null;
    this.made = null;
    this.change({ do: "say", id, msg: { id: newMessageId(), author: this.app.author(), ...(me.id ? { authorId: me.id } : {}), date: new Date().toISOString(), text: text.trim() }, place: placeOf(state, id) }, made);
  }

  // You, as your messages are known: your name (Preferences) and this prose's own id
  me() {
    if (this.app.me) return this.app.me();
    const name = this.app.author ? this.app.author() : "";
    return { name: name === "Unknown author" ? "" : name, id: "" };
  }

  mine(m) {
    return isMine(m, this.me());
  }

  // 3. Editing your own messages. Edit: the message's text in a box of its own on the card, with
  // Save and Cancel (⌘↩, Escape), the same Tab completion and spelling as the reply box
  startEdit(id, msgId) {
    const t = this.threads[id];
    const m = findMessage(t, msgId);
    if (!m || !this.mine(m)) return false;
    const n = String(m.text || "").length;
    this.editing.set(id, { msgId, value: m.text || "", focused: true, start: n, end: n });
    this.active = id;
    this.builtKey = null;
    this.render();
    return true;
  }

  cancelEdit(id) {
    if (!this.editing.delete(id)) return;
    this.builtKey = null;
    this.render();
    this.app.view?.focus();
  }

  // Saved: the text changed and marked edited (the date stays the one it was written on)
  saveEdit(id, text = undefined) {
    const e = this.editing.get(id);
    if (!e) return false;
    const box = this.editBox(id);
    const value = String(text ?? (box ? box.value : e.value)).trim();
    const m = findMessage(this.threads[id], e.msgId);
    if (!m || !this.mine(m)) { this.cancelEdit(id); return false; }
    if (!value && !m.image) { this.app.flash?.("A comment can’t be empty: to remove a reply, use its Delete"); return false; }
    this.editing.delete(id);
    this.builtKey = null;
    if (value !== m.text) this.change({ do: "edit", id, msgId: m.id, from: m.text ?? "", text: value, edited: new Date().toISOString(), place: placeOf(this.app.view.state, id) });
    else this.render();
    this.app.view.focus();
    return true;
  }

  // One of your replies deleted (Delete beside it). The first message is the comment itself: the
  // card's own Delete deletes it all, as before. A step of the history too (commentclear.js)
  deleteMessage(id, msgId) {
    const t = this.threads[id];
    const m = findMessage(t, msgId);
    if (!m || !this.mine(m)) return false;
    if (t.thread[0] === m) { this.remove(id); return true; }
    this.app.rawDispatch(clearReply(this.app.view.state, id, msgId));
    this.app.markDirty();
    this.render();
    this.app.view.focus();   // (⌘Z is the text's: remove)
    this.app.flash?.(`Reply deleted (${keyLabel("⌘Z")} puts it back)`);
    return true;
  }

  // Combine: a co-author's replies to one of your comments, and their edits to their own messages
  // in it (combine.js, matched message by message), as steps on the combine's transaction (tr)
  mergeReplies(r, tr) {
    const t = threadsOf(tr.doc).live[r.id];
    if (!t) return tr;
    for (const e of r.edits || []) {
      const m = findMessage(t, e.msgId);
      if (m) tr.step(new CommentStep({ do: "edit", id: r.id, msgId: m.id, from: m.text ?? "", text: e.text, edited: e.edited, earlier: e.earlier }));
    }
    const messages = (r.messages || []).map((m) => ({ ...m }));
    withIds(r.id, messages, t.thread);
    for (const msg of messages) tr.step(new CommentStep({ do: "say", id: r.id, msg }));
    return tr;
  }

  // The box a message is being edited in
  editBox(id) {
    const card = this.el && this.el.querySelector(`.comment-card[data-id="${CSS.escape(String(id))}"]`);
    return card ? card.querySelector(".comment-edit-box") : null;
  }

  resolve(id, resolved = true) { this.set({ [id]: resolved }, "resolved"); }

  // To-dos (todos.js): a comment ticked as To-do on its card, or made as one (Review ▸ New To-do);
  // done = resolved, so Done and Reopen work as Resolve does
  setTodo(id, on) { return this.set({ [id]: on ? true : null }, "todo"); }

  // {id: value}: those that differ, one step for ⌘Z; whether any did
  set(values, key) {
    const live = this.threads, ops = Object.entries(values).filter(([id, v]) => live[id] && (live[id][key] || null) !== (v || null)).map(([id, to]) => ({ do: "set", id, key, to }));
    if (ops.length) this.change(ops);
    return ops.length > 0;
  }

  addTodo() {
    if (!this.add(true)) { this.app.flash?.("Select the words the to-do is about first"); return false; }
    return true;
  }

  // Review ▸ Resolve: the comment the cursor is in (activeAt: the innermost), named in the flash,
  // as its card may be out of sight or the comments hidden
  resolveFromMenu(id) {
    const t = this.threads[id];
    if (!t) return;
    if (t.resolved) { this.app.flash?.("That comment is already resolved"); return; }
    this.resolve(id);
    const s = commentSpans(this.app.view.state.doc).get(id);
    const words = s ? s.text.trim().replace(/\s+/g, " ") : "";
    this.app.flash?.(words ? `Resolved the comment on “${words.length > 40 ? `${words.slice(0, 39)}…` : words}”` : "Comment resolved");
  }

  // One comment deleted, its replies with it (its card's Delete, Review ▸ Delete): a step of the
  // history (commentclear.js), so ⌘Z puts it back as it was, after later typing too
  remove(id) {
    this.clear([id]);
    // (the text has the keyboard, so ⌘Z is its; and put back, the card doesn't take it to its box,
    // where it was if Delete was clicked from there)
    const draft = this.drafts?.get(id);
    if (draft) draft.focused = false;
    this.app.view.focus();
  }

  // Review ▸ Delete Outdated (commentclear.js): the comments whose text was deleted and the resolved
  // ones ({deleted, resolved}: their ids), and those deleted, in one step
  outdated(state = this.app.view.state) {
    return outdatedComments(state, this.threads);
  }

  clear(ids, outdated = false) {
    if (!ids.length) return;
    this.app.rawDispatch(clearComments(this.app.view.state, ids, { outdated }));
    this.app.markDirty();
    this.render();
  }

  // Every change to the document comes past (app.js baseDispatch): a message being edited that isn't
  // there any more; and ⌘Z or ⇧⌘Z of a change to a comment says so, as its card may be out of sight
  follow(tr) {
    const ops = tr.steps.filter((s) => s instanceof CommentStep).map((s) => s.op);
    if (!ops.length) return;
    for (const [id, e] of this.editing) if (!findMessage(this.threads[id], e.msgId)) this.editing.delete(id);
    const history = ops.length === tr.steps.length && tr.getMeta("history$");
    if (history) { const line = undoneLine(ops, history.redo); if (line) this.app.flash?.(line); }
  }

  // A card clicked: its words selected and scrolled to the middle of the window (the card then
  // lines up with them, render)
  goTo(id) {
    const view = this.app.view;
    const a = this.anchors(view.state.doc).get(id);
    if (!a) {
      // (detached: the cursor where its words were)
      const d = this.detached().get(id);
      if (!d) return;
      this.active = id;
      this.picked = { id, pos: d.pos };
      this.movedByYou = false;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, d.pos)));
      view.focus();
      this.centre(d.pos);
      this.app.showObjectTab?.("review");
      return;
    }
    // (that one active, not another comment on the same words: activeAt)
    this.active = id;
    this.picked = null;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, a.from, a.to)));
    view.focus();
    this.centre(a.from);
    this.app.showObjectTab?.("review");   // (a comment selected: Review, ribbonctx.js)
  }

  // ⌘Z in a reply box nothing has been typed in since its card was drawn (straight after Reply): the
  // document's, as there's nothing of the box's own to take back
  undoIsTexts(el) {
    return !!el && !!el.classList && el.classList.contains("comment-reply") && !el.value && !el.typedIn;
  }

  // An inactive card's Reply (shown on hover): it made the active one, its reply box focused
  openReply(id) {
    this.goTo(id);
    this.active = id;
    this.render();
    const card = this.el.querySelector(`.comment-card[data-id="${CSS.escape(String(id))}"]`);
    const ta = card && replyBox(card);
    if (!ta) return;
    ta.focus();
    const n = ta.value.length;
    try { ta.setSelectionRange(n, n); } catch { /* (gone) */ }
  }

  centre(pos) {
    const sc = this.app.scroller;
    if (!sc) return;
    try {
      const c = this.app.view.coordsAtPos(pos), r = sc.getBoundingClientRect();
      sc.scrollTop += (c.top + c.bottom) / 2 - (r.top + r.height / 2);
    } catch { /* (not laid out yet) */ }
  }

  // The comment the cursor is in
  reveal(id) {
    const card = this.el.querySelector(`.comment-card[data-id="${CSS.escape(String(id))}"]`), sc = document.getElementById("scroller");
    if (!card || !sc) return;
    const r = card.getBoundingClientRect(), s = sc.getBoundingClientRect();
    if (r.right > s.right - 4) sc.scrollLeft += r.right - s.right + 16;
    else if (r.left < s.left + 4) sc.scrollLeft -= s.left - r.left + 16;
  }

  // (overlapping comments: the innermost, anchors.js commentAt; two on the same words: the active one)
  activeAt(state) {
    return this.pickedAt(state) || commentAt(state, this.active);
  }

  // The detached comment whose card was clicked, while the cursor stays where its words were: that
  // one is the active one, even where the place is inside another comment's words (that comment's card
  // opened instead, and the clicked one's buttons never showed). Null once the cursor moves
  pickedAt(state) {
    const p = this.picked, sel = state.selection;
    if (!p || this.movedByYou || !this.threads[p.id] || !sel.empty || sel.from !== p.pos) return null;
    return detachedOf(state).get(p.id)?.pos === p.pos ? p.id : null;
  }

  // 2. The cards in the margin. Called after every change and every move of the cursor, so it
  // does as little as it can: the cards are made again only when the comments themselves have
  // changed (one added, answered, resolved, deleted); otherwise only which one is active is
  // marked, and where they sit is worked out a moment after the typing stops (place, placeSoon).
  // Where each card goes: id -> {from, to, was} for a comment on words, {from, to, detached: {pos,
  // text, was}} for a detached one (from = to = where its words were)
  places(state = this.app.view.state, spans = commentSpans(state.doc)) {
    const out = new Map();
    for (const [id, s] of spans) out.set(id, { from: s.from, to: s.to, was: s.was, moved: s.moved });
    for (const [id, d] of this.detached(state, spans)) out.set(id, { from: d.pos, to: d.pos, detached: d });
    return out;
  }

  render(focusNew = false) {
    const view = this.app.view;
    if (!view) return;
    this.app.todoPane?.soon();   // (the To-do List, while it's open: todopane.js)
    const anchors = this.places(view.state);
    if (this.picked && !this.pickedAt(view.state)) this.picked = null;
    const at = this.activeAt(view.state);
    // The active comment: the one the cursor is in; else the one just made or whose card you're in
    // (its Reply clicked, its box being typed in), until you click or arrow away in the text or click
    // the empty page (app.js movedByYou). Its highlight and open card go then, as in Word: before,
    // a comment just made stayed highlighted after clicking away (22 Nov 2026)
    const moved = this.movedByYou;
    this.movedByYou = false;
    // (a comment just made or attached: that one, even on words another comment is on too. Then the
    // card whose box is being typed in, its focus below, ahead of the comment the cursor is in: the
    // cursor stays in the text while you type in a card. Before, a new comment on words that already
    // had one gave the old one's Reply box the focus: 26 Nov 2026)
    const focused = globalThis.document?.activeElement;
    const typing = focused && this.cards?.find((c) => c.ta === focused || c.eb === focused || (c.detached && c.card.contains(focused)))?.id;
    this.active = (focusNew && this.active) || (typing && anchors.has(typing) ? typing : null) || at || (!moved && this.active && anchors.has(this.active) ? this.active : null);
    // Highlights: resolved comments lose theirs, the active one gets a stronger one; a comment typed
    // over with Track Changes on: none on its struck-out old words (its card is on the new ones)
    const rules = [];
    for (const [id, t] of Object.entries(this.threads)) {
      if (t.resolved && !this.showResolved) rules.push(`.ProseMirror span.comment[data-comment-id="${id}"]{background:none;border-bottom:none}`);
    }
    for (const [id, p] of anchors) if (p.moved) rules.push(`.ProseMirror del span.comment[data-comment-id="${id}"]{background:none;border-bottom:none}`);
    // (not a resolved one while resolved ones are hidden: the cursor is still in its words right after
    // Resolve, and this rule, written after, would put its highlight back)
    const hiddenResolved = (id) => !!this.threads[id]?.resolved && !this.showResolved;
    if (this.active && !hiddenResolved(this.active)) rules.push(`.ProseMirror span.comment[data-comment-id="${this.active}"]{background:var(--comment-active)}`);
    const css = rules.join("\n");
    if (css !== this.styleText) {   // (written only when it differs: a style sheet changed restyles the whole document)
      this.style.textContent = css;
      this.styleText = css;
    }
    if (!this.app.view.dom.isConnected) return;
    const visible = [...anchors.entries()].filter(([id]) => this.threads[id] && (!this.threads[id].resolved || this.showResolved));
    const resolvedCount = Object.values(this.threads).filter((t) => t.resolved).length;
    const me = this.me();
    const key = JSON.stringify([visible.map(([id, p]) => [id, this.threads[id], p.was || null, p.detached ? [p.detached.text, p.detached.was] : null]), !!this.showResolved, resolvedCount,
      [me.name, me.id], [...this.editing].map(([id, e]) => [id, e.msgId])]);
    if (key === this.builtKey && !focusNew) {
      // The same cards as are there: the active one marked, and their places. Now when the active
      // card changed or the cursor went into or out of a comment's words (its card brought into
      // view: reveal); while typing, a moment after it stops
      if (this.shownActive !== this.active || at !== this.revealed) {
        // (only the active card shows its reply box and buttons: the others are shorter, app.css)
        for (const c of this.cards || []) c.card.classList.toggle("active", c.id === this.active);
        this.shownActive = this.active;
        // (its boxes shown now, as tall as their words, before its height is measured)
        const shown = this.cards?.find((c) => c.id === this.active);
        if (shown) { this.grow.fit(shown.ta); this.grow.fit(shown.eb); }
        this.place(anchors, at);
        // (its box's spelling underlines drawn where the box now is: boxspell.js)
        this.cards?.find((c) => c.id === this.active)?.ta?.__spelling?.refresh();
      } else this.placeSoon();
      return;
    }
    this.builtKey = key;
    this.shownActive = this.active;
    // (what's being typed in a card, and where, survives the cards being drawn again)
    const drafts = this.drafts || (this.drafts = new Map());
    for (const ta of this.el.querySelectorAll(".comment-card textarea")) {
      const id = ta.closest(".comment-card").dataset.id;
      const focused = document.activeElement === ta;
      // (a message being edited: its box's words kept the same way)
      if (isEditBox(ta)) {
        const e = this.editing.get(id);
        if (e) Object.assign(e, { value: ta.value, focused, start: ta.selectionStart, end: ta.selectionEnd });
        continue;
      }
      if (ta.value || focused) drafts.set(id, { value: ta.value, focused, start: ta.selectionStart, end: ta.selectionEnd });
      else drafts.delete(id);
    }
    // (a detached card the keys are on: on it again once it's drawn)
    const keysOn = this.cards?.find((c) => c.detached && c.card.contains(focused))?.id;
    this.grow.clear();
    this.el.innerHTML = "";
    const made = [];
    for (const [id, place] of visible) {
      const t = this.threads[id];
      const card = document.createElement("div");
      // (only the active card shows its reply box and buttons, as in Google Docs: app.css; a new
      // comment not posted yet, with nothing else to show, keeps its box)
      card.className = "comment-card" + (id === this.active ? " active" : "") + (t.resolved ? " resolved" : "") + (place.detached ? " detached" : "") + (t.thread.length ? "" : " empty") + (t.todo ? " todo" : "");
      card.dataset.id = id;
      // (a picture: handwriting or a drawing from an annotated PDF, its words under it when read)
      // (yours: Edit under its words, and Delete on a reply, shown on the active card; one being
      // edited: its words in a box with Save and Cancel. Edited: a quiet mark, when in its tooltip)
      const edit = this.editing.get(id);
      const msgs = t.thread.map((m, k) => {
        const editing = !place.detached && edit && edit.msgId === m.id;
        const tools = !place.detached && this.mine(m) && !edit ? `<button class="comment-msg-tool comment-msg-edit" data-msg="${esc(m.id)}" title="Edit your comment">Edit</button>${k ? `<button class="comment-msg-tool comment-msg-delete" data-msg="${esc(m.id)}" title="Delete this reply">Delete</button>` : ""}` : "";
        const edited = m.edited ? `<span class="comment-edited" title="Edited ${esc(editedWhen(m.edited))}">edited</span>` : "";
        const box = editing ? `<div class="comment-editing"><textarea class="comment-edit-box" rows="2"></textarea><div class="comment-actions"><button class="edit-cancel">Cancel</button><button class="edit-save">Save</button></div></div>` : "";
        // (under its words: the edited mark on the left, Edit and Delete on the right)
        const foot = edited || tools ? `<div class="comment-msg-foot">${edited}<span class="comment-msg-tools">${tools}</span></div>` : "";
        const dot = this.app.together?.panes.dot(m.author);   // (during a session: whose, in their colour)
        return `<div class="comment-msg${editing ? " editing" : ""}" data-msg="${esc(m.id || "")}"><div class="comment-who">${dot ? `<b>${dot}${esc(m.author)}</b>` : esc(m.author)}<span>${m.date ? esc(new Date(m.date).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })) : ""}</span></div>${m.image ? `<img class="comment-image" alt="${m.handwriting ? "Handwriting" : "A drawing"}" src="${assetUrl(this.app.docId, m.image)}">` : ""}<div class="comment-text${m.handwriting ? " handwriting" : ""}">${esc(m.text)}</div>${box}${foot}</div>`;
      }).join("");
      // (what it was on: typed over, "was: …", always shown; its words deleted, what they were)
      const d = place.detached;
      const note = (t.todo ? `<div class="comment-todo-tag">${t.resolved ? "To-do: done" : "To-do"}</div>` : "")
        + (d ? `<div class="comment-note comment-detached">${d.text ? `Text deleted: “${esc(d.text)}”` : "Not on any words"}${d.was ? ` (was: <i>${esc(d.was)}</i>)` : ""}</div>`
          : place.was ? `<div class="comment-note comment-was">was: <i>${esc(place.was)}</i></div>` : "");
      if (d) {
        card.innerHTML = `${note}${msgs}<div class="comment-actions"><button class="attach" title="Select the words it's about in the text first">Attach to Selection</button><button class="delete">Delete</button></div>`;
        card.querySelector(".attach").onclick = () => this.attach(id);
        card.querySelector(".delete").onclick = () => this.remove(id);
        // (it has no words in the text to put the cursor in, so the keys can come to the card itself:
        // it opens, Tab goes on to its buttons, Escape back to the text. Not for a press of the mouse,
        // which would move the card before the click lands: the click opens it)
        card.tabIndex = 0;
        card.setAttribute("role", "group");
        card.setAttribute("aria-label", d.text ? "Comment whose text was deleted" : "Comment not on any words");
        let pressed = false;
        card.addEventListener("mousedown", () => { pressed = true; setTimeout(() => { pressed = false; }, 0); });
        card.addEventListener("focus", () => { if (!pressed && this.active !== id) { this.active = id; this.render(); } });
        card.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); this.app.view.focus(); } });
        this.wireClick(card, id);
        this.el.appendChild(card);
        made.push({ id, card, ta: null, draft: null, detached: true });
        if (id === keysOn) card.focus({ preventScroll: true });
        continue;
      }
      card.innerHTML = `${note}${msgs}<textarea class="comment-reply" rows="2" placeholder="${t.thread.length ? "Reply…" : "Add a comment…"}"></textarea>
        <div class="comment-actions"><label class="comment-todo-box" title="Something still to do: in the To-do List until it's done, and Check for Submission says so"><input type="checkbox"${t.todo ? " checked" : ""}> To-do</label><button class="post">${t.thread.length ? "Reply" : "Post"}</button>${t.thread.length ? `<button class="resolve">${t.resolved ? "Reopen" : t.todo ? "Done" : "Resolve"}</button>` : ""}<button class="delete">Delete</button></div>${t.thread.length ? `<button class="comment-hover-reply" tabindex="-1" title="Reply to this comment">Reply</button>` : ""}`;
      const ta = replyBox(card);
      // (as tall as its words as they're typed: first, so the grey and the underlines below are drawn
      // over it at its new height)
      this.grow.add(ta);
      // (Tab completion in the box, as in the text: completion.js; before the box's own keys, so its
      // Tab and Escape come first while the grey shows)
      this.app.completion?.box(ta);
      const draft = drafts.get(id);
      if (draft) ta.value = draft.value;
      // (spelling in the box as in the text, prose's own: boxspell.js)
      this.app.grammar?.box(ta);
      // (a reply typed but not posted: kept when another card is clicked, and the card says so)
      const marked = () => { const d = !!ta.value.trim(); if (d !== card.classList.contains("has-draft")) card.classList.toggle("has-draft", d); };
      marked();
      ta.addEventListener("input", () => { ta.typedIn = true; marked(); });
      // (its box clicked into without its words or the card first, as a new comment's box can be
      // after clicking away: that card the active one, so it's on top of its neighbours and the cards
      // under it make room as it grows. An inactive card typed in grew under the next one, whose
      // words then showed over and under what was being typed: 22 Nov 2026)
      ta.addEventListener("focus", () => { if (this.active !== id) { this.active = id; this.render(); } });
      const hover = card.querySelector(".comment-hover-reply");
      if (hover) hover.onclick = () => this.openReply(id);
      card.querySelector(".post").onclick = () => this.post(id, ta.value);
      ta.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); this.post(id, ta.value); }
        if (e.key === "Escape") { e.preventDefault(); if (!t.thread.length) this.remove(id); else this.app.view.focus(); }
        const undo = (e.metaKey || e.ctrlKey) && !e.altKey && this.undoIsTexts(ta) && ({ z: e.shiftKey ? "redo" : "undo", y: "redo" }[String(e.key).toLowerCase()]);
        if (undo && this.app.run) { e.preventDefault(); this.app.run(undo); }
      });
      const res = card.querySelector(".resolve");
      // (this card's own comment, as it is when clicked)
      if (res) res.onclick = () => { this.resolve(id, !this.threads[id]?.resolved); this.app.view.focus(); };   // (⌘Z is the text's: remove)
      card.querySelector(".delete").onclick = () => this.remove(id);
      const todoBox = card.querySelector(".comment-todo-box input");
      if (todoBox) todoBox.onchange = () => { this.setTodo(id, todoBox.checked); this.app.view.focus(); };
      for (const b of card.querySelectorAll(".comment-msg-edit")) b.onclick = () => this.startEdit(id, b.dataset.msg);
      for (const b of card.querySelectorAll(".comment-msg-delete")) b.onclick = () => this.deleteMessage(id, b.dataset.msg);
      const eb = edit && card.querySelector(".comment-edit-box");
      if (eb) this.wireEdit(id, card, eb, edit);
      else card.classList.toggle("has-edit-draft", false);
      this.wireClick(card, id);
      this.el.appendChild(card);
      made.push({ id, card, ta, draft, eb, edit });
    }
    this.cards = made;
    // (the boxes shown, as tall as their words, before the cards' heights are measured: a reply
    // typed but not posted, or a message being edited, can be many lines)
    for (const m of made) { this.grow.fit(m.ta); this.grow.fit(m.eb); }
    this.more = null;
    if (resolvedCount) {
      const more = document.createElement("button");
      more.className = "comments-resolved";
      // (shown or hidden: they stay resolved; Reopen on a card opens it again)
      more.textContent = `${resolvedCount} resolved comment${resolvedCount > 1 ? "s" : ""}: ${this.showResolved ? "hide" : "show"}`;
      more.onclick = () => { this.showResolved = !this.showResolved; this.render(); };
      this.el.appendChild(more);
      this.more = more;
    }
    this.place(anchors, at, focusNew);
    for (const m of made) {
      if (!m.ta) continue;
      // (a message being edited: its box focused as it was, or straight after Edit)
      if (m.eb && m.edit.focused && m.id === this.active) {
        m.eb.focus();
        try { m.eb.setSelectionRange(m.edit.start, m.edit.end); } catch { /* gone */ }
        continue;
      }
      if (m.draft && m.draft.focused) { m.ta.focus(); try { m.ta.setSelectionRange(m.draft.start, m.draft.end); } catch { /* gone */ } }
      else if (focusNew && m.id === this.active) setTimeout(() => m.ta.focus(), 0);
    }
  }

  // (a click on the card, not its reply box or buttons: its words selected; the editor keeps the
  // focus. A message's own text can be selected, to copy: a drag across it doesn't jump, a click does)
  wireClick(card, id) {
    card.addEventListener("mousedown", (e) => {
      // (a right-click: the card's menu, the words selected in the text kept, for Attach to Selection)
      if (e.button > 0 || e.ctrlKey) { if (!e.target.closest(".comment-text, textarea")) e.preventDefault(); return; }
      if (e.target.tagName === "TEXTAREA" || e.target.tagName === "BUTTON" || e.target.closest(".comment-text")) return;
      e.preventDefault();
      this.goTo(id);
    });
    card.addEventListener("click", (e) => {
      if (!e.target.closest(".comment-text")) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && card.contains(sel.anchorNode)) return;
      this.goTo(id);
    });
  }

  // A message's edit box: its words (what was typed, if it was left unsaved), Tab completion and
  // spelling as the reply box has; ⌘↩ saves, Escape cancels (Tab completion's Escape first); the
  // card says "Edit not saved yet" while it's closed with the words changed
  wireEdit(id, card, eb, edit) {
    // (as tall as the message, and growing as it's typed: boxgrow.js; fitted once it's shown, render)
    this.grow.add(eb);
    this.app.completion?.box(eb);
    eb.value = edit.value;
    this.app.grammar?.box(eb);
    const m = findMessage(this.threads[id], edit.msgId);
    const marked = () => {
      edit.value = eb.value;
      const d = !!m && eb.value.trim() !== String(m.text || "").trim();
      if (d !== card.classList.contains("has-edit-draft")) card.classList.toggle("has-edit-draft", d);
    };
    marked();
    eb.addEventListener("input", marked);
    eb.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); this.saveEdit(id); }
      if (e.key === "Escape") { e.preventDefault(); this.cancelEdit(id); }
    });
    card.querySelector(".edit-save").onclick = () => this.saveEdit(id);
    card.querySelector(".edit-cancel").onclick = () => this.cancelEdit(id);
  }

  // Where each card sits: level with the words it's about, none over another. Everything is
  // measured first and only then moved, so the page is laid out once.
  place(anchors = null, at = undefined, focusNew = false) {
    clearTimeout(this.placeTimer);
    const view = this.app.view;
    if (!view || !view.dom.isConnected || !this.cards) return;
    anchors = anchors || this.places(view.state);
    if (at === undefined) at = this.activeAt(view.state);
    // (from the comments column's own top, level with the page's: app.css #comments. The column is
    // inside the page, at its zoom: where the words are on screen measured, and turned into the
    // column's own pixels, which the zoom then stretches back: cardlayout.js columnPlaces)
    const base = this.el.getBoundingClientRect().top, k = this.scale();
    const items = this.cards.filter((c) => anchors.has(c.id)).map((c) => {
      let top = base;
      try { top = view.coordsAtPos(anchors.get(c.id).from).top; } catch { top = base; }
      return { ...c, top, height: c.card.getBoundingClientRect().height };
    }).sort((x, y) => x.top - y.top);
    const ys = columnPlaces(items.map((m) => m.top), items.map((m) => m.height), base, k, items.findIndex((m) => m.id === this.active));
    for (const m of items) m.height /= k;
    let y = 0;
    items.forEach((m, i) => {
      m.card.style.top = `${ys[i]}px`;
      y = ys[i] + m.height + 8;
    });
    if (this.more) this.more.style.top = `${Math.max(y, 0)}px`;
    // (a comment's card brought into view sideways when the cursor goes into its words, or it's new,
    // if the window is too narrow for the page and the comments both)
    const shown = at || (focusNew ? this.active : null);
    if (shown && shown !== this.revealed) this.reveal(shown);
    this.revealed = at;
  }

  // How much the page's zoom (and a pinch under way) stretches the comments' column: they hang inside
  // the page (app.css #comments), so they're at its zoom
  scale() {
    const a = this.app, k = (a.zoomNow ? a.zoomNow() : 1) * (a.liveZoom ? a.liveZoom.k : 1);
    return k > 0 ? k : 1;
  }

  // A card grown or shrunk (a line more or fewer in its box): the cards under it moved straight away,
  // once however many boxes changed. Not placeSoon: that waits for a quiet moment, and each redraw of
  // the cards while the window is busy (refreshUI) puts it off again; a box changes height once a
  // line, not once a keystroke, so this is cheap
  placeGrown() {
    if (this.growTimer) return;
    this.growTimer = setTimeout(() => { this.growTimer = 0; this.place(); }, 0);
  }

  // The cards put in place a moment after the typing stops: the words they're about have moved a
  // little, and measuring where on every keystroke is what makes typing slow
  placeSoon() {
    clearTimeout(this.placeTimer);
    this.placeTimer = setTimeout(() => this.place(), 200);
  }
}

// What ⌘Z took back, or ⇧⌘Z made again, where that was a change to a comment
export function undoneLine(ops, redo = false) {
  const n = (what) => ops.filter((op) => op.do === what).length, s = (k) => (k === 1 ? "Comment" : `${k} comments`);
  const set = ops.find((op) => op.do === "set");
  if (n("restore")) return `${s(n("restore"))} put back`;
  if (n("remove")) return `${s(n("remove"))} ${redo ? "deleted again" : "taken back"}`;
  if (n("resay")) return "Reply put back";
  if (n("unsay")) return redo ? "Reply deleted again" : "Reply taken back";
  if (n("put")) return `Edit to your comment ${redo ? "made again" : "undone"}`;
  if (set && set.key === "todo") return set.to ? "To-do ticked again" : "To-do unticked again";
  if (set) return set.to ? "Comment resolved again" : "Comment open again";
  if (n("anchor")) return redo ? "Comment attached again" : "Comment back where it was";
  return "";
}

// A card's reply box (not a message's edit box)
function replyBox(card) {
  return [...card.querySelectorAll("textarea")].find((t) => !isEditBox(t)) || null;
}

function isEditBox(ta) {
  return !!ta.classList && ta.classList.contains("comment-edit-box");
}
