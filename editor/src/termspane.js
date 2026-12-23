// Defined terms on screen (terms.js has the rules): the Defined Terms tab of the Abbreviations pane
// (Insert ▸ Defined Terms), Insert ▸ Defined Term…, the box to define or change one, My Terms
// (your saved list, to pull terms into other documents), and what a pasted use brings.
//
// - Insert ▸ Defined Term… with text selected: that text, formatting and all, becomes a term (a name
//   to type is suggested), the selection and, if ticked, the other places it's typed become its uses.
//   With nothing selected: a list of the document's terms to put one in at the cursor.
// - The pane lists each term: its name, its text, how many uses, ◀ ▶ through them, Insert, Edit…,
//   Save to My Terms and Delete… (its uses become ordinary text). Edit… changes every use at once.
// - Typing \name then a space or punctuation puts one in (latextyping.js).

import { DOMParser as PMDOMParser, DOMSerializer, Fragment } from "prosemirror-model";
import { NodeSelection, TextSelection } from "prosemirror-state";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "./schema.js";
import { doesByItself } from "./insession.js";
import { openDialog, esc } from "./dialogs.js";
import { call } from "./rpc.js";
import { codeMap } from "./symbolkeys.js";
import {
  definitionMap, nameProblem, runsFromNodes, textNodes, termNode, termUses, useCounts, syncTerms, renameUses, unlinkUses,
  selectionRuns, suggestName, sameTextRanges, makeUses, termsKey, saveToList, runsText, cleanRuns, sameRuns,
} from "./terms.js";

const N = schema.nodes;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// 1. The document's terms

export const termDefs = (app) => definitionMap(app.settings.terms || []);
const myTerms = (app) => (Array.isArray(app.prefs.terms) ? app.prefs.terms : []);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isCode = (app, name) => app.prefs.autocorrect !== false && hasOwn(codeMap(app.prefs), name);

// The document's list changed: kept, and every use brought up to it (not an undo step of its own,
// nor a tracked change: the definition is what changed)
export function setTerms(app, list) {
  app.settings.terms = [...definitionMap(list).values()];
  app.markDirty();
  const tr = syncTerms(app.view.state, termDefs(app));
  if (tr) app.rawDispatch(tr.setMeta(termsKey, "sync").setMeta("addToHistory", false).setMeta(suggestChangesKey, { skip: true }));
  app.abbrevPane?.refresh();
}

// The terms of uses pasted from another document: this document's now (its own win where it has one)
export function termsArrived(app, defs) {
  if (!doesByItself(app)) return;   // (writing together: the starter's prose keeps the definitions, and sends them)
  const have = termDefs(app);
  const fresh = defs.filter((d) => !have.has(d.name));
  if (!fresh.length) return;
  setTimeout(() => {
    setTerms(app, [...(app.settings.terms || []), ...fresh]);
    app.flash(`${fresh.map((d) => `\\${d.name}`).join(", ")}: now ${fresh.length === 1 ? "one of this document's defined terms" : "defined terms of this document"} (Insert ▸ Defined Terms)`, 7000);
  }, 0);
}

// Opened: every use as its definition is (nothing to save)
export function termsLoaded(app) {
  if (!(app.settings.terms || []).length) return;
  const tr = syncTerms(app.view.state, termDefs(app));
  if (tr) app.rawDispatch(tr.setMeta(termsKey, "sync").setMeta("addToHistory", false).setMeta("noDirty", true).setMeta(suggestChangesKey, { skip: true }));
}

// A use put in at the cursor (over what's selected)
export function insertUse(app, def) {
  const v = app.view, { from, to } = v.state.selection;
  const $from = v.state.doc.resolve(from);
  if (!$from.parent.inlineContent || $from.parent.type.spec.code) { app.flash("A defined term goes in text: put the cursor in a paragraph first", 5000); return false; }
  v.dispatch(v.state.tr.replaceWith(from, to, termNode(def, v.state.storedMarks || $from.marks())).scrollIntoView());
  v.focus();
  return true;
}

// 2. The box to define or change one: its name, its text with formatting, and what else to do

// Runs shown in the box (its formatting as elements)
function runsInto(el, runs) {
  el.textContent = "";
  el.appendChild(DOMSerializer.fromSchema(schema).serializeFragment(Fragment.from(textNodes(runs))));
}
// The box's text as runs
export function runsOfBox(el) {
  const slice = PMDOMParser.fromSchema(schema).parseSlice(el);
  const inline = [];
  slice.content.forEach((n) => { if (n.isInline) inline.push(n); else if (n.isTextblock) { if (inline.length) inline.push(schema.text(" ")); n.forEach((c) => inline.push(c)); } });
  return runsFromNodes(Fragment.from(inline));
}

