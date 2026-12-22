// A figure dragged on the typeset pages (the pane of Pages Beside, or View ▸ Typeset Pages) or in Print
// Layout: the places it can go show as dashed outlines while it's dragged, the one under the pointer filled
// and named, and letting go there gives it that position (figureplace.js, as Position on Page does). Between
// two paragraphs a line shows instead: let go there, it's kept Here, typed at that place. Escape, or letting
// go off the pages or back on the figure itself, changes nothing.
//
// FigureDrag: what a drag does on either. What differs (how a press finds the figure, the sheets, where
// the text's paragraphs start on them) is each one's own: PageFigureDrag, SheetFigureDrag.
import { schema } from "./schema.js";
import { pageAt, awayNow } from "./pages.js";
import { placeLimits, placeOf, partAt, columnsOf, gapsOf, hereWhy } from "./figureplace.js";
import { thumbGeometry } from "./awayfigs.js";

const N = schema.nodes;
const START = 5;   // (px moved before a press is a drag, not a click on the page)
const NEAR = 9;    // (px from the place between two paragraphs that means it, inside an outline)
const WIDE = 40;   // (and outside the outlines, where nothing else is meant)

// The places a figure can go on a page, in points from its top left: [{where, col, rect: [x0, top, x1,
// bottom], zone: [...] (where the pointer means it)}]. size: [w, h]; margins: [top, bottom, left, right];
// half: the middle, on two-column pages; columns: whether a column is the figure's to choose; blocked: ends taken by
// a title ("top"); height: the figure's own, to draw it as tall
export function spotsOn(size, margins, half, { columns = false, blocked = null, height = 120 } = {}) {
  const [w, h] = size, [mt, mb, ml, mr] = margins;
  const tall = Math.min(Math.max(height, 30), (h - mt - mb) * 0.48);
  const cols = columns && half ? [["left", ml, half - 6, 0, half], ["right", half + 6, w - mr, half, w]] : [["", ml, w - mr, 0, w]];
  const out = [];
  for (const [col, x0, x1, z0, z1] of cols) {
    const ends = ["top", "bottom"].filter((e) => e !== blocked);
    for (const where of ends) {
      const rect = where === "top" ? [x0, mt, x1, mt + tall] : [x0, h - mb - tall, x1, h - mb];
      const zone = ends.length === 1 ? [z0, 0, z1, h] : where === "top" ? [z0, 0, z1, h / 2] : [z0, h / 2, z1, h];
      out.push({ where, col, rect, zone });
    }
  }
  return out;
}

// The place under a point on the page (points from its top left), or null
export function spotAt(spots, x, y) {
  return spots.find((s) => x >= s.zone[0] && x <= s.zone[2] && y >= s.zone[1] && y <= s.zone[3]) || null;
}

// What a point on a sheet means: a spot (spotsOn), or a gap between two blocks ({pos, y, x0, x1}, in the
// sheet's units), or null. The gap when the pointer is by it: NEAR px inside an outline, WIDE outside them
// (only NEAR where the figure can't be: allowed(gap)). In the page's top and bottom margins, always that
// end of the page. px: a screen pixel in the sheet's units; body: [top, bottom] of its text
export function placeUnder(spots, gaps, x, y, { px = 1, body = [0, Infinity], allowed = () => true } = {}) {
  const spot = spotAt(spots, x, y);
  if (y < body[0] || y > body[1]) return spot;
  let gap = null;
  for (const g of gaps) if (x >= g.x0 && x <= g.x1 && (!gap || Math.abs(g.y - y) < Math.abs(gap.y - y))) gap = g;
  if (!gap) return spot;
  const outlined = spots.some((s) => x >= s.rect[0] && x <= s.rect[2] && y >= s.rect[1] && y <= s.rect[3]);
  const reach = (outlined || !allowed(gap) ? NEAR : WIDE) * px;
  return Math.abs(gap.y - y) <= reach ? gap : spot;
}

