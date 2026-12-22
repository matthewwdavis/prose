// How special items look in the text: figures at true size, numbered tables and equations,
// cross-references and citations that renumber themselves, footnotes edited in place.

import { EditorView } from "prosemirror-view";
import { EditorState } from "prosemirror-state";
import { StepMap } from "prosemirror-transform";
import { keymap } from "prosemirror-keymap";
import { undo, redo } from "prosemirror-history";
import { convertLatexToMarkup } from "mathlive";
import { assetUrl } from "./rpc.js";
import { xrefLabel, citeLabel, labelStyle, numberingStyle, textPlace, suppTarget, suppLegend, suppNumber, suppSpec } from "./numbering.js";
import { legendEnd, tableEnd } from "./legends.js";
import { headingNumbers } from "./headings.js";
import { baseName } from "./paths.js";
import { SHOW_IN } from "./keys.js";
import { resized } from "./awayfigs.js";
import { AuthorBlockView } from "./authorblock.js";
import { CreditBlockView } from "./creditblock.js";
import { paintCitation, textKey } from "./citeforms.js";
import { indexHtml, entryUses } from "./indexentries.js";
import { placeOf, placeText, noteText } from "./figureplace.js";

// The views that show numbers, refreshed after every change (labels.refresh)
export const labels = {
  views: new Set(),
  nums: null,
  citeMode: "numbers",   // or "author-date": citations as author and year (app.js refreshCitationTexts)
  citeText: null,        // Map: a citation's keys ("a|b"; with its form: citeforms.js textKey) -> its text as the style writes it (HTML)
  refresh(nums) {
    this.nums = nums;
    for (const v of this.views) v.label(nums);
  },
  // Where each figure that fills the page printed, away from where it sits in the text: Map of a
  // figure's id -> {page, where: "top" | "bottom"} (from each render: render.py moved_figures)
  places: new Map(),
  // How each figure given a position came out: Map of its id -> {page, where, col, asked, note} (placing.py)
  placed: new Map(),
  refreshPlaces(places, placed = new Map()) {
    this.places = places;
    this.placed = placed;
    for (const v of this.views) if (v.renderMeta) { v.renderMeta(); if (v.renderAway) v.renderAway(); }
  },
};

export function mathMarkup(tex, display) {
  try {
    return convertLatexToMarkup(tex || "\\square", { mathstyle: display ? "displaystyle" : "textstyle" });
  } catch {
    return `<span class="math-error">${tex}</span>`;
  }
}

// A figure's, table's or data file's legend label, as its legend starts: "Fig. 1 | ", "Table 2. ",
// "Supplementary Figure 3 | ", "S1 Fig. ", "Extended Data Fig. 2 | ", Springer's "Fig. 1 " ("" with
// no number yet): what follows the number is the journal's (legends.js)
export function objectLabel(id, nums, kind) {
  const end = kind === "fig" || kind === "data" ? legendEnd() : tableEnd();
  const supp = suppTarget(id, nums);
  if (supp) return supp[1] === "??" ? "" : `${suppLegend(supp[0], supp[1])}${end}`;
  const n = (kind === "fig" ? nums.fig : nums.tbl).get(id);
  return n ? `${kind === "fig" ? labelStyle.fig : "Table"} ${n}${end}` : "";
}

// A figure's or table's label as its legend shows it: the journal's, else one set by hand, marked
// (label-own; label-off, taken out: the journal's faintly, struck through). The marks never print
// (legendlabels.js)
function ownLabel(dom, node, auto) {
  const own = node.attrs.label;
  dom.classList.toggle("label-own", own != null && own !== "");
  dom.classList.toggle("label-off", own === "");
  dom.style.setProperty("--label", JSON.stringify(own != null && own !== "" ? `${own} ` : auto));
}

// 1. Figures: the picture at its true size, a size note, and the caption to type into. Crop by
// hand as in Word: handles on the picture's edges to drag, and the millimetres to type.

// The figure being cropped by hand, if any (one at a time)
export const cropping = { view: null };

const EDGES = ["top", "bottom", "left", "right"];
const OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" };
const MIN_SHOWN = 1;   // millimetres of the picture a crop always leaves
const cropOf = (a) => ({ top: a.cropTop || 0, bottom: a.cropBottom || 0, left: a.cropLeft || 0, right: a.cropRight || 0 });
const mmText = (v) => String(Math.round(v * 100) / 100);

// (a figure that prints on another page, in Print Layout: out of the text's flow, with a slim bar
// where it's typed, open in full while it's selected or its legend typed in: pages.js, awayfigs.js)
const awaySpec = (decos) => ((decos || []).find((d) => d.spec && d.spec.away) || { spec: {} }).spec.away || null;

class FigureView {
  constructor(node, view, getPos, ctx, decos = []) {
    this.node = node; this.view = view; this.getPos = getPos; this.ctx = ctx;
    this.crop = null;   // while cropping by hand: the millimetres off each edge, and how it started
    this.dom = document.createElement("figure");
    this.dom.className = "prose-figure";
    this.art = document.createElement("div");
    this.art.className = "figure-art";
    this.art.contentEditable = "false";
    this.clip = document.createElement("div");
    this.clip.className = "figure-clip";
    this.img = document.createElement("img");
    this.img.draggable = false;
    this.clip.appendChild(this.img);
    this.art.appendChild(this.clip);
    this.meta = document.createElement("div");
    this.meta.className = "figure-meta";
    this.meta.contentEditable = "false";
    this.contentDOM = document.createElement("div");
    this.contentDOM.className = "figure-caption";
    this.awayBar = document.createElement("div");
    this.awayBar.className = "figure-away";
    this.awayBar.contentEditable = "false";
    this.awayBar.addEventListener("mousedown", (e) => {
      if (e.button !== 0 || (e.target.closest && e.target.closest("a"))) return;
      e.preventDefault();
      ctx.selectNodeAt(getPos());
    });
    this.away = awaySpec(decos);
    this.dom.append(this.awayBar, this.art, this.meta, this.contentDOM);
    this.art.addEventListener("mousedown", (e) => {
      e.preventDefault();
      if (!this.crop) ctx.selectNodeAt(getPos());   // while cropping, only the handles do anything
    });
    this.art.addEventListener("dblclick", () => { if (!this.crop) ctx.replaceFigure(getPos()); });
    this.render();
    labels.views.add(this);
    if (labels.nums) this.label(labels.nums);
    else this.renderAway();
  }