const TOOLS = [["strong", "bold", "<b>B</b>", "Bold (⌘B)", "b"], ["em", "italic", "<i>I</i>", "Italic (⌘I)", "i"], ["underline", "underline", "<u>U</u>", "Underline (⌘U)", "u"],
  ["superscript", "superscript", "x<sup>2</sup>", "Superscript", null], ["subscript", "subscript", "x<sub>2</sub>", "Subscript", null]];

// Resolves with {name, runs, others, mine} or null. def: the term as it is (null: a new one);
// others: how many other places the same text is typed (from a selection)
export async function termDialog(app, { def = null, runs = null, others = 0, title = def ? "Edit Defined Term" : "New Defined Term" } = {}) {
  const defs = termDefs(app);
  const startRuns = runs || (def && def.runs) || [];
  const body = document.createElement("div");
  body.className = "term-dialog";
  body.innerHTML = `<p class="note">A name for a piece of text, as LaTeX's \\newcommand: type \\name then a space (or use Insert ▸ Defined Term…) and its text goes in. Change it here and every use follows.</p>
    <label class="field">Name<span class="tm-name-row"><span class="tm-slash">\\</span><input class="tm-name" data-no-symbols autocomplete="off" spellcheck="false" placeholder="ecoli"></span></label>
    <div class="field"><span>Text</span><div class="tm-tools">${TOOLS.map(([m, , label, tip]) => `<button type="button" data-f="${m}" title="${esc(tip)}">${label}</button>`).join("")}</div>
      <div class="tm-text" contenteditable="true" role="textbox" aria-label="The term's text"></div></div>
    ${others ? `<label class="check"><input type="checkbox" class="tm-others" checked> Also the ${plural(others, "other place", "other places")} “${esc(runsText(startRuns))}” is typed</label>` : ""}
    <label class="check"><input type="checkbox" class="tm-mine" ${def && myTerms(app).some((d) => d.name === def.name) ? "checked" : ""}> Keep it in My Terms too, to add to other documents</label>`;
  const nameIn = body.querySelector(".tm-name"), box = body.querySelector(".tm-text");
  nameIn.value = def ? def.name : suggestName(runsText(startRuns), (n) => defs.has(n) || isCode(app, n));
  runsInto(box, startRuns);
  // (formatting by the buttons and ⌘B, ⌘I, ⌘U, kept from the menu bar's, which are the document's)
  const format = (command) => { box.focus(); try { document.execCommand("styleWithCSS", false, false); } catch { /* old WebKit */ } document.execCommand(command, false, null); };
  body.querySelector(".tm-tools").addEventListener("mousedown", (e) => {
    const b = e.target.closest("button[data-f]");
    if (!b) return;
    e.preventDefault();
    format(TOOLS.find((t) => t[0] === b.dataset.f)[1]);
  });
  box.addEventListener("keydown", (e) => {
    const t = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && TOOLS.find((x) => x[4] === e.key.toLowerCase());
    if (t) { e.preventDefault(); e.stopPropagation(); format(t[1]); }
  });
  // (pasted: its text and formatting only)
  box.addEventListener("paste", (e) => {
    const html = e.clipboardData && e.clipboardData.getData("text/html"), text = e.clipboardData && e.clipboardData.getData("text/plain");
    e.preventDefault();
    const holder = document.createElement("div");
    if (html) holder.innerHTML = html; else holder.textContent = text || "";
    const got = document.createElement("div");
    runsInto(got, runsOfBox(holder));
    document.execCommand("insertHTML", false, got.innerHTML);
  });
  const read = () => ({ name: nameIn.value.trim().replace(/^\\/, ""), runs: runsOfBox(box),
    others: !!body.querySelector(".tm-others")?.checked, mine: body.querySelector(".tm-mine").checked });
  const got = await openDialog({ title, body, width: 520,
    onOpen: () => { nameIn.focus(); nameIn.select(); },
    buttons: [{ label: "Cancel", value: null }, { label: def ? "Save" : "Add", value: () => read(), primary: true }],
    validate: (v) => {
      if (!v) return null;
      const problem = nameProblem(v.name, { taken: (n) => defs.has(n) && (!def || n !== def.name), code: (n) => isCode(app, n) });
      if (problem) return problem;
      return v.runs.length ? null : "Type the text it stands for.";
    } });
  return got || null;
}

