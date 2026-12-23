// File ▸ Submission Package…: the files the journal's submission system asks for, at first submission
// or revision, in a folder beside the document. The dialog opens on a summary (what the journal asks
// for, and the files the package will make, named as they will be); Customise… shows every choice,
// each preset to the journal's rules with what the journal asks beside it. Choices that differ are
// marked "(changed)" and kept with the document (package.js). Check for Submission first, with what's
// left to fix; the versions of the document made here and sent to prose/exporting.py.

import { openLine } from "./todos.js";
import { EditorState } from "prosemirror-state";
import { schema } from "./schema.js";
import { docToPandoc, pandocToDoc } from "./pandoc.js";
import { call } from "./rpc.js";
import { computeNumbers, labelStyle, numberingStyle } from "./numbering.js";
import { supplementOf, supplementForExport, itemFiles, listItems, dataFiles, legendsDoc, extendedParts, withoutExtended, citeLists } from "./supplement.js";
import { clean as cleanCopy, withoutComments, hasChanges, blinded as blindedCopy, titlePage, blindedMeta } from "./submission.js";
import { updateValues } from "./datalinks.js";
import { withoutLeftOut } from "./leaveout.js";
import { fieldValues, placeholdersLeft, MANUSCRIPT } from "./letter.js";
import { openDialog, message, esc } from "./dialogs.js";
import { comboField } from "./combofield.js";
import { equalPolicy } from "./authorblock.js";
import {
  STAGE_NAME, LABELS, journalOptions, withKept, applies, changedKeys, keptFor, keptAfter, withKeptChoices, asksText, changedLines,
  askSentences, variantFlags, inventoryFor, planOf, fileRows, namesLike,
} from "./package.js";

// 1. The document's parts for a package: its clean copy, and its supplement (its own, or its file's,
// read with the manuscript's numbers) with what can go as files of their own; Nature's Extended Data.
// parts: what the package prints, read once (refaudit.js printedParts: the export check checks exactly
// its references, and the package is handed exactly those); gathered again when Make is clicked. null
// when a linked supplement can't be read (said: nothing is made)
async function gather(app, j) {
  const parts = await app.printedParts({ withAssets: true });
  if (parts.error) return app.exportStopped(parts, "Couldn't make the package");
  const doc = withoutLeftOut(app.view.state.doc).doc;   // (what's left out goes in no file: leaveout.js)
  const cleanDoc = cleanCopy(doc);
  const nums = computeNumbers(cleanDoc);
  const spec = j.supplement || {};
  const supp = supplementOf(doc);
  let s = null;
  if (supp && !supp.linked) {
    s = { doc: cleanDoc, nums, linked: false, scope: (fn) => fn(), opts: () => app.pandocOpts(cleanDoc, { part: "supplement" }) };
  } else if (supp && parts.linked) {
    const got = parts.linked.got;
    const main = app.mainIndex(doc);
    const scope = (fn) => { const saved = numberingStyle.linked; numberingStyle.linked = main; try { return fn(); } finally { numberingStyle.linked = saved; } };
    const sdoc = cleanCopy(withoutLeftOut(got.doc).doc);
    const mainCites = citeLists(doc).main;
    const own = citeLists(sdoc).supp.filter((k) => !mainCites.includes(k));
    app.linkedSupplementCites = own;
    s = { doc: sdoc, linked: true, scope, nums: scope(() => computeNumbers(sdoc)),
      opts: () => ({ ...app.pandocOpts(sdoc), part: "supplement", cites: { main: mainCites, supp: own } }) };
  }
  let ed = null;
  if (s) {
    s.scope(() => {
      const items = itemFiles(s.doc, s.nums, spec);
      s.info = {
        items: { figures: items.figures, tables: items.tables, notes: items.notes.map((x) => ({ label: x.label, name: x.name })) },
        noteDocs: items.notes.map((x) => x.doc),
        tables: items.tables,
        // (the tables too long for the pages, whichever way they'll go)
        large: supplementForExport(s.doc, s.nums, { ...spec, large_tables: "xlsx" }, { submission: true, range: app.figureRange() }).large,
        data: dataFiles(s.doc, s.nums, spec),
        figures: listItems(s.doc, s.nums).filter((i) => i.kind === "fig").map((i) => ({ id: i.id, label: i.label, number: i.number })),
        legends: !!legendsDoc(s.doc, s.nums),
      };
      ed = numberingStyle.extended ? extendedParts(s.doc, s.nums, labelStyle.bar) : null;
    });
  }
  return { cleanDoc, nums, s, ed, parts };
}

