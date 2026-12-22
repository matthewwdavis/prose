// What saves retyping between submissions (the app's methods of the same names call these):
//
//   statementsDialog   Layout ▸ Statements: contributions, funding, competing interests, data, code,
//                      ethics, AI use and acknowledgements, entered once (statements.js)
//   submissionForm     Review ▸ Submission Form: what the journal's submission system asks to have
//                      typed in again, each with a Copy button (formfields.js)
//   compareJournals    Review ▸ Compare Journals: the manuscript against several journals at once,
//                      the least work first (journalfit.js)
//   moveItems          Review ▸ Main Text or Supplement: figures and tables moved between the main
//                      text and the supplement in one go, for a journal with a different limit
//   figureFit          Review ▸ Figure Sizes: each figure against the journal's widths and depth,
//                      and its mosaic document opened to make it again

import { openDialog, message, esc } from "./dialogs.js";
import { awayJournals, getJournals, NOT_HERE } from "./journalsearch.js";
import { call } from "./rpc.js";
import { schema } from "./schema.js";
import { CREDIT, STATEMENTS, initials, fullName, statementText, planStatements, writeStatements } from "./statements.js";
import { rolesOf, withRoles, distinctInitials, authorKey } from "./credit.js";
import { creditBlocks, commitCredit } from "./creditblock.js";
import { formFields } from "./formfields.js";
import { compareJournals as fitAll, figureSizes } from "./journalfit.js";
import { sectionsOf } from "./structure.js";
import { countParts } from "./wordcount.js";
import { computeNumbers, labelStyle, itemLabel } from "./numbering.js";
import { supplementOf, inSupplement, moveToSupplement, moveToMain } from "./supplement.js";
import { withoutLeftOut } from "./leaveout.js";

const N = schema.nodes;

// Text onto the clipboard: the browser's own way, else the old one (a web view that isn't a "secure" page)
export async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* (the old way below) */ }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
  (document.querySelector("dialog[open]") || document.body).appendChild(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { ok = false; }
  area.remove();
  return ok;
}

const formsOf = (app) => (app.journal().statements || {});

// ---------------------------------------------------------------------------------------------
// 1. Statements

// What's typed in the document's own statement sections, to start from (a manuscript written before
// the statements were kept with its information)
function typedStatements(doc) {
  const out = {};
  const secs = sectionsOf(doc);
  for (const [key, kind] of STATEMENTS) {
    const sec = secs.find((s) => s.kind === kind);
    if (!sec) continue;
    const paras = [];
    doc.nodesBetween(sec.pos + sec.node.nodeSize, sec.end, (n) => { if (n.isTextblock) { if (n.textContent.trim()) paras.push(n.textContent.trim()); return false; } return true; });
    if (paras.length) out[key] = paras.join("\n\n");
  }
  return out;
}