// Kept in My Terms (or taken out of them, mine false, where it was)
async function keepMine(app, def, mine) {
  const list = myTerms(app);
  const next = mine ? saveToList(list, def) : list.filter((d) => d.name !== def.name);
  if (JSON.stringify(next) === JSON.stringify(list)) return;
  try { app.prefs = await call("prefs_set", { terms: next }); } catch { app.prefs = { ...app.prefs, terms: next }; }
}

// 3. The commands

// Insert ▸ Defined Term…: the selection made a term, else one put in at the cursor
export async function insertTerm(app) {
  const state = app.view.state;
  if (!state.selection.empty && selectionRuns(state)) return termFromSelection(app);
  const defs = [...termDefs(app).values()];
  if (!defs.length) return newTerm(app, true);
  const body = document.createElement("div");
  body.className = "term-pick";
  body.innerHTML = `<p class="note">Click a term to put it in at the cursor. Typing \\name then a space does the same.</p>
    <div class="tm-pick-list">${defs.map((d) => `<button type="button" class="tm-pick" data-name="${esc(d.name)}"><span class="tm-name">\\${esc(d.name)}</span> <span class="tm-text"></span></button>`).join("")}</div>`;
  body.querySelectorAll(".tm-pick").forEach((b, i) => runsInto(b.querySelector(".tm-text"), defs[i].runs));
  let pick = null;
  const choice = await openDialog({ title: "Insert Defined Term", body, width: 460,
    onOpen: (dlg, finish) => {
      body.addEventListener("click", (e) => { const b = e.target.closest(".tm-pick"); if (b) { pick = b.dataset.name; finish("pick"); } });
      body.querySelector(".tm-pick")?.focus();
    },
    buttons: [{ label: "New Term…", value: "new" }, { label: "Cancel", value: null }] });
  if (choice === "new") return newTerm(app, true);
  if (choice === "pick" && pick) return insertUse(app, termDefs(app).get(pick));
  app.view.focus();
  return false;
}

// A new term (put in at the cursor too, when asked from Insert)
export async function newTerm(app, insert = false) {
  const got = await termDialog(app);
  if (!got) { app.view.focus(); return false; }
  const def = { name: got.name, runs: got.runs };
  setTerms(app, [...(app.settings.terms || []), def]);
  await keepMine(app, def, got.mine);
  if (insert) insertUse(app, def);
  app.flash(`\\${def.name} defined: type \\${def.name} then a space for “${runsText(def.runs)}”`, 6000);
  return true;
}

// The selected text made a term: the selection a use, and the other places it's typed if ticked
export async function termFromSelection(app) {
  const state = app.view.state;
  const runs = selectionRuns(state);
  if (!runs) { app.flash("Select some text in one paragraph to make a defined term of it", 5000); return false; }
  const { from, to } = state.selection;
  const others = sameTextRanges(state.doc, state.doc.textBetween(from, to, " ", "￼"), { from, to });
  const got = await termDialog(app, { runs, others: others.length, title: "Make a Defined Term" });
  if (!got) { app.view.focus(); return false; }
  const def = { name: got.name, runs: got.runs };
  setTerms(app, [...(app.settings.terms || []), def]);
  await keepMine(app, def, got.mine);
  const v = app.view;
  // (one step: ⌘Z puts the text back)
  const tr = makeUses(v.state, [{ from, to }, ...(got.others ? others : [])], def);
  // (the cursor just after the selection's use, to type on)
  tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(to, 1)));
  v.dispatch(tr.scrollIntoView());
  v.focus();
  const n = 1 + (got.others ? others.length : 0);
  app.flash(`\\${def.name} defined, and ${n === 1 ? "the selection is a use of it" : `${n} places are uses of it`}: change it in Insert ▸ Defined Terms and ${n === 1 ? "it follows" : "they all follow"} (⌘Z puts the text back)`, 8000);
  return true;
}

// A term changed (its name, its text): every use follows
export async function editTerm(app, name) {
  const def = termDefs(app).get(name);
  if (!def) return false;
  const got = await termDialog(app, { def });
  if (!got) { app.view.focus(); return false; }
  if (got.name !== name) {
    const tr = renameUses(app.view.state, name, got.name);
    if (tr) app.rawDispatch(tr.setMeta(termsKey, "sync").setMeta("addToHistory", false).setMeta(suggestChangesKey, { skip: true }));
  }
  setTerms(app, (app.settings.terms || []).map((d) => (d.name === name ? { name: got.name, runs: got.runs } : d)));
  const wasMine = myTerms(app).some((d) => d.name === name);
  if (got.name !== name && wasMine) await keepMine(app, { name, runs: def.runs }, false);
  await keepMine(app, { name: got.name, runs: got.runs }, got.mine);
  const n = useCounts(app.view.state.doc).get(got.name) || 0;
  app.flash(n ? `\\${got.name} changed: ${n === 1 ? "its use follows" : `all ${n} uses follow`}` : `\\${got.name} changed`, 5000);
  return true;
}

