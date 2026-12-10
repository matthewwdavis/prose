// The Submission Package's choices (File ▸ Submission Package…, packagedialog.js): each preset to the
// journal's rules (prose/journals.py SUBMISSION and SUPPLEMENT), what the journal asks for in a few
// plain sentences, what was chosen in place of its rules ("(changed)"), the choices a document keeps
// (only what differs, by journal and stage), and the plan prose/exporting.py makes the package from.
// Browser-free: the tests import it.

const FORMAT = { pdf: "PDF", docx: "Word", latex: "LaTeX" };
const A_FORMAT = { pdf: "a PDF", docx: "a Word file", latex: "LaTeX" };
export const STAGE_NAME = { first: "first submission", revision: "revision" };

const andList = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const orList = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);

// A file name from a pattern, as prose/exporting.py _pattern_name makes it: {n} the number, {surname}
// the first author's family name (the number at the end of a pattern without {n})
export function patternName(pattern, n, surname = "") {
  let p = String(pattern || "Fig{n}");
  if (!p.includes("{n}")) p += "{n}";
  const s = String(surname || "").replace(/[^\p{L}\p{N}_-]/gu, "") || "Author";
  return p.replaceAll("{n}", String(n)).replaceAll("{surname}", s).replace(/[/:\\]+/g, "-").trim() || "File";
}

// "Fig1, Fig2…": a pattern's first names, to show what it makes
export const namesLike = (pattern, surname = "") => `${patternName(pattern, 1, surname)}, ${patternName(pattern, 2, surname)}…`;

const rulesAt = (j, stage) => ((j.submission || {})[stage]) || {};

// The context a package is made in: {latex (the journal has a LaTeX template), supp (the document has
// a supplement), linked (in a file of its own), hasChanges (tracked changes to show), letter (a cover
// letter), data (data files), extended (Nature's Extended Data figures), suppFigures, suppTables,
// legends (supplementary items with legends), large (tables too long for the pages), surname}

// 1. Every choice, preset to the journal's rules at a stage
export function journalOptions(j, stage, ctx = {}) {
  const r = rulesAt(j, stage);
  const spec = j.supplement || {};
  const anon = (j.submission || {}).anonymised || "no";
  const marked = stage === "revision" && r.marked_up !== false;
  return {
    formats: (r.formats || ["pdf"]).filter((f) => f !== "latex" || ctx.latex),
    review_copy: r.review_copy !== false,
    figures: r.figures || "embedded",
    figure_format: r.figure_format || "pdf",
    dpi: r.dpi || 600,
    naming: r.naming || "Fig{n}",
    pdf_embedded: !!r.pdf_embedded,
    tables: r.tables || "text",
    supp_files: spec.files === "each" ? "each" : "one",
    supp_formats: (spec.formats && spec.formats.length ? spec.formats : ["pdf"]).filter((f) => f === "pdf" || f === "docx"),
    // (a journal with no rule for them: in the Supplementary Information file only, as before)
    supp_figures: "in",
    supp_naming: (spec.file_names && spec.file_names.fig) || "Fig S{n}",
    supp_tables: spec.large_tables ? "long" : "in",
    extended: true,
    extended_naming: "Extended Data Fig{n}",
    marked_docx: marked,
    marked_pdf: marked,
    blinded: anon === "required",
    cover_letter: true,
    data_files: true,
    guide: !!spec.guide,
    legends_file: !!spec.legends_file,
  };
}

const ENUMS = {
  figures: ["embedded", "separate", "both"], figure_format: ["pdf", "tif"], tables: ["text", "end"],
  supp_files: ["one", "each"], supp_figures: ["in", "too", "legends"], supp_tables: ["in", "long", "each"],
};
const PATTERNS = ["naming", "supp_naming", "extended_naming"];
export const OPTION_KEYS = Object.keys(journalOptions({}, "first"));

