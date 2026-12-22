// Page breaks in the editor, where the typeset pages break: dotted lines in Draft, separate
// sheets of paper in Print Layout. Positions come from each render (render.py) and move with
// the text until the next one. Each page's start may also name the figure or table printed first
// on it (float: one moved to the page's top from where it sits in the text), and the figures moved
// to another page say which (floats), so a figure's page is the one it prints on. On a two-column
// template's pages, where each page's second column starts is marked too (cols).

import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { awayFigures, bandSlots, bandHeightPt, thumbGeometry, openAway } from "./awayfigs.js";
import { pressOnMark, arrowPastMark, browserLean, midText } from "./breakcaret.js";

export const pagesKey = new PluginKey("pages");

function widget(page, mode, bands = null, opts = {}) {
  const el = document.createElement("div");
  el.className = `pb pb-${mode}`;
  el.contentEditable = "false";
  el.dataset.page = page;
  if (mode === "print") {
    el.innerHTML = '<div class="pb-filler"></div><div class="pb-bottom"></div><div class="pb-gap"></div><div class="pb-top"></div>';
    // (moved figures printed at the bottom of the page above, and at the top of the page below: awayfigs.js)
    if (bands) {
      el.querySelector(".pb-bottom").before(...bands.bottom.map((f) => band(f, opts)));
      el.append(...bands.top.map((f) => band(f, opts)));
    }
  } else {
    el.innerHTML = `<span>Page ${page}</span>`;
  }
  return el;
}

// Print Layout: where a moved figure prints on its page's sheet, an outlined band of its printed
// height ("Fig. 2 prints here"), with its picture in the desk beside the sheet (awayfigs.js)
function band(f, opts) {
  const label = (opts.label && opts.label(f.id)) || "Figure";
  const el = document.createElement("div");
  el.className = `pb-band pb-band-${f.where}`;
  el.dataset.id = f.id;
  el.dataset.page = f.page;
  el.style.height = `${bandHeightPt(f)}pt`;
  el.title = `${label} prints here, at the ${f.where} of page ${f.page}. It's typed on page ${f.typed}: click to go to it, or drag it to another place.`;
  const text = document.createElement("div");
  text.className = "pb-band-text";
  const b = document.createElement("b");
  b.textContent = label;
  const typed = document.createElement("span");
  typed.textContent = ` · typed on page ${f.typed}`;
  text.append(b, " prints here", typed);
  const thumb = document.createElement("div");
  thumb.className = "pb-thumb";
  const cap = document.createElement("div");
  cap.className = "pb-thumb-cap";
  const cb = document.createElement("b");
  cb.textContent = label;
  cap.append(cb, ` · ${f.where} of page ${f.page}`);
  const clip = document.createElement("div");
  clip.className = "pb-thumb-clip";
  const g = thumbGeometry(f.attrs || {});
  if (g.ratio) clip.style.aspectRatio = `1 / ${g.ratio.toFixed(4)}`;
  const src = opts.thumb ? opts.thumb(f.attrs || {}) : "";
  if (src) {
    const img = document.createElement("img");
    img.draggable = false;
    img.alt = "";
    Object.assign(img.style, { width: g.imgWidth, marginLeft: g.marginLeft, marginTop: g.marginTop });
    img.src = src;
    clip.appendChild(img);
  }
  thumb.append(cap, clip);
  // (beside the sheet, the band's height: the picture stays in view while the band is scrolled through)
  const rail = document.createElement("div");
  rail.className = "pb-rail";
  rail.appendChild(thumb);
  el.append(text, rail);
  return el;
}

// The first sheet's top and the last sheet's bottom, when a moved figure prints there
function edgeWidget(kind, bands, opts) {
  const el = document.createElement("div");
  el.className = `pb-edge pb-${kind}`;
  el.contentEditable = "false";
  if (kind === "tail") el.innerHTML = '<div class="pb-filler"></div>';
  el.append(...(kind === "tail" ? bands.bottom : bands.top).map((f) => band(f, opts)));
  return el;
}

const bandKey = (bands) => (bands ? [...bands.top, ...bands.bottom].map((f) => `${f.id}:${f.where}:${f.page}:${f.typed}:${bandHeightPt(f)}:${f.attrs && f.attrs.asset}`).join(",") : "");

// Where a two-column page's second column starts (one sheet per printed page, its text in one column
// as you type: a light dashed line marks the column's start)
function columnMark(page) {
  const el = document.createElement("div");
  el.className = "pb-col";
  el.contentEditable = "false";
  el.dataset.page = page;
  el.innerHTML = "<span>Column 2</span>";
  return el;
}

