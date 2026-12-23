// Whether people are writing together in this window just now (livesession.js), and what waits meanwhile: the
// one place that says it. Nothing here starts a session: app.live is empty unless livesession.js, which only
// the tests and the self-test load so far, has put one there.
//
// What waits is what makes the whole document another one, or changes something that doesn't go to the other
// person yet. A command that waits says why (app.run, app.offNow; the ribbon's buttons grey out).

export const inSession = (app) => (app && app.live && !app.live.over ? app.live : null);

const WHOLE = "waits until you’ve stopped writing together: it would replace what the other person is writing";
const WHY = {
  restore: `Going back to another version ${WHOLE}`,
  combine: `Combining ${WHOLE}`,
  compare: "Comparing waits until you’ve stopped writing together",
  reopen: `Opening the file again ${WHOLE}`,
  whole: `This ${WHOLE}`,
  figures: "Figures and data files can’t be added or replaced while you write together: the picture doesn’t reach the other person yet",
  references: "New references can’t be added while you write together: cite one that’s already in the document, or add it when you’ve stopped",
  checking: "Checking the references waits until you’ve stopped writing together: what it puts right and marks verified is for one person to do",
  supplement: "The Supplementary Information stays where it is while you write together",
  files: "What’s linked to a file on one computer can’t be added while you write together",
  // (whoever started writing together does these: it's their file)
  settings: "Only the person who started writing together can change the journal, the styles and the document’s other settings",
  details: "Only the person who started writing together can change Document Info and the CRediT roles",
};
const STARTERS = new Set(["settings", "details"]);

// The commands (app.run's names), each with which of those it is
const COMMANDS = {
  restore: ["recover", "restoreBackup", "history"],
  combine: ["combine", "combineCopy", "googleFetch", "annotatedPdf"],
  compare: ["compare", "sideBySide"],
  whole: ["importWord", "linkPaperpile"],
  figures: ["insertPicture", "pictureReplace", "replaceFigureFile", "linkMosaic", "relabelFigures", "insertDataFile", "picturePage"],
  checking: ["checkReferences"],
  references: ["addByDoi", "publishedVersions", "archiveFolder", "sharedLibrary", "syncLibraries"],
  supplement: ["insertSupplement", "removeSupplement", "supplementOwnFile", "supplementBringIn"],
  files: ["insertLinkedTable", "insertLinkedValue", "insertPaperChapter", "tableUnlink", "linkedUpdateNow", "toggleLineCopy", "responseToReviewers", "coverLetter", "lineRefToResponse", "quoteInResponse"],
  settings: ["journal", "findJournal", "wholeFont", "journalFont", "toggleSubmission", "toggleNumbering", "toggleJustify", "toggleHyphenate", "abbreviationsList", "definedTerms", "insertTerm", "moveItems", "figureFit", "submissionForm", "keepPhrases", "spellingExchanges"],
  details: ["docInfo", "statements", "writeStatements", "insertCredit", "reviewers", "letterReviewers", "yourDetails"],
};
const kindOf = new Map(Object.entries(COMMANDS).flatMap(([kind, names]) => names.map((n) => [n, kind])));
const kindOfCommand = (name) => kindOf.get(name) || (/^docTheme_/.test(name) ? "settings" : /^version:(show:|new$|manage$)/.test(name) ? "settings" : null);

// Why something (a kind above) waits here, or null when it doesn't
export function waits(app, kind) {
  const live = inSession(app);
  return !live || !WHY[kind] || (STARTERS.has(kind) && live.starter) ? null : WHY[kind];
}
export const commandWaits = (app, name) => waits(app, kindOfCommand(name));
export const KINDS_THAT_WAIT = Object.keys(WHY);
export const COMMANDS_THAT_WAIT = [...kindOf.keys()];

// What this window's prose does by itself from files on this computer (figures exported again, linked tables
// and numbers, chapters, alt texts, a letter's fields): the starter's does it for both
export const doesByItself = (app) => { const live = inSession(app); return !live || live.starter; };
