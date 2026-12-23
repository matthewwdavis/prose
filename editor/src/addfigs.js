// Adding figure files with progress (Insert ▸ Figure, a drop of one file or many, files pasted from the
// Finder, Replace Picture, Replace Figure File, Link to the mosaic document): Python reads each file in
// as a job (prose/adding.py: add_figures_start), and when that takes more than a second the status bar
// shows how far it has got (labapp's workprogress.js: the file's name, its stage, k of n, Cancel). The
// figures go in only once it's done, in one step, where the add began (addplace.js holds the place);
// Cancel leaves the document as it was and takes out what the add wrote. Under a second nothing shows.
// A failure is said in plain words (Python's), its detail in the log.
//
// Work prose can't follow stage by stage (a Word or LaTeX file opened with its pictures, pictures
// fetched for a paste): slowWork shows the same bar, without a fraction, past a
// second; its Cancel drops the result when it comes, so nothing changes.

import { call } from "./rpc.js";
import { message, esc } from "./dialogs.js";
import { workProgress } from "../../prose/_labapp/web/workprogress.js";
import { holdPlace, heldPlace, letGo, placeFiguresTr, figuresByIds, addedText } from "./addplace.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const POLL = 100;

// The progress for one piece of work, in the status bar; app.works: those running (the self-test's)
export function startWork(app, label, onCancel) {
  const ctl = { cancelled: false, job: null };
  ctl.work = workProgress(app.workHost(), { label, onCancel: () => { ctl.cancelled = true; onCancel(ctl); } });
  app.works = app.works || new Set();
  app.works.add(ctl);
  const end = (fn) => (...a) => { app.works.delete(ctl); return fn(...a); };
  const { finish, close } = ctl.work;
  ctl.work.finish = end(finish);
  ctl.work.close = end(close);
  return ctl;
}

// Assets an add wrote that won't be placed after all (Cancel once it had finished, a page picker closed)
export function discardFigures(app, figures) {
  const names = (figures || []).flatMap((f) => (f && f.ok !== false && f.fresh) || []);
  if (names.length) call("add_figures_discard", app.docId, names).catch(() => {});
}

async function said(title, text) {
  await message(title, esc(text));
}

// The files read in, with progress past a second: {figures (each {ok, name, ...add_figure's, fresh} or
// {ok: false, name, error}), ctl (its progress, still showing: the caller finishes it)}; null when
// nothing was chosen, it was cancelled, or it failed (said). paths: null to choose one
export async function readFigures(app, paths = null, label = "Adding figures") {
  let started;
  try { started = await call("add_figures_start", app.docId, paths && paths.length ? paths : null); } catch (e) { await said("Couldn't add the figure", e.message); return null; }
  if (!started) return null;   // (nothing chosen)
  const ctl = startWork(app, label, (c) => { if (c.job) call("export_cancel", c.job).catch(() => {}); });
  ctl.job = started.job;
  ctl.names = started.names;
  ctl.work.update({ name: started.names[0], k: 0, n: started.n, step: "Reading figure", fraction: 0 });
  for (;;) {
    let st;
    try { st = await call("add_figures_status", ctl.job); } catch (e) { st = { done: true, error: e.message }; }
    if (st.done) {
      if (st.cancelled || ctl.cancelled) {
        if (st.result) discardFigures(app, st.result.figures);   // (finished as Cancel was pressed)
        ctl.work.close();
        return null;
      }
      if (st.error || !st.result) { ctl.work.close(); await said("Couldn't add the figure", st.error || "prose couldn't add the figure. Try adding it again."); return null; }
      ctl.work.update({ k: Math.max(0, started.n - 1), fraction: 1 });
      return { figures: st.result.figures, ctl };
    }
    ctl.work.update({ name: st.name || started.names[st.k || 0], k: st.k || 0, n: st.n || started.n, step: st.step, fraction: st.fraction });
    await wait(POLL);
  }
}

// The files that couldn't be added, said once (Python's plain words)
async function sayFailures(bad) {
  if (!bad.length) return;
  if (bad.length === 1) return said(`Couldn't add “${bad[0].name}”`, bad[0].error);
  await message(`Couldn't add ${bad.length} files`, bad.map((b) => `<p>${esc(b.error)}</p>`).join(""));
}

