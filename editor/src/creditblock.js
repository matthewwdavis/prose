// The CRediT block in the editor and the app (credit.js has the rules): its node view (the grid of
// the authors by the 14 roles, the wording switch, Copy and Make Text), the ticks as steps of the
// editor's history (⌘Z takes a tick back), and where the block goes:
//
//   commitCredit   a change to the ticks or the wording, as one step of the history
//   syncCredit     the ticks following the history: after an undo or redo, as they were
//   creditInfo     what the view needs: the authors, the ticks, the wording and the journal's rule
//   ensureCredit   the block put into an Author contributions section that has nothing typed in it
//                  (empty, or only prose's placeholder), for a journal that has it by default; a
//                  section with its contributions typed is left as it is (Check offers the block)
//   insertCredit   Insert ▸ CRediT Roles: the block where the cursor is in the section, else at the
//                  section's start (added, with the journal's heading, when there's none)
//   creditToText   Make Text: the block replaced by its statement as ordinary text

import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { closeHistory } from "prosemirror-history";
import { NodeSelection } from "prosemirror-state";
import { schema } from "./schema.js";
import { sectionsOf, useOf } from "./structure.js";
import { CREDIT, contributionsOf, rolesOf, authorKey, toggled, withRoles, wordingOf, journalWording, wordingName, creditParagraphs,
  creditCopy, creditByDefault, distinctInitials, fullName, typedRoles } from "./credit.js";
import { copyButtonHTML, openCopyMenu } from "./copymenu.js";

const N = schema.nodes;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ---------------------------------------------------------------------------------------------
// 1. Where it is, and the Author contributions section

export function findCredit(doc) {
  const out = [];
  doc.descendants((n, pos) => { if (n.type === N.credit_block) out.push({ node: n, pos }); return !n.isTextblock && n.type !== N.credit_block; });
  return out;
}

export const contributionsSection = (doc) => sectionsOf(doc).find((s) => s.kind === "author_contributions") || null;

// The section's typed paragraphs (not empty ones), and whether all of them are placeholders: prose's
// hints (placeholders), or bioRxiv's starter lines left unfilled ("Methodology:", "Conceptualization:
// (authors' initials, e.g. M.W.D.)"). Initials typed in brackets ("Methodology: (M.W.D.)") are
// filled in: only the starter's own "e.g." hint in brackets counts as unfilled
const UNFILLED = /^[A-Z][A-Za-z &–—-]+:\s*(\([^)]*\be\.g\.[^)]*\))?\s*$/;
export function sectionText(doc, sec, placeholders = new Set()) {
  const typed = [];
  let other = false;
  doc.nodesBetween(sec.pos + sec.node.nodeSize, sec.end, (n, pos) => {
    if (pos < sec.pos + sec.node.nodeSize) return true;
    if (n.type === N.credit_block) return false;
    if (n.isTextblock) { const t = n.textContent.trim(); if (t) typed.push(t); return false; }
    if (n.isAtom || n.isLeaf) { other = true; return false; }
    return true;
  });
  const placeholder = typed.every((t) => placeholders.has(t) || UNFILLED.test(t));
  return { typed, other, empty: !other && placeholder };
}

// What putting the block in would do: {how: "has" | "insert" | "typed" | "none", sec}
export function creditPlan(doc, placeholders = new Set()) {
  if (findCredit(doc).length) return { how: "has" };
  const sec = contributionsSection(doc);
  if (!sec) return { how: "none" };
  const st = sectionText(doc, sec, placeholders);
  return { how: st.empty ? "insert" : "typed", sec, typed: st.typed };
}

// The block in an empty section (its placeholders replaced): a transaction, or null
export function insertCreditTr(state, placeholders = new Set()) {
  const plan = creditPlan(state.doc, placeholders);
  if (plan.how !== "insert") return null;
  const { sec } = plan;
  return state.tr.replaceWith(sec.pos + sec.node.nodeSize, sec.end, N.credit_block.create()).setMeta(suggestChangesKey, { skip: true });
}

// ---------------------------------------------------------------------------------------------
// 2. In the app

export function creditInfo(app) {
  const j = app.info ? app.journal() : null;
  const forms = (j && j.statements) || {};
  return { meta: app.meta || {}, forms, journal: j ? j.name : "", wording: wordingOf(app.meta || {}, forms), journalWording: journalWording(forms),
    system: ((forms.credit || {}).system) || null };
}

