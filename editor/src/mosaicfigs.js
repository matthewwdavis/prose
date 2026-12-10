// mosaic documents as figures (prose/mosaicdocs.py). A .mff placed (Insert ▸ Picture, a drop, a paste
// from Finder) is drawn by mosaic's command line in the background, then its pages are chosen as for a
// PDF of several pages; each figure follows the .mff as mosaic saves it (app.js checkFigures). Here too:
// the question before an export when figures from mosaic lack the journal's panel labels, Link to the
// mosaic document for figures placed the older way (a PDF with its .mff beside it), and the Replace Figure
// File dialog (its mapping in replacemap.js), which Link is built on.

import { call, assetUrl } from "./rpc.js";
import { openDialog, message, esc } from "./dialogs.js";
import { schema } from "./schema.js";
import { baseName } from "./paths.js";
import { computeNumbers, xrefLabel } from "./numbering.js";
import { readOneFigure, figureDone, figureDropped } from "./addfigs.js";
import { replaceTargets, replaceMapping, extraPages, linedUp, replaceTr, linkableFigures, lackingLabels, figureList } from "./replacemap.js";

const N = schema.nodes;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// What add_figure gave, once a mosaic document's drawing is done (in the background, how far it has got
// in the status bar): the figure's info, or null (cancelled, or it failed: said)
export async function drawnFigure(app, info) {
  if (!info || !info.job) return info;
  for (;;) {
    let st;
    try { st = await call("export_status", info.job); } catch (e) { st = { done: true, error: e.message }; }
    if (st.done) {
      app.setStatus("flash", "");
      if (st.error) { await message("Couldn't place the figure", st.error); return null; }
      return st.cancelled ? null : st.result;
    }
    app.setStatus("flash", `Drawing ${info.mosaic || "the mosaic document"} with mosaic… ${Math.round((st.fraction || 0) * 100)}%`);
    await wait(150);
  }
}

// A mosaic document just placed whose AutoSave is off: said once a session, as its R plots' changes
// reach prose only when it's saved in mosaic
export async function autosaveHint(app, info) {
  if (!info || !info.sourceSig || info.autosave !== false) return;
  app.autosaveTold ||= new Set();
  if (app.autosaveTold.has(info.original)) return;
  app.autosaveTold.add(info.original);
  await message("mosaic’s AutoSave is off", `mosaic’s AutoSave is off for this figure: R plot updates reach prose when you save it in mosaic.`
    + ` (${esc(baseName(info.original))}: File ▸ AutoSave in mosaic turns it on.)`);
}

// The flash for figures updated from their mosaic documents (Workspace.check_links' updates with
// "mosaic"): "Fig. 2 updated from main_figures.mff"
export function updatedText(doc, ups) {
  const nums = computeNumbers(doc);
  const names = ups.map((u) => xrefLabel(u.id, nums, "label"));
  const files = [...new Set(ups.map((u) => u.mosaic))];
  const what = names.length <= 3 ? names.join(", ") : plural(names.length, "figure");
  return `${what} updated from ${files.join(", ")} (⌘Z puts ${names.length === 1 ? "it" : "them"} back)`;
}

// Figures placed as an exported PDF: the mosaic document beside each one's file (app.mffBeside: file ->
// its .mff), asked of Python as the figures are checked; Link to the mosaic document and Check use it
export async function refreshBeside(app, figs) {
  const pdfs = [...new Set(figs.filter((f) => /\.pdf$/i.test(f.original || "")).map((f) => f.original))];
  const ask = (app.besideAsked = (app.besideAsked || 0) + 1);
  if (!pdfs.length) { app.mffBeside = new Map(); return; }
  let got = [];
  try { got = await call("figure_sources", pdfs); } catch { return; }
  if (ask !== app.besideAsked) return;   // (a later look has asked since: its answer is the one kept)
  // (a journal copy's PDF names the document it was made from: not the one beside it)
  app.mffBeside = new Map(pdfs.map((p, i) => [p, got[i] && /\.(mff|mosaic|figasm)$/i.test(got[i]) && got[i].replace(/\.[^./\\]+$/, "") === p.replace(/\.pdf$/i, "") ? got[i] : null]).filter(([, m]) => m));
}

export const linkable = (app) => linkableFigures(app.view.state.doc, app.mffBeside);

