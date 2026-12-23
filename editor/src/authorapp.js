// The author block and Document Info in the app (app.js calls these; authorblock.js has the rules):
//
//   commitInfo     a change to Document Info, as one step of the editor's history (⌘Z takes it back)
//   syncInfo       Document Info following the history: after an undo or redo, the metadata (and
//                  the block, the running head, the exports) as they were
//   liveAuthors    the typed author lines under the title read into Document Info once, and replaced
//                  by the block made from it (a document opened, a journal switched, Check's fix);
//                  or the block put in where a template wants it and there are no typed lines
//   placeBlock     the block moved back straight under the title, above the abstract (one that
//                  landed under the "Abstract" section), said with Undo
//   offerInfo      typing over the block: a note offering Document Info
//   takeRows       a co-author's filled-in author details into Document Info (Word import, Combine)

import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { undo, closeHistory } from "prosemirror-history";
import { schema } from "./schema.js";
import { withAuthorIds, followAuthors } from "./credit.js";
import { creditBlocks } from "./creditblock.js";
import { INFO_KEYS, infoOf, infoJSON, authorsInText, authorBlockShown, authorBlocks, findBlock, blockPlace, typedToMigrate, mergeTyped, migrationNote,
  takeCoauthorRows, takenNote, showNote, fullName, blockStyle, blockMisplaced, moveBlockUp } from "./authorblock.js";

const N = schema.nodes;

// Document Info's fields set to `next` (only INFO_KEYS; a key missing is cleared), with `extra`
// (tr => tr) in the same step: the typed lines replaced by the block
export function commitInfo(app, next, extra = null) {
  if (app.offNow?.("details")) return;
  // (every author with an id of their own, which the CRediT ticks follow: credit.js)
  if (Array.isArray(next.authors)) next = { ...next, authors: withAuthorIds(next.authors) };
  const now = infoJSON(app.meta);
  // (the history's step from what Document Info is now, whatever changed it last)
  if (app.view.state.doc.attrs.info !== now) {
    app.view.dispatch(app.view.state.tr.setDocAttribute("info", now).setMeta("addToHistory", false).setMeta("noDirty", true)
      .setMeta(suggestChangesKey, { skip: true }));
  }
  let tr = app.view.state.tr;
  if (extra) tr = extra(tr) || tr;
  tr.setDocAttribute("info", JSON.stringify(infoOf(next))).setMeta(suggestChangesKey, { skip: true });
  // (a step of its own: ⌘Z takes back this change, not the typing just before it too)
  app.view.dispatch(closeHistory(tr));
}

// After every change: Document Info as the document's history now has it (an undo or redo)
export function syncInfo(app, state) {
  const info = state.doc.attrs.info;
  if (!info || info === app.infoSeen) return;
  app.infoSeen = info;
  if (info === infoJSON(app.meta)) return;
  let next = {};
  try { next = JSON.parse(info); } catch { return; }
  // (an author's ticked CRediT roles follow the author, by the author's id, through moves, renames,
  // removals and their undo: credit.js followAuthors)
  const was = Array.isArray(app.meta.authors) ? app.meta.authors.slice() : [];
  for (const k of INFO_KEYS) { if (next[k] !== undefined) app.meta[k] = next[k]; else delete app.meta[k]; }
  const roles = followAuthors(app.meta, was);
  if (roles) app.meta.statements = { ...(app.meta.statements || {}), contributions: roles };
  authorBlocks.refresh();
  creditBlocks.refresh();   // (the CRediT grid's columns follow the authors)
  app.scheduleRender(0);
}

// What the block's view needs: Document Info, the template's punctuation, whether it prints
export function authorInfo(app) {
  const j = app.info ? app.journal() : null;
  return { meta: app.meta || {}, style: blockStyle(j), printed: !j || authorsInText(j), journal: j ? j.name : "" };
}

// Typing over the block
export function offerInfo(app) {
  showNote("The authors under the title are made from Document Info: change them there, and the block follows.", { ms: 9000,
    buttons: [{ label: "Document Info…", run: () => app.documentInfo() }] });
}

// The block where the template has the authors in the text: the typed lines read into Document Info
// and replaced by it (said, with Undo), or put in under the title. how: "open" (only typed lines, once),
// "any" (a switch's or Check's: typed lines, else the block put in). True when it did something.
export function liveAuthors(app, how = "any") {
  const j = app.journal();
  if (!authorBlockShown(j)) return false;
  const doc = app.view.state.doc;
  if (findBlock(doc)) return placeBlock(app);
  // (a journal that prints the authors in its own title block: the block, showing what it prints,
  // put in under the title; author lines typed there stay as they are, greyed where they aren't
  // printed: typedauthors.js. On opening, out of the history and not a change to save)
  if (!authorsInText(j)) {
    if (!doc.firstChild || doc.firstChild.type !== N.title) return false;
    const tr = app.view.state.tr.insert(blockPlace(doc), N.author_block.create()).setMeta(suggestChangesKey, { skip: true });
    if (how === "open") tr.setMeta("addToHistory", false).setMeta("noDirty", true);
    app.view.dispatch(tr);
    return true;
  }
  const typed = typedToMigrate(doc);
  if (typed) {
    const res = mergeTyped(typed, app.meta);
    const keep = { ...app.meta, ...res.info };
    commitInfo(app, keep, (tr) => tr.replaceWith(typed.from, typed.to, N.author_block.create()));
    const details = [...res.differences, ...(res.dropped.length ? [`In Document Info but not in the typed lines, so left out: ${res.dropped.join(", ")}`] : [])];
    showNote(migrationNote(res), { details,
      buttons: [{ label: "Undo", run: () => { undo(app.view.state, app.view.dispatch); app.view.focus(); } }] });
    return true;
  }
  if (how === "open") return false;
  const at = blockPlace(doc);
  app.view.dispatch(app.view.state.tr.insert(at, N.author_block.create()).setMeta(suggestChangesKey, { skip: true }).scrollIntoView());
  return true;
}

// The block back straight under the title, above the abstract, where every template prints the
// authors (pandoc_io.authors_first does the same for the pages and exports): said, with Undo. True
// when it moved
export function placeBlock(app) {
  if (!blockMisplaced(app.view.state.doc)) return false;
  const tr = moveBlockUp(app.view.state.tr);
  app.view.dispatch(closeHistory(tr.setMeta(suggestChangesKey, { skip: true })));
  showNote("The authors were under the abstract: they’re back under the title, where they print.", { ms: 9000,
    buttons: [{ label: "Undo", run: () => { undo(app.view.state, app.view.dispatch); app.view.focus(); } }] });
  return true;
}

// The block taken out (a switch to a journal that prints the authors from Document Info itself)
export function removeBlock(app) {
  const b = findBlock(app.view.state.doc);
  if (!b) return false;
  app.view.dispatch(app.view.state.tr.delete(b.pos, b.pos + b.node.nodeSize).setMeta(suggestChangesKey, { skip: true }).scrollIntoView());
  return true;
}

// A co-author's details (rows from their Word copy's table, or their prose copy's Document Info) into
// Document Info where it has none; the note to show, or "" (nothing new)
export function takeRows(app, rows, whose) {
  const res = takeCoauthorRows(rows, app.meta);
  if (res.info) commitInfo(app, { ...app.meta, ...res.info });
  return takenNote(res, whose);
}

export { fullName };
