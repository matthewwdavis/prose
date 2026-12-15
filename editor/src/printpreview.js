// Print Preview (View ▸ Print Preview, File ▸ Print Preview, ⌥⌘P): the typeset pages filling the
// window, as the PDF export will print them, with the page you're on, zoom (opening at actual size;
// fit width, bigger, smaller), Export PDF… and Close (Esc). The pages are the ones prose typesets as you write.
// Its zoom is its own (10%–500%), not the editing view's: a pinch or ⌘-scroll here zooms these pages.
import { pageUrl } from "./rpc.js";
import { clampZoom, watchZoomGestures } from "./zoom.js";

const MM = 96 / 25.4;   // CSS px per millimetre at actual size

export class PrintPreview {
  constructor(app) {
    this.app = app;
    this.el = null;
    this.zoom = "100";   // (actual size: it opens so every time, show)
  }

  get open() { return !!this.el; }

  async show() {
    const app = this.app;
    if (this.el) return;
    // (at actual size each time it opens, whatever zoom it was last left at)
    this.zoom = "100";
    if (!app.lastRender || !app.lastRender.pages || !app.lastRender.pages.length) {
      app.scheduleRender(0);
      for (let i = 0; i < 100 && !(app.lastRender && app.lastRender.pages && app.lastRender.pages.length); i++) await new Promise((r) => setTimeout(r, 100));
      if (!app.lastRender || !app.lastRender.pages || !app.lastRender.pages.length) { app.flash("The pages aren't typeset yet: try again in a moment"); return; }
    }
    const el = document.createElement("div");
    el.className = "print-preview";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Print Preview");
    el.innerHTML = `<div class="pp-bar">
        <span class="pp-title">Print Preview</span><span class="pp-page"></span>
        <span class="pp-zoom"><button data-z="out" title="Smaller" aria-label="Smaller">−</button><button data-z="fit" title="Fit the width">Fit Width</button><button data-z="100" title="Actual size">100%</button><button data-z="in" title="Bigger" aria-label="Bigger">+</button></span>
        <span class="pp-actions"><button class="pp-export">Export PDF…</button><button class="pp-close primary">Close</button></span>
      </div><div class="pp-pages"></div>`;
    document.body.appendChild(el);
    this.el = el;
    el.querySelector(".pp-close").onclick = () => this.close();
    el.querySelector(".pp-export").onclick = () => { this.close(); app.run("exportPdf"); };
    for (const b of el.querySelectorAll("[data-z]")) b.onclick = () => this.setZoom(b.dataset.z);
    this.keys = (e) => {
      if (e.key === "Escape") { e.preventDefault(); this.close(); }
      else if ((e.metaKey || e.ctrlKey) && (e.key === "=" || e.key === "+")) { e.preventDefault(); this.setZoom("in"); }
      else if ((e.metaKey || e.ctrlKey) && e.key === "-") { e.preventDefault(); this.setZoom("out"); }
    };
    document.addEventListener("keydown", this.keys, true);
    this.pagesEl = el.querySelector(".pp-pages");
    this.pagesEl.addEventListener("scroll", () => this.onScroll(), { passive: true });
    this.resize = () => this.layout();
    // (a pinch or ⌘-scroll: the sheets made bigger or smaller as it goes, the spot under the fingers
    // kept; the pages' pictures asked for at the new size once it stops)
    this.unwatch = watchZoomGestures(this.pagesEl, { zoom: () => this.liveScale ?? this.scale ?? 1,
      by: (f, x, y) => this.zoomBy(f, x, y), end: () => this.endZoom() });
    window.addEventListener("resize", this.resize);
    // (a double-click on a sheet's running head: as on the typeset pages beside the text, Document
    // Info at its Short title, app.pageDoubleClick; the preview closed first, as Export PDF… closes it,
    // so the dialog and its keys are the window's own)
    this.pagesEl.addEventListener("dblclick", (e) => this.headDoubleClick(e));
    this.layout();
  }

