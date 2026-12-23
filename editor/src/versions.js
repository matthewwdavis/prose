// Versions, like LaTeX's \iftoggle: one document, several versions of it ("Paper", "Thesis"), each
// with its own journal or template (Paper: New Phytologist; Thesis: UC Davis dissertation).
//
// - Format ▸ Version (and the right-click menu) puts the selected text, or the paragraph the cursor
//   is in, or a whole figure, table or equation, in one version only ("Only in Thesis"), in several,
//   back in every version, or in none (that's Leave Out: leaveout.js). Text no one marks is in every
//   version.
// - View ▸ Version, or the status bar's Version button, shows all versions or one. Text that isn't
//   in the version shown is greyed as left-out text is, takes no number and isn't counted, and the
//   pages beside follow that version's journal. That's a view: none of the journal-switch list's
//   changes to the text (house style, structure, legends) are made; those stay for Format ▸ Journal…,
//   which, with a version shown, changes that version's journal.
// - Export as PDF, Word or LaTeX and the Submission Package ask which version (the one shown
//   first) and are made from its text, in its journal.
//
// The document keeps its versions in its settings (settings.versions): {list: [{name, journal}],
// shown: the name shown, or null for all, all: the journal while all are shown}. The journal of the
// one shown is the document's own (settings.journal), kept in the list when another is shown. The
// marks and what's printed are versionmarks.js's.