// Whether pages' starts are drawn: always in Print Layout (the sheets themselves); in Pages Beside, the
// dotted lines, unless View ▸ Break Markers is off (marks), which leaves out the "Column 2" lines
// in both. The pages stay as they are: only the marks go
const shows = (mode, marks) => marks || mode === "print";

// lean: the place of a page's or column's start where the cursor is drawn at the end of the line
// above the mark, not at the start of the line below (breakcaret.js): its mark goes after the cursor
function build(doc, starts, mode, cols = [], away = [], opts = {}, lean = null, marks = true) {
  const max = doc.content.size;
  const decos = [];
  const slots = bandSlots(away, starts);
  // (a figure printed under the text that starts its page: where that text carries on under it)
  for (const [k, bands] of slots) {
    if (!String(k).startsWith("at:") || bands.at == null) continue;
    decos.push(Decoration.widget(Math.min(Math.max(bands.at, 0), max), () => edgeWidget("mid", bands, opts),
      { side: -1, key: `pb-${k}-${bandKey(bands)}`, ignoreSelection: true }));
  }
  for (const kind of ["head", "tail"]) {
    const bands = slots.get(kind);
    if (!bands) continue;
    decos.push(Decoration.widget(kind === "head" ? 0 : max, () => edgeWidget(kind, bands, opts),
      { side: kind === "head" ? -2 : 2, key: `pb-${kind}-${bandKey(bands)}`, ignoreSelection: true }));
  }
  for (const c of marks ? cols : []) {
    if (c.pos == null) continue;
    const pos = Math.min(Math.max(c.pos, 0), max), leans = pos === lean;
    decos.push(Decoration.widget(pos, () => columnMark(c.page), { side: leans ? 1 : -1, key: `pc${c.page}${leans ? "-lean" : ""}`, ignoreSelection: true }));
  }
  for (const s of shows(mode, marks) ? starts : []) {
    if (s.page <= 1 || s.pos == null) continue;
    let pos = Math.min(Math.max(s.pos, 0), max);
    // (a page that starts with a chapter from a paper starts before its band, not inside it)
    const $p = doc.resolve(pos);
    if ($p.depth >= 1 && $p.parent.type.name === "paper_chapter" && $p.parentOffset === 0) pos = $p.before($p.depth);
    const bands = mode === "print" ? slots.get(s.page) : null, leans = pos === lean;
    decos.push(Decoration.widget(pos, () => widget(s.page, mode, bands, opts),
      { side: leans ? 1 : -1, key: `pb${s.page}-${mode}-${bandKey(bands)}${leans ? "-lean" : ""}`, ignoreSelection: true }));
  }
  return DecorationSet.create(doc, decos);
}

// A lean kept only while the cursor is at that place, alone, and a page or column starts there
export function keptLean(lean, selection, starts, cols, doc) {
  if (lean == null || !selection.empty || selection.head !== lean) return null;
  if (!starts.some((s) => s.page > 1 && s.pos === lean) && !cols.some((c) => c.pos === lean)) return null;
  return lean > 0 && lean < doc.content.size && midText({ doc }, lean) ? lean : null;
}

// The lean once a render has said where pages and columns start: as it was; and a start that lands on the
// cursor itself, where there was no mark before, leans too, so the cursor stays at the end of the line
// it's on (21 Dec 2026: it was drawn below the new mark, and hopped down a line, or to the next sheet, and
// back as the pages caught up with the typing)
export function renderLean(value, selection, starts, cols, doc) {
  const at = selection.empty ? selection.head : null;
  const marked = (list, page = 0) => list.some((s) => s.pos === at && s.page > page);
  const fresh = at != null && !marked(value.starts, 1) && !marked(value.cols);
  return keptLean(value.lean ?? (fresh ? at : null), selection, starts, cols, doc);
}

// A page's or column's start carried through the changes made since its render was asked for: steps,
// [{mapping, lean}], lean the place the cursor leaned at before that change. Text typed at a start goes
// after it (on its page), but typed where the cursor leaned it went on the line above: the start moves on
// past it, as the mark on screen did (apply, below)
export function carryStart(pos, steps) {
  for (const { mapping, lean } of steps) pos = mapping.map(pos, pos === lean ? 1 : -1);
  return pos;
}

