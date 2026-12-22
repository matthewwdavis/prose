// The text kept still on screen when something other than typing lays it out again: the pages come
// back from Typst and their marks move, a sheet is padded out, numbers or notes are redrawn.
//
// ProseMirror did this itself wherever the browser had no scroll anchoring of its own. WebKit now has
// one (macOS 27), so ProseMirror leaves it to WebKit, and prose turns WebKit's off, since it scrolled
// the text by hundreds of pixels while typing at a page mark (22 Nov 2026). That left nobody
// keeping the text still: each time the pages were typeset again, whatever changed height above the
// cursor moved the line being typed up or down the window, or out of it (21 Dec 2026).
//
// What's kept still: the cursor's line, when it's in the window; else the line at the window's top.

import { caretBox } from "./breakcaret.js";

const inside = (box, r) => !!box && box.bottom > r.top + 1 && box.top < r.bottom - 1;

// Whether a change starts above the paragraph the cursor is in (selection: the one before the change). With a
// figure selected whole there's no such paragraph, and any change counts: one dragged down the page, out of
// the text above the window, moved all of it up by the figure's height
export function changedAbove(tr, selection) {
  if (!tr.docChanged) return false;
  if (selection.node) return true;
  const start = selection.$head.start();
  return tr.mapping.maps.some((map) => { let above = false; map.forEach((from) => { if (from < start) above = true; }); return above; });
}

// Where the text is on screen now: a function that puts it back there after a change (mapping: the
// change's own, when it changed the text), or null with nothing to go by. leanNow: the place the
// cursor leans at just then (pages.js), as a page's mark may have moved to or from it; byCursor: false,
// the line at the window's top whether the cursor shows or not
export function holdPlace(view, scroller, leanNow = () => null, byCursor = true) {
  if (!view || !scroller || !scroller.clientHeight) return null;
  const r = scroller.getBoundingClientRect();
  const box = (pos, caret) => { try { return caret ? caretBox(view, pos, leanNow()) : view.coordsAtPos(pos, 1); } catch { return null; } };
  const sel = view.state.selection;
  let pos = null, was = null, caret = false, next = null;
  if (byCursor && sel.$head.parent.inlineContent) {
    const b = box(sel.head, true);
    if (inside(b, r)) { pos = sel.head; was = b.top; caret = true; }
  }
  if (pos == null) {
    const page = view.dom.getBoundingClientRect(), x = page.left + page.width / 2;
    // (a line in a figure that's selected whole may go with it, dragged somewhere else: the next line outside it too)
    const own = (at) => !!sel.node && at >= sel.from && at <= sel.to;
    for (let y = Math.max(r.top, page.top) + 4; y < r.bottom && (pos == null || (own(pos) && !next)); y += 24) {
      const hit = view.posAtCoords({ left: x, top: y });
      const b = hit && box(hit.pos, false);
      if (!inside(b, r)) continue;
      if (pos == null) { pos = hit.pos; was = b.top; }
      else if (!own(hit.pos)) next = { pos: hit.pos, was: b.top };
    }
  }
  if (pos == null) return null;
  return (mapping = null) => {
    let at = pos, top = was;
    if (mapping) {
      let m = mapping.mapResult(pos, 1);
      if (m.deleted && next) { m = mapping.mapResult(next.pos, 1); top = next.was; }
      if (m.deleted) return 0;   // (its text is gone: nothing to line up with)
      at = m.pos;
    }
    if (at > view.state.doc.content.size) return 0;
    const b = box(at, caret);
    const shift = b ? b.top - top : 0;
    if (Math.abs(shift) < 1) return 0;
    scroller.scrollTop += shift;
    return shift;
  };
}
