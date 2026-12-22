// The self-test's checks of features that meet (22 Dec 2026): a figure reference edited, italics made
// as you type and a figure given a position, all near a page mark with the text kept still; a click
// after a copy with text from another program pasted; and each new command in both ribbons, the menus
// and command search. Each makes its own document. (WebKit draws no frames in a hidden window:
// requestAnimationFrame is stood in for, as in selftest-caret.js.)

import { NodeSelection, TextSelection } from "prosemirror-state";
import { call } from "./rpc.js";
import { pagesKey } from "./pages.js";
import { searchItems } from "./commandsearch.js";
import { schema } from "./schema.js";

const N = schema.nodes, M = schema.marks;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const t = (x) => schema.text(x);

// A two-column paper of several pages: two references to figures in each paragraph, two figures
async function paper(app) {
  const v = app.view;
  app.prefs.last_journal = "biorxiv_house";
  app.dirty = false;
  await app.newDocument(true);
  const info = await call("selftest_figure", app.docId);
  const fig = (id) => N.figure.create({ id, asset: info.asset, page: 1, width: 80, height: Math.round(80 * info.height / info.width), autocrop: false, panels: "a,b,c" }, N.figcaption.create(null, t(`Growth in the field of ${id}.`)));
  const x = (target, panels) => N.xref.create({ target, form: "label", panels });
  const para = (k) => N.paragraph.create(null, [t(`Paragraph ${k}. ${"The trees grew through the season and were measured each week. ".repeat(4)}Height (`), x("fig-tg1", "a"),
    t(`) went up. ${"The leaves were counted by hand in the autumn, field by field. ".repeat(4)}Width (`), x("fig-tg2", "b"), t(") went up as well.")]);
  v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Where features meet")), N.heading.create({ level: 1 }, t("Introduction")),
    ...Array.from({ length: 8 }, (_, k) => para(k + 1)), fig("fig-tg1"), ...Array.from({ length: 10 }, (_, k) => para(k + 9)), fig("fig-tg2"), ...Array.from({ length: 8 }, (_, k) => para(k + 19))]));
  await app.render();
  await wait(200);
}