// Where a page or its second column starts now, as a render says it (render.py _layout): s.id, a block's
// place when the render was sent (none: the first page's start, the document's top; else not known), and
// the offset in its text (positions: each block's characters' places); with s.after, past that block:
// pages of what isn't in the text (the references, the figures repeated at the end). Carried through the
// changes made since (steps). doc: the document as it was sent
export function startPos(s, positions, steps, doc = null) {
  if (s.id == null) return s.page === 1 ? 0 : null;
  let pos = s.id;
  const node = s.after && doc && s.id < doc.content.size ? doc.nodeAt(s.id) : null;
  if (node) pos = s.id + node.nodeSize;
  else if (s.offset && positions.has(s.id)) {
    const arr = positions.get(s.id);
    if (arr.length) pos = arr[Math.min(s.offset, arr.length - 1)];
  }
  return carryStart(pos, steps);
}

// A transaction that says which place leans (null: none)
export const withLean = (tr, pos) => tr.setMeta(pagesKey, { lean: pos });

// opts (Print Layout's moved figures, awayfigs.js): label(id), a figure's label ("Fig. 2"); thumb(attrs),
// its picture's address; pick(id), a click on its band or picture beside the sheet;
// marks(): whether the page and column marks are drawn (View ▸ Break Markers)
export function pagesPlugin(onLayout, opts = {}) {
  const awayOf = (doc, starts, floats, mode) => (mode === "print" ? awayFigures(doc, starts, floats, doc.type.schema.nodes.figure) : []);
  const awaySig = (away) => away.map((f) => `${f.id}@${f.page}:${f.typed}`).join(",");
  return new Plugin({
    key: pagesKey,
    state: {
      init: () => ({ starts: [], floats: [], cols: [], away: [], mode: "print", marks: opts.marks ? opts.marks() : true, lean: null, deco: DecorationSet.empty }),
      apply(tr, value, old, state) {
        const meta = tr.getMeta(pagesKey);
        if (meta) {
          const starts = meta.starts ?? value.starts;
          const floats = meta.floats ?? (meta.starts ? [] : value.floats);
          const cols = meta.cols ?? (meta.starts ? [] : value.cols);
          const mode = meta.mode ?? value.mode;
          const away = awayOf(state.doc, starts, floats, mode);
          const marks = meta.marks ?? value.marks;
          const lean = !shows(mode, marks) ? null : meta.starts && !("lean" in meta) ? renderLean(value, state.selection, starts, cols, state.doc)
            : keptLean("lean" in meta ? meta.lean : value.lean, state.selection, starts, cols, state.doc);
          return { starts, floats, cols, away, mode, marks, lean, deco: build(state.doc, starts, mode, cols, away, opts, lean, marks) };
        }
        if (tr.docChanged) {
          const map = (p, assoc) => (p == null ? null : tr.mapping.map(p, assoc));
          // (text typed where the cursor leans goes on the line above the mark: the mark moves on with it)
          const at = (p) => map(p, p != null && p === value.lean ? 1 : -1);
          const next = {
            ...value,
            starts: value.starts.map((s) => ({ ...s, pos: at(s.pos), ...(s.float != null ? { float: map(s.float, 1) } : {}) })),
            floats: value.floats.map((f) => ({ ...f, pos: map(f.pos, 1), ...(f.under != null ? { under: map(f.under, -1) } : {}) })),
            cols: value.cols.map((c) => ({ ...c, pos: at(c.pos) })),
          };
          const moved = value.lean == null ? null : map(value.lean, 1);
          next.lean = keptLean(moved, state.selection, next.starts, next.cols, state.doc);
          // (a figure kept here, deleted or now typed on the page it prints on: its band goes at once)
          next.away = awayOf(state.doc, next.starts, next.floats, value.mode);
          next.deco = awaySig(next.away) === awaySig(value.away) && next.lean === moved ? value.deco.map(tr.mapping, tr.doc)
            : build(state.doc, next.starts, value.mode, next.cols, next.away, opts, next.lean, value.marks);
          return next;
        }
        // (the cursor moved off a leaning place: its mark goes back to drawing the cursor below it)
        if (tr.selectionSet && value.lean != null) {
          const lean = keptLean(value.lean, state.selection, value.starts, value.cols, state.doc);
          if (lean !== value.lean) return { ...value, lean, deco: build(state.doc, value.starts, value.mode, value.cols, value.away, opts, lean, value.marks) };
        }
        return value;
      },
    },
    props: {
      // (the moved figures out of the text's flow, but the one selected or being typed in: open where it's typed)
      decorations: (state) => {
        const value = pagesKey.getState(state);
        if (!value.away.length) return value.deco;
        const open = openAway(value.away, state.selection);
        const marks = value.away.filter((f) => f.id !== open).map((f) => Decoration.node(f.pos, f.pos + f.size, { class: "fig-away" },
          { away: { page: f.page, where: f.where, typed: f.typed } }));
        return marks.length ? value.deco.add(state.doc, marks) : value.deco;
      },
      handleDOMEvents: {
        mousedown: (view, e) => {
          const b = e.target && e.target.closest ? e.target.closest(".pb-band") : null;
          // (a press on a mark or in the gap round it: the cursor on the nearer line, breakcaret.js)
          if (!b) return pressOnMark(view, e, withLean);
          if (!opts.pick || e.button !== 0) return false;
          e.preventDefault();
          opts.pick(b.dataset.id);
          return true;
        },
      },
      // (↑ and ↓ next to a mark: to the next line of text, not past it)
      handleKeyDown: (view, e) => arrowPastMark(view, e, pagesKey.getState(view.state).lean, withLean),
      // (the cursor put just before a mark by the browser (a click right of the line's end, ⌘→, →):
      // drawn there, at the end of the line above, and just after one: below it again)
      createSelectionBetween: (view, $anchor, $head) => {
        if ($anchor.pos !== $head.pos) return null;
        const want = browserLean(view);
        if (want === undefined) return null;
        const pos = $head.pos, target = want ? pos : null;
        if ((pagesKey.getState(view.state).lean ?? null) === target) return null;
        const apply = () => {
          const sel = view.state.selection, now = pagesKey.getState(view.state).lean ?? null;
          if (!view.isDestroyed && sel.empty && sel.head === pos && now !== target) view.dispatch(withLean(view.state.tr, target));
        };
        // (not while the mouse is down: the mark isn't redrawn under a drag)
        if (view.input && view.input.mouseDown) document.addEventListener("mouseup", () => setTimeout(apply, 0), { once: true, capture: true });
        else setTimeout(apply, 0);
        return null;
      },
    },
    view: () => ({ update: (view) => onLayout(view) }),
  });
}