export async function statementsDialog(app) {
  const doc = app.view.state.doc;
  const authors = Array.isArray(app.meta.authors) ? app.meta.authors : [];
  const had = app.meta.statements || null;
  const placeholders = new Set(app.info.placeholders || []);
  const typed = had ? {} : Object.fromEntries(Object.entries(typedStatements(doc)).filter(([, t]) => !placeholders.has(t)));
  const s = had || {};
  const c = s.contributions || { mode: authors.length ? "credit" : "text", roles: {}, text: typed.contributions || "" };
  const f = s.funding || { grants: [], text: typed.funding || "" };
  const ci = s.competing || { none: false, text: typed.competing || "" };
  const text = (key) => (had ? s[key] : typed[key]) || "";
  const grantRow = (g = {}) => `<div class="st-grant"><input class="funder" placeholder="Funder (as it should read: the National Science Foundation)" value="${esc(g.funder || "")}">
    <input class="number" placeholder="Grant number" value="${esc(g.number || "")}"><input class="recipient" placeholder="To (initials)" value="${esc(g.recipient || "")}">
    <button type="button" data-do="less" title="Take this grant out">×</button></div>`;
  // (the ticks by author id, as the CRediT block keeps them: credit.js)
  const ticked = rolesOf(app.meta), labels = distinctInitials(authors);
  const grid = authors.length ? `<div class="st-grid-wrap"><table class="st-grid"><tr><th></th>${authors.map((a, i) => `<th title="${esc(fullName(a))}">${esc(labels[i] || initials(a))}</th>`).join("")}</tr>
    ${CREDIT.map(([id, name]) => `<tr><td>${esc(name)}</td>${authors.map((a, i) => `<td><input type="checkbox" data-role="${id}" data-author="${i}" data-key="${esc(authorKey(a, i))}" ${ticked[i].includes(id) ? "checked" : ""} aria-label="${esc(name)}: ${esc(fullName(authors[i]))}"></td>`).join("")}</tr>`).join("")}</table></div>`
    : `<p class="note">Add the authors in Document Information to tick their roles.</p>`;
  const area = (key, label, hint, rows = 3) => `<label class="st-area">${label}<textarea name="${key}" rows="${rows}" placeholder="${esc(hint)}">${esc(text(key))}</textarea></label>`;
  const body = document.createElement("div");
  body.className = "statements-form";
  body.innerHTML = `
    <p class="note">Entered once here, they go under each journal's own heading, in its place and in its form. A journal that takes one elsewhere (its submission form, say) leaves it out of the manuscript, and it stays here.${Object.keys(typed).length ? " What the document's own sections say is filled in below." : ""}</p>
    <fieldset><legend>Author contributions</legend>
      <label><input type="radio" name="mode" value="credit" ${c.mode === "credit" ? "checked" : ""}> CRediT roles, ticked for each author</label>
      <label><input type="radio" name="mode" value="text" ${c.mode !== "credit" ? "checked" : ""}> As typed below</label>
      ${grid}
      <label class="st-area">In words (used as typed, or added after the roles)<textarea name="contributions" rows="2" placeholder="M.D. designed the study…">${esc(c.text || "")}</textarea></label>
    </fieldset>
    <fieldset><legend>Funding</legend>
      <div class="st-grants">${(f.grants && f.grants.length ? f.grants : [{}]).map(grantRow).join("")}</div>
      <button type="button" data-do="more">Add a Grant</button>
      <label class="st-area">Anything else (as typed)<textarea name="funding" rows="2">${esc(f.text || "")}</textarea></label>
    </fieldset>
    <fieldset><legend>Competing interests</legend>
      <label><input type="checkbox" name="none" ${ci.none ? "checked" : ""}> None to declare</label>
      <label class="st-area">Or what there is to declare<textarea name="competing" rows="2">${esc(ci.text || "")}</textarea></label>
    </fieldset>
    <fieldset><legend>Availability, ethics and AI</legend>
      ${area("data", "Data availability", "Where the data are: repository and accession")}
      ${area("code", "Code availability", "Where the code is: repository, version, DOI")}
      ${area("ethics", "Ethics", "Approvals and permits, if any", 2)}
      ${area("ai", "Use of generative AI", "What was used and for what, or that none was", 2)}
      ${area("acknowledgements", "Acknowledgements", "Who to thank", 2)}
    </fieldset>`;
  // (Tab completion and spelling in the statements' boxes, as in the text: completion.js, boxspell.js)
  for (const ta of body.querySelectorAll("textarea")) { app.completion?.box(ta); app.grammar?.box(ta); }
  body.addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-do]");
    if (!b) return;
    const grants = body.querySelector(".st-grants");
    if (b.dataset.do === "more") { grants.insertAdjacentHTML("beforeend", grantRow()); grants.lastElementChild.querySelector("input").focus(); }
    else if (grants.children.length > 1) b.closest(".st-grant").remove();
    else b.closest(".st-grant").querySelectorAll("input").forEach((i) => { i.value = ""; });
  });
  const read = () => {
    const val = (name) => body.querySelector(`[name=${name}]`).value.trim();
    const byId = {};
    for (const box of body.querySelectorAll("input[data-role]:checked")) (byId[box.dataset.key] ||= []).push(box.dataset.role);
    // (written both ways, by author id and by place, the block's wording switch kept: credit.js withRoles)
    const ticks = withRoles(app.meta, byId);
    const out = {
      contributions: { ...ticks, mode: body.querySelector("[name=mode]:checked").value, text: val("contributions") },
      funding: { grants: [...body.querySelectorAll(".st-grant")].map((r) => ({ funder: r.querySelector(".funder").value.trim(),
        number: r.querySelector(".number").value.trim(), recipient: r.querySelector(".recipient").value.trim() })).filter((g) => g.funder), text: val("funding") },
      competing: { none: body.querySelector("[name=none]").checked, text: val("competing") },
    };
    for (const key of ["data", "code", "ethics", "ai", "acknowledgements"]) if (val(key)) out[key] = val(key);
    return out;
  };
  const choice = await openDialog({ title: "Statements", body, width: 700,
    buttons: [{ label: "Cancel", value: null }, { label: "Save", value: () => ({ write: false, data: read() }) },
      { label: "Save and Put in the Document", value: () => ({ write: true, data: read() }), primary: true }] });
  if (!choice) return false;
  // (the contributions as a step of the editor's history, as the CRediT block's ticks are: an undo of
  // an earlier tick can't put back the ticks from before the dialog over what it saved)
  if (JSON.stringify(choice.data.contributions) !== JSON.stringify((app.meta.statements || {}).contributions || {})) commitCredit(app, choice.data.contributions);
  app.meta.statements = choice.data;
  creditBlocks.refresh();   // (the CRediT block shows the ticks as they are now: creditblock.js)
  app.scheduleRender(0);
  app.markDirty();
  if (choice.write) writeStatementsNow(app);
  else app.flash("Statements saved with the document's information");
  if (app.checkPane && app.checkPane.visible) app.checkPane.soon();
  return true;
}