// The context the choices are made in (package.js)
function contextOf(app, j, g) {
  const first = (Array.isArray(app.meta.authors) && app.meta.authors[0]) || {};
  return {
    latex: !!j.latex, supp: !!g.s, linked: !!(g.s && g.s.linked), hasChanges: hasChanges(app.view.state.doc),
    letter: !!(app.settings.letter && app.settings.letter.file), data: g.s ? g.s.info.data.length : 0,
    extended: g.ed ? g.ed.figures.childCount : 0, suppFigures: g.s ? g.s.info.figures.length : 0, suppTables: g.s ? g.s.info.tables.length : 0,
    legends: !!(g.s && g.s.info.legends), surname: first.family || first.name || "", suppTitle: labelStyle.supp.title,
    largeRows: (j.supplement || {}).large_rows || 40,
  };
}

// 2. The versions of the document these choices need (probe: only those the file names depend on)
async function variantsFor(app, j, stage, opts, ctx, g, probe = false) {
  const flags = probe ? { supplement: true, extended: true } : variantFlags(opts, stage, ctx);
  const doc = withoutLeftOut(app.view.state.doc).doc;
  const spec = j.supplement || {};
  // (the manuscript without its supplement, which goes as a file or files of its own, listing it as
  // the journal asks: every part numbered as the whole document is)
  const part = supplementOf(doc) ? { part: "main" } : {};
  const variants = { clean: docToPandoc(app.withSupplementList(g.cleanDoc), app.meta, app.pandocOpts(g.cleanDoc, part)) };
  if (flags.marked || flags.marked_pdf) {
    const markedDoc = withoutComments(doc);
    const marked = docToPandoc(app.withSupplementList(markedDoc), app.meta, app.pandocOpts(markedDoc, part));
    if (flags.marked) variants.marked = marked;
    // (and as a PDF with the changes shown, lines numbered: what a response's line numbers can point to)
    if (flags.marked_pdf) {
      variants.marked_pdf = JSON.parse(JSON.stringify(marked));
      variants.marked_pdf.meta["prose-markup"] = { t: "MetaString", c: "show" };
    }
  }
  if (flags.blinded) {
    const b = blindedCopy(g.cleanDoc);
    variants.blinded = docToPandoc(app.withSupplementList(b.doc), blindedMeta(app.meta), app.pandocOpts(b.doc, part));
    variants.title_page = docToPandoc(titlePage(g.cleanDoc, app.meta, b.removed, equalPolicy(app.journal())), {}, {});
  }
  const s = g.s;
  if (s) {
    s.scope(() => {
      // (its long tables as spreadsheets of their own where chosen, a line in their place; the journal's
      // cover contents; Nature's Extended Data figures out: they go apart)
      const long = opts.supp_files !== "each" && opts.supp_tables === "long" ? "xlsx" : null;
      const exp = supplementForExport(withoutExtended(s.doc, s.nums), s.nums, { ...spec, large_tables: long }, { submission: true, range: app.figureRange() });
      variants.supplement = docToPandoc(exp.doc, app.meta, s.opts());
      if (flags.notes) variants.notes = s.info.noteDocs.map((d) => docToPandoc(d, app.meta, s.opts()));
      if (flags.legends) { const l = legendsDoc(s.doc, s.nums); if (l) variants.legends = docToPandoc(l, {}, {}); }
    });
  }
  // Nature's Extended Data: legends after the references, the figures as files of their own
  if (g.ed) {
    const edBlocks = docToPandoc(g.ed.legends, {}, {}).blocks;
    for (const v of ["clean", "marked", "marked_pdf", "blinded"]) if (variants[v]) variants[v].blocks.push(...JSON.parse(JSON.stringify(edBlocks)));
    if (flags.extended) variants.extended = docToPandoc(g.ed.figures, {}, { legendTitles: true });
  }
  // The cover letter (File ▸ Cover Letter…): its fields as the manuscript is now, for this journal
  if (flags.cover_letter) {
    try {
      const got = await call("read_linked_document", app.docId, app.linkedPath(app.settings.letter.file), false);
      if (got && !got.error) {
        let { doc: ldoc } = pandocToDoc(got.pandoc);
        const st0 = EditorState.create({ schema, doc: ldoc });
        const res = updateValues(st0, { [MANUSCRIPT]: { values: fieldValues({ title: app.titleText(g.cleanDoc), journal: j }) } }, { track: false });
        if (res) ldoc = st0.apply(res.tr).doc;
        variants.cover_letter = docToPandoc(cleanCopy(ldoc), {}, { meta: app.letterMeta(app.settings.journal) });
        variants.cover_letter_todo = placeholdersLeft(ldoc);
      }
    } catch { /* (no letter: the package without one) */ }
  }
  return variants;
}

