// What an export asks before it's made (app.exportAs): for every format, what to leave out of the
// figures (their pictures, their legends; both off each time, never remembered); for Word, whether the
// file is for Google Docs, which can't lay out Word's floating figures (exporting.word_for_google), and
// the author details for co-authors. Only what applies is asked, and nothing when nothing does.
import { openDialog } from "./dialogs.js";

// Which of the choices an export has: a document's figures (null: none to leave out), the author
// details (its number of authors), Google Docs already chosen (File ▸ Copy for Google Docs: a copy
// that comes back, so with its figures whole)
export function choicesFor(kind, { figures = false, authors = 0, google = false } = {}) {
  const word = kind === "docx";
  return { figures: !!figures && !google, google: word && !!figures && !google, details: word && authors > 0 };
}
export const anyChoice = (c) => c.figures || c.google || c.details;

const TITLES = { pdf: "Export as PDF", docx: "Export as Word", latex: "Export LaTeX for Journal" };

export function choicesHtml(kind, c, { authors = 0, blanks = 0, details = false } = {}) {
  const box = (cls, label, on = false) => `<label class="check"><input type="checkbox" class="${cls}"${on ? " checked" : ""}> ${label}</label>`;
  const out = [];
  if (c.figures) {
    out.push(box("ec-pictures", "Leave out figure pictures"), box("ec-legends", "Leave out figure legends"),
      `<p class="hint">For the main text’s, Extended Data and supplementary figures alike. References to them in the text stay, with their numbers. Without legends, each picture keeps its number.${
        kind === "docx" ? " A Word file with either left out is for reading or submitting: Review ▸ Combine would take what’s missing as deleted." : ""}</p>`);
  }
  if (c.google) {
    out.push(box("ec-google", "For Google Docs"),
      `<p class="hint">Google Docs can’t show figures that float at the top or bottom of a page, as prose’s Word files have them. Ticked, each figure is in the text instead, with its legend under it. Word opens it too.</p>`);
  }
  if (c.details) {
    out.push(box("ec-details", "Include the author details for co-authors to fill in", details),
      `<p class="hint">A small table after the authors: Author, ORCID, E-mail, blank where Document Info has none${blanks ? ` (${blanks} of ${authors} authors have a blank)` : ""}, headed as for co-authors to complete. When their copy comes back (File ▸ Import Word, Review ▸ Combine), what they filled in goes into Document Info; the table isn’t taken in as text.</p>`);
  }
  return out.join("");
}

// Asks: {leavePictures, leaveLegends, google, details}, or null when cancelled
export async function askChoices(kind, c, facts, title = null) {
  const body = document.createElement("div");
  body.className = "export-choices";
  body.innerHTML = choicesHtml(kind, c, facts);
  const on = (cls) => !!(body.querySelector(`.${cls}`) || {}).checked;
  const go = await openDialog({ title: title || TITLES[kind] || "Export", body, width: 520,
    buttons: [{ label: "Cancel", value: null }, { label: "Export…", value: true, primary: true }] });
  return go ? { leavePictures: on("ec-pictures"), leaveLegends: on("ec-legends"), google: on("ec-google"), details: on("ec-details") } : null;
}