// Does a choice matter for this document, as the others are set?
export function applies(key, opts, stage, ctx = {}) {
  const one = opts.supp_files !== "each";
  const suppFigFiles = !!ctx.supp && (ctx.suppFigures || 0) > 0 && (!one || opts.supp_figures !== "in");
  const anyFigureFiles = opts.figures !== "embedded" || suppFigFiles || ((ctx.extended || 0) > 0 && opts.extended);
  switch (key) {
    case "figure_format": case "dpi": return anyFigureFiles;
    case "naming": return opts.figures !== "embedded";
    case "pdf_embedded": return opts.figures === "separate" && opts.formats.includes("pdf");
    case "supp_files": return !!ctx.supp;
    case "supp_formats": return !!ctx.supp && one;
    case "supp_figures": return !!ctx.supp && one && (ctx.suppFigures || 0) > 0;
    case "supp_naming": return !!ctx.supp && one && (ctx.suppFigures || 0) > 0 && opts.supp_figures !== "in";
    case "supp_tables": return !!ctx.supp && one && (ctx.suppTables || 0) > 0;
    case "extended": return (ctx.extended || 0) > 0;
    case "extended_naming": return (ctx.extended || 0) > 0 && opts.extended;
    case "marked_docx": case "marked_pdf": return stage === "revision" && !!ctx.hasChanges;
    case "cover_letter": return !!ctx.letter;
    case "data_files": return (ctx.data || 0) > 0;
    case "guide": return !!ctx.supp && (one || (ctx.data || 0) > 0);
    case "legends_file": return !!ctx.supp && !!ctx.legends;
    default: return true;
  }
}

const same = (a, b) => (Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((x) => b.includes(x)) : a === b);

// A kept choice still sensible here (a format this journal can't take, a choice from an older prose,
// a value of the wrong kind: left out quietly)
function valid(key, v, ctx) {
  if (key === "formats") return Array.isArray(v) && v.length > 0 && v.every((f) => f in FORMAT) && (ctx.latex || !v.includes("latex"));
  if (key === "supp_formats") return Array.isArray(v) && v.length > 0 && v.every((f) => f === "pdf" || f === "docx");
  if (key === "dpi") return Number.isFinite(v) && v >= 72 && v <= 2400;
  if (key in ENUMS) return ENUMS[key].includes(v);
  if (PATTERNS.includes(key)) return typeof v === "string" && v.trim() !== "" && v.length <= 80;
  return typeof v === "boolean";
}

// 2. The choices for this package: the journal's rules, with what the document kept over them
export function withKept(defaults, kept, ctx = {}) {
  const out = { ...defaults, formats: [...defaults.formats], supp_formats: [...defaults.supp_formats] };
  for (const [k, v] of Object.entries(kept || {})) if (k in defaults && valid(k, v, ctx)) out[k] = Array.isArray(v) ? [...v] : v;
  return out;
}

// The choices that differ from the journal's rules, where they matter
export function changedKeys(defaults, opts, stage, ctx = {}) {
  return OPTION_KEYS.filter((k) => applies(k, opts, stage, ctx) && !same(defaults[k], opts[k]));
}

// What the document keeps: the choices that differ (those that don't matter now left as they were)
export function keptAfter(old, defaults, opts, stage, ctx = {}) {
  const out = { ...(old || {}) };
  for (const k of OPTION_KEYS) {
    if (!applies(k, opts, stage, ctx)) continue;
    if (same(defaults[k], opts[k])) delete out[k];
    else out[k] = Array.isArray(opts[k]) ? [...opts[k]] : opts[k];
  }
  return out;
}

// The document's kept choices (settings.package): {[journal key]: {stage, first: {…}, revision: {…}}}
export function keptFor(all, key, stage) { return (((all || {})[key] || {})[stage]) || {}; }
// (byStage: {first, revision} as they are now, a stage left out kept as it was; last: the stage the
// package was last made for, which the dialog opens on)
export function withKeptChoices(all, key, byStage, last) {
  const out = { ...(all || {}) };
  const mine = { ...(out[key] || {}) };
  for (const [s, kept] of Object.entries(byStage || {})) {
    if (kept && Object.keys(kept).length) mine[s] = kept;
    else delete mine[s];
  }
  if (last === "revision") mine.stage = "revision";
  else delete mine.stage;
  if (Object.keys(mine).length) out[key] = mine;
  else delete out[key];
  return Object.keys(out).length ? out : null;
}