// 3. The dialog's choices: [group, [keys]] in order, and each one's control
const GROUPS = [
  ["Manuscript", ["formats", "review_copy"]],
  ["Figures", ["figures", "figure_format", "dpi", "naming", "pdf_embedded"]],
  ["Tables", ["tables"]],
  ["Supplementary Information", ["supp_files", "supp_formats", "supp_figures", "supp_naming", "supp_tables", "legends_file", "guide", "data_files"]],
  ["Extended Data", ["extended", "extended_naming"]],
  ["Revision", ["marked_docx", "marked_pdf"]],
  ["Review", ["blinded"]],
  ["Cover letter", ["cover_letter"]],
];
const CHOICES = {
  figures: [["embedded", "In the manuscript"], ["separate", "As files of their own"], ["both", "Both"]],
  figure_format: [["pdf", "PDF (vector)"], ["tif", "TIFF"]],
  tables: [["text", "In the text"], ["end", "At the end"]],
  supp_files: [["one", "One file"], ["each", "Each item a file of its own"]],
  supp_tables: [["in", "In the file"], ["long", "Long ones as spreadsheets"], ["each", "Each also as a spreadsheet"]],
};
const PATTERN_KEYS = { naming: ["Fig{n}", "Figure {n}", "Figure_{n}", "{surname}_Fig{n}"], supp_naming: ["Fig S{n}", "Figure S{n}", "S{n}_Fig", "{surname}_FigS{n}"],
  extended_naming: ["Extended Data Fig{n}", "{surname}_EDfig{n}", "ED Fig{n}"] };

function controlHTML(key, j, ctx) {
  const name = `pk-${key}`;
  const radios = (choices) => choices.map(([v, label]) => `<label class="radio"><input type="radio" name="${name}" value="${v}"> ${esc(label)}</label>`).join("");
  if (key === "formats") {
    return `<span class="pk-label">${LABELS[key]}</span><span class="pk-formats">
      <label class="check"><input type="checkbox" value="pdf"> PDF</label>
      <label class="check"><input type="checkbox" value="docx"> Word</label>
      <label class="check"><input type="checkbox" value="latex" ${ctx.latex ? "" : "disabled"}> LaTeX${ctx.latex ? "" : " (no template yet)"}</label></span>`;
  }
  if (key === "supp_formats") {
    return `<span class="pk-label">${LABELS[key]}</span><span class="pk-sformats">
      <label class="check"><input type="checkbox" value="pdf"> PDF</label><label class="check"><input type="checkbox" value="docx"> Word</label></span>`;
  }
  if (key === "supp_figures") {
    const si = esc(ctx.suppTitle || "Supplementary Information");
    return `<label class="check"><input type="checkbox" class="pk-sfig-files"> Supplementary figures also as files of their own</label>
      <span class="pk-sub"><label class="radio"><input type="radio" name="${name}" value="too"> In the ${si} file too</label>
      <label class="radio"><input type="radio" name="${name}" value="legends"> Only their legends in the ${si} file</label></span>`;
  }
  if (key === "dpi") {
    return `<span class="pk-label">${LABELS[key]}</span><select class="pk-dpi">${[300, 600, 1200].map((d) => `<option value="${d}">${d} dpi</option>`).join("")}</select>`;
  }
  if (key in PATTERN_KEYS) {
    // (a field to type a pattern in, with ▾ for the usual ones: patternBox, once the row is made)
    return `<span class="pk-label">${LABELS[key]}</span><span class="pk-pattern-box" data-for="${name}"></span><span class="pk-example"></span>`;
  }
  if (key in CHOICES) return `<span class="pk-label">${LABELS[key]}</span><span class="pk-choices">${radios(CHOICES[key])}</span>`;
  return `<label class="check"><input type="checkbox" class="pk-bool"> ${esc(LABELS[key])}</label>`;
}

