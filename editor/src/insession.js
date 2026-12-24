// Whether people are writing together in this window just now (livesession.js), and what waits meanwhile: the
// one place that says it. Nothing here starts a session: app.live is empty unless livesession.js has put one there
// (writetogether.js, behind Settings ▸ Write together).
//
// What waits is what makes the whole document another one, or changes something that doesn't go to the other
// person yet. A command that waits says why, in one sentence (livesays.js WAITS), wherever it is: the ribbon's buttons
// and the menus grey out with it, and the keys say it. The document's settings are whoever started's to change: the
// other person opens those dialogs to read (dialogs.js showOnly).

import { touches } from "./turns.js";
import { WAITS as WHY, READ_ONLY } from "./livesays.js";

export const inSession = (app) => (app && app.live && !app.live.over ? app.live : null);

// (whoever started writing together does these: it's their file)
const STARTERS = new Set(["settings", "details"]);
// (their dialogs, open to the other person to read)
const TO_READ = new Set(["docInfo", "statements", "wholeFont", "abbreviationsList", "moveItems", "figureFit", "submissionForm", "letterReviewers"]);

// The commands (app.run's names), each with which of those it is
const COMMANDS = {
  // (File ▸ History itself opens: looking at a version is fine, and its Restore says it waits, app.js historyLoad)
  restore: ["recover", "restoreBackup"],
  combine: ["combine", "combineCopy", "googleFetch", "annotatedPdf"],
  compare: ["compare", "sideBySide"],
  whole: ["importWord", "linkPaperpile"],
  figures: ["insertPicture", "pictureReplace", "replaceFigureFile", "linkMosaic", "relabelFigures", "insertDataFile", "picturePage"],
  checking: ["checkReferences"],
  moving: ["moveItemUp", "moveItemDown"],
  references: ["addByDoi", "publishedVersions", "archiveFolder", "sharedLibrary", "syncLibraries"],
  supplement: ["insertSupplement", "removeSupplement", "supplementOwnFile", "supplementBringIn"],
  files: ["insertLinkedTable", "insertLinkedValue", "insertPaperChapter", "tableUnlink", "linkedUpdateNow", "toggleLineCopy", "responseToReviewers", "coverLetter", "lineRefToResponse", "quoteInResponse"],
  settings: ["journal", "findJournal", "wholeFont", "journalFont", "toggleSubmission", "toggleNumbering", "toggleJustify", "toggleHyphenate", "abbreviationsList", "definedTerms", "insertTerm", "moveItems", "figureFit", "submissionForm"],
  details: ["docInfo", "statements", "writeStatements", "insertCredit", "letterReviewers"],
};
const kindOf = new Map(Object.entries(COMMANDS).flatMap(([kind, names]) => names.map((n) => [n, kind])));
const kindOfCommand = (name) => kindOf.get(name) || (/^docTheme_/.test(name) ? "settings" : /^version:(new$|manage$)/.test(name) ? "settings" : null);

// Why something (a kind above) waits here, or null when it doesn't
export function waits(app, kind) {
  const live = inSession(app);
  return !live || !WHY[kind] || (STARTERS.has(kind) && live.starter) ? null : WHY[kind];
}
export const commandWaits = (app, name) => (TO_READ.has(name) ? null : waits(app, kindOfCommand(name)));
/** Why a dialog opens only to read here, or null. */
export const commandReads = (app, name) => (TO_READ.has(name) && waits(app, kindOfCommand(name)) ? READ_ONLY : null);
export const KINDS_THAT_WAIT = Object.keys(WHY);
export const COMMANDS_THAT_WAIT = [...kindOf.keys()];

// Whether a change of your own puts a figure, a table or an equation somewhere else (by a key, by dragging it, to the
// supplement: the same one, by its id, in another place, or there twice with the first crossed out)
const OBJECTS = new Set(["figure", "table_figure", "math_display"]);
export function movesObject(tr) {
  if (!tr.docChanged || ![...OBJECTS].some((name) => touches(tr, tr.doc.type.schema.nodes[name]))) return false;
  const list = (doc) => {
    const at = new Map();
    doc.descendants((n, pos) => {
      if (!OBJECTS.has(n.type.name)) return !n.isTextblock;
      if (n.attrs.id) at.set(n.attrs.id, [...(at.get(n.attrs.id) || []), [pos, pos + n.nodeSize]]);
      return false;
    });
    return at;
  };
  const after = list(tr.doc), to = (pos) => [tr.mapping.map(pos, -1), tr.mapping.map(pos, 1)];
  for (const [id, was] of list(tr.before)) {
    // (one end where it was is enough: words taken out from the paragraph before it into its legend move nothing)
    const starts = new Set(was.flatMap(([start]) => to(start))), ends = new Set(was.flatMap(([, end]) => to(end)));
    if ((after.get(id) || []).some(([start, end]) => !starts.has(start) && !ends.has(end))) return true;
  }
  return false;
}

// Whether a change of your own makes a table one that isn't: a row put into one that's a cell short comes out with a
// row for its last cell (prosemirror-tables)
export function breaksTable(tr) {
  const { table } = tr.doc.type.schema.nodes;
  if (!tr.docChanged || !touches(tr, table)) return false;
  const broken = (doc) => {
    let is = false;
    doc.descendants((n) => {
      if (n.type === table) { try { n.check(); } catch { is = true; } }
      return !is && n.type !== table && !n.isTextblock;
    });
    return is;
  };
  return broken(tr.doc) && !broken(tr.before);
}

// What this window's prose does by itself from files on this computer (figures exported again, linked tables
// and numbers, chapters, alt texts, a letter's fields): the starter's does it for both
export const doesByItself = (app) => { const live = inSession(app); return !live || live.starter; };