// The statements written under the journal's headings (one ⌘Z puts the text back)
export function writeStatementsNow(app, quiet = false) {
  const spec = app.journal().thesis ? null : app.journal().structure;
  const plan = planStatements(app.view.state.doc, app.meta, spec, formsOf(app));
  const tr = writeStatements(app.view.state, app.meta, spec, formsOf(app));
  if (tr) app.view.dispatch(tr.scrollIntoView());
  const done = plan.filter((p) => ["replace", "add", "append"].includes(p.how)).map((p) => p.name);
  const left = plan.filter((p) => p.how === "left out").map((p) => p.name);
  if (!quiet) {
    app.flash(done.length ? `Statements in the document: ${done.join(", ")}${left.length ? `. ${app.journal().name} has no place for ${left.join(", ")}: kept with the document's information` : ""} (⌘Z puts the text back)`
      : (left.length ? `${app.journal().name} has no place in the manuscript for ${left.join(", ")}: kept with the document's information` : "The statements in the document are as entered"), 6000);
  }
  return done;
}

// ---------------------------------------------------------------------------------------------
// 2. The submission form

export async function submissionForm(app) {
  const doc = withoutLeftOut(app.view.state.doc).doc;   // (what's left out isn't submitted: leaveout.js)
  const j = app.journal();
  const counts = countParts(doc, app.meta, app.countRules(j.word_limits), app.countHow());
  const nums = computeNumbers(doc);
  const groups = formFields({ doc, meta: app.meta, counts, forms: formsOf(app), equal: j.equal, supplementItems: nums.sfig.size + nums.stbl.size + (nums.efig ? nums.efig.size : 0),
    reviewers: app.settings.reviewers || app.letterReviewersForForm || null });
  const body = document.createElement("div");
  body.className = "submit-form";
  const fields = groups.flatMap((g) => g.fields);
  let k = 0;
  body.innerHTML = `<p class="note">What ${esc(j.name)}'s submission system asks you to type in again, from the document. Copy puts a field on the clipboard, ready to paste.</p>
    ${groups.map((g) => `<h3>${esc(g.group)}</h3>${g.fields.map((f) => {
      const i = k++;
      return `<div class="sf-row"><span class="sf-label">${esc(f.label)}${f.note ? ` <span class="note">(${esc(f.note)})</span>` : ""}</span><span class="sf-text" title="${esc(f.text)}">${esc(f.text.length > 160 ? `${f.text.slice(0, 157)}…` : f.text)}</span><button type="button" data-i="${i}">Copy</button></div>`;
    }).join("")}`).join("")}
    ${fields.length ? "" : `<p>There's nothing to copy yet: the document has no title, authors or text.</p>`}
    <p class="note">Missing something? Authors, emails, ORCID iDs and keywords are in Document Information; the statements are in Layout ▸ Statements.</p>`;
  body.addEventListener("click", async (ev) => {
    const b = ev.target.closest("button[data-i]");
    if (!b) return;
    const ok = await copyText(fields[Number(b.dataset.i)].text);
    for (const other of body.querySelectorAll("button[data-i]")) other.textContent = "Copy";
    b.textContent = ok ? "Copied" : "Couldn't copy";
  });
  await openDialog({ title: "Submission form", body, width: 680, buttons: [{ label: "Done", value: true, primary: true }] });
  return true;
}

// ---------------------------------------------------------------------------------------------
// 3. Journals side by side

export async function compareJournalsDialog(app) {
  const missing = new Map(awayJournals(app).map((j) => [j.key, j]));
  const all = app.journalOptions({ away: true }).map((o) => missing.get(o.value) || app.info.journals[o.value]).filter((j) => !j.thesis && !j.letter && j.key !== "general" && j.key !== "cover_letter");
  const current = app.settings.journal;
  const before = new Set([current, ...((app.prefs.compare_journals || []).filter((k) => app.info.journals[k]))]);
  const pick = document.createElement("div");
  pick.className = "journal-picker";
  pick.innerHTML = `<p>Which journals? prose checks the manuscript as it is against each one.</p><div class="journal-list">${all.map((j) =>
    `<label class="journal-row"><input type="checkbox" value="${esc(j.key)}" ${before.has(j.key) ? "checked" : ""}> <span>${esc(j.name)}${missing.has(j.key) ? ` <span class="note journal-away">${NOT_HERE}</span>` : ""}</span><span class="note">${esc(j.publisher || "")}</span></label>`).join("")}</div>`;
  let keys = await openDialog({ title: "Compare journals", body: pick, width: 520,
    buttons: [{ label: "Cancel", value: null }, { label: "Compare", value: (dlg) => [...dlg.querySelectorAll("input:checked")].map((i) => i.value), primary: true }],
    validate: (v) => (v && v.length < 2 ? "Choose at least two journals." : null) });
  if (!keys) return null;
  const wanted = keys.filter((k) => missing.has(k));
  if (wanted.length) {   // (fetched together; compared without any that couldn't be)
    const got = await getJournals(app, wanted);
    if (!got) return null;
    keys = keys.map((k) => (missing.has(k) ? (got.used.find((u) => u.ident === k) || {}).key : k)).filter((k) => app.info.journals[k]);
    if (keys.length < 2) return null;
  }
  call("prefs_set", { compare_journals: keys.filter((k) => k !== current) }).then((p) => { app.prefs = p; }).catch(() => {});
  const doc = withoutLeftOut(app.view.state.doc).doc;   // (what's left out doesn't count: leaveout.js)
  const fits = fitAll(keys.map((k) => app.info.journals[k]), doc, app.meta, {}, current, app.countHow());
  const n = (x) => Number(x).toLocaleString("en-US");
  const cell = (list) => (list.length ? `<ul>${list.map((t) => `<li>${t}</li>`).join("")}</ul>` : `<span class="note">—</span>`);
  const rows = fits.map((f) => {
    const limits = f.over.map((o) => `${esc(o.label)}: ${n(o.count)} of ${n(o.limit)}${o.from === "unconfirmed" ? " (limit not confirmed)" : ""}`);
    if (f.longLegends) limits.push(`${f.longLegends} figure legend${f.longLegends === 1 ? "" : "s"} too long`);
    const sections = [...f.missing.map((m) => `Write: ${esc(m)}`)];
    if (f.renamed || f.reordered) sections.push(`${[f.renamed ? `${f.renamed} renamed` : "", f.reordered ? "reordered" : ""].filter(Boolean).join(", ")} (one Apply)`);
    if (f.unused.length) sections.push(`Left out, kept in the document: ${esc(f.unused.join(", "))}`);
    const figures = [];
    if (f.wide) figures.push(`${f.wide} wider than its widest figure`);
    if (f.deep) figures.push(`${f.deep} deeper than its page`);
    return `<tr class="${f.key === current ? "cj-current" : ""}"><td><b>${esc(f.name)}</b>${f.key === current ? `<br><span class="note">the document's journal</span>` : ""}<br>
      <span class="note">${f.citations === "author-date" ? "author and year" : "numbered"} citations; ${f.paper === "letter" ? "US Letter" : "A4"}${f.latex ? "" : "; no LaTeX template"}</span></td>
      <td class="cj-work">${f.work ? f.work : "✓"}</td><td>${cell(limits)}</td><td>${cell(sections)}</td><td>${cell(figures)}</td>
      <td>${f.key === current ? "" : `<button type="button" data-key="${esc(f.key)}">Use This Journal</button>`}</td></tr>`;
  }).join("");
  const body = document.createElement("div");
  body.className = "compare-journals";
  body.innerHTML = `<table><tr><th>Journal</th><th title="Limits passed, sections to write, figures to make again; renaming and reordering count once">To do</th><th>Over its limits</th><th>Sections</th><th>Figures</th><th></th></tr>${rows}</table>
    <p class="note">The least to do first. Counted the way each journal counts (some leave the methods or the legends out of the main text). References, panel labels and figure names follow the journal by themselves and aren't counted.</p>`;
  let chosen = null;
  await openDialog({ title: "The manuscript against each journal", body, width: 900, buttons: [{ label: "Done", value: null, primary: true }],
    onOpen: (dlg, finish) => body.addEventListener("click", (ev) => { const b = ev.target.closest("button[data-key]"); if (b) { chosen = b.dataset.key; finish(null); } }) });
  if (chosen) await app.changeJournal(chosen);
  return fits;
}

