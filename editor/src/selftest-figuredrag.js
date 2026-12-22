// The self-test's checks of figures dragged in Print Layout, and let go between two paragraphs (Here) in
// Print Layout and on the typeset pages: figuredrag.js. (The drag to a page's ends on the typeset pages is
// selftest.js's.) Each makes its own document and puts the view back as it was. Nothing is where a pixel
// says: every point is worked out from what's on screen.

import { NodeSelection, TextSelection } from "prosemirror-state";
import { call } from "./rpc.js";
import { placeOf } from "./figureplace.js";
import { schema } from "./schema.js";

const N = schema.nodes;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const t = (x) => schema.text(x);

// A two-column paper: one figure as wide as a column after its first mention, one wider further on
async function paper(app) {
  const v = app.view;
  app.prefs.last_journal = "biorxiv_house";
  app.dirty = false;
  await app.newDocument(true);
  const info = await call("selftest_figure", app.docId);
  const para = (k) => N.paragraph.create(null, t(`Paragraph ${k}. ${"The trees grew through the season and were measured each week. ".repeat(6)}`));
  const fig = (id, width) => N.figure.create({ id, asset: info.asset, width, height: Math.round(width * info.height / info.width), autocrop: false }, N.figcaption.create(null, t(`The legend of ${id}.`)));
  const paras = (from, n) => Array.from({ length: n }, (_, k) => para(from + k));
  v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Figures dragged")), N.heading.create({ level: 1 }, t("Introduction")),
    ...paras(1, 2), N.paragraph.create(null, [t("As "), N.xref.create({ target: "fig-drag01" }), t(" shows, the trees grew.")]),
    fig("fig-drag01", 80), ...paras(3, 22), fig("fig-drag02", 170), ...paras(25, 3)]));
  await app.render();
  await wait(200);
}

const tools = (app) => {
  const v = app.view;
  const until = async (ok, ms = 8000) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await wait(40); return !!ok(); };
  const figAt = (id) => { let at = null; v.state.doc.descendants((n, p) => { if (n.type === N.figure && n.attrs.id === id) at = p; return at === null; }); return at; };
  const place = (id) => placeOf(v.state.doc.nodeAt(figAt(id)).attrs);
  const send = (type, target, [x, y], more = {}) => target.dispatchEvent(new (type.startsWith("pointer") ? PointerEvent : MouseEvent)(type,
    { bubbles: true, cancelable: true, button: 0, buttons: type.endsWith("up") ? 0 : 1, clientX: x, clientY: y, ...(type.startsWith("pointer") ? { pointerId: 7 } : {}), ...more }));
  // (as a mouse does it: the press as both events, the drag past its first few pixels)
  const press = (target, q, more) => { send("pointerdown", target, q, more); send("mousedown", target, q, more); };
  const start = (target, q, more) => { press(target, q, more); send("pointermove", window, [q[0] + 12, q[1] + 3]); };
  const middle = (r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
  const show = async (el) => { const r = el.getBoundingClientRect(), s = app.scroller.getBoundingClientRect(); app.scroller.scrollTop += r.top + r.height / 2 - (s.top + s.height / 2); await wait(60); };
  // (the text of the block before a figure, and after it)
  const round = (id) => { const p = v.state.doc.resolve(figAt(id)), of = (n) => (n ? n.textContent.slice(0, 13) : ""); return [of(p.nodeBefore), of(v.state.doc.resolve(figAt(id) + p.nodeAfter.nodeSize).nodeAfter)]; };
  const paraPos = (k) => { let at = null; v.state.doc.forEach((n, p) => { if (n.type === N.paragraph && n.textContent.startsWith(`Paragraph ${k}.`)) at = p; }); return at; };
  // Between a paragraph and the one before it, on screen
  const between = (k) => { const r = v.nodeDOM(paraPos(k)).getBoundingClientRect(); return [r.left + r.width / 2, r.top - 2]; };
  const tip = () => document.querySelector(".figure-drag-tip")?.textContent || "";
  const clean = () => !document.querySelector(".figure-spot, .figure-ghost, .figure-drag-tip, .figure-here, .no-figure, #figure-drop-layer") && !document.body.classList.contains("figure-dragging");
  const escape = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  return { v, until, figAt, place, send, press, start, middle, show, round, paraPos, between, tip, clean, escape };
};

