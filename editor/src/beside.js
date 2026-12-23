// Pages Beside (View ▸ Pages Beside, the default view): one clean column to type in on the left,
// the typeset pages large on the right, a divider between them to drag.
//
// - The typing column is the text with light dotted marks where printed pages start, no sheet drawn
//   round it, at a comfortable reading width: the journal's text width, narrower when the window
//   is, never under about 420 px. A figure wider than the column is shown smaller to fit it.
// - The pages can be hidden (the view Draft used to give: the clean column alone, the dotted marks
//   kept): drag the divider past the pages' least width to the window's edge, click the arrow on
//   the divider, or View ▸ Typeset Pages. The divider stays as a thin strip at the right edge; drag
//   it out, double-click it or click its arrow to show the pages at the width remembered.
//   Remembered in prefs.view.pagesHidden. A window too narrow even for the strip of small pages
//   hides them too, without remembering it (the arrow shows them anyway).
// - The pages pane takes a share of the window (45% to start), remembered in prefs.view.pagesFraction
//   and kept as a share when the window is resized. Drag the divider; double-click it for 45% again;
//   with it focused, ← and → (⇧ for bigger steps), Return for 45%.
// - The typing column (and the comments column beside it, when comments are shown: text | comments |
//   pages) keeps its room first: the pages pane gives way, down to about 240 px; in a window too
//   narrow even for that it becomes a strip of small pages (thumbnails), the divider rests, and the
//   text narrows (to 280 px at the least) rather than run off sideways.
// - The pane has its own zoom (panes.js Preview): pages fit its width to start; a pinch or ⌘-scroll
//   over the pages zooms them, not the text.
// - The two keep in step: the page holding the cursor (after a click or typing), or the page at the
//   top of the text (after scrolling the text), is marked in the pane and brought into view there,
//   gently. Once the pages are scrolled by hand, they're left where they are until the text is
//   typed in or clicked again.

import { fitVersionTags } from "./versions.js";
import { glassPanes, rowSpacing, splitterInset } from "../../prose/_labapp/web/panes.js";   // (the panes over the glass: labapp's, shared with mosaic)

export const BESIDE_DEFAULT = 0.45;     // the pages' share of the window to start, and on a double-click
export const MIN_TEXT_PX = 420;         // the typing column, at least
export const MIN_PANE_PX = 240;         // the pages pane, at least (in a wide enough window)
export const THUMB_PANE_PX = 160;       // the pages as a strip of small pages (a narrow window)
export const COMMENTS_PX = 236;         // the comments column beside the text (its cards and gap)
export const HOLDER_PAD_PX = 24;        // the room left of the typing column (and right of it without comments)
export const COLUMN_PAD_PX = 32;        // the typing column's own margins, each side
export const MAX_READ_PX = 760;         // the widest the typing column gets (its margins included)
export const KEY_STEP = 0.02;           // ← / → on the divider
export const KEY_STEP_BIG = 0.1;        // ⇧← / ⇧→
export const PANE_ZOOM_MIN = 0.3;       // the pages' own zoom, a share of fitting the pane's width
export const PANE_ZOOM_MAX = 4;
export const DIVIDER_PX = 9;            // the divider (with the pages shown)
export const COLLAPSE_PX = MIN_PANE_PX / 2;   // dragged narrower than this (past the least width): the pages hidden

const MM_PX = 96 / 25.4;

// A share of the window that makes sense; else the default
export function validFraction(f) {
  return typeof f === "number" && Number.isFinite(f) && f > 0.05 && f < 0.95;
}

// The room the typing side needs: the column, the room left of it, and the comments column (or a
// little room) right of it
export function textRoomPx(comments) {
  return MIN_TEXT_PX + HOLDER_PAD_PX + (comments ? COMMENTS_PX : HOLDER_PAD_PX);
}

// The pages pane's width for a share of the window. total: the window's width (the panes' row);
// fixed: what else is in the row besides the typing side and the pages (the Navigation pane, a tool
// pane, the divider); comments: shown beside the text. narrow: too little room for the pages at
// their least, so they're a strip of small pages.
export function paneWidth(fraction, total, fixed = 0, comments = false) {
  const f = validFraction(fraction) ? fraction : BESIDE_DEFAULT;
  const most = total - fixed - textRoomPx(comments);
  if (most < MIN_PANE_PX) return { width: THUMB_PANE_PX, narrow: true };
  return { width: Math.round(Math.min(most, Math.max(MIN_PANE_PX, f * total))), narrow: false };
}

