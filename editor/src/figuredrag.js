// A figure dragged on the typeset pages (the pane of Pages Beside, or View ▸ Typeset Pages): the places
// it can go show as dashed outlines while it's dragged, the one under the pointer filled and named, and
// letting go there gives it that position (figureplace.js, as Position on Page does). Escape, or letting
// go off the pages or back on the figure itself, changes nothing.
import { schema } from "./schema.js";
import { pageAt } from "./pages.js";
import { placeLimits, partAt, columnsOf } from "./figureplace.js";

const N = schema.nodes;
const START = 5;   // (px moved before a press is a drag, not a click on the page)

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

// The drag itself, on a Preview (panes.js)
export class FigureDrag {
  constructor(preview, app) {
    this.preview = preview;
    this.app = app;
    this.figures = [];
    this.now = null;
    const el = preview.el;
    el.addEventListener("pointerdown", (e) => this.press(e));
    el.addEventListener("pointermove", (e) => { if (!this.now) this.hover(e); });
    el.addEventListener("dragstart", (e) => { if (e.target.closest(".preview-page")) e.preventDefault(); });
    // (the click that ends a drag isn't a click on the page)
    el.addEventListener("click", (e) => { if (this.ended && performance.now() - this.ended < 400) { e.stopPropagation(); e.preventDefault(); this.ended = 0; } }, true);
    this.onMove = (e) => this.move(e);
    this.onUp = (e) => this.drop(e);
    this.onKey = (e) => { if (e.key === "Escape" && this.now) { e.preventDefault(); e.stopPropagation(); this.cancel(); } };
    this.onLost = () => this.cancel();
  }

  // The pages typeset again: where each figure and table is on them (render.py "figures"), their margins
  update(res) {
    this.figures = res.figures || [];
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
    if (can) box.title = "Drag the figure to the top or bottom of a page, or to a column. Click to go to it in the text";
    else box.removeAttribute("title");
  }

