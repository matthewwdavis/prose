// The citation picker: search archive's libraries (first), Zotero, Paperpile and .bib files (and the document's own reference
// list), choose one or more entries, and insert them as a citation.
//
// One click cites (Matthew, 22 Nov 2026: it sometimes took two). A click on a paper inserts it at
// once, with any papers already gathered; ⌘-click (or ⇧-click) gathers papers for one citation of
// several, without closing, and Insert (or Return) cites them. Return with none gathered cites the
// paper marked in the list (the first; ↑ and ↓ move the mark). The paper is taken when the mouse
// button goes down, so a list that changes under the pointer (the libraries' answer arriving, the
// search typed on) can't swallow the click; and the list keeps its size, so nothing moves while
// you aim.

import { call } from "./rpc.js";
import { openDialog, esc } from "./dialogs.js";
import { samePaper } from "./citesearch.js";
import { formPanel } from "./citeforms.js";
import { sourceLine } from "./archivelink.js";

// What a click on a row does: "insert" (a plain click: cite it, with any gathered) or "gather"
// (⌘ or ⇧ held: add it to the citation, or take it out, and keep choosing)
export function clickAction(e) {
  return e && (e.metaKey || e.ctrlKey || e.shiftKey) ? "gather" : "insert";
}

// opts (Edit Citation): form, the citation's {form, prefix, suffix}, shown to change (citeforms.js
// formPanel, with ctx: citeContext's); focus: "prefix" to start in its text before. The papers
// chosen then come back with .form, the form chosen
export function citationPicker(app, preselected = [], opts = {}) {
  const body = document.createElement("div");
  body.className = "cite-picker";
  body.innerHTML = `<input type="search" placeholder="Search by author, title, year, journal or DOI" autocomplete="off">
    <div class="cite-sources">Checking your reference managers…</div>
    <div class="cite-results"></div>
    <div class="cite-chosen"></div>
    <div class="cite-hint">Click a paper to cite it. ⌘-click to choose several for one citation, then Insert.</div>`;
  const input = body.querySelector("input");
  const results = body.querySelector(".cite-results");
  const chosenEl = body.querySelector(".cite-chosen");
  const chosen = new Map(preselected.map((it) => [it.key, it]));
  let latest = 0;
  let finish = null;      // (openDialog's: closes it with a value)
  let pressed = null;     // (the paper the mouse button went down on)
  let marked = 0;         // (the row Return cites when none are gathered)
  // (Edit Citation: how it reads, and its text before and after; a paper just chosen shows by its own details)
  const forms = opts.form ? formPanel(opts.form, { ...opts.ctx, refOf: (k) => opts.ctx.refOf(k) || (chosen.get(k) || {}).csl }, opts.focus) : null;
  if (forms) {
    body.insertBefore(forms.el, body.querySelector(".cite-hint"));
    body.classList.add("cite-editing");
    body.querySelector(".cite-hint").textContent = "Click a paper to add it and finish. ⌘-click to add or take out papers, then OK.";
  }

  const showChosen = () => {
    chosenEl.innerHTML = chosen.size
      ? `Citing: ${[...chosen.values()].map((c) => `<span class="chip" data-key="${esc(c.key)}">${esc(c.authors || c.key)} ${esc(c.year)} ✕</span>`).join(" ")}`
      : "";
    for (const chip of chosenEl.querySelectorAll(".chip")) chip.onclick = () => { chosen.delete(chip.dataset.key); showChosen(); paintChosen(); };
    if (forms) forms.setKeys([...chosen.keys()]);
  };
  const paintChosen = () => { for (const r of results.querySelectorAll(".cite-row")) r.classList.toggle("chosen", chosen.has(r.dataset.key)); };
  const rows = () => [...results.querySelectorAll(".cite-row")];
  const mark = (i) => {
    const all = rows();
    marked = Math.max(0, Math.min(i, all.length - 1));
    all.forEach((r, k) => r.classList.toggle("marked", k === marked));
    if (all[marked]) all[marked].scrollIntoView({ block: "nearest" });
  };

  // Cite: the gathered papers, with this one (a plain click, or Return)
  const insert = (it) => {
    if (it && !chosen.has(it.key)) chosen.set(it.key, it);
    if (finish) finish([...chosen.values()]);
  };
  const gather = (it, div) => {
    if (chosen.has(it.key)) chosen.delete(it.key); else chosen.set(it.key, it);
    div.classList.toggle("chosen", chosen.has(it.key));
    showChosen();
  };

  const row = (it, sub = false) => {
    const div = document.createElement("div");
    div.className = "cite-row" + (sub ? " cite-preprint" : "") + (chosen.has(it.key) ? " chosen" : "");
    div.dataset.key = it.key;
    div.__item = sub ? { ...it, exact: true } : it;   // (a preprint under its paper: cited as the preprint, as picked)
    // (archive's libraries: a preprint listed as its published paper says so; one whose paper archive
    // found says it's the paper that's cited: archivelink.py, _with_published)
    const pub = it.published ? `<div class="cite-note">Published since${it.published.journal ? ` in <i>${esc(it.published.journal)}</i>` : ""}${it.published.year ? ` (${esc(it.published.year)})` : ""}${it.published.linked ? "" : ": the published paper is cited"}</div>` : "";
    const was = !sub && it.inPlaceOf ? '<div class="cite-note">The published paper, listed in place of its preprint (below)</div>' : "";
    div.innerHTML = `<div class="cite-title">${sub ? '<span class="cite-badge">preprint</span> ' : ""}${esc(it.title || "(no title)")}</div>
      <div class="cite-meta">${esc(it.authors)}${it.year ? ` · ${esc(it.year)}` : ""}${sub && it.server ? ` · ${esc(it.server)}` : it.journal ? ` · <i>${esc(it.journal)}</i>` : ""} <span class="cite-src"${it.archive ? ' title="In your archive library"' : ""}>${it.archive ? "archive · " : ""}${esc(it.source)}</span></div>${was}${pub}`;
    div.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();   // (the search box keeps the typing cursor)
      if (clickAction(e) === "gather") { gather(it, div); return; }
      pressed = it;
      div.classList.add("pressed");
    });
    return div;
  };
  // (the paper is cited as the button comes up: wherever the pointer is then, and whatever the list
  // has become since it went down)
  const onUp = () => {
    const it = pressed;
    pressed = null;
    if (it) insert(it);
  };
  window.addEventListener("mouseup", onUp, true);

  const search = async () => {
    const q = input.value.trim();
    const mine = app.localReferences(q);
    const n = ++latest;
    const head = (text) => Object.assign(document.createElement("div"), { className: "cite-head", textContent: text });
    // (the whole list replaced at once: never empty in between)
    const first = [];
    if (mine.length) first.push(head("In this document"), ...mine.map(row));
    const waiting = q ? Object.assign(document.createElement("div"), { className: "cite-wait", textContent: "Searching your libraries…" }) : null;
    results.replaceChildren(...first, ...(waiting ? [waiting] : []));
    mark(0);
    if (!q) return;
    let found = [];
    try { found = await call("citations_search", q); } catch (e) { found = []; }
    if (n !== latest) return;
    const known = new Set(mine.map((m) => m.key));
    const inDoc = app.references || [];
    const fresh = found.filter((f) => !known.has(f.key) && !inDoc.some((r) => r.id === f.key || samePaper(r, f.csl || {})));
    // (added below what's shown: nothing above moves)
    const more = [];
    if (fresh.length) more.push(head("Your libraries"), ...fresh.flatMap((f) => [row(f), ...(f.preprints || []).map((p) => row(p, true))]));
    else if (!mine.length) more.push(Object.assign(document.createElement("div"), { className: "cite-empty", textContent: "Nothing found. Check the sources above, or try fewer words." }));
    if (waiting) waiting.replaceWith(...more); else results.append(...more);
    mark(marked);
  };

  let timer = null;
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(search, 200); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); mark(marked + (e.key === "ArrowDown" ? 1 : -1)); }
  });

  call("citations_status").then((s) => {
    const z = s.zotero === "connected" ? "Zotero: connected" : `Zotero: ${s.zotero}`;
    const el = body.querySelector(".cite-sources");
    const ar = sourceLine(s);   // (archive's libraries, searched first: archivelink.js)
    el.innerHTML = `${ar ? `${esc(ar)} · ` : ""}${esc(z)} · Paperpile: ${esc(s.paperpile)}${s.bib_files.length ? ` · ${s.bib_files.length} .bib file(s)` : ""} · <a href="#" class="cite-setup">Set up…</a>`;
    el.title = el.textContent.replace(/ · Set up…$/, "");
    body.querySelector(".cite-setup").onclick = (e) => { e.preventDefault(); app.citationSources(); };
  }).catch(() => {});
  showChosen();
  search();

  // Return: the gathered papers, else the marked one (search first if the typing hasn't been searched yet)
  const onReturn = async () => {
    if (chosen.size) return [...chosen.values()];
    if (timer) { clearTimeout(timer); timer = null; await search(); }
    const at = rows()[marked];
    return at && at.__item ? [at.__item] : [];
  };

  const done = openDialog({
    title: forms ? "Edit Citation" : "Insert Citation",
    body,
    width: 620,
    buttons: [{ label: "Cancel", value: null }, { label: forms ? "OK" : "Insert", value: () => (chosen.size ? [...chosen.values()] : rows()[marked] ? [rows()[marked].__item] : []), primary: true }],
    onOpen: (dlg, close) => {
      finish = close;
      input.focus();
      if (forms) forms.focus();
      // (Return in the search box: the gathered papers, else the marked one)
      dlg.addEventListener("keydown", async (e) => {
        if (e.key !== "Enter" || e.target !== input) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const items = await onReturn();
        if (items.length) close(items);
      }, true);
    },
  });
  return done.then((items) => {
    if (items && forms) items.form = forms.value();
    return items;
  }).finally(() => window.removeEventListener("mouseup", onUp, true));
}
