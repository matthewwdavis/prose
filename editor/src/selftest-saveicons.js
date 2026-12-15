// Self-test check and snapshot scenes for Home ▸ File's buttons (app.js ribbonTabs, the icons in
// ribbon.js): Save, Save As and, only while History is on, Checkpoint, first on the Home tab.

import { call } from "./rpc.js";
import { keyLabel } from "./keys.js";
import { SAVE_PATHS } from "./ribbon.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const btn = (id) => document.querySelector(`#ribbon .ribbon-body .ribbon-btn[data-id="${id}"]`);
const shows = (b) => !!b && !b.hidden && b.offsetParent !== null && b.getBoundingClientRect().width > 0;

// History on or off as Settings ▸ History switches it (the app told, as the Settings dialog tells
// it); on, once its import of the versions kept before it has finished
async function switchHistory(app, on) {
  await call("history", "set_settings", { changes: { enabled: on } });
  await app.historyChanged();
  if (on) for (let i = 0; i < 400; i++) { const got = await call("history", "import", {}); if (!got.running) break; await wait(50); }
  await wait(80);   // (refreshUI's timer)
}

// The scenes (PROSE_SNAPSHOT_ONLY=saveicons-light-standard-history,...):
// saveicons-<light|dark>-<off|subtle|standard|clear>-<history|nohistory>[-full][-tip][-css]
//   (the Home tab; -full: the full ribbon; -tip: Checkpoint's callout showing (Save's with History
//   off); -css: the imitated glass of Windows and Linux in place of the Mac's, for the rest of the run:
//   put it last)
export async function saveIconsScene(app, which) {
  const [, theme, glass, history, ...more] = which.split("-");
  app.tips?.hide();   // (an earlier scene's callout)
  await app.setTheme({ theme, glass, pageWhite: false, accent: "blue" });
  if (more.includes("css")) document.documentElement.dataset.glassMaterial = "css";
  await switchHistory(app, history === "history");
  if ((app.prefs.ribbonCompact !== false) === more.includes("full")) await app.toggleRibbonCompact();
  app.ribbon.select("home");
  const v = app.view;
  v.dispatch(v.state.tr.insertText("Leaves were sampled at two sites in June."));
  await app.render();
  await wait(400);
  if (more.includes("tip")) {
    app.prefs.buttonTips = true;
    const b = btn(history === "history" ? "saveCheckpoint" : "save");
    b?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    await wait(900);
  }
}