// The place between two blocks that a block's mark on the pages is at: its own start, or that of the list or
// quote it's first in (gaps: a Set of gapsOf); null when it's inside one
export function gapAt(doc, pos, gaps) {
  if (pos < 0 || pos > doc.content.size) return null;
  if (gaps.has(pos)) return pos;
  const $p = doc.resolve(pos);
  for (let d = $p.depth, at = pos; d > 0 && at === $p.start(d); d--) {
    at = $p.before(d);
    if (gaps.has(at)) return at;
  }
  return null;
}

export function inBox(b, x, y, half) {
  return y >= b.top && y <= b.bottom && (!half || b.wide || (x > half) === (b.x > half));
}

// The pages a figure can go on, and the ones whose top has a title: {from, to, why (for the pages before),
// tops: Set}. pageOf(pos): the page a place in the text is on. A guide for the drag: the pages, once
// typeset with it, have the last word (placing.py), and say so in the figure's note
export function pagesFor(doc, pos, journal, pageOf) {
  const node = doc.nodeAt(pos), id = node && node.attrs.id;
  let supp = null, ref = null;
  doc.forEach((n, p) => { if (n.type === N.supplement) supp = { from: p, to: p + n.nodeSize }; });
  const inSupp = !!supp && pos > supp.from && pos < supp.to;
  doc.descendants((n, p) => { if (ref === null && n.type === N.xref && n.attrs.target === id) ref = p; return ref === null; });
  const first = inSupp ? pageOf(supp.from + 1) : 1;
  const last = Math.max(first, pageOf(Math.max(1, (inSupp ? supp.to : supp ? supp.from : doc.content.size) - 1)));
  const tops = new Set();
  const two = !inSupp && columnsOf(journal);
  if (inSupp || (!two && doc.firstChild && doc.firstChild.type === N.title && doc.firstChild.textContent.trim())) tops.add(first);
  if (journal && journal.thesis) doc.forEach((n, p) => { if (n.type === N.heading && n.attrs.level === 1) tops.add(pageOf(p + 1)); });
  let from = first, why = "";
  const at = ref === null || (inSupp && ref < supp.from) ? first : pageOf(ref);
  if (at > from) { from = Math.min(at, last); why = `The text first mentions it on page ${at}`; }
  // (two columns: the figure's part of the document is the columns, not what follows them)
  let to = last;
  if (two && partAt(doc, pos, journal) === "body") {
    doc.forEach((n, p) => { if (n.type === N.heading && p > pos && to === last && partAt(doc, p, journal) === "end") to = Math.max(from, pageOf(Math.max(1, p - 1))); });
  }
  return { from, to, why: why || (inSupp ? "Before the supplement starts" : ""), after: inSupp ? "Past the last page" : supp || to < last ? "Past the end of its part of the document" : "Past the last page", tops };
}

const spotName = (s, page) => `Page ${page}, ${s.where}${s.col ? ` ${s.col}` : ""}`;
const inside = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
const pct = (v, of) => `${((v / of) * 100).toFixed(3)}%`;

class FigureDrag {
  // el: what takes the press; scroller: what scrolls along near its top and bottom
  constructor(app, el, scroller) {
    this.app = app;
    this.el = el;
    this.scroller = scroller;
    this.now = null;
    el.addEventListener("pointerdown", (e) => this.press(e));
    // (the click that ends a drag isn't a click on the page)
    el.addEventListener("click", (e) => { if (this.ended && performance.now() - this.ended < 400) { e.stopPropagation(); e.preventDefault(); this.ended = 0; } }, true);
    this.onMove = (e) => this.move(e);
    this.onUp = (e) => this.drop(e);
    this.onKey = (e) => { if (e.key === "Escape" && this.now) { e.preventDefault(); e.stopPropagation(); this.cancel(); } };
    this.onLost = () => this.cancel();
  }