// Figure files added where the cursor is (or at: a drop's place), each PDF of several pages' pages chosen:
// every figure in one step. The pages placed, as placeFigure gave them for a single file; null when
// none were (nothing chosen, cancelled, failed: said)
export async function insertFigureFiles(app, paths = null, { at = null } = {}) {
  if (app.offNow("figures")) return null;
  const view = app.view;
  const hold = holdPlace(view, at ?? view.state.selection.from);
  let got = null;
  try {
    got = await readFigures(app, paths);
    if (!got) return null;
    const { figures, ctl } = got;
    const ok = figures.filter((f) => f.ok), bad = figures.filter((f) => !f.ok);
    // Each file's pages: chosen (a PDF of several pages), then measured and cropped ("Placing")
    const chosen = [];
    for (const info of ok) {
      let pages = [1];
      if ((info.pages || 1) > 1) {
        ctl.work.pause();
        pages = await app.choosePages(info, { multiple: true });
        ctl.work.resume();
        if (!pages) { discardFigures(app, [info]); continue; }
      }
      chosen.push({ info, pages });
    }
    const todo = chosen.reduce((a, c) => a + (c.pages.length > 1 || c.pages[0] !== 1 ? c.pages.length : 0), 0);
    let done = 0;
    const placed = [];
    for (const { info, pages } of chosen) {
      let each = [{ page: 1, width: info.width, height: info.height, crop_top: info.crop_top, crop_bottom: info.crop_bottom }];
      if (pages.length > 1 || pages[0] !== 1) {
        each = [];
        for (const p of pages) {
          if (ctl.cancelled) break;
          ctl.work.update({ name: info.name, step: "Placing", fraction: done / todo });
          try { each.push(...(await call("figure_pages", app.docId, info.asset, [p])).pages); } catch (e) { bad.push({ name: info.name, error: `prose couldn't read page ${p} of “${info.name}”. Save it again and add it once more.` }); call("log_error", `figure_pages: ${e.message}`).catch(() => {}); }
          done++;
        }
      }
      placed.push({ info, pages, each });
    }
    if (ctl.cancelled) { discardFigures(app, ok); ctl.work.close(); return null; }
    const list = placed.flatMap(({ info, each }) => each.map((p) => ({ ...info, ...p, pageId: (info.pageIds || [])[p.page - 1] || "" })));
    const where = heldPlace(view.state, hold);
    const res = placeFiguresTr(view.state, where, list);
    if (res) {
      view.dispatch(res.tr);
      view.focus();
      app.showObjectTab("picture");
      for (const pos of figuresByIds(view.state.doc, res.ids)) app.legendFromFigure(pos);
    }
    discardFigures(app, placed.filter((x) => !x.each.length).map((x) => x.info));
    const shown = res ? ctl.work.finish(addedText(placed.filter((x) => x.each.length).map((x) => x.info.name))) : (ctl.work.close(), false);
    const single = placed.length === 1 ? placed[0] : null;
    if (single && single.each.length > 1 && !shown) app.flash(`Placed ${single.each.length} figures: pages ${single.pages.join(", ")} of ${single.info.name}`, 6000);
    await sayFailures(bad);
    for (const { info } of placed) await app.afterAdded(info);
    return res ? (placed.length === 1 ? placed[0].each : placed.flatMap((x) => x.each)) : null;
  } finally {
    letGo(view, hold);
  }
}

// One figure file read in for a figure already in the document (Replace Picture, Replace Figure File,
// Link): {info, ctl} (the caller places it, then done(ctl, info) or dropped(app, ctl, info)), or null
export async function readOneFigure(app, path = null, label = "Adding figure") {
  const got = await readFigures(app, path ? [path] : null, label);
  if (!got) return null;
  const info = got.figures[0];
  if (!info || !info.ok) {
    got.ctl.work.close();
    if (info) await said(`Couldn't add “${info.name}”`, info.error);
    return null;
  }
  return { info, ctl: got.ctl };
}

export function figureDone(ctl, info) {
  ctl.work.finish(addedText([info.name]));
}

export function figureDropped(app, ctl, info) {
  discardFigures(app, [info]);
  ctl.work.close();
}

// Work prose can't follow stage by stage, with the same bar past a second (no fraction): {value, work}
// (the caller finishes work), or {cancelled: true} (Cancel: late(value) gets the result when it comes,
// to tidy it away). Errors are thrown, as run()'s
export async function slowWork(app, { label, name, step }, run, late = null) {
  let cancel;
  const cancelled = new Promise((r) => { cancel = r; });
  const ctl = startWork(app, label, () => cancel({ cancelled: true }));
  ctl.work.update({ name, step, fraction: null });
  const p = Promise.resolve().then(run);
  const r = await Promise.race([p.then((value) => ({ value }), (error) => ({ error })), cancelled]);
  if (r.cancelled) {
    ctl.work.close();
    p.then((v) => late && late(v)).catch(() => {});
    return { cancelled: true };
  }
  if (r.error) { ctl.work.close(); throw r.error; }
  return { value: r.value, work: ctl.work };
}
