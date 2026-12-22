// Deleting comments: one (its card's Delete, Review ▸ Delete), one reply, or those that are done with
// together (Review ▸ Delete Outdated: those whose text was deleted (detached: anchors.js) and the
// resolved ones, each with its replies). The app asks first for Delete Outdated, with how many of
// each and whether to keep the to-dos marked done (app.js deleteOutdated).
//
// Each is a step in the editor's history (CommentsStep, anchors.js), so one ⌘Z puts it back, as a
// comment's thread is kept beside the text, not in it: comments.js takes the threads or the reply
// away, or puts them back, as the step goes past (Comments.follow). (Browser-free: the tests import it.)

import { closeHistory } from "prosemirror-history";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "./schema.js";
import { anchorsKey, detachedComments, detachedOf, CommentsStep } from "./anchors.js";
import { isDoneTodo } from "./todos.js";

// A detached comment's text was deleted: not a Word file's own comment on a spot ("Not on any
// words"), which is about something still; but one that went to Word and back is on a spot too, and
// its first message says what was deleted (comments.js notePrefix)
const textDeleted = (d, t) => !!d.text || /^\(text deleted: “/.test(String(t.thread[0].text || ""));

// The comments Delete Outdated would delete: {deleted: [id], resolved: [id]}, one that's both under
// deleted. Asked at every change (the button's greying), so the document is read only if it must be
export function outdatedComments(state, threads) {
  const resolved = Object.keys(threads).filter((id) => threads[id].resolved);
  const deleted = [];
  if (detachedOf(state).size) {
    for (const [id, d] of detachedComments(state)) if (threads[id] && threads[id].thread.length && textDeleted(d, threads[id])) deleted.push(id);
  }
  return { deleted, resolved: resolved.filter((id) => !deleted.includes(id)) };
}

// Those with the to-dos marked done (stored as resolved comments) left out, {deleted, resolved, kept:
// [id]}: also a done to-do whose text was deleted, as what's kept is the record of what was done. An
// open to-do whose text was deleted isn't done: still under deleted
export function keepDoneTodos({ deleted, resolved }, threads) {
  const done = (id) => isDoneTodo(threads[id]);
  return { deleted: deleted.filter((id) => !done(id)), resolved: resolved.filter((id) => !done(id)), kept: [...deleted, ...resolved].filter(done) };
}

// What the dialog asks: "Delete 7 comments? 5 whose text was deleted, 2 resolved. 4 to-dos marked
// done are kept."
export function outdatedQuestion({ deleted, resolved, kept = [] }) {
  const n = deleted.length + resolved.length;
  const parts = [deleted.length ? `${deleted.length} whose text was deleted` : "", resolved.length ? `${resolved.length} resolved` : ""].filter(Boolean);
  const left = kept.length ? ` ${kept.length} to-do${kept.length === 1 ? "" : "s"} marked done ${kept.length === 1 ? "is" : "are"} kept.` : "";
  return (n ? `Delete ${n} comment${n === 1 ? "" : "s"}? ${parts.join(", ")}.` : "Nothing to delete.") + left;
}

// The transaction that deletes these comments: their marks off the text and the step that takes
// their threads, one ⌘Z (never joined to the typing before it, nor tracked as a change)
export function clearComments(state, ids) {
  const gone = new Set(ids), tr = state.tr;
  state.doc.descendants((node, pos) => {
    for (const m of node.marks) if (m.type === schema.marks.comment && gone.has(m.attrs.id)) tr.removeMark(pos, pos + node.nodeSize, m);
    return true;
  });
  tr.step(new CommentsStep([...gone], [...detachedOf(state)].filter(([id]) => gone.has(id))));
  return ownStep(tr);
}

// The same for one reply of a comment (not its first message: that's the comment)
export function clearReply(state, id, msgId) {
  return ownStep(state.tr.step(new CommentsStep([], [], false, { id, msgId })));
}

const ownStep = (tr) => closeHistory(tr).setMeta(anchorsKey, { fresh: null, undoable: null }).setMeta(suggestChangesKey, { skip: true });