  press(e) {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || this.now) return;
    const hit = this.under(e.clientX, e.clientY, e.target);
    if (!hit) return;
    this.now = { ...hit, doc: this.app.view.state.doc, id: hit.node.attrs.id, x: e.clientX, y: e.clientY, active: false, place: null, sheets: [], here: new Map() };
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointercancel", this.onLost);
    window.addEventListener("blur", this.onLost);
    window.addEventListener("keydown", this.onKey, true);
  }

  // The drag begins: every page's places outlined, the figure's picture under the pointer
  begin() {
    const d = this.now, app = this.app;
    const limits = placeLimits(d.doc, d.pos, app.journal());
    if (limits.off) { app.flash(limits.off); this.finish(); return false; }
    d.active = true;
    d.limits = limits;
    d.pages = pagesFor(d.doc, d.pos, app.journal(), (pos) => pageAt(app.view.state, pos));
    document.body.classList.add("figure-dragging");
    this.lay();
    d.ghost = document.createElement("div");
    d.ghost.className = "figure-ghost";
    this.drawGhost(d);
    d.tip = document.createElement("div");
    d.tip.className = "figure-drag-tip";
    document.body.append(d.ghost, d.tip);
    return true;
  }

  // The places marked on each sheet (sheets(): [{page, host (its element), size, margins, half, height
  // (the figure's own), gaps}], in units of the sheet's own)
  lay() {
    const d = this.now;
    d.sheets = this.sheets(d);
    for (const s of d.sheets) {
      s.ok = s.page >= d.pages.from && s.page <= d.pages.to;
      s.spots = s.ok ? spotsOn(s.size, s.margins, s.half, { columns: d.limits.columns, blocked: d.pages.tops.has(s.page) ? "top" : null, height: s.height }) : [];
      for (const p of s.spots) p.mark = this.mark(s, "figure-spot", p.rect);
      if (!s.ok) s.host.classList.add("no-figure");
    }
    d.place = null;
  }

  mark(s, name, [x0, y0, x1, y1]) {
    const m = document.createElement("div"), [w, h] = s.size;
    m.className = name;
    Object.assign(m.style, { left: pct(x0, w), top: pct(y0, h), width: pct(x1 - x0, w), ...(y1 > y0 ? { height: pct(y1 - y0, h) } : {}) });
    s.host.appendChild(m);
    return m;
  }

  unlay() {
    const d = this.now;
    for (const s of d.sheets) {
      for (const p of s.spots) p.mark.remove();
      s.host.classList.remove("no-figure");
    }
    if (d.line) d.line.remove();
    d.line = null;
    d.sheets = [];
  }

  // Why it can't be kept Here between two blocks, or "" (asked once for each)
  whyNot(gap) {
    const { doc, pos, here } = this.now;
    if (!here.has(gap.pos)) here.set(gap.pos, hereWhy(doc, pos, gap.pos, this.app.journal()));
    return here.get(gap.pos);
  }

  move(e) {
    const d = this.now;
    if (!d) return;
    if (!d.active) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < START) return;
      if (!this.begin()) return;
    }
    e.preventDefault();
    d.last = [e.clientX, e.clientY];
    if (!this.follow()) return;
    this.scrollAt();
  }

  // The picture and its words at the pointer, the place under it filled
  follow() {
    const d = this.now, [x, y] = d.last;
    if (this.app.view.state.doc !== d.doc) { this.cancel(); return false; }   // (the text changed under it)
    Object.assign(d.ghost.style, { left: `${x - d.grab[0]}px`, top: `${y - d.grab[1]}px` });
    const s = inside(this.scroller.getBoundingClientRect(), x, y) ? d.sheets.find((q) => inside(q.host.getBoundingClientRect(), x, y)) : null;
    let at = null, home = this.home(d, s, x, y);
    if (s && !home) {
      const r = s.host.getBoundingClientRect(), px = s.size[1] / r.height;
      at = placeUnder(s.spots, s.gaps, (x - r.left) * (s.size[0] / r.width), (y - r.top) * px,
        { px, body: [s.margins[0], s.size[1] - s.margins[1]], allowed: (g) => !this.whyNot(g) });
    }
    const gap = at && at.pos != null ? at : null, why = gap ? this.whyNot(gap) : "";
    // (kept Here already, at this very place)
    if (gap && !why && gap.pos >= d.pos && gap.pos <= d.pos + d.node.nodeSize) {
      const p = placeOf(d.node.attrs);
      if (p.where === "here" && !p.col) { home = true; at = null; }
    }
    if (d.place !== at) {
      if (d.place && d.place.mark) d.place.mark.classList.remove("on");
      if (at && at.mark) at.mark.classList.add("on");
      if (d.line) d.line.remove();
      d.line = gap && at ? this.mark(s, `figure-here${why ? " no" : ""}`, [gap.x0, gap.y, gap.x1, gap.y]) : null;
      d.ghost.classList.toggle("faint", !!d.line);
    }
    d.place = at;
    d.why = why;
    d.page = s ? s.page : null;
    d.tip.textContent = home ? "Where it is now" : !s ? "Off the pages: nothing changes" : why ? `Not here. ${why}` : at && gap ? `Here, on page ${s.page}`
      : at ? spotName(at, s.page) : s.page < d.pages.from ? `Not page ${s.page}. ${d.pages.why}` : `Not page ${s.page}. ${d.pages.after}`;
    d.tip.classList.toggle("no", !at || !!why);
    const w = d.tip.offsetWidth;
    Object.assign(d.tip.style, { left: `${Math.min(x + 16, window.innerWidth - w - 8)}px`, top: `${Math.min(y + 18, window.innerHeight - 30)}px` });
    return true;
  }

  // Near the pages' top or bottom on screen, they scroll along
  scrollAt() {
    const d = this.now;
    if (!d || d.scrolling) return;
    const step = () => {
      if (this.now !== d || !d.active) return;
      const pr = this.scroller.getBoundingClientRect(), y = d.last[1], x = d.last[0], near = 48;
      const by = x < pr.left || x > pr.right ? 0 : y < pr.top + near ? y - (pr.top + near) : y > pr.bottom - near ? y - (pr.bottom - near) : 0;
      if (!by) { d.scrolling = 0; return; }
      const was = this.scroller.scrollTop;
      this.scroller.scrollTop += Math.max(-24, Math.min(24, by / 3));
      if (this.scroller.scrollTop !== was && !this.follow()) return;
      d.scrolling = setTimeout(step, 16);
    };
    d.scrolling = setTimeout(step, 16);
  }

  drop(e) {
    const d = this.now;
    if (!d) return;
    if (!d.active) {   // (a click: the page's own)
      this.finish();
      if (d.click) d.click();
      return;
    }
    d.last = [e.clientX, e.clientY];
    if (!this.follow()) return;
    const { place, page, pos, limits, why } = d;
    this.finish();
    if (!place) return;
    if (why) this.app.flash(why);
    else if (place.pos != null) this.app.placeHere(pos, place.pos);
    else this.app.setPosition(pos, { where: place.where, page, ...(limits.columns ? { col: place.col } : { col: "" }) });
  }

  cancel() {
    const was = this.now && this.now.active;
    this.finish();
    if (was) this.app.flash("The figure stays where it was");
  }

  finish() {
    const d = this.now;
    if (!d) return;
    clearTimeout(d.scrolling);
    if (d.active) this.ended = performance.now();
    this.unlay();
    this.now = null;
    if (d.ghost) d.ghost.remove();
    if (d.tip) d.tip.remove();
    this.gone?.();
    document.body.classList.remove("figure-dragging");
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointercancel", this.onLost);
    window.removeEventListener("blur", this.onLost);
    window.removeEventListener("keydown", this.onKey, true);
  }
}