// Before Export as PDF, Word or LaTeX: figures from mosaic that lack the journal's panel labels (as Check
// for Submission sees them) offered relabelling first, once; "Don't ask again" kept in the document's
// settings. false: the export was cancelled
export async function labelsBeforeExport(app) {
  const j = app.journal();
  if (!j.mosaic_name || app.settings.labelsBeforeExport === false || !app.figuresWithFiles().length) return true;
  if (!app.labelStates || app.labelStates.key !== j.key) await app.refreshLabelStates();
  for (let i = 0; i < 600 && app.labelStatesBusy; i++) await wait(100);
  const ls = app.labelStates;
  if (!ls || ls.key !== j.key || !ls.mosaic) return true;
  const off = lackingLabels(app.view.state.doc, ls);
  if (!off.length) return true;
  const body = document.createElement("div");
  body.className = "labels-first";
  body.innerHTML = `<p>${off.length === 1 ? "A figure from mosaic has" : `${off.length} figures from mosaic have`} panel labels not in ${esc(j.name)}’s style. prose can have mosaic make a copy with ${esc(j.name)}’s labels beside your own files, and export with that; your own files stay as they are.</p>
    <label class="check"><input type="checkbox" class="lf-never"> Don’t ask again for this document</label>`;
  const choice = await openDialog({ title: `Give the figures ${j.name}’s panel labels first?`, body, width: 520,
    buttons: [{ label: "Cancel", value: null }, { label: "Export as They Are", value: "asis" }, { label: "Relabel, then Export", value: "relabel", primary: true }] });
  if (!choice) return false;
  if (body.querySelector(".lf-never").checked) {
    app.settings.labelsBeforeExport = false;
    app.markDirty();
  }
  if (choice === "relabel") {
    const st = await app.relabelFigures();
    if (st && (st.error || st.cancelled)) return false;
  }
  return true;
}