import { Plugin, PluginKey, NodeSelection, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { CellSelection } from "prosemirror-tables";
import { isSuggestChangesEnabled, suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { recorded } from "./trackrecord.js";
import { schema } from "./schema.js";
import { WHOLE, addRange, leftOut, leaveOutKey } from "./leaveout.js";
import { shownVersion, setShownVersion, versionsOf, hasVersionMarks, namesUsed } from "./versionmarks.js";
import { openDialog, message, esc } from "./dialogs.js";

const VM = schema.marks.version, LO = schema.marks.leftout;
// (the legend or caption of these: the cursor in it puts the whole figure, table or data file in a version)
const CAPTIONED = new Set(["figure", "table_figure", "data_file"]);

// 1. The document's versions
export const versionNames = (app) => (((app.settings || {}).versions || {}).list || []).map((v) => v.name);
export const hasVersions = (app) => versionNames(app).length > 0;

// The journal a version prints in (name null: all versions), as a key of app.info.journals
export function journalFor(app, name) {
  const vs = app.settings.versions;
  if (!vs || (vs.shown || null) === (name || null)) return app.settings.journal;
  if (name == null) return vs.all || app.settings.journal;
  const v = vs.list.find((x) => x.name === name);
  return (v && v.journal) || app.settings.journal;
}
const journalName = (app, key) => ((app.info.journals || {})[key] || {}).name || key || "";

// The versions as saved, tidied: names unique and not blank; the one shown kept if it's still there
export function tidyVersions(raw) {
  if (!raw || !Array.isArray(raw.list)) return null;
  const list = [];
  for (const v of raw.list) {
    const name = v && typeof v.name === "string" ? v.name.trim() : "";
    if (name && !list.some((x) => x.name === name)) list.push({ name, journal: typeof v.journal === "string" && v.journal ? v.journal : null });
  }
  if (!list.length) return null;
  return { list, shown: list.some((v) => v.name === raw.shown) ? raw.shown : null, all: typeof raw.all === "string" && raw.all ? raw.all : null };
}

// A document opened (app.load): its versions, and the one it was showing shown again (the document's
// journal, as saved, is that one's)
export function loadVersions(app) {
  app.settings.versions = tidyVersions(app.settings.versions);
  setShownVersion(app.settings.versions ? app.settings.versions.shown : null);
  menusChanged(app);
}

// The menus list the versions by name: made again when the names change
function menusChanged(app) {
  const key = JSON.stringify(versionNames(app));
  if (key === app.versionMenuKey) return;
  const first = app.versionMenuKey === undefined;
  app.versionMenuKey = key;
  if (!first || key !== "[]") app.buildMenus?.();
}

// 2. Showing a version (null: all): its text, the rest greyed; its journal for the pages, as a view
// (nothing in the text changes, and the document isn't marked as changed)
export function showVersion(app, name, { quiet = false } = {}) {
  const vs = app.settings.versions;
  const next = vs && name && vs.list.some((v) => v.name === name) ? name : null;
  const was = vs ? vs.shown || null : null;
  if (!vs || next === was) return false;
  // (the journal of the one left, kept for it: Format ▸ Journal… may have changed it)
  if (was == null) vs.all = app.settings.journal;
  else { const v = vs.list.find((x) => x.name === was); if (v) v.journal = app.settings.journal; }
  vs.shown = next;
  setShownVersion(next);
  const key = next == null ? vs.all : (vs.list.find((x) => x.name === next) || {}).journal;
  const missing = key && !app.info.journals[key];
  if (key && !missing && key !== app.settings.journal) app.setJournal(key, { view: true });
  else {
    // (the same journal: the numbers, the counts and the pages again, for this version's text)
    app.refreshNumbers();
    app.scheduleRender(0);
    app.refreshCitationTexts(true);
    app.refreshBibliography(true);
  }
  app.wcDoc = null;
  redraw(app);
  if (app.checkPane && app.checkPane.visible) app.checkPane.soon();
  app.refreshUI();
  if (!quiet) {
    app.flash(missing ? `Showing ${next || "all versions"}: its journal isn't on this computer, so the pages stay in ${app.journal().name}'s layout`
      : next ? `Showing ${next}, in ${app.journal().name}: what's in other versions only is greyed and left off the pages` : `Showing all versions, in ${app.journal().name}`, 6000);
  }
  return true;
}

// Something made in a version (an export, the Submission Package): that version shown while it's
// made (its text and journal), then the one shown before again
export async function inVersion(app, name, fn) {
  const was = shownVersion();
  if ((name || null) !== was) showVersion(app, name, { quiet: true });
  try { return await fn(); } finally {
    if ((name || null) !== was) showVersion(app, was, { quiet: true });
  }
}

// Which version? For an export or the Submission Package: the one shown first. Resolves with the
// name, null for all versions, or undefined when cancelled
export async function chooseVersion(app, title, label) {
  const now = shownVersion();
  const body = document.createElement("div");
  body.className = "version-choice";
  const row = (value, name, note, on) => `<label class="version-row"><input type="radio" name="version" value="${esc(value)}"${on ? " checked" : ""}>`
    + `<span class="version-name">${esc(name)}</span><span class="note">${esc(note)}</span></label>`;
  body.innerHTML = `<p>Which version? Its text goes in, in its journal's form.</p>`
    + versionNames(app).map((n) => row(n, n, journalName(app, journalFor(app, n)), now === n)).join("")
    + row("\u0000all", "All versions", `${journalName(app, journalFor(app, null))}: the text of every version`, now == null);
  const got = await openDialog({ title, body, width: 460,
    buttons: [{ label: "Cancel", value: null }, { label, primary: true, value: (dlg) => ({ v: (dlg.querySelector("input[name=version]:checked") || {}).value }) }],
    onOpen: () => body.querySelector("input:checked")?.focus() });
  if (!got || got.v === undefined) return undefined;
  return got.v === "\u0000all" ? null : got.v;
}

// Export as PDF, Word or LaTeX (app.exportAs) of a document with versions: which one, then made in it
export async function exportInVersion(app, kind, path, opts) {
  const what = { pdf: "Export as PDF", docx: "Export as Word", latex: "Export LaTeX" }[kind] || "Export";
  const name = await chooseVersion(app, `${what}: Which Version?`, "Export");
  if (name === undefined) return null;
  return inVersion(app, name, () => app.exportAs(kind, path, { ...opts, version: name }));
}

// The Submission Package (packagedialog.js) of a document with versions: which one, then its dialog
// in that version's journal
export async function packageInVersion(app, make) {
  if (!hasVersions(app)) return make();
  const name = await chooseVersion(app, "Submission Package: Which Version?", "Continue");
  if (name === undefined) return null;
  return inVersion(app, name, make);
}

// 3. Putting text in versions. What's acted on, as Leave Out's: the selection exactly (the blocks it
// crosses whole), else the paragraph the cursor is in, or the figure, table or data file whose legend
// it's in; an empty paragraph: what's typed next ({ranges, blocks, stored}, or null)
export function versionTarget(state) {
  const sel = state.selection, doc = state.doc;
  const ranges = [], blocks = [];
  if (sel instanceof NodeSelection) {
    const n = sel.node;
    if (n.isInline) ranges.push([sel.from, sel.to]);
    else if (WHOLE.has(n.type.name)) blocks.push(sel.from);
    else addRange(doc, sel.from, sel.to, ranges, blocks);
  } else if (sel instanceof CellSelection) {
    sel.forEachCell((cell, pos) => addRange(doc, pos + 1, pos + cell.nodeSize - 1, ranges, blocks));
  } else if (sel.empty) {
    const $c = sel.$from, tb = $c.parent;
    const holder = $c.depth > 1 ? $c.node($c.depth - 1) : null;
    if (holder && CAPTIONED.has(holder.type.name) && tb === holder.firstChild) return { ranges, blocks: [$c.before($c.depth - 1)], stored: false };
    if (!tb.inlineContent) return null;
    if (!tb.content.size) return { ranges, blocks, stored: true };
    ranges.push([$c.start(), $c.end()]);
  } else addRange(doc, sel.from, sel.to, ranges, blocks);
  return ranges.length || blocks.length ? { ranges, blocks, stored: false } : null;
}

// Which versions what's acted on is in: {every: all of it in every version, none: all of it left
// out, in: the names all of it is in}, or null
export function versionState(state, all) {
  const t = versionTarget(state);
  if (!t) return null;
  if (t.stored) {
    const marks = state.storedMarks || state.selection.$from.marks();
    const m = marks.find((x) => x.type === VM);
    return { every: !m && !marks.some((x) => x.type === LO), none: marks.some((x) => x.type === LO), in: m ? m.attrs.names.filter((n) => all.includes(n)) : [...all] };
  }
  const nodes = [];
  for (const p of t.blocks) nodes.push(state.doc.nodeAt(p));
  for (const [a, b] of t.ranges) state.doc.nodesBetween(a, b, (n) => { if (n.isInline) nodes.push(n); return true; });
  if (!nodes.length) return null;
  const inside = (n) => (versionsOf(n) || all);
  return { every: nodes.every((n) => !versionsOf(n) && !leftOut(n)), none: nodes.every((n) => leftOut(n)),
    in: all.filter((name) => nodes.every((n) => inside(n).includes(name))) };
}

// The command: what's acted on put in these versions (names: those of all, which are the
// document's; every one of them, or null: every version, the mark taken off). Text left out is put
// back. With Track Changes on, text is tracked as other formatting is; whole blocks are changed directly
export function setVersions(names, all) {
  return (state, dispatch) => {
    const t = versionTarget(state);
    if (!t) return false;
    const keep = names == null ? null : all.filter((n) => names.includes(n));
    if (keep && !keep.length) return false;   // (in none: that's Leave Out)
    const every = !keep || keep.length === all.length;
    if (!dispatch) return true;
    if (t.stored) {
      let tr = state.tr.removeStoredMark(LO).removeStoredMark(VM);
      if (!every) tr = tr.addStoredMark(VM.create({ names: keep }));
      dispatch(tr);
      return true;
    }
    const tr = state.tr;
    for (const [a, b] of t.ranges) {
      if (state.doc.rangeHasMark(a, b, LO)) tr.removeMark(a, b, LO);
      if (every) { if (state.doc.rangeHasMark(a, b, VM)) tr.removeMark(a, b, VM); } else tr.addMark(a, b, VM.create({ names: keep }));
    }
    const blockSteps = (into) => {
      for (const p of t.blocks) {
        const at = into.mapping.map(p);
        const node = into.doc.nodeAt(at);
        if (!node) continue;
        if (leftOut(node)) into.removeNodeMark(at, LO);
        if (versionsOf(node)) into.removeNodeMark(at, VM);
        if (!every) into.addNodeMark(at, VM.create({ names: keep }));
      }
    };
    if (isSuggestChangesEnabled(state) && tr.steps.length) {
      const tracked = recorded(tr, state);
      blockSteps(tracked);
      if (!tracked.docChanged) return false;
      dispatch(tracked.setMeta(suggestChangesKey, { skip: true }));
      return true;
    }
    blockSteps(tr);
    if (!tr.docChanged) return false;
    dispatch(tr.setMeta(suggestChangesKey, { skip: true }));
    return true;
  };
}

// The text in the document's versions after some are renamed ({old: new}) or deleted: each mark's
// names changed; text whose versions are all deleted is left out (kept, in grey); text in every
// version that's left has its mark taken off. One step, for ⌘Z
export function renameVersions(state, renamed, deleted, after) {
  const tr = state.tr;
  state.doc.descendants((node, pos) => {
    const v = versionsOf(node);
    if (!v) return true;
    const names = [...new Set(v.filter((n) => !deleted.includes(n)).map((n) => renamed[n] || n))];
    const every = names.length && after.every((n) => names.includes(n));
    if (!every && names.length === v.length && names.every((n, i) => n === v[i])) return true;
    if (node.isInline) {
      const end = pos + node.nodeSize;
      if (!names.length) { tr.removeMark(pos, end, VM); tr.addMark(pos, end, LO.create()); } else if (every) tr.removeMark(pos, end, VM); else tr.addMark(pos, end, VM.create({ names }));
    } else {
      tr.removeNodeMark(pos, VM);
      if (!names.length) { if (!leftOut(node)) tr.addNodeMark(pos, LO.create()); } else if (!every) tr.addNodeMark(pos, VM.create({ names }));
    }
    return true;
  });
  return tr.docChanged ? tr.setMeta(suggestChangesKey, { skip: true }) : null;
}

// Format ▸ Version's items, and the right-click menu's: "In Every Version", "Only in Paper"…
export function markVersion(app, which) {
  const all = versionNames(app);
  const v = app.view;
  if (which === "none") return app.leaveOutNow("leave");
  if (which === "some") return someVersions(app);
  if (!all.length) return manageVersions(app, { add: true });
  const names = which === "every" ? null : [which];
  const done = setVersions(names, all)(v.state, v.dispatch);
  v.focus();
  if (!done) { app.flash(versionTarget(v.state) ? `That's ${names ? `only in ${which}` : "in every version"} already` : "Nothing here to put in a version"); return false; }
  if (names && shownVersion() && shownVersion() !== which) app.flash(`Only in ${which}: greyed here, since ${shownVersion()} is shown`, 5000);
  return true;
}

// Format ▸ Version ▸ In Some Versions…: a tick for each
async function someVersions(app) {
  const all = versionNames(app);
  const st = versionState(app.view.state, all);
  if (!st) { app.flash("Nothing here to put in a version"); return false; }
  const body = document.createElement("div");
  body.className = "version-choice";
  body.innerHTML = `<p>The selected text (or the paragraph) is in the versions ticked. Untick them all to leave it out.</p>`
    + all.map((n) => `<label class="version-row"><input type="checkbox" value="${esc(n)}"${st.none ? "" : st.in.includes(n) ? " checked" : ""}><span class="version-name">${esc(n)}</span><span class="note">${esc(journalName(app, journalFor(app, n)))}</span></label>`).join("");
  const names = await openDialog({ title: "In Some Versions", body, width: 440,
    buttons: [{ label: "Cancel", value: null }, { label: "OK", primary: true, value: (dlg) => [...dlg.querySelectorAll("input:checked")].map((i) => i.value) }] });
  if (!names) return false;
  if (!names.length) return app.leaveOutNow("leave");
  const v = app.view;
  const done = setVersions(names, all)(v.state, v.dispatch);
  v.focus();
  return done;
}

// 4. Versions… (and New Version…): each version's name and journal; a version added, renamed or
// deleted. Two to start with (Paper and Thesis, in the document's journal)
export async function manageVersions(app, { add = false } = {}) {
  const vs = app.settings.versions;
  const now = vs ? vs.list.map((v) => ({ name: v.name, journal: journalFor(app, v.name) })) : [];
  // (names used in the text that the list hasn't: pasted from another document)
  for (const n of namesUsed(app.view.state.doc)) if (!now.some((v) => v.name === n)) now.push({ name: n, journal: app.settings.journal, was: null });
  const starting = !now.length;
  const rows = starting ? [{ name: "Paper", journal: app.settings.journal }, { name: "Thesis", journal: app.settings.journal }] : now;
  if (add && !starting) rows.push({ name: "", journal: app.settings.journal, was: null });
  const options = (sel) => {
    const groups = new Map();
    for (const o of app.journalOptions({ away: true })) { if (!groups.has(o.group)) groups.set(o.group, []); groups.get(o.group).push(o); }
    return [...groups].map(([g, list]) => `<optgroup label="${esc(g)}">${list.map((o) => `<option value="${esc(o.value)}"${o.value === sel ? " selected" : ""}>${esc(o.label)}</option>`).join("")}</optgroup>`).join("");
  };
  const body = document.createElement("div");
  body.className = "versions-dialog";
  const rowHTML = (r) => `<div class="version-edit"${r.was !== undefined || starting ? "" : ` data-was="${esc(r.name)}"`}>`
    + `<input type="text" class="version-input" value="${esc(r.name)}" placeholder="Name (Paper, Thesis…)" aria-label="Version name">`
    + `<select class="version-journal" aria-label="Its journal or template">${options(r.journal)}</select>`
    + `<button type="button" class="version-delete" title="Delete this version">Delete</button></div>`;
  body.innerHTML = `<p>Each version has its own journal or template. Text you don't put in a version is in every version; Format ▸ Version puts the selected text, or the paragraph, in one version only.</p>`
    + `<div class="version-head"><span>Version</span><span>Journal or template</span></div><div class="version-rows">${rows.map(rowHTML).join("")}</div>`
    + `<p><button type="button" class="version-add">Add a Version</button></p>`
    + `<p class="note">View ▸ Version (or the status bar) shows one version, with its journal's pages beside; exports and the Submission Package ask which version. Deleting a version leaves out the text that was only in it (kept, in grey).</p>`;
  const list = body.querySelector(".version-rows");
  body.querySelector(".version-add").onclick = () => {
    list.insertAdjacentHTML("beforeend", rowHTML({ name: "", journal: app.settings.journal, was: null }));
    list.lastElementChild.querySelector("input").focus();
  };
  body.addEventListener("click", (e) => { const b = e.target.closest(".version-delete"); if (b) b.closest(".version-edit").remove(); });
  const read = (dlg) => [...dlg.querySelectorAll(".version-edit")].map((r) => ({ name: r.querySelector("input").value.trim(), journal: r.querySelector("select").value,
    was: r.dataset.was === undefined ? null : r.dataset.was }));
  const got = await openDialog({ title: starting ? "Versions of This Document" : "Versions", body, width: 560,
    buttons: [{ label: "Cancel", value: null }, { label: "OK", primary: true, value: read }],
    validate: (v) => {
      const named = v.filter((r) => r.name);
      if (v.some((r) => !r.name) && named.length) return "Give each version a name, or delete it.";
      if (new Set(named.map((r) => r.name)).size !== named.length) return "Two versions have the same name.";
      return null;
    },
    onOpen: () => { const empty = [...list.querySelectorAll("input")].find((i) => !i.value); (empty || list.querySelector("input"))?.focus(); } });
  if (!got) return false;
  const rowsNow = got.filter((r) => r.name);
  if (!rowsNow.length && !vs) return false;   // (none made)
  for (const r of rowsNow) {   // (a journal not on this computer yet: fetched; if it can't be, the version keeps the journal it had)
    r.journal = (await app.journalHere(r.journal)) || (now.find((v) => v.name === r.was) || {}).journal || app.settings.journal;
  }
  return applyVersions(app, rowsNow, now);
}

// The dialog's rows applied ({name, journal, was: its name before, null for a new one}): the list
// kept, the text's marks renamed or taken off (one ⌘Z), the journal of the one shown, as a view
export function applyVersions(app, rows, before) {
  const renamed = {};
  for (const r of rows) if (r.was && r.was !== r.name) renamed[r.was] = r.name;
  const kept = new Set(rows.map((r) => r.was).filter(Boolean));
  const deleted = before.map((v) => v.name).filter((n) => !kept.has(n) && !rows.some((r) => !r.was && r.name === n));
  // (the version shown deleted: all of them shown first, in their journal)
  const cur = app.settings.versions;
  if (cur && cur.shown && deleted.includes(cur.shown)) showVersion(app, null, { quiet: true });
  const tr = renameVersions(app.view.state, renamed, deleted, rows.map((r) => r.name));
  // (the one shown renamed: by its new name before its text is, or all of it would be out of it as the
  // numbers are worked out)
  if (shownVersion() && renamed[shownVersion()]) setShownVersion(renamed[shownVersion()]);
  if (tr) app.view.dispatch(tr);
  if (!rows.length) {
    app.settings.versions = null;   // (one text again, in the journal it has)
    setShownVersion(null);
  } else {
    const was = app.settings.versions;
    const shown = was && was.shown ? renamed[was.shown] || was.shown : null;
    app.settings.versions = { list: rows.map((r) => ({ name: r.name, journal: r.journal || null })), shown,
      all: was && was.shown ? was.all || app.settings.journal : app.settings.journal };
    setShownVersion(shown);
    // (the journal of the one shown, changed here: as a view)
    const want = shown ? app.settings.versions.list.find((v) => v.name === shown).journal : null;
    if (want && want !== app.settings.journal && app.info.journals[want]) app.setJournal(want, { view: true });
  }
  app.markDirty();
  menusChanged(app);
  redraw(app);
  app.refreshUI();
  app.flash(rows.length ? `Versions: ${rows.map((r) => `${r.name} (${journalName(app, r.journal)})`).join(", ")}` : "No versions now: the document is one text again", 7000);
  return true;
}

// 5. Menus: View ▸ Version (which is shown), Format ▸ Version (what the selection is in), the status
// bar's button, the right-click menu; actions "version:…" (app.run)
export function viewMenu(app) {
  const s = shownVersion();
  return { title: "Version", items: [{ title: "All Versions", action: "version:show:", check: s == null },
    ...versionNames(app).map((n) => ({ title: n, action: `version:show:${n}`, check: s === n })), "-",
    { title: "New Version…", action: "version:new" }, { title: "Versions…", action: "version:manage" }] };
}

export function formatMenu(app) {
  const all = versionNames(app);
  return { title: "Version", items: [{ title: "In Every Version", action: "version:every" },
    ...all.map((n) => ({ title: `Only in ${n}`, action: `version:only:${n}` })),
    ...(all.length > 2 ? [{ title: "In Some Versions…", action: "version:some" }] : []),
    { title: "In No Version (Leave Out)", action: "version:none" }, "-",
    { title: "New Version…", action: "version:new" }, { title: "Versions…", action: "version:manage" }] };
}

// (the menu bar's ticks: which version is shown)
export function menuChecks(app) {
  const s = shownVersion();
  return Object.fromEntries([["version:show:", s == null], ...versionNames(app).map((n) => [`version:show:${n}`, s === n])]);
}

export function runVersion(app, what) {
  if (what.startsWith("show:")) return showVersion(app, what.slice(5) || null);
  if (what.startsWith("only:")) return markVersion(app, what.slice(5));
  if (what === "every" || what === "none" || what === "some") return markVersion(app, what);
  if (what === "new") return manageVersions(app, { add: true });
  if (what === "manage") return manageVersions(app);
  return null;
}

// The status bar's button: the version shown (only for a document with versions)
export function statusButton(app) {
  if (!hasVersions(app)) return "";
  const s = shownVersion();
  return `<button class="status-version${s ? " one" : ""}" data-tip-name="Version" title="Which version you see: its text (the rest greyed) and its journal's pages. Click to show another (View ▸ Version)">${esc(s ? `Version: ${s}` : "All Versions")}</button>`;
}

export function bindStatus(app, root) {
  const b = root.querySelector(".status-version");
  if (!b) return;
  b.onclick = () => {
    const s = shownVersion();
    const items = [{ label: "All Versions", checked: s == null, run: () => showVersion(app, null) },
      ...versionNames(app).map((n) => ({ label: `${n} (${journalName(app, journalFor(app, n))})`, checked: s === n, run: () => showVersion(app, n) })), "-",
      { label: "Versions…", run: () => manageVersions(app) }];
    const r = b.getBoundingClientRect();
    app.contextMenu.show(items, r.left, r.top);
    const el = app.contextMenu.el;
    if (el) el.style.top = `${Math.max(4, r.top - el.getBoundingClientRect().height - 2)}px`;   // (above the button)
  };
}

// The right-click menu's Version ▸ (a document with versions): at, a selection to act on first (the
// paragraph clicked outside the selection), as Leave Out's item has
export function contextItem(app, at) {
  if (!hasVersions(app)) return null;
  const all = versionNames(app);
  const view = app.view;
  const state = at ? view.state.apply(view.state.tr.setSelection(at)) : view.state;
  const st = versionState(state, all);
  if (!st) return null;
  const go = (which) => () => {
    if (at) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(Math.min(at.from, view.state.doc.content.size)))));
    markVersion(app, which);
  };
  const only = st.in.length === 1 && !st.none && !st.every ? st.in[0] : null;
  return { label: "Version", submenu: async () => [{ label: "In Every Version", checked: st.every, run: go("every") },
    ...all.map((n) => ({ label: `Only in ${n}`, checked: only === n, run: go(n) })),
    ...(all.length > 2 ? [{ label: "In Some Versions…", checked: !st.every && !st.none && st.in.length > 1 && st.in.length < all.length, run: go("some") }] : []),
    { label: "In No Version (Leave Out)", checked: st.none, run: go("none") }] };
}

