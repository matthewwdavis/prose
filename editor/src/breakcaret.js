// The cursor at the marks where printed pages and columns start (pages.js): the dotted "Page 4"
// lines, the dashed "Column 2" lines and, in Print Layout, the gap between two sheets. Each mark is
// a line of its own inside the text, one you can't type in. 22 Nov 2026: clicking near
// one put the cursor somewhere else, and the cursor sometimes jumped about while selecting.
//
// - A press on a mark, on its label, or in the gap between the line of text above it and the one
//   below goes to the nearer of those two lines, where it was pressed along the line. (WebKit's own
//   put the cursor at the start of the line below, or nowhere: the cursor stayed where it was,
//   maybe pages away, and a drag from there selected nothing.) A drag from it selects; Shift
//   stretches the selection to it.
// - The place where a mark sits in the text is two places on screen: the end of the line above
//   the mark (after its last space) and the start of the line below. ProseMirror draws the cursor
//   there below the mark. Leaning (pages.js lean) draws it above, at the end of the line above, when
//   that's where it was put: a click to the right of that line's end, ⌘→ or → along it, ↑ from
//   below. Typing there carries on along the line above, as you'd expect.
// - ↑ and ↓ next to a mark go to the next line of text that way, by where the lines are on screen
//   (WebKit's own skipped the line just above a mark).
// - A double-click on a mark, its label or in its gap selects the word at that spot on the nearer
//   line, a triple-click the paragraph, as anywhere else in the text (9 Dec 2026: the mark can't be
//   selected, so WebKit's own double-click there selected nothing; and a triple-click on a line of a
//   paragraph with a mark in it selected only the paragraph's part on that side of the mark, WebKit
//   taking the mark for a paragraph's end: the whole paragraph now).

import { TextSelection, Selection } from "prosemirror-state";

export const MARK_SELECTOR = ".pb-draft, .pb-col, .pb-print";

const isMark = (el) => !!el && el.nodeType === 1 && typeof el.matches === "function" && el.matches(MARK_SELECTOR);

// Which line a point in a mark's band goes to (the band runs from the bottom of the line above the
// mark to the top of the line below it): above the mark's middle, the line above; else the one below
export function bandSide(mark, above, below, y) {
  if (!above) return "below";
  if (!below) return "above";
  return y < (mark.top + mark.bottom) / 2 ? "above" : "below";
}

// A point in a band: between the two lines' boxes (or on the mark or its label); limit: {top, bottom},
// the band cut short there
export function inBand(mark, label, above, below, x, y, limit = null) {
  let top = above ? Math.min(above.bottom, mark.top) : mark.top;
  let bottom = below ? Math.max(below.top, mark.bottom) : mark.bottom;
  if (limit) { top = Math.max(top, Math.min(limit.top, mark.top)); bottom = Math.min(bottom, Math.max(limit.bottom, mark.bottom)); }
  if (y > top && y < bottom) return true;
  return !!label && x >= label.left && x <= label.right && y >= label.top && y <= label.bottom;
}

// The boxes of the lines of text just above and below a mark at pos (null: none that way)
function lineAbove(view, pos) {
  const $p = view.state.doc.resolve(pos);
  if ($p.parent.inlineContent && $p.parentOffset > 0) return view.coordsAtPos(pos - 1, 1);
  const sel = Selection.findFrom($p, -1, true);
  return sel ? view.coordsAtPos(sel.head, -1) : null;
}

function lineBelow(view, pos) {
  const $p = view.state.doc.resolve(pos);
  if ($p.parent.inlineContent && $p.parentOffset < $p.parent.content.size) return view.coordsAtPos(pos + 1, -1);
  const sel = Selection.findFrom($p, 1, true);
  return sel ? view.coordsAtPos(sel.head, 1) : null;
}

// Where the cursor is drawn at a place: below a mark that sits there, or at the end of the line above it
// while it leans there (pages.js)
export function caretBox(view, pos, lean = null) {
  return (lean === pos && lineAbove(view, pos)) || view.coordsAtPos(pos, 1);
}

// The lines round a mark, and how far its band goes: between two paragraphs, a figure, table or
// equation next to the mark ends the band at its edge (its text may be far off, but a press on it is
// its own)
function linesRound(view, el, pos) {
  const above = lineAbove(view, pos), below = lineBelow(view, pos);
  let limit = null;
  if (el.parentElement === view.dom) {
    const next = (e, dir) => {
      let s = dir < 0 ? e.previousElementSibling : e.nextElementSibling;
      while (s && (isMark(s) || s.classList.contains("ProseMirror-widget"))) s = dir < 0 ? s.previousElementSibling : s.nextElementSibling;
      return s ? s.getBoundingClientRect() : null;
    };
    const before = next(el, -1), after = next(el, 1);
    limit = { top: before ? before.bottom : -Infinity, bottom: after ? after.top : Infinity };
  }
  return { above, below, limit };
}