  render() {
    const a = this.node.attrs;
    this.dom.dataset.id = a.id;
    const w = a.width || 80;
    // While cropping by hand the whole page shows, with the parts being cut off greyed over it
    const c = this.crop ? { top: 0, bottom: 0, left: 0, right: 0 } : cropOf(a);
    this.img.style.width = `${w}mm`;
    this.clip.style.width = `${Math.max(MIN_SHOWN, w - c.left - c.right).toFixed(2)}mm`;
    this.clip.style.height = a.height ? `${Math.max(MIN_SHOWN, a.height - c.top - c.bottom).toFixed(2)}mm` : "auto";
    this.img.style.marginTop = `-${c.top}mm`;
    this.img.style.marginLeft = `-${c.left}mm`;
    const src = a.asset ? assetUrl(this.ctx.docId(), a.asset, a.page || 1, 2) : "";
    if (this.img.getAttribute("src") !== src) this.img.src = src;
    this.img.alt = "";
    if (this.crop) this.drawCrop(); else this.renderMeta();
  }

  renderMeta() {
    if (this.crop) return;   // the crop bar is there instead
    const a = this.node.attrs;
    const c = cropOf(a);
    const shownW = Math.max(0, (a.width || 80) - c.left - c.right);
    const shownH = Math.max(0, (a.height || 0) - c.top - c.bottom);
    // Is it a size the journal prints? (Nature: 89 mm single column, 183 mm double; bioRxiv: any size
    // up to 180 mm wide, one bigger than its text area printed scaled to fit it)
    const entries = Object.entries(this.ctx.figureWidths()).sort((x, y) => x[1] - y[1]);
    const j = this.ctx.figureJournal ? this.ctx.figureJournal() : {};
    let match = entries.find(([, mm]) => shownW <= mm + 0.5);
    let fit = match ? `fits ${match[0]} (${match[1]} mm)` : `wider than ${entries.length ? entries[entries.length - 1][0] : "the page"}`;
    if (j.figure_max_width_mm && !match && shownW <= j.figure_max_width_mm + 0.5) {
      match = true;
      fit = `fits (up to ${j.figure_max_width_mm} mm)`;
    }
    const box = j.figure_fit_mm, s = box && shownW > 0 ? Math.min(1, box[0] / shownW, shownH > 0 ? box[1] / shownH : 1) : 1;
    if (match && s < 0.999) fit += `, printed at ${Math.round(s * 1000) / 10}% to fit the text area`;
    const link = (text, fn) => {
      const el = document.createElement("a");
      el.href = "#";
      el.className = "figure-crop-switch";
      el.textContent = text;
      el.onmousedown = (e) => e.preventDefault();
      el.onclick = (e) => { e.preventDefault(); fn(); };
      return el;
    };
    const set = (mode) => () => this.ctx.setCrop(this.getPos(), mode);
    const cut = c.top + c.bottom + c.left + c.right;
    this.meta.innerHTML = "";
    this.meta.append(`${Math.round(shownW)} × ${Math.round(shownH)} mm · true size · ${fit} · `);
    if (a.autocrop) {
      if (cut > 0.05) this.meta.append(`cropped to the drawing (${Math.round(cut)} mm of empty space removed): `, link("show the whole page", set("whole")));
      else this.meta.append("nothing to crop");
    } else if (cut > 0.005) {
      this.meta.append("cropped by hand: ", link("change the crop", () => this.startCrop()), " · ",
        link("crop to the drawing", set("auto")), " · ", link("show the whole page", set("whole")));
    } else {
      this.meta.append(link("crop to the drawing", set("auto")));
    }
    if (a.autocrop || cut <= 0.005) this.meta.append(" · ", link("crop by hand", () => this.startCrop()));
    // Alt text (what the figure shows, for screen readers and an accessible PDF)
    const alt = link(a.alt ? "alt text ✓" : "add alt text", () => this.ctx.editAlt(this.getPos()));
    alt.title = a.alt ? `Alt text: ${a.alt}` : "What the figure shows, for screen readers (an accessible PDF needs it)";
    if (!a.alt) alt.classList.add("figure-alt-missing");
    this.meta.append(" · ", alt);
    // Filling the page: where it prints when that's away from here; or kept here (Picture ▸ Keep Here)
    const place = labels.places.get(a.id);
    const own = placeOf(a), note = noteText(labels.placed.get(a.id));
    if (own.where !== "auto" && (own.where !== "here" || own.col)) {
      // (given a position: which, a way back to Automatic, and why it isn't printed there when it can't be)
      this.meta.append(" · position: ", link(placeText(own), () => this.ctx.editPosition(this.getPos())), " (",
        link("back to automatic", () => this.ctx.setPosition(this.getPos(), { where: "auto" })), ")");
      if (note) {
        const n = document.createElement("div");
        n.className = "figure-place-note";
        n.textContent = `${note}.`;
        this.meta.append(n);
      }
    } else if (a.pin) this.meta.append(" · kept here: ", link("let it fill the page", () => this.ctx.setPin(this.getPos(), false)));
    else if (place) {
      this.meta.append(` · prints at the ${place.where} of page ${place.page}, so the text fills the page: `,
        link("keep it here", () => this.ctx.setPin(this.getPos(), true)));
    }
    this.meta.classList.toggle("warn", !match);
  }