// On a Preview (panes.js): the typeset pages, in points from each one's top left
export class PageFigureDrag extends FigureDrag {
  constructor(preview, app) {
    super(app, preview.el, preview.el);
    this.preview = preview;
    this.figures = [];
    preview.el.addEventListener("pointermove", (e) => { if (!this.now) this.hover(e); });
    preview.el.addEventListener("dragstart", (e) => { if (e.target.closest(".preview-page")) e.preventDefault(); });
  }

  // The pages typeset again: where each figure and table is on them (render.py "figures"), their margins,
  // where each block of the text starts ("places")
  update(res) {
    this.figures = res.figures || [];
    this.places = res.places || [];
    this.sheet = res.sheet || null;   // ({margins, half, sizes: points})
    if (this.now && this.now.active) this.cancel();   // (the pages changed under it)
  }

  // The figure under a point on screen: {box (its page's element), b (its box), pos, node}, or null
  under(x, y, target) {
    const box = target && target.closest && target.closest(".preview-page");
    const map = this.app.pageMap;
    if (!box || !this.sheet || !map || map.rev !== this.preview.rev) return null;
    const i = Number(box.dataset.index), p = this.point(box, x, y);
    const b = p && this.figures.find((f) => f.page === i + 1 && inBox(f, p[0], p[1], this.sheet.half));
    if (!b) return null;
    const doc = this.app.view.state.doc, pos = map.mapping.map(b.id, 1);
    const node = pos < doc.content.size ? doc.nodeAt(pos) : null;
    return node && node.type === N.figure ? { box, b, pos, node } : null;
  }