// The share of the window a pane's width is (what's remembered)
export function fractionOf(width, total) {
  if (!(total > 0)) return BESIDE_DEFAULT;
  return Math.round(Math.min(0.94, Math.max(0.06, width / total)) * 10000) / 10000;
}

// Dragging the divider: the pages are on the right, so moving it left widens them
export function dragWidth(startWidth, startX, x) {
  return startWidth - (x - startX);
}

// While the divider is dragged, nothing in the text moves: the pages pane (its width) and the
// divider (its place) are all that change, the pane lying over the text's right edge when wider
// and a strip of blank page left of the divider when narrower. The text column, its comments and
// figures are laid out once, when the divider is let go. start: {x, w} where the drag began;
// room: {total, fixed, comments} as fit() measures them. The pane's width this frame.
export function dragFrame(start, x, room) {
  const w = dragWidth(start.w, start.x, x);
  return paneWidth(fractionOf(w, room.total), room.total, room.fixed, room.comments).width;
}

// While dragging: the pages' width this frame, or hidden (dragged past their least width, to the
// window's edge, as far as half of it). start.w is 0 when the drag began with the pages hidden:
// dragging it out shows them again.
export function dragState(start, x, room) {
  if (dragWidth(start.w, start.x, x) < COLLAPSE_PX) return { width: 0, hidden: true };
  return { width: dragFrame(start, x, room), hidden: false };
}

// What letting go of the divider does: nothing (a click, or back as it was), hide the pages (the
// width remembered unchanged), or remember the new width (showing the pages, if they were hidden)
export function dragRelease(startHidden, state, startWidth) {
  if (state.hidden) return startHidden ? { change: null } : { change: { pagesHidden: true } };
  if (!startHidden && state.width === startWidth) return { change: null };
  return { change: startHidden ? { pagesHidden: false } : {}, width: state.width };
}

// A window too narrow even for the strip of small pages beside the text at its narrowest (fixed:
// the rest of the row, the divider included): the pages are hidden while it stays so
export function tooNarrow(total, fixed = 0, comments = false) {
  return total - fixed - (NARROW_TEXT_PX + HOLDER_PAD_PX + (comments ? COMMENTS_PX : HOLDER_PAD_PX)) < THUMB_PANE_PX;
}

// Whether the pages are hidden now: chosen (or a view saved as Draft, which is now this), or a
// window too narrow for them unless they were asked for anyway
export function hiddenPref(view) {
  return !!(view && (view.pagesHidden || view.layout === "draft"));
}
export function pagesHiddenNow(view, narrowWindow = false, showAnyway = false) {
  return hiddenPref(view) || (narrowWindow && !showAnyway);
}

// Hiding or showing them (the arrow on the divider, View ▸ Typeset Pages, a double-click on the
// strip): the prefs to change and whether they're shown anyway in a window too narrow for them.
// Never a change of view.
export function toggleHidden(hiddenNow, narrowWindow = false) {
  return hiddenNow ? { change: { pagesHidden: false }, showAnyway: !!narrowWindow } : { change: { pagesHidden: true }, showAnyway: false };
}

// The arrow on the divider: › hides the pages (they go off to the right), ‹ brings them back
export function arrowFor(hidden) {
  return hidden ? { text: "‹", label: "Show the pages", title: "Show the pages (View ▸ Typeset Pages)" }
    : { text: "›", label: "Hide the pages", title: "Hide the pages for one clean column to type in (View ▸ Typeset Pages)" };
}

// View ▸ Typeset Pages: in Pages Beside it hides or shows the pages there (it never changes the
// view); in Print Layout it shows or hides the small pane of pages, as before
export function typesetPagesChange(layout, view, hiddenNow, narrowWindow = false) {
  if (layout === "beside") return toggleHidden(hiddenNow, narrowWindow);
  return { change: { pages: !(view && view.pages) }, showAnyway: false };
}

// The window being resized: the costly part (the text column, comments, figures, pages) at most
// once every RESIZE_PACE_MS while it goes on and once when it stops. run: the job; clock: for tests.
export const RESIZE_PACE_MS = 150;
export function paced(run, ms = RESIZE_PACE_MS, clock = { now: () => performance.now(), set: (f, t) => setTimeout(f, t), clear: (t) => clearTimeout(t) }) {
  let last = -Infinity, timer = null, dirty = false;
  const fire = () => {
    timer = null;
    if (!dirty) return;
    dirty = false;
    last = clock.now();
    run();
    timer = clock.set(fire, ms);   // (asked again meanwhile: run again then; else the run just made was the last)
  };
  return {
    poke() {
      dirty = true;
      if (timer == null) timer = clock.set(fire, Math.max(0, last + ms - clock.now()));
    },
    cancel() { dirty = false; if (timer != null) clock.clear(timer); timer = null; },
    get pending() { return dirty; },
  };
}

