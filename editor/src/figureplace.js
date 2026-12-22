// Where a figure goes on the page (right-click ▸ Position on Page, the Picture tab, or a drag on the
// typeset pages: figuredrag.js): Automatic (it fills the page: the start for every figure), the top or
// bottom of a page, Here (exactly where it's typed); on two-column pages, for a figure no wider than
// a column, the left or right one; and a page by its number. prose/placing.py puts it there.
//
// Kept in the figure's own attributes: pin (Here: the Keep Here it always had, so earlier versions of
// prose know it), place ("top" | "bottom"), placeCol ("left" | "right"), placePage (a number). A page is
// kept as its number, as asked for: Top and Bottom alone already follow the figure's place in the text.
// Browser-free but for positionDialog(): the tests import it.

import { schema } from "./schema.js";
import { openDialog } from "./dialogs.js";
import { sectionsOf } from "./structure.js";

const N = schema.nodes;
const WHERES = ["top", "bottom"];
const COLS = ["left", "right"];

// A figure's place: {where: "auto" | "top" | "bottom" | "here", col: "" | "left" | "right", page: number | null}
export function placeOf(a) {
  const col = COLS.includes(a.placeCol) ? a.placeCol : "";
  if (a.pin) return { where: "here", col, page: null };
  const page = Number(a.placePage) > 0 ? Math.round(Number(a.placePage)) : null;
  if (WHERES.includes(a.place)) return { where: a.place, col, page };
  return page || col ? { where: "top", col, page } : { where: "auto", col: "", page: null };
}

// The attributes for a place changed ({where?, col?, page?}): Automatic clears the rest, Here has no
// page of its own, and a column or a page chosen for an automatic figure puts it at the top there
export function withPlace(a, change) {
  const p = { ...placeOf(a), ...change };
  if (change.where === "auto") { p.col = ""; p.page = null; }
  else if (change.where === "here") p.page = null;
  else if (p.where === "auto" && (p.col || p.page)) p.where = "top";
  else if (p.where === "here" && change.page) p.where = "top";
  return { ...a, pin: p.where === "here", place: WHERES.includes(p.where) ? p.where : "", placeCol: p.where === "auto" ? "" : p.col || "",
    placePage: p.where === "auto" || p.where === "here" ? null : p.page || null };
}

const SPOT = { top: "top", bottom: "bottom" };

// A place in words: "Page 4, top right", "Top of the page, left column", "Here", "Automatic"
export function placeText(p) {
  if (p.where === "auto") return "Automatic";
  if (p.where === "here") return p.col ? `Here, ${p.col} column` : "Here";
  if (p.page) return `Page ${p.page}, ${SPOT[p.where]}${p.col ? ` ${p.col}` : ""}`;
  return `${p.where === "top" ? "Top" : "Bottom"} of the page${p.col ? `, ${p.col} column` : ""}`;
}

// Why it isn't printed where asked (placing.py's note), or ""
export function noteText(rec) {
  const n = rec && rec.note;
  if (!n) return "";
  const spot = rec.where === "here" ? `on page ${rec.page}` : `at the ${rec.where} of page ${rec.page}`;
  const asked = rec.asked && rec.asked.page;
  switch (n.why) {
    case "reference": return `Not on page ${asked}: the text first mentions it on page ${n.page}, so it's ${spot}`;
    case "pages": return `Not on page ${asked}: its part of the document ends on page ${n.page}, so it's ${spot}`;
    case "part": return `Not on page ${asked || rec.page}: its part of the document starts on page ${n.page}, so it's ${spot}`;
    case "title": return `The top of page ${n.page} has a title, so it's ${spot}`;
    case "chapter": return `A chapter starts at the top of page ${n.page}, so it's ${spot}`;
    case "column": return `Its place in the text is in the other column, so it's ${spot}`;
    default: return `No room for it where you asked, so it's ${spot}`;
  }
}

// The two columns of a journal's pages (its look), or null: {width (mm), from, to (section kinds)}
export function columnsOf(journal) {
  const c = journal && journal.look && journal.look.columns;
  return c && Number(c.count) > 1 ? { width: Number(c.width_mm), from: c.from, to: c.to } : null;
}

export function shownWidth(a) {
  return Math.max(0, (a.width || 0) - (a.cropLeft || 0) - (a.cropRight || 0));
}

// Which part of two-column pages a place in the text is in, as prose.lua section 9 has it: "front" (across the
// page, above the columns), "body" (the columns) or "end" (one column again)
export function partAt(doc, pos, journal) {
  const cols = columnsOf(journal);
  const st = (journal && journal.structure) || {};
  const kinds = [...(st.front || []), ...(st.body || []), ...(st.back || [])].map((e) => (Array.isArray(e) ? e[0] : e.kind));
  const first = kinds.indexOf(cols.from) >= 0 ? kinds.indexOf(cols.from) : (st.front || []).length;
  const last = kinds.indexOf(cols.to) >= 0 ? kinds.indexOf(cols.to) : kinds.length - 1;
  const front = new Set(["abstract", "keywords", ...kinds.slice(0, first)]);
  const after = new Set(["figures", "tables", "supplementary", "references", "figure_legends", "extended_data"].filter((k) => !kinds.slice(0, last + 1).includes(k)));
  for (const k of kinds.slice(last + 1)) after.add(k);
  let part = "front";
  for (const s of sectionsOf(doc)) {
    if (s.pos > pos) break;
    if (part === "front" && !front.has(s.kind)) part = after.has(s.kind) ? "end" : "body";
    else if (part === "body" && after.has(s.kind)) part = "end";
  }
  return part;
}

