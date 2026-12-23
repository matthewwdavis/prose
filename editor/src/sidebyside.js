// Side by Side (Review ▸ Side by Side; Review ▸ Compare… ▸ side by side; File ▸ History… ▸ Compare…):
// a document's tracked changes read as two versions next to each other, the older on the left as it
// was and the newer on the right as it is. What was removed is lit on the left, what was added on
// the right; each paragraph sits level with its counterpart, with blank space where one side has
// nothing. A paragraph that moved is shown as moved, each place a link to the other. Read only:
// accepting and rejecting happen in the tracked view, one button away.
//
// Both sides are the same document (the comparison compare.js makes, or any document with tracked
// changes), each drawn without the other's changes, so the two can never disagree with the tracked
// view. 1. what differs (no DOM: tested in node); 2. the two panes.

import { EditorState, Plugin, PluginKey } from "prosemirror-state";
import { EditorView, Decoration, DecorationSet } from "prosemirror-view";
import { keyOf, similarity, lcs } from "./compare.js";

const KINDS = ["deletion", "insertion"];
const changeOf = (node) => node.marks.find((m) => KINDS.includes(m.type.name)) || null;
// (someone's new words that someone else struck out are in neither version)
const inNeither = (node) => KINDS.every((k) => node.marks.some((m) => m.type.name === k));
const norm = (s) => s.replace(/\s+/g, " ").trim();
const textOf = (n) => n.textBetween(0, n.content.size, " ", " ");
const wordCount = (n) => { const t = norm(textOf(n)); return t ? t.split(" ").length : 0; };

// 1. What differs
// ---------------------------------------------------------------------------------------------
const NEVER_MOVED = new Set(["table_row", "table_cell", "table_header", "page_break", "toc", "credit_block"]);
const OBJECTS = new Set(["figure", "table_figure", "math_display"]);
const MOVE_WORDS = 4;        // a block this long (or a figure, table, equation) can be "moved"
const MOVE_ALIKE = 0.6;      // moved and edited: at least this alike
const MOVE_ALIKE_WORDS = 8;
const MOVE_PAIRS = 40000;    // (more deleted × inserted blocks than this: only exact moves are looked for)
const WORD_CELLS = 4e6;