  // Crop by hand: the whole page shows, with a frame and handles on its edges to drag, and the
  // millimetres off each edge to type in the bar below it. Enter, Done or a click anywhere else
  // keeps the crop; Escape or Cancel puts it back as it was.
  startCrop() {
    const a = this.node.attrs;
    if (this.crop || !a.width || !a.height) return;
    if (cropping.view && cropping.view !== this) cropping.view.endCrop(true, false);
    cropping.view = this;
    const start = { ...cropOf(a), auto: !!a.autocrop };
    this.crop = { ...start, start };
    this.dom.classList.add("cropping");
    // Over the picture: the parts being cut off, greyed, and the frame with its handles
    this.layer = document.createElement("div");
    this.layer.className = "figure-crop-layer";
    this.layer.innerHTML = EDGES.map((k) => `<div class="crop-dim" data-side="${k}"></div>`).join("")
      + `<div class="crop-frame">${["n", "s", "e", "w", "nw", "ne", "sw", "se"].map((k) => `<div class="crop-handle ${k}" data-handle="${k}"></div>`).join("")}</div>`;
    for (const h of this.layer.querySelectorAll(".crop-handle")) h.addEventListener("mousedown", (e) => this.dragCrop(h.dataset.handle, e));
    this.clip.appendChild(this.layer);
    // Below it: the millimetres off each edge, what will show, and the ways out
    this.meta.innerHTML = "";
    this.meta.classList.remove("warn");
    const bar = document.createElement("div");
    bar.className = "figure-crop-bar";
    bar.innerHTML = `<span class="crop-title">Crop</span>`
      + EDGES.map((k) => `<label>${k[0].toUpperCase() + k.slice(1)} <input type="number" min="0" step="0.1" data-edge="${k}"> mm</label>`).join("")
      + `<span class="crop-size"></span>`
      + `<button type="button" data-act="auto" title="Cut the empty space above and below the drawing">To the Drawing</button>`
      + `<button type="button" data-act="whole" title="Cut nothing off">Whole Page</button>`
      + `<button type="button" data-act="cancel" title="Put the crop back as it was (Escape)">Cancel</button>`
      + `<button type="button" data-act="done" class="primary" title="Keep this crop (Enter)">Done</button>`;
    for (const input of bar.querySelectorAll("input")) input.addEventListener("input", () => this.typeCrop(input));
    bar.querySelector('[data-act="auto"]').onclick = () => this.cropToDrawing();
    bar.querySelector('[data-act="whole"]').onclick = () => { Object.assign(this.crop, { top: 0, bottom: 0, left: 0, right: 0, auto: false }); this.drawCrop(); };
    bar.querySelector('[data-act="cancel"]').onclick = () => this.endCrop(false);
    bar.querySelector('[data-act="done"]').onclick = () => this.endCrop(true);
    this.meta.appendChild(bar);
    // Enter and Escape wherever the focus is, and a click anywhere else
    this.onCropKey = (e) => {
      if (e.key !== "Escape" && e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      this.endCrop(e.key === "Enter");
    };
    this.onCropOutside = (e) => {
      if (this.art.contains(e.target) || this.meta.contains(e.target)) return;
      if (e.target.closest && e.target.closest('[data-id="crop"]')) return;   // the ribbon's Crop button finishes it
      this.endCrop(true, false);
    };
    window.addEventListener("keydown", this.onCropKey, true);
    document.addEventListener("mousedown", this.onCropOutside, true);
    this.render();
    this.ctx.refreshUI?.();
  }

  // The greyed parts, the frame and the numbers, from the crop so far (skip: the field being typed in)
  drawCrop(skip = null) {
    const c = this.crop, a = this.node.attrs;
    if (!c || !this.layer) return;
    const W = a.width, H = a.height;
    const pct = (v, total) => `${(v / total) * 100}%`;
    const side = (k) => this.layer.querySelector(`.crop-dim[data-side="${k}"]`).style;
    Object.assign(side("top"), { left: "0", right: "0", top: "0", height: pct(c.top, H) });
    Object.assign(side("bottom"), { left: "0", right: "0", bottom: "0", height: pct(c.bottom, H) });
    Object.assign(side("left"), { left: "0", top: pct(c.top, H), bottom: pct(c.bottom, H), width: pct(c.left, W) });
    Object.assign(side("right"), { right: "0", top: pct(c.top, H), bottom: pct(c.bottom, H), width: pct(c.right, W) });
    Object.assign(this.layer.querySelector(".crop-frame").style, { left: pct(c.left, W), right: pct(c.right, W), top: pct(c.top, H), bottom: pct(c.bottom, H) });
    for (const input of this.meta.querySelectorAll("input[data-edge]")) if (input !== skip) input.value = mmText(c[input.dataset.edge]);
    const size = this.meta.querySelector(".crop-size");
    if (size) size.textContent = `shows ${mmText(W - c.left - c.right)} × ${mmText(H - c.top - c.bottom)} mm`;
  }

  // A number typed in: that edge, kept inside the picture
  typeCrop(input) {
    const a = this.node.attrs, c = this.crop, k = input.dataset.edge;
    const v = parseFloat(input.value);
    if (!c || !Number.isFinite(v)) return;   // still typing
    const total = k === "top" || k === "bottom" ? a.height : a.width;
    c[k] = Math.min(Math.max(0, Math.round(v * 100) / 100), Math.max(0, total - c[OPPOSITE[k]] - MIN_SHOWN));
    c.auto = false;
    this.drawCrop(input);
  }

  // Dragging a handle: an edge moves one side, a corner two, in millimetres at the picture's true
  // size whatever the zoom
  dragCrop(handle, e) {
    if (e.button !== 0 || !this.crop) return;
    e.preventDefault();
    e.stopPropagation();
    const a = this.node.attrs, c = this.crop;
    const rect = this.clip.getBoundingClientRect();
    const mmX = a.width / rect.width, mmY = a.height / rect.height;
    const x0 = e.clientX, y0 = e.clientY, start = { ...c };
    const r1 = (v) => Math.round(v * 10) / 10;
    const fit = (v, max) => Math.min(Math.max(0, v), Math.max(0, max));
    const move = (ev) => {
      const dx = (ev.clientX - x0) * mmX, dy = (ev.clientY - y0) * mmY;
      if (handle.includes("n")) c.top = fit(r1(start.top + dy), a.height - c.bottom - MIN_SHOWN);
      if (handle.includes("s")) c.bottom = fit(r1(start.bottom - dy), a.height - c.top - MIN_SHOWN);
      if (handle.includes("w")) c.left = fit(r1(start.left + dx), a.width - c.right - MIN_SHOWN);
      if (handle.includes("e")) c.right = fit(r1(start.right - dx), a.width - c.left - MIN_SHOWN);
      c.auto = EDGES.every((k) => c[k] === start[k]) ? start.auto : false;
      this.drawCrop();
    };
    const up = () => {
      window.removeEventListener("mousemove", move, true);
      window.removeEventListener("mouseup", up, true);
    };
    window.addEventListener("mousemove", move, true);
    window.addEventListener("mouseup", up, true);
  }

  // To the Drawing: the automatic crop, to adjust from or keep
  async cropToDrawing() {
    const a = this.node.attrs;
    let m;
    try { m = await this.ctx.measureCrop(a.asset, a.page || 1); } catch { return; }
    if (!this.crop) return;
    Object.assign(this.crop, { top: m.crop_top || 0, bottom: m.crop_bottom || 0, left: 0, right: 0, auto: true });
    this.drawCrop();
  }

  endCrop(keep, refocus = true) {
    const c = this.crop;
    if (!c) return;
    this.crop = null;
    if (cropping.view === this) cropping.view = null;
    window.removeEventListener("keydown", this.onCropKey, true);
    document.removeEventListener("mousedown", this.onCropOutside, true);
    if (this.layer) { this.layer.remove(); this.layer = null; }
    this.dom.classList.remove("cropping");
    this.render();
    const s = c.start;
    const same = c.auto === s.auto && EDGES.every((k) => Math.abs(c[k] - s[k]) < 0.005);
    if (keep && !same) this.ctx.setCrop(this.getPos(), c.auto ? "auto" : "hand", c);
    if (refocus) { this.ctx.selectNodeAt(this.getPos()); this.view.focus(); }
    this.ctx.refreshUI?.();
  }

  label(nums) {
    this.renderMeta();
    ownLabel(this.dom, this.node, objectLabel(this.node.attrs.id, nums, "fig"));
    this.renderAway();
  }

  // The bar where a moved figure is typed: "Fig. 2 prints at the top of page 5", the legend's first
  // words, Keep Here. A click on it opens the figure (selects it)
  renderAway() {
    const w = this.away;
    this.awayBar.textContent = "";
    if (!w) return;
    const a = this.node.attrs;
    const label = (labels.nums && objectLabel(a.id, labels.nums, "fig").replace(/[\s|.:]+$/, "")) || "Figure";
    const b = document.createElement("b");
    b.textContent = label;
    const own = placeOf(a), note = noteText(labels.placed.get(a.id));
    const legend = document.createElement("span");
    legend.className = "figure-away-legend";
    legend.textContent = this.node.textContent.slice(0, 160);
    const keep = document.createElement("a");
    keep.href = "#";
    keep.className = "figure-crop-switch";
    keep.textContent = own.where === "auto" ? "Keep Here" : "Automatic";
    keep.title = own.where === "auto" ? "Print it where it's typed (Picture ▸ Keep Here)" : `Its position is set: ${placeText(own)}. Automatic lets it fill the page again`;
    keep.onmousedown = (e) => e.preventDefault();
    keep.onclick = (e) => { e.preventDefault(); if (own.where === "auto") this.ctx.setPin(this.getPos(), true); else this.ctx.setPosition(this.getPos(), { where: "auto" }); };
    const icon = document.createElement("span");
    icon.className = "figure-away-icon";
    this.awayBar.title = `${label} prints at the ${w.where} of page ${w.page}: it's shown beside that page's sheet. Click to open it here.`;
    this.awayBar.append(icon, b, ` prints at the ${w.where} of page ${w.page}`);
    if (note) {
      const n = document.createElement("span");
      n.className = "figure-place-note";
      n.textContent = own.page ? `not page ${own.page}` : "not where asked";
      n.title = `${note}.`;
      this.awayBar.title = `${note}. Click to open it here.`;
      this.awayBar.append(n);
    }
    this.awayBar.append(legend, keep);
  }

  update(node, decos) {
    if (node.type !== this.node.type) return false;
    const away = awaySpec(decos);
    if (!!away !== !!this.away) {
      // (opening or closing: where what follows it was, for the text being worked on to stay put: awayfigs.js keepPlace)
      try {
        const next = this.dom.nextElementSibling;
        resized.push({ dom: this.dom, next, top: (next || this.dom).getBoundingClientRect()[next ? "top" : "bottom"], getPos: this.getPos, size: node.nodeSize });
      } catch { /* (not drawn) */ }
    }
    this.away = away;
    if (this.crop && node.attrs.asset !== this.node.attrs.asset) this.endCrop(false, false);   // its file changed
    const changed = node.attrs !== this.node.attrs;
    this.node = node;
    if (changed) this.render();
    if (labels.nums) this.label(labels.nums);
    else this.renderAway();
    return true;
  }

  selectNode() { this.dom.classList.add("selected"); }
  deselectNode() { this.dom.classList.remove("selected"); }
  // While cropping, the handles and the bar take the mouse and the keys, not the editor
  stopEvent(e) { return !!this.crop && (this.art.contains(e.target) || this.meta.contains(e.target)); }
  ignoreMutation(m) { return !this.contentDOM.contains(m.target); }
  destroy() {
    if (this.crop) this.endCrop(false, false);
    labels.views.delete(this);
  }
}

// 2. Tables: "Table 1 |" before the caption
class TableFigureView {
  constructor(node) {
    this.node = node;
    this.dom = document.createElement("div");
    this.dom.className = "table-figure";
    this.contentDOM = this.dom;
    labels.views.add(this);
    if (labels.nums) this.label(labels.nums);
    this.linked();
  }
  label(nums) {
    ownLabel(this.dom, this.node, objectLabel(this.node.attrs.id, nums, "tbl"));
  }
  // (a table linked to the file R writes: a tag saying which, and it's locked)
  linked() {
    const src = this.node.attrs.source;
    this.dom.classList.toggle("linked", !!src);
    if (src) {
      const name = String(src.path || "").split(/[\\/]/).pop();
      this.dom.style.setProperty("--source", JSON.stringify(`Linked to ${name}${src.sheet ? ` (${src.sheet})` : ""}`));
      this.dom.title = `This table follows ${src.path}: when R writes it again, the table updates. Right-click ▸ Unlink from File to edit it by hand.`;
    } else {
      this.dom.style.removeProperty("--source");
      this.dom.removeAttribute("title");
    }
  }
  update(node) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    if (labels.nums) this.label(labels.nums);
    this.linked();
    return true;
  }
  destroy() { labels.views.delete(this); }
}