export async function figureDragChecks({ check, app }) {
  const T = tools(app), { v, until, figAt, place, send, press, start, middle, show, round, paraPos, between, tip, clean, escape } = T;
  const A = "fig-drag01", B = "fig-drag02";
  const fig = (id = A) => v.nodeDOM(figAt(id)), art = (id = A) => fig(id).querySelector(".figure-art");
  const drag = () => app.sheetDrag;
  const sheet = (page) => document.querySelector(`#figure-drop-layer .figure-sheet[data-page="${page}"]`);
  const inView = async (layout, run) => {
    const was = { layout: app.layoutNow(), pagesHidden: !!app.prefs.view.pagesHidden }, journal = app.prefs.last_journal, zoom = app.preview.zoom;
    try {
      await paper(app);
      await app.setView(layout === "print" ? { layout } : { layout, pagesHidden: false });
      await app.render();
      await wait(200);
      const r = {}, seen = {};
      await run(r, seen);
      return (Object.keys(r).length && Object.values(r).every(Boolean)) || JSON.stringify({ ...r, seen });
    } finally {
      if (drag().now) drag().cancel();
      app.preview.setZoom(zoom);
      app.prefs.last_journal = journal;
      await app.setView(was);
      app.dirty = false;
    }
  };

  await check("Dragging a figure in Print Layout: from its picture only, never its legend or while it's cropped, and not by a click that shakes; the same places as on the typeset pages show on each sheet, one's grey with why; let go on one, it prints there; Escape, or letting go on itself, changes nothing; Undo takes a drop back; from its band on the page it prints on it's dragged again, and a click there still goes to it in the text", () => inView("print", async (r, seen) => {
    await show(art());
    const on = () => middle(art().getBoundingClientRect());
    // (the legend is text: a drag there selects)
    start(fig().querySelector(".figure-caption"), middle(fig().querySelector(".figure-caption").getBoundingClientRect()));
    r.legend = !drag().now && clean();
    send("pointerup", window, on());
    // (cropping by hand: its handles, and the picture, are the crop's)
    v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, figAt(A))));
    app.run("cropPicture");
    r.cropping = fig().classList.contains("cropping");
    start(art(), on());
    r.cropped = !drag().now;
    send("pointerup", window, on());
    escape();
    r.cropDone = await until(() => !fig().classList.contains("cropping"));
    // (a click that moves a little: the figure selected, no more)
    v.dispatch(v.state.tr.setSelection(TextSelection.atStart(v.state.doc)));
    await show(art());
    press(art(), on());
    send("pointermove", window, [on()[0] + 3, on()[1] + 1]);
    r.shaky = drag().now?.active === false && clean();
    send("pointerup", window, on());
    r.click = !drag().now && v.state.selection.node?.attrs.id === A && place(A).where === "auto";
    // (its places: the ends of each column, on its own page)
    start(art(), on());
    const from = drag().now.pages.from, own = drag().now.sheets.find((s) => s.ok).page;
    r.places = drag().now.active && sheet(own).querySelectorAll(".figure-spot").length === 4 && !!document.querySelector(".figure-ghost img");
    r.home = tip() === "Where it is now";
    r.greyed = [...document.querySelectorAll(".figure-sheet")].every((s) => (Number(s.dataset.page) >= from && Number(s.dataset.page) <= drag().now.pages.to) !== s.classList.contains("no-figure"));
    escape();
    r.escape = !drag().now && clean() && place(A).where === "auto";
    start(art(), on());
    send("pointerup", window, on());
    r.itself = !drag().now && clean() && place(A).where === "auto";
    // (to the bottom right of page 2, that sheet's foot brought into view; its margin always means the page's end)
    start(art(), on());
    const page = Math.max(2, from);
    const foot = () => { const b = sheet(page).getBoundingClientRect(); return [b.left + b.width * 0.75, b.bottom - 12]; };
    app.scroller.scrollTop += foot()[1] - (app.scroller.getBoundingClientRect().top + app.scroller.clientHeight * 0.6);
    await wait(60);
    // (a paragraph in the middle of the window: where its words are is what stays put)
    const mid = (() => { const w = app.scroller.getBoundingClientRect(), y = w.top + w.height / 2; let el = null; v.state.doc.forEach((n, p) => { const d = n.type === N.paragraph && v.nodeDOM(p), b = d && d.getBoundingClientRect(); if (b && b.bottom > w.top + 40 && b.top < y) el = d; }); return el; })();
    const top = app.scroller.scrollTop, midAt = mid.getBoundingClientRect().top, figHigh = fig().getBoundingClientRect().height;
    send("pointermove", window, foot());
    r.named = tip() === `Page ${page}, bottom right` && sheet(page).querySelectorAll(".figure-spot.on").length === 1;
    seen.tip = tip();
    send("pointerup", window, foot());
    seen.place = place(A);
    r.set = JSON.stringify(place(A)) === JSON.stringify({ where: "bottom", col: "right", page });
    r.selected = v.state.selection.node?.attrs.id === A && clean();
    r.scroll = mid.isConnected && Math.abs(mid.getBoundingClientRect().top - midAt) < 3;
    seen.scroll = { words: mid.getBoundingClientRect().top - midAt, scrolled: app.scroller.scrollTop - top, figure: fig().getBoundingClientRect().height - figHigh, mid: mid.textContent.slice(0, 13) };
    await app.render();
    await wait(200);
    const rec = app.lastRender.placed.find((x) => x.id === A);
    seen.rec = rec;
    r.printed = !!rec && rec.page === page && rec.where === "bottom" && rec.col === "right" && rec.note === null;
    // (the band on that page: a click goes to the figure in the text, a drag moves it on)
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    const band = () => v.dom.querySelector(`.pb-band[data-id="${A}"]`);
    r.band = await until(() => band());
    if (r.band) {
      await show(band());
      press(band(), middle(band().getBoundingClientRect()));
      const held = !(v.state.selection instanceof NodeSelection);
      send("pointerup", window, middle(band().getBoundingClientRect()));
      r.bandClick = held && v.state.selection.node?.attrs.id === A;
      v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
      await show(band());
      start(band(), middle(band().getBoundingClientRect()));
      r.bandDrag = drag().now?.active === true && !(v.state.selection instanceof NodeSelection);
      const head = () => { const b = sheet(page).getBoundingClientRect(); return [b.left + b.width * 0.25, b.top + 12]; };
      app.scroller.scrollTop += head()[1] - (app.scroller.getBoundingClientRect().top + app.scroller.clientHeight * 0.4);
      await wait(60);
      send("pointermove", window, head());
      send("pointerup", window, head());
      r.again = JSON.stringify(place(A)) === JSON.stringify({ where: "top", col: "left", page });
      await wait(700);   // (its own Undo: the history joins changes half a second apart)
      app.run("undo");
      r.undoOne = place(A).where === "bottom";
    }
    app.run("undo");
    seen.undone = place(A);
    r.undone = place(A).where === "auto";
  }));

  await check("Let go between two paragraphs in Print Layout: a line shows there and the figure is typed there, kept Here, in one Undo, the window and what was selected staying put; one wider than a column can't be, the line grey with why; the place just under it keeps it where it is", () => inView("print", async (r, seen) => {
    const on = (id = A) => middle(art(id).getBoundingClientRect());
    const line = () => document.querySelector(".figure-here");
    await show(art());
    const before = round(A), doc = v.state.doc;
    start(art(), on());
    app.scroller.scrollTop += between(6)[1] - (app.scroller.getBoundingClientRect().top + app.scroller.clientHeight / 2);
    await wait(60);
    send("pointermove", window, between(6));
    seen.tip = tip();
    r.line = !!line() && !line().classList.contains("no") && /^Here, on page \d+$/.test(tip()) && !document.querySelector(".figure-spot.on");
    // (drawn between the two)
    const above = v.nodeDOM(paraPos(5)).getBoundingClientRect().bottom, below = v.nodeDOM(paraPos(6)).getBoundingClientRect().top, y = line()?.getBoundingClientRect().top;
    seen.y = [above, y, below];
    r.there = y > above - 6 && y < below + 6;
    // (the paragraph above the line, at its place in the window when the figure goes in under it)
    const still = () => v.nodeDOM(paraPos(5)).getBoundingClientRect().top, y5 = still();
    send("pointerup", window, between(6));
    r.typed = round(A).join() === "Paragraph 5. ,Paragraph 6. ".split(",").join() && place(A).where === "here";
    seen.round = round(A);
    r.still = Math.abs(still() - y5) < 3;
    seen.still = still() - y5;
    r.selected = v.state.selection.node?.attrs.id === A && clean();
    const y6 = still();
    await app.render();
    await wait(200);
    r.after = Math.abs(still() - y6) < 3;
    seen.after = still() - y6;
    r.here = !(app.lastRender.floats || []).some((f) => f.id === figAt(A)) && !fig().classList.contains("fig-away");
    app.run("undo");
    r.undone = v.state.doc.eq(doc);
    // (just under it: where it is, kept)
    await app.render();
    await wait(200);
    await show(art());
    start(art(), on());
    const under = () => { const b = fig().getBoundingClientRect(), n = fig().nextElementSibling; let q = n; while (q && !q.matches("p")) q = q.nextElementSibling; return [b.left + b.width / 2, (b.bottom + Math.min(q.getBoundingClientRect().top, b.bottom + 12)) / 2 + 1]; };
    send("pointermove", window, under());
    seen.under = tip();
    send("pointerup", window, under());
    r.kept = place(A).where === "here" && round(A).join() === before.join();
    // (the wide one: grey, with why, and nothing changes; let go away from the paragraphs' ends it can go across)
    const was = v.state.doc;
    v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, figAt(B))));
    await wait(100);
    await show(art(B));
    start(art(B), on(B));
    app.scroller.scrollTop += between(20)[1] - (app.scroller.getBoundingClientRect().top + app.scroller.clientHeight / 2);
    await wait(60);
    send("pointermove", window, between(20));
    seen.wide = tip();
    r.wide = !!line()?.classList.contains("no") && /^Not here\. It's wider than a column/.test(tip());
    send("pointerup", window, between(20));
    r.wideStays = v.state.doc.eq(was) && clean();
  }));

  await check("Let go between two paragraphs on the typeset pages: a line shows there, in its column, and the figure is typed and printed there, kept Here; the cursor stays in its words and the text stays put; Undo takes it back", () => inView("beside", async (r, seen) => {
    app.preview.setZoom(0.6);
    const pages = app.preview.figureDrag, list = app.preview.list;
    await until(() => pages.places.length && pages.figures.length >= 2);
    const { half, sizes } = app.lastRender.sheet;
    const at = (page, x, y) => { const b = list.children[page - 1].getBoundingClientRect(), [w, h] = sizes[page - 1]; return [b.left + (x / w) * b.width, b.top + (y / h) * b.height]; };
    const show = async (page, y) => { app.preview.el.scrollTop += at(page, 0, y)[1] - (app.preview.el.getBoundingClientRect().top + app.preview.el.clientHeight / 2); await wait(60); };
    // (the cursor in a paragraph, which stays where it is)
    const p9 = paraPos(9) + 20;
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, p9)));
    app.scroller.scrollTop += v.coordsAtPos(p9).top - (app.scroller.getBoundingClientRect().top + app.scroller.clientHeight / 2);
    await wait(100);
    const y0 = v.coordsAtPos(p9).top;
    const b = pages.figures.find((f) => app.pageMap.mapping.map(f.id, 1) === figAt(A));
    // (a paragraph that starts in the middle of a page's text, on the figure's page or a later one)
    const spot = pages.places.find((p) => p[1] >= b.page && p[3] > sizes[0][1] * 0.35 && p[3] < sizes[0][1] * 0.8 && !(p[1] === b.page && (p[2] === 1) === (b.x > half) && p[3] >= b.top - 20 && p[3] <= b.bottom + 20)
      && /^Paragraph \d+\./.test(v.state.doc.nodeAt(p[0])?.textContent || ""));
    seen.spot = spot;
    const name = v.state.doc.nodeAt(spot[0]).textContent.slice(0, 13), doc = v.state.doc, x = spot[2] === 1 ? half + 100 : 150;
    const q = () => at(spot[1], x, spot[3]);
    await show(b.page, (b.top + b.bottom) / 2);
    start(list.children[b.page - 1], at(b.page, b.x > half ? half + 80 : 120, (b.top + b.bottom) / 2));
    await show(spot[1], spot[3]);
    send("pointermove", window, q());
    seen.tip = tip();
    const line = document.querySelector(".figure-here")?.getBoundingClientRect(), box = list.children[spot[1] - 1].getBoundingClientRect(), mid = (box.left + box.right) / 2;
    r.line = !!line && tip() === `Here, on page ${spot[1]}` && (spot[2] === 1 ? line.left > mid : line.right < mid);
    send("pointerup", window, q());
    seen.round = round(A);
    r.typed = round(A)[1] === name && place(A).where === "here" && clean();
    r.cursor = v.state.selection.empty && v.state.selection.$head.parent.textContent.startsWith("Paragraph 9.") && v.state.selection.$head.parentOffset === 19;
    const y = () => v.coordsAtPos(v.state.selection.head).top;
    await app.render();
    await wait(200);
    seen.y = [y0, y()];
    r.still = Math.abs(y() - y0) < 4;
    const now = pages.figures.find((f) => app.pageMap.mapping.map(f.id, 1) === figAt(A));
    r.printed = !!now && !(app.lastRender.floats || []).some((f) => f.id === figAt(A));
    app.run("undo");
    r.undone = v.state.doc.eq(doc);
  }));
}