// ---------------------------------------------------------------------------------------------
// 4. Main text or supplement

function itemsOf(doc) {
  const nums = computeNumbers(doc);
  const out = [];
  doc.descendants((n, pos) => {
    if (n.type !== N.figure && n.type !== N.table_figure) return true;
    const supp = inSupplement(doc, pos), fig = n.type === N.figure;
    const id = n.attrs.id;
    const number = fig ? (nums.fig.get(id) || nums.sfig.get(id) || (nums.efig && nums.efig.get(id))) : (nums.tbl.get(id) || nums.stbl.get(id) || (nums.etbl && nums.etbl.get(id)));
    let caption = "";
    n.descendants((c) => { if (!caption && (c.type === N.figcaption || c.type.name === "table_caption" || c.isTextblock)) caption = c.textContent.trim(); return !caption; });
    // (its label as numbered: a figure under a supplementary heading is a supplementary one, counted with those)
    const kind = nums.kindOf.get(id);
    out.push({ id, pos, supp, fig, number: number ?? "", label: itemLabel(id, nums) || `${fig ? "Figure" : "Table"} ${number ?? ""}`, numberedSupp: !!kind && kind !== "fig" && kind !== "tbl", caption });
    return false;
  });
  return out;
}

const findItem = (doc, id) => { let at = null; doc.descendants((n, pos) => { if (at === null && (n.type === N.figure || n.type === N.table_figure) && n.attrs.id === id) at = pos; return at === null; }); return at; };