  headDoubleClick(e) {
    const box = e.target.closest(".pp-sheet");
    if (!box) return false;
    const r = box.getBoundingClientRect();
    const fy = r.height ? (e.clientY - r.top) / r.height : -1;
    if (!this.app.onRunningHead(fy)) return false;
    const page = [...this.pagesEl.children].indexOf(box) + 1;
    e.preventDefault();
    this.close();
    return this.app.pageDoubleClick(page, fy);
  }

  close() {
    if (!this.el) return;
    document.removeEventListener("keydown", this.keys, true);
    window.removeEventListener("resize", this.resize);
    this.liveScale = null;
    if (this.unwatch) this.unwatch();
    this.el.remove();
    this.el = null;
    this.app.view.focus();
  }

  setZoom(z) {
    const now = this.scale || 1;
    this.zoom = z === "in" ? clampZoom(now * 1.25) : z === "out" ? clampZoom(now / 1.25) : z;
    this.layout();
  }

  // A pinch or a ⌘-wheel turn: the sheets resized at once, the spot under (x, y) kept still
  zoomBy(f, x, y) {
    const s = clampZoom((this.liveScale ?? this.scale ?? 1) * f, true);
    const sheets = [...this.pagesEl.children];
    if (!sheets.length) return;
    const hit = sheets.find((b) => b.getBoundingClientRect().bottom >= y) || sheets[sheets.length - 1];
    const r = hit.getBoundingClientRect(), fx = (x - r.left) / r.width, fy = (y - r.top) / r.height;
    this.liveScale = s;
    this.sizeSheets(s);
    const r2 = hit.getBoundingClientRect();
    this.pagesEl.scrollLeft += r2.left + fx * r2.width - x;
    this.pagesEl.scrollTop += r2.top + fy * r2.height - y;
  }

  endZoom() {
    if (this.liveScale == null) return;
    this.zoom = clampZoom(this.liveScale);
    this.liveScale = null;
    this.layout();
  }

  // Each sheet's size at a scale
  sizeSheets(scale) {
    const pages = this.app.lastRender.pages;
    [...this.pagesEl.children].forEach((box, i) => {
      const p = pages[i];
      if (!p) return;
      box.style.width = `${Math.round(p.w * MM * scale)}px`;
      box.style.height = `${Math.round((p.h || p.w * 1.414) * MM * scale)}px`;
    });
  }

  // Each page at the zoom: its picture asked for at the size it's shown (sharp on a Retina screen)
  layout() {
    const res = this.app.lastRender, docId = this.app.docId;
    const pages = res.pages;
    const avail = this.pagesEl.clientWidth - 48;
    const widest = Math.max(...pages.map((p) => p.w));
    this.scale = this.zoom === "fit" ? clampZoom(avail / (widest * MM)) : this.zoom === "100" ? 1 : Number(this.zoom);
    // (the same sheets kept when there are as many, so the place in the pages is kept too)
    const same = this.pagesEl.children.length === pages.length;
    if (!same) this.pagesEl.innerHTML = "";
    const dpr = window.devicePixelRatio || 1;
    pages.forEach((p, i) => {
      const w = p.w * MM * this.scale;
      let box = same ? this.pagesEl.children[i] : null;
      if (!box) {
        box = document.createElement("div");
        box.className = "pp-sheet";
        const img = document.createElement("img");
        img.alt = `Page ${i + 1}`;
        img.loading = "lazy";
        box.appendChild(img);
        this.pagesEl.appendChild(box);
      }
      const src = pageUrl(docId, res.rev, i, (w * dpr) / (p.w / 25.4 * 72));
      if (box.dataset.src !== src) { box.querySelector("img").src = src; box.dataset.src = src; }
    });
    this.sizeSheets(this.scale);
    this.onScroll();
  }

  onScroll() {
    if (!this.el) return;   // (a scroll that arrives after it's closed)
    const sheets = [...this.pagesEl.children];
    const mid = this.pagesEl.getBoundingClientRect().top + this.pagesEl.clientHeight / 3;
    let current = 1;
    sheets.forEach((s, i) => { if (s.getBoundingClientRect().top <= mid) current = i + 1; });
    this.el.querySelector(".pp-page").textContent = `Page ${current} of ${sheets.length}`;
  }
}