// Deleted: its uses become ordinary text, as they read now (⌘Z puts them back as uses, and the term
// with them)
export async function deleteTerm(app, name) {
  const n = useCounts(app.view.state.doc).get(name) || 0;
  const ok = await openDialog({ title: `Delete \\${name}`, body: `<p>${n ? `Its ${plural(n, "use")} become${n === 1 ? "s" : ""} ordinary text, reading as now.` : "It isn't used in the text."} My Terms keep their copy, if they have one.</p>`,
    buttons: [{ label: "Cancel", value: false }, { label: "Delete", value: true, primary: true }] });
  if (!ok) return false;
  const tr = unlinkUses(app.view.state, name);
  setTerms(app, (app.settings.terms || []).filter((d) => d.name !== name));
  if (tr) app.view.dispatch(tr);
  return true;
}

// One use made ordinary text (right-click)
export function unlinkUse(app, pos) {
  const node = app.view.state.doc.nodeAt(pos);
  if (!node || node.type !== N.term) return false;
  app.view.dispatch(unlinkUses(app.view.state, node.attrs.name, pos));
  return true;
}

// From My Terms…: copies of your saved terms into this document
export async function fromMyTerms(app) {
  const mine = myTerms(app).map((d) => ({ name: d.name, runs: cleanRuns(d.runs) })).filter((d) => d.runs.length);
  const have = termDefs(app);
  const body = document.createElement("div");
  body.className = "term-mine";
  body.innerHTML = mine.length ? `<p class="note">Tick the terms to add to this document. Each is a copy: changing it here never changes another document, nor My Terms.</p>
    <div class="tm-mine-list">${mine.map((d) => `<div class="tm-mine-row" data-name="${esc(d.name)}"><label class="check"><input type="checkbox" class="tm-take" ${have.has(d.name) ? "disabled" : ""}>
      <span class="tm-name">\\${esc(d.name)}</span> <span class="tm-text"></span>${have.has(d.name) ? ` <span class="muted">${sameRuns(have.get(d.name).runs, d.runs) ? "already here" : "this document has its own"}</span>` : ""}</label>
      <button type="button" class="tm-forget" title="Take it out of My Terms">✕</button></div>`).join("")}</div>`
    : `<p class="note">My Terms is empty. Save a term there from the Defined Terms pane (Save to My Terms), or tick “Keep it in My Terms too” when you make one.</p>`;
  body.querySelectorAll(".tm-mine-row").forEach((row, i) => runsInto(row.querySelector(".tm-text"), mine[i].runs));
  const gone = new Set();
  body.addEventListener("click", (e) => {
    const b = e.target.closest(".tm-forget");
    if (!b) return;
    const row = b.closest(".tm-mine-row");
    gone.add(row.dataset.name);
    row.remove();
  });
  const ok = await openDialog({ title: "My Terms", body, width: 520, buttons: mine.length ? [{ label: "Cancel", value: false }, { label: "Add to This Document", value: true, primary: true }] : [{ label: "OK", value: false, primary: true }] });
  if (!ok) return 0;
  if (gone.size) {
    const next = myTerms(app).filter((d) => !gone.has(d.name));
    try { app.prefs = await call("prefs_set", { terms: next }); } catch { app.prefs = { ...app.prefs, terms: next }; }
  }
  const take = [...body.querySelectorAll(".tm-mine-row")].filter((r) => r.querySelector(".tm-take:checked")).map((r) => mine.find((d) => d.name === r.dataset.name));
  if (take.length) {
    setTerms(app, [...(app.settings.terms || []), ...take]);
    app.flash(`Added ${take.map((d) => `\\${d.name}`).join(", ")} to this document`, 5000);
  }
  return take.length;
}

// The right-click menu's items for a use
export function termMenuItems(app, node, pos) {
  return [
    { label: `\\${node.attrs.name}: a defined term`, disabled: true },
    { label: "Edit Term…", run: () => editTerm(app, node.attrs.name) },
    { label: "Defined Terms Pane", run: () => app.abbrevPane.open("terms") },
    { label: "Make Ordinary Text", run: () => unlinkUse(app, pos) },
  ];
}