export async function moveItems(app) {
  const doc = app.view.state.doc;
  const s = supplementOf(doc);
  if (s && s.linked) { await message("The supplement is a file of its own", "Its figures and tables are moved in that file: open it, and cut and paste between the two."); return false; }
  const items = itemsOf(doc);
  if (!items.length) { await message("Nothing to move", "The document has no figures or tables yet."); return false; }
  const j = app.journal();
  const lim = ((j.word_limits || {}).limits) || {};
  const main = items.filter((i) => !i.supp), supp = items.filter((i) => i.supp);
  const figs = main.filter((i) => i.fig && !i.numberedSupp).length, tbls = main.filter((i) => !i.fig && !i.numberedSupp).length;
  const limits = [lim.display_items ? `${lim.display_items} figures and tables together` : "", lim.figures ? `${lim.figures} figures` : "", lim.tables ? `${lim.tables} tables` : ""].filter(Boolean);
  const title = labelStyle.supp && labelStyle.supp.title ? labelStyle.supp.title : "Supplementary Information";
  const row = (i) => `<label class="journal-row"><input type="checkbox" value="${esc(i.id)}"> <span><b>${esc(i.label)}</b> ${esc(i.caption.slice(0, 90))}</span></label>`;
  const body = document.createElement("div");
  body.className = "move-items";
  body.innerHTML = `<p>${esc(j.name)} ${limits.length ? `takes up to ${esc(limits.join(", "))}` : "states no limit on figures and tables"}. The main text has ${figs} figure${figs === 1 ? "" : "s"} and ${tbls} table${tbls === 1 ? "" : "s"}.</p>
    <h3>In the main text: tick to move to the ${esc(title)}</h3><div class="journal-list">${main.map(row).join("") || `<p class="note">None.</p>`}</div>
    <h3>In the ${esc(title)}: tick to move into the main text</h3><div class="journal-list">${supp.map(row).join("") || `<p class="note">None.</p>`}</div>
    <p class="note">Everything is renumbered, and every reference to a moved item follows it. One ⌘Z for each item puts it back.</p>`;
  const ids = await openDialog({ title: "Main text or supplement", body, width: 620,
    buttons: [{ label: "Cancel", value: null }, { label: "Move", value: (dlg) => [...dlg.querySelectorAll("input:checked")].map((i) => i.value), primary: true }] });
  if (!ids || !ids.length) return false;
  let moved = 0;
  for (const id of ids) {
    const pos = findItem(app.view.state.doc, id);
    if (pos === null) continue;
    const move = inSupplement(app.view.state.doc, pos) ? moveToMain(pos) : moveToSupplement(pos);
    if (move(app.view.state, app.view.dispatch)) moved += 1;
  }
  app.flash(`Moved ${moved} item${moved === 1 ? "" : "s"}; renumbered (⌘Z puts each back)`);
  return moved;
}

