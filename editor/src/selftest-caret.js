// The self-test's checks of the cursor and the scroll (21 Dec 2026): the text kept still as the pages
// catch up, typing at a page mark and at a legend's title, Break Markers, a click after a copy.
// (A self-test's window is hidden, and WebKit draws no frames in it, so requestAnimationFrame never
// runs: stood in for here, or the sheets would never be laid out as they are in the app.)

import { TextSelection } from "prosemirror-state";
import { call } from "./rpc.js";
import { pagesKey, withLean } from "./pages.js";
import { legendTitleEnd } from "./legends.js";
import { schema } from "./schema.js";

const N = schema.nodes;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function caretChecks({ check, app }) {
  const v = app.view;
  const t = (x) => schema.text(x);
  // (sentences of their own, so the words at a page's start are in one place in the text)
  const TREES = "alder birch cedar dogwood elm fir ginkgo hazel ironwood juniper kauri larch maple nutmeg oak pine quince rowan spruce tamarack".split(" ");
  const filler = (i, k = 3) => N.paragraph.create(null, t(`Paragraph ${i}. ` + Array.from({ length: k * 2 }, (_, n) =>
    `The ${TREES[(i * 7 + n) % 20]} and ${TREES[(i * 3 + n * 5 + 1) % 20]} trees grew through the season and were measured each week in both fields.`).join(" ")));
  // A paper of about ten pages in two columns, five figures in it; the legends' titles run straight into
  // the first panel's letter, as a title being written does
  const build = async () => {
    app.dirty = false;
    app.prefs.last_journal = "biorxiv_house";
    await app.newDocument(true);
    const info = await call("selftest_figure", app.docId);
    const fig = (n) => N.figure.create({ id: `fig-caret${n}`, asset: info.asset, page: 1, width: 120, height: 70, panels: "a,b" }, N.figcaption.create(null, [t(`Growth of the trees in field ${n}`),
      N.panel_label.create({ letters: "a" }), t(" Height of the alder trees through the season, measured each week. "), N.panel_label.create({ letters: "b" }), t(" Width of the birch trunks at breast height.")]));
    // (the template's two columns start at the Introduction)
    const nodes = [N.title.create(null, t("Typing near the page marks")), N.heading.create({ level: 1 }, t("Introduction"))];
    for (let f = 1; f <= 5; f++) { for (let i = 0; i < 7; i++) nodes.push(filler(f * 10 + i, 3 + (i % 3))); nodes.push(fig(f)); }
    for (let i = 0; i < 8; i++) nodes.push(filler(80 + i));
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, nodes));
    await app.render();
    await wait(200);
  };
  // run() in each view, with the document above, frames stood in for, and everything put back
  const inViews = async (views, run) => {
    const raf = window.requestAnimationFrame, caf = window.cancelAnimationFrame;
    const was = { layout: app.layoutNow(), journal: app.prefs.last_journal };
    window.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 16);
    window.cancelAnimationFrame = (h) => clearTimeout(h);
    try {
      const got = {};
      await build();
      for (const layout of views) {
        await app.setView({ layout });
        await app.render();
        await wait(300);
        got[layout] = await run(layout);
      }
      return got;
    } finally {
      window.requestAnimationFrame = raf;
      window.cancelAnimationFrame = caf;
      await app.setView({ layout: was.layout });
      app.prefs.last_journal = was.journal;
      app.dirty = false;
    }
  };
  const marks = () => pagesKey.getState(v.state);
  // A page's (or column's) start inside a paragraph, about the middle of the document
  const midStart = () => {
    const all = [...marks().starts.filter((s) => s.page > 1), ...marks().cols].map((s) => s.pos)
      .filter((p) => p != null && v.state.doc.resolve(p).parent.type === N.paragraph && v.state.doc.resolve(p).parentOffset > 20 && v.state.doc.resolve(p).parent.content.size - v.state.doc.resolve(p).parentOffset > 20);
    return all.sort((a, b) => a - b)[Math.floor(all.length / 2)] ?? null;
  };
  // The cursor put at a place, in the middle of the window
  const park = async (pos, lean = null) => {
    v.dispatch(withLean(v.state.tr.setSelection(TextSelection.create(v.state.doc, pos)), lean));
    const box = app.scroller.getBoundingClientRect();
    app.scroller.scrollTop += v.coordsAtPos(pos, 1).top - (box.top + app.scroller.clientHeight / 2);
    await wait(60);
  };
  const y = () => v.coordsAtPos(v.state.selection.head, 1).top;
  const type = (text) => { for (const ch of text) v.dispatch(v.state.tr.insertText(ch).scrollIntoView()); };

  await check("the line being typed stays where it is on screen when the pages catch up and something above it changes height, in Pages Beside and Print Layout", async () => {
    const got = await inViews(["beside", "print"], async () => {
      const at = midStart();
      if (at == null) return { ok: false, why: "no page starts inside a paragraph" };
      await park(at + 15);
      const moves = {};
      let y0 = y();
      // The marks above go and come back, as a render moves them
      const { starts, cols, floats } = marks();
      app.rawDispatch(v.state.tr.setMeta(pagesKey, { starts: starts.filter((s) => s.pos === 0 || s.pos > at), cols: [], floats }).setMeta("addToHistory", false));
      await wait(80);
      moves.gone = Math.round(y() - y0);
      y0 = y();
      app.rawDispatch(v.state.tr.setMeta(pagesKey, { starts, cols, floats }).setMeta("addToHistory", false));
      await wait(80);
      moves.back = Math.round(y() - y0);
      // Text put in above by something other than typing, then the pages typeset again
      y0 = y();
      v.dispatch(v.state.tr.insert(v.state.doc.child(0).nodeSize, [filler(200, 4), filler(201, 4)]));
      await wait(80);
      moves.above = Math.round(y() - y0);
      y0 = y();
      await app.render();
      await wait(200);
      moves.render = Math.round(y() - y0);
      return { ok: Object.values(moves).every((d) => Math.abs(d) <= 2), ...moves };
    });
    return Object.values(got).every((g) => g.ok) || JSON.stringify(got);
  }, { limit: 900000 });

  await check("letters typed at the end of a page's last line while the pages are being typeset stay on that line, the cursor after them, when the pages arrive", async () => {
    const got = await inViews(["beside", "print"], async () => {
      const at = midStart();
      if (at == null) return { ok: false, why: "no page starts inside a paragraph" };
      await park(at, at);
      const leaned = marks().lean === at;
      const running = app.render();
      for (let i = 0; i < 200 && !app.rendering; i++) await wait(5);
      const inTime = app.rendering;
      type("ome ");
      const head = v.state.selection.head;
      // (the pages of that render on screen, before the one with the later letters: its marks are what's looked at)
      const rev = app.lastRender.rev;
      for (let i = 0; i < 4000 && app.lastRender.rev === rev; i++) await wait(5);
      const { starts, cols, lean } = marks();
      const near = [...starts, ...cols].map((s) => s.pos).filter((p) => p != null && Math.abs(p - head) < 12).map((p) => p - head);
      await running;
      return { ok: leaned && inTime && !near.some((d) => d < 0) && (near.includes(0) ? lean === head : true), leaned, inTime, near, lean: lean == null ? null : lean - head };
    });
    return Object.values(got).every((g) => g.ok) || JSON.stringify(got);
  }, { limit: 900000 });

  await check("typing at the very end of a figure legend's title leaves the page where it is, as typing further on in the legend does, in Pages Beside and Print Layout", async () => {
    const got = await inViews(["beside", "print"], async () => {
      const out = {};
      for (const id of ["fig-caret4"]) for (const where of ["title", "later"]) {
        let pos = null;
        v.state.doc.descendants((n, p) => { if (n.attrs?.id === id) pos = p; return pos === null; });
        const cap = v.state.doc.nodeAt(pos).firstChild, end = legendTitleEnd(cap);
        await park(pos + 2 + (where === "title" ? end : end + 30));
        const y0 = y(), top0 = app.scroller.scrollTop, line = v.coordsAtPos(v.state.selection.head).bottom - y0;
        let worst = 0;
        for (const text of [" x", ". y"]) {
          type(text);
          await wait(60);
          worst = Math.max(worst, Math.abs(y() - y0));
          await app.render();
          await wait(120);
          worst = Math.max(worst, Math.abs(y() - y0));
        }
        out[`${id} ${where}`] = [Math.round(worst), Math.round(app.scroller.scrollTop - top0), Math.round(line)];
      }
      // (a line of the legend may wrap as it's typed: one line's height, no more)
      return { ok: Object.values(out).every(([worst, , line]) => worst <= 2 * line), ...out };
    });
    return Object.values(got).every((g) => g.ok) || JSON.stringify(got);
  }, { limit: 900000 });

  await check("going from one moved figure's legend to another's in Print Layout, and typing at its title's end, shows the legend (the page went back to the figure left, the cursor out of sight in the other)", async () => {
    const got = await inViews(["print"], async () => {
      // (two figures said to print a page after the one they're typed on, as a render says it)
      const ids = ["fig-caret1", "fig-caret5"];
      const moved = () => {
        const { starts, cols } = marks(), floats = [];
        v.state.doc.descendants((n, p) => { if (ids.includes(n.attrs?.id)) floats.push({ page: starts.filter((x) => x.pos != null && x.pos <= p).length + 1, pos: p, where: "top" }); return !n.isTextblock; });
        app.rawDispatch(v.state.tr.setMeta(pagesKey, { starts, cols, floats }).setMeta("addToHistory", false));
      };
      const at = (id) => { let pos = null; v.state.doc.descendants((n, p) => { if (n.attrs?.id === id) pos = p; return pos === null; }); return pos + 2 + legendTitleEnd(v.state.doc.nodeAt(pos).firstChild); };
      const shown = () => { const r = app.scroller.getBoundingClientRect(); return y() >= r.top - 1 && y() < r.bottom; };
      const out = {};
      for (const [k, id] of [ids[0], ids[1], ids[0]].entries()) {
        moved();
        if (marks().away.length !== 2) return { ok: false, why: `${marks().away.length} moved figures` };
        v.focus();
        v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at(id))).scrollIntoView());
        const went = shown();
        await wait(80);
        type(" x");
        await wait(80);
        out[k] = [went, shown()];
      }
      return { ok: Object.values(out).flat().every(Boolean), ...out };
    });
    return Object.values(got).every((g) => g.ok) || JSON.stringify(got);
  }, { limit: 900000 });

  await check("View ▸ Break Markers off: no dotted “Page 2” or dashed “Column 2” lines in the text, the pages as they were, Print Layout's sheets kept; in the menu, the ribbon and the settings", async () => {
    const count = (sel) => v.dom.querySelectorAll(sel).length;
    const was = app.breakMarks();
    try {
      const got = await inViews(["beside", "print"], async (layout) => {
        await app.setView({ breakMarks: true });
        const pages = app.pageCount, on = [count(".pb-draft"), count(".pb-col"), count(".pb-print")];
        app.run("toggleBreakMarks");
        await wait(300);
        await app.render();
        const off = [count(".pb-draft"), count(".pb-col"), count(".pb-print")];
        const kept = (await call("prefs_get")).view.breakMarks === false;
        return { ok: (layout === "beside" ? on[0] > 0 && off[2] === 0 : on[2] > 0 && off[2] === on[2]) && on[1] > 0 && off[0] === 0 && off[1] === 0 && app.pageCount === pages && kept,
          pages: [pages, app.pageCount], on, off, kept };
      });
      return Object.values(got).every((g) => g.ok) || JSON.stringify(got);
    } finally { await app.setView({ breakMarks: was }); }
  }, { limit: 900000 });

  await check("after a copy, ⌘ pressed again early for ⌘V: the click only places the cursor and the paste goes in there, no sentence selected or replaced; with nothing copied, ⌘-click selects the sentence, and ⌘V in the same press goes in where the click was", async () => {
    const keys = async (steps) => { try { await call("selftest_keys", steps); return true; } catch { return false; } };
    if (!(await keys([]))) return true;   // (real clicks and keys: on a Mac)
    await call("selftest_clipboard", "save");
    try {
      await build();
      const text = "Shoots were counted twice. The leaves of each tree were measured by hand in the autumn. Roots were left.";
      const setUp = async () => {
        v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Copy and paste")), N.paragraph.create(null, t(text))]));
        app.scroller.scrollTop = 0;
        v.focus();
        await wait(150);
        return v.state.doc.child(0).nodeSize + 1;
      };
      // (each step waited for, 8 s at most: on a busy Mac a click or a paste reaches the page late)
      const until = async (ok) => { for (let i = 0; i < 160 && !ok(); i++) await wait(50); };
      // (selected, and still selected a moment later: the browser's own selection event for the new text comes after)
      const select = async (from, to) => {
        const there = () => v.state.selection.from === from && v.state.selection.to === to;
        for (let i = 0; i < 20; i++) {
          v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, from, to)));
          await wait(200);
          if (there()) return;
        }
      };
      const click = async (pos, held = true) => {
        const before = v.state.selection;
        const c = v.coordsAtPos(pos);
        await call("selftest_click", c.left + 1, (c.top + c.bottom) / 2, held, 1, null, null, false, held);
        await until(() => !v.state.selection.eq(before));
        await wait(150);
      };
      const spot = text.indexOf("measured"), got = {}, seen = {};
      // (put in at the click, nothing of the paragraph gone; what was pasted isn't looked at, as the Mac's
      // clipboard is shared with whatever else runs)
      const all = () => v.state.doc.textBetween(v.state.doc.child(0).nodeSize, v.state.doc.content.size, "");
      const atSpot = () => all().length > text.length && all().startsWith(text.slice(0, spot)) && all().endsWith(text.slice(spot));
      // ⌘C, ⌘ let go; ⌘ pressed again, the click, ⌘V
      let at = await setUp();
      await select(at, at + 6);
      await keys([["cmd", true], ["key", "c"]]);
      await call("selftest_edit", "copy");   // (as the Edit menu does for ⌘C in the app)
      await keys([["cmd", false]]);
      await wait(150);
      await keys([["cmd", true]]);
      await click(at + spot);
      const s = v.state.selection;
      got.placed = s.empty && Math.abs(s.head - (at + spot)) <= 1;
      seen.placed = [s.from - at, s.to - at];
      await call("selftest_edit", "paste");
      await keys([["cmd", false]]);
      await wait(250);
      await until(atSpot);
      got.pasted = atSpot();
      seen.pasted = all().slice(0, 200);
      // Something typed since the copy: a ⌘-click selects the sentence; ⌘V before ⌘ is let go goes in at the click
      at = await setUp();
      await select(at, at);
      await keys([["key", "k"], ["key", "backspace"]]);
      await wait(100);
      await keys([["cmd", true]]);
      await click(at + spot);
      const picked = v.state.selection;
      got.sentence = !picked.empty && v.state.doc.textBetween(picked.from, picked.to).startsWith("The leaves");
      seen.sentence = [picked.from - at, picked.to - at];
      await call("selftest_edit", "paste");
      await wait(250);
      await until(atSpot);
      got.atClick = atSpot();
      seen.atClick = all().slice(0, 200);
      await keys([["cmd", false]]);
      return Object.values(got).every(Boolean) || JSON.stringify({ got, seen });
    } finally { await call("selftest_clipboard", "restore"); app.dirty = false; }
  }, { limit: 600000 });
}