// 3. In words
export const LABELS = {
  formats: "The manuscript as", review_copy: "Lines numbered, double-spaced", figures: "Figures", figure_format: "Figure files as",
  dpi: "TIFF resolution", naming: "Figure file names", pdf_embedded: "The PDF keeps its figures in", tables: "Tables",
  supp_files: "Supplementary Information", supp_formats: "Its file as", supp_figures: "Supplementary figures",
  supp_naming: "Their file names", supp_tables: "Supplementary tables", extended: "Extended Data figures as files of their own",
  extended_naming: "Their file names", marked_docx: "A copy with the changes shown in Word (Track Changes)",
  marked_pdf: "A PDF with the changes shown, lines numbered", blinded: "A blinded manuscript (no authors) and the title page as a file of its own",
  cover_letter: "The cover letter, as a PDF", data_files: "The data files", guide: "A guide listing the supplementary files",
  legends_file: "The supplementary legends in a Word file of their own",
};

// A choice's value in words ("PDF and Word", "as files of their own")
export function valueText(key, v, ctx = {}) {
  const si = ctx.suppTitle || "Supplementary Information";
  switch (key) {
    case "formats": case "supp_formats": return v.length ? andList(v.map((f) => FORMAT[f] || f)) : "none";
    case "figures": return { embedded: "in the manuscript", separate: "as files of their own, their legends after the references", both: "in the manuscript and as files of their own" }[v] || v;
    case "figure_format": return v === "tif" ? "TIFF" : "PDF (vector, its text still text)";
    case "dpi": return `${v} dpi`;
    case "naming": case "supp_naming": case "extended_naming": return namesLike(v, ctx.surname);
    case "tables": return v === "end" ? "at the end" : "in the text";
    case "supp_files": return v === "each" ? "each item a file of its own" : "one file";
    case "supp_figures": return { in: `in the ${si} file only`, too: `also as files of their own (in the ${si} file too)`, legends: `as files of their own (only their legends in the ${si} file)` }[v] || v;
    case "supp_tables": return { in: `in the ${si} file`, long: `long ones (over ${ctx.largeRows || 40} rows) as spreadsheets of their own`, each: "each also as a spreadsheet" }[v] || v;
    default: return v ? "yes" : "no";
  }
}

// What the journal asks beside a choice ("Nature asks: PDF"), or that it has no rule
export function asksText(key, defaults, j, stage, ctx = {}) {
  const spec = j.supplement || {};
  const anon = (j.submission || {}).anonymised || "no";
  const r = rulesAt(j, stage);
  const no = `${j.name} doesn’t say`;
  if (key === "supp_figures" && spec.files !== "each") return no;
  if (key === "supp_naming" && !(spec.file_names && spec.file_names.fig)) return `${no} (prose’s: ${valueText(key, defaults[key], ctx)})`;
  if (key === "supp_tables" && !spec.large_tables) return no;
  if (key === "guide" && !spec.guide) return no;
  if (key === "legends_file" && !spec.legends_file) return no;
  if (key === "extended_naming") return `prose’s: ${valueText(key, defaults[key], ctx)}`;
  if (key === "blinded") return anon === "required" ? `${j.name} asks for them (double-anonymised review)` : anon === "optional" ? `${j.name}: your choice (double-anonymised review is optional)` : `${j.name} doesn’t ask for them`;
  if (key === "formats") {
    const others = (r.accepts || []).filter((f) => !defaults.formats.includes(f) && (f !== "latex" || ctx.latex)).map((f) => FORMAT[f]);
    return `${j.name} asks: ${valueText(key, defaults[key], ctx)}${others.length ? ` (takes ${orList(others)} too)` : ""}`;
  }
  if (["cover_letter", "data_files", "extended"].includes(key)) return "";
  return `${j.name} asks: ${valueText(key, defaults[key], ctx)}`;
}

