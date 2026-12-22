// Review ▸ Delete Outdated: the comments that are done with, deleted together: those whose text was
// deleted (detached: anchors.js) and the resolved ones, each with its replies. The app asks first,
// with how many of each (app.js deleteOutdated); ⌘Z puts them all back in one step.
//
// The deletion is a step in the editor's history (CommentsStep, anchors.js), as a comment's thread is
// kept beside the text, not in it: comments.js takes the threads away, or puts them back, as the
// step goes past (Comments.follow). (Browser-free: the tests import it.)

import { closeHistory } from "prosemirror-history";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "./schema.js";
import { anchorsKey, detachedComments, detachedOf, CommentsStep } from "./anchors.js";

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

// What the dialog asks: "Delete 7 comments? 5 whose text was deleted, 2 resolved."
export function outdatedQuestion({ deleted, resolved }) {
  const n = deleted.length + resolved.length;
  const parts = [deleted.length ? `${deleted.length} whose text was deleted` : "", resolved.length ? `${resolved.length} resolved` : ""].filter(Boolean);
  return `Delete ${n} comment${n === 1 ? "" : "s"}? ${parts.join(", ")}.`;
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
  return closeHistory(tr).setMeta(anchorsKey, { fresh: null, undoable: null }).setMeta(suggestChangesKey, { skip: true });
}
