// Print Layout's moved figures: a figure that prints on another page than the one it's typed on (it
// went to the top or bottom of a page so the text fills the page: render.py moved_figures) leaves the
// text's flow there. Where it's typed, a slim bar stands in for it ("Fig. 2 prints at the top of page
// 5"); on the sheet of the page it prints on, an outlined band of its printed height says "Fig. 2
// prints here", with the figure's picture beside that sheet in the desk on its left. So each sheet is
// as long as its printed page. A figure opens in full where it's typed while it's selected or its
// legend is being typed in. Keep Here figures, and those printed on the page they're typed on, stay
// in the text as before. Draft has no sheets: figures stay in the text there.

// The page a place in the text is typed on: the last page starting at or before it
export function typedPage(starts, pos) {
  let page = 1;
  for (const s of starts || []) if (s.pos != null && s.pos <= pos && s.page > page) page = s.page;
  return page;
}

// The figures that leave the text's flow: [{id, pos, size, page (printed on), typed (page typed on),
// where ("top" | "bottom"), top, bottom (points from the page's top, when known), wide, under}], in
// the order they print. floats: the pages plugin's moved figures ({page, pos, where, top, bottom,
// wide, under: where the text printed under it carries on, when text is printed above it too}).
export function awayFigures(doc, starts, floats, figure) {
  const out = [];
  const seen = new Set();
  for (const f of floats || []) {
    if (f.pos == null || f.pos < 0 || f.pos >= doc.content.size) continue;
    const node = doc.nodeAt(f.pos);
    if (!node || node.type !== figure || !node.attrs.id || (node.attrs.pin && !node.attrs.placeCol) || seen.has(node.attrs.id)) continue;
    const typed = typedPage(starts, f.pos);
    if (typed === f.page) continue;   // (on its own page: it stays where it's typed)
    seen.add(node.attrs.id);
    out.push({ id: node.attrs.id, pos: f.pos, size: node.nodeSize, page: f.page, typed, where: f.where === "bottom" ? "bottom" : "top",
      top: f.top ?? null, bottom: f.bottom ?? null, wide: !!f.wide, attrs: node.attrs, under: f.under ?? null });
  }
  return out.sort((a, b) => a.page - b.page || (a.where === b.where ? (a.top ?? 0) - (b.top ?? 0) : a.where === "top" ? -1 : 1));
}

// Where each band goes: with the page break into a page (its key, the page number), "head" (the first
// sheet's top) or "tail" (the last sheet's bottom). A figure at a page's top goes after the break into
// that page; at its bottom, before the break into the next page (or at the end, when there's none).
// One printed under the text that starts its page goes where that text carries on under it (its key
// "at:<id>", with at: that place). Map of key -> {top: [...], bottom: [...], at}
export function bandSlots(away, starts) {
  const known = new Set((starts || []).filter((s) => s.pos != null && s.page > 1).map((s) => s.page));
  const slots = new Map();
  const slot = (k) => { if (!slots.has(k)) slots.set(k, { top: [], bottom: [] }); return slots.get(k); };
  for (const f of away) {
    if (f.where === "top" && f.under != null) { slots.set(`at:${f.id}`, { top: [f], bottom: [], at: f.under }); continue; }
    if (f.where === "top") slot(f.page === 1 ? "head" : known.has(f.page) ? f.page : "tail").top.push(f);
    else slot(known.has(f.page + 1) ? f.page + 1 : "tail").bottom.push(f);
  }
  return slots;
}

// A band's height on the sheet, in points: the figure's printed height with its legend; before the
// pages say (or for an old render), the picture's height and room for a legend
export function bandHeightPt(f) {
  if (f.top != null && f.bottom != null && f.bottom > f.top) return Math.round((f.bottom - f.top) * 10) / 10;
  const a = f.attrs || {};
  const h = Math.max(10, (a.height || 60) - (a.cropTop || 0) - (a.cropBottom || 0));
  return Math.round((h * 72 / 25.4 + 48) * 10) / 10;
}

// The picture in a thumbnail of any width, cropped as the figure is: the box's height as a share of
// its width, and the picture's width and offsets as shares of the box's width (CSS percentages: a
// margin's percentage is of the width, top and left alike)
export function thumbGeometry(a) {
  const W = a.width || 80, H = a.height || 0;
  const c = { top: a.cropTop || 0, bottom: a.cropBottom || 0, left: a.cropLeft || 0, right: a.cropRight || 0 };
  const w = Math.max(1, W - c.left - c.right);
  const h = H ? Math.max(1, H - c.top - c.bottom) : null;
  const pct = (v) => `${Math.round((v / w) * 100000) / 1000}%`;
  return { ratio: h ? h / w : null, imgWidth: pct(W), marginLeft: `-${pct(c.left)}`, marginTop: `-${pct(c.top)}` };
}

// The moved figure the selection is in or on (it opens where it's typed), if any
export function openAway(away, sel) {
  for (const f of away) if (sel.from >= f.pos && sel.to <= f.pos + f.size) return f.id;
  return null;
}

// A figure opening or closing changes the text's length above what's being typed: the text being
// worked on kept still on screen. FigureView notes where what follows it was before the change
// (resized: next, top); straight after the view is drawn (app.js baseDispatch: after ProseMirror has
// kept its own idea of the scroll position, before anything scrolls on purpose, as a jump does), the
// scroller moves so what follows the lowest such figure above the cursor is back where it was.
// showing: the change scrolled to the cursor on purpose (typing, a jump). Its scroll moved what follows the
// figure too, and putting that back undid it: the page went back to where it had been, pages away from
// the legend being typed in (21 Dec 2026). So the text is put back only where the cursor stays in view.
export const resized = [];

export function keepPlace(view, scroller, showing = false) {
  if (!resized.length) return;
  const list = resized.splice(0);
  if (!scroller) return;
  const sel = view.state.selection;
  let low = null, lowPos = -1;
  for (const r of list) {
    if (!r.dom.isConnected) continue;
    let pos;
    try { pos = r.getPos(); } catch { continue; }
    if (pos == null || pos + r.size > sel.from || pos <= lowPos) continue;   // (only those wholly above the cursor)
    low = r; lowPos = pos;
  }
  if (!low) return;
  const now = low.next && low.next.isConnected ? low.next.getBoundingClientRect().top : low.dom.getBoundingClientRect().bottom;
  const shift = now - low.top;
  if (Math.abs(shift) < 1) return;
  const was = scroller.scrollTop;
  scroller.scrollTop += shift;
  if (!showing) return;
  const c = view.coordsAtPos(sel.head, 1), r = scroller.getBoundingClientRect();
  if (c.top < r.top || c.bottom > r.bottom) scroller.scrollTop = was;
}

// The desk beside the sheets: room on the left for the pictures, their width the same on screen at
// any zoom (narrower in a narrow window); none when no figure is away
export const PANE_PX = 196, PANE_NARROW_PX = 148, PANE_GAP_PX = 22;

export function paneWidth(scrollerWidth) {
  return scrollerWidth <= 1180 ? PANE_NARROW_PX : PANE_PX;
}
