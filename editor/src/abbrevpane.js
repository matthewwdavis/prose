// The Abbreviations pane (References ▸ Abbreviations), beside the page as Check for Submission is:
// each abbreviation with its long form, how many times it's used and where it's spelled out in each
// part (the abstract, the main text, a chapter, a legend), each a link there, with Previous and Next
// to step through its uses; then definitions typed out in the text, each with Add; then abbreviations
// used with no definition, each with Define. "Edit List…" opens the list to change or take out (and
// to keep one for all your documents). It follows the text while it's open.
//
// Also the "Add as abbreviation?" offer that typing a definition brings up (offerTyped): nothing is
// taken in until Add is clicked.

import { TextSelection } from "prosemirror-state";
import { abbreviationReport, typedDefinitions, undefinedAbbreviations, takeInTyped, partName } from "./abbrev.js";
import { computeNumbers, numberingStyle } from "./numbering.js";
import { objectLabel } from "./nodeviews.js";
import { openDialog } from "./dialogs.js";
import { TermsTab } from "./termspane.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export class AbbrevPane {
  constructor(app, el) {
    this.app = app;
    this.el = el;
    this.timer = null;
    // (two tabs: the abbreviations, and the defined terms, termspane.js)
    el.innerHTML = `<div class="ab-head labapp-pane-head"><div class="ab-title ab-tabs" role="tablist"><button class="ab-tab on" data-tab="abbrev" role="tab">Abbreviations</button><button class="ab-tab" data-tab="terms" role="tab">Defined Terms</button></div>
        <button class="ab-edit" title="Add, change or take out abbreviations; keep one for all your documents">Edit List…</button>
        <button class="ab-close" title="Close">✕</button></div>
      <div class="ab-page" data-tab="abbrev"><p class="ab-note">Type the short form. Where it's first used, the page prints it spelled out, “long form (SNP)”, shown with a faint tint; one used too few times prints as its long form alone.</p>
      <div class="ab-body"></div></div><div class="ab-page tm-page" data-tab="terms" hidden></div>`;
    this.body = el.querySelector(".ab-body");
    this.tab = "abbrev";
    this.terms = new TermsTab(app, el.querySelector(".tm-page"));
    el.querySelectorAll(".ab-tab").forEach((b) => { b.onclick = () => this.show(b.dataset.tab); });
    el.querySelector(".ab-close").onclick = () => this.close();
    el.querySelector(".ab-edit").onclick = async () => { await this.app.abbreviationsDialog(); this.refresh(); };
    el.addEventListener("click", (e) => this.clicked(e));
  }

  get visible() { return document.body.classList.contains("show-abbrev"); }

  // (tab: "abbrev" or "terms"; the other tab's command, with the pane open, switches to it)
  toggle(tab = "abbrev") { if (this.visible && this.tab === tab) this.close(); else this.open(tab); }

  show(tab) {
    this.tab = tab === "terms" ? "terms" : "abbrev";
    this.el.querySelectorAll(".ab-tab").forEach((b) => b.classList.toggle("on", b.dataset.tab === this.tab));
    this.el.querySelectorAll(".ab-page").forEach((p) => { p.hidden = p.dataset.tab !== this.tab; });
    this.el.querySelector(".ab-edit").hidden = this.tab !== "abbrev";
    if (this.visible) this.refresh();
    this.app.refreshUI?.();
  }

  open(tab = null) {
    if (tab) this.show(tab);
    // (one pane beside the page at a time)
    for (const p of [this.app.thesaurus, this.app.checkPane, this.app.refPane, this.app.grammarPane]) if (p && p.visible) p.close();
    document.body.classList.add("show-abbrev");
    this.refresh();
    this.app.layoutSoon?.();
    this.app.refreshUI?.();
  }

  close() {
    document.body.classList.remove("show-abbrev");
    this.app.layoutSoon?.();
    this.app.refreshUI?.();
    this.app.view.focus();
  }

  // (as the document changes: once it settles)
  soon() {
    if (!this.visible) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(), 400);
  }

  // Where a part is, in words: "the main text", "the abstract", "chapter 2", "Fig. 3's legend"
  partLabel(part, nums) {
    if (!part.startsWith("legend:")) return partName(part);
    const node = this.app.view.state.doc.nodeAt(Number(part.slice(7)));
    if (!node) return "a legend";
    const kind = node.type.name === "table_figure" ? "tbl" : node.type.name === "data_file" ? "data" : "fig";
    const label = objectLabel(node.attrs.id, nums, kind).replace(/ [|.] $/, "").trim();
    return label ? `${label}’s ${kind === "tbl" ? "table" : "legend"}` : "a legend";
  }

  report() {
    const app = this.app, doc = app.view.state.doc;
    const defs = app.abbrevDefs();
    return {
      rows: abbreviationReport(doc, defs, app.journal().abbreviations || {}, !!numberingStyle.byChapter),
      typed: typedDefinitions(doc, (short) => (defs.get(short) || {}).long || null),
      missing: undefinedAbbreviations(doc, defs),
      min: (app.journal().abbreviations || {}).min || 2,
    };
  }

  refresh() {
    if (!this.visible) return null;
    if (this.tab === "terms") this.terms.refresh();
    const r = this.report();
    this.last = r;
    const nums = computeNumbers(this.app.view.state.doc);
    const html = [];
    if (!r.rows.length && !r.typed.length && !r.missing.length) {
      html.push('<p class="ab-empty">No abbreviations yet. Type one out once, “single-nucleotide polymorphism (SNP)”, and click Add when prose asks; or use Edit List….</p>');
    }
    if (r.rows.length) {
      html.push('<section><h3>In this document</h3>');
      for (const row of r.rows) {
        const d = row.def, n = row.uses.length;
        const where = row.parts.map((p, i) => {
          const what = p.kind === "long" ? "long form" : p.kind === "typed" ? "typed out" : "spelled out";
          return `<button class="ab-link" data-from="${p.from}" data-to="${p.to}" title="Go to it">${esc(what)} in ${esc(this.partLabel(p.part, nums))}</button>${i < row.parts.length - 1 ? ", " : ""}`;
        }).join("");
        const status = !n ? "not used yet"
          : row.parts.every((p) => p.kind === "long") ? `${plural(n, "use")}: too few, so it prints as its long form`
            : plural(n, "use");
        html.push(`<div class="ab-row" data-short="${esc(d.short)}">
          <div class="ab-line"><b class="ab-short">${esc(d.short)}</b> <span class="ab-long">${esc(d.long)}</span>${d.personal ? ' <span class="ab-mine" title="One of your abbreviations for every document">all documents</span>' : ""}</div>
          <div class="ab-meta"><span class="ab-count">${esc(status)}</span>
            <span class="ab-nav"><button class="ab-prev" title="Previous use" ${n ? "" : "disabled"}>◀</button><button class="ab-next" title="Next use" ${n ? "" : "disabled"}>▶</button></span></div>
          ${where ? `<div class="ab-where">${where}</div>` : ""}</div>`);
      }
      html.push("</section>");
    }
    if (r.typed.length) {
      html.push(`<section><h3>Typed out in the text</h3><p class="ab-hint">Add one and it's spelled out wherever it's first used; the text there becomes the short form.</p>
        ${r.typed.length > 1 ? '<button class="ab-add-all primary">Add All</button>' : ""}`);
      for (const t of r.typed) {
        html.push(`<div class="ab-row ab-typed"><div class="ab-line"><b>${esc(t.short)}</b> <span class="ab-long">${esc(t.long)}</span></div>
          <div class="ab-meta"><button class="ab-link" data-from="${t.from}" data-to="${t.to}">Go To</button><button class="ab-add" data-short="${esc(t.short)}">Add</button></div></div>`);
      }
      html.push("</section>");
    }
    if (r.missing.length) {
      html.push('<section><h3>Used with no definition</h3>');
      for (const m of r.missing.slice(0, 40)) {
        html.push(`<div class="ab-row ab-missing"><div class="ab-line"><b>${esc(m.short)}</b> <span class="ab-count">${esc(plural(m.count, "use"))}</span></div>
          <div class="ab-meta"><button class="ab-link" data-from="${m.pos}" data-to="${m.pos + m.short.length}">Go To</button><button class="ab-define" data-short="${esc(m.short)}">Define…</button></div></div>`);
      }
      html.push("</section>");
    }
    const out = html.join("");
    if (out !== this.html) { this.body.innerHTML = out; this.html = out; }
    return r;
  }

  // A use selected and brought into view
  select(from, to) {
    const v = this.app.view;
    const max = v.state.doc.content.size;
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, Math.min(from, max), Math.min(to, max))).scrollIntoView());
    v.focus();
  }

  // Previous / Next use of one abbreviation, from where the cursor is (round again at the ends)
  step(short, dir) {
    const r = this.report();
    const row = r.rows.find((x) => x.def.short === short);
    if (!row || !row.uses.length) return null;
    const at = dir > 0 ? this.app.view.state.selection.to : this.app.view.state.selection.from;
    const list = row.uses;
    const u = dir > 0 ? (list.find((x) => x.from >= at) || list[0]) : ([...list].reverse().find((x) => x.to <= at) || list[list.length - 1]);
    this.select(u.from, u.to);
    return u;
  }

  async clicked(e) {
    const b = e.target.closest("button");
    if (!b || !this.el.contains(b)) return;
    const row = b.closest(".ab-row");
    if (b.classList.contains("ab-link")) this.select(Number(b.dataset.from), Number(b.dataset.to));
    else if (b.classList.contains("ab-prev") || b.classList.contains("ab-next")) this.step(row.dataset.short, b.classList.contains("ab-next") ? 1 : -1);
    else if (b.classList.contains("ab-add")) { this.app.addTypedAbbreviation(this.report().typed.find((t) => t.short === b.dataset.short)); this.refresh(); }
    else if (b.classList.contains("ab-add-all")) { this.app.takeInAbbreviations(); this.refresh(); }
    else if (b.classList.contains("ab-define")) { await this.define(b.dataset.short); this.refresh(); }
  }

  // Define…: the long form for one used with no definition
  async define(short) {
    const body = document.createElement("div");
    body.innerHTML = `<label class="field">${esc(short)} stands for<input class="ab-define-long" placeholder="single-nucleotide polymorphism"></label>`;
    const input = body.querySelector("input");
    setTimeout(() => input.focus(), 50);
    const ok = await openDialog({ title: `Define ${short}`, body, width: 420, buttons: [{ label: "Cancel", value: false }, { label: "Add", value: true, primary: true }] });
    const long = input.value.trim();
    if (!ok || !long) return false;
    this.app.addAbbreviation({ short, long });
    this.app.redrawAbbreviations();
    return true;
  }
}