// The page a moved figure's band at a point on screen prints on (a sheet whose text is only that
// figure has no text to say which page it is), else null
export function bandPageAt(x, y) {
  const el = typeof document !== "undefined" ? document.elementFromPoint(x, y) : null;
  const b = el && el.closest ? el.closest(".pb-band") : null;
  return b ? Number(b.dataset.page) : null;
}

// The moved figures out of the text's flow just now (awayfigs.js awayFigures)
export function awayNow(state) {
  return (pagesKey.getState(state) || {}).away || [];
}

// Which page a position is on: the last page starting at or before it; in a figure (or table) the
// pages moved to another page, that page
export function pageAt(state, pos) {
  const { starts, floats, lean } = pagesKey.getState(state);
  for (const f of floats || []) {
    if (f.pos == null || pos < f.pos) continue;
    const n = f.pos < state.doc.content.size ? state.doc.nodeAt(f.pos) : null;
    if (n && pos < f.pos + n.nodeSize) return f.page;
  }
  let page = 1;
  // (leaning at a page's start, the cursor is still at the end of the page above)
  for (const s of starts) if (s.pos != null && (s.pos < pos || (s.pos === pos && pos !== lean)) && s.page > page) page = s.page;
  return page;
}

// Print Layout: pad each sheet out to a full page, so sheets are the same height
export function equalizeSheets(view, pageContentPx, zoom) {
  const root = view.dom;
  const breaks = [...root.querySelectorAll(".pb-print")];
  let start = root.getBoundingClientRect().top + parseFloat(getComputedStyle(root).paddingTop) * zoom;
  // (a moved figure's band at a sheet's bottom sits under the filler: the room it takes is the page's)
  const bottomBands = (el) => [...el.querySelectorAll(":scope > .pb-band-bottom")].reduce((t, b) => t + b.getBoundingClientRect().height / zoom, 0);
  for (const el of breaks) {
    const filler = el.querySelector(".pb-filler");
    filler.style.height = "0px";
    const used = (el.getBoundingClientRect().top - start) / zoom;
    filler.style.height = `${Math.max(0, pageContentPx - used - bottomBands(el))}px`;
    start = el.querySelector(".pb-top").getBoundingClientRect().bottom;
  }
  // The last sheet too
  const tail = root.querySelector(".pb-tail");
  if (tail) {
    const filler = tail.querySelector(".pb-filler");
    filler.style.height = "0px";
    const used = (tail.getBoundingClientRect().top - start) / zoom;
    filler.style.height = `${Math.max(0, pageContentPx - used - bottomBands(tail))}px`;
    root.style.setProperty("--last-filler", "0px");
    return;
  }
  const end = root.getBoundingClientRect().bottom - parseFloat(getComputedStyle(root).paddingBottom) * zoom;
  const lastUsed = (end - start) / zoom;
  root.style.setProperty("--last-filler", `${Math.max(0, pageContentPx - lastUsed)}px`);
}