// 6. How it looks: text in some versions only has a faint tint, with the versions' names in the
// margin beside its paragraph; with one version shown, what isn't in it is greyed as left-out text
// is (a figure, table or equation faded), the name still beside it
export const versionsKey = new PluginKey("versions");

// A tag's names shortened, for a margin too narrow for them (beside the pages in a narrow window):
// each name its shortest beginning that no other version in the document starts with ("Paper",
// "Thesis": "P", "T"; "Paper", "Proposal": "Pa", "Pr")
export function shortNames(names, all = names) {
  const others = [...new Set([...all, ...names])];
  return names.map((n) => {
    for (let k = 1; k < n.length; k++) {
      const head = n.slice(0, k).toLowerCase();
      if (!others.some((o) => o !== n && o.toLowerCase().startsWith(head))) return n.slice(0, k);
    }
    return n;
  });
}

const tagWidget = (names) => () => {
  const el = document.createElement("span");
  el.className = "version-tag";
  el.contentEditable = "false";
  el.setAttribute("aria-hidden", "true");
  el.title = `In ${names.join(" and ")} only`;
  el.textContent = names.join(" · ");
  el.dataset.full = el.textContent;
  el.dataset.names = JSON.stringify(names);
  return el;
};

// Each tag in full where its margin has room, else shortened (shortNames), rather than cut off with
// "…": after the tags are drawn, and when the margin beside the pages changes (beside.js placeColumn).
// Shortened among the names of all the tags there
export function fitVersionTags(root) {
  const tags = [...(root || document).querySelectorAll(".version-tag[data-full]")];
  const all = [...new Set(tags.flatMap((el) => JSON.parse(el.dataset.names || "[]")))];
  for (const el of tags) {
    if (el.textContent !== el.dataset.full) el.textContent = el.dataset.full;
    if (el.scrollWidth > el.clientWidth + 0.5) el.textContent = shortNames(JSON.parse(el.dataset.names || "[]"), all).join(" · ");
  }
}