// The Read me's lines for what was chosen in place of the journal's rules
export function changedLines(defaults, opts, j, stage, ctx = {}) {
  return changedKeys(defaults, opts, stage, ctx).map((k) => {
    const asks = asksText(k, defaults, j, stage, ctx);
    return `${LABELS[k]}: ${valueText(k, opts[k], ctx)}${asks ? ` (${asks})` : ""}`;
  });
}

// 4. What the journal asks for at a stage, in a few plain sentences: {sentences, unconfirmed}
export function askSentences(j, stage, ctx = {}) {
  const rules = j.submission || {};
  const r = rulesAt(j, stage);
  const spec = j.supplement || {};
  const out = [];
  const formats = (r.formats || ["pdf"]).filter((f) => f !== "latex" || ctx.latex);
  const others = (r.accepts || []).filter((f) => !formats.includes(f) && (f !== "latex" || ctx.latex));
  out.push(`The manuscript as ${andList(formats.map((f) => A_FORMAT[f]))}${r.review_copy !== false ? ", lines numbered and double-spaced" : ""}${others.length ? ` (it takes ${orList(others.map((f) => A_FORMAT[f]))} too)` : ""}.`);
  const files = () => `${r.figure_format === "tif" ? `TIFF, ${r.dpi || 600} dpi` : "vector PDFs"}${r.max_mb ? `, under ${r.max_mb} MB each` : ""}, named ${namesLike(r.naming || "Fig{n}", ctx.surname)}`;
  if (r.figures === "separate") out.push(`Figures as files of their own (${files()}), their legends after the references${r.pdf_embedded ? "; the PDF keeps them in" : ""}.`);
  else if (r.figures === "both") out.push(`Figures in the manuscript and as files of their own (${files()}).`);
  else out.push("Figures in the manuscript.");
  if (r.tables === "end") out.push("Tables at the end of the manuscript.");
  if (stage === "revision" && r.marked_up !== false) out.push("A copy with this revision’s changes shown.");
  const anon = rules.anonymised || "no";
  if (anon === "required") out.push("Double-anonymised review: a blinded manuscript, the authors on a title page of their own.");
  else if (anon === "optional") out.push("Double-anonymised review if you choose it: a blinded manuscript and a title page of its own.");
  if (ctx.supp) {
    const title = ctx.suppTitle || spec.title || "Supplementary Information";
    if (spec.files === "each") {
      const names = spec.file_names ? Object.values(spec.file_names).slice(0, 2).map((p) => patternName(p, 1)) : [];
      out.push(`Each supplementary item as a file of its own${names.length ? ` (${names.join(", ")}…)` : ""}${spec.legends_file ? ", their full legends in a Word file too" : ""}.`);
    } else {
      const fmts = andList((spec.formats && spec.formats.length ? spec.formats : ["pdf"]).map((f) => FORMAT[f]));
      const more = [spec.large_tables ? "long tables as spreadsheets of their own" : "", spec.guide ? "a guide listing the supplementary files" : ""].filter(Boolean);
      out.push(`The ${title} as one ${fmts} file${more.length ? `, ${andList(more)}` : ""}.`);
    }
  }
  if ((ctx.extended || 0) > 0) out.push("Extended Data figures as files of their own, their legends in the manuscript.");
  if ((r.also || []).length) out.push(`Also ${andList(r.also)}, which prose doesn’t make.`);
  return { sentences: out, unconfirmed: rules.from === "unconfirmed" };
}