// 3. Equations: drawn by MathLive; double-click to edit
class MathView {
  constructor(node, view, getPos, ctx, display) {
    this.node = node; this.getPos = getPos; this.ctx = ctx; this.display = display;
    this.dom = document.createElement(display ? "div" : "span");
    this.dom.className = display ? "math-display" : "math-inline";
    this.dom.contentEditable = "false";
    this.body = document.createElement("span");
    this.body.className = "math-body";
    this.dom.appendChild(this.body);
    if (display) {
      this.num = document.createElement("span");
      this.num.className = "math-number";
      this.dom.appendChild(this.num);
    }
    this.dom.addEventListener("dblclick", (e) => { e.preventDefault(); ctx.editMath(getPos()); });
    this.render();
    if (display) { labels.views.add(this); if (labels.nums) this.label(labels.nums); }
  }
  render() {
    this.body.innerHTML = mathMarkup(this.node.attrs.tex, this.display);
    this.dom.title = "Double-click to edit the equation";
  }
  label(nums) {
    if (!this.num) return;
    const id = this.node.attrs.id;
    if (nums.seq && nums.seq.has(id)) { this.num.textContent = `(${suppNumber(suppSpec("eq") || { s: true }, nums.seq.get(id))})`; return; }
    const n = nums.eq.get(id);
    this.num.textContent = n ? `(${n})` : "";
  }
  update(node) {
    if (node.type !== this.node.type) return false;
    const changed = node.attrs.tex !== this.node.attrs.tex;
    this.node = node;
    if (changed) this.render();
    if (labels.nums) this.label(labels.nums);
    return true;
  }
  selectNode() { this.dom.classList.add("selected"); }
  deselectNode() { this.dom.classList.remove("selected"); }
  ignoreMutation() { return true; }
  stopEvent(e) { return e.type === "dblclick"; }
  destroy() { labels.views.delete(this); }
}