  press(e) {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || this.now) return;
    const hit = this.under(e.clientX, e.clientY, e.target);
    if (!hit) return;
    this.now = { ...hit, id: hit.node.attrs.id, x: e.clientX, y: e.clientY, active: false, spot: null };
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointercancel", this.onLost);
    window.addEventListener("blur", this.onLost);
    window.addEventListener("keydown", this.onKey, true);
  }

  // The drag begins: every page's places outlined, the figure's picture under the pointer
  begin() {
    const d = this.now, app = this.app, doc = app.view.state.doc;
    const limits = placeLimits(doc, d.pos, app.journal());
    if (limits.off) { app.flash(limits.off); this.finish(); return false; }
    d.active = true;
    d.limits = limits;
    d.pages = pagesFor(doc, d.pos, app.journal(), (pos) => pageAt(app.view.state, pos));
    const list = this.preview.list, r = d.box.getBoundingClientRect(), size = this.sheet.sizes[Number(d.box.dataset.index)];
    const { half, margins } = this.sheet, sx = r.width / size[0], sy = r.height / size[1];
    document.body.classList.add("figure-dragging");
    d.marks = [];
    for (const box of list.children) {
      const page = Number(box.dataset.index) + 1, sz = this.sheet.sizes[page - 1];
      if (!sz) continue;
      const ok = page >= d.pages.from && page <= d.pages.to;
      const spots = ok ? spotsOn(sz, margins, half, { columns: limits.columns, blocked: d.pages.tops.has(page) ? "top" : null, height: d.b.bottom - d.b.top }) : [];
      for (const s of spots) {
        const m = document.createElement("div");
        m.className = "figure-spot";
        const pct = (v, of) => `${((v / of) * 100).toFixed(3)}%`;
        Object.assign(m.style, { left: pct(s.rect[0], sz[0]), top: pct(s.rect[1], sz[1]), width: pct(s.rect[2] - s.rect[0], sz[0]), height: pct(s.rect[3] - s.rect[1], sz[1]) });
        box.appendChild(m);
        s.mark = m;
        d.marks.push(m);
      }
      if (!ok) box.classList.add("no-figure");
      box.figureSpots = spots;
    }
    // (its own picture, cut from the page's, a little see-through)
    const x0 = half && !d.b.wide ? (d.b.x > half ? half : margins[2]) : margins[2], x1 = half && !d.b.wide && d.b.x <= half ? half : size[0] - margins[3];
    const g = document.createElement("div");
    g.className = "figure-ghost";
    const src = d.box.querySelector("img").src;
    Object.assign(g.style, { width: `${(x1 - x0) * sx}px`, height: `${(d.b.bottom - d.b.top) * sy}px`,
      backgroundImage: src ? `url("${src}")` : "", backgroundSize: `${r.width}px ${r.height}px`, backgroundPosition: `${-x0 * sx}px ${-d.b.top * sy}px` });
    d.grab = [d.x - r.left - x0 * sx, d.y - r.top - d.b.top * sy];
    const tip = document.createElement("div");
    tip.className = "figure-drag-tip";
    document.body.append(g, tip);
    d.ghost = g;
    d.tip = tip;
    return true;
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
    this.follow();
    this.scrollAt();
  }

  // The picture and its words at the pointer, the place under it filled
  follow() {
    const d = this.now, [x, y] = d.last;
    Object.assign(d.ghost.style, { left: `${x - d.grab[0]}px`, top: `${y - d.grab[1]}px` });
    const pr = this.preview.el.getBoundingClientRect();
    const box = x >= pr.left && x <= pr.right && y >= pr.top && y <= pr.bottom
      ? [...this.preview.list.children].find((b) => { const r = b.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; }) : null;
    const page = box ? Number(box.dataset.index) + 1 : null, p = box && this.point(box, x, y);
    // (still on itself: let go there, nothing changes)
    const home = page === d.b.page && inBox(d.b, p[0], p[1], this.sheet.half);
    const spot = box && !home ? spotAt(box.figureSpots || [], p[0], p[1]) : null;
    if (d.spot !== spot) {
      if (d.spot) d.spot.mark.classList.remove("on");
      if (spot) spot.mark.classList.add("on");
    }
    d.spot = spot;
    d.page = page;
    d.tip.textContent = spot ? spotName(spot, page) : home ? "Where it is now" : !box ? "Off the pages: nothing changes"
      : page < d.pages.from ? `Not page ${page}. ${d.pages.why}` : `Not page ${page}. ${d.pages.after}`;
    d.tip.classList.toggle("no", !spot);
    const w = d.tip.offsetWidth;
    Object.assign(d.tip.style, { left: `${Math.min(x + 16, window.innerWidth - w - 8)}px`, top: `${Math.min(y + 18, window.innerHeight - 30)}px` });
  }

  // Near the pane's top or bottom, the pages scroll along
  scrollAt() {
    const d = this.now;
    if (!d || d.scrolling) return;
    const step = () => {
      if (this.now !== d || !d.active) return;
      const pr = this.preview.el.getBoundingClientRect(), y = d.last[1], x = d.last[0], near = 48;
      const by = x < pr.left || x > pr.right ? 0 : y < pr.top + near ? y - (pr.top + near) : y > pr.bottom - near ? y - (pr.bottom - near) : 0;
      if (!by) { d.scrolling = 0; return; }
      const was = this.preview.el.scrollTop;
      this.preview.el.scrollTop += Math.max(-24, Math.min(24, by / 3));
      if (this.preview.el.scrollTop !== was) this.follow();
      d.scrolling = setTimeout(step, 16);
    };
    d.scrolling = setTimeout(step, 16);
  }

  drop(e) {
    const d = this.now;
    if (!d) return;
    if (!d.active) { this.finish(); return; }   // (a click: the page's own)
    d.last = [e.clientX, e.clientY];
    this.follow();
    const { spot, page, id, limits } = d;
    this.finish();
    if (!spot) return;
    let pos = null;
    this.app.view.state.doc.descendants((n, p) => { if (n.type === N.figure && n.attrs.id === id) pos = p; return pos === null; });
    if (pos !== null) this.app.setPosition(pos, { where: spot.where, page, ...(limits.columns ? { col: spot.col } : { col: "" }) });
  }

  cancel() {
    const was = this.now && this.now.active;
    this.finish();
    if (was) this.app.flash("The figure stays where it was");
  }

  finish() {
    const d = this.now;
    if (!d) return;
    this.now = null;
    clearTimeout(d.scrolling);
    if (d.active) this.ended = performance.now();
    for (const m of d.marks || []) m.remove();
    if (d.ghost) d.ghost.remove();
    if (d.tip) d.tip.remove();
    for (const box of this.preview.list.children) { box.classList.remove("no-figure"); delete box.figureSpots; }
    document.body.classList.remove("figure-dragging");
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointercancel", this.onLost);
    window.removeEventListener("blur", this.onLost);
    window.removeEventListener("keydown", this.onKey, true);
  }
}