export async function togetherChecks({ check, app }) {
  const v = app.view;
  const figAt = (id) => { let at = null; v.state.doc.descendants((n, p) => { if (n.type === N.figure && n.attrs.id === id) at = p; return at === null; }); return at; };
  const y = () => v.coordsAtPos(v.state.selection.head, 1).top;
  const lineOf = () => { const c = v.coordsAtPos(v.state.selection.head, 1); return c.bottom - c.top; };
  const park = async (pos) => {
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, pos)));
    const box = app.scroller.getBoundingClientRect();
    app.scroller.scrollTop += v.coordsAtPos(pos, 1).top - (box.top + app.scroller.clientHeight / 2);
    await wait(60);
  };
  // (as ProseMirror gives typing and Backspace to the plugins, what they queue run after each)
  const type = async (text) => {
    for (const ch of text) {
      const { from, to } = v.state.selection;
      if (!v.someProp("handleTextInput", (f) => f(v, from, to, ch))) v.dispatch(v.state.tr.insertText(ch, from, to).scrollIntoView());
      for (let i = 0; i < 4; i++) await Promise.resolve();
    }
  };
  const back = () => v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "Backspace", keyCode: 8 })));
  const framed = async (layout, run) => {
    const raf = window.requestAnimationFrame, caf = window.cancelAnimationFrame, was = { layout: app.layoutNow(), journal: app.prefs.last_journal };
    window.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 16);
    window.cancelAnimationFrame = (h) => clearTimeout(h);
    try {
      await paper(app);
      await app.setView({ layout });
      await app.render();
      await wait(300);
      return await run();
    } finally {
      window.requestAnimationFrame = raf;
      window.cancelAnimationFrame = caf;
      await app.setView({ layout: was.layout });
      app.prefs.last_journal = was.journal;
      app.dirty = false;
    }
  };
  // The paragraph a page or a column starts inside, past the first page: {pos, node}
  const markedPara = () => {
    const { starts, cols } = pagesKey.getState(v.state);
    for (const s of [...starts.filter((x) => x.page > 2), ...cols]) {
      if (s.pos == null) continue;
      const $p = v.state.doc.resolve(s.pos);
      if ($p.parent.type === N.paragraph && $p.parentOffset > 10) return { pos: $p.before(), node: $p.parent };
    }
    return null;
  };
  // What's typed, beside the text around the cursor
  const around = () => { const $f = v.state.selection.$from, b = $f.parent; return [b.textBetween(Math.max(0, $f.parentOffset - 12), $f.parentOffset, "", "~"), b.textBetween($f.parentOffset, Math.min(b.content.size, $f.parentOffset + 8), "", "~")]; };

  for (const layout of ["beside", "print"]) {
    await check(`In a paragraph a page starts in (${layout === "print" ? "Print Layout" : "Pages Beside"}): a figure reference edited in place, a Latin phrase typed after it, and a figure above given a position all leave the cursor where the typing is, its line still on screen as the pages catch up, and only the phrase in italics`, async () => {
      const got = await framed(layout, async () => {
        const r = {}, seen = {};
        const m = markedPara();
        if (!m) return { ok: false, why: "no page starts inside a paragraph" };
        // (the cursor after the paragraph's first reference: it has another after it, where the cursor used to hop)
        let ref = null;
        m.node.forEach((c, off) => { if (ref === null && c.type === N.xref) ref = m.pos + 1 + off; });
        await park(ref + 1);
        const y0 = y(), line = lineOf();
        const near = (a, b) => Math.abs(a - b) <= 2;
        back();
        back();
        seen.peeled = around();
        r.peeled = seen.peeled[1].startsWith(") went");
        await type("2");
        await app.render();
        await wait(150);
        await type(", c) grown in vitro as bef");
        seen.typed = around();
        r.typed = seen.typed[0].endsWith("vitro as bef") && seen.typed[1].startsWith(") went");
        const para = v.state.doc.resolve(v.state.selection.head).parent, em = [], refs = [];
        para.forEach((c) => { if (c.isText && M.em.isInSet(c.marks)) em.push(c.text); if (c.type === N.xref) refs.push(`${c.attrs.target} ${c.attrs.panels}`); });
        seen.em = em;
        seen.refs = refs;
        r.italics = em.join("|") === "in vitro";
        r.relinked = refs[0]?.startsWith("fig-tg2") && refs.length === 2;
        // (the line may have wrapped as it was typed; the pages arriving move it no further)
        seen.y = [Math.round(y() - y0), Math.round(line)];
        r.still = Math.abs(y() - y0) <= 3 * line;
        const y1 = y();
        await app.render();
        await wait(200);
        r.render = near(y(), y1);
        seen.render = Math.round(y() - y1);
        // A figure above it put at a page's bottom, as a drop on the pages does (the cursor stays in the text)
        const h = v.state.selection.head;
        app.setPosition(figAt("fig-tg1"), { where: "bottom", page: 2, col: "right" });
        r.cursor = v.state.selection.empty && v.state.selection.head === h;
        await wait(100);
        seen.placed = Math.round(y() - y1);
        await app.render();
        await wait(250);
        r.placed = near(y(), y1) && app.lastRender.placed.length === 1;
        seen.settled = Math.round(y() - y1);
        // … and typed on, the pages caught up with the figure where it is
        const mid = markedPara();
        r.marked = !!mid;
        if (mid) {
          const { starts, cols } = pagesKey.getState(v.state), s = [...starts, ...cols].map((q) => q.pos).find((p) => p > mid.pos && p < mid.pos + mid.node.nodeSize);
          await park(s + 8);
          const y2 = y();
          await type("x y");
          await app.render();
          await wait(200);
          seen.after = Math.round(y() - y2);
          r.after = Math.abs(y() - y2) <= lineOf() + 2 && around()[0].endsWith("x y");
        }
        return { ok: Object.values(r).every(Boolean), ...r, seen };
      });
      return got.ok || JSON.stringify(got);
    }, { limit: 900000 });
  }

  await check("Text from another program pasted at a click with ⌘ held after a copy: it goes in where the click was, nothing selected or replaced, in the Automatic colour; the same when ⌘-click had selected the sentence", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const text = "Shoots were counted twice. The leaves of each tree were measured by hand. Roots were left.";
    const r = {}, seen = {}, spot = text.indexOf("measured"), mac = /Mac/.test(navigator.platform);
    const mod = mac ? { key: "Meta", on: { metaKey: true, ctrlKey: false } } : { key: "Control", on: { metaKey: false, ctrlKey: true } };
    // (the paste's two steps, as the page's paste event and pasteForeign take them; the clipboard itself,
    // which is the Mac's and holds whatever was copied last, is left out: selftest-caret.js pastes for real)
    const paste = () => {
      app.pasteWhereClicked(v);
      v.pasteHTML('<meta charset="utf-8"><span style="color: rgb(240, 240, 240); background-color: rgb(20, 20, 20);">pale <b style="color: #fff">bold</b> words</span>');
    };
    const run = (copied) => {
      v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Copy and paste")), N.paragraph.create(null, t(text))]));
      const at = v.state.doc.child(0).nodeSize + 1;
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at)));
      app.chord.key({ type: "keydown", key: "k", ...{ metaKey: false, ctrlKey: false } });
      if (copied) app.chord.clipboard();
      app.chord.key({ type: "keydown", key: mod.key, ...mod.on });
      app.chord.press({ button: 0, ...mod.on });
      app.clickSentence(v, at + spot, { button: 0, shiftKey: false, altKey: false, ...mod.on });
      const { empty, head, from, to } = v.state.selection, chosen = v.state.doc.textBetween(from, to);
      paste();
      app.chord.key({ type: "keyup", key: mod.key, metaKey: false, ctrlKey: false });
      const para = v.state.doc.child(1), marks = [];
      para.forEach((c) => c.marks.forEach((m) => marks.push(`${c.text}: ${m.type.name}`)));
      seen[copied ? "copied" : "not"] = [empty, head - at, chosen, para.textContent, marks];
      return { clicked: copied ? empty && head === at + spot : chosen.startsWith("The leaves"),
        whole: para.textContent === `${text.slice(0, spot)}pale bold words${text.slice(spot)}`, plain: marks.join("|") === "bold: strong" };
    };
    for (const copied of [true, false]) for (const [k, ok] of Object.entries(run(copied))) r[`${k} ${copied}`] = ok;
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, seen });
  });

  await check("Break Markers, Position on Page, Compare's ▾ and Delete Outdated are each in the compact ribbon and the full one, and command search finds each", async () => {
    await paper(app);
    const was = app.prefs.ribbonCompact, r = {}, seen = {};
    const names = () => [...document.querySelectorAll(".ribbon-body .ribbon-btn")].filter((b) => !b.hidden).map((b) => b.dataset.tipName);
    try {
      for (const compact of [true, false]) {
        const k = compact ? "compact" : "full";
        app.prefs = { ...app.prefs, ribbonCompact: compact };
        app.ribbon.select("view");
        r[`${k} marks`] = names().includes("Break Markers");
        app.ribbon.select("review");
        r[`${k} review`] = names().includes("Delete Outdated") && !!document.querySelector('.ribbon-body [data-id="compareButton"]')?.parentElement.querySelector(".ribbon-split-arrow");
        v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, figAt("fig-tg1"))));
        app.ribbon.select("picture");
        const boxes = [...document.querySelectorAll(".ribbon-body select")].map((s) => [...s.options].map((o) => o.textContent).join());
        seen[k] = boxes;
        r[`${k} place`] = names().includes("On a Page…") && boxes.some((b) => b.startsWith("Automatic,Top of Page,Bottom of Page")) && boxes.some((b) => b.startsWith("Either Column,Left Column"));
        v.dispatch(v.state.tr.setSelection(TextSelection.atStart(v.state.doc)));
      }
      const ids = searchItems(app.menuSpec()).map((i) => i.id);
      for (const id of ["toggleBreakMarks", "commentsOutdated", "compare", "sideBySide", "figureTop", "figureBottom", "figureHere", "figureAuto", "figureLeft", "figureRight", "figurePage"]) r[id] = ids.includes(id);
    } finally {
      app.prefs = { ...app.prefs, ribbonCompact: was };
      app.ribbon.select("home");
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, seen });
  });
}

// The snapshots: what an export asks (export-choices), the View tab in both ribbons (view-tab, view-tab-full)
export async function togetherScene(app, which) {
  await paper(app);
  if (which === "export-choices") { app.meta.authors = [{ name: "Ada Birch" }]; app.exportChoices("docx", app.view.state.doc); await wait(300); return; }
  await app.setView({ layout: "beside", pagesHidden: false });
  app.prefs = { ...app.prefs, ribbonCompact: which !== "view-tab-full" };
  app.ribbon.select("view");
  app.scroller.scrollTop = 1500;
  await wait(400);
}