// 4. Cross-references ("Fig. 2") and citations (superscript numbers), renumbered as you write
class RefView {
  constructor(node, view, getPos, ctx, kind) {
    this.node = node; this.ctx = ctx; this.kind = kind; this.getPos = getPos; this.view = view;
    this.dom = document.createElement(kind === "citation" ? "sup" : "span");
    this.dom.className = kind;
    this.dom.contentEditable = "false";
    this.dom.addEventListener("dblclick", (e) => {
      e.preventDefault();
      if (kind === "citation") ctx.editCitation(getPos());
      else ctx.editXref(getPos());
    });
    labels.views.add(this);
    this.label(labels.nums || { fig: new Map(), tbl: new Map(), eq: new Map(), cite: new Map() });
  }
  label(nums) {
    if (this.kind === "citation") {
      const keys = this.node.attrs.keys || [];
      const ay = labels.citeMode === "author-date";
      const pos = typeof this.getPos === "function" ? this.getPos() : null;
      // (in its form, "Smith et al. (2020)", "Smith et al.³": citeforms.js)
      paintCitation(this.dom, this.node.attrs, {
        ay, text: ay && labels.citeText && labels.citeText.get(textKey(this.node.attrs)),
        labelOf: (ks) => citeLabel(ks, nums, pos),
        refOf: (k) => (this.ctx.citeRef ? this.ctx.citeRef(k) : null),
        fallback: (ks) => (this.ctx.citeFallback ? this.ctx.citeFallback(ks) : `(${ks.join("; ")})`),
      });
      // (its references in full on pointing at it, a card with their DOIs to click: citepeek.js, which
      // reads its keys here. No tooltip: it came slowly, one line, and would show with the card)
      this.dom.dataset.keys = JSON.stringify(keys);
      this.dom.removeAttribute("title");
    } else {
      // (where it stands: some journals spell the label out at a sentence's start, or outside parentheses)
      let place = null;
      try {
        const $p = this.view.state.doc.resolve(this.getPos());
        place = textPlace($p.parent.textBetween(0, $p.parentOffset, null, "￼"), $p.parentOffset);
      } catch { place = null; }
      this.dom.textContent = xrefLabel(this.node.attrs.target, nums, this.node.attrs.form, place);
      // (its panel letters, part of it: "Fig. 2b", Cell's "Figures 2B–2D", bold as they print)
      const panels = this.node.attrs.panels;
      if (panels) {
        const letters = document.createElement("span");
        letters.className = "xref-letters";
        letters.textContent = panels.split("#").join(xrefLabel(this.node.attrs.target, nums, "number"));
        letters.style.fontWeight = this.node.attrs.panelBold || this.node.marks.some((m) => m.type.name === "strong") ? "bold" : "normal";
        this.dom.appendChild(letters);
      }
      // (a click follows it, ⌘-click too: app.js clickXref; a reference whose item is gone, "Fig. ??", has
      // nowhere to go)
      // (one that prints as a bare number or a page, "2.3", "4", is named as a label: "Section 2.3")
      const bare = this.node.attrs.form === "number" || this.node.attrs.form === "page";
      const text = bare ? xrefLabel(this.node.attrs.target, nums, "label") : this.dom.textContent;
      this.dom.title = /\?\?/.test(text)
        ? "Double-click to choose what this refers to"
        : `Click to go to ${text}; double-click to choose what it refers to${panels ? " or change the panels" : ""}`;
    }
  }
  update(node) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    if (labels.nums) this.label(labels.nums);
    return true;
  }
  selectNode() { this.dom.classList.add("selected"); }
  deselectNode() { this.dom.classList.remove("selected"); }
  ignoreMutation() { return true; }
  destroy() { labels.views.delete(this); }
}