// 5. Which versions of the document the package needs (packagedialog.js makes them; prose/exporting.py
// package_inventory reads which there are)
export function variantFlags(opts, stage, ctx = {}) {
  return {
    marked: stage === "revision" && !!opts.marked_docx && !!ctx.hasChanges,
    marked_pdf: stage === "revision" && !!opts.marked_pdf && !!ctx.hasChanges,
    blinded: !!opts.blinded,
    supplement: !!ctx.supp,
    extended: !!opts.extended && (ctx.extended || 0) > 0,
    legends: !!ctx.supp && !!opts.legends_file && !!ctx.legends,
    cover_letter: !!opts.cover_letter && !!ctx.letter,
    notes: !!ctx.supp && opts.supp_files === "each",
  };
}

// The inventory the dialog's list is made from: the figures' sources (once, from Python) with which
// versions these choices make
export function inventoryFor(base, opts, stage, ctx = {}) {
  const f = variantFlags(opts, stage, ctx);
  return { ...base, extended: f.extended ? base.extended || [] : [], supplement: f.supplement && !!base.supplement,
    marked: f.marked, marked_pdf: f.marked_pdf, blinded: f.blinded, title_page: f.blinded, legends: f.legends, cover_letter: f.cover_letter };
}

// 6. The plan prose/exporting.py's _package_files makes the package from. info: the supplement's
// items as files ({items, large, tables, data, figures: [{id, label, number}]}); extra: {surname,
// suppTitle, checks, changed}
export function planOf(opts, j, stage, info = {}, extra = {}) {
  const rules = j.submission || {};
  const r = rulesAt(j, stage);
  const each = opts.supp_files === "each";
  const split = !each && opts.supp_figures !== "in";
  return {
    stage, formats: [...opts.formats], review_copy: opts.review_copy, figures: opts.figures, figure_format: opts.figure_format,
    dpi: opts.dpi, naming: opts.naming, tables: opts.tables, journal: j.name, pdf_embedded: opts.pdf_embedded,
    surname: extra.surname || "", max_mb: r.max_mb || null, also: r.also || [], from: rules.from || "confirmed",
    supplement_title: extra.suppTitle || (j.supplement || {}).title || "Supplementary Information",
    supplement_formats: [...opts.supp_formats], supplement_files: each ? "each" : "one",
    supplement_items: each ? info.items || null : null,
    large_tables: !each && opts.supp_tables === "long" ? info.large || [] : [],
    table_files: !each && opts.supp_tables === "each" ? info.tables || [] : [],
    supplement_figures: each ? "in" : opts.supp_figures,
    supplement_figure_files: split ? (info.figures || []).map((f) => ({ id: f.id, label: f.label, name: patternName(opts.supp_naming, f.number) })) : [],
    guide: !!opts.guide, data_files: opts.data_files ? info.data || [] : [],
    extended_naming: opts.extended_naming, supp_naming: opts.supp_naming, changed: extra.changed || [], checks: extra.checks || [],
  };
}

// 7. The dialog's list of files: each marked where it differs from what the journal's rules make
// (a file they don't make, or one made differently), runs of one kind shortened ("Fig S1.pdf … Fig
// S12.pdf"), and what the rules make that these choices don't. now, rules: package_preview's
export function fileRows(now, rules) {
  const before = new Map((rules || []).map((f) => [f.name, f.what]));
  const rows = now.map((f) => ({ ...f, changed: !before.has(f.name) || before.get(f.name) !== f.what }));
  const names = new Set(now.map((f) => f.name));
  return { rows: shortened(rows), missing: shortened((rules || []).filter((f) => !names.has(f.name))) };
}

// Runs of four or more of one group as one row: {name: "Fig S1.pdf … Fig S12.pdf", count, changed}
export function shortened(rows, min = 4) {
  const out = [];
  for (let i = 0; i < rows.length;) {
    let k = i + 1;
    while (rows[i].group && k < rows.length && rows[k].group === rows[i].group) k++;
    if (k - i >= min) {
      const run = rows.slice(i, k);
      out.push({ name: `${run[0].name} … ${run[run.length - 1].name}`, count: run.length, group: rows[i].group, changed: run.some((r) => r.changed) });
    } else out.push(...rows.slice(i, k));
    i = k;
  }
  return out;
}