// The divider's keys with the pages hidden: ← or Return shows them at the width remembered
export function hiddenKey(key) {
  return key === "ArrowLeft" || key === "Enter" || key === "Home";
}

// The divider's keys: ← widens the pages, → narrows them (⇧: bigger steps); Return or Home: back
// to the usual share. null: not a key of the divider's.
export function keyFraction(fraction, key, shift = false) {
  const f = validFraction(fraction) ? fraction : BESIDE_DEFAULT;
  const step = shift ? KEY_STEP_BIG : KEY_STEP;
  if (key === "ArrowLeft") return Math.round(Math.min(0.9, f + step) * 10000) / 10000;
  if (key === "ArrowRight") return Math.round(Math.max(0.1, f - step) * 10000) / 10000;
  if (key === "Enter" || key === "Home") return BESIDE_DEFAULT;
  return null;
}

// Where the typing column sits in the text's pane: as near the middle of the whole window as it
// can be without coming closer to the pages (or the window's edge) than the pane's own margin.
// With the pages hidden or narrow it's in the window's middle; as they widen it stays there until
// it would come too close to them, then moves left with them; with no room left on that side
// either, it's at the pane's left margin, the column narrowing from there (columnWidth). With
// comments shown they hang just right of the column, inside the room kept on the right (padR).
// center: the window's middle, from the pane's left edge; paneWidth: the pane's width; col: the
// column's width on screen; padL / padR: the pane's margins (padR: the comments' column too).
// The column's left edge, from the pane's left edge (all in screen pixels). Continuous: no jump.
// (the comments' column at 100%, as app.css has it; it hangs inside the column's #page, so it's at
// the column's zoom, the room kept for it too: app.css --comments-room / --comments-edge)
export const COMMENTS_GAP_PX = 12;      // between the column and the comment cards
export const COMMENTS_CARD_PX = 206;    // the cards' width in Pages Beside
export const COMMENTS_EDGE_PX = 18;     // right of the cards, at the most
export function columnLeft({ center, paneWidth, col, padL = HOLDER_PAD_PX, padR = HOLDER_PAD_PX }) {
  const want = center - col / 2;
  const most = paneWidth - padR - col;
  return Math.round(Math.max(padL, Math.min(most, want)));
}

// The column's left margin, for its left edge x (from the pane's left edge, screen pixels): f is
// how much the margin is stretched on screen (1 in this WebKit at any zoom: the zoomed page's own
// margin isn't zoomed; the zoom if a web view did zoom it: measured, marginScale)
export function columnMargin(x, padL, f = 1) {
  return Math.round(((x - padL) / (f > 0 ? f : 1)) * 100) / 100;
}

// How much a margin of ml px came out on screen: offset, the column's distance from the pane's
// padding; null when it can't be told (no margin to measure)
export function marginScale(offset, ml) {
  if (!(ml >= 8) || !Number.isFinite(offset)) return null;
  const f = offset / ml;
  return f > 0.05 && f < 20 ? Math.round(f * 1000) / 1000 : null;
}

// The typing column's width (margins included) in the room there is: the journal's text width
// (mm) and the column's margins, at most MAX_READ_PX, narrower when the room is, never under
// `least` (MIN_TEXT_PX; in a window too narrow for that, NARROW_TEXT_PX: narrower text rather
// than text to scroll sideways)
export const NARROW_TEXT_PX = 280;
export function columnWidth(textWidthMm, room, least = MIN_TEXT_PX) {
  const read = Math.min(MAX_READ_PX, Math.round(textWidthMm * MM_PX) + 2 * COLUMN_PAD_PX);
  const w = Math.min(read, room);
  return Math.max(Math.min(least, read), Math.floor(w));
}

// A figure shown in a column narrower than it: the share of its size it's shown at (1: as it is)
export function figureFit(figureWidthPx, columnTextPx) {
  if (!(figureWidthPx > 0) || !(columnTextPx > 0) || figureWidthPx <= columnTextPx + 0.5) return 1;
  return Math.round((columnTextPx / figureWidthPx) * 1000) / 1000;
}