export async function saveIconsChecks({ check, app }) {
  await check("Home ▸ File, first on the Home tab: Save (⌘S), Save As (⇧⌘S) and, only while History is on, Checkpoint (⌥⌘S), each with its icon, its name and a callout (name, shortcut, what it does), reachable from the keyboard; each runs its command; Checkpoint shows and hides as Settings ▸ History is switched, at once; in the full ribbon too; the icons in the text's colour, light and dark, glass on and off", async () => {
    const r = {}, why = {};
    app.dirty = false;
    await app.newDocument(true);
    const historyWas = app.historyOn(), compactWas = app.prefs.ribbonCompact, tipsWas = app.prefs.buttonTips;
    const themeWas = app.prefs.theme, glassWas = app.prefs.glass;
    const calls = [];
    try {
      if (app.prefs.ribbonCompact === false) await app.toggleRibbonCompact();
      if (historyWas) await switchHistory(app, false);
      app.ribbon.select("home");
      await wait(80);
      // History off: Save and Save As, the first group on Home, named File; no Checkpoint
      const first = document.querySelector("#ribbon .ribbon-body .ribbon-group");
      r.first = !!first && first.contains(btn("save")) && first.contains(btn("saveAs")) && first.title === "File";
      r.offShown = shows(btn("save")) && shows(btn("saveAs")) && !shows(btn("saveCheckpoint"));
      // Their icons (ribbon.js) and names; buttons the keyboard reaches, named by their words
      const ids = { save: ["save", "Save", "⌘S"], saveAs: ["saveAs", "Save As", "⇧⌘S"], saveCheckpoint: ["checkpoint", "Checkpoint", "⌥⌘S"] };
      r.icons = Object.entries(ids).every(([id, [icon]]) => btn(id)?.querySelector(".icon svg path")?.getAttribute("d") === SAVE_PATHS[icon]);
      r.names = Object.entries(ids).every(([id, [, name]]) => btn(id)?.querySelector(".label")?.textContent === name);
      btn("save").focus();
      r.focus = document.activeElement === btn("save") && btn("saveAs").tabIndex >= 0 && !btn("save").disabled && !btn("saveAs").disabled;
      btn("save").blur();
      // Callouts: name, the shortcut (the File menu's), what it does
      r.tips = Object.entries(ids).every(([id, [, name, keys]]) => { const b = btn(id); return b && b.dataset.tipName === name && b.dataset.tipKeys === keys && b.dataset.tipDesc.length > 20; });
      app.prefs.buttonTips = true;
      const over = (el) => el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      const out = (el) => el.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }));
      // (the Mac's own pointer resting over the window, where it opens on a laptop's screen, has WebKit
      // send real mouseover and mouseout as the page changes under it, and the callout rightly goes
      // with them: tried again, up to three times, while that happened meanwhile, 12-14)
      let real = 0;
      const seen = (e) => { if (e.isTrusted) real++; };
      document.addEventListener("mouseover", seen, true);
      document.addEventListener("mouseout", seen, true);
      for (let k = 0; k < 3; k++) {
        real = 0;
        over(btn("saveAs"));
        await wait(900);
        why.tip = app.tips.showing();
        if (why.tip || !real) break;
        out(btn("saveAs"));
        await wait(450);
      }
      document.removeEventListener("mouseover", seen, true);
      document.removeEventListener("mouseout", seen, true);
      why.realMouse = real;
      r.callout = why.tip.startsWith(`Save As${keyLabel("⇧⌘S")}Save a copy`);
      out(btn("saveAs"));
      // Each runs its command (the commands themselves stood in for: no dialogs, no files)
      app.save = async (saveAs) => { calls.push(saveAs ? "saveAs" : "save"); return null; };
      app.saveCheckpoint = async () => { calls.push("checkpoint"); return null; };
      btn("save").click();
      btn("saveAs").click();
      await wait(30);
      // History switched on: Checkpoint shows at once, after Save As, the same buttons otherwise
      const saveEl = btn("save");
      await switchHistory(app, true);
      r.onShown = app.historyOn() && shows(btn("saveCheckpoint")) && btn("save") === saveEl;
      const [a, b] = [btn("saveAs"), btn("saveCheckpoint")].map((x) => x.getBoundingClientRect());
      r.after = b.left >= a.left && (b.left > a.left || b.top > a.top);
      btn("saveCheckpoint").click();
      await wait(30);
      r.run = calls.join() === "save,saveAs,checkpoint";
      // The full ribbon: three big buttons, the group named File under them
      await app.toggleRibbonCompact();
      await wait(80);
      // (where Home is wider than the window, its groups give way from the last (ribbon.js fit): in a
      // 1291 px window, a 14" MacBook Pro's beside Stage Manager's strip, Home's full ribbon with
      // Checkpoint is about 20 px too wide and File comes to the compact layout, its names beside the
      // icons, its name under them still, 12-14)
      const fullGroup = btn("save")?.closest(".ribbon-group");
      const fullSize = fullGroup?.classList.contains("gave-way") ? "medium" : "large";
      r.full = !document.querySelector(".ribbon-body").classList.contains("compact")
        && ["save", "saveAs", "saveCheckpoint"].every((id) => shows(btn(id)) && btn(id).classList.contains(fullSize) && !!btn(id).querySelector(".label"))
        && fullGroup?.querySelector(".ribbon-group-label")?.textContent === "File";
      why.full = { size: fullSize, width: document.querySelector(".ribbon-body").clientWidth };
      await app.toggleRibbonCompact();
      await wait(80);
      // The icons in the button's own colour: light and dark, glass on and off
      const ink = {};
      for (const [theme, glass] of [["light", "standard"], ["dark", "standard"], ["dark", "off"], ["light", "off"]]) {
        await app.setTheme({ theme, glass });
        await wait(80);
        ink[`${theme}-${glass}`] = ["save", "saveAs", "saveCheckpoint"].map((id) => {
          const el = btn(id), path = el?.querySelector(".icon svg path");
          return path && getComputedStyle(path).stroke === getComputedStyle(el).color && getComputedStyle(path).fill === "none" ? getComputedStyle(el).color : null;
        });
      }
      why.ink = ink;
      r.ink = Object.values(ink).every((xs) => xs.every(Boolean)) && ink["light-standard"][0] !== ink["dark-standard"][0];
      // Off again: gone again
      await switchHistory(app, false);
      r.offAgain = !app.historyOn() && !shows(btn("saveCheckpoint")) && shows(btn("save")) && shows(btn("saveAs"));
    } finally {
      delete app.save;
      delete app.saveCheckpoint;
      app.prefs.buttonTips = tipsWas;
      await app.setTheme({ theme: themeWas || "light", glass: glassWas || "standard" });
      if ((app.prefs.ribbonCompact !== false) !== (compactWas !== false)) await app.toggleRibbonCompact();
      if (app.historyOn() !== historyWas) await switchHistory(app, historyWas);
      app.ribbon.select("home");
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, why, calls });
  });
}