// ---------------------------------------------------------------------------------------------
// 5. Figure sizes

// Each figure against the journal: [{id, number, width, height, fits: the width's name it fits within
// (or null), wide: bool, deep: bool, supp}]
export function figureVerdicts(doc, j) {
  const nums = computeNumbers(doc);
  const widths = Object.entries(j.figure_widths_mm || {}).sort((a, b) => a[1] - b[1]);
  const widest = j.figure_max_width_mm || (widths.length ? widths[widths.length - 1][1] : null);   // (bioRxiv: 180 mm)
  const where = new Map();
  doc.descendants((n, pos) => { if (n.type === N.figure) where.set(n.attrs.id, inSupplement(doc, pos)); return n.type !== N.figure; });
  return figureSizes(doc).map((f) => {
    const fit = widths.find(([, mm]) => f.width <= mm + 0.5);
    return { ...f, number: nums.fig.get(f.id) || nums.sfig.get(f.id) || (nums.efig && nums.efig.get(f.id)) || "", label: itemLabel(f.id, nums),
      supp: !!where.get(f.id) || ["sfig", "efig"].includes(nums.kindOf.get(f.id)),
      fits: fit ? fit[0] : null, fitsMm: fit ? fit[1] : null, wide: widest !== null && f.width > widest + 0.5,
      deep: !!j.figure_depth_mm && f.height > j.figure_depth_mm + 0.5 };
  });
}