// The pages' own zoom (a share of fitting the pane's width), kept in its range
export function clampPaneZoom(z) {
  if (!Number.isFinite(z)) return 1;
  return Math.min(PANE_ZOOM_MAX, Math.max(PANE_ZOOM_MIN, z));
}

// The size a page's picture is asked for at: in steps of about 19%, so a small move of the divider
// (or a zoom) reuses the pictures already made, a little bigger than shown so they stay sharp
export function pictureScale(scale) {
  if (!(scale > 0)) return 1;
  const s = 2 ** (Math.ceil(Math.log2(scale) * 4 - 1e-9) / 4);
  return Math.round(Math.min(6, Math.max(0.2, s)) * 100) / 100;
}

// Which page the pane should mark: the one clicked in the pane (until the text is scrolled), else
// the cursor's when the cursor moved last, else the one at the top of the text
export function followPage({ jumped = null, lead = "cursor", cursorPage = 1, topPage = 1 }) {
  if (jumped) return jumped;
  return lead === "scroll" ? topPage : cursorPage;
}

// Bringing a page into view in the pane, gently: nothing when it's already there (across the line
// 40% down the pane, or wholly in view); else its top just under the pane's top. box and pane:
// {top, bottom} on screen. The new scrollTop, or null.
export function revealTop(box, pane, scrollTop, gap = 12) {
  const line = pane.top + (pane.bottom - pane.top) * 0.4;
  if (box.top <= line && box.bottom >= line) return null;
  if (box.top >= pane.top && box.bottom <= pane.bottom) return null;
  return Math.max(0, Math.round(scrollTop + box.top - pane.top - gap));
}