// 4. The pane's Defined Terms tab
export class TermsTab {
  constructor(app, el) {
    this.app = app;
    this.el = el;
    this.html = "";
    el.innerHTML = `<p class="ab-note">A name for a piece of text, as LaTeX's \\newcommand: type \\name then a space (or Insert ▸ Defined Term…). Change it here and every use follows; the pages and exports print its text.</p>
      <div class="tm-actions"><button class="tm-new">New Term…</button><button class="tm-from-mine">From My Terms…</button></div><div class="tm-list"></div>`;
    this.list = el.querySelector(".tm-list");
    el.addEventListener("click", (e) => this.clicked(e));
  }

  refresh() {
    const app = this.app, doc = app.view.state.doc;
    const defs = [...termDefs(app).values()].sort((a, b) => a.name.localeCompare(b.name));
    const counts = useCounts(doc);
    const mine = new Map(myTerms(app).map((d) => [d.name, d]));
    const key = JSON.stringify([defs, [...counts], [...mine.keys()].map((k) => [k, sameRuns(mine.get(k).runs, (defs.find((d) => d.name === k) || {}).runs || [])])]);
    if (key === this.html) return defs;
    this.html = key;
    if (!defs.length) {
      this.list.innerHTML = '<p class="ab-empty">No defined terms yet. Select some text and choose Insert ▸ Defined Term… (or New Term… here).</p>';
      return defs;
    }
    this.list.innerHTML = defs.map((d) => {
      const n = counts.get(d.name) || 0, kept = mine.get(d.name);
      return `<div class="ab-row tm-row" data-name="${esc(d.name)}">
        <div class="ab-line"><b class="tm-name">\\${esc(d.name)}</b> <span class="tm-text"></span>${kept && sameRuns(kept.runs, d.runs) ? ' <span class="ab-mine" title="Saved in My Terms, to add to other documents">My Terms</span>' : ""}</div>
        <div class="ab-meta"><span class="ab-count">${n ? plural(n, "use") : "not used yet"}</span>
          <span class="ab-nav"><button class="ab-prev" title="Previous use" ${n ? "" : "disabled"}>◀</button><button class="ab-next" title="Next use" ${n ? "" : "disabled"}>▶</button></span></div>
        <div class="tm-buttons"><button class="tm-insert" title="Put it in at the cursor">Insert</button><button class="tm-edit">Edit…</button>
          <button class="tm-keep" title="Keep a copy in My Terms, to add to other documents">${kept ? (sameRuns(kept.runs, d.runs) ? "In My Terms" : "Update My Terms") : "Save to My Terms"}</button><button class="tm-delete">Delete…</button></div></div>`;
    }).join("");
    this.list.querySelectorAll(".tm-row").forEach((row, i) => runsInto(row.querySelector(".tm-text"), defs[i].runs));
    this.list.querySelectorAll(".tm-keep").forEach((b) => { if (b.textContent === "In My Terms") b.disabled = true; });
    return defs;
  }

  // Previous / Next use, from the cursor (round again at the ends)
  step(name, dir) {
    const v = this.app.view, uses = termUses(v.state.doc, name);
    if (!uses.length) return null;
    const { from, to } = v.state.selection;
    const u = dir > 0 ? (uses.find((x) => x.pos >= to) || uses[0]) : ([...uses].reverse().find((x) => x.pos < from) || uses[uses.length - 1]);
    v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, u.pos)).scrollIntoView());
    v.focus();
    return u;
  }

  async clicked(e) {
    const b = e.target.closest("button");
    if (!b || !this.el.contains(b)) return;
    const app = this.app, name = b.closest(".tm-row")?.dataset.name;
    if (b.classList.contains("tm-new")) await newTerm(app, false);
    else if (b.classList.contains("tm-from-mine")) await fromMyTerms(app);
    else if (b.classList.contains("ab-prev") || b.classList.contains("ab-next")) this.step(name, b.classList.contains("ab-next") ? 1 : -1);
    else if (b.classList.contains("tm-insert")) insertUse(app, termDefs(app).get(name));
    else if (b.classList.contains("tm-edit")) await editTerm(app, name);
    else if (b.classList.contains("tm-keep")) { await keepMine(app, termDefs(app).get(name), true); app.flash(`\\${name} kept in My Terms: From My Terms… adds it to another document`, 5000); }
    else if (b.classList.contains("tm-delete")) await deleteTerm(app, name);
    this.html = "";
    this.refresh();
  }
}