// 5. Footnotes: a number in the text; selecting it opens a small editor for the note
// (ProseMirror's footnote example, MIT)
class FootnoteView {
  constructor(node, view, getPos) {
    this.node = node; this.outerView = view; this.getPos = getPos;
    this.dom = document.createElement("span");
    this.dom.className = "footnote";
    this.innerView = null;
  }
  selectNode() {
    this.dom.classList.add("selected");
    if (!this.innerView) this.open();
  }
  deselectNode() {
    this.dom.classList.remove("selected");
    if (this.innerView) this.close();
  }
  open() {
    const tip = this.dom.appendChild(document.createElement("div"));
    tip.className = "footnote-editor";
    this.innerView = new EditorView(tip, {
      state: EditorState.create({
        doc: this.node,
        plugins: [keymap({
          "Mod-z": () => undo(this.outerView.state, this.outerView.dispatch),
          "Mod-Shift-z": () => redo(this.outerView.state, this.outerView.dispatch),
          "Escape": () => { this.outerView.focus(); return true; },
        })],
      }),
      dispatchTransaction: this.dispatchInner.bind(this),
      handleDOMEvents: { mousedown: () => { if (this.outerView.hasFocus()) this.innerView.focus(); return false; } },
    });
    setTimeout(() => this.innerView && this.innerView.focus(), 0);
  }
  close() {
    this.innerView.destroy();
    this.innerView = null;
    this.dom.textContent = "";
  }
  dispatchInner(tr) {
    const { state, transactions } = this.innerView.state.applyTransaction(tr);
    this.innerView.updateState(state);
    if (!tr.getMeta("fromOutside")) {
      const outerTr = this.outerView.state.tr, offsetMap = StepMap.offset(this.getPos() + 1);
      for (const t of transactions) for (const step of t.steps) outerTr.step(step.map(offsetMap));
      if (outerTr.docChanged) this.outerView.dispatch(outerTr);
    }
  }
  update(node) {
    if (!node.sameMarkup(this.node)) return false;
    this.node = node;
    if (this.innerView) {
      const state = this.innerView.state;
      const start = node.content.findDiffStart(state.doc.content);
      if (start != null) {
        let { a: endA, b: endB } = node.content.findDiffEnd(state.doc.content);
        const overlap = start - Math.min(endA, endB);
        if (overlap > 0) { endA += overlap; endB += overlap; }
        this.innerView.dispatch(state.tr.replace(start, endB, node.slice(start, endA)).setMeta("fromOutside", true));
      }
    }
    return true;
  }
  destroy() { if (this.innerView) this.close(); }
  stopEvent(e) { return !!this.innerView && this.innerView.dom.contains(e.target); }
  ignoreMutation() { return true; }
}

// 6. Page breaks put in by hand
// Table of Contents, List of Figures, List of Tables: the document's headings (with their numbers
// when headings are numbered), figures or tables, each with its page, kept up to date; click one
// to go there
export const tocs = {
  views: new Set(),
  refresh() { for (const v of this.views) v.render(); },
};

const TOC_TITLES = { contents: "Contents", figures: "List of Figures", tables: "List of Tables", abbreviations: "List of Abbreviations", index: "Index" };

// Which lists have something in them: {figures, tables, index}
function listsWithEntries(doc) {
  const has = { figures: false, tables: false };
  doc.descendants((n) => {
    if (n.type.name === "figure") has.figures = true;
    else if (n.type.name === "table_figure") has.tables = true;
    return !(has.figures && has.tables) && !n.isTextblock;
  });
  has.index = entryUses(doc).length > 0;   // (a dissertation's index, as its contents list it: index.lua)
  return has;
}

class TocView {
  constructor(node, view, getPos, ctx) {
    this.node = node; this.view = view; this.getPos = getPos; this.ctx = ctx;
    this.dom = document.createElement("div");
    this.dom.className = "prose-toc";
    this.dom.contentEditable = "false";
    this.dom.addEventListener("mousedown", (e) => {
      const entry = e.target.closest(".toc-entry");
      e.preventDefault();
      if (entry) ctx.goTo(Number(entry.dataset.pos));
      else ctx.selectNodeAt(getPos());
    });
    tocs.views.add(this);
    this.render();
  }

  entries() {
    const doc = this.view.state.doc, kind = this.node.attrs.kind;
    const nums = labels.nums;
    const out = [];
    if (kind === "contents") {
      const hn = this.ctx.numberedHeadings() ? headingNumbers(doc) : null;
      // (a dissertation's lists are in its contents, as the class has them, when they have
      // something in them)
      const has = numberingStyle.byChapter ? listsWithEntries(doc) : null;
      doc.descendants((n, pos) => {
        if (has && n.type.name === "toc" && has[n.attrs.kind]) {
          out.push({ pos, level: 1, num: "", text: TOC_TITLES[n.attrs.kind] });
          return false;
        }
        if (n.type.name !== "heading") return !n.isTextblock;
        out.push({ pos, level: n.attrs.level, num: (hn && hn.get(pos)) || "", text: n.textContent || "(empty heading)" });
        return false;
      });
    } else {
      const type = kind === "figures" ? "figure" : "table_figure";
      const label = kind === "figures" ? labelStyle.fig : "Table";
      doc.descendants((n, pos) => {
        if (n.type.name !== type) return !n.isTextblock;
        const caption = (type === "figure" ? n.textContent : n.firstChild.textContent).trim();
        const k = type === "figure" ? "fig" : "tbl";
        out.push({ pos, level: 1, num: `${label} ${(nums && nums[k] && nums[k].get(n.attrs.id)) || "?"}`, text: caption || "(no caption)" });
        return false;
      });
    }
    return out;
  }