// Replace Figure File… (right-click a figure ▸ Replace File…, Insert ▸ Replace Figure File…): a PDF or a
// mosaic document chosen, then the figures and the page each takes. pos: the figure clicked (null: none).
// opts.path: the file (Link; the self-test's); opts.targets: these figures only, no scope switch (Link)
export async function replaceFigureFile(app, pos, opts = {}) {
  // (the figure clicked found again by its id once the file is chosen and drawn: the document may have changed meanwhile)
  const at = (doc, p) => (p != null && p >= 0 && p < doc.content.size ? doc.nodeAt(p) : null);
  const was = at(app.view.state.doc, pos);
  if (pos != null && (!was || was.type !== N.figure)) return null;
  // (read in with progress past a second, addfigs.js; what it wrote taken out again unless it's placed)
  const read = await readOneFigure(app, opts.path || null, opts.action === "Link" ? "Linking the figures" : "Replacing the figure file");
  if (!read) return null;
  const { info, ctl } = read;
  const drop = () => { figureDropped(app, ctl, info); return null; };
  const count = info.pages || 1;
  const doc0 = app.view.state.doc;
  if (was) pos = (figureList(doc0).find((f) => f.attrs.id === was.attrs.id) || {}).pos ?? null;
  const chosen = at(doc0, pos);
  if (ctl.cancelled || (was && (!chosen || chosen.type !== N.figure))) return drop();
  const nums = computeNumbers(doc0);
  const name = (id) => xrefLabel(id, nums, "label");
  const file = baseName(info.original || "the file");
  const fixed = opts.targets || null;
  let scope = fixed ? "fixed" : chosen ? "same" : "order";
  const targetsFor = (s) => (s === "fixed" ? fixed : replaceTargets(app.view.state.doc, pos, s));
  const body = document.createElement("div");
  body.className = "replace-file";
  const thumb = (asset, page, cls) => `<img class="${cls}" src="${assetUrl(app.docId, asset, page, 0.3)}" alt="">`;
  const pageMenu = (page) => `<select class="rf-page">${Array.from({ length: count }, (_, i) => `<option value="${i + 1}"${page === i + 1 ? " selected" : ""}>page ${i + 1}</option>`).join("")}`
    + `<option value=""${page ? "" : " selected"}>Leave as it is</option></select>`;
  const sameName = chosen ? baseName(chosen.attrs.original || "") : "";
  body.innerHTML = `<p class="rf-file">The new file: <b>${esc(file)}</b>, ${plural(count, "page")}.</p>`
    + (fixed ? "" : `<div class="rf-scope">
      <label class="check"><input type="radio" name="rf-scope" value="same"${scope === "same" ? " checked" : ""}${chosen ? "" : " disabled"}> Every figure from the same file as this one${sameName ? ` (${esc(sameName)})` : ""}: each keeps its page</label>
      <label class="check"><input type="radio" name="rf-scope" value="order"${scope === "order" ? " checked" : ""}> Every figure in the document, in order (the first ← page 1, the second ← page 2…)</label></div>`)
    + `<div class="rf-rows"></div><div class="rf-extra"></div>
    <p class="note">Each figure takes its new page’s own size and crop, as if just placed; legends stay as they are. ⌘Z puts every figure back.</p>`;
  const rowsEl = body.querySelector(".rf-rows"), extraEl = body.querySelector(".rf-extra");
  let mapping = null;
  const paintExtra = () => {
    const left = extraPages(mapping.rows, count);
    mapping.extra = left;
    const was = extraEl.querySelector(".rf-place");
    const ticked = !!(was && was.checked);
    extraEl.innerHTML = left.length
      ? `<label class="check"><input type="checkbox" class="rf-place"${ticked ? " checked" : ""}> Place ${left.length === 1 ? `page ${left[0]}` : `pages ${left.join(", ")}`}, which no figure takes, as new figures after the last one replaced</label>` : "";
  };
  const paint = () => {
    const targets = targetsFor(scope);
    mapping = replaceMapping(targets, { count, pageIds: info.pageIds || [] }, scope === "fixed" ? "same" : scope);
    rowsEl.innerHTML = mapping.rows.map((r, i) => {
      const a = targets[i].attrs;
      return `<div class="rf-row" data-i="${i}">${thumb(a.asset, a.page || 1, "rf-now")}<span class="rf-name">${esc(name(r.id))}</span><span class="rf-arrow">←</span>`
        + `${pageMenu(r.page)}${r.page ? thumb(info.asset, r.page, "rf-new") : '<span class="rf-new rf-none">as it is</span>'}</div>`;
    }).join("") || "<p class=\"note\">No figures to replace.</p>";
    paintExtra();
  };
  rowsEl.addEventListener("change", (e) => {
    const sel = e.target.closest(".rf-page");
    if (!sel) return;
    const row = sel.closest(".rf-row"), r = mapping.rows[Number(row.dataset.i)];
    r.page = sel.value ? Number(sel.value) : null;
    const old = row.querySelector(".rf-new");
    old.outerHTML = r.page ? thumb(info.asset, r.page, "rf-new") : '<span class="rf-new rf-none">as it is</span>';
    paintExtra();
  });
  body.addEventListener("change", (e) => {
    if (e.target.name === "rf-scope") { scope = e.target.value; paint(); }
  });
  paint();
  app.replaceDialogShown = { scope, rows: mapping.rows.length, linedUp: linedUp(mapping) };   // (the self-test reads it)
  ctl.work.pause();
  const ok = await openDialog({ title: opts.title || "Replace Figure File", body, width: 640,
    buttons: [{ label: "Cancel", value: false }, { label: opts.action || "Replace", value: true, primary: true }],
    validate: () => (mapping.rows.some((r) => r.page) ? null : "Choose a page for at least one figure.") });
  ctl.work.resume();
  if (!ok) return drop();
  const place = !!body.querySelector(".rf-place:checked");
  const done = await applyReplace(app, info, mapping.rows, place ? mapping.extra : [], opts);
  if (done) figureDone(ctl, info); else drop();
  return done;
}

