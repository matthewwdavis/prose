// Self-test checks and snapshot scenes for the panes over the glass (labapp panes.css, shared with
// mosaic): bubbles with glass between them with Glass on, prose's solid panes as they were with
// Glass Off, headings that stay put all but solid, the divider beside the typeset pages in the
// middle of its gap and under the pointer as it's dragged, and the combo boxes (combofield.js)
// listing every choice whatever is typed.

import { schema } from "./schema.js";
import { call } from "./rpc.js";
import { rgba } from "./glass.js";
import { rowSpacing } from "../../prose/_labapp/web/panes.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const px = (v) => parseFloat(v) || 0;
const untilTrue = async (fn, ms) => { const t0 = Date.now(); while (!fn() && Date.now() - t0 < ms) await wait(40); return !!fn(); };
const alpha = (c) => (rgba(c) || [0, 0, 0, 1])[3];

// A document with enough in it for the panes to show something: a title, headings and paragraphs
function sample(app) {
  const N = schema.nodes, t = (x) => schema.text(x), v = app.view;
  const p = (x) => N.paragraph.create(null, t(x)), h = (x, level = 1) => N.heading.create({ level }, t(x));
  const words = "Shoots of the alder trees branched again and again below the apex, and their leaves were smaller and paler than those of the trees beside them in the row. ";
  v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaf curl in birch")),
    h("Introduction"), p(words.repeat(3)), h("Materials and Methods"), h("Trees and sites", 2), p(words.repeat(2)), h("Imaging", 2), p(words.repeat(2)),
    h("Results"), h("Branching", 2), p(words.repeat(4)), h("Leaves", 2), p(words.repeat(3)), h("Discussion"), p(words.repeat(4))]));
}

// The scenes (PROSE_SNAPSHOT_ONLY=panes-light-standard,...): panes-<light|dark>-<off|subtle|standard|clear>[-print][-zoom][-hidden][-combo][-css]
//   (Pages Beside, Navigation on, the Check pane open; -print: Print Layout; -zoom: the text at 150%;
//   -hidden: the typeset pages hidden; -combo: My Journal's form with its Font box's ▾ list open;
//   -css: the imitated glass of Windows and Linux in place of the Mac's)
export async function panesScene(app, which) {
  const [, theme, glass, ...more] = which.split("-");
  await app.setTheme({ theme, glass, pageWhite: false, accent: "blue" });
  // (-css: the imitated glass of Windows and Linux, forced on here for a picture of it on a Mac)
  if (more.includes("css")) document.documentElement.dataset.glassMaterial = "css";
  sample(app);
  await app.setView({ layout: more.includes("print") ? "print" : "beside", pagesFraction: 0.4, pagesHidden: more.includes("hidden"), navigation: true, comments: false });
  app.checkPane.open();
  app.zoomTo(more.includes("zoom") ? 1.5 : 1);
  await app.render();
  await wait(600);
  const body = document.querySelector("#check");
  if (body) body.scrollTop = 60;   // (the list scrolled under its heading)
  if (more.includes("combo")) {
    app.myJournalForm({ name: "Panes Test", manuscript: { font: "Times New Roman" } });
    await wait(300);
    const field = document.querySelector("dialog.prose-dialog[open] input[name=font]");
    field?.focus();
    field?.closest(".labapp-zoombox")?.querySelector(".labapp-zoombox-arrow")?.click();
    await wait(200);
  }
}