  render() {
    const kind = this.node.attrs.kind;
    if (kind === "index") {
      // (the words marked for the index, with their pages: indexentries.js)
      const html = indexHtml(this.view.state.doc, (pos) => this.ctx.pageOf(this.view.state, pos));
      if (html !== this.last) { this.dom.innerHTML = html; this.last = html; }
      return;
    }
    if (kind === "abbreviations") {
      // (the abbreviations used, spelled out: abbrev.js)
      const list = this.ctx.abbreviationList ? this.ctx.abbreviationList() : [];
      const rows = list.map(([a, b]) => `<div class="toc-entry toc-abbr"><span class="toc-num">${escHtml(a)}</span><span class="toc-text">${escHtml(b)}</span></div>`).join("");
      const html = `<div class="toc-title">${TOC_TITLES[kind]}</div>${rows || '<div class="toc-empty">The abbreviations you use show here, spelled out (References ▸ Abbreviations).</div>'}`;
      if (html !== this.last) { this.dom.innerHTML = html; this.last = html; }
      return;
    }
    const list = this.entries();
    const rows = list.map((e) => `<div class="toc-entry toc-l${e.level}" data-pos="${e.pos}">`
      + `${e.num ? `<span class="toc-num">${escHtml(e.num)}</span>` : ""}<span class="toc-text">${escHtml(e.text)}</span>`
      + `<span class="toc-dots"></span><span class="toc-page">${this.ctx.pageOf(this.view.state, e.pos)}</span></div>`).join("");
    let empty = { contents: "Headings show here as you add them.", figures: "Figures show here as you add them.", tables: "Tables show here as you add them." }[kind];
    if (numberingStyle.byChapter && kind !== "contents") empty += " Until there is one, the dissertation's exports leave this list out.";
    const html = `<div class="toc-title">${TOC_TITLES[kind] || "Contents"}</div>${rows || `<div class="toc-empty">${empty}</div>`}`;
    if (html !== this.last) { this.dom.innerHTML = html; this.last = html; }
  }

  update(node) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.render();
    return true;
  }

  selectNode() { this.dom.classList.add("selected"); }
  deselectNode() { this.dom.classList.remove("selected"); }
  stopEvent(e) { return e.type === "mousedown"; }
  ignoreMutation() { return true; }
  destroy() { tocs.views.delete(this); }
}

const escHtml = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

class PageBreakView {
  constructor() {
    this.dom = document.createElement("div");
    this.dom.className = "page-break";
    this.dom.contentEditable = "false";
    this.dom.textContent = "Page break";
  }
  selectNode() { this.dom.classList.add("selected"); }
  deselectNode() { this.dom.classList.remove("selected"); }
  ignoreMutation() { return true; }
}

export function nodeViews(ctx) {
  return {
    figure: (n, v, p, d) => new FigureView(n, v, p, ctx, d),
    table_figure: (n) => new TableFigureView(n),
    math_inline: (n, v, p) => new MathView(n, v, p, ctx, false),
    math_display: (n, v, p) => new MathView(n, v, p, ctx, true),
    xref: (n, v, p) => new RefView(n, v, p, ctx, "xref"),
    citation: (n, v, p) => new RefView(n, v, p, ctx, "citation"),
    footnote: (n, v, p) => new FootnoteView(n, v, p),
    page_break: () => new PageBreakView(),
    toc: (n, v, p) => new TocView(n, v, p, ctx),
    supplement: (n, v, p) => new SupplementView(n, v, p, ctx),
    linecite: (n, v, p) => new LineCiteView(n, v, p, ctx),
    supplement_link: (n, v, p) => new SupplementLinkView(n, v, p, ctx),
    data_file: (n, v, p) => new DataFileView(n, v, p, ctx),
    paper_chapter: (n, v, p) => new PaperChapterView(n, v, p, ctx),
    author_block: (n, v, p) => new AuthorBlockView(n, v, p, ctx),
    credit_block: (n, v, p) => new CreditBlockView(n, v, p, ctx),
  };
}

// A Response to Reviewers' line reference: "lines 212–230", kept up to date; double-click to see the passage
class LineCiteView {
  constructor(node, view, getPos, ctx) {
    this.node = node;
    this.dom = document.createElement("span");
    this.dom.className = "linecite";
    this.dom.contentEditable = "false";
    this.dom.addEventListener("dblclick", (e) => { e.preventDefault(); ctx.showLineCite?.(getPos()); });
    this.render();
  }
  render() {
    const lines = this.node.attrs.lines;
    this.dom.textContent = lines || "lines …";
    this.dom.classList.toggle("missing", lines === "lines ?");
    this.dom.title = lines === "lines ?" ? "That passage isn't in the manuscript any more" : "Its line numbers in the manuscript, kept up to date: double-click to see the passage";
  }
  update(node) { if (node.type !== this.node.type) return false; this.node = node; this.render(); return true; }
  selectNode() { this.dom.classList.add("selected"); }
  deselectNode() { this.dom.classList.remove("selected"); }
  ignoreMutation() { return true; }
}

// 6. The Supplementary Information: a band with its name (the journal's) over what's in it
class SupplementView {
  constructor(node, view, getPos, ctx) {
    this.node = node; this.ctx = ctx;
    this.dom = document.createElement("section");
    this.dom.className = "prose-supplement";
    this.band = document.createElement("div");
    this.band.className = "supp-band";
    this.band.contentEditable = "false";
    this.band.innerHTML = `<span class="supp-title"></span><span class="supp-note">numbered on its own and exported as a file of its own</span>
      <button type="button" class="supp-own" title="Keep it in a file of its own, linked to this document">Own File…</button>
      <button type="button" class="supp-remove" title="Take the supplement out (⌘Z puts it back)">Remove</button>`;
    this.band.querySelector(".supp-own").addEventListener("mousedown", (e) => { e.preventDefault(); ctx.supplementOwnFile?.(); });
    this.band.querySelector(".supp-remove").addEventListener("mousedown", (e) => { e.preventDefault(); ctx.removeSupplement?.(); });
    this.contentDOM = document.createElement("div");
    this.contentDOM.className = "supp-body";
    this.dom.append(this.band, this.contentDOM);
    labels.views.add(this);
    this.label();
  }
  label() { this.band.querySelector(".supp-title").textContent = (labelStyle.supp && labelStyle.supp.title) || "Supplementary Information"; }
  update(node) { if (node.type !== this.node.type) return false; this.node = node; return true; }
  stopEvent(e) { return this.band.contains(e.target); }
  ignoreMutation(m) { return this.band.contains(m.target); }
  destroy() { labels.views.delete(this); }
}