// The live part: the divider, the pane's width, the column's, the figures', keeping the pages in step
export class PagesBeside {
  constructor(app) {
    this.app = app;
    this.main = document.getElementById("main");
    this.pane = app.el.preview;
    this.lead = "cursor";      // what moved last: the cursor ("cursor") or the text scrolled ("scroll")
    this.held = false;         // the pages scrolled by hand: left alone until the text is typed in or clicked
    this.marked = 0;           // the page marked in the pane
    this.lastSel = null;
    this.placedAt = null;      // the cursor where a followed reference took it, its item put in the pane (placed)
    this.fitted = new Set();   // figures shown smaller (their .figure-art)
    this.divider = document.createElement("div");
    this.divider.id = "pages-divider";
    this.divider.className = "labapp-pane-splitter";   // (over the glass: in the gap between the panes, labapp panes.css)
    this.divider.setAttribute("role", "separator");
    this.divider.setAttribute("aria-orientation", "vertical");
    this.divider.setAttribute("aria-label", "Typeset Pages width");
    this.divider.tabIndex = 0;
    this.divider.innerHTML = '<span class="pd-grip"></span><button type="button" class="pd-toggle"></button>';
    this.pane.before(this.divider);
    this.divider.addEventListener("pointerdown", (e) => this.dragStart(e));
    // (a double-click: the usual width; with the pages hidden, them shown at the width remembered)
    this.divider.addEventListener("dblclick", (e) => { e.preventDefault(); if (this.hiddenNow()) this.toggle(); else this.setFraction(BESIDE_DEFAULT); });
    this.divider.addEventListener("keydown", (e) => this.key(e));
    // The arrow on the divider: hides or shows the pages (a button: Return or Space work on it too)
    this.arrow = this.divider.querySelector(".pd-toggle");
    this.arrow.addEventListener("pointerdown", (e) => e.stopPropagation());   // (not a drag)
    this.arrow.addEventListener("dblclick", (e) => e.stopPropagation());
    // (Return or Space: the button's, not the divider's usual width; the click a key also makes ignored)
    this.arrow.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      if (e.repeat) return;
      this.arrowKeyAt = performance.now();
      this.toggle();
    });
    this.arrow.addEventListener("keyup", (e) => { if (e.key === " ") e.preventDefault(); });
    this.arrow.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.detail === 0 && performance.now() - (this.arrowKeyAt || 0) < 800) return;
      this.toggle();
    });
    this.showArrow(false);
    // (the pages scrolled by hand: by the wheel or trackpad, the scroll bar, the keys)
    const hold = () => { if (this.on()) this.held = true; };
    this.pane.addEventListener("wheel", (e) => { if (!e.ctrlKey && !e.metaKey) hold(); }, { passive: true });
    this.pane.addEventListener("pointerdown", hold, { passive: true });
    this.pane.addEventListener("keydown", hold, { passive: true });
    // (the text scrolled by hand: the page at its top leads; typed in or clicked: the cursor's)
    app.scroller.addEventListener("wheel", (e) => { if (!e.ctrlKey && !e.metaKey) this.lead = "scroll"; }, { passive: true });
    app.scroller.addEventListener("pointerdown", (e) => { if (e.target === app.scroller) this.lead = "scroll"; }, { passive: true });
    // (only a hold let go asks for the pages to be brought back: nothing is measured per key)
    const release = () => { this.lead = "cursor"; if (this.held) { this.held = false; this.again = true; } };
    app.view.dom.addEventListener("keydown", release, { capture: true, passive: true });
    app.view.dom.addEventListener("pointerdown", release, { capture: true, passive: true });
  }

  on() { return this.app.layoutNow() === "beside"; }

  // The pages hidden now (chosen, or a window too narrow for them: fit() measures that)
  hiddenNow() { return this.on() && pagesHiddenNow(this.app.prefs.view, !!this.narrowWindow, !!this.showAnyway); }

  showArrow(hidden) {
    const a = arrowFor(hidden);
    if (this.arrow.textContent !== a.text) this.arrow.textContent = a.text;
    this.arrow.title = a.title;
    this.arrow.setAttribute("aria-label", a.label);
    this.arrow.setAttribute("aria-expanded", String(!hidden));
    this.divider.title = hidden ? "Drag to the left, or double-click, to show the pages"
      : "Drag to make the pages wider or narrower (to the right edge to hide them); double-click for the usual width";
  }

  // Hide or show the pages (the arrow, View ▸ Typeset Pages, a double-click on the strip): the
  // choice remembered; shown again at the width remembered. In a window too narrow for them they're
  // shown anyway when asked for, until the window is wide enough or they're hidden again.
  async toggle() {
    if (!this.on()) return;
    const t = toggleHidden(this.hiddenNow(), !!this.narrowWindow);
    this.keyCancel();
    this.showAnyway = t.showAnyway;
    this.viewNow(t.change);
    this.fit();
    this.app.layoutSoon();
    if (!t.change.pagesHidden) this.refollow();
    await this.app.setView(t.change);
    this.pane.dispatchEvent(new Event("beside-resized"));
  }

  // The pages shown again: the page to mark found again and brought into view in them
  refollow() {
    this.marked = 0;
    this.again = true;
    try { this.app.updateStatus(); } catch { /* (no document yet) */ }
  }

  // The view's prefs changed in this window at once (Python's copy follows)
  viewNow(changes) {
    const app = this.app;
    app.prefs = { ...app.prefs, view: { ...app.prefs.view, ...changes } };
  }

  fraction() {
    const f = this.app.prefs.view.pagesFraction;
    return validFraction(f) ? f : BESIDE_DEFAULT;
  }

  // What else is in the row: the Navigation pane, a tool pane open (Thesaurus, Check, References,
  // Grammar, the To-do List, AI agents: there only while Settings has it on), the divider
  fixedWidth() {
    let w = DIVIDER_PX;   // (the divider as it is with the pages shown, whether they are or not)
    for (const id of ["nav", "thesaurus", "check", "refpane", "grammar", "todopane", "agents"]) {
      const el = document.getElementById(id);
      if (el) w += el.offsetWidth;
    }
    // (and the text's own scroll bar, which takes room beside it on Windows and Linux; a Mac's lies
    // over the page: without it the column and its comments ran past the edge, to scroll sideways)
    const sc = this.app.scroller;
    if (sc) w += Math.max(0, sc.offsetWidth - sc.clientWidth);
    // (over the glass the panes stand apart: the glass round and between them, less what the divider
    // takes back to stand in its gap; none with Glass Off)
    if (glassPanes()) w += rowSpacing(this.main);
    return w;
  }

  comments() {
    const v = this.app.prefs.view;
    return !!v.comments && !["none", "original"].includes(v.markup || "all");
  }

  // The pane's width for the share remembered (or one being dragged to); the typing column and its
  // figures to match unless `quick` (while dragging: the text is laid out again once, at the end)
  fit(width = null, quick = false) {
    // (a drag of the divider under way owns the pages' width: a layout meanwhile, as the pages finish
    // typesetting or the zoom changes, put back the width remembered under the pointer until it moved
    // again; the drag fits them once it's let go)
    if (this.dragging) return;
    if (!this.on()) { this.clear(); return; }
    const total = this.main.clientWidth;
    if (!total) return;
    const fixed = this.fixedWidth(), comments = this.comments();
    // (hidden: the text alone, the divider a strip at the window's edge)
    this.narrowWindow = tooNarrow(total, fixed, comments);
    if (!this.narrowWindow) this.showAnyway = false;
    const hidden = this.hiddenNow();
    document.body.classList.toggle("beside-hidden", hidden);
    this.showArrow(hidden);
    if (hidden) {
      document.body.classList.remove("beside-narrow");
      this.divider.setAttribute("aria-valuenow", "0");
      this.width = 0;
      this.narrow = false;
      if (!quick) this.fitColumn();
      return;
    }
    let w;
    let narrow;
    if (width == null) ({ width: w, narrow } = paneWidth(this.fraction(), total, fixed, comments));
    else ({ width: w, narrow } = paneWidth(fractionOf(width, total), total, fixed, comments));   // (dragged: kept to a share that makes sense)
    document.body.classList.toggle("beside-narrow", narrow);
    const px = `${w}px`;
    if (this.pane.style.width !== px) this.pane.style.width = px;
    this.divider.setAttribute("aria-valuenow", String(Math.round((w / total) * 100)));
    this.width = w;
    this.narrow = narrow;
    if (!quick) this.fitColumn();
  }

  // The typing column: the journal's text width, or the room there is
  fitColumn() {
    const app = this.app, page = app.el.page, z = app.zoomNow();
    const j = app.journal(), p = j.page;
    const textMm = p.width_mm - p.margin_mm.left - p.margin_mm.right;
    const holder = getComputedStyle(page.parentElement);
    const padL = parseFloat(holder.paddingLeft), padR = parseFloat(holder.paddingRight);
    const room = (app.scroller.clientWidth - padL - padR) / z;
    const col = columnWidth(textMm, room, this.narrow ? NARROW_TEXT_PX : MIN_TEXT_PX);
    const val = `${col}px`;
    if (page.style.getPropertyValue("--beside-w") !== val) page.style.setProperty("--beside-w", val);
    this.placeColumn(col * z, padL, padR);
    this.fitFigures(col - 2 * COLUMN_PAD_PX);
  }

  // The column as near the window's middle as it can be (columnLeft): a margin left of it; the
  // comments hang just right of it by themselves (app.css #comments). How far the margin goes on
  // screen is measured, not assumed: this WebKit doesn't stretch the zoomed page's own margin by its
  // zoom (17 Nov 2026: zoomed out, the column slid right of where it was meant to be, and the
  // comment cards, placed where it was meant to be, lay over its text)
  placeColumn(colPx, padL, padR) {
    const app = this.app, page = app.el.page, z = app.zoomNow();
    const m = this.main.getBoundingClientRect(), sc = app.scroller.getBoundingClientRect();
    const paneW = app.scroller.clientWidth;
    const x = columnLeft({ center: m.left + m.width / 2 - sc.left, paneWidth: paneW, col: colPx, padL, padR });
    const k = this.marginK && this.marginK.z === z ? this.marginK.k : 1;
    const set = (f) => {
      const ml = `${columnMargin(x, padL, f)}px`;
      if (page.style.getPropertyValue("--beside-ml") !== ml) {
        page.style.setProperty("--beside-ml", ml);
        fitVersionTags(page);   // (the versions' tags in that margin: in full, or shortened: versions.js)
      }
    };
    set(k);
    // (the first time at this zoom: the margin's stretch measured, and the margin set again if it isn't k)
    if (!this.marginK || this.marginK.z !== z) {
      const ml = columnMargin(x, padL, k);
      const f = marginScale(page.getBoundingClientRect().left - (sc.left + app.scroller.clientLeft - app.scroller.scrollLeft + padL), ml);
      if (f) {
        this.marginK = { z, k: f };
        if (Math.abs(f - k) > 0.01) set(f);
      }
    }
    this.columnX = x;
  }

  // Figures wider than the column: shown smaller to fit it (not while one's being cropped by hand)
  fitFigures(textPx) {
    const seen = new Set();
    for (const clip of this.app.view.dom.querySelectorAll(".prose-figure .figure-clip")) {
      const art = clip.closest(".figure-art");
      if (!art) continue;
      const mm = parseFloat(clip.style.width);
      const cropping = !!art.parentElement.querySelector(".figure-crop-bar");
      const k = cropping ? 1 : figureFit(mm * MM_PX, textPx);
      const val = k < 1 ? String(k) : "";
      if (art.style.zoom !== val) art.style.zoom = val;
      if (val) seen.add(art);
    }
    for (const art of this.fitted) if (!seen.has(art)) art.style.zoom = "";
    this.fitted = seen;
  }

  // Out of Pages Beside: the pane, column and figures as the other views have them
  clear() {
    document.body.classList.remove("beside-narrow", "beside-hidden");
    if (this.pane.style.width) this.pane.style.width = "";
    for (const art of this.fitted) art.style.zoom = "";
    this.fitted = new Set();
  }

  async setFraction(f) {
    this.keyCancel();
    await this.app.setView({ pagesFraction: f });
    this.pane.dispatchEvent(new Event("beside-resized"));
  }

  // ← / → on the divider: the new size at once (one layout a frame, however fast the key repeats),
  // remembered when the keys stop
  key(e) {
    if (this.hiddenNow()) {
      if (hiddenKey(e.key)) { e.preventDefault(); this.toggle(); }
      return;
    }
    const f = keyFraction(this.keyed ?? this.fraction(), e.key, e.shiftKey);
    if (f == null) return;
    e.preventDefault();
    this.keyed = f;
    this.shareNow(f);
    cancelAnimationFrame(this.keyFrame);
    this.keyFrame = requestAnimationFrame(() => { this.fit(); this.app.layoutSoon(); });
    clearTimeout(this.keySave);
    this.keySave = setTimeout(() => this.saveKeyed(), 300);
  }

  async saveKeyed() {
    this.keySave = null;
    const f = this.keyed;
    await this.app.setView({ pagesFraction: f });
    // (a key pressed while it was saved: its size stays, saved in turn)
    if (this.keyed != null && this.keyed !== f) { this.shareNow(this.keyed); this.fit(); } else this.keyed = null;
    this.pane.dispatchEvent(new Event("beside-resized"));
  }

  // The share in this window's prefs at once (Python's copy follows)
  shareNow(f) {
    this.viewNow({ pagesFraction: f });
  }

  keyCancel() {
    cancelAnimationFrame(this.keyFrame);
    clearTimeout(this.keySave);
    this.keySave = null;
    this.keyed = null;
  }

  // The window being resized: the pane kept to its share each frame (the text column waits for
  // app.windowResized's paced layout); the text never scrolls sideways meanwhile
  resizing() {
    if (!this.on()) return;
    document.body.classList.add("beside-resizing");
    clearTimeout(this.resizeEnd);
    this.resizeEnd = setTimeout(() => document.body.classList.remove("beside-resizing"), RESIZE_PACE_MS + 100);
    cancelAnimationFrame(this.resizeFrame);
    this.resizeFrame = requestAnimationFrame(() => this.fit(null, true));
  }

  // Dragging the divider: the text, its comments and figures stay exactly as they are (the text's
  // pane is held at its width: app.css body.beside-dragging) and the pages pane, lifted over it,
  // is all that's resized, its pages scaled as they are (panes.js scaleTo: none laid out again,
  // no picture asked for) until the divider is let go
  dragStart(e) {
    const startHidden = this.hiddenNow();
    if (e.button !== 0 || !this.on() || (!startHidden && document.body.classList.contains("beside-narrow"))) return;
    e.preventDefault();
    this.keyCancel();
    const app = this.app, scroller = app.scroller;
    const room = { total: this.main.clientWidth, fixed: this.fixedWidth(), comments: this.comments() };
    const start = { x: e.clientX, w: startHidden ? 0 : this.pane.offsetWidth, style: this.pane.style.width };
    let frame = 0, x = start.x, collapsed = startHidden;
    // (held: the text's pane at the width it has, the pages and the divider at the row's right;
    // hidden to start: the pane there, at no width, until dragged out)
    scroller.style.width = `${scroller.offsetWidth}px`;
    // (over the glass: the divider in the middle of the gap left of the pages, which stand in from the
    // row's edge by its padding: labapp splitterInset; with Glass Off, just left of them)
    const shift = glassPanes() ? splitterInset(this.main, "right") - DIVIDER_PX / 2 : 0;
    this.divider.style.right = `${start.w + shift}px`;
    this.divider.classList.add("dragging");
    this.dragging = true;
    const shield = document.createElement("div");
    shield.className = "beside-shield";
    document.body.append(shield);
    document.body.classList.add("beside-dragging");
    document.body.classList.toggle("beside-collapsing", startHidden);
    document.body.classList.remove("beside-hidden");
    if (!startHidden) app.preview.scaleBegin();
    try { this.divider.setPointerCapture(e.pointerId); } catch { /* (a pointer made up by the self-test) */ }
    const show = () => {
      const s = dragState(start, x, room), px = `${s.width}px`;
      // (past the pages' least width, at the window's edge: they're hidden, the divider at the edge)
      if (s.hidden !== collapsed) { collapsed = s.hidden; document.body.classList.toggle("beside-collapsing", collapsed); this.showArrow(collapsed); }
      if (this.pane.style.width === px) return;
      this.pane.style.width = px;
      this.divider.style.right = `${s.width + shift}px`;
      this.divider.setAttribute("aria-valuenow", String(Math.round((s.width / room.total) * 100)));
      this.width = s.width;
      if (!s.hidden) app.preview.scaleTo(s.width);
    };
    const move = (ev) => {
      x = ev.clientX;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(show);
    };
    const up = (ev) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      cancelAnimationFrame(frame);
      if (ev && ev.clientX != null) x = ev.clientX;
      const s = dragState(start, x, room);
      const r = dragRelease(startHidden, s, startHidden ? 0 : dragFrame(start, start.x, room));
      // (let go: the row as before, the pane at its new width, the text laid out for it once)
      document.body.classList.remove("beside-dragging", "beside-collapsing");
      this.dragging = false;
      app.preview.scaleEnd();
      shield.remove();
      scroller.style.width = "";
      this.divider.style.right = "";
      this.divider.classList.remove("dragging");
      if (!r.change) {   // (a click, or back where it began: nothing changed)
        this.pane.style.width = start.style;
        this.width = start.w;
        document.body.classList.toggle("beside-hidden", startHidden);
        this.showArrow(startHidden);
        return;
      }
      if (r.change.pagesHidden) {   // (dragged to the edge: hidden, the width remembered as it was)
        this.pane.style.width = start.style;
        this.toggle();
        return;
      }
      const f = fractionOf(r.width, room.total);
      if (startHidden) this.showAnyway = !!this.narrowWindow;
      this.viewNow({ ...r.change, pagesFraction: f });
      this.fit();
      app.comments.render();
      if (startHidden) { this.refollow(); app.setView({ ...r.change, pagesFraction: f }).then(() => this.pane.dispatchEvent(new Event("beside-resized"))); } else this.setFraction(f);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  // A followed reference's item put in the pane (panes.js markSpot): its page is the one marked, and the
  // pages stay as they were put until the cursor moves or the text is scrolled by hand, also
  // once the marks have gone. (22 Dec 2026: known only if the window was redrawn while they showed; else
  // the next redraw after them scrolled the pages to the top of the cursor's page, seconds later.)
  placed(page, sel) {
    if (!this.on()) return;
    this.marked = page;
    this.again = false;
    this.lead = "cursor";
    this.lastSel = this.placedAt = sel;
  }

  // The page to mark (topPage: the page at the top of the text, app.pageSoon), called as the status
  // bar is drawn, so on every change: kept cheap (the cursor's page is a look through the pages'
  // starts); the pane is scrolled only when the page marked changes
  follow(topPage) {
    const app = this.app;
    // (a followed reference's place just put in the pane's middle: left there, its page marked, while
    // it's lit and the cursor stays where the reference took it; Print Layout's pane too: panes.js holding)
    if (app.preview.holding(app.view.state.selection)) return;
    if (!this.on()) { app.preview.highlight(topPage); this.marked = 0; return; }
    const st = app.view.state;
    if (this.lastSel !== st.selection) {
      if (this.lastSel && !this.lastSel.eq(st.selection)) this.lead = "cursor";
      this.lastSel = st.selection;
    }
    const jumped = app.jumpedTo ? app.jumpedTo.page : null;
    if (this.placedAt && (this.again || jumped || this.lead !== "cursor" || !this.placedAt.eq(st.selection))) this.placedAt = null;
    if (this.placedAt) return;
    const page = followPage({ jumped, lead: this.lead, cursorPage: app.cursorPage(), topPage });
    if (page === this.marked && !this.again) return;
    this.marked = page;
    this.again = false;
    app.preview.highlight(page);
    if (!this.held && !jumped) app.preview.reveal(page);
  }
}