// A textblock's inline content as words, spaces, punctuation and objects, each with its place
function pieces(block, pos) {
  const out = [];
  block.forEach((child, offset) => {
    const at = pos + 1 + offset;
    if (!child.isText) { out.push({ key: `${child.type.name}|${JSON.stringify(child.attrs)}|${child.textContent}`, from: at, to: at + child.nodeSize }); return; }
    const re = /\s+|\p{L}+(?:['’]\p{L}+)*|\p{N}+|[^\s\p{L}\p{N}]/gu;
    let m;
    while ((m = re.exec(child.text))) out.push({ key: /^\s+$/.test(m[0]) ? " " : m[0], from: at + m.index, to: at + m.index + m[0].length });
  });
  return out;
}

// Two versions of a paragraph that aren't in the same place (one replaced by the other, or moved
// and edited): the words only the older has and the words only the newer has, as ranges in the
// document. null: nothing to say (too long to compare, or nothing in common)
export function wordRanges(a, aPos, b, bPos) {
  if (!a.isTextblock || !b.isTextblock) return null;
  const pa = pieces(a, aPos), pb = pieces(b, bPos);
  if (pa.length * pb.length > WORD_CELLS) return null;
  const pairs = lcs(pa, pb, (x, y) => x.key === y.key);
  if (!pairs || !pairs.some(([i]) => pa[i].key !== " ")) return null;
  const rest = (list, kept) => {
    const out = [];
    list.forEach((p, i) => {
      if (kept.has(i)) return;
      const last = out[out.length - 1];
      if (last && last[1] === p.from) last[1] = p.to; else out.push([p.from, p.to]);
    });
    // (a space on its own between kept words isn't worth lighting)
    return out.filter(([from, to]) => !(to - from === 1 && list.some((p) => p.from === from && p.key === " ")));
  };
  return { old: rest(pa, new Set(pairs.map(([i]) => i))), new: rest(pb, new Set(pairs.map(([, j]) => j))) };
}

// A document's tracked changes as the differences between two versions:
//   blocks    whole blocks only one version has: {pos, size, node, kind, paired, moved}
//               paired: the block of the other version shown beside it (a paragraph rewritten)
//               moved:  the same block's other place
//   changed   paragraphs both versions have, with words changed: {pos, size}
//   pairs     [{old, new}]: blocks shown beside each other (positions)
//   moves     [{old, new, exact}]
//   words     {old: [[from, to]], new: [...]}: words to light inside paired and moved paragraphs
//   stops     the differences in reading order, for Previous and Next and the overview:
//               {kind: "removed" | "added" | "changed" | "moved", at, from, to, old, new}
export function differences(doc) {
  const blocks = [], changed = [], runs = [];
  doc.descendants((node, pos) => {
    if (node.isInline) return false;
    if (inNeither(node)) return false;
    const mark = changeOf(node);
    if (mark) { blocks.push({ pos, size: node.nodeSize, node, kind: mark.type.name, paired: null, moved: null }); return false; }
    if (!node.isTextblock) return true;
    let run = null, any = false;
    node.forEach((child, offset) => {
      const m = changeOf(child);
      const at = pos + 1 + offset;
      if (inNeither(child)) { if (run && run.to === at) run.to += child.nodeSize; return; }
      if (!m) { run = null; return; }
      any = true;
      if (run && run.to === at) run.to = at + child.nodeSize;
      else { run = { from: at, to: at + child.nodeSize, block: pos, del: false, ins: false }; runs.push(run); }
      run[m.type.name === "deletion" ? "del" : "ins"] = true;
    });
    if (any) changed.push({ pos, size: node.nodeSize });
    return false;
  });

  // Moves: a block deleted in one place and inserted in another, the same (first) or nearly
  const dels = blocks.filter((b) => b.kind === "deletion"), inss = blocks.filter((b) => b.kind === "insertion");
  const movable = (b) => !NEVER_MOVED.has(b.node.type.name) && (OBJECTS.has(b.node.type.name) || wordCount(b.node) >= MOVE_WORDS);
  const moves = [];
  const move = (d, i, exact) => { d.moved = i; i.moved = d; moves.push({ old: d.pos, new: i.pos, exact }); };
  const byKey = new Map();
  for (const d of dels) if (movable(d)) { const k = keyOf(d.node); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(d); }
  for (const i of inss) {
    if (!movable(i)) continue;
    const list = byKey.get(keyOf(i.node));
    const d = list && list.find((x) => !x.moved);
    if (d) move(d, i, true);
  }
  // (moved and changed: a long enough paragraph, list or table most of whose words are the same; a
  // figure with the same picture, whatever its legend says now)
  const isFigure = (b) => b.node.type.name === "figure" && !!b.node.attrs.asset;
  const long = (b) => !b.moved && movable(b) && (isFigure(b) || (b.node.type.name !== "figure" && wordCount(b.node) >= MOVE_ALIKE_WORDS));
  const likeness = (d, i) => (isFigure(d) || isFigure(i) ? (isFigure(d) && isFigure(i) && d.node.attrs.asset === i.node.attrs.asset ? 1 : 0) : similarity(d.node, i.node));
  const dl = dels.filter(long), il = inss.filter(long);
  if (dl.length * il.length <= MOVE_PAIRS) {
    // (blocks next to each other in one run of changes are a rewrite, shown beside each other below)
    const index = new Map(blocks.map((b, k) => [b, k]));
    const sameRun = (x, y) => {
      const [lo, hi] = [Math.min(index.get(x), index.get(y)), Math.max(index.get(x), index.get(y))];
      for (let k = lo; k < hi; k++) if (blocks[k].pos + blocks[k].size !== blocks[k + 1].pos) return false;
      return true;
    };
    for (const i of il) {
      let best = null, score = MOVE_ALIKE;
      for (const d of dl) {
        if (d.moved || d.node.type !== i.node.type || sameRun(d, i)) continue;
        const s = likeness(d, i);
        if (s >= score && (!best || s > score)) { best = d; score = s; }
      }
      if (best) move(best, i, false);
    }
  }
  moves.sort((a, b) => a.new - b.new);

  // Pairs: in a run of blocks next to each other, deleted ones directly followed by inserted ones
  // (or the other way round) are shown beside each other, the last of the first group with the
  // first of the second, in order, so every row stays level
  const pairs = [];
  const alike = (x, y) => (x.node.isTextblock && y.node.isTextblock) || x.node.type === y.node.type;
  let k = 0;
  while (k < blocks.length) {
    // (groups of one kind, next to each other, none of them moved)
    const groups = [];
    let end = k;
    for (;;) {
      const b = blocks[end];
      const last = groups[groups.length - 1];
      if (b.moved) groups.push(null);
      else if (last && last[0].kind === b.kind) last.push(b);
      else groups.push([b]);
      if (end + 1 < blocks.length && b.pos + b.size === blocks[end + 1].pos) end++; else break;
    }
    for (let g = 0; g + 1 < groups.length; g++) {
      const first = groups[g], second = groups[g + 1];
      if (!first || !second) continue;
      const free = [];
      for (let t = first.length - 1; t >= 0 && !first[t].paired; t--) free.unshift(first[t]);
      let n = Math.min(free.length, second.length);
      const fits = (count) => { for (let t = 0; t < count; t++) if (!alike(free[free.length - count + t], second[t])) return false; return true; };
      while (n > 0 && !fits(n)) n--;
      for (let t = 0; t < n; t++) {
        const x = free[free.length - n + t], y = second[t];
        x.paired = y; y.paired = x;
        const [d, i] = x.kind === "deletion" ? [x, y] : [y, x];
        pairs.push({ old: d.pos, new: i.pos });
      }
    }
    k = end + 1;
  }

  // Words to light inside paragraphs shown beside their other version, or moved and edited
  const words = { old: [], new: [] };
  const light = (d, i) => {
    // (a figure: its legend's words)
    const legend = d.node.type.name === "figure" && i.node.type.name === "figure";
    const got = legend ? wordRanges(d.node.firstChild, d.pos + 1, i.node.firstChild, i.pos + 1) : wordRanges(d.node, d.pos, i.node, i.pos);
    if (!got) return;
    words.old.push(...got.old); words.new.push(...got.new);
  };
  for (const d of dels) {
    if (d.paired && similarity(d.node, d.paired.node) >= 0.3) light(d, d.paired);
    else if (d.moved && keyOf(d.node) !== keyOf(d.moved.node)) light(d, d.moved);
  }

  const stops = [];
  for (const r of runs) stops.push({ kind: r.del && r.ins ? "changed" : r.del ? "removed" : "added", at: r.from, from: r.from, to: r.to, block: r.block, old: r.del ? r.from : null, new: r.ins ? r.from : null });
  for (const b of blocks) {
    if (b.moved) { if (b.kind === "insertion") stops.push({ kind: "moved", at: b.pos, from: b.pos, to: b.pos + b.size, old: b.moved.pos, new: b.pos }); continue; }
    if (b.paired) { if (b.kind === "deletion") stops.push({ kind: "changed", at: Math.min(b.pos, b.paired.pos), from: b.pos, to: b.pos + b.size, old: b.pos, new: b.paired.pos }); continue; }
    stops.push({ kind: b.kind === "deletion" ? "removed" : "added", at: b.pos, from: b.pos, to: b.pos + b.size, old: b.kind === "deletion" ? b.pos : null, new: b.kind === "insertion" ? b.pos : null });
  }
  stops.sort((a, b) => a.at - b.at);
  return { blocks, changed, pairs, moves, words, stops };
}

// "3 of 12 differences", "1 difference", "No differences"
export function countLabel(current, total) {
  if (!total) return "No differences";
  const noun = total === 1 ? "difference" : "differences";
  return current == null ? `${total} ${noun}` : `${current + 1} of ${total} ${noun}`;
}

// The stop after (dir 1) or before (dir -1) the current one (null: none yet, so the first below
// the top of what's showing, given as `from`), going round at the ends
export function stepFrom(current, dir, total, from = 0) {
  if (!total) return null;
  if (current == null) return dir > 0 ? Math.min(from, total - 1) % total : (Math.min(from, total) - 1 + total) % total;
  return (current + dir + total) % total;
}

// 2. The two panes
// ---------------------------------------------------------------------------------------------
const decoKey = new PluginKey("side-by-side");
const decoPlugin = () => new Plugin({
  key: decoKey,
  state: { init: () => DecorationSet.empty, apply: (tr, old) => tr.getMeta(decoKey) || old },
  props: { decorations: (state) => decoKey.getState(state) },
});

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// host: the element it fills. o:
//   doc()                 the document with its tracked changes
//   names                 {old, new}: what each side is called
//   plugins()             the editor's own drawing plugins (numbers, labels), made new for a pane
//   nodeViews             the editor's node views, for reading only
//   ready(view)           optional: a pane's view just made (the reference list given to it)
//   dress(el)             optional: the page's fonts and sizes put on the element that holds the panes
//   tracked()             the button back to the tracked view
//   keyLabel(keys)        optional: a shortcut as this system writes it
export class SideBySide {
  constructor(host, o) {
    this.o = o;
    this.current = null;
    this.heights = new Map();   // a block's position -> the height both sides give it
    const keys = o.keyLabel || ((k) => k);
    this.el = document.createElement("div");
    this.el.className = "sbs";
    this.el.tabIndex = -1;
    this.el.innerHTML = `<div class="sbs-bar">
        <button type="button" class="sbs-back" data-act="tracked" title="Back to the document with these differences as tracked changes, to accept or reject them (Esc)">Tracked Changes</button>
        <span class="sbs-nav">
          <button type="button" data-act="prev" title="Previous difference (${esc(keys("⌥↑"))})">Previous</button>
          <button type="button" data-act="next" title="Next difference (${esc(keys("⌥↓"))})">Next</button>
          <span class="sbs-count" aria-live="polite"></span>
        </span>
        <span class="sbs-legend"><span><i class="sbs-key sbs-key-del"></i>Removed</span><span><i class="sbs-key sbs-key-ins"></i>Added</span><span class="sbs-legend-moved"><i class="sbs-key sbs-key-moved"></i>Moved</span></span>
      </div>
      <div class="sbs-body">
        <div class="sbs-scroll"><div class="sbs-cols"><div class="sbs-head sbs-head-old"></div><div class="sbs-head sbs-head-new"></div><div class="sbs-pane sbs-old"></div><div class="sbs-pane sbs-new"></div></div></div>
        <div class="sbs-strip" title="Where the differences are: click to go there"><div class="sbs-marks"></div><div class="sbs-window"></div></div>
      </div>`;
    host.appendChild(this.el);
    const q = (s) => this.el.querySelector(s);
    this.scroller = q(".sbs-scroll"); this.cols = q(".sbs-cols"); this.strip = q(".sbs-strip");
    this.marks = q(".sbs-marks"); this.windowBox = q(".sbs-window"); this.count = q(".sbs-count");
    q(".sbs-head-old").innerHTML = `<b>Older</b> ${esc(o.names.old)}`;
    q(".sbs-head-new").innerHTML = `<b>Newer</b> ${esc(o.names.new)}`;
    if (o.dress) o.dress(this.cols);
    this.views = { old: this.pane(q(".sbs-old")), new: this.pane(q(".sbs-new")) };

    this.el.addEventListener("click", (e) => {
      const act = e.target.closest("button[data-act]");
      if (act) { e.preventDefault(); return this.act(act.dataset.act); }
      const go = e.target.closest("[data-sbs-go]");
      if (go) { e.preventDefault(); return this.showPlace(Number(go.dataset.sbsStop), go.dataset.sbsGo); }
      const stop = e.target.closest("[data-sbs-stop]");
      if (!stop || !window.getSelection().isCollapsed) return null;
      const i = Number(stop.dataset.sbsStop), s = this.diff.stops[i];
      // (a moved paragraph clicked: to its other place)
      if (s && s.kind === "moved") return this.showPlace(i, e.target.closest(".sbs-old") ? "new" : "old");
      return this.select(i, false);
    });
    this.el.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); this.act("tracked"); }
      else if (e.altKey && e.key === "ArrowDown") { e.preventDefault(); this.act("next"); }
      else if (e.altKey && e.key === "ArrowUp") { e.preventDefault(); this.act("prev"); }
    });
    this.scroller.addEventListener("scroll", () => this.placeWindow(), { passive: true });
    this.strip.addEventListener("mousedown", (e) => this.stripPress(e));
    // (the window made wider or narrower: lines wrap anew, so the rows are measured again; a
    // picture arriving: its row's height)
    this.width = 0;
    this.resizer = new ResizeObserver(() => { const w = this.cols.clientWidth; if (w !== this.width) { this.width = w; this.levelSoon(); } else this.placeWindow(); });
    this.resizer.observe(this.scroller);
    this.cols.addEventListener("load", () => this.levelSoon(), true);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => this.el.isConnected && this.levelSoon());
    this.refresh();
    this.el.focus({ preventScroll: true });
  }

  pane(place) {
    const view = new EditorView(place, {
      state: EditorState.create({ doc: this.o.doc(), plugins: [...this.o.plugins(), decoPlugin()] }),
      nodeViews: this.o.nodeViews,
      editable: () => false,
      attributes: { spellcheck: "false", "aria-readonly": "true" },
      // (read only, and nothing in it opens an editor of its own: no double-click on a citation or equation)
      handleDoubleClickOn: () => true,
      handleDOMEvents: { dragstart: (_v, e) => { e.preventDefault(); return true; } },
    });
    if (this.o.ready) this.o.ready(view);
    return view;
  }

  // The document changed (a change accepted from the menus while this shows): drawn again
  refresh() {
    const doc = this.o.doc();
    for (const v of Object.values(this.views)) {
      if (v.state.doc.eq(doc)) continue;
      v.updateState(EditorState.create({ doc, plugins: v.state.plugins }));
      if (this.o.ready) this.o.ready(v);
    }
    this.doc = doc;
    this.diff = differences(doc);
    if (this.current != null && this.current >= this.diff.stops.length) this.current = null;
    this.el.classList.toggle("sbs-none", !this.diff.stops.length);
    this.el.classList.toggle("sbs-no-moves", !this.diff.moves.length);
    for (const b of this.el.querySelectorAll("[data-act=prev], [data-act=next]")) b.disabled = !this.diff.stops.length;
    this.level();
  }

  // Everything drawn on the text: what's removed, added, moved; the rows' heights; the current one
  decorations(heights) {
    const { blocks, changed, moves, words, stops } = this.diff;
    const decos = [];
    const stopOf = new Map();
    stops.forEach((s, i) => { stopOf.set(s.from, i); if (s.old != null) stopOf.set(s.old, i); if (s.new != null) stopOf.set(s.new, i); });
    const style = (pos) => (heights.has(pos) ? { style: `min-height: ${heights.get(pos)}px` } : {});
    for (const b of blocks) {
      const cls = ["sbs-block", b.kind === "deletion" ? "sbs-del" : "sbs-ins"];
      if (b.paired) cls.push("sbs-paired");
      if (b.moved) cls.push("sbs-moved");
      const i = stopOf.get(b.pos);
      if (i === this.current) cls.push("sbs-current");
      decos.push(Decoration.node(b.pos, b.pos + b.size, { class: cls.join(" "), "data-sbs-stop": String(i), ...style(b.pos) }));
    }
    for (const c of changed) decos.push(Decoration.node(c.pos, c.pos + c.size, { class: "sbs-changed", ...style(c.pos) }));
    stops.forEach((s, i) => {
      if (s.block == null) return;
      decos.push(Decoration.inline(s.from, s.to, { class: i === this.current ? "sbs-run sbs-current" : "sbs-run", "data-sbs-stop": String(i) }));
    });
    for (const [from, to] of words.old) decos.push(Decoration.inline(from, to, { class: "sbs-word sbs-word-old" }));
    for (const [from, to] of words.new) decos.push(Decoration.inline(from, to, { class: "sbs-word sbs-word-new" }));
    // A moved paragraph's other place: a note in the blank space across from it
    moves.forEach((m) => {
      const i = stopOf.get(m.new);
      const down = m.new > m.old;
      const note = (side, text) => () => {
        const el = document.createElement("div");
        el.className = `sbs-note sbs-note-${side}`;
        el.contentEditable = "false";
        el.innerHTML = `<button type="button" data-sbs-stop="${i}" data-sbs-go="${side === "old" ? "old" : "new"}">${esc(text)}</button>`;
        return el;
      };
      // (in the older version's blank space at the new place; in the newer's at the old place)
      decos.push(Decoration.widget(m.new, note("old", down ? "Moved here from above ↑" : "Moved here from below ↓"), { side: -1, key: `sbs-o-${m.old}-${m.new}`, ignoreSelection: true }));
      decos.push(Decoration.widget(m.old, note("new", down ? "Moved down ↓" : "Moved up ↑"), { side: -1, key: `sbs-n-${m.old}-${m.new}`, ignoreSelection: true }));
    });
    return DecorationSet.create(this.doc, decos);
  }

  draw(heights) {
    const set = this.decorations(heights);
    for (const v of Object.values(this.views)) v.dispatch(v.state.tr.setMeta(decoKey, set));
  }

  // Rows made level: a paragraph whose two versions take different numbers of lines gets the
  // taller one's height on both sides (measured with no heights set, then set)
  level() {
    clearTimeout(this.levelTimer);
    const top = this.scroller.scrollTop;
    this.draw(new Map());
    this.fitFigures();
    const heights = new Map();
    const h = (side, pos) => { const dom = this.views[side].nodeDOM(pos); return dom && dom.getBoundingClientRect ? dom.getBoundingClientRect().height : 0; };
    const even = (oldPos, newPos) => {
      const a = h("old", oldPos), b = h("new", newPos);
      if (Math.abs(a - b) < 0.5) return;
      const most = Math.ceil(Math.max(a, b));
      heights.set(oldPos, most); heights.set(newPos, most);
    };
    for (const c of this.diff.changed) even(c.pos, c.pos);
    for (const p of this.diff.pairs) even(p.old, p.new);
    this.heights = heights;
    if (heights.size) this.draw(heights);
    this.scroller.scrollTop = top;
    this.drawStrip();
    this.count.textContent = countLabel(this.current, this.diff.stops.length);
  }

  // A picture wider than its side is drawn smaller, whole (the editor gives it its printed size)
  fitFigures() {
    for (const clip of this.cols.querySelectorAll(".figure-clip")) {
      clip.style.zoom = "";
      const room = clip.parentElement.clientWidth, width = clip.offsetWidth;
      if (room > 0 && width > room) clip.style.zoom = String(room / width);
    }
  }

  levelSoon() { clearTimeout(this.levelTimer); this.levelTimer = setTimeout(() => this.el.isConnected && this.level(), 60); }

  // Where a difference is drawn (the side that shows it): its box, or null
  box(i, side = null) {
    const sides = side ? [side] : ["old", "new"];
    for (const s of sides) {
      for (const el of this.views[s].dom.querySelectorAll(`[data-sbs-stop="${i}"]:not(button)`)) {
        if (getComputedStyle(el).visibility === "hidden") continue;
        const r = el.getBoundingClientRect();
        if (r.height > 0) return r;
      }
    }
    return null;
  }

  // A place's distance down the whole text, in pixels
  yOf(rect) { return rect.top - this.cols.getBoundingClientRect().top; }

  drawStrip() {
    const total = this.cols.scrollHeight || 1;
    this.marks.textContent = "";
    this.diff.stops.forEach((s, i) => {
      const r = this.box(i);
      if (!r) return;
      const mark = document.createElement("div");
      mark.className = `sbs-mark sbs-mark-${s.kind}${i === this.current ? " sbs-current" : ""}`;
      mark.dataset.stop = String(i);
      mark.style.top = `${(this.yOf(r) / total) * 100}%`;
      mark.style.height = `max(3px, ${(r.height / total) * 100}%)`;
      this.marks.appendChild(mark);
    });
    this.placeWindow();
  }

  placeWindow() {
    const total = this.scroller.scrollHeight || 1;
    this.windowBox.style.top = `${(this.scroller.scrollTop / total) * 100}%`;
    this.windowBox.style.height = `${Math.min(100, (this.scroller.clientHeight / total) * 100)}%`;
  }

  stripPress(e) {
    e.preventDefault();
    const mark = e.target.closest(".sbs-mark");
    if (mark) return this.select(Number(mark.dataset.stop));
    const to = (y) => {
      const r = this.strip.getBoundingClientRect();
      this.scroller.scrollTop = ((y - r.top) / r.height) * this.scroller.scrollHeight - this.scroller.clientHeight / 2;
    };
    to(e.clientY);
    const move = (ev) => to(ev.clientY);
    const up = () => { document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up); };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
    return null;
  }

  scrollToBox(r) {
    if (!r) return;
    const view = this.scroller.getBoundingClientRect();
    const room = Math.max(40, Math.min(view.height * 0.3, view.height - r.height - 20));
    this.scroller.scrollTop += r.top - view.top - room;
  }

  // A difference made the current one: lit on both sides and, unless it was clicked, brought into view
  select(i, scroll = true) {
    if (i == null || !this.diff.stops[i]) return;
    this.current = i;
    this.draw(this.heights);
    for (const m of this.marks.children) m.classList.toggle("sbs-current", Number(m.dataset.stop) === i);
    this.count.textContent = countLabel(i, this.diff.stops.length);
    if (scroll) this.scrollToBox(this.box(i));
  }

  // A moved paragraph's place in the older ("old") or newer version, brought into view
  showPlace(i, side) {
    this.select(i, false);
    this.scrollToBox(this.box(i, side));
  }

  act(what) {
    if (what === "tracked") return this.o.tracked();
    const total = this.diff.stops.length;
    if (!total) return null;
    // (none chosen yet: Next is the first difference at or below the top of what's showing)
    let from = 0;
    if (this.current == null) {
      const top = this.scroller.getBoundingClientRect().top;
      from = total;
      for (let i = 0; i < total; i++) { const r = this.box(i); if (r && r.bottom > top + 4) { from = i; break; } }
      if (what === "next" && from === total) from = 0;
    }
    return this.select(stepFrom(this.current, what === "next" ? 1 : -1, total, from));
  }

  destroy() {
    clearTimeout(this.levelTimer);
    this.resizer.disconnect();
    for (const v of Object.values(this.views)) v.destroy();
    this.el.remove();
  }
}
