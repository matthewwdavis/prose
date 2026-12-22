// The side panes: the Navigation pane (headings, figures, tables) and the typeset pages.

import { computeNumbers, labelStyle } from "./numbering.js";
import { objectLabel } from "./nodeviews.js";
import { pageUrl } from "./rpc.js";
import * as cmd from "./commands.js";
import { headingNumbers } from "./headings.js";
import { clampPaneZoom, pictureScale, revealTop } from "./beside.js";
import { watchZoomGestures } from "./zoom.js";
import { centreDelta } from "./panelrefs.js";
import { PageFigureDrag } from "./figuredrag.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// 1. Navigation: an outline to click through, like Word's Navigation pane
export class Navigation {
  constructor(el, app) {
    this.el = el;
    this.app = app;
    this.last = "";
    this.drag = null;   // while dragging: {from, to} of what's moved
    // Drag a heading to move its section (a figure or table on its own); right-click for more
    el.addEventListener("dragstart", (e) => this.dragStart(e));
    el.addEventListener("dragover", (e) => this.dragOver(e));
    el.addEventListener("dragleave", (e) => { if (!el.contains(e.relatedTarget)) this.mark(null); });
    el.addEventListener("drop", (e) => this.dropped(e));
    el.addEventListener("dragend", () => this.dragEnd());
    el.addEventListener("contextmenu", (e) => this.menu(e));
    el.addEventListener("click", (e) => {
      const item = e.target.closest(".nav-item");
      if (item) this.app.goTo(Number(item.dataset.pos));
    });
  }

  update(doc) {
    const nums = computeNumbers(doc);
    const hnums = this.app.numberedHeadings && this.app.numberedHeadings() ? headingNumbers(doc) : null;
    const items = [];
    doc.descendants((node, pos) => {
      const t = node.type.name;
      if (t === "title" && node.textContent) items.push({ pos, cls: "nav-title", text: node.textContent });
      else if (t === "heading") {
        const n = hnums && hnums.get(pos);
        items.push({ pos, cls: `nav-h${node.attrs.level}`, text: `${n ? `${n}  ` : ""}${node.textContent || "(empty heading)"}`, drag: true });
      }
      else if (t === "figure") items.push({ pos, cls: "nav-fig", text: `${objectLabel(node.attrs.id, nums, "fig").replace(/ [|.] $/, "") || "Fig. ?"} ${node.textContent.slice(0, 60)}`, drag: true });
      else if (t === "table_figure") items.push({ pos, cls: "nav-tbl", text: `${objectLabel(node.attrs.id, nums, "tbl").replace(/ [|.] $/, "") || "Table ?"} ${node.firstChild.textContent.slice(0, 60)}`, drag: true });
      else if (t === "data_file") items.push({ pos, cls: "nav-fig", text: `${objectLabel(node.attrs.id, nums, "data").replace(/ [|.] $/, "")} ${(node.textContent || node.attrs.name).slice(0, 60)}` });
      else if (t === "supplement") items.push({ pos, cls: "nav-supp", text: (labelStyle.supp && labelStyle.supp.title) || "Supplementary Information" });
      else if (t === "supplement_link") items.push({ pos, cls: "nav-supp", text: `${(labelStyle.supp && labelStyle.supp.title) || "Supplementary Information"} (its own file)` });
      return !["figure", "table_figure", "heading", "title", "data_file", "supplement_link"].includes(t);
    });
    const html = items.length
      ? items.map((it) => `<div class="nav-item ${it.cls}" data-pos="${it.pos}"${it.drag ? ' draggable="true"' : ""}>${esc(it.text)}</div>`).join("") + '<div class="nav-end"></div>'
      : '<div class="nav-empty">Headings, figures and tables show here.</div>';
    if (html !== this.last) {
      this.el.innerHTML = html;
      this.last = html;
    }
  }