// "Add as abbreviation?": a small offer under a definition just typed. Add takes it in (the text
// becomes the short form, Backspace straight after puts it back); No, Escape, or typing on past it
// for a while leaves the text as typed.
export function offerTyped(app, def) {
  closeOffer(app);
  const v = app.view;
  let at;
  try { at = v.coordsAtPos(def.to); } catch { return null; }
  const el = document.createElement("div");
  el.className = "abbr-offer";
  el.setAttribute("role", "dialog");
  el.innerHTML = `<span>Add <b>${esc(def.short)}</b> as an abbreviation${def.known ? "" : ` for “${esc(def.long)}”`}? prose then spells it out wherever it's first used.</span>
    <button class="primary ao-add">Add</button><button class="ao-no">No</button>`;
  el.style.left = `${Math.max(8, Math.min(window.innerWidth - 380, at.left - 40))}px`;
  el.style.top = `${at.bottom + 6}px`;
  document.body.appendChild(el);
  const offer = { el, def, timer: setTimeout(() => closeOffer(app), 15000) };
  app.abbrevOffer = offer;
  el.querySelector(".ao-add").onmousedown = (e) => e.preventDefault();   // (the cursor stays in the text)
  el.querySelector(".ao-add").onclick = () => { const now = offer.def; closeOffer(app); app.addTypedAbbreviation(now); };
  el.querySelector(".ao-no").onclick = () => { closeOffer(app); v.focus(); };
  offer.key = (e) => { if (e.key === "Escape") closeOffer(app); };
  window.addEventListener("keydown", offer.key, true);
  return offer;
}

export function closeOffer(app) {
  const o = app.abbrevOffer;
  if (!o) return;
  clearTimeout(o.timer);
  window.removeEventListener("keydown", o.key, true);
  o.el.remove();
  app.abbrevOffer = null;
}

// After a change: the offer's definition where it now is, or the offer gone if it's no longer as typed
export function offerFollows(app, tr) {
  const o = app.abbrevOffer;
  if (!o) return;
  const from = tr.mapping.mapResult(o.def.from, 1), to = tr.mapping.mapResult(o.def.to, -1);
  if (from.deleted || to.deleted) { closeOffer(app); return; }
  o.def = { ...o.def, from: from.pos, to: to.pos };
  const doc = tr.doc;
  const t = o.def.to <= doc.content.size && o.def.from < o.def.to ? doc.textBetween(o.def.from, o.def.to) : "";
  if (!t.endsWith(`(${o.def.short}${o.def.plural ? "s" : ""})`)) closeOffer(app);
}

export { takeInTyped };