const holds = (box, y) => !!box && y >= box.top - 1 && y <= box.bottom + 1;

// A mark inside a paragraph (not between two): its place is a place for the cursor
export function midText(state, pos) {
  const $p = state.doc.resolve(pos);
  return $p.parent.inlineContent;
}

// The mark whose band holds a point, with its place and the lines round it, or null. on: the mark
// the press landed on itself (its line or label), which counts wherever the point is
export function bandAt(view, x, y, on = null) {
  const page = view.dom.getBoundingClientRect();
  if (!on && (x < page.left || x > page.right)) return null;
  for (const el of on ? [on] : view.dom.querySelectorAll(MARK_SELECTOR)) {
    const r = el.getBoundingClientRect();
    if (!on && (y < r.top - 80 || y > r.bottom + 80)) continue;
    let pos;
    try { pos = view.posAtDOM(el, 0); } catch { continue; }
    const { above, below, limit } = linesRound(view, el, pos);
    const lab = el.querySelector(":scope > span");
    const label = lab ? lab.getBoundingClientRect() : null;
    if (!on && !inBand(r, label, above, below, x, y, limit)) continue;
    return { el, pos, above, below, side: bandSide(r, above, below, y) };
  }
  return null;
}

// Where a press in a band puts the cursor: along the nearer line, at the press's x. Right of the
// end of the line above a mark inside a paragraph: the mark's own place, leaning (drawn up there)
function onLine(view, b, x) {
  const side = b.side === "above" && b.above ? "above" : b.below ? "below" : "above";
  const box = side === "above" ? b.above : b.below;
  if (!box) return { pos: b.pos, lean: false };
  // (that line out of the window, as across a sheet's empty foot in Print Layout: the end of the line
  // above, or the start of the line below, as Word does)
  const y = (box.top + box.bottom) / 2;
  if (y < 0 || y > (typeof window !== "undefined" ? window.innerHeight : Infinity)) {
    const mid = midText(view.state, b.pos);
    if (side === "below" || mid) return { pos: b.pos, lean: side === "above" && mid };
    const sel = Selection.findFrom(view.state.doc.resolve(b.pos), -1, true);
    return { pos: sel ? sel.head : b.pos, lean: false };
  }
  const hit = view.posAtCoords({ left: x, top: y });
  const pos = hit ? hit.pos : b.pos;
  if (side === "above" && pos >= b.pos) return { pos: b.pos, lean: midText(view.state, b.pos) };
  if (side === "below" && pos < b.pos) return { pos: b.pos, lean: false };
  return { pos, lean: false };
}

// Where a point puts the cursor, the marks' bands included
export function caretFor(view, x, y) {
  const b = bandAt(view, x, y);
  if (b) return onLine(view, b, x);
  const hit = view.posAtCoords({ left: x, top: y });
  if (!hit) return null;
  // (right of the end of the line above a mark: the mark's place, drawn on that line)
  if (marksAt(view, hit.pos) && midText(view.state, hit.pos) && !holds(view.coordsAtPos(hit.pos, 1), y) && holds(lineAbove(view, hit.pos), y))
    return { pos: hit.pos, lean: true };
  return { pos: hit.pos, lean: false };
}

// A mark's element at a place in the text, if one is there
function marksAt(view, pos) {
  for (const el of view.dom.querySelectorAll(MARK_SELECTOR)) {
    try { if (view.posAtDOM(el, 0) === pos) return el; } catch { /* (a mark being redrawn) */ }
  }
  return null;
}