  dragStart(e) {
    const item = e.target.closest && e.target.closest(".nav-item[draggable]");
    if (!item) return;
    const range = cmd.sectionRange(this.app.view.state.doc, Number(item.dataset.pos));
    if (!range) return;
    this.drag = range;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("application/x-prose-section", String(range.from));
    // The items going with it (the headings and figures under it) shown going
    for (const it of this.el.querySelectorAll(".nav-item")) {
      const pos = Number(it.dataset.pos);
      if (pos >= range.from && pos < range.to) it.classList.add("nav-moving");
    }
  }

  // Where a drop would put it: before the item under the pointer (its lower half: before the next
  // one), or at the end; never inside what's moved, nor before the title
  target(e) {
    const items = [...this.el.querySelectorAll(".nav-item")];
    let at = null;
    for (const [i, it] of items.entries()) {
      const r = it.getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) { at = it; break; }
      if (e.clientY < r.bottom) { at = items[i + 1] || null; break; }
    }
    if (at && at.classList.contains("nav-title")) at = items.find((x) => !x.classList.contains("nav-title")) || null;
    const pos = at ? Number(at.dataset.pos) : this.app.view.state.doc.content.size;
    if (this.drag && pos >= this.drag.from && pos <= this.drag.to) return null;
    return { el: at || this.el.querySelector(".nav-end"), pos };
  }

  mark(el) {
    for (const x of this.el.querySelectorAll(".nav-drop")) x.classList.remove("nav-drop");
    if (el) el.classList.add("nav-drop");
  }

  dragOver(e) {
    if (!this.drag) return;
    const t = this.target(e);
    this.mark(t && t.el);
    if (t) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }
  }

  dropped(e) {
    if (!this.drag) return;
    e.preventDefault();
    const t = this.target(e);
    const { from, to } = this.drag;
    this.dragEnd();
    if (!t) return;
    const v = this.app.view;
    if (cmd.moveBlocks(from, to, t.pos)(v.state, v.dispatch)) {
      v.focus();
      this.app.flash("Section moved: ⌘Z puts it back");
    }
  }

  dragEnd() {
    this.drag = null;
    this.mark(null);
    for (const x of this.el.querySelectorAll(".nav-moving")) x.classList.remove("nav-moving");
  }

  // Right-click a heading: move it up or down, promote or demote it (with its subheadings), select
  // or delete it with its content; a figure or table: move it up or down
  menu(e) {
    const item = e.target.closest(".nav-item[draggable]");
    if (!item) return;
    e.preventDefault();
    const v = this.app.view;
    const pos = Number(item.dataset.pos);
    const heading = v.state.doc.nodeAt(pos)?.type.name === "heading";
    const run = (c, note) => () => { if (c(v.state, v.dispatch)) { v.focus(); if (note) this.app.flash(note); } };
    const can = (c) => c(v.state);
    let items;
    if (heading) {
      items = [
        { label: "Move Up", disabled: !can(cmd.moveSection(pos, -1)), run: run(cmd.moveSection(pos, -1)) },
        { label: "Move Down", disabled: !can(cmd.moveSection(pos, 1)), run: run(cmd.moveSection(pos, 1)) }, "-",
        { label: "Promote", disabled: !can(cmd.shiftSection(pos, -1)), run: run(cmd.shiftSection(pos, -1)) },
        { label: "Demote", disabled: !can(cmd.shiftSection(pos, 1)), run: run(cmd.shiftSection(pos, 1)) }, "-",
        { label: "Select Heading and Content", run: run(cmd.selectSection(pos)) },
        { label: "Delete Heading and Content", run: run(cmd.deleteSection(pos), "Section deleted: ⌘Z puts it back") },
      ];
    } else {
      // A figure or table: up before the item above it, down after the item below it
      const all = [...this.el.querySelectorAll(".nav-item")].filter((x) => !x.classList.contains("nav-title"));
      const i = all.indexOf(item);
      const r = cmd.sectionRange(v.state.doc, pos);
      const up = i > 0 ? Number(all[i - 1].dataset.pos) : null;
      const below = i < all.length - 1 ? cmd.sectionRange(v.state.doc, Number(all[i + 1].dataset.pos)) : null;
      const down = below ? (v.state.doc.nodeAt(below.from).type.name === "heading" ? below.from + v.state.doc.nodeAt(below.from).nodeSize : below.to) : null;
      items = [
        { label: "Move Up", disabled: up === null, run: run(cmd.moveBlocks(r.from, r.to, up)) },
        { label: "Move Down", disabled: down === null, run: run(cmd.moveBlocks(r.from, r.to, down)) },
      ];
    }
    this.app.contextMenu.show(items, e.clientX, e.clientY);
  }
}