// What can be chosen for the figure at pos, and why not: {off (a reason none can), columns (whether the
// left and right are its to choose), noColumns, noHere (reasons)}
export function placeLimits(doc, pos, journal) {
  const out = { off: "", columns: false, noColumns: "", noHere: "" };
  const node = doc.nodeAt(pos);
  if (!node || node.type !== N.figure) return { ...out, off: "Only a figure has a position of its own" };
  const $pos = doc.resolve(pos);
  for (let d = $pos.depth; d > 0; d--) {
    const t = $pos.node(d).type;
    if (t === N.landscape) return { ...out, off: "On a landscape page, a figure stays where it is" };
    if (t !== N.supplement && t !== N.paper_chapter) return { ...out, off: "Inside a list, a quote or a table, a figure stays where it is" };
    if (t === N.paper_chapter) return { ...out, off: "It's in a chapter from a paper: set it in the paper" };
  }
  const cols = $pos.depth ? null : columnsOf(journal);   // (the supplement is one column)
  if (!cols) return { ...out, noColumns: "The pages have one column" };
  const part = partAt(doc, pos, journal);
  if (part === "front") return { ...out, off: "Above the two columns, a figure stays where it is" };
  if (part === "end") return { ...out, noColumns: "This part of the document has one column" };
  if (shownWidth(node.attrs) > cols.width + 0.5) {
    return { ...out, noColumns: "It's wider than a column, so it goes across both", noHere: "It's wider than a column, so it goes at the top or bottom of a page, across both" };
  }
  return { ...out, columns: true };
}

// The choices, for the menus and the Picture tab: [{value (a change for withPlace), label, checked, disabled, title}]
export function whereChoices(a, limits) {
  const p = placeOf(a);
  const c = (where, label, title) => ({ change: { where }, label, title, checked: p.where === where, disabled: !!limits.off || (where === "here" && !!limits.noHere) });
  return [c("auto", "Automatic", "It stays where it's typed if it fits there, and else goes to the top or bottom of a page, so the text fills the page"),
    c("top", "Top of Page", "At the top of the page it's typed on, or of the page chosen"),
    c("bottom", "Bottom of Page", "At the bottom of the page it's typed on, or of the page chosen"),
    c("here", "Here", limits.noHere || "Exactly where it's typed in the text (Keep Here)")];
}
export function columnChoices(a, limits) {
  const p = placeOf(a);
  const c = (col, label) => ({ change: { col }, label, checked: p.where !== "auto" && p.col === col, disabled: !limits.columns });
  return [c("", "Either Column"), c("left", "Left Column"), c("right", "Right Column")];
}

// Right-click a figure ▸ Position on Page ▸ (set: the change to make; ask: the page to be typed)
export function placeMenuItems(a, limits, set, ask) {
  const item = (c) => ({ label: c.label, checked: c.checked, disabled: c.disabled, run: () => set(c.change) });
  const p = placeOf(a);
  const out = whereChoices(a, limits).map(item);
  if (limits.columns) out.push("-", ...columnChoices(a, limits).map(item));
  out.push("-", { label: p.page ? `Page ${p.page}…` : "On a Page…", checked: !!p.page, disabled: !!limits.off, run: ask });
  if (p.page) out.push({ label: "On Any Page", checked: false, run: () => set({ page: null }) });
  const why = limits.off || limits.noHere;
  if (why) out.push("-", { label: why, disabled: true });
  return out;
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// Position on Page…: the page by its number, top or bottom, and the column. Resolves with a change
// for withPlace, or null
export async function positionDialog(a, limits, { name = "Figure", pages = 0, now = null } = {}) {
  const p = placeOf(a);
  const body = document.createElement("div");
  body.className = "figure-position";
  const opt = (v, label, on) => `<option value="${v}"${on ? " selected" : ""}>${label}</option>`;
  const where = WHERES.includes(p.where) ? p.where : "top";
  body.innerHTML = `<p class="hint">${esc(name)} prints on this page${pages ? ` (there are ${pages} now)` : ""}. If the page can't have it, as when the text first mentions it later, it goes to the nearest page that can, and a note under it says so.</p>
    <p><label>Page <input type="number" name="page" min="1" step="1" style="width:5em" value="${p.page || now || 1}"></label>
    <label>Position <select name="where">${opt("top", "Top", where === "top")}${opt("bottom", "Bottom", where === "bottom")}</select></label>
    ${limits.columns ? `<label>Column <select name="col">${opt("", "Either", !p.col)}${opt("left", "Left", p.col === "left")}${opt("right", "Right", p.col === "right")}</select></label>` : ""}</p>`;
  const f = (n) => body.querySelector(`[name="${n}"]`);
  const ok = await openDialog({ title: "Position on Page", body, width: 460, onOpen: () => f("page").select(),
    validate: () => (Number(f("page").value) >= 1 ? null : "Type a page number, 1 or more."),
    buttons: [{ label: "Cancel", value: false }, { label: "OK", value: true, primary: true }] });
  if (!ok) return null;
  return { page: Math.round(Number(f("page").value)), where: f("where").value, ...(f("col") ? { col: f("col").value } : {}) };
}