// A dissertation's chapter from a paper (chapters.js): a band saying which paper (to open it, change
// what of it the chapter has, or unlink it); the chapter below, read-only
class PaperChapterView {
  constructor(node, view, getPos, ctx) {
    this.node = node; this.ctx = ctx; this.getPos = getPos;
    this.dom = document.createElement("section");
    this.dom.className = "paper-chapter";
    this.band = document.createElement("div");
    this.band.className = "chapter-band";
    this.band.contentEditable = "false";
    this.band.innerHTML = `<span class="chapter-title">Chapter from a paper</span><span class="chapter-note"></span>
      <button type="button" class="chapter-open" title="Open the paper to edit it: the chapter follows it when you save">Open Paper</button>
      <button type="button" class="chapter-settings" title="What of the paper the chapter has: the note on where it was published, its abstract, statements and supplement">Settings…</button>
      <button type="button" class="chapter-unlink" title="Make the chapter yours to edit here: it no longer follows the paper (⌘Z puts the link back)">Unlink</button>`;
    const on = (sel, f) => this.band.querySelector(sel).addEventListener("mousedown", (e) => { e.preventDefault(); f(this.getPos()); });
    on(".chapter-open", (pos) => ctx.openPaper?.(pos));
    on(".chapter-settings", (pos) => ctx.chapterSettings?.(pos));
    on(".chapter-unlink", (pos) => ctx.unlinkChapter?.(pos));
    this.contentDOM = document.createElement("div");
    this.contentDOM.className = "chapter-body";
    this.dom.append(this.band, this.contentDOM);
    this.render();
  }
  render() {
    const a = this.node.attrs;
    const name = String(a.path || "").split(/[\\/]/).pop() || "(no file)";
    this.band.querySelector(".chapter-note").textContent = `${name}: follows the paper, read-only here`;
    this.band.title = a.path || "";
  }
  update(node) { if (node.type !== this.node.type) return false; this.node = node; this.render(); return true; }
  stopEvent(e) { return this.band.contains(e.target); }
  ignoreMutation(m) { return this.band.contains(m.target); }
}

// The Supplementary Information in a file of its own: a card saying where, to open it or bring it back
class SupplementLinkView {
  constructor(node, view, getPos, ctx) {
    this.node = node; this.ctx = ctx;
    this.dom = document.createElement("div");
    this.dom.className = "prose-supplement-link";
    this.dom.contentEditable = "false";
    this.render();
    labels.views.add(this);
  }
  render() {
    const items = this.node.attrs.items || [];
    const count = (k) => items.filter((i) => i.kind === k).length;
    const parts = [[count("sfig") + count("efig"), "figure"], [count("stbl"), "table"], [count("sdata"), "data file"], [count("snote"), "note"]]
      .filter(([n]) => n).map(([n, w]) => `${n} ${w}${n === 1 ? "" : "s"}`);
    const name = baseName((this.node.attrs.file || ""));
    this.dom.innerHTML = `<div class="supp-band"><span class="supp-title"></span><span class="supp-note">in a file of its own: <b></b>${parts.length ? ` (${parts.join(", ")})` : ""}</span>
      <button type="button" class="supp-open">Open</button><button type="button" class="supp-in" title="Put it back at the end of this document">Bring It Back In</button></div>`;
    this.dom.querySelector("b").textContent = name || "(not found)";
    this.dom.querySelector(".supp-title").textContent = (labelStyle.supp && labelStyle.supp.title) || "Supplementary Information";
    this.dom.querySelector(".supp-open").addEventListener("mousedown", (e) => { e.preventDefault(); this.ctx.openSupplementFile?.(); });
    this.dom.querySelector(".supp-in").addEventListener("mousedown", (e) => { e.preventDefault(); this.ctx.supplementBringIn?.(); });
  }
  label() { this.render(); }
  update(node) { if (node.type !== this.node.type) return false; this.node = node; this.render(); return true; }
  selectNode() { this.dom.classList.add("selected"); }
  deselectNode() { this.dom.classList.remove("selected"); }
  stopEvent(e) { return e.target.tagName === "BUTTON"; }
  ignoreMutation() { return true; }
  destroy() { labels.views.delete(this); }
}

// A supplementary data file: its label, the file (name, size; Open, Replace…, Show in Finder/Explorer) and its
// title and legend to type, as a figure's
const sizeText = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : b >= 1e3 ? `${Math.round(b / 1e3)} KB` : `${b || 0} bytes`);
class DataFileView {
  constructor(node, view, getPos, ctx) {
    this.node = node; this.ctx = ctx; this.getPos = getPos;
    this.dom = document.createElement("div");
    this.dom.className = "prose-data-file";
    this.head = document.createElement("div");
    this.head.className = "data-head";
    this.head.contentEditable = "false";
    this.contentDOM = document.createElement("div");
    this.contentDOM.className = "data-legend";
    this.dom.append(this.head, this.contentDOM);
    this.render();
    labels.views.add(this);
    if (labels.nums) this.label(labels.nums);
  }
  render() {
    const a = this.node.attrs;
    const ext = ((a.name || "").split(".").pop() || "file").slice(0, 5).toUpperCase();
    this.head.innerHTML = `<span class="data-icon">${ext}</span><span class="data-name"></span><span class="data-size">${sizeText(a.bytes)}</span>
      <button type="button" class="data-open">Open</button><button type="button" class="data-replace">Replace…</button><button type="button" class="data-finder">${SHOW_IN}</button>`;
    this.head.querySelector(".data-name").textContent = a.name || a.asset;
    this.head.querySelector(".data-name").title = a.original || "";
    this.head.querySelector(".data-open").addEventListener("mousedown", (e) => { e.preventDefault(); this.ctx.openDataFile?.(this.getPos()); });
    this.head.querySelector(".data-replace").addEventListener("mousedown", (e) => { e.preventDefault(); this.ctx.replaceDataFile?.(this.getPos()); });
    this.head.querySelector(".data-finder").addEventListener("mousedown", (e) => { e.preventDefault(); this.ctx.showDataFile?.(this.getPos()); });
  }
  label(nums) { this.dom.style.setProperty("--label", JSON.stringify(objectLabel(this.node.attrs.id, nums, "data"))); }
  update(node) {
    if (node.type !== this.node.type) return false;
    const changed = node.attrs !== this.node.attrs;
    this.node = node;
    if (changed) this.render();
    if (labels.nums) this.label(labels.nums);
    return true;
  }
  selectNode() { this.dom.classList.add("selected"); }
  deselectNode() { this.dom.classList.remove("selected"); }
  stopEvent(e) { return this.head.contains(e.target); }
  ignoreMutation(m) { return this.head.contains(m.target); }
  destroy() { labels.views.delete(this); }
}