// A file-name pattern's field: type one, or ▾ for the usual ones (all of them, whatever the field
// holds: a <datalist> listed only those matching it). A pattern chosen or typed is read as a change
// of the row; typing is read as it goes, as before
function patternBox(row, key) {
  const holder = row.querySelector(".pk-pattern-box");
  const c = comboField({ choices: PATTERN_KEYS[key], className: "pk-pattern", label: LABELS[key], title: `${LABELS[key]}: type a pattern, or ▾ for the usual ones`,
    choicesTip: "The usual patterns to choose from", onSet: () => row.dispatchEvent(new Event("change")) });
  c.field.combo = c;
  holder.replaceWith(c.el);
}

// A choice's control set from the choices
function fill(row, key, opts) {
  const v = opts[key];
  if (key === "formats" || key === "supp_formats") {
    for (const b of row.querySelectorAll("input[type=checkbox]")) if (!b.disabled) b.checked = v.includes(b.value);
  } else if (key === "supp_figures") {
    row.querySelector(".pk-sfig-files").checked = v !== "in";
    const pick = v === "legends" ? "legends" : "too";
    for (const r of row.querySelectorAll("input[type=radio]")) { r.checked = r.value === pick; r.disabled = v === "in"; }
  } else if (key === "dpi") {
    const sel = row.querySelector("select");
    if (![...sel.options].some((o) => Number(o.value) === v)) sel.insertAdjacentHTML("beforeend", `<option value="${v}">${v} dpi</option>`);
    sel.value = String(v);
  } else if (key in PATTERN_KEYS) row.querySelector(".pk-pattern").combo.setValue(v);
  else if (key in CHOICES) for (const r of row.querySelectorAll("input[type=radio]")) r.checked = r.value === v;
  else row.querySelector(".pk-bool").checked = !!v;
}

// A choice read from its control
function read(row, key, opts) {
  if (key === "formats" || key === "supp_formats") return [...row.querySelectorAll("input[type=checkbox]:checked")].map((b) => b.value);
  if (key === "supp_figures") {
    if (!row.querySelector(".pk-sfig-files").checked) return "in";
    return (row.querySelector("input[type=radio]:checked") || {}).value || "too";
  }
  if (key === "dpi") return Number(row.querySelector("select").value);
  if (key in PATTERN_KEYS) return row.querySelector(".pk-pattern").value.trim() || opts[key];
  if (key in CHOICES) return (row.querySelector("input[type=radio]:checked") || {}).value || opts[key];
  return row.querySelector(".pk-bool").checked;
}