// The replacement made (rows: [{id, page}]): each page's size and crop asked for, then one transaction
async function applyReplace(app, info, rows, extra, opts = {}) {
  const pages = [...new Set([...rows.map((r) => r.page).filter(Boolean), ...extra])];
  let got;
  try { got = await call("figure_pages", app.docId, info.asset, pages); } catch (e) { await message("Couldn't read the file’s pages", e.message); return null; }
  const sizes = new Map(got.pages.map((p) => [p.page, p]));
  const { tr, replaced, placed } = replaceTr(app.view.state, rows, info, sizes, extra);
  if (!replaced) return null;
  app.view.dispatch(tr);
  app.labelStates = null;
  if (app.checkPane && app.checkPane.visible) app.checkPane.soon();
  app.learnFigurePanels();
  const file = baseName(info.original || "");
  app.flash((opts.done ? opts.done(replaced, file) : `${plural(replaced, "figure")} now from ${file}${placed.length ? `, and ${plural(placed.length, "new figure")} after them` : ""}`
    + `${info.sourceSig ? ` (${replaced + placed.length === 1 ? "it follows" : "they follow"} it as mosaic saves it)` : ""}`) + `. ⌘Z puts ${replaced + placed.length === 1 ? "it" : "them"} back.`, 9000);
  if (info.sourceSig) autosaveHint(app, info);
  return { replaced, placed };
}

// Link to the mosaic document: a figure placed as an exported PDF (main_figures.pdf) made one from the
// mosaic document beside it (main_figures.mff), on the same page; it then follows the .mff. pos: one figure
// (right-click); null: every one (Check for Submission's Fix). Groups whose PDF has the same pages as the
// .mff are linked at once (one ⌘Z); one that doesn't opens the page list to match them up
export async function linkToMosaic(app, pos = null) {
  const all = linkable(app);
  const picked = pos == null ? all : all.filter((f) => f.pos === pos);
  if (!picked.length) return app.flash("No figures placed as a PDF with their mosaic document beside them");
  const groups = new Map();
  for (const f of picked) {
    if (!groups.has(f.mosaic)) groups.set(f.mosaic, []);
    groups.get(f.mosaic).push(f);
  }
  const done = [];
  let rowsAll = 0, hint = null;
  const later = [], ready = [];
  for (const [mff, figs] of groups) {
    const read = await readOneFigure(app, mff, "Linking the figures");   // (with progress past a second: addfigs.js)
    if (!read) continue;
    const { info, ctl } = read;
    ctl.work.close();   // (said once they're linked, below; one matched up by hand reads it again, at once)
    let pdfCount = 0;
    try { pdfCount = (await call("figure_pages", app.docId, figs[0].attrs.asset, [])).count; } catch { pdfCount = 0; }
    const mapping = replaceMapping(figs, { count: info.pages || 1, pageIds: info.pageIds || [] }, "same");
    if (pdfCount !== (info.pages || 1) || !mapping.rows.every((r) => r.page)) { later.push({ mff, figs }); continue; }
    const pages = [...new Set(mapping.rows.map((r) => r.page))];
    let got;
    try { got = await call("figure_pages", app.docId, info.asset, pages); } catch (e) { await message("Couldn't link the figure", e.message); continue; }
    ready.push({ rows: mapping.rows, info, sizes: new Map(got.pages.map((p) => [p.page, p])) });
    done.push(baseName(mff));
    if (info.autosave === false) hint = info;
  }
  // (built on the document as it is now, after the waits: one transaction)
  const tr = app.view.state.tr;
  for (const r of ready) rowsAll += replaceTr(app.view.state, r.rows, r.info, r.sizes, [], tr).replaced;
  if (rowsAll) {
    app.view.dispatch(tr);
    app.labelStates = null;
    if (app.checkPane && app.checkPane.visible) app.checkPane.soon();
    app.learnFigurePanels();
    app.flash(`${plural(rowsAll, "figure")} linked to ${done.join(", ")}: ${rowsAll === 1 ? "it follows" : "they follow"} the mosaic document as it’s saved. ⌘Z puts ${rowsAll === 1 ? "it" : "them"} back.`, 9000);
    if (hint) await autosaveHint(app, hint);
  }
  // (a PDF whose pages aren't the document's: matched up by hand, in the page list)
  for (const { mff, figs } of later) {
    const now = figureList(app.view.state.doc).filter((f) => figs.some((g) => g.attrs.id === f.attrs.id));
    if (!now.length) continue;
    await replaceFigureFile(app, now[0].pos, { path: mff, targets: now, title: `Link to ${baseName(mff)}`, action: "Link",
      done: (n, file) => `${plural(n, "figure")} linked to ${file}: ${n === 1 ? "it follows" : "they follow"} the mosaic document as it’s saved` });
  }
  return { linked: rowsAll, matched: later.length };
}