export async function panesChecks({ check, app, focusEventsCome = () => true, skipPart = () => {}, NO_FOCUS = "" }) {
  const root = document.documentElement, main = document.getElementById("main");
  const nav = app.el.nav, scroller = app.scroller, ribbon = app.el.ribbon, status = app.el.status;
  const glassWas = app.prefs.glass, themeWas = app.prefs.theme;
  // (the view as each check found it, put back after it: the checks after these build on it)
  const viewNow = () => { const w = app.prefs.view || {}; return { layout: w.layout || "beside", navigation: !!w.navigation, comments: !!w.comments, pagesHidden: !!w.pagesHidden, pagesFraction: w.pagesFraction || 0.45 }; };

  await check("Over the glass the panes are raised bubbles with glass between them (6 px, rounded, a rim of light top and left, a shadow bottom and right, a brighter rim in Light than in Dark), the ribbon has a shadow under it and the status bar a rim over it; with Glass Off the panes are prose's solid ones, as they were", async () => {
    const r = {}, viewWas = viewNow();
    try {
      sample(app);
      await app.setView({ layout: "print", navigation: true, comments: false });
      app.checkPane.open();
      await wait(300);
      const check = document.getElementById("check");
      const look = () => {
        const m = getComputedStyle(main), n = getComputedStyle(nav), s = getComputedStyle(scroller), c = getComputedStyle(check);
        const nr = nav.getBoundingClientRect(), sr = scroller.getBoundingClientRect(), cr = check.getBoundingClientRect(), mr = main.getBoundingClientRect();
        return { pad: px(m.paddingLeft), gap: px(m.columnGap), navGap: Math.round(sr.left - nr.right), checkGap: Math.round(cr.left - sr.right),
          edge: Math.round(nr.left - mr.left), radius: [n, s, c].map((x) => px(x.borderTopLeftRadius)),
          borders: [n, s, c].map((x) => [x.borderTopWidth, x.borderRightWidth, x.borderBottomWidth, x.borderLeftWidth].map(px).join(" ")),
          rimTop: alpha(n.borderTopColor), rimLeft: rgba(n.borderLeftColor), edgeRight: rgba(n.borderRightColor), shadow: n.boxShadow,
          ribbonShadow: getComputedStyle(ribbon).boxShadow, ribbonLine: getComputedStyle(ribbon).borderBottomColor,
          statusRim: rgba(getComputedStyle(status).borderTopColor), spacing: rowSpacing(main) };
      };
      await app.setTheme({ theme: "light", glass: "standard" });
      const on = look();
      r.gaps = on.pad === 6 && on.gap === 6 && on.navGap === 6 && on.checkGap === 6 && on.edge === 6;
      r.round = on.radius.every((x) => x === 10) && on.borders.every((b) => b === "1 1 1 1");
      // (light: a white rim top and left, a dark edge right; the shadow below)
      r.rim = on.rimLeft[0] === 255 && on.rimLeft[3] > 0.5 && on.edgeRight[0] === 0 && /rgba\(0, 0, 0/.test(on.shadow);
      r.ribbon = /rgba\(0, 0, 0/.test(on.ribbonShadow) && on.statusRim[0] === 255;
      await app.setTheme({ theme: "dark", glass: "standard" });
      const dark = look();
      r.dark = dark.gap === 6 && dark.rimTop < on.rimTop && dark.rimTop > 0;
      await app.setTheme({ theme: "light", glass: "off" });
      const off = look();
      // (Off: no gaps, square corners, the panes' own lines: Navigation's on its right, the Check pane's on its left)
      r.off = off.pad === 0 && off.gap === 0 && off.navGap === 0 && off.checkGap === 0 && off.edge === 0 && off.radius.every((x) => x === 0)
        && off.borders.join() === "0 1 0 0,0 0 0 0,0 0 0 1" && off.ribbonShadow === "none" && off.ribbonLine === "rgb(212, 212, 217)" && off.spacing === 0;
      if (!Object.values(r).every(Boolean)) r.why = { on, dark, off };
    } finally {
      app.checkPane.close();
      await app.setTheme({ theme: themeWas || "light", glass: glassWas || "standard" });
      await app.setView(viewWas);
    }
    return (!r.why && Object.values(r).every(Boolean)) || JSON.stringify(r);
  });

  await check("Over the glass a pane's heading (Check for Submission, the Thesaurus, References, Grammar, To-do List, Abbreviations) is all but solid and blurs what scrolls under it, so nothing shows through, as are History's day headings; with Glass Off the headings are as they were", async () => {
    const r = {};
    const heads = ["#check .ck-head", "#thesaurus .th-head", "#refpane header", "#grammar header", "#todopane .td-head", "#abbrevpane .ab-head"];
    // (the heads there are: References and Grammar write theirs when first opened)
    const read = () => heads.filter((sel) => document.querySelector(sel)).map((sel) => { const el = document.querySelector(sel); if (!el) return null; const cs = getComputedStyle(el); return { a: alpha(cs.backgroundColor), blur: /blur/.test(cs.webkitBackdropFilter || cs.backdropFilter || ""), sticky: cs.position }; });
    try {
      await app.setTheme({ theme: "light", glass: "clear" });
      const on = read();
      r.on = on.length >= 4 && on.every((h) => h && h.a >= 0.95 && h.blur && h.sticky === "sticky");
      // (the pane itself is see-through: the heading isn't)
      r.pane = alpha(getComputedStyle(document.getElementById("check")).backgroundColor) < 0.9;
      // (History's day headings, in its dialog, as history.js writes them (a labapp-pane-sticky): all
      // but solid and blurring with glass on, solid with Glass Off)
      const day = () => {
        const dlg = document.createElement("dialog");
        dlg.className = "prose-dialog";
        dlg.innerHTML = '<div class="history-dialog"><div class="labapp-history-list"><div class="labapp-history-day labapp-pane-sticky">Today</div></div></div>';
        document.body.append(dlg);
        const cs = getComputedStyle(dlg.querySelector(".labapp-history-day"));
        const out = { a: alpha(cs.backgroundColor), blur: /blur/.test(cs.webkitBackdropFilter || cs.backdropFilter || "") };
        dlg.remove();
        return out;
      };
      const dayOn = day();
      r.history = dayOn.a >= 0.95 && dayOn.blur;
      await app.setTheme({ theme: "dark", glass: "clear" });
      r.dark = read().every((h) => h && h.a >= 0.95 && h.blur);
      await app.setTheme({ theme: "light", glass: "off" });
      const off = read(), dayOff = day();
      r.off = off.every((h) => h && h.a === 1 && !h.blur);
      r.historyOff = dayOff.a === 1 && !dayOff.blur;
      if (!(r.on && r.dark && r.off && r.history && r.historyOff)) r.why = { on, off, dayOn, dayOff };
    } finally {
      await app.setTheme({ theme: themeWas || "light", glass: glassWas || "standard" });
    }
    return (r.on && r.pane && r.history && r.historyOff && r.dark && r.off) || JSON.stringify(r);
  });

  await check("Under the imitated glass (Windows and Linux) the ribbon and the panes have both their frosted sheen and labapp's shared shadow; the menu bar and status bar keep the sheen; the Mac's glass and Glass Off as they were", async () => {
    const r = {}, root = document.documentElement, viewWas = viewNow();
    const materialWas = root.dataset.glassMaterial;
    const sheen = /rgba\(255, 255, 255, 0\.28\) 0px 1px 0px 0px inset/;
    const shadow = /rgba\(0, 0, 0/;
    const shadows = () => Object.fromEntries([["ribbon", ribbon], ["nav", nav], ["check", document.getElementById("check")], ["status", status],
      ["menubar", document.getElementById("menubar")]].map(([k, el]) => [k, el ? getComputedStyle(el).boxShadow : null]));
    try {
      sample(app);
      await app.setView({ layout: "print", navigation: true, comments: false });
      app.checkPane.open();
      await app.setTheme({ theme: "light", glass: "standard" });
      await wait(300);
      const mac = (root.dataset.glassMaterial = "glass", shadows());
      root.dataset.glassMaterial = "css";
      const css = shadows();
      r.ribbon = sheen.test(css.ribbon) && shadow.test(css.ribbon);
      r.panes = ["nav", "check"].every((k) => sheen.test(css[k]) && shadow.test(css[k]));
      r.bars = sheen.test(css.status) && (css.menubar === null || sheen.test(css.menubar));
      // (the Mac's glass: the shared shadow alone, no sheen)
      r.mac = ["ribbon", "nav", "check"].every((k) => shadow.test(mac[k]) && !sheen.test(mac[k]));
      await app.setTheme({ theme: "light", glass: "off" });
      root.dataset.glassMaterial = "css";
      const off = shadows();
      r.off = ["ribbon", "nav", "check"].every((k) => off[k] === "none");
      if (!Object.values(r).every(Boolean)) r.why = { css, mac, off };
    } finally {
      if (materialWas === undefined) delete root.dataset.glassMaterial; else root.dataset.glassMaterial = materialWas;
      app.checkPane.close();
      await app.setTheme({ theme: themeWas || "light", glass: glassWas || "standard" });
      await app.setView(viewWas);
    }
    return (!r.why && Object.values(r).every(Boolean)) || JSON.stringify(r);
  });

  await check("Pages Beside over the glass: the divider sits in the middle of the gap between the text and the pages, and dragged it stays under the pointer (the pages' edge half a gap from it), as it does with Glass Off beside them; at 150% too", async () => {
    const r = {};
    const pane = app.el.preview, div = document.getElementById("pages-divider");
    const raf = window.requestAnimationFrame, caf = window.cancelAnimationFrame;
    const frames = (on) => {   // (the hidden window draws no frames: the drag's run as tasks)
      window.requestAnimationFrame = on ? (f) => setTimeout(() => f(performance.now()), 0) : raf;
      window.cancelAnimationFrame = on ? (id) => clearTimeout(id) : caf;
    };
    const mid = () => { const d = div.getBoundingClientRect(); return d.left + d.width / 2; };
    // (dragged dx: where the divider's middle is, and the pages' left edge, while dragging and once let go)
    const drag = async (dx) => {
      const d = div.getBoundingClientRect(), x = d.left + d.width / 2, y = d.top + d.height / 2;
      const out = {};
      frames(true);
      try {
        div.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 9 }));
        window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: x + dx, clientY: y, pointerId: 9 }));
        await wait(60);
        // (the window laid out meanwhile, as when the pages finish typesetting mid-drag: the pages stay
        // where the pointer has them rather than jumping back to their old width, 9 Dec 2026; the CI's
        // Linux caught a layout there by chance)
        app.equalize();
        await wait(20);
        out.during = mid() - (x + dx);
        out.paneDuring = pane.getBoundingClientRect().left - mid();
      } finally { frames(false); }
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: x + dx, clientY: y, pointerId: 9 }));
      await wait(500);
      out.after = mid() - (x + dx);
      out.paneAfter = pane.getBoundingClientRect().left - mid();
      out.gapMid = mid() - (scroller.getBoundingClientRect().right + pane.getBoundingClientRect().left) / 2;
      return out;
    };
    const viewWas = viewNow();
    try {
      app.dirty = false;
      await app.newDocument(true);
      sample(app);
      await app.setView({ layout: "beside", pagesFraction: 0.45, pagesHidden: false, navigation: false, comments: false });
      await app.setTheme({ theme: "light", glass: "standard" });
      await wait(400);
      const near = (a, b, tol = 1.5) => Math.abs(a - b) <= tol;
      const on = await drag(-60);
      // (over the glass: the divider's middle under the pointer, the pages half a gap right of it, the divider in the gap's middle)
      r.on = near(on.during, 0) && near(on.after, 0) && near(on.paneDuring, 3) && near(on.paneAfter, 3) && near(on.gapMid, 0);
      const back = await drag(40);
      r.back = near(back.during, 0) && near(back.after, 0);
      app.zoomTo(1.5);
      await wait(400);
      const zoomed = await drag(-30);
      r.zoom = near(zoomed.during, 0) && near(zoomed.after, 0) && near(zoomed.gapMid, 0);
      app.zoomTo(1);
      await app.setTheme({ theme: "light", glass: "off" });
      await wait(400);
      // (Glass Off: the divider beside the pages, its right edge at their left: its middle 4.5 px left of them)
      const off = await drag(-50);
      r.off = near(off.during, 0) && near(off.after, 0) && near(off.paneDuring, 4.5) && near(off.paneAfter, 4.5);
      if (!(r.on && r.back && r.zoom && r.off)) r.why = { on, back, zoomed, off };
    } finally {
      app.zoomTo(1);
      await app.setTheme({ theme: themeWas || "light", glass: glassWas || "standard" });
      await app.setView(viewWas);
    }
    return (r.on && r.back && r.zoom && r.off) || JSON.stringify(r);
  });

  await check("A font box (My Journal's Font) lists every font, whatever is typed: ▾ shows them all with the font now ticked, one not on this computer too; typing narrows the list; its list is in the dialog; Enter on a line chooses it and the dialog stays; Escape with nothing changed closes the dialog", async () => {
    const r = {};
    const odd = "Imaginary Serif Selftest";
    const form = app.myJournalForm({ name: "Panes Test", manuscript: { font: odd } });
    await wait(300);
    const dlg = document.querySelector("dialog.prose-dialog[open]");
    const focusOK = focusEventsCome();
    try {
      const field = dlg?.querySelector("input[name=font]"), box = field?.closest(".labapp-zoombox");
      const arrow = box?.querySelector(".labapp-zoombox-arrow");
      const lines = () => [...(document.querySelectorAll(".labapp-zoombox-list .labapp-zoombox-name") || [])].map((n) => n.textContent);
      r.field = !!field && field.value === odd && !dlg.querySelector("datalist");
      const fonts = app.info.fonts || [];
      // (the whole list from ▾, with something typed in the field first)
      field.focus();
      field.value = "Ti";
      field.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(50);
      const typed = lines();
      r.narrow = typed.length > 0 && typed.every((n) => /ti/i.test(n)) && (fonts.length < 2 || typed.length < fonts.length);
      arrow.click(); arrow.click();   // (shut, then open whole)
      await wait(50);
      const all = lines();
      r.all = all.length >= fonts.length + 1 && all.includes(odd) && all.includes("Times New Roman");
      const list = document.querySelector(".labapp-zoombox-list");
      r.inDialog = !!list && list.parentElement === dlg && list.getBoundingClientRect().height > 20;
      r.ticked = list?.querySelector('[aria-selected="true"]')?.textContent === odd;
      // (Enter on a lit line: chosen, the dialog still open)
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
      const lit = list.querySelector(".lit .labapp-zoombox-name")?.textContent;
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      await wait(50);
      r.chose = !!lit && field.value === lit && dlg.open && !document.querySelector(".labapp-zoombox-list");
      // (Escape with something typed: put back, the dialog stays; then with nothing changed and no list:
      // left to the dialog, which closes, as with any field: a key made up here has no default, so
      // it's only seen to be left alone)
      // (typing again after leaving the box: its focus and blur, which come only to a window with the keyboard focus)
      if (focusOK) {
        field.blur();
        field.focus();   // (typing again)
        field.value = "Typed";
        const esc1 = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
        field.dispatchEvent(esc1);
        r.putBack = esc1.defaultPrevented && field.value === lit && dlg.open;
        const esc2 = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
        field.dispatchEvent(esc2);
        r.escape = !esc2.defaultPrevented;
      } else skipPart("Escape after typing again puts the font back, and with nothing changed is left to the dialog", NO_FOCUS);
      dlg.querySelector(".dialog-buttons button:not(.primary)")?.click();
      r.answer = (await Promise.race([form, wait(1500).then(() => "open")])) === null;
    } finally {
      if (dlg?.isConnected) dlg.querySelector(".dialog-buttons button:not(.primary)")?.click();
    }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("A ribbon tab too wide for the window: its words get smaller together, on one line and never under 9 px, before any group gives way; wider again, they're their usual size; the ribbon is no taller", async () => {
    // (21 Dec 2026: "I don't want the text to wrap when panes shrink. Can the text size dynamically
    // decrease and increase?": the ribbon's part of it, labapp's fittext.js; its width set as a window's
    // resize gives it, the self-test's window being hidden)
    app.dirty = false;
    await app.newDocument(true);
    const was = app.prefs.ribbonCompact, tabWas = app.ribbon.current, r = {}, why = {};
    const body = () => ribbon.querySelector(".ribbon-body"), size = (el) => px(getComputedStyle(el).fontSize);
    const at = async (w) => { ribbon.style.width = w ? `${w}px` : ""; window.dispatchEvent(new Event("resize")); };   // (fitted there and then)
    const names = () => [...body().querySelectorAll(".ribbon-btn .label")].filter((l) => l.getClientRects().length);
    const small = () => app.ribbon.drawn.filter((d) => d.size !== app.ribbon.ladder[0] && !d.g.small).length;
    const linesOf = (l) => Math.round(l.offsetHeight / size(l));
    // ("spaced": letters that don't get narrower as fast as they get smaller, as where a system draws
    // them on whole pixels (Linux, 22 Dec 2026: "Track Changes" on one line, then on two))
    const spaced = document.createElement("style");
    spaced.textContent = "#ribbon .ribbon-btn .label { letter-spacing: calc((1px - var(--fit)) * 1.5); }";
    try {
      for (const [key, compact, wide1] of [["compact", true, false], ["full", false, false], ["spaced", false, true]]) {
        if ((app.prefs.ribbonCompact !== false) !== compact) await app.toggleRibbonCompact();
        if (wide1) document.head.append(spaced);
        for (const tab of ["home", "references", "review"]) {
          app.ribbon.select(tab, "auto");
          await at(3000);
          const usual = size(names()[0]), tall = body().offsetHeight, lines = names().map(linesOf);
          // The width it needs with every name at its usual size, then narrower a step at a time
          let w = 500, wide = 3000;
          while (wide - w > 1) { const mid = Math.floor((w + wide) / 2); await at(mid); if (body().style.getPropertyValue("--fit") || small()) w = mid; else wide = mid; }
          const seen = [], wrong = [];
          let last = usual, first = null;
          for (const by of [0, 40, 80, 120, 160, 200, 300]) {
            await at(w - by);
            const all = names(), sizes = new Set(all.map(size)), s = all.length ? size(all[0]) : null;
            if (first === null) first = small() === 0 && s < usual;
            seen.push([w - by, s && +s.toFixed(2), small()]);
            if (!all.length) continue;
            const rewrapped = all.filter((l, i) => (small() ? l.offsetHeight >= 2.6 * size(l) : linesOf(l) !== lines[i])).map((l) => `${l.textContent}: ${linesOf(l)} lines`);
            if (rewrapped.length) wrong.push([w - by, ...rewrapped]);
            if (sizes.size !== 1 || s < 8.99 || (!small() && s > last + 0.01)) wrong.push([w - by, "sizes", ...sizes]);
            if (body().offsetHeight > tall + 1) wrong.push([w - by, "taller", body().offsetHeight]);
            if (body().scrollWidth > body().clientWidth) wrong.push([w - by, "too wide", body().scrollWidth, body().clientWidth]);
            last = s;
          }
          await at(3000);
          r[`${key} ${tab}`] = !wrong.length && first && size(names()[0]) === usual && !small();
          why[`${key} ${tab}`] = { usual, tall, seen, first, wrong };
        }
      }
    } finally {
      spaced.remove();
      await at(0);
      if ((app.prefs.ribbonCompact !== false) !== (was !== false)) await app.toggleRibbonCompact();
      app.ribbon.select(tabWas, "auto");
    }
    // (only what's wrong is said: each tab whose words went wrong, at which widths and how)
    return Object.values(r).every(Boolean) || JSON.stringify(Object.fromEntries(Object.entries(why).filter(([k]) => !r[k])));
  });


  await check("Settings ▸ Smallest pane text: chosen there, a narrow window's ribbon and the typeset pages' bar stop at that size at once, and it's kept; 100%, never smaller", async () => {
    const was = app.prefs.paneTextLeast, tabWas = app.ribbon.current, compactWas = app.prefs.ribbonCompact, viewWas = viewNow(), r = {};
    const rowScale = () => { const v = ribbon.querySelector(".ribbon-body").style.getPropertyValue("--fit"); return v ? px(v.slice(5)) : 1; };
    const at = (w) => { ribbon.style.width = w ? `${w}px` : ""; window.dispatchEvent(new Event("resize")); };
    try {
      await app.newDocument(true);
      if (app.prefs.ribbonCompact === false) await app.toggleRibbonCompact();
      app.ribbon.select("home", "auto");
      await app.setView({ layout: "beside", pagesHidden: false, navigation: false });
      const bar = app.el.preview.querySelector(".pz-fit"), size = () => px(getComputedStyle(bar).fontSize);
      at(420);
      const names = () => [...ribbon.querySelectorAll(".ribbon-tab")].filter((l) => l.getClientRects().length);
      for (const pct of [100, 90, 60, 75]) {
        const open = app.citationSources();
        await untilTrue(() => document.querySelector("dialog[open] .pane-text-least"), 30000);
        const sel = document.querySelector("dialog[open] .pane-text-least");
        sel.value = String(pct);
        sel.dispatchEvent(new Event("change", { bubbles: true }));
        await untilTrue(() => app.prefs.paneTextLeast === pct && Math.abs(px(getComputedStyle(document.documentElement).getPropertyValue("--fit-least")) - pct / 100) < 1e-6, 30000);
        Object.assign(app.el.preview.style, { flex: "none", minWidth: "0", width: "130px" });   // (after the resize, which sets it)
        const least = Math.max(pct / 100, Math.min(9, 12 * pct / 100) / 11.5);   // (the bar's words: 11.5 px)
        const row = rowScale();
        r[pct] = { row, bar: +(size() / 11.5).toFixed(3), tab: +Math.min(...names().map((l) => px(getComputedStyle(l).fontSize) / 13)).toFixed(3) };
        r[pct].ok = Math.abs(row - pct / 100) < 0.002 && Math.abs(size() / 11.5 - least) < 0.01 && r[pct].tab >= pct / 100 - 0.002;
        [...document.querySelectorAll("dialog[open] button")].find((b) => b.textContent === "Cancel").click();
        await open;
      }
      r.kept = (await call("prefs_get")).paneTextLeast === 75;
    } finally {
      Object.assign(app.el.preview.style, { flex: "", minWidth: "", width: "" });
      at(0);
      await app.setPaneTextLeast(was);
      if ((app.prefs.ribbonCompact !== false) !== (compactWas !== false)) await app.toggleRibbonCompact();
      app.ribbon.select(tabWas, "auto");
      await app.setView(viewWas);
    }
    return ([100, 90, 60, 75].every((k) => r[k]?.ok) && r.kept) || JSON.stringify(r);
  });

  await check("The Abbreviations pane's heading (its two tabs, Edit List…, ✕) is on one line, all of it showing", async () => {
    const pane = document.getElementById("abbrevpane"), was = pane.style.display;
    pane.style.display = "block";
    const head = pane.querySelector(".ab-head"), bs = [...head.querySelectorAll("button")].filter((b) => b.getClientRects().length);
    const tall = bs.map((b) => b.offsetHeight), past = Math.max(...bs.map((b) => b.getBoundingClientRect().right)) - head.getBoundingClientRect().right;
    pane.style.display = was;
    return (bs.length === 4 && tall.every((t) => t < 30) && past <= 0 && head.scrollWidth <= head.clientWidth) || JSON.stringify({ tall, past, over: head.scrollWidth - head.clientWidth });
  });

  await check("The typeset pages' bar (Pages Beside) stays on one line in a narrow pane, its words smaller, and at their usual size in a wide one", async () => {
    const viewWas = viewNow(), preview = app.el.preview, r = {};
    try {
      await app.setView({ layout: "beside", pagesHidden: false, navigation: false });
      const bar = preview.querySelector(".preview-bar"), fitB = bar.querySelector(".pz-fit"), size = () => px(getComputedStyle(fitB).fontSize);
      const inside = () => bar.scrollWidth <= bar.clientWidth + 1 && fitB.offsetHeight <= 24 && fitB.getClientRects().length === 1;
      preview.style.width = "420px";
      r.wide = size() === 11.5 && inside();
      preview.style.width = "190px";
      r.narrow = size() < 11.5 && size() >= 9 && inside();
      r.size = size();
      preview.style.width = "420px";
      r.back = size() === 11.5;
    } finally { preview.style.width = ""; await app.setView(viewWas); }
    return (r.wide && r.narrow && r.back) || JSON.stringify(r);
  });
}