  point(box, x, y) {
    const r = box.getBoundingClientRect(), size = this.sheet && this.sheet.sizes[Number(box.dataset.index)];
    return size && r.width ? [((x - r.left) / r.width) * size[0], ((y - r.top) / r.height) * size[1]] : null;
  }

  hover(e) {
    const box = e.target.closest && e.target.closest(".preview-page");
    const hit = this.under(e.clientX, e.clientY, e.target);
    const can = !!hit && !placeLimits(this.app.view.state.doc, hit.pos, this.app.journal()).off;
    if (this.over && this.over !== box) { this.over.classList.remove("over-figure"); this.over.removeAttribute("title"); }
    this.over = box || null;
    if (!box) return;
    box.classList.toggle("over-figure", can);
    if (can) box.title = "Drag the figure to the top or bottom of a page, to a column, or between two paragraphs. Click to go to it in the text";
    else box.removeAttribute("title");
  }

  sheets(d) {
    const { half, margins, sizes } = this.sheet, gaps = this.gaps(d.doc);
    return [...this.preview.list.children].map((host) => {
      const page = Number(host.dataset.index) + 1;
      return { page, host, size: sizes[page - 1], margins, half, height: d.b.bottom - d.b.top, gaps: gaps.get(page) || [] };
    }).filter((s) => s.size);
  }

  // Page -> the places between two blocks on it
  gaps(doc) {
    const known = new Set(gapsOf(doc)), { half, margins, sizes } = this.sheet, seen = new Set(), out = new Map();
    for (const [id, page, col, y] of this.places) {
      const pos = gapAt(doc, this.app.pageMap.mapping.map(id, 1), known), w = sizes[page - 1]?.[0];
      if (pos == null || seen.has(pos) || !w) continue;
      seen.add(pos);
      if (!out.has(page)) out.set(page, []);
      out.get(page).push({ pos, y, x0: col === 1 ? half + 6 : margins[2], x1: col === 0 ? half - 6 : w - margins[3] });
    }
    return out;
  }

  // (still on itself: let go there, nothing changes)
  home(d, s, x, y) {
    if (!s || s.page !== d.b.page) return false;
    const p = this.point(s.host, x, y);
    return inBox(d.b, p[0], p[1], this.sheet.half);
  }