export async function figureFit(app) {
  const doc = app.view.state.doc;
  const j = app.journal();
  const verdicts = figureVerdicts(doc, j);
  if (!verdicts.length) { await message("No figures", "The document has no figures yet."); return false; }
  const originals = new Map();
  doc.descendants((n) => { if (n.type === N.figure) originals.set(n.attrs.id, n.attrs.original || ""); return n.type !== N.figure; });
  let sources = [];
  try { sources = await call("figure_sources", verdicts.map((v) => originals.get(v.id) || null)); } catch { sources = []; }
  const widths = Object.entries(j.figure_widths_mm || {});
  const mm = (x) => `${Math.round(x * 10) / 10} mm`;
  const rows = verdicts.map((v, i) => {
    const bad = v.wide || v.deep;
    const says = [v.wide ? `wider than ${esc(j.name)}'s widest (${mm(j.figure_max_width_mm || Math.max(...widths.map(([, w]) => w)))})` : (v.fits ? `fits ${esc(v.fits)} (${mm(v.fitsMm)})`
      : j.figure_any_width ? `fits, printed at ${mm(Math.max(...widths.map(([, w]) => w)))} wide` : ""),
      v.deep ? `deeper than its page (${mm(j.figure_depth_mm)})` : ""].filter(Boolean).join("; ");
    return `<tr class="${bad ? "ff-bad" : ""}"><td><b>${v.label ? esc(v.label) : `${v.supp ? "Supplementary figure" : "Figure"} ${esc(String(v.number))}`}</b></td><td>${mm(v.width)} × ${mm(v.height)}</td>
      <td>${bad ? "✗ " : "✓ "}${says || "—"}</td>
      <td>${sources[i] ? `<button type="button" data-open="${i}">Open in mosaic</button>` : `<span class="note">${originals.get(v.id) ? "no mosaic document beside it" : "pasted or dropped in"}</span>`}
      <button type="button" data-go="${esc(v.id)}">Go To</button></td></tr>`;
  }).join("");
  const body = document.createElement("div");
  body.className = "figure-fit";
  // (a journal that takes any size within its page's text area, bioRxiv: its widths are presets)
  const sizes = j.figure_any_width && widths.length
    ? `of any size up to ${mm(j.figure_max_width_mm || Math.max(...widths.map(([, w]) => w)))} wide${j.figure_depth_mm ? ` and ${mm(j.figure_depth_mm)} deep` : ""}`
      + `${j.figure_fit_mm ? `, a bigger one than its page’s text area (${mm(j.figure_fit_mm[0])} × ${mm(j.figure_fit_mm[1])}) printed scaled to fit it` : ""}`
      + ` (${esc(widths.map(([name, w]) => `${name} ${mm(w)}`).join(", "))} are presets)`
    : `${widths.length ? esc(widths.map(([name, w]) => `${name} ${mm(w)}`).join(", ")) : "of no stated width"}${j.figure_depth_mm ? `, up to ${mm(j.figure_depth_mm)} deep` : ""}`;
  body.innerHTML = `<p>${esc(j.name)} takes figures ${sizes}.</p>
    <table><tr><th>Figure</th><th>Size</th><th>For ${esc(j.name)}</th><th></th></tr>${rows}</table>
    <p class="note">A figure made in mosaic opens there: Home ▸ Size ▸ Journal sets its page to ${esc(j.name)}'s width. Save and export it again and prose takes the new file.</p>`;
  let go = null;
  await openDialog({ title: "Figure sizes", body, width: 720, buttons: [{ label: "Done", value: null, primary: true }],
    onOpen: (dlg, finish) => body.addEventListener("click", async (ev) => {
      const open = ev.target.closest("button[data-open]"), to = ev.target.closest("button[data-go]");
      if (open) {
        const v = verdicts[Number(open.dataset.open)];
        try { await call("open_in_mosaic", originals.get(v.id)); open.textContent = "Opened"; } catch (e) { open.textContent = "Couldn't open"; open.title = e.message; }
      } else if (to) { go = to.dataset.go; finish(null); }
    }) });
  if (go) { const pos = findItem(app.view.state.doc, go); if (pos !== null) app.goTo(pos); }
  return verdicts;
}
