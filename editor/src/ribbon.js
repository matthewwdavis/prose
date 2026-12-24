// The ribbon: Word's tabs (Home, Insert, Layout, References, Review, View) with their groups, and
// tabs for objects (Picture, Table, Equation) that appear while one is selected. The tabs are
// described by the app (app.js); this draws them, keeps their state current, and follows the
// selection (ribbonctx.js: which tab suits it, and back to yours after).
import { openPalette } from "./colors.js";
import { nextTab, blankTab } from "./ribbonctx.js";
import { drawChip } from "./stylegallery.js";
import { fitRows, onFitLeast } from "../../prose/_labapp/web/fittext.js";   // (a tab's words smaller before its groups give way: labapp's, shared with mosaic)

// (the arrow beside a split button: a chevron, which a "▾" at this size isn't, reading as a dot)
const CHEVRON = '<svg viewBox="0 0 8 5" width="8" height="5" aria-hidden="true"><path d="M.9.9L4 4.1 7.1.9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// What a button's callout says (labapp's web/tips.js): its name, its shortcut, what it does
const tip = (el, name, keys = "", desc = "") => {
  el.dataset.tipName = name || "";
  el.dataset.tipKeys = keys || "";
  el.dataset.tipDesc = desc && desc !== name ? desc : "";
};

// A stroke icon on the 24-unit grid: lines 1.7 wide with round ends and corners (Home ▸ File's)
const strokeIcon = (d) => `<svg viewBox="0 0 24 24"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
// Home ▸ File: Save, a disk (mosaic's drawing, as it is); Save As, the disk with a pencil; Save
// Checkpoint, the disk with a bookmark (History's). The two are cut back at the lower right for theirs
export const SAVE_PATHS = {
  save: "M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6",
  saveAs: "M12 20H5V4h11l3 3v4M8 4v5h7V4M8 20v-6h4v6M14 21.5l.7-2.8 5.6-5.6 2.1 2.1-5.6 5.6z",
  checkpoint: "M12 20H5V4h11l3 3v4M8 4v5h7V4M8 20v-6h4v6M15 13h6v9l-3-2.2-3 2.2z",
};

export const ICONS = {
  save: strokeIcon(SAVE_PATHS.save), saveAs: strokeIcon(SAVE_PATHS.saveAs), checkpoint: strokeIcon(SAVE_PATHS.checkpoint),
  check: '<svg viewBox="0 0 24 24"><rect x="5" y="4.5" width="14" height="16.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M9 3.5h6v3H9z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8.5 13.2l2.5 2.5 4.6-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  package: '<svg viewBox="0 0 24 24"><path d="M4 7.5l8-4 8 4v9l-8 4-8-4z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M4 7.5l8 4 8-4M12 11.5v9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  // (Leave Out: leaveout.js)
  leaveOut: '<span style="font-size:13.5px;font-weight:600;font-family:var(--ui)">%</span>',
  bold: '<b>B</b>', italic: '<i style="font-family:Georgia,serif">I</i>', underline: '<u>U</u>', strike: '<s>S</s>',
  // (in a span: in the button's flex box the 2 wouldn't be raised or lowered)
  superscript: '<span>x<sup>2</sup></span>', subscript: '<span>x<sub>2</sub></span>',
  grammarLive: '<svg viewBox="0 0 24 24"><path d="M4 8h16M4 12h11" stroke="currentColor" stroke-width="1.5"/><path d="M4 17c1.5-1.6 3-1.6 4.5 0s3 1.6 4.5 0 3-1.6 4.5 0" fill="none" stroke="#2563eb" stroke-width="1.5"/></svg>',
  grammarDeep: '<svg viewBox="0 0 24 24"><path d="M4 6h11M4 10h8M4 14h6" stroke="currentColor" stroke-width="1.5"/><circle cx="16" cy="15" r="4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M19 18l3 3" stroke="currentColor" stroke-width="1.7"/></svg>',
  grammarPane: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M14 4v16M16.5 8h3M16.5 11h3M16.5 14h3" stroke="currentColor" stroke-width="1.3"/></svg>',
  prevIssue: '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  nextIssue: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  rules: '<svg viewBox="0 0 24 24"><path d="M8 7h12M8 12h12M8 17h12" stroke="currentColor" stroke-width="1.5"/><path d="M3.5 7l1 1 2-2M3.5 12l1 1 2-2" fill="none" stroke="#1d6b34" stroke-width="1.4"/><path d="M4 16l2 2M6 16l-2 2" stroke="#a12a1f" stroke-width="1.4"/></svg>',
  dictionary: '<svg viewBox="0 0 24 24"><path d="M6 4h11v16H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 8h6M8 11h6" stroke="currentColor" stroke-width="1.3"/></svg>',
  exchanges: '<span style="font-size:10.5px;font-weight:600;letter-spacing:-.2px">A→A-</span>',
  languagetool: '<span style="font-size:11px;font-weight:600">LT</span>',
  spelling: '<span style="font-size:12px;text-decoration:underline wavy #d33">abc</span>',
  completion: '<span style="font-size:12px">ab<span style="opacity:.42">c</span></span>',
  citeAY: '<span style="font-size:10.5px;letter-spacing:-.2px">(A, 2020)</span>',
  reflist: '<svg viewBox="0 0 24 24"><path d="M6 5h12M6 9h12M6 13h8M6 17h10" stroke="currentColor" stroke-width="1.5"/><path d="M3 5h.01M3 9h.01M3 13h.01M3 17h.01" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  refExport: '<svg viewBox="0 0 24 24"><path d="M4 6h11M4 10h11M4 14h6" stroke="currentColor" stroke-width="1.5"/><path d="M13 18h8M18 15l3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  printPreview: '<svg viewBox="0 0 24 24"><rect x="5" y="3" width="11" height="15" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="15.5" cy="15.5" r="3.6" style="fill: var(--surface)" stroke="currentColor" stroke-width="1.4"/><path d="M18 18l3 3" stroke="currentColor" stroke-width="1.6"/></svg>',
  highlight: '<svg viewBox="0 0 24 24"><path d="M15 3.5l5.5 5.5-8 8H7v-5.5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M7 17l-3 3h5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  fontColor: '<span style="font-family:Georgia,serif;font-weight:600">A</span>', clear: '<span style="text-decoration:line-through">A</span>⌫',
  bullets: '<svg viewBox="0 0 20 20"><circle cx="4" cy="5" r="1.6"/><circle cx="4" cy="10" r="1.6"/><circle cx="4" cy="15" r="1.6"/><path d="M8 5h9M8 10h9M8 15h9" stroke="currentColor" stroke-width="1.6"/></svg>',
  numbers: '<svg viewBox="0 0 20 20"><text x="1" y="7" font-size="6">1</text><text x="1" y="12.5" font-size="6">2</text><text x="1" y="18" font-size="6">3</text><path d="M8 5h9M8 10h9M8 15h9" stroke="currentColor" stroke-width="1.6"/></svg>',
  headnum: '<svg viewBox="0 0 24 24"><text x="1" y="9.5" font-size="8" font-weight="700" fill="currentColor">1</text><path d="M8 6.5h14" stroke="currentColor" stroke-width="2.2"/><text x="3" y="20" font-size="7" fill="currentColor">1.1</text><path d="M14 17.5h8" stroke="currentColor" stroke-width="1.5"/></svg>',
  // (the To-do List: a comment with a box to tick; Mark Entry: words with a tag, for the index)
  todo: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="8" y="7.5" width="6" height="6" rx="1" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M9.4 10.4l1.4 1.4 3.6-3.8" fill="none" stroke="#1d6b34" stroke-width="1.5"/></svg>',
  indexEntry: '<svg viewBox="0 0 24 24"><path d="M3 18h9" stroke="currentColor" stroke-width="1.5" stroke-dasharray="1.5 1.5"/><path d="M4 15l3-9 3 9M5 12h4" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M14 5h6v8l-3-2-3 2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  toc: '<svg viewBox="0 0 24 24"><path d="M3 5h12M3 10h9M6 15h9M6 20h7" stroke="currentColor" stroke-width="1.6"/><path d="M17 5h4M14 10h7M17 15h4M15 20h6" stroke="currentColor" stroke-width="1.4" stroke-dasharray="1 2"/></svg>',
  wordcount: '<svg viewBox="0 0 24 24"><text x="12" y="10" text-anchor="middle" font-size="8" font-weight="700" fill="currentColor">ABC</text><text x="12" y="20.5" text-anchor="middle" font-size="8" fill="currentColor">123</text></svg>',
  compare: '<svg viewBox="0 0 24 24"><rect x="2.5" y="3.5" width="8" height="17" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="13.5" y="3.5" width="8" height="17" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M4.5 8h4M4.5 11h4M15.5 8h4M15.5 11h4" stroke="currentColor" stroke-width="1.2"/><path d="M4.5 14h4" stroke="#c8352c" stroke-width="1.6"/><path d="M15.5 14h4" stroke="#1f6fd1" stroke-width="1.6"/></svg>',
  // (two pages next to each other, a removed line lit on the left one and an added line on the right)
  sideBySide: '<svg viewBox="0 0 24 24"><rect x="2.5" y="3.5" width="8.5" height="17" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="13" y="3.5" width="8.5" height="17" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="4" y="9.6" width="5.5" height="2.8" fill="#c8352c" opacity=".3"/><rect x="14.5" y="13.6" width="5.5" height="2.8" fill="#1f6fd1" opacity=".3"/><path d="M4.5 8h4.5M4.5 11h4.5M4.5 17h4.5M15 8h4.5M15 15h4.5M15 17h4.5" stroke="currentColor" stroke-width="1.2"/></svg>',
  // (a page with a second, smaller one behind it: the supplement; a sheet with a grid: a data file)
  combine: '<svg viewBox="0 0 24 24"><path d="M4 4h6v7H4zM14 4h6v7h-6z" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M7 11v3l5 3 5-3v-3" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 17h8v4H8z" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
  supplement: '<svg viewBox="0 0 24 24"><path d="M8 3h9l4 4v13H8z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M5 6v15h11" fill="none" stroke="currentColor" stroke-width="1.4"/><text x="14.5" y="16" font-size="7" font-family="Helvetica, Arial" text-anchor="middle" fill="currentColor">S1</text></svg>',
  page: '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z" style="fill: #fff" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8.5 10h7M8.5 13h7M8.5 16h5" stroke="#555" stroke-width="1.1"/></svg>',
  codeBox: '<svg viewBox="0 0 24 24"><rect x="3" y="4.5" width="18" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M7.5 10l2.5 2-2.5 2M12 14.5h4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pdfNotes: '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8.5 14.5c1.2-1.6 2-1.6 2.6 0s1.4 1.6 2.6-.2 1.8-1.4 2.6.3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M8.5 10h4" stroke="currentColor" stroke-width="1.2"/><text x="8.6" y="20" font-size="4.6" font-weight="700" font-family="-apple-system, Helvetica, Arial, sans-serif" fill="currentColor">PDF</text></svg>',
  reviewers: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8.5" r="3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M15 10.5l1.8 1.8 3.7-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  doi: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><text x="12" y="14.6" font-size="6.6" font-weight="700" font-family="-apple-system, Helvetica, Arial, sans-serif" text-anchor="middle" fill="currentColor">DOI</text></svg>',
  refcheck: '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M6 3v18h6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8.5 9h6M8.5 12h6M8.5 15h3" stroke="currentColor" stroke-width="1.1"/><path d="M14 18.2l2.2 2.3 4.3-4.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chapter: '<svg viewBox="0 0 24 24"><path d="M5 4h8.5L17 7.5V14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M5 4v16h7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M7.5 9h6M7.5 12h6M7.5 15h3.5" stroke="currentColor" stroke-width="1.1"/><path d="M15.5 19.5a2.4 2.4 0 0 1 0-3.4l1.4-1.4a2.4 2.4 0 0 1 3.4 3.4l-.7.7M18.5 18.5a2.4 2.4 0 0 1 0 3.4l-1.4 1.4a2.4 2.4 0 0 1-3.4-3.4l.7-.7" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  linkedTable: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="14" height="11" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3 8h14M3 11.5h14M8 4v11" stroke="currentColor" stroke-width="1.1"/><path d="M15.5 17.5a2.4 2.4 0 0 1 0-3.4l1.4-1.4a2.4 2.4 0 0 1 3.4 3.4l-.7.7M18.5 16.5a2.4 2.4 0 0 1 0 3.4l-1.4 1.4a2.4 2.4 0 0 1-3.4-3.4l.7-.7" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  linkedValue: '<svg viewBox="0 0 24 24"><rect x="2.5" y="6" width="13" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><text x="9" y="12.6" font-size="6.5" font-family="-apple-system, Helvetica, Arial, sans-serif" text-anchor="middle" fill="currentColor">48</text><path d="M15.5 18.5a2.4 2.4 0 0 1 0-3.4l1.4-1.4a2.4 2.4 0 0 1 3.4 3.4l-.7.7M18.5 17.5a2.4 2.4 0 0 1 0 3.4l-1.4 1.4a2.4 2.4 0 0 1-3.4-3.4l.7-.7" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  tableNote: '<svg viewBox="0 0 24 24"><rect x="3" y="3.5" width="18" height="10" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3 7h18M10 3.5v10" stroke="currentColor" stroke-width="1.1"/><text x="14" y="12" font-size="5.5" font-style="italic" font-family="Georgia, serif" fill="currentColor">a</text><text x="3" y="20" font-size="5.5" font-style="italic" font-family="Georgia, serif" fill="currentColor">a</text><path d="M7 18.6h13M3 22h17" stroke="currentColor" stroke-width="1.1"/></svg>',
  linkedUpdate: '<svg viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2.05-4.95" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M17.5 3.5v4h-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  unlink: '<svg viewBox="0 0 24 24"><path d="M9.5 14.5l-1.8 1.8a2.8 2.8 0 0 1-4-4l1.8-1.8M14.5 9.5l1.8-1.8a2.8 2.8 0 0 1 4 4l-1.8 1.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M8 4.5v2.5M4.5 8H7M16 19.5V17M19.5 16H17" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  dataFile: '<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8.5 11h8M8.5 14h8M8.5 17h8M12.5 11v6" stroke="currentColor" stroke-width="1.1"/></svg>',
  abbr: '<svg viewBox="0 0 24 24"><text x="12" y="11" font-size="8" font-weight="700" font-family="Helvetica, Arial" text-anchor="middle" fill="currentColor">SNP</text><path d="M4 15h16M4 18.5h11" stroke="currentColor" stroke-width="1.3"/></svg>',
  lines: '<svg viewBox="0 0 24 24"><text x="5" y="8.5" font-size="5.5" font-family="Helvetica, Arial" text-anchor="middle" fill="currentColor">12</text><text x="5" y="14.5" font-size="5.5" font-family="Helvetica, Arial" text-anchor="middle" fill="currentColor">13</text><text x="5" y="20.5" font-size="5.5" font-family="Helvetica, Arial" text-anchor="middle" fill="currentColor">14</text><path d="M10 7h11M10 13h11M10 19h8" stroke="currentColor" stroke-width="1.4"/></svg>',
  quote: '<svg viewBox="0 0 24 24"><path d="M5 9c0-2 1.5-3 3-3M5 9v4h4V9H5zM13 9c0-2 1.5-3 3-3M13 9v4h4V9h-4z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M5 17h14" stroke="currentColor" stroke-width="1.3"/></svg>',
  response: '<svg viewBox="0 0 24 24"><path d="M3 4h12v8H8l-3 3v-3H3z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M21 10H11v7h6l3 3v-3h1z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  alignLeft: '<svg viewBox="0 0 24 24"><path d="M3 5h18" stroke="currentColor" stroke-width="1.6"/><path d="M3 9.5h12" stroke="currentColor" stroke-width="1.6"/><path d="M3 14h18" stroke="currentColor" stroke-width="1.6"/><path d="M3 18.5h11" stroke="currentColor" stroke-width="1.6"/></svg>',
  alignCenter: '<svg viewBox="0 0 24 24"><path d="M3 5h18" stroke="currentColor" stroke-width="1.6"/><path d="M6 9.5h12" stroke="currentColor" stroke-width="1.6"/><path d="M3 14h18" stroke="currentColor" stroke-width="1.6"/><path d="M6.5 18.5h11" stroke="currentColor" stroke-width="1.6"/></svg>',
  alignRight: '<svg viewBox="0 0 24 24"><path d="M3 5h18" stroke="currentColor" stroke-width="1.6"/><path d="M9 9.5h12" stroke="currentColor" stroke-width="1.6"/><path d="M3 14h18" stroke="currentColor" stroke-width="1.6"/><path d="M10 18.5h11" stroke="currentColor" stroke-width="1.6"/></svg>',
  alignJustify: '<svg viewBox="0 0 24 24"><path d="M3 5h18" stroke="currentColor" stroke-width="1.6"/><path d="M3 9.5h18" stroke="currentColor" stroke-width="1.6"/><path d="M3 14h18" stroke="currentColor" stroke-width="1.6"/><path d="M3 18.5h18" stroke="currentColor" stroke-width="1.6"/></svg>',
  // (lines of text, the first ending in a hyphen: Layout ▸ Hyphenate)
  hyphenate: '<svg viewBox="0 0 24 24"><path d="M3 5h12" stroke="currentColor" stroke-width="1.6"/><path d="M17.6 5h3.4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M3 9.5h18" stroke="currentColor" stroke-width="1.6"/><path d="M3 14h18" stroke="currentColor" stroke-width="1.6"/><path d="M3 18.5h11" stroke="currentColor" stroke-width="1.6"/></svg>',
  thesaurus: '<svg viewBox="0 0 24 24"><path d="M5 3.5h11a2 2 0 0 1 2 2v15H7a2 2 0 0 1-2-2z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5 18.5a2 2 0 0 1 2-2h11" fill="none" stroke="currentColor" stroke-width="1.4"/><text x="11.5" y="12.5" text-anchor="middle" font-size="7" font-weight="700" fill="currentColor">A=B</text></svg>',
  outdent: '<svg viewBox="0 0 20 20"><path d="M8 5h9M8 10h9M8 15h9M5 7l-3 3 3 3" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>',
  indent: '<svg viewBox="0 0 20 20"><path d="M8 5h9M8 10h9M8 15h9M2 7l3 3-3 3" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>',
  symbol: '<svg viewBox="0 0 24 24"><text x="12" y="18" text-anchor="middle" font-size="17" font-family="Times New Roman, serif" fill="currentColor">Ω</text></svg>',
  brush: '<svg viewBox="0 0 24 24"><path d="M14.5 3.5l6 6-7.5 7.5-6-6z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M7 11l-3.2 3.2c-1 1-.6 2.4.4 3.4l3.2 3.2c1 1 2.4 1.4 3.4.4L14 18" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  crop: '<svg viewBox="0 0 24 24"><path d="M7 2.5V17h14.5M2.5 7H17v14.5" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
  picture: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5 17l5-6 4 4 2-2 3 4z"/><circle cx="16" cy="9" r="1.6"/></svg>',
  table: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3 10h18M3 14.5h18M9 5v14M15 5v14" stroke="currentColor" stroke-width="1.2"/></svg>',
  equation: '<span style="font-family:Georgia,serif;font-style:italic;font-size:17px">π</span>',
  equationBlock: '<span style="font-family:Georgia,serif;font-size:15px">∑</span>',
  footnote: '<span style="font-size:13px">ab<sup>1</sup></span>',
  pagebreak: '<svg viewBox="0 0 24 24"><path d="M5 3v6h14V3M5 21v-6h14v6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3 12h18" stroke="currentColor" stroke-dasharray="2 2"/></svg>',
  landscape: '<svg viewBox="0 0 24 24"><rect x="2.5" y="6" width="19" height="12" rx="1" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  link: '🔗', citation: '<span style="font-size:14px">[1]</span>', xref: '<span style="font-size:12px">Fig.</span>',
  abstract: '<span style="font-size:12px">Abs</span>', info: 'ⓘ',
  track: '<svg viewBox="0 0 24 24"><path d="M4 18l4-1 10-10-3-3L5 14z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3 21h18" stroke="currentColor" stroke-width="1.5"/></svg>',
  accept: '✓', reject: '✕', acceptAll: '✓✓', rejectAll: '✕✕', prev: '↑', next: '↓',
  comment: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  // (View ▸ AI Agents, only while Settings ▸ AI agents is on: agentspane.js)
  agents: '<svg viewBox="0 0 24 24"><path d="M3.5 6h11v9H8l-4.5 3.5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M18 3.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9zM18 12l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z" fill="currentColor"/></svg>',
  // (the AI Agents tab's: a new conversation, Stop, its settings)
  agentNew: '<svg viewBox="0 0 24 24"><path d="M3.5 6h10v8.5H8l-4.5 3.5z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M18 4.5v7M14.5 8h7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  agentStop: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="8.6" y="8.6" width="6.8" height="6.8" rx="1.2" fill="currentColor"/></svg>',
  agentSettings: '<svg viewBox="0 0 24 24"><path d="M4 7.5h3M11.6 7.5H20M4 16.5h8.4M17 16.5h3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="9.3" cy="7.5" r="2.3" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="14.7" cy="16.5" r="2.3" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  beside: '<svg viewBox="0 0 24 24"><path d="M3 6h8M3 9.5h8M3 13h8M3 16.5h6" stroke="currentColor" stroke-width="1.4"/><rect x="14" y="3" width="7.5" height="10" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="14" y="15" width="7.5" height="6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="2 1.4"/></svg>',
  print: '<svg viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="8" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="6" y="13.5" width="12" height="8" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  pages: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="9" height="12" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="12" y="8" width="9" height="12" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  nav: '<svg viewBox="0 0 24 24"><path d="M4 5h6M4 10h9M7 14h8M7 18h6" stroke="currentColor" stroke-width="1.5"/></svg>',
  zoomIn: '＋', zoomOut: '－', zoomBox: '<svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M14.5 14.5l6 6" stroke="currentColor" stroke-width="1.8"/></svg>', zoom100: '<span style="font-size:11px;font-weight:600">1:1</span>',
  zoomWidth: '<svg viewBox="0 0 24 24"><rect x="6" y="3" width="12" height="18" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M2 12h20M4.5 9.5L2 12l2.5 2.5M19.5 9.5L22 12l-2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
  zoomPage: '<svg viewBox="0 0 24 24"><rect x="6" y="3" width="12" height="18" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M9 7h6M9 10h6M9 13h6M9 16h4" stroke="currentColor" stroke-width="1.1"/></svg>',
  journal: '<span style="font-size:12px">Nature</span>', submission: '<span style="font-size:12px">1 2 3</span>',
  sources: '⚙︎', pdf: 'PDF', word: 'W', latex: 'TeX',
  // The objects' tabs: Picture
  cropDrawing: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 2"/><rect x="5.5" y="7.5" width="13" height="9" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7.5 14.5l3-3 2 2 2.5-2.5 1.5 1.5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  wholePage: '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M14 3v4h4" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8.5 17l2.5-3 2 2 1.5-1.5 1.5 2.5" fill="none" stroke="currentColor" stroke-width="1.1"/></svg>',
  replacePicture: '<svg viewBox="0 0 24 24"><rect x="2.5" y="4" width="13" height="10" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M4.5 12l3-3.5 2.5 2.5 1.5-1.5 2 2.5" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M19.5 10.5a5 5 0 0 1-6.5 9" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M15.2 21.2l-2.4-1.6 1.6-2.4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  choosePage: '<svg viewBox="0 0 24 24"><path d="M8 5.5v-3h11.5v15H16" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="4.5" y="6" width="11.5" height="15.5" fill="none" stroke="currentColor" stroke-width="1.5"/><text x="10.25" y="17" text-anchor="middle" font-size="8.5" font-weight="700" fill="currentColor">2</text></svg>',
  altText: '<span style="font-size:11px;font-weight:600">Alt</span>',
  relabel: '<span style="font-size:10.5px;font-weight:600;letter-spacing:-.2px">a→A</span>',
  // Table
  // (a figure with its legend, and the way it moves)
  keepHere: '<svg viewBox="0 0 24 24"><rect x="5" y="8" width="14" height="9" rx="1" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M7 20h10" stroke="currentColor" stroke-width="1.2"/><path d="M12 2.5v5M9.5 3h5" fill="none" stroke="#1f6fd1" stroke-width="1.8"/><circle cx="12" cy="8" r="1.6" fill="#1f6fd1"/></svg>',
  moveUp: '<svg viewBox="0 0 24 24"><rect x="5" y="9" width="14" height="9" rx="1" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M7 21h10" stroke="currentColor" stroke-width="1.2"/><path d="M12 7V1.5M9 4.2l3-2.7 3 2.7" fill="none" stroke="#1f6fd1" stroke-width="1.8"/></svg>',
  moveDown: '<svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="9" rx="1" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M7 15h10" stroke="currentColor" stroke-width="1.2"/><path d="M12 17v5.5M9 19.8l3 2.7 3-2.7" fill="none" stroke="#1f6fd1" stroke-width="1.8"/></svg>',
  rowAbove: '<svg viewBox="0 0 24 24"><rect x="4" y="11" width="16" height="10" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4 16h16M9.3 11v10M14.7 11v10" stroke="currentColor" stroke-width="1"/><path d="M12 2.5v6M9 5.5h6" stroke="#1f6fd1" stroke-width="1.8"/></svg>',
  rowBelow: '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="10" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4 8h16M9.3 3v10M14.7 3v10" stroke="currentColor" stroke-width="1"/><path d="M12 15.5v6M9 18.5h6" stroke="#1f6fd1" stroke-width="1.8"/></svg>',
  colLeft: '<svg viewBox="0 0 24 24"><rect x="11" y="4" width="10" height="16" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M16 4v16M11 9.3h10M11 14.7h10" stroke="currentColor" stroke-width="1"/><path d="M2.5 12h6M5.5 9v6" stroke="#1f6fd1" stroke-width="1.8"/></svg>',
  colRight: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="10" height="16" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 4v16M3 9.3h10M3 14.7h10" stroke="currentColor" stroke-width="1"/><path d="M15.5 12h6M18.5 9v6" stroke="#1f6fd1" stroke-width="1.8"/></svg>',
  deleteRow: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="13" height="14" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="3" y="9.7" width="13" height="4.6" fill="currentColor" opacity=".22"/><path d="M3 9.7h13M3 14.3h13M9.5 5v14" stroke="currentColor" stroke-width="1"/><path d="M18 10l3.5 3.5M21.5 10L18 13.5" stroke="#c8352c" stroke-width="1.7"/></svg>',
  deleteColumn: '<svg viewBox="0 0 24 24"><rect x="5" y="8" width="14" height="13" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="9.7" y="8" width="4.6" height="13" fill="currentColor" opacity=".22"/><path d="M9.7 8v13M14.3 8v13M5 14.5h14" stroke="currentColor" stroke-width="1"/><path d="M10.2 1.8l3.6 3.6M13.8 1.8l-3.6 3.6" stroke="#c8352c" stroke-width="1.7"/></svg>',
  deleteTable: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="15" height="12" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M3 9h15M3 13h15M8 5v12M13 5v12" stroke="currentColor" stroke-width="1"/><path d="M15.5 14.5l6 6M21.5 14.5l-6 6" stroke="#c8352c" stroke-width="1.8"/></svg>',
  mergeCells: '<svg viewBox="0 0 24 24"><rect x="2.5" y="6" width="19" height="12" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5 12h4.5M7.5 9.5L10 12l-2.5 2.5M19 12h-4.5M16.5 9.5L14 12l2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
  splitCell: '<svg viewBox="0 0 24 24"><rect x="2.5" y="6" width="19" height="12" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M12 6v12" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 1.5"/><path d="M9.5 12H5M7 9.5L4.5 12 7 14.5M14.5 12H19M17 9.5l2.5 2.5-2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
  headerRow: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="3" y="5" width="18" height="4.7" fill="currentColor" opacity=".45"/><path d="M3 9.7h18M3 14.3h18M9 5v14M15 5v14" stroke="currentColor" stroke-width="1"/></svg>',
  // Equation
  editEquation: '<span style="font-family:Georgia,serif;font-style:italic;font-size:16px">f</span><span style="font-size:11px">✎</span>',
  inlineEq: '<span style="font-size:10px;letter-spacing:-.2px">ab <i style="font-family:Georgia,serif;font-size:14px">x</i> cd</span>',
  numberedEq: '<span><i style="font-family:Georgia,serif;font-size:14px">x</i><span style="font-size:10px">&nbsp;(1)</span></span>',
  fraction: '<svg viewBox="0 0 24 24"><rect x="8.5" y="2.5" width="7" height="7" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="1.6 1.2"/><path d="M5 12h14" stroke="currentColor" stroke-width="1.6"/><rect x="8.5" y="14.5" width="7" height="7" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="1.6 1.2"/></svg>',
  root: '<span style="font-family:Georgia,serif;font-size:15px">√<span style="text-decoration:overline">x</span></span>',
  sum: '<span style="font-family:Georgia,serif;font-size:17px">∑</span>',
  integral: '<span style="font-family:Georgia,serif;font-size:18px">∫</span>',
  brackets: '<span style="font-family:Georgia,serif;font-size:15px">(<i>x</i>)</span>',
  // References on a citation, Review in a comment, and the switch itself
  editCite: '<span style="font-size:12px">[1]</span><span style="font-size:10px">✎</span>',
  goToRef: '<span style="font-size:12px">[1]</span><span style="font-size:11px">→</span>',
  reply: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M15.5 13c0-2-1.4-3.2-3.5-3.2H9.2M11.3 7.6L9.1 9.8l2.2 2.2" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
  resolve: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8.5 10.5l2.3 2.3 4.7-4.7" fill="none" stroke="#1d6b34" stroke-width="1.6"/></svg>',
  deleteComment: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9.5 8l5 5M14.5 8l-5 5" stroke="#c8352c" stroke-width="1.6"/></svg>',
  // (two comments, one behind the other, crossed out: Delete Outdated)
  deleteOutdated: '<svg viewBox="0 0 24 24"><path d="M7 5.5V3h14v9.5h-2.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M3 7.5h13.5v9.5H8l-5 4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M7.5 10l4.6 4.6M12.1 10l-4.6 4.6" stroke="#c8352c" stroke-width="1.6"/></svg>',
  otherCursors: '<svg viewBox="0 0 24 24"><path d="M9 6v14M6.5 20h5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M9 3h9a1.5 1.5 0 0 1 1.5 1.5v3A1.5 1.5 0 0 1 18 9H9z" fill="currentColor"/></svg>',
  writeTogether: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H10l-4 3.5V16H4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8.5 8.2v4.6M15.5 8.2v4.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M10.8 10.5h2.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  breakMarks: '<svg viewBox="0 0 24 24"><path d="M4 5h16M4 8.5h10M4 15.5h16M4 19h12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M3 12h18" stroke="currentColor" stroke-width="1.8" stroke-dasharray="1.5 2.2"/></svg>',
  compactRibbon: '<svg viewBox="0 0 24 24"><rect x="2.5" y="5" width="19" height="14" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M5 9.2h2.5M9 9.2h5M5 14.8h2.5M9 14.8h7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  autoTabs: '<svg viewBox="0 0 24 24"><path d="M2.5 9V5.5h7V9M9.5 9V5.5h7V9" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M2.5 9h19v10h-19z" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M12 12.5l1.2 5 1.2-1.9 2.1 2 .9-.9-2-2.1 1.9-1.2z" fill="currentColor"/></svg>',
};

import { keyLabel } from "./keys.js";

export class Ribbon {
  // opts: compact(), whether the ribbon is compact (View ▸ Compact Ribbon); menu(items, x, y), a
  // menu at a place (the app's context menu); state(), the editor's state as it is now
  constructor(el, tabs, opts = {}) {
    this.el = el;
    this.tabs = tabs;
    this.opts = opts;
    this.current = tabs[0].id;
    this.own = this.current;   // the last ordinary tab you chose: where the ribbon goes back to (switching off)
    this.hand = false;         // the tab showing is one you opened yourself (it stays on a click in plain text)
    this.shown = [];           // the objects' tabs showing (ribbonctx.js)
    this.lastWant = null;      // the tab the selection last suited
    this.auto = true;          // switching to what's selected (View ▸ Switch Ribbon Tabs Automatically)
    this.buttons = [];
    this.render();
  }

  render() {
    // (a tab that has gone, AI Agents switched off say: back to the first)
    if (!this.tabs.some((t) => t.id === this.current)) this.current = this.tabs[0].id;
    if (!this.tabs.some((t) => t.id === this.own)) this.own = this.tabs[0].id;
    this.el.innerHTML = '<div class="ribbon-tabs"></div><div class="ribbon-body"></div>';
    this.drawTabs();
    this.select(this.current, "auto");
  }

  // What the buttons are greyed and ticked by: the state of the last refresh, or before the first one
  // the editor's as it is. (22 Dec 2026: until that first refresh, which waits for the first document,
  // a tab opened showed every button as if it could be used: AI Agents' Stop with no agent at work)
  stateNow() { return this.lastState || (this.opts.state ? this.opts.state() : null); }

  // The tab strip: the ordinary tabs, then the objects' tabs that are showing, in colour
  drawTabs() {
    const strip = this.el.querySelector(".ribbon-tabs");
    const tabs = this.tabs.filter((t) => !t.object || this.shown.includes(t.id));
    strip.innerHTML = tabs.map((t) => `<button class="ribbon-tab${t.object ? " contextual" : ""}${t.id === this.current ? " active" : ""}" data-tab="${t.id}"${t.title ? ` title="${esc(t.title)}"` : ""}>${esc(t.name)}</button>`).join("");
    for (const b of strip.querySelectorAll(".ribbon-tab")) b.onclick = () => this.select(b.dataset.tab);
    fitRows([strip]);
  }

  // A tab chosen by you ("click"; the app's own calls count as yours) or by the selection ("auto")
  select(id, how = "click") {
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab) return;
    if (how === "click") { if (!tab.object) this.own = id; this.hand = !tab.object; }
    this.current = id;
    for (const b of this.el.querySelectorAll(".ribbon-tab")) b.classList.toggle("active", b.dataset.tab === id);
    this.drawBody();
  }

  // The tab's groups, each at its own size, then made to fit the window (fit). Compact (the
  // default): each button its icon and name side by side, in two rows a group, filled a column at a
  // time, the group's name on hover; Full: big buttons, names under them, a dropdown beside its
  // button rather than above it (so no tab is taller than Home)
  drawBody() {
    const tab = this.tabs.find((t) => t.id === this.current);
    const body = this.el.querySelector(".ribbon-body");
    if (!tab || !body) return;
    body.innerHTML = "";
    const compact = !!(this.opts.compact && this.opts.compact());
    body.classList.toggle("compact", compact);
    this.ladder = compact ? ["medium", "bare"] : ["large", "medium", "bare"];
    this.drawn = tab.groups.map((g) => this.drawGroup(g, this.ladder[0], compact));
    for (const d of this.drawn) body.appendChild(d.el);
    this.buttons = this.drawn.flatMap((d) => d.buttons);
    const state = this.stateNow();
    if (state) this.refreshButtons(this.buttons, state);
    this.shownKey = this.visibleKey();
    this.fit();
    this.watchWidth();
  }

  // One group at a size: "large" (the full ribbon's big buttons), "medium" (the compact ribbon's,
  // icon and name side by side in two rows) or "bare" (the same, icons alone: the name in the
  // button's callout). Icon-only groups (Home's font and paragraph, the equation's symbols) are
  // drawn the one way.
  drawGroup(g, size, compact) {
    const kept = this.buttons;
    this.buttons = [];
    const group = document.createElement("div");
    group.className = "ribbon-group";
    if (compact) group.title = g.name;
    const items = document.createElement("div");
    if (g.small) {
      items.className = `ribbon-items small ${g.rows ? "rows" : ""}`;
      for (const rowItems of g.rows || [g.items]) {
        const row = g.rows ? document.createElement("div") : items;
        if (g.rows) { row.className = "ribbon-row"; items.appendChild(row); }
        for (const it of rowItems) this.addItem(row, it, "small");
      }
    } else if (size !== "large") {
      items.className = "ribbon-items grid";
      if (!compact) group.classList.add("gave-way");   // (a full ribbon's group in the compact layout)
      for (const it of (g.rows ? g.rows.flat() : g.items).filter((x) => !x.compactHidden)) this.addItem(items, it, "medium", size === "bare");
    } else if (g.rows) {
      items.className = "ribbon-items unstacked";
      let col = null;
      for (const it of g.rows.flat().filter((x) => !x.compactOnly)) {
        if (it.type === "select") {
          if (!col) { col = document.createElement("div"); col.className = "ribbon-col"; items.appendChild(col); }
          this.addItem(col, it, "large");
        } else { col = null; this.addItem(items, it, "large"); }
      }
    } else {
      items.className = "ribbon-items";
      for (const it of g.items.filter((x) => !x.compactOnly)) this.addItem(items, it, "large");
    }
    group.appendChild(items);
    if (!compact) {
      const label = document.createElement("div");
      label.className = "ribbon-group-label";
      label.textContent = g.name;
      group.appendChild(label);
    }
    const buttons = this.buttons;
    this.buttons = kept;
    return { g, el: group, buttons, size };
  }

  // Too wide for the window: the tab's words get smaller together, by as little as fits it, down to
  // the least set in Settings ▸ Smallest pane text, three quarters of their size unless changed (labapp's fittext.js); then groups give way a step at a time, the last first (as the ribbon reads,
  // the first groups are the most used): the full ribbon's to the compact layout, then each to icons
  // alone, until the tab fits; past that the ribbon scrolls sideways. Any tab, any buttons added
  // later: nothing here knows which.
  fit() {
    const body = this.el.querySelector(".ribbon-body");
    if (!body || !this.drawn) return;
    this.fitWidth = body.clientWidth;
    if (!body.clientWidth) return;   // (not shown: fitted when it is)
    body.classList.remove("squeeze");
    this.keepLines(body);
    const { fits } = fitRows([body, this.el.querySelector(".ribbon-tabs")])[0];
    const over = () => !fits && body.scrollWidth > body.clientWidth;
    const compact = body.classList.contains("compact");
    for (let step = 1; step < this.ladder.length && over(); step++) {
      for (let i = this.drawn.length - 1; i >= 0 && over(); i--) {
        const d = this.drawn[i];
        if (d.g.small || d.el.hidden || this.ladder.indexOf(d.size) >= step) continue;
        const next = this.drawGroup(d.g, this.ladder[step], compact);
        d.el.replaceWith(next.el);
        this.drawn[i] = next;
        this.buttons = this.drawn.flatMap((x) => x.buttons);
        const state = this.stateNow();
        if (state) this.refreshButtons(next.buttons, state);
      }
    }
    body.classList.toggle("squeeze", over());
  }

  // The big buttons' names kept on the lines they have at their usual size, however small they're made:
  // letters don't get narrower exactly as they get smaller (Linux draws them on whole pixels; the
  // Mac's own font spaces small ones out), so a name near the width of its line went on to a second
  // one, or back, as the window narrowed. Read all at once, then written (a <br> where each
  // line ends: the name reads the same); each name once
  keepLines(body) {
    const names = [...body.querySelectorAll(".ribbon-btn.large .label:not(.lines)")].filter((l) => l.getClientRects().length && l.firstChild?.nodeType === 3);
    if (!names.length) return;
    body.style.removeProperty("--fit");   // (at their usual size: a button only shown now, in a tab already made smaller)
    const range = document.createRange();
    const breaks = names.map((l) => {
      const text = l.firstChild, at = [];
      let top = null;
      for (const m of text.data.matchAll(/[^\s-]+-*/g)) {   // (each word, or part of one: "Cross-", "reference")
        range.setStart(text, m.index);
        range.setEnd(text, m.index + 1);
        const box = range.getBoundingClientRect();
        if (top !== null && box.top > top + box.height / 2) at.push(m.index);
        if (top === null || box.top > top + box.height / 2) top = box.top;
      }
      return at;
    });
    names.forEach((l, i) => {
      const text = l.firstChild;
      l.classList.toggle("wrapped", breaks[i].length > 0);
      for (const k of breaks[i].reverse()) text.splitText(k).before(document.createElement("br"));
      l.classList.add("lines");
    });
  }

  // The window's width changed (a resize): drawn again at full size and fitted to it
  watchWidth() {
    if (this.widthWatched || typeof window === "undefined") return;
    this.widthWatched = true;
    window.addEventListener("resize", () => {
      const body = this.el.querySelector(".ribbon-body");
      if (body && body.clientWidth !== this.fitWidth) this.drawBody();
    });
    onFitLeast(() => this.drawBody());   // (Settings ▸ Smallest pane text)
  }

  // Which buttons show (a button only some documents have, Checkpoint with History on): when that
  // changes, the tab is fitted again
  visibleKey() { return this.buttons.map((b) => (b.el.hidden ? 0 : 1)).join(""); }

  // One item of a group, in a container: a dropdown, a colour button, the styles gallery, or a button
  // (size: "small", icon only; "medium", icon and name side by side; "large", the name under it). A
  // button with more (Accept: Accept All) has an arrow beside it for those, in the compact ribbon
  addItem(row, it, size, bare = false) {
    // A part the app keeps current itself (the AI Agents tab's picker and slider: agentspane.js): the
    // same element put back each time the tab is drawn; tall, it takes both rows of the compact ribbon
    if (it.type === "element") {
      const el = it.el();
      if (!el) return null;
      el.classList.add("ribbon-element");
      el.classList.toggle("tall", !!it.tall);
      row.appendChild(el);
      this.buttons.push({ el, element: it });
      return el;
    }
    if (it.type === "select") {
      const sel = document.createElement("select");
      sel.className = "ribbon-select";
      sel.title = (it.title || "") + (it.keys ? ` (${keyLabel(it.keys)})` : "");
      tip(sel, it.title || "", it.keys || "");
      sel.style.width = it.width ? it.width.replace(/^(\d{3})px$/, "calc($1 * var(--fit))") : "auto";   // (with the tab's words: fit; one under 100 px has no room to spare)
      sel.onchange = () => { const v = sel.value; it.change(v); };
      row.appendChild(sel);
      this.buttons.push({ el: sel, select: it, shown: it.shown });
      return sel;
    }
    // A colour button (the highlighter, font colour): a click gives its colour, shown in the bar
    // under it; the arrow beside it opens the palette (colors.js)
    if (it.type === "color") {
      const wrap = document.createElement("span");
      wrap.className = "ribbon-split";
      const main = document.createElement("button");
      main.className = "ribbon-btn small";
      main.title = it.title;
      main.setAttribute("aria-label", it.title);
      tip(main, it.title, it.keys || "");
      main.innerHTML = `<span class="icon">${ICONS[it.icon] || ""}<span class="color-bar"></span></span>`;
      main.onmousedown = (e) => e.preventDefault();
      main.onclick = () => it.run();
      const arrow = document.createElement("button");
      arrow.className = "ribbon-split-arrow";
      arrow.title = `${it.title}: choose a colour`;
      arrow.setAttribute("aria-label", `${it.title} colours`);
      arrow.innerHTML = CHEVRON;
      arrow.onmousedown = (e) => e.preventDefault();
      arrow.onclick = () => openPalette(arrow, it.palette, (v) => it.pick(v));
      wrap.append(main, arrow);
      row.appendChild(wrap);
      this.buttons.push({ el: main, color: it });
      return wrap;
    }
    if (it.type === "gallery") {
      const gal = document.createElement("div");
      gal.className = "style-gallery";
      for (const s of it.styles) {
        const b = document.createElement("button");
        b.className = `style-chip style-${s.id}`;
        b.textContent = s.name;
        b.title = s.keys ? `${s.name} (${keyLabel(s.keys)})` : s.name;
        tip(b, s.name, s.keys || "", "Paragraph style");
        b.onmousedown = (e) => e.preventDefault();
        b.onclick = () => it.run(s);
        b._style = s.id;
        gal.appendChild(b);
        this.buttons.push({ el: b, active: (st) => it.current(st) === s.id, look: it.look || null, styleId: s.id, name: s.name });
      }
      row.appendChild(gal);
      return gal;
    }
    const b = document.createElement("button");
    b.className = `ribbon-btn ${size}${bare ? " bare" : ""}`;
    if (bare) b.setAttribute("aria-label", it.label);   // (its name not shown: said, and in its callout)
    b.title = (it.title || it.label) + (it.keys ? ` (${keyLabel(it.keys)})` : "");
    tip(b, it.label, it.keys || "", it.title || "");
    if (it.id) b.dataset.id = it.id;
    const icon = it.glyph ? `<span class="glyph">${esc(it.glyph)}</span>` : ICONS[it.icon] || "";   // (a symbol button: its character)
    b.innerHTML = `<span class="icon">${icon}</span>${size === "small" || bare ? "" : `<span class="label">${esc(it.label)}</span>`}`;
    b.onmousedown = (e) => e.preventDefault();   // keep the editor's selection
    b.onclick = () => it.run();
    if (it.id === "painter") b.ondblclick = () => it.dblclick?.();
    let el = b;
    // (choices: a button that is one of several commands, the last chosen, with them all in its arrow's
    // menu, in the full ribbon too: Compare)
    if (it.choices && this.opts.menu) {
      el = document.createElement("span");
      el.className = `ribbon-split ribbon-more ${size}`;
      const arrow = document.createElement("button");
      arrow.className = "ribbon-split-arrow";
      arrow.title = it.choicesTitle;
      arrow.setAttribute("aria-label", it.choicesTitle);
      arrow.setAttribute("aria-haspopup", "menu");
      tip(arrow, it.choicesTitle);
      arrow.innerHTML = CHEVRON;
      arrow.onmousedown = (e) => e.preventDefault();
      arrow.onclick = () => { const r = b.getBoundingClientRect(); this.opts.menu(it.choices(), r.left, r.bottom); };
      el.append(b, arrow);
    } else if (size === "medium" && it.more && this.opts.menu) {
      el = document.createElement("span");
      el.className = "ribbon-split ribbon-more";
      const arrow = document.createElement("button");
      arrow.className = "ribbon-split-arrow";
      arrow.title = `${it.label}: ${it.more.map((m) => m.label).join(", ")}`;
      arrow.setAttribute("aria-label", `More: ${it.more.map((m) => m.label).join(", ")}`);
      arrow.innerHTML = CHEVRON;
      arrow.onmousedown = (e) => e.preventDefault();
      arrow.onclick = () => {
        const r = arrow.getBoundingClientRect();
        this.opts.menu([{ label: it.label, run: () => it.run() }, ...it.more.map((m) => ({ label: m.label, run: () => m.run() }))], r.left, r.bottom);
      };
      el.append(b, arrow);
    }
    row.appendChild(el);
    this.buttons.push({ el: b, wrap: el !== b ? el : null, active: it.active, enabled: it.enabled, shown: it.shown, item: it });
    if (it.shown) { b.hidden = !it.shown(this.stateNow()); if (el !== b) el.hidden = b.hidden; }
    return el;
  }

  // Following the selection: ctx from ribbonctx.selectionContext; moved: by your own click or keys
  follow(ctx, moved) {
    const next = nextTab(this.model(), ctx, moved);
    this.lastWant = next.lastWant;
    this.hand = next.hand;
    const strip = ctx.show.join(",") !== this.shown.join(",");
    this.shown = [...ctx.show];
    if (strip) this.drawTabs();
    if (next.current !== this.current) this.select(next.current, "auto");
  }

  model() { return { current: this.current, own: this.own, hand: this.hand, lastWant: this.lastWant, auto: this.auto }; }

  // A click on the empty page or round it: Home (ribbonctx.js blankTab)
  blank() {
    const next = blankTab(this.model());
    this.lastWant = next.lastWant;
    this.hand = next.hand;
    if (next.current !== this.current) this.select(next.current, "auto");
  }

  // A dropdown's choices ({value, label, group}) and its current value ("" when mixed)
  fillSelect(el, it, state) {
    const options = it.options(state);
    const key = JSON.stringify(options);
    if (el._key !== key) {
      el._key = key;
      el.innerHTML = "";
      const groups = new Map();
      for (const x of options) {
        const o = Array.isArray(x) ? { value: x[0], label: x[1] } : x;   // (a [value, label] pair too)
        const opt = document.createElement("option");
        opt.value = o.value;
        opt.textContent = o.label;
        if (o.disabled) opt.disabled = true;
        if (o.style) opt.style.cssText = o.style;
        if (o.group) {
          if (!groups.has(o.group)) {
            const g = document.createElement("optgroup");
            g.label = o.group;
            groups.set(o.group, g);
            el.appendChild(g);
          }
          groups.get(o.group).appendChild(opt);
        } else {
          el.appendChild(opt);
        }
      }
    }
    const value = String(it.value(state) ?? "");
    if (el.value !== value) el.value = value;
  }

  refresh(state) {
    this.lastState = state;
    this.refreshButtons(this.buttons, state);
    // (a button shown or hidden since: the tab fitted to the window again; drawn again only if a group
    // had given way, which may have its room back now; else fitted as it is, its buttons the same
    // elements, so one that comes or goes changes nothing else)
    const key = this.visibleKey();
    if (key !== this.shownKey) {
      this.shownKey = key;
      if (this.drawn && this.drawn.some((d) => d.size !== this.ladder[0] && !d.g.small)) this.drawBody();
      else { this.fit(); this.shownKey = this.visibleKey(); }
    }
  }

  refreshButtons(buttons, state) {
    let looks = null;   // (the styles gallery's, worked out once)
    for (const b of buttons) {
      if (b.element) continue;   // (it keeps itself current)
      if (b.select) {
        if (b.shown) b.el.hidden = !b.shown(state);
        if (document.activeElement !== b.el) this.fillSelect(b.el, b.select, state);
        // (a list that doesn't apply now: greyed, its tip saying why, e.g. the accent in a theme with its own)
        if (b.select.enabled) {
          const on = !!b.select.enabled(state);
          b.el.disabled = !on;
          const why = on ? b.select.title || "" : (typeof b.select.disabledTitle === "function" ? b.select.disabledTitle(state) : b.select.disabledTitle) || b.select.title || "";
          if (b.el.title !== why) { b.el.title = why; tip(b.el, why, ""); }
        }
        continue;
      }
      if (b.color) { b.el.querySelector(".color-bar").style.background = b.color.bar(); continue; }
      if (b.shown) { b.el.hidden = !b.shown(state); if (b.wrap) b.wrap.hidden = b.el.hidden; }   // (a button only some documents have: a response's)
      if (b.look) drawChip(b.el, b.name, (looks ??= b.look())?.[b.styleId]);   // (a style in the gallery: as the journal prints it)
      if (b.active) b.el.classList.toggle("on", !!b.active(state));
      const waits = b.item?.action && this.opts.waits?.(b.item.action);
      const tells = !waits && b.item?.action && this.opts.tells?.(b.item.action);   // (and Track Changes that it's one switch for both)
      if (waits || tells || b.waited) {   // (greyed while people write together, and saying why: insession.js)
        b.waited = !!(waits || tells);
        b.el.disabled = !!waits;
        const say = waits || tells || b.item.title || "";
        if (b.el.dataset.tipDesc !== say) { b.el.title = say; tip(b.el, b.item.label, b.item.keys || "", say); }
        if (waits) continue;
      }
      if (b.enabled) {
        const on = !!b.enabled(state);
        b.el.disabled = !on;
        // (greyed: its callout saying why, where the button says)
        if (b.item?.disabledTitle) {
          const say = on ? b.item.title : b.item.disabledTitle;
          if (b.el.dataset.tipDesc !== say) { b.el.title = say; tip(b.el, b.item.label, b.item.keys || "", say); }
        }
      }
    }
    // (a group whose buttons are all hidden goes too: a dissertation's, in a paper)
    for (const g of this.el.querySelectorAll(".ribbon-group")) {
      const bs = [...g.querySelectorAll("button, select, .ribbon-element")];
      g.hidden = bs.length > 0 && bs.every((x) => x.hidden);
    }
  }
}