// The contributions set to `next`, as one step of the history
export function commitCredit(app, next) {
  if (app.offNow?.("details")) { creditBlocks.refresh(); return; }
  const now = JSON.stringify(contributionsOf(app.meta));
  if (app.view.state.doc.attrs.credit !== now) {
    app.view.dispatch(app.view.state.tr.setDocAttribute("credit", now).setMeta("addToHistory", false).setMeta("noDirty", true)
      .setMeta(suggestChangesKey, { skip: true }));
  }
  const tr = app.view.state.tr.setDocAttribute("credit", JSON.stringify(next)).setMeta(suggestChangesKey, { skip: true });
  app.view.dispatch(closeHistory(tr));
}

// After every change: the ticks as the history now has them
export function syncCredit(app, state) {
  const c = state.doc.attrs.credit;
  if (!c || c === app.creditSeen) return;
  app.creditSeen = c;
  if (c === JSON.stringify(contributionsOf(app.meta))) return;
  let next = {};
  try { next = JSON.parse(c); } catch { return; }
  app.meta.statements = { ...(app.meta.statements || {}), contributions: next };
  creditBlocks.refresh();
  if (app.checkPane && app.checkPane.visible) app.checkPane.soon();
  app.scheduleRender(0);
}

// The block put in where the journal has it by default and the section is empty (on opening: out of
// the history, not a change to save). True when it went in
export function ensureCredit(app, how = "open") {
  const j = app.journal();
  if (!creditByDefault(j) || app.settings.role === "supplement") return false;
  const tr = insertCreditTr(app.view.state, new Set(app.info.placeholders || []));
  if (!tr) return false;
  if (how === "open") tr.setMeta("addToHistory", false).setMeta("noDirty", true);
  app.view.dispatch(tr);
  return true;
}

// Insert ▸ CRediT Roles: in the Author contributions section (the cursor's place in it, else its
// start; a section added with the journal's name for it when there's none). Says what it did
export function insertCredit(app) {
  const state = app.view.state;
  const have = findCredit(state.doc);
  if (have.length) {
    app.view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, have[0].pos)).scrollIntoView());
    app.flash("The document has its CRediT block already: it’s selected");
    return false;
  }
  const spec = app.journal().thesis ? null : app.journal().structure;
  const sec = contributionsSection(state.doc);
  let tr = state.tr;
  if (sec) {
    const plan = creditPlan(state.doc, new Set(app.info.placeholders || []));
    const head = state.selection.$from.pos;
    // (where the cursor is, between paragraphs of the section; else at its start, before what's typed)
    let at = sec.pos + sec.node.nodeSize;
    if (head > sec.pos + sec.node.nodeSize && head < sec.end) {
      const $p = state.doc.resolve(head);
      at = $p.depth ? $p.before(1) : head;
      if ($p.depth && $p.parent.isTextblock && $p.parentOffset > 0) at = $p.after(1);
    }
    if (plan.how === "insert") tr.replaceWith(sec.pos + sec.node.nodeSize, sec.end, N.credit_block.create());
    else tr.insert(at, N.credit_block.create());
  } else {
    // (no section yet: one added where the journal has it, else before the references)
    const use = useOf(spec, "author_contributions");
    const name = use && use !== "unused" ? use.name : "Author contributions";
    const secs = sectionsOf(state.doc);
    let at = null;
    if (use && use !== "unused") {
      for (const s of secs) {
        const u = useOf(spec, s.kind);
        if (u && u !== "unused" && u.rank < use.rank) at = s.end;
        if (u && u !== "unused" && u.rank > use.rank && at === null) { at = s.pos; break; }
      }
    }
    if (at === null) { const refs = secs.find((s) => s.kind === "references"); at = refs ? refs.pos : (secs.length ? secs[secs.length - 1].end : state.doc.content.size); }
    const level = secs.length ? secs[0].level : 1;
    tr.insert(at, [N.heading.create({ level }, schema.text(name)), N.credit_block.create()]);
  }
  tr = tr.scrollIntoView();
  app.view.dispatch(tr);
  app.flash("CRediT roles in the Author contributions: tick each author’s roles there", 6000);
  return true;
}

// Make Text: the block replaced by its statement as ordinary text to edit (the ticks stay with the
// document's information, for the Statements dialog or a block put back)
export function creditToText(app, pos) {
  const state = app.view.state;
  const node = state.doc.nodeAt(pos);
  if (!node || node.type !== N.credit_block) return false;
  const info = creditInfo(app);
  const paras = creditParagraphs(info.meta, info.wording);
  const nodes = (paras.length ? paras : [""]).map((t) => N.paragraph.create(null, t ? schema.text(t) : null));
  app.view.dispatch(state.tr.replaceWith(pos, pos + node.nodeSize, nodes).scrollIntoView());
  app.flash("The CRediT block is now ordinary text (⌘Z puts the block back)", 6000);
  return true;
}