// 4. The dialog
export async function submissionPackage(app) {
  const j = app.journal();
  const rules = j.submission || {};
  // (whether the figures from mosaic have the journal's panel labels: asked of mosaic first, so the
  // package can put them right before it's made)
  if (!app.labelStates || app.labelStates.key !== j.key) await app.refreshLabelStates();
  const issues = app.checkIssues();
  const relabel = issues.find((i) => i.fix && i.fix.key === "relabelFigures");
  const errors = issues.filter((i) => i.severity === "error").length, warnings = issues.filter((i) => i.severity === "warning").length;
  const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const todos = app.openTodos ? app.openTodos().length : 0;   // (warned of, never blocking: todos.js)
  let g = await gather(app, j);
  if (!g) return null;
  const ctx = contextOf(app, j, g);
  // (the choices kept with the document for this journal, the stage it was last made for)
  const keptStage = ((app.settings.package || {})[j.key] || {}).stage;
  let stage = keptStage === "revision" ? "revision" : "first";
  const chosen = {};
  const defaultsAt = (st) => journalOptions(j, st, ctx);
  const optsAt = (st) => chosen[st] || (chosen[st] = withKept(defaultsAt(st), keptFor(app.settings.package, j.key, st), ctx));

  const body = document.createElement("div");
  body.className = "package";
  body.innerHTML = `<p class="pk-check ${errors ? "bad" : warnings ? "meh" : "good"}">${errors || warnings
    ? `Check for Submission: ${[errors ? plural(errors, "error") : "", warnings ? plural(warnings, "warning") : ""].filter(Boolean).join(", ")}. <a href="#" class="pk-show">Show them</a>`
    : "Check for Submission: nothing to fix."}</p>
    ${todos ? `<p class="pk-todos">${esc(openLine(todos))}. <a href="#" class="pk-todos-show">Show them</a> (the package can still be made)</p>` : ""}
    <div class="pk-stage"><label class="radio"><input type="radio" name="pk-stage" value="first"> First submission</label>
    <label class="radio"><input type="radio" name="pk-stage" value="revision"> Revision</label></div>
    <div class="pk-summary">
      <h3 class="pk-asks-head"></h3><ul class="pk-asks"></ul>
      <p class="pk-unsure" hidden></p>
      ${j.author_url ? `<p class="pk-guide-line"><a href="#" class="pk-guide" data-url="${esc(j.author_url)}">${esc(j.name)}’s author pages</a></p>` : ""}
      ${relabel ? `<label class="check pk-relabel"><input type="checkbox" checked> First give the figures from mosaic ${esc(j.name)}’s panel labels (mosaic makes the copies beside your own files)</label>` : ""}
      <h3>Will make</h3><ul class="pk-files"><li class="pk-wait">Working out the files…</li></ul>
      <p class="pk-missing" hidden></p>
    </div>
    <div class="pk-custom" hidden>
      ${GROUPS.map(([title, keys]) => `<section class="pk-group"><h3>${esc(title)}</h3>${keys.map((k) => `<div class="pk-row" data-key="${k}"><div class="pk-ctl">${controlHTML(k, j, ctx)}</div><div class="pk-asks-for"></div></div>`).join("")}
        ${title === "Revision" ? '<p class="pk-note pk-nochanges">No tracked changes in this document: there’s no marked-up copy to make.</p>' : ""}</section>`).join("")}
      <p class="pk-reset-line"><button type="button" class="pk-reset">Back to ${esc(j.name)}’s rules</button></p>
    </div>`;
  const rows = new Map([...body.querySelectorAll(".pk-row")].map((r) => [r.dataset.key, r]));
  for (const [key, row] of rows) if (key in PATTERN_KEYS) patternBox(row, key);
  const stageBox = (v) => body.querySelector(`input[name=pk-stage][value=${v}]`);
  stageBox(stage).checked = true;
  let toggle = null;

  // The summary: what the journal asks for at this stage
  const summarise = () => {
    body.querySelector(".pk-asks-head").textContent = `${j.name} asks for (${STAGE_NAME[stage]})`;
    const asks = askSentences(j, stage, ctx);
    body.querySelector(".pk-asks").innerHTML = asks.sentences.map((t) => `<li>${esc(t)}</li>`).join("");
    const unsure = body.querySelector(".pk-unsure");
    unsure.hidden = !asks.unconfirmed;
    unsure.textContent = `Not confirmed: ${j.name}’s author pages couldn’t be read directly. Check them before uploading.`;
  };
  // The files the package will make, from prose/exporting.py's own list (package_manifest): once the
  // figures' file types are known, again as the choices change
  let base = null, seq = 0, rulesFiles = { stage: null, files: null }, pending = null;
  const info = () => (g.s ? g.s.info : {});
  const extra = () => ({ surname: ctx.surname, suppTitle: ctx.suppTitle });
  const listFiles = async () => {
    if (!base) return;
    const mine = ++seq;
    const opts = optsAt(stage), defaults = defaultsAt(stage);
    try {
      if (rulesFiles.stage !== stage) rulesFiles = { stage, files: await call("package_preview", planOf(defaults, j, stage, info(), extra()), inventoryFor(base, defaults, stage, ctx)) };
      const now = await call("package_preview", planOf(opts, j, stage, info(), extra()), inventoryFor(base, opts, stage, ctx));
      if (mine !== seq) return;
      const { rows: list, missing } = fileRows(now, rulesFiles.files);
      body.querySelector(".pk-files").innerHTML = list.map((f) => `<li><span class="pk-name">${esc(f.name)}</span>${f.count ? ` <span class="pk-count">(${f.count} files)</span>` : ""}${f.changed ? ' <span class="pk-changed">(changed)</span>' : ""}</li>`).join("");
      const miss = body.querySelector(".pk-missing");
      miss.hidden = !missing.length;
      miss.textContent = missing.length ? `Not made, though ${j.name}’s rules would make ${missing.length === 1 && !missing[0].count ? "it" : "them"}: ${missing.map((f) => f.name).join(", ")}` : "";
    } catch (e) {
      if (mine === seq) body.querySelector(".pk-files").innerHTML = `<li class="pk-wait">Couldn’t work out the files: ${esc(e.message)}</li>`;
    }
  };
  const listSoon = () => { clearTimeout(pending); pending = setTimeout(listFiles, 120); };
  // Every choice shown as set, where it matters, with what the journal asks and whether it's changed
  const refresh = () => {
    const opts = optsAt(stage), defaults = defaultsAt(stage);
    const changed = new Set(changedKeys(defaults, opts, stage, ctx));
    for (const [key, row] of rows) {
      row.hidden = !applies(key, opts, stage, ctx);
      const asks = asksText(key, defaults, j, stage, ctx);
      row.querySelector(".pk-asks-for").innerHTML = `${esc(asks)}${changed.has(key) ? ' <span class="pk-changed">(changed)</span>' : ""}`;
      row.classList.toggle("changed", changed.has(key));
      const ex = row.querySelector(".pk-example");
      if (ex) ex.textContent = namesLike(opts[key], ctx.surname);
    }
    // (a format the journal doesn't take at this stage, said)
    for (const box of rows.get("formats").querySelectorAll("input")) {
      const hint = box.parentElement.querySelector(".pk-no");
      if (hint) hint.remove();
      const r = rules[stage] || {};
      if (r.accepts && !r.accepts.includes(box.value) && !box.disabled) box.parentElement.insertAdjacentHTML("beforeend", ' <span class="pk-no">(not taken at this stage)</span>');
    }
    body.querySelector(".pk-nochanges").hidden = !(stage === "revision" && !ctx.hasChanges);
    for (const sec of body.querySelectorAll(".pk-group")) sec.hidden = ![...sec.querySelectorAll(".pk-row, .pk-note")].some((r) => !r.hidden);
    if (toggle && body.querySelector(".pk-custom").hidden) toggle.textContent = changed.size ? `Customise… (${changed.size} changed)` : "Customise…";
    listSoon();
  };
  const fillAll = () => { const opts = optsAt(stage); for (const [key, row] of rows) fill(row, key, opts); };
  for (const [key, row] of rows) {
    row.addEventListener("change", () => {
      const opts = optsAt(stage);
      opts[key] = read(row, key, opts);
      if (key === "supp_figures") fill(row, key, opts);
      refresh();
    });
    row.addEventListener("input", (e) => { if (e.target.classList.contains("pk-pattern")) { const opts = optsAt(stage); opts[key] = read(row, key, opts); refresh(); } });
  }
  body.querySelectorAll("input[name=pk-stage]").forEach((r) => {
    r.onchange = () => { stage = body.querySelector("input[name=pk-stage]:checked").value; fillAll(); summarise(); refresh(); };
  });
  // (Back to the journal's rules: every choice for this stage, those that don't matter now too)
  const reset = new Set();
  body.querySelector(".pk-reset").onclick = () => { chosen[stage] = defaultsAt(stage); reset.add(stage); fillAll(); refresh(); };
  const guide = body.querySelector(".pk-guide");
  if (guide) guide.onclick = (e) => { e.preventDefault(); call("open_url", guide.dataset.url).catch(() => {}); };
  fillAll();
  summarise();
  refresh();
  // (the figures' file types and the supplement's figures, from the versions the package is made
  // from: once the dialog is up)
  setTimeout(() => {
    variantsFor(app, j, stage, optsAt(stage), ctx, g, true).then((v) => call("package_inventory", v)).then((inv) => { base = inv; listFiles(); })
      .catch((e) => { body.querySelector(".pk-files").innerHTML = `<li class="pk-wait">Couldn’t work out the files: ${esc(e.message)}</li>`; });
  }, 0);

  const show = body.querySelector(".pk-show");
  let showIssues = false, showTodos = false;
  const ok = await openDialog({ title: `Submission Package for ${j.name}`, body, width: 600,
    buttons: [{ label: "Cancel", value: false }, { label: "Make the Package", value: true, primary: true }],
    onOpen: (dlg) => {
      dlg.classList.add("package-dialog");
      if (show) show.onclick = (e) => { e.preventDefault(); showIssues = true; dlg.querySelector(".dialog-buttons button").click(); };
      const showT = body.querySelector(".pk-todos-show");
      if (showT) showT.onclick = (e) => { e.preventDefault(); showTodos = true; dlg.querySelector(".dialog-buttons button").click(); };
      // (Customise… swaps the summary for every choice; Back returns to it)
      toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "pk-toggle";
      toggle.onclick = () => {
        const custom = body.querySelector(".pk-custom"), summary = body.querySelector(".pk-summary");
        const opening = custom.hidden;
        custom.hidden = !opening;
        summary.hidden = opening;
        toggle.textContent = opening ? "Back" : "Customise…";
        if (!opening) refresh();
      };
      // (last in the row, shown first: Cancel stays the first button, as every dialog's is)
      dlg.querySelector(".dialog-buttons").appendChild(toggle);
      refresh();
    },
    validate: () => {
      const opts = optsAt(stage);
      if (!opts.formats.length) return "Choose at least one format for the manuscript.";
      if (applies("supp_formats", opts, stage, ctx) && !opts.supp_formats.length) return "Choose at least one format for the Supplementary Information’s file.";
      return null;
    } });
  clearTimeout(pending);
  seq++;
  // (the choices kept with the document: only what differs from the journal's rules, by stage)
  const keep = () => {
    const was = app.settings.package || null;
    const byStage = {};
    for (const st of Object.keys(chosen)) byStage[st] = keptAfter(reset.has(st) ? {} : keptFor(was, j.key, st), defaultsAt(st), chosen[st], st, ctx);
    const all = withKeptChoices(was, j.key, byStage, stage);
    if (JSON.stringify(all) !== JSON.stringify(was)) { app.settings.package = all; app.markDirty(); }
  };
  if (showIssues) { keep(); app.checkPane.open(); return null; }
  if (showTodos) { keep(); app.todoPane.open(); return null; }
  if (!ok) return null;
  keep();
  const opts = optsAt(stage), defaults = defaultsAt(stage);
  if (relabel && body.querySelector(".pk-relabel input")?.checked) {
    const got = await app.relabelFigures({ quiet: true });
    if (got && got.error) {
      const go = await openDialog({ title: "The Figures’ Panel Labels", body: `<p>prose couldn’t give the figures ${esc(j.name)}’s panel labels: ${esc(got.error)}</p><p>Make the package with the figures as they are?</p>`,
        buttons: [{ label: "Cancel", value: false }, { label: "Make the Package", value: true, primary: true }] });
      if (!go) return null;
    }
  }
  // (gathered again now, whatever changed while the dialog was open: the figures now the journal's
  // copies, the supplement's file saved since; the check below and the package read this one gathering)
  g = await gather(app, j);
  if (!g) return null;
  // (what Check for Submission still finds goes in the package's Read me, with what was changed)
  const left = app.checkIssues().filter((i) => i.severity === "error" || i.severity === "warning")
    .map((i) => `${i.severity === "error" ? "Error" : "Warning"}: ${i.text}`);
  const plan = planOf(opts, j, stage, g.s ? g.s.info : {}, { ...extra(), checks: left, changed: changedLines(defaults, opts, j, stage, ctx) });
  if (opts.formats.includes("latex") && j.latex && !(await app.templateFilesReady())) return null;
  const variants = await variantsFor(app, j, stage, opts, ctx, g);
  // (a cited reference not verified: said first, with Check References and Export Anyway: refaudit.js)
  if (!(await app.refAudit.gate("the submission package", { parts: g.parts }))) return null;
  const doc = withoutLeftOut(app.view.state.doc).doc;
  let job;
  try {
    job = await call("submission_package_start", app.docId, variants, app.renderSettings(doc), g.parts.references, app.name, app.path || null, plan, app.packageFolder || null);
  } catch (e) {
    return message("Couldn't make the package", e.message);
  }
  return job ? app.exportPanel("package", job) : null;
}