  // Its own picture, cut from the page's, a little see-through
  drawGhost(d) {
    const r = d.box.getBoundingClientRect(), size = this.sheet.sizes[Number(d.box.dataset.index)];
    const { half, margins } = this.sheet, sx = r.width / size[0], sy = r.height / size[1];
    const x0 = half && !d.b.wide ? (d.b.x > half ? half : margins[2]) : margins[2], x1 = half && !d.b.wide && d.b.x <= half ? half : size[0] - margins[3];
    const src = d.box.querySelector("img").src;
    Object.assign(d.ghost.style, { width: `${(x1 - x0) * sx}px`, height: `${(d.b.bottom - d.b.top) * sy}px`,
      backgroundImage: src ? `url("${src}")` : "", backgroundSize: `${r.width}px ${r.height}px`, backgroundPosition: `${-x0 * sx}px ${-d.b.top * sy}px` });
    d.grab = [d.x - r.left - x0 * sx, d.y - r.top - d.b.top * sy];
  }
}

// In Print Layout: the figure's picture in the text is what's taken hold of (its legend and the line of
// sizes under it stay text), or, for one printed on another page, its band there and the picture beside
// it (pages.js). The sheets are the editor's own, each a box in a layer over the page, in screen pixels:
// nothing is put in the editor's text
export class SheetFigureDrag extends FigureDrag {
  // picture(attrs): the address of a figure's picture
  constructor(app, picture) {
    super(app, app.view.dom, app.scroller);
    this.picture = picture;
    app.view.dom.addEventListener("pointerover", (e) => this.hover(e));
  }

  // The figure whose picture, band or picture beside its sheet a press is on: {from (what's pressed), pos, node}
  under(x, y, target) {
    const { view } = this.app;
    if (!document.body.classList.contains("layout-print") || !view.editable || !target.closest) return null;
    const band = target.closest(".pb-band"), art = target.closest(".figure-art"), dom = art && art.closest(".prose-figure");
    if (!band && (!dom || dom.classList.contains("cropping"))) return null;
    const id = (band || dom).dataset.id;
    let pos = null;
    if (band) pos = awayNow(view.state).find((f) => f.id === id)?.pos ?? null;
    else view.state.doc.descendants((n, p) => { if (n.type === N.figure && n.attrs.id === id && view.nodeDOM(p) === dom) pos = p; return pos === null && !n.isTextblock; });
    const node = pos === null ? null : view.state.doc.nodeAt(pos);
    // (one deleted with Track Changes on is on no page)
    if (!node || node.type !== N.figure || node.marks.some((m) => m.type.name === "deletion")) return null;
    return { from: band ? target.closest(".pb-thumb") || band : dom, pos, node };
  }

  hover(e) {
    const art = !this.now && e.target.closest && e.target.closest(".figure-art"), hit = art && this.under(e.clientX, e.clientY, art);
    if (!art) return;
    const can = !!hit && !placeLimits(this.app.view.state.doc, hit.pos, this.app.journal()).off;
    art.classList.toggle("over-figure", can);
    if (can) art.title = "Drag the figure to the top or bottom of a page, to a column, or between two paragraphs";
    else art.removeAttribute("title");
  }

  // A click on a band is known when it's let go, not dragged (run: what it does; at once when no press was seen)
  clicked(run) {
    if (this.now) this.now.click = run; else run();
  }

  // The pages typeset again, or the sheets laid out again: the places drawn where they are now
  relay() {
    const d = this.now;
    if (!d || !d.active) return;
    if (this.app.view.state.doc !== d.doc) { this.cancel(); return; }
    this.unlay();
    d.pages = pagesFor(d.doc, d.pos, this.app.journal(), (pos) => pageAt(this.app.view.state, pos));
    this.lay();
    this.follow();
  }