// Roles typed in the section ("Conceptualization: M.W.D., A.B." lines) that read cleanly as ticks:
// {byId} or null (Check's "Make a CRediT Block from Them": the lines replaced by the block, ⌘Z undoes)
export function typedCredit(doc, meta) {
  const sec = contributionsSection(doc);
  if (!sec || findCredit(doc).length) return null;
  const st = sectionText(doc, sec);
  if (!st.typed.length || st.other) return null;
  return typedRoles(st.typed, meta.authors);
}

export function creditFromTyped(app) {
  const got = typedCredit(app.view.state.doc, app.meta);
  if (!got) return false;
  const sec = contributionsSection(app.view.state.doc);
  const next = { ...withRoles(app.meta, got.byId), mode: "credit" };
  // (the ticks first, then the lines replaced: two steps, ⌘Z twice puts all back)
  commitCredit(app, next);
  const s2 = contributionsSection(app.view.state.doc) || sec;
  app.view.dispatch(app.view.state.tr.replaceWith(s2.pos + s2.node.nodeSize, s2.end, N.credit_block.create()).scrollIntoView());
  app.flash("The typed roles are now ticks in a CRediT block (⌘Z puts the typed lines back)", 7000);
  return true;
}

// ---------------------------------------------------------------------------------------------
// 3. The node view

export const creditBlocks = {
  views: new Set(),
  refresh() { for (const v of this.views) v.render(); },
};

// The grid's HTML (browser-free, for the tests): the roles down the side, the authors across the top
export function creditHTML(info) {
  const authors = Array.isArray(info.meta.authors) ? info.meta.authors : [];
  const w = info.wording, jw = info.journalWording;
  const own = contributionsOf(info.meta).wording || {};
  const opt = (val, label, cur) => `<option value="${val}" ${cur === val ? "selected" : ""}>${esc(label)}</option>`;
  const ruleName = info.journal ? `${info.journal}’s` : "The default";
  const switches = `<span class="cr-switch" title="How the statement is worded. Left as the journal asks, it follows the journal you switch to">
    <select class="cr-by" aria-label="Worded by author or by role">${opt("", `By ${jw.by === "role" ? "role" : "author"} (${info.journal ? "as the journal asks" : "default"})`, own.by || "")}${opt("author", "By author", own.by)}${opt("role", "By role", own.by)}</select>
    <select class="cr-names" aria-label="Initials or full names">${opt("", `${jw.names === "full" ? "Full names" : "Initials"} (${info.journal ? "as the journal asks" : "default"})`, own.names || "")}${opt("initials", "Initials", own.names)}${opt("full", "Full names", own.names)}</select></span>`;
  const tools = `<span class="cr-tools">${switches}
    <button type="button" class="cr-text" data-tip-name="Make Text" data-tip-desc="Replace the block with its statement as ordinary text to edit. The ticks stay with the document’s information (Layout ▸ Statements); ⌘Z puts the block back">Make Text</button>
    ${copyButtonHTML("The CRediT statement as text to paste elsewhere, worded as the block prints it")}</span>`;
  const head = `<div class="cr-head"><span class="cr-title">CRediT roles</span>${tools}</div>`;
  if (!authors.length) return `${head}<p class="cr-empty">Add the authors in Document Info to tick their roles: <a class="cr-info" data-author="-1">Document Info…</a></p>`;
  const labels = distinctInitials(authors);
  const roles = rolesOf(info.meta);
  const grid = `<div class="cr-grid-wrap"><table class="cr-grid"><thead><tr><th></th>${authors.map((a, i) =>
    `<th class="cr-author" data-author="${i}" title="${esc(fullName(a))}: click to open Document Info">${esc(labels[i] || "?")}</th>`).join("")}</tr></thead><tbody>
    ${CREDIT.map(([id, name]) => `<tr><td class="cr-role">${esc(name)}</td>${authors.map((a, i) =>
      `<td><input type="checkbox" data-role="${id}" data-key="${esc(authorKey(a, i))}" ${roles[i].includes(id) ? "checked" : ""} aria-label="${esc(name)}: ${esc(fullName(a))}"></td>`).join("")}</tr>`).join("")}
    </tbody></table></div>`;
  const paras = creditParagraphs(info.meta, w);
  const said = info.system === "other" ? `<p class="cr-note">${esc(info.journal)} asks for its own contribution categories, not CRediT: the statement prints as it is here.</p>` : "";
  const printed = paras.length ? paras.map((p) => `<p class="cr-printed">${esc(p)}</p>`).join("")
    : '<p class="cr-printed cr-none">Nothing ticked yet: nothing is printed here.</p>';
  return `${head}${grid}<div class="cr-out" title="As printed (${esc(wordingName(w))}${!own.by && !own.names ? `, ${esc(ruleName)} rule` : ""})">${printed}</div>${said}`;
}

