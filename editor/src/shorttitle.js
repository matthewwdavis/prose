// Document Info's Short title: the words after the authors in a template's running head ("Dawes et
// al. Short title", journals.py running_head), and the running title a journal asks for (Check, the
// submission form). Documents from before it have only the whole running head (Document Info's
// "Whole running head"), which stands in for it.

import { countTitleText } from "./wordcount.js";
import { partsText, titleParts } from "./titlecount.js";

// The running title a journal's limit is checked against: {text, field ("short-title" | "running-head" | null)}
export function runningTitle(meta = {}) {
  const st = String(meta["short-title"] || "").trim();
  if (st) return { text: st, field: "short-title" };
  const rh = String(meta["running-head"] || "").trim();
  if (rh) return { text: rh, field: "running-head" };
  return { text: "", field: null };
}

// The Short title's words and characters as Document Info shows them, counted as the title is
// (wordcount.js countTitleText): [{text, over}] for "6 words" and "37 of 50 characters" (limit: the
// journal's running-title characters), none for an empty one with no limit
export function shortParts(text, limit = 0) {
  const n = countTitleText(text);
  if (!n.chars && !limit) return [];
  return titleParts(n, { chars: limit ? { value: limit, from: "journal" } : null });
}
export const shortCount = (text, limit = 0) => partsText(shortParts(text, limit));

// Its characters, against a running-title limit (Check, the journal-switch notes)
export const shortLength = (text) => countTitleText(text).chars;

// Whether the running head printed at the top of the pages is made from the title's first words
// (a template with one, no Short title and no whole running head): Check suggests a Short title
export function headFromTitle(journal, meta = {}) {
  return !!((journal || {}).look || {})["running-head"] && !runningTitle(meta).field;
}

// Whether a point on a typeset page (fractions of its height from the top) is on its running head:
// in the top margin of a template that prints one
export function onRunningHead(journal, fy) {
  const j = journal || {};
  if (!(j.look || {})["running-head"] || !j.page || !j.page.height_mm) return false;
  return fy >= 0 && fy < j.page.margin_mm.top / j.page.height_mm;
}