  sheets(d) {
    const { view } = this.app, page = this.app.el.page, root = view.dom.getBoundingClientRect(), base = page.getBoundingClientRect(), p = this.app.journal().page;
    if (!this.layer) { this.layer = document.createElement("div"); this.layer.id = "figure-drop-layer"; }
    page.appendChild(this.layer);
    const k = root.width / p.width_mm, margins = [p.margin_mm.top * k, p.margin_mm.bottom * k, p.margin_mm.left * k, p.margin_mm.right * k];
    const breaks = [...view.dom.querySelectorAll(".pb-print")].map((el) => ({ page: Number(el.dataset.page),
      bottom: el.querySelector(".pb-bottom").getBoundingClientRect().bottom, top: el.querySelector(".pb-top").getBoundingClientRect().top }));
    const out = [{ page: 1, top: root.top }, ...breaks].map((b, i) => ({ page: b.page, top: b.top, bottom: breaks[i] ? breaks[i].bottom : root.bottom }));
    const art = d.from.querySelector(".figure-clip, .pb-thumb-clip"), height = d.node.attrs.height ? d.node.attrs.height * k : art ? art.getBoundingClientRect().height : 120;
    const gaps = this.gaps(d.doc, out);
    return out.filter((s) => s.bottom > s.top).map((s) => {
      const host = document.createElement("div");
      host.className = "figure-sheet";
      host.dataset.page = s.page;
      Object.assign(host.style, { left: pct(root.left - base.left, base.width), top: pct(s.top - base.top, base.height),
        width: pct(root.width, base.width), height: pct(s.bottom - s.top, base.height) });
      this.layer.appendChild(host);
      return { page: s.page, host, size: [root.width, s.bottom - s.top], margins, half: columnsOf(this.app.journal()) ? root.width / 2 : null, height,
        gaps: gaps.filter((g) => g.sheet === s).map((g) => ({ pos: g.pos, y: g.y - s.top, x0: margins[2], x1: root.width - margins[3] })) };
    });
  }

  // The places between two blocks, on screen: midway between the one above and the one below; with a page's
  // end between them, under the one and over the other
  gaps(doc, sheets) {
    const { view } = this.app, out = [];
    const box = (pos, node) => {
      const el = node && view.nodeDOM(pos), r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      return r && r.height ? r : null;
    };
    const sheetOf = (y) => sheets.find((s) => y >= s.top && y <= s.bottom);
    for (const pos of gapsOf(doc)) {
      const $p = doc.resolve(pos), a = $p.nodeBefore && box(pos - $p.nodeBefore.nodeSize, $p.nodeBefore), b = $p.nodeAfter && box(pos, $p.nodeAfter);
      const above = a && a.bottom, below = b && b.top, up = a && sheetOf(above), down = b && sheetOf(below);
      if (up && up === down) out.push({ pos, sheet: up, y: (above + below) / 2 });
      else {
        if (up) out.push({ pos, sheet: up, y: above + 4 });
        if (down) out.push({ pos, sheet: down, y: below - 4 });
      }
    }
    return out;
  }

  home(d, s, x, y) {
    return d.from.isConnected && inside(d.from.getBoundingClientRect(), x, y);
  }

  gone() {
    if (this.layer) { this.layer.textContent = ""; this.layer.remove(); }
  }

  unlay() {
    super.unlay();
    if (this.layer) this.layer.textContent = "";
  }

  // Its picture, small, so the places under it show
  drawGhost(d) {
    const a = d.node.attrs, g = thumbGeometry(a), src = this.picture(a);
    const seen = d.from.querySelector(".figure-clip, .pb-thumb-clip"), r = (seen || d.from).getBoundingClientRect();
    const ratio = g.ratio || r.height / (r.width || 1) || 1, w = Math.min(r.width || 200, 200, 200 / ratio), h = w * ratio;
    Object.assign(d.ghost.style, { width: `${w}px`, height: `${h}px` });
    if (src) {
      const img = document.createElement("img");
      img.alt = "";
      Object.assign(img.style, { width: g.imgWidth, marginLeft: g.marginLeft, marginTop: g.marginTop });
      img.src = src;
      d.ghost.appendChild(img);
    }
    // (held where it was taken hold of)
    const f = (v) => Math.max(0, Math.min(1, v || 0));
    d.grab = [f((d.x - r.left) / r.width) * w, f((d.y - r.top) / r.height) * h];
  }
}