// 2. The typeset pages: exactly what PDF export gives, drawn as the pane scrolls to them. In Pages
// Beside (beside.js) the pane is large and has its own zoom: the pages fit its width to start, a
// pinch or ⌘-scroll over them (or the − Fit Width + bar at its top) makes them bigger or smaller,
// and each picture is asked for at the size it's shown, in steps, so a small change reuses it.
export class Preview {
  constructor(el, app) {
    this.el = el;
    this.app = app;
    this.rev = 0;
    this.pages = [];
    this.zoom = 1;   // (a share of fitting the pane's width: Pages Beside only)
    this.bar = document.createElement("div");
    this.bar.className = "preview-bar";
    this.bar.innerHTML = '<button data-pz="out" title="Smaller pages" aria-label="Smaller pages">−</button>'
      + '<button data-pz="fit" class="pz-fit" title="The pages as wide as the pane">Fit Width</button>'
      + '<button data-pz="in" title="Bigger pages" aria-label="Bigger pages">+</button><span class="pz-pct"></span>';
    for (const b of this.bar.querySelectorAll("[data-pz]")) {
      b.onclick = () => this.setZoom(b.dataset.pz === "fit" ? 1 : clampPaneZoom(this.zoom * (b.dataset.pz === "in" ? 1.25 : 0.8)));
    }
    this.list = document.createElement("div");
    this.list.className = "preview-pages";
    el.replaceChildren(this.bar, this.list);
    this.observer = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) this.load(e.target);
    }, { root: el, rootMargin: "400px" });
    // (a double-click on a page's running head: Document Info's Short title, app.pageDoubleClick)
    el.addEventListener("dblclick", (e) => {
      const box = e.target.closest(".preview-page");
      if (!box) return;
      const r = box.getBoundingClientRect();
      if (r.height) this.app.pageDoubleClick(Number(box.dataset.index) + 1, (e.clientY - r.top) / r.height);
    });
    // (the pane made wider or narrower, by the divider or the window: pictures at the new size)
    el.addEventListener("beside-resized", () => this.refresh());
    // (the pages scrolled by hand: a followed reference's place no longer held there, markSpot)
    for (const type of ["wheel", "pointerdown", "keydown"]) el.addEventListener(type, () => { this.spotHeld = null; }, { passive: true });
    // (and the place in the pages kept: the page at the pane's top stays there as the pages grow or shrink)
    el.addEventListener("scroll", () => { if (!this.restoring) this.anchor = this.placeNow(); }, { passive: true });
    if (typeof ResizeObserver !== "undefined") {
      let last = 0;
      new ResizeObserver(() => {
        const w = el.clientWidth;
        if (Math.abs(w - last) < 2) return;
        last = w;
        this.keepPlace();
        if (document.body.classList.contains("beside-dragging")) return;
        clearTimeout(this.resizeTimer);
        this.resizeTimer = setTimeout(() => this.refresh(), 150);
      }).observe(el);
    }
    // (a pinch or ⌘-scroll over the pages, in Pages Beside: these pages zoom, not the text)
    watchZoomGestures(el, { zoom: () => this.liveZoom ?? this.zoom, by: (f, x, y) => this.zoomBy(f, x, y), end: () => this.endZoom(),
      skip: () => !document.body.classList.contains("layout-beside") });
    this.figureDrag = new PageFigureDrag(this, app);   // (a figure dragged to another place on the pages)
    this.showZoom();
  }

  // Pages Beside's bar: the size the pages are shown at, as Word gives a zoom (100%: their printed size)
  showZoom() {
    const box = this.list.firstElementChild, p = this.pages[0];
    const pct = box && p ? Math.round((box.offsetWidth / (p.w * (96 / 25.4))) * 100) : 0;
    this.bar.querySelector(".pz-pct").textContent = pct ? `${pct}%` : "";
    this.bar.querySelector(".pz-fit").classList.toggle("on", Math.abs(this.zoom - 1) < 0.005);
  }

  setZoom(z) {
    const first = this.firstShown();
    this.zoom = clampPaneZoom(z);
    this.list.style.setProperty("--pz", String(this.zoom));
    if (first) this.el.scrollTop += first.box.getBoundingClientRect().top - first.top;   // (the page at the top stays)
    this.showZoom();
    this.refresh();
  }

  // Where the pane is in the pages: the page at its top and how far down it (a share of its height)
  placeNow() {
    const top = this.el.scrollTop;
    for (const box of this.list.children) {
      if (box.offsetTop + box.offsetHeight > top) return { i: Number(box.dataset.index), f: Math.max(0, (top - box.offsetTop) / (box.offsetHeight || 1)) };
    }
    return null;
  }

  keepPlace() {
    const a = this.anchor, box = a && this.list.children[a.i];
    if (!box) return;
    this.restoring = true;
    this.el.scrollTop = box.offsetTop + a.f * box.offsetHeight;
    requestAnimationFrame(() => { this.restoring = false; });
    setTimeout(() => { this.restoring = false; }, 50);
  }

  firstShown() {
    const top = this.el.getBoundingClientRect().top;
    for (const box of this.list.children) {
      const r = box.getBoundingClientRect();
      if (r.bottom > top) return { box, top: r.top };
    }
    return null;
  }

  // A pinch or ⌘-wheel turn: the pages resized at once, the spot under (x, y) kept still; their
  // pictures asked for at the new size when it stops (endZoom)
  zoomBy(f, x, y) {
    const z = clampPaneZoom((this.liveZoom ?? this.zoom) * f);
    const boxes = [...this.list.children];
    if (!boxes.length) return;
    const hit = boxes.find((b) => b.getBoundingClientRect().bottom >= y) || boxes[boxes.length - 1];
    const r = hit.getBoundingClientRect(), fx = (x - r.left) / r.width, fy = (y - r.top) / r.height;
    this.liveZoom = z;
    this.list.style.setProperty("--pz", String(z));
    const r2 = hit.getBoundingClientRect();
    this.el.scrollLeft += r2.left + fx * r2.width - x;
    this.el.scrollTop += r2.top + fy * r2.height - y;
    this.showZoom();
  }

  endZoom() {
    if (this.liveZoom == null) return;
    this.zoom = this.liveZoom;
    this.liveZoom = null;
    this.showZoom();
    this.refresh();
  }

  // The divider being dragged (beside.js): the pages scaled as they are, by a transform the
  // compositor draws (nothing laid out or painted again, no picture asked for), the page at the
  // pane's top kept there; laid out at the new width when it's let go (keepPlace, refresh)
  scaleBegin() {
    const list = this.list, w = list.offsetWidth;
    if (!w) return;
    this.scaling = { w, chrome: this.el.offsetWidth - w, place: this.placeNow() };
    list.style.width = `${w}px`;
    list.style.transformOrigin = `0 ${Math.max(0, this.el.scrollTop - list.offsetTop)}px`;
    list.style.willChange = "transform";
  }

  scaleTo(paneWidth) {
    const s = this.scaling;
    if (!s) return;
    this.list.style.transform = `scale(${Math.max(0.05, (paneWidth - s.chrome) / s.w).toFixed(4)})`;
  }

  scaleEnd() {
    const s = this.scaling;
    if (!s) return;
    this.scaling = null;
    const st = this.list.style;
    st.transform = st.transformOrigin = st.willChange = st.width = "";
    if (s.place) { this.anchor = s.place; this.keepPlace(); }
  }

  update(result, docId) {
    // (another document's pages start again at rev 1: its pictures are never the old ones')
    const sameDoc = this.docId === docId;
    this.docId = docId;
    this.rev = result.rev;
    const same = sameDoc && this.pages.length === result.pages.length && this.pages.every((p, i) => p.w === result.pages[i].w && p.h === result.pages[i].h);
    this.pages = result.pages;
    this.figureDrag.update(result);
    if (!same) {
      this.list.innerHTML = "";
      result.pages.forEach((p, i) => {
        const box = document.createElement("div");
        box.className = "preview-page";
        box.style.aspectRatio = `${p.w} / ${p.h}`;
        box.dataset.index = i;
        box.innerHTML = `<img alt=""><span class="preview-num">${i + 1}</span>`;
        // (what's under the pointer, in the text: app.pageClick)
        box.onclick = (e) => {
          const r = box.getBoundingClientRect();
          this.app.pageClick(i + 1, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
        };
        this.list.appendChild(box);
        this.observer.observe(box);
      });
      this.showZoom();
    } else {
      this.refresh(true);
    }
  }

  // The pictures in view (and just past) asked for again: at a new size (the pane resized or zoomed),
  // or of new pages (fresh); the others when they're scrolled to
  refresh(fresh = false) {
    const pr = this.el.getBoundingClientRect();
    for (const box of this.list.children) {
      const r = box.getBoundingClientRect();
      if (r.bottom > pr.top - 400 && r.top < pr.bottom + 400) this.load(box);
      else if (fresh) box.dataset.rev = "";
    }
    this.showZoom();
  }

  load(box) {
    const i = Number(box.dataset.index);
    const p = this.pages[i];
    if (!p || !box.clientWidth) return;
    if (document.body.classList.contains("beside-dragging")) return;   // (the divider being dragged: the pictures stretched until it's let go, then refresh)
    const px = box.clientWidth * (window.devicePixelRatio || 1);
    const scale = pictureScale(px / (p.w / 25.4 * 72));
    if (box.dataset.rev === String(this.rev) && box.dataset.scale === String(scale)) return;
    const img = new Image();
    const rev = this.rev;
    img.onload = () => {
      if (rev < Number(box.dataset.loaded || 0)) return;
      box.querySelector("img").src = img.src;
      box.dataset.loaded = rev;
    };
    img.src = pageUrl(this.docId, rev, i, scale);
    box.dataset.rev = String(rev);
    box.dataset.scale = String(scale);
  }

  highlight(page) {
    for (const box of this.list.children) box.classList.toggle("current", Number(box.dataset.index) === page - 1);
  }

  scrollToPage(page) {
    const box = this.list.children[page - 1];
    if (box) box.scrollIntoView({ block: "nearest" });
  }

  // A place on a page shown and lit up for a moment (a cross-reference followed: app.showOnPages):
  // rects, [x0, top, x1, bottom] in points on that page (w by h points), marked. box: the whole item
  // (a figure with its legend), put in the middle of the pane, even when it's in view already, with
  // the marks in view when it's taller than the pane (panelrefs.js centreDelta); top: a heading, near
  // the pane's top instead. Scrolled gently, as the pane scrolls to a page. The page is marked as the
  // current one, and kept in view while the marks show and the cursor stays where it went (sel:
  // holding)
  markSpot(page, rects, w, h, ms = 4000, { box = null, top = false, sel = null } = {}) {
    const el = this.list.children[page - 1];
    if (!el || !rects || !rects.length || !(w > 0) || !(h > 0)) return null;
    for (const m of this.list.querySelectorAll(".page-mark")) m.remove();
    clearTimeout(this.markTimer);
    const pct = (v, of) => `${((v / of) * 100).toFixed(3)}%`;
    const marks = rects.map(([x0, y0, x1, y1]) => {
      const m = document.createElement("div");
      m.className = "page-mark";
      m.style.left = pct(x0, w);
      m.style.top = pct(y0, h);
      m.style.width = pct(x1 - x0, w);
      m.style.height = pct(y1 - y0, h);
      el.appendChild(m);
      return m;
    });
    this.highlight(page);
    const r = el.getBoundingClientRect(), pr = this.el.getBoundingClientRect();
    const sy = (v) => r.top + (v / h) * r.height, sx = (v) => r.left + (v / w) * r.width;
    const lit = { top: sy(Math.min(...rects.map((x) => x[1]))), bottom: sy(Math.max(...rects.map((x) => x[3]))),
      left: sx(Math.min(...rects.map((x) => x[0]))), right: sx(Math.max(...rects.map((x) => x[2]))) };
    const whole = box ? { top: sy(box[1]), bottom: sy(box[3]), left: sx(box[0]), right: sx(box[2]) } : lit;
    const view = { top: pr.top + this.bar.offsetHeight, bottom: pr.top + this.el.clientHeight };
    const dy = centreDelta(whole, view, { focus: box ? lit : null, top, gap: 12,
      scroll: { now: this.el.scrollTop, max: this.el.scrollHeight - this.el.clientHeight } });
    // (pages zoomed wider than the pane: across to the item's middle, or to the marks' left edge when
    // it's wider than the pane)
    let dx = 0;
    if (this.el.scrollWidth > this.el.clientWidth + 1) {
      const width = this.el.clientWidth;
      dx = whole.right - whole.left <= width - 24 ? (whole.left + whole.right) / 2 - (pr.left + width / 2) : lit.left - pr.left - 12;
      dx = Math.round(Math.min(Math.max(dx, -this.el.scrollLeft), this.el.scrollWidth - width - this.el.scrollLeft));
    }
    const held = { page, until: performance.now() + ms, sel };
    this.spotHeld = held;
    clearTimeout(this.landTimer);
    const to = { top: this.el.scrollTop + dy, left: this.el.scrollLeft + dx };
    if (dy || dx) {
      try { this.el.scrollTo({ ...to, behavior: "smooth" }); } catch { this.el.scrollTop = to.top; this.el.scrollLeft = to.left; }
      // (and there for sure once a smooth scroll is over: WebKit's can stall, as in a window that
      // isn't drawn; not when the pages were scrolled by hand meanwhile, or something else followed)
      this.landTimer = setTimeout(() => {
        if (this.spotHeld !== held) return;
        if (Math.abs(this.el.scrollTop - to.top) > 1) this.el.scrollTop = to.top;
        if (Math.abs(this.el.scrollLeft - to.left) > 1) this.el.scrollLeft = to.left;
      }, 800);
    }
    this.markTimer = setTimeout(() => { for (const m of marks) m.remove(); }, ms);
    return { page, marks: marks.length, scrolled: !!(dy || dx), dy, dx, to, box: box || null, rects, w, h };
  }

  // A followed reference's place still shown (markSpot): the page it's on kept marked and in view
  // while its marks show and the cursor stays where the reference took it (sel: the editor's
  // selection now), so Pages Beside's following the cursor doesn't scroll the pages away meanwhile
  holding(sel) {
    const h = this.spotHeld;
    return !!h && performance.now() < h.until && !!h.sel && !!sel && h.sel.eq(sel);
  }

  // Pages Beside: a page brought into view gently, when it isn't already (beside.js revealTop)
  reveal(page) {
    const box = this.list.children[page - 1];
    if (!box) return;
    const r = box.getBoundingClientRect(), pr = this.el.getBoundingClientRect();
    const top = revealTop(r, { top: pr.top + this.bar.offsetHeight, bottom: pr.bottom }, this.el.scrollTop);
    if (top == null) return;
    try { this.el.scrollTo({ top, behavior: "smooth" }); } catch { this.el.scrollTop = top; }
  }
}