export function versionDecorations(doc, name = shownVersion()) {
  if (!hasVersionMarks(doc)) return DecorationSet.empty;
  const decos = [];
  doc.descendants((node, pos) => {
    const v = versionsOf(node);
    if (v && !node.isInline) {
      // (a figure, table or equation: its names beside it, faded outside the version shown)
      decos.push(Decoration.widget(pos, tagWidget(v), { side: -1, key: `version-tag:${v.join("|")}`, ignoreSelection: true, marks: [] }));
      if (name != null && !v.includes(name)) decos.push(Decoration.node(pos, pos + node.nodeSize, { class: "version-out-block" }));
      return true;
    }
    if (!node.inlineContent) return true;
    const tags = [];
    node.forEach((c, off) => {
      const cv = versionsOf(c);
      if (!cv) return;
      for (const n of cv) if (!tags.includes(n)) tags.push(n);
      // (a footnote as a node: ProseMirror gives an inline one only to its words, not to it)
      if (name != null && !cv.includes(name)) decos.push(Decoration[c.isLeaf ? "inline" : "node"](pos + 1 + off, pos + 1 + off + c.nodeSize, { class: "version-out" }));
    });
    if (tags.length) decos.push(Decoration.widget(pos + 1, tagWidget(tags), { side: -2, key: `version-tag:${tags.join("|")}`, ignoreSelection: true, marks: [] }));
    return false;
  });
  return DecorationSet.create(doc, decos);
}

export function versionsPlugin() {
  return new Plugin({
    key: versionsKey,
    state: {
      init: (_, state) => versionDecorations(state.doc),
      apply: (tr, old) => (tr.docChanged || tr.getMeta(versionsKey) ? versionDecorations(tr.doc) : old),
    },
    props: { decorations: (state) => versionsKey.getState(state) },
    // (the tags fitted to their margin once drawn)
    view: () => {
      let drawn = null, frame = 0;
      return {
        update: (view) => {
          const set = versionsKey.getState(view.state);
          if (set === drawn || typeof requestAnimationFrame !== "function") return;
          drawn = set;
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => fitVersionTags(view.dom));
        },
        destroy: () => { if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame); },
      };
    },
  });
}

// (drawn again for the version now shown)
export function redrawVersions(app) { redraw(app); }
function redraw(app) {
  const v = app.view;
  // (and the lists numbered again for it: leaveout.js)
  if (v) v.dispatch(v.state.tr.setMeta(versionsKey, true).setMeta(leaveOutKey, true).setMeta("addToHistory", false).setMeta("noDirty", true));
}