// The snapshots: a figure dragged in Print Layout, over a page's foot (figure-drag-print), between two paragraphs
// (figure-here-print), a wide one there (figure-here-wide), and between two on the typeset pages (figure-here)
export async function figureDragScene(app, which) {
  const T = tools(app), { v, figAt, send, start, middle, show, between } = T;
  await paper(app);
  const id = which === "figure-here-wide" ? "fig-drag02" : "fig-drag01";
  if (which === "figure-here") {
    await app.setView({ layout: "beside", pagesHidden: false });
    await app.render();
    app.preview.setZoom(0.9);
    await wait(1200);
    const { half, sizes } = app.lastRender.sheet, list = app.preview.list, b = app.lastRender.figures[0];
    const at = (page, x, y) => { const q = list.children[page - 1].getBoundingClientRect(), [w, h] = sizes[page - 1]; return [q.left + (x / w) * q.width, q.top + (y / h) * q.height]; };
    app.preview.el.scrollTop = list.children[b.page - 1].offsetTop - 10;
    await T.until(() => { const i = list.children[b.page - 1].querySelector("img"); return i.src && i.complete && i.naturalWidth > 0; }, 20000);
    await wait(900);
    start(list.children[b.page - 1], at(b.page, b.x > half ? half + 80 : 120, (b.top + b.bottom) / 2));
    const s = app.lastRender.places.find((p) => p[1] === b.page && p[2] === (b.x > half ? 0 : 1) && p[3] > 330) || app.lastRender.places.find((p) => p[1] === b.page && p[3] > b.bottom);
    send("pointermove", window, at(s[1], s[2] === 1 ? half + 90 : 140, s[3] + 3));
    return;
  }
  await app.setView({ layout: "print" });
  await app.zoomTo(0.7);
  await app.render();
  v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, figAt(id))));
  await wait(600);
  const art = v.nodeDOM(figAt(id)).querySelector(".figure-art");
  await show(art);
  start(art, middle(art.getBoundingClientRect()));
  if (which === "figure-drag-print") {
    const b = document.querySelector('.figure-sheet[data-page="2"]');
    app.scroller.scrollTop += b.getBoundingClientRect().top - (app.scroller.getBoundingClientRect().top + 220);
    await wait(200);
    const r = b.getBoundingClientRect();
    send("pointermove", window, [r.left + r.width * 0.75, r.top + 100]);
    return;
  }
  const k = which === "figure-here-wide" ? 20 : 5;
  app.scroller.scrollTop += between(k)[1] - (app.scroller.getBoundingClientRect().top + app.scroller.clientHeight / 2);
  await wait(200);
  send("pointermove", window, between(k));
}