// A word round an offset in a line's text: [from, to] (offsets), the word the offset is in or at the
// end of; null on a space or a mark of punctuation between words
const WORD = /[\p{L}\p{N}_'’-]/u;
export function wordAround(text, at) {
  let from = at, to = at;
  if (!(at < text.length && WORD.test(text[at])) && !(at > 0 && WORD.test(text[at - 1]))) return null;
  while (from > 0 && WORD.test(text[from - 1])) from--;
  while (to < text.length && WORD.test(text[to])) to++;
  // (an apostrophe or hyphen at either end is the word's punctuation, not part of it)
  while (from < to && /['’-]/.test(text[from])) from++;
  while (to > from && /['’-]/.test(text[to - 1])) to--;
  return from < to ? [from, to] : null;
}

// What a double-click (2) or triple-click (3) at a place selects: its word, or its paragraph's text
export function multiClickRange(doc, pos, count) {
  const $p = doc.resolve(pos);
  if (!$p.parent.inlineContent) return null;
  const start = $p.start();
  if (count >= 3) return { from: start, to: $p.end() };
  // (the paragraph's text, a non-text piece (a citation, a mark's place) as one character that isn't a letter)
  const text = $p.parent.textBetween(0, $p.parent.content.size, null, "\ufffc");
  const w = wordAround(text, pos - start);
  return w ? { from: start + w[0], to: start + w[1] } : { from: pos, to: pos };
}

function selectionTo(state, anchor, head) {
  const doc = state.doc;
  const $a = doc.resolve(Math.min(Math.max(anchor, 0), doc.content.size)), $h = doc.resolve(Math.min(Math.max(head, 0), doc.content.size));
  return $a.parent.inlineContent && $h.parent.inlineContent ? TextSelection.create(doc, $a.pos, $h.pos) : TextSelection.between($a, $h);
}

// A press in a mark's band (pages.js handleDOMEvents): the cursor along the nearer line, and a drag
// from it selecting; withLean(tr, pos) says which place leans. true when it was one
export function pressOnMark(view, event, withLean) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey) return false;
  if (event.detail > 1) return multiClickOnMark(view, event);
  const t = event.target && event.target.nodeType === 1 ? event.target : event.target?.parentElement;
  if (t && t.closest && t.closest(".pb-band, .pb-rail, .pb-edge")) return false;
  // (on the mark or its label: always, as the browser's own press there does nothing)
  const on = t && t.closest ? t.closest(MARK_SELECTOR) : null;
  const b = bandAt(view, event.clientX, event.clientY, on && view.dom.contains(on) ? on : null);
  if (!b) return false;
  event.preventDefault();
  view.focus();
  const doc0 = view.state.doc, from = view.state.selection.anchor, shift = event.shiftKey;
  const start = onLine(view, b, event.clientX);
  const select = (c) => {
    const anchor = shift ? from : start.pos;
    const sel = selectionTo(view.state, anchor, c.pos);
    const tr = view.state.tr.setSelection(sel).setMeta("pointer", true);
    view.dispatch(withLean(tr, sel.empty && c.lean ? sel.head : null));
  };
  select(start);
  const x0 = event.clientX, y0 = event.clientY;
  let dragging = false;
  const move = (e) => {
    if (!dragging && Math.abs(e.clientX - x0) <= 4 && Math.abs(e.clientY - y0) <= 4) return;
    dragging = true;
    e.preventDefault();
    const c = caretFor(view, e.clientX, e.clientY);
    if (c && view.state.doc === doc0) select(c);
  };
  const up = () => {
    document.removeEventListener("mousemove", move, true);
    document.removeEventListener("mouseup", up, true);
  };
  document.addEventListener("mousemove", move, true);
  document.addEventListener("mouseup", up, true);
  return true;
}

// A double- or triple-click on a mark, its label or in its gap: the word, or the paragraph, at the spot
// a single click there puts the cursor. true when it was one
function multiClickOnMark(view, event) {
  if (event.shiftKey || event.detail > 3) return false;
  const t = event.target && event.target.nodeType === 1 ? event.target : event.target?.parentElement;
  if (t && t.closest && t.closest(".pb-band, .pb-rail, .pb-edge")) return false;
  const on = t && t.closest ? t.closest(MARK_SELECTOR) : null;
  const b = bandAt(view, event.clientX, event.clientY, on && view.dom.contains(on) ? on : null);
  let pos;
  if (b) pos = onLine(view, b, event.clientX).pos;
  else if (event.detail === 3) {
    // (on a line of text: only a paragraph a mark is in, where WebKit's own stops at the mark)
    const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
    if (!hit || !hasMark(view, hit.pos)) return false;
    pos = hit.pos;
  } else return false;
  const range = multiClickRange(view.state.doc, pos, event.detail);
  if (!range) return false;
  event.preventDefault();
  view.focus();
  view.dispatch(view.state.tr.setSelection(selectionTo(view.state, range.from, range.to)).setMeta("pointer", true));
  return true;
}

// The paragraph at pos has a page or column mark inside it
function hasMark(view, pos) {
  const $p = view.state.doc.resolve(pos);
  if (!$p.parent.inlineContent || $p.depth < 1) return false;
  const dom = view.nodeDOM($p.before());
  return !!dom && dom.nodeType === 1 && !!dom.querySelector(MARK_SELECTOR);
}

// ↑ / ↓ with a mark near (within two lines that way): the next line of text that way, at the same
// distance along it (kept over several presses, as the browser keeps it). null: the browser's own
const goals = new WeakMap();

export function verticalTarget(view, dir, lean) {
  const sel = view.state.selection;
  if (!(sel instanceof TextSelection)) return null;
  const head = sel.head;
  const c = lean === head ? lineAbove(view, head) : view.coordsAtPos(head, 1);
  if (!c) return null;
  const lh = Math.max(8, c.bottom - c.top);
  const near = [...view.dom.querySelectorAll(MARK_SELECTOR)].some((el) => {
    const r = el.getBoundingClientRect();
    return dir > 0 ? r.top >= c.bottom - 2 && r.top <= c.bottom + 2.4 * lh : r.bottom <= c.top + 2 && r.bottom >= c.top - 2.4 * lh;
  });
  if (!near) return null;
  const kept = goals.get(view);
  const x = kept && kept.head === head ? kept.x : lean === head ? c.right + 1 : c.left;
  const reach = 4 * lh + 60;
  // (the bands of the marks that way, worked out once)
  const bands = [];
  for (const el of view.dom.querySelectorAll(MARK_SELECTOR)) {
    const r = el.getBoundingClientRect();
    if (dir > 0 ? r.bottom < c.bottom - 2 || r.top > c.bottom + reach : r.top > c.top + 2 || r.bottom < c.top - reach) continue;
    const b = bandAt(view, x, (r.top + r.bottom) / 2, el);
    if (b) bands.push([b.above ? Math.min(b.above.bottom, r.top) : r.top, b.below ? Math.max(b.below.top, r.bottom) : r.bottom]);
  }
  // (past a band too: in Print Layout, a sheet's foot and the next one's head)
  const far = reach + bands.reduce((t, [top, bottom]) => t + Math.max(0, bottom - top), 0);
  for (let d = 1; d <= far; d++) {
    const y = dir > 0 ? c.bottom + d : c.top - d;
    if (bands.some(([top, bottom]) => y > top && y < bottom)) continue;
    const hit = view.posAtCoords({ left: x, top: y });
    if (!hit) continue;
    let got = null;
    const box = view.coordsAtPos(hit.pos, 1);
    if (holds(box, y) && (dir > 0 ? box.top >= c.bottom - 1 : box.bottom <= c.top + 1)) got = { pos: hit.pos, lean: false };
    else if (marksAt(view, hit.pos) && midText(view.state, hit.pos) && holds(lineAbove(view, hit.pos), y)) {
      const above = lineAbove(view, hit.pos);
      if (dir > 0 ? above.top >= c.bottom - 1 : above.bottom <= c.top + 1) got = { pos: hit.pos, lean: true };
    }
    if (got) {
      goals.set(view, { head: got.pos, x });
      return got;
    }
  }
  return null;
}

// ↑ / ↓ (⇧ too) next to a mark (pages.js handleKeyDown); true when it moved the cursor
export function arrowPastMark(view, event, lean, withLean) {
  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return false;
  if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return false;
  const got = verticalTarget(view, event.key === "ArrowDown" ? 1 : -1, lean);
  if (!got) return false;
  const sel = view.state.selection;
  const next = selectionTo(view.state, event.shiftKey ? sel.anchor : got.pos, got.pos);
  view.dispatch(withLean(view.state.tr.setSelection(next).scrollIntoView(), next.empty && got.lean ? next.head : null));
  goals.set(view, { head: next.head, x: goals.get(view)?.x });
  return true;
}

// The mark right beside a place in the page (a DOM selection's end), that way (dir 1: after it),
// within its line's own block; null when there's none
export function adjacentMark(node, offset, dir) {
  for (let i = 0; node && i < 12; i++) {
    if (node.nodeType === 3) {
      if (dir > 0 ? offset < node.nodeValue.length : offset > 0) return null;
    } else {
      const child = node.childNodes[dir > 0 ? offset : offset - 1];
      if (child) return isMark(child) ? child : null;
      if (node.nodeType !== 1 || typeof getComputedStyle !== "function" || getComputedStyle(node).display !== "inline") return null;
    }
    const parent = node.parentNode;
    if (!parent) return null;
    offset = Array.prototype.indexOf.call(parent.childNodes, node) + (dir > 0 ? 1 : 0);
    node = parent;
  }
  return null;
}

// Where the browser put a collapsed cursor, about a mark at that place: true just before the mark
// (the end of the line above), false just after it (the start of the line below), undefined: not
// beside one
export function browserLean(view) {
  const s = view.domSelectionRange();
  if (!s.focusNode || s.focusNode !== s.anchorNode || s.focusOffset !== s.anchorOffset) return undefined;
  if (adjacentMark(s.focusNode, s.focusOffset, 1)) return true;
  if (adjacentMark(s.focusNode, s.focusOffset, -1)) return false;
  return undefined;
}