export class CreditBlockView {
  constructor(node, view, getPos, ctx) {
    this.node = node; this.view = view; this.getPos = getPos; this.ctx = ctx;
    this.dom = document.createElement("div");
    this.dom.className = "prose-credit-block";
    this.dom.contentEditable = "false";
    this.dom.addEventListener("mousedown", (e) => {
      // (the switch's menus and the boxes work as themselves; elsewhere the block is selected)
      if (e.target.closest("select, input")) return;
      e.preventDefault();
      if (!e.target.closest("button, a, th")) this.select();
    });
    this.dom.addEventListener("change", (e) => {
      const box = e.target.closest("input[data-role]");
      const info = this.ctx.creditInfo();
      if (box) { this.ctx.setCredit(toggled(info.meta, box.dataset.key, box.dataset.role, box.checked)); return; }
      const sel = e.target.closest("select");
      if (!sel) return;
      const c = withRoles(info.meta);
      const wording = { ...(c.wording || {}) };
      const field = sel.classList.contains("cr-by") ? "by" : "names";
      if (sel.value) wording[field] = sel.value; else delete wording[field];
      const next = { ...c };
      if (Object.keys(wording).length) next.wording = wording; else delete next.wording;
      this.ctx.setCredit(next);
    });
    this.dom.addEventListener("click", (e) => {
      const copy = e.target.closest(".block-copy");
      if (copy) {
        e.preventDefault();
        const info = this.ctx.creditInfo();
        openCopyMenu(copy, [{ key: "statement", label: "CRediT Statement", desc: `The statement as printed (${wordingName(info.wording)})` },
          { key: "author", label: "By Author", desc: "Each author with their roles, by initials" },
          { key: "role", label: "By Role", desc: "Each role with its authors, by initials" }],
        (k) => creditCopy(info.meta, k === "statement" ? info.wording : { by: k, names: info.wording.names }), { flash: this.ctx.flash });
        return;
      }
      if (e.target.closest(".cr-text")) { e.preventDefault(); const pos = this.getPos(); if (typeof pos === "number") this.ctx.creditToText(pos); return; }
      const who = e.target.closest("[data-author]");
      if (who) { e.preventDefault(); const i = Number(who.dataset.author); this.ctx.openAuthorInfo(i >= 0 ? { author: i, field: "given" } : {}); }
    });
    creditBlocks.views.add(this);
    this.render();
  }

  select() {
    const pos = this.getPos();
    if (typeof pos !== "number") return;
    const { state } = this.view;
    this.view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)));
  }

  render() {
    const info = this.ctx.creditInfo();
    const html = creditHTML(info);
    if (html === this.last) return;
    // (a box with focus keeps it through the redraw)
    const focused = document.activeElement && this.dom.contains(document.activeElement) ? document.activeElement : null;
    const key = focused && focused.dataset ? `${focused.dataset.role || ""}|${focused.dataset.key || ""}|${focused.className}` : null;
    this.dom.innerHTML = html;
    this.last = html;
    if (key) {
      const again = [...this.dom.querySelectorAll("input, select")].find((el) => `${el.dataset.role || ""}|${el.dataset.key || ""}|${el.className}` === key);
      if (again) again.focus({ preventScroll: true });
    }
    if (this.ctx.layoutSoon) this.ctx.layoutSoon();
  }

  update(node) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.render();
    return true;
  }

  selectNode() { this.dom.classList.add("selected"); }
  deselectNode() { this.dom.classList.remove("selected"); }
  // (every event inside is the block's own: the boxes, menus and buttons)
  stopEvent(e) { return e.type !== "dragstart" && e.type !== "drop" && !(e.type === "keydown" && !e.target.closest("input, select, button")); }
  ignoreMutation() { return true; }
  destroy() { creditBlocks.views.delete(this); }
}
