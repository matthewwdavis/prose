// Check for Submission (Review ▸ Check for Submission; the Submission Package runs it first): what in
// the document a journal would send back, each with where it is and, where prose can do it, a fix
// (app.js carries them out). Errors: what the journal asks for and the document doesn't meet (a
// limit, a required section, placeholder text left, a citation with no reference). Warnings: what
// to look at (a limit only approximately known, the sections' order). Notes: what the package does
// anyway (its copy accepts tracked changes and leaves comments out).

import { schema } from "./schema.js";
import { computeNumbers, idKind, itemLabel } from "./numbering.js";
import { supplementOf, supplementIssues, supplementFigureCount, listItems } from "./supplement.js";
import { planHouse, describeHouse } from "./housestyle.js";
import { planLegends, describeLegends, panelExample } from "./legends.js";
import { promptsLeft, compareLegend, panelName } from "./panels.js";
import { ownLabels } from "./legendlabels.js";
import { undefinedAbbreviations, definitionsIn } from "./abbrev.js";
import { tableNotes } from "./tablenotes.js";
import { planItalics } from "./italics.js";
import { planSections, sectionsOf, sectionMarks } from "./structure.js";
import { planDoc, contextFor, formsOf, supplementaryFigures } from "./figrefs.js";
import { missingPanels } from "./panelrefs.js";
import { typedAuthors, abstractSection, abstractBox } from "./switching.js";
import { findBlock, numbering, authorsInText, blockMisplaced, equalPolicy, equalOf } from "./authorblock.js";
import { PARTS, countWords } from "./wordcount.js";
import { headFromTitle, runningTitle, shortLength } from "./shorttitle.js";
import { baseName, dirName, isAbsolute, joinPath } from "./paths.js";
import { planStatements } from "./statements.js";
import { creditByDefault, rolesOf, fullName as creditName } from "./credit.js";
import { creditPlan, findCredit, typedCredit } from "./creditblock.js";
import { planAbstract, partIssues } from "./frontmatter.js";
import { lostReferences } from "./lostrefs.js";
import { todoIssues } from "./todos.js";

const N = schema.nodes;
const words = countWords;   // (as Word Count counts them: wordcount.js)
const quote = (t) => `“${t.length > 70 ? `${t.slice(0, 67)}…` : t}”`;

// Who contributed equally (Document Info's "Contributed equally", authorblock.js): a group of one
// isn't marked; the journal's limits on equal-contribution statements (its policy's "limit": none
// at all, how many groups, how many in a group, only at the start or the end of the author list);
// and, where the journal's own rule couldn't be confirmed, that the marks follow the General
// template's (prose/data/equal_contribution.json)
export function equalChecks(journal, meta, name, add) {
  const authors = Array.isArray(meta.authors) ? meta.authors : [];
  if (!authors.some((a) => equalOf(a))) return;
  const fix = { fix: { key: "docInfo", label: "Document Info…" } };
  const policy = equalPolicy(journal);
  const nb = numbering(meta, policy);
  for (const who of nb.lone) add("warning", `${who} is the only author in their “Contributed equally” group, so no mark is printed: give the co-author the same group in Document Info.`, fix);
  if (!nb.notes.length) return;
  const lim = policy.limit || {};
  const why = lim.note ? ` (${lim.note})` : "";
  if (lim.allowed === false) { add("warning", `${name} doesn’t print equal-contribution marks${why}: the marks and the note print as Document Info has them.`, fix); return; }
  if (lim.groups && nb.notes.length > lim.groups) add("warning", `${name} allows ${lim.groups === 1 ? "one group" : `${lim.groups} groups`} of authors who contributed equally${why}; Document Info has ${nb.notes.length}.`, fix);
  if (lim.authors) for (const n of nb.notes) if (n.members.length > lim.authors) add("warning", `${name} allows ${lim.authors} authors at most to have contributed equally${why}; ${n.mark} marks ${n.members.length}.`, fix);
  if (Array.isArray(lim.positions) && lim.positions.length) {
    // (the members one run at the start of the author list, co-first, or at its end, co-senior)
    const count = nb.authors.length, at = new Map(nb.authors.map((p, k) => [p.index, k]));
    for (const n of nb.notes) {
      const ks = n.members.map((i) => at.get(i)).sort((x, y) => x - y);
      const run = ks.every((k, j) => !j || k === ks[j - 1] + 1);
      const first = run && ks[0] === 0, last = run && ks[ks.length - 1] === count - 1;
      if (!((lim.positions.includes("first") && first) || (lim.positions.includes("last") && last))) {
        add("warning", `${name} marks equal contribution only for ${lim.positions.map((x) => (x === "first" ? "the first authors" : "the last authors")).join(" or ")}${why}; those marked ${n.mark} aren’t.`, fix);
      }
    }
  }
  if (policy.status === "general" && !journal.house && journal.key !== "general") add("note", `${name}’s own way of marking authors who contributed equally couldn’t be confirmed: the marks and note follow the General template’s (${nb.notes.map((n) => n.mark).join(", ")}).`, fix);
}

// c: {doc, journal (its public data), meta, references (the document's), placeholders (text that's
// only a placeholder), limits ({counts, limits, over}: app.js limitCheck), refStatus (a cited key's
// verified mark: refaudit.js status)}. Each issue: {severity:
// "error" | "warning" | "note", text, pos (where to go), fix ({key, label, pos?}), file}
export function checkDocument(c) {
  const { doc, journal, meta = {}, references = [], placeholders = new Set(), limits = null } = c;
  const issues = [];
  const add = (severity, text, extra = {}) => issues.push({ severity, text, ...extra });
  const name = journal.name;
  const spec = !journal.thesis ? journal.structure : null;
  const nums = computeNumbers(doc);

  // 1. The title, and placeholder text left (a hint a switch added, a template's starter line, a new
  // figure's "Figure caption.", a [bracketed] reminder)
  let title = "";
  doc.forEach((n) => { if (n.type === N.title) title = n.textContent.trim(); });
  if (!title) add("error", "The document has no title.", { pos: 1 });
  const BRACKET = /\[[^\]]{0,50}\b(link|insert|add|your|name|initials|xx+|tbd|todo)\b[^\]]{0,50}\]/i;
  // (not in a part the journal leaves out of its pages)
  const unused = spec ? [...sectionMarks(doc, spec)].filter(([, m]) => m.use === "unused").map(([at, m]) => [at, m.end]) : [];
  let found = 0;
  doc.descendants((n, pos) => {
    if (unused.some(([a, b]) => pos >= a && pos < b)) return false;
    if (!n.isTextblock || n.type === N.title || found >= 30) return !n.isTextblock;
    const t = n.textContent.trim();
    if (t && (placeholders.has(t) || BRACKET.test(t))) {
      found++;
      add("error", `Placeholder text left: ${quote(t)}`, { pos: pos + 1 });
    }
    return false;
  });

  // 2. The journal's limits: each part's count against it, and each figure legend's
  if (limits && limits.over) {
    const unit = Object.fromEntries(PARTS.map(([part, , , what]) => [part, what]));
    for (const o of limits.over) {
      if (o.part === "legend") continue;   // (each legend below)
      const approx = o.from === "unconfirmed";
      add(approx ? "warning" : "error", `${o.label}: ${o.count.toLocaleString()} ${unit[o.part] || ""}, over ${o.from === "document" ? "your" : `${name}’s`} limit of ${o.limit.toLocaleString()}${approx ? " (approximate: its page couldn't be read)" : ""}.${o.note ? ` ${o.note}` : ""}`,
        // (too many figures or tables: some can go to the supplement in one step)
        { fix: ["display", "figures", "tables"].includes(o.part) ? { key: "moveItems", label: "Move Some to the Supplement" } : { key: "wordCount", label: "Word Count" } });
    }
    const legendLimit = limits.limits && limits.limits.legend_words;
    if (legendLimit) {
      doc.descendants((n, pos) => {
        if (n.type !== N.figure) return true;
        const w = words(n.textContent);
        if (w > legendLimit.value) add(legendLimit.from === "unconfirmed" ? "warning" : "error",
          `${journal.label} ${nums.fig.get(n.attrs.id) || "?"}’s legend: ${w} words, over ${name}’s ${legendLimit.value}.`, { pos: pos + 1 });
        return false;
      });
    }
  }

  // 3. Its sections: required ones missing, names and order, empty ones; parts it doesn't use
  if (spec) {
    const plan = planSections(doc, spec);
    if (plan.missing.length) add("error", `${name} requires ${plan.missing.map((m) => quote(m.name)).join(", ")}.`, { fix: { key: "addSections", label: plan.missing.length === 1 ? "Add It" : "Add Them" } });
    if (plan.renames.length) add("warning", `Section names ${name} uses differently: ${plan.renames.map((r) => `${r.from.trim()} → ${r.to}`).join("; ")}.`, { fix: { key: "renameSections", label: "Rename" } });
    if (plan.order) add("warning", `Sections out of ${name}’s order (${plan.moved.map((m) => m.trim()).join(", ")}).`, { fix: { key: "orderSections", label: "Put in Order" } });
    if (plan.unused.length) add("note", `Kept, but left out of ${name}’s pages and the package: ${plan.unused.map((u) => u.trim()).join(", ")}.`);
  }
  // (front matter with rules of its own: a structured abstract's headings; the fewest words of a
  // significance statement, the number and length of highlights)
  if (spec) {
    const want = (spec.abstract || {}).headings || [];
    const ab = planAbstract(doc, want);
    if (want.length && ab.missing.length) add("warning", `${name} asks for a structured abstract (${want.join(", ")}); the abstract has no ${ab.missing.join(", ")}.`, { fix: { key: "abstractHeadings", label: "Add the Headings" } });
    if (!want.length && ab.hidden.length) add("note", `The abstract’s headings (${ab.hidden.join(", ")}) are kept, but left out for ${name}, which prints the abstract as one paragraph.`);
    for (const is of partIssues(doc, spec, name)) add("error", is.text, { pos: is.pos });
  }
  // (the statements entered once, Layout ▸ Statements: put under this journal's headings, in its form)
  if (meta.statements) {
    const todo = planStatements(doc, meta, spec, journal.statements || {}).filter((st) => ["add", "replace", "append"].includes(st.how));
    if (todo.length) {
      add("warning", `The statements entered in Layout ▸ Statements aren’t in the document as ${name} has them: ${todo.map((st) => st.name).join(", ")}.`,
        { fix: { key: "statements", label: "Put Them In" } });
    }
  }
  for (const s of sectionsOf(doc)) {
    if (s.end === s.pos + s.node.nodeSize && !["references", "declarations"].includes(s.kind)) add("warning", `${quote(s.name.trim())} has nothing under it.`, { pos: s.pos + 1 });
  }
  // (the CRediT block: roles ticked for every author; offered beside contributions typed as text,
  // or made from roles typed one a line, where the journal has it by default: creditblock.js)
  if (!journal.thesis && !journal.letter) {
    const credit = findCredit(doc);
    const authors = Array.isArray(meta.authors) ? meta.authors : [];
    const sys = ((journal.statements || {}).credit || {}).system;
    if (credit.length && authors.length) {
      const roles = rolesOf(meta);
      const none = authors.filter((_, i) => !roles[i].length);
      if (none.length === authors.length) add("warning", "No CRediT roles are ticked: the Author contributions print nothing.", { pos: credit[0].pos });
      else if (none.length) add("warning", `No CRediT role ticked for ${none.map((a) => creditName(a)).join(", ")}.`, { pos: credit[0].pos });
      if (sys === "other") add("note", `${name} asks for its own contribution categories, not CRediT roles: the CRediT statement prints as it is.`, { pos: credit[0].pos });
    }
    if (!credit.length && creditByDefault(journal)) {
      const plan = creditPlan(doc, placeholders);
      if (plan.how === "typed") {
        const typed = typedCredit(doc, meta);
        add("note", typed ? "The Author contributions are CRediT roles typed as text: a CRediT block can keep them as ticks, worded for each journal."
          : `The Author contributions are typed. A CRediT block beside them makes the statement from ticked roles, worded as ${name} asks (the typed text stays).`,
        { pos: plan.sec.pos + 1, fix: typed ? { key: "creditFromTyped", label: "Make a CRediT Block" } : { key: "insertCredit", label: "Add a CRediT Block" } });
      } else if (plan.how === "insert") add("note", "The Author contributions are empty: a CRediT block makes them from each author’s ticked roles.", { pos: plan.sec.pos + 1, fix: { key: "insertCredit", label: "Add a CRediT Block" } });
    }
  }

  // 4. Document Info: the authors (where the journal prints them from there), the corresponding
  // author, keywords and running head
  if (!journal.thesis) {
    const inText = !!(journal.look || {})["authors-in-text"];
    const authors = Array.isArray(meta.authors) ? meta.authors : [];
    const typed = typedAuthors(doc);
    if (!inText && !authors.length) add("error", `No authors in Document Info: ${name} prints them from there.`, { fix: typed ? { key: "readAuthors", label: "Read the Typed Lines" } : { key: "docInfo", label: "Document Info…" } });
    // (under a title, the pages and exports leave the typed lines out, so they don't print twice: pandoc.js typedAuthorsOut)
    const underTitle = doc.firstChild && doc.firstChild.type === N.title;
    if (!inText && authors.length && typed && underTitle) add("note", `The authors are typed under the title too. The pages and exports leave those lines out, as ${name} prints the authors from Document Info.`, { pos: typed.from + 1, fix: { key: "removeTypedAuthors", label: "Remove the Typed Lines" } });
    if (!inText && authors.length && typed && !underTitle) add("warning", "The authors are typed at the top too, so they’d show twice.", { pos: typed.from + 1, fix: { key: "removeTypedAuthors", label: "Remove the Typed Lines" } });
    // (a template with the authors in the text: the block under the title, made from Document Info,
    // which reads typed lines in once: authorblock.js; Read the Typed Lines isn't needed for it)
    const block = findBlock(doc);
    if (authorsInText(journal) && !block) {
      add("warning", typed ? `${name} prints the authors under the title, made from Document Info; these are typed.` : `${name} prints the authors under the title, made from Document Info.`,
        { ...(typed ? { pos: typed.from + 1 } : {}), fix: { key: "liveAuthors", label: typed ? "Make Them from Document Info" : "Put Them In" } });
    }
    if (authorsInText(journal) && block && blockMisplaced(doc)) add("warning", "The authors are under the abstract; they print straight under the title.", { pos: block.pos, fix: { key: "placeAuthorBlock", label: "Move Them Up" } });
    if (inText && block && !authors.length) add("error", "No authors in Document Info: the author block under the title is empty.", { pos: block.pos, fix: { key: "docInfo", label: "Document Info…" } });
    if (authors.length && !authors.some((a) => a.corresponding === true || a.corresponding === "true")) add("warning", "No corresponding author marked in Document Info.", { fix: { key: "docInfo", label: "Document Info…" } });
    // (an affiliation no author has isn't printed)
    const nb = numbering(meta), affs = Array.isArray(meta.affiliations) ? meta.affiliations : [];
    if (nb.unused.length) add("note", `${nb.unused.length === 1 ? "An affiliation" : `${nb.unused.length} affiliations`} in Document Info ${nb.unused.length === 1 ? "isn’t" : "aren’t"} printed, as no author has ${nb.unused.length === 1 ? "it" : "them"}: ${nb.unused.map((k) => `“${affs[k].name}”`).join(", ")}.`, { fix: { key: "docInfo", label: "Document Info…" } });
    equalChecks(journal, meta, name, add);
  }
  if (spec && spec.keywords) {
    const n = Array.isArray(meta.keywords) ? meta.keywords.length : 0;
    const { min, max } = spec.keywords;
    if ((min && n < min) || (max && n > max)) add("error", `${name} asks for ${min && max ? `${min}–${max}` : max ? `up to ${max}` : `at least ${min}`} keywords; Document Info has ${n}.`, { fix: { key: "docInfo", label: "Document Info…" } });
  }
  // (the running title: Document Info's Short title, else its whole running head, an older document's)
  if (spec && spec.running_title) {
    const rt = runningTitle(meta), most = spec.running_title.chars;
    const what = rt.field === "running-head" ? "The running head" : "The short title";
    if (!rt.text) add("error", `${name} asks for a short title (running title) of ${most} characters at most.`, { fix: { key: "shortTitle", label: "Add a Short Title…" } });
    else if (shortLength(rt.text) > most) add("error", `${what} has ${shortLength(rt.text)} characters; ${name}’s limit is ${most}.`, { fix: { key: "shortTitle", label: "Document Info…" } });
  }
  if (!journal.thesis && headFromTitle(journal, meta)) {
    add("note", "The running head at the top of each page uses the title’s first words: add a Short title in Document Info.", { fix: { key: "shortTitle", label: "Add a Short Title…" } });
  }
  // (a template with the authors typed in the text takes the running head's author from Document Info)
  if (!journal.thesis && (journal.look || {})["running-head"] && !meta["running-head"] && !(Array.isArray(meta.authors) && meta.authors.length)) {
    add("note", "The running head at the top of each page has no author: it takes the first author from Document Info, which has none.", { fix: { key: "docInfo", label: "Document Info…" } });
  }

  // 5. The abstract: there, and where the journal takes it from
  const box = abstractBox(doc), section = abstractSection(doc);
  const wantsSection = !!(journal.look || {})["abstract-section"];
  if ((!box || box.empty) && !(section && section.paragraphs.length)) add("error", "The document has no abstract.", { fix: { key: "insertAbstract", label: "Add One" } });
  else if (!wantsSection && section && section.paragraphs.length && (!box || box.empty)) add("warning", `The abstract is a section; ${name} takes it from the abstract box.`, { pos: section.from + 1, fix: { key: "abstractIntoBox", label: "Move It" } });
  else if (wantsSection && box && !box.empty && !section) add("warning", `${name} has the abstract as a section.`, { fix: { key: "abstractIntoSection", label: "Make It a Section" } });

  // 6. Figures: wider than the journal allows (re-export from mosaic), alt text where it's required.
  // A journal that takes any size within its page's text area (figure_any_width: bioRxiv, chosen
  // 2026-11-16) has its widths only as presets: just a figure wider than its limit (bioRxiv:
  // 180 mm, printed scaled to the 177.8 mm text width) or deeper than the text is warned about, and a
  // width between the presets is fine
  const widths = Object.entries(journal.figure_widths_mm || {}).sort((a, b) => b[1] - a[1]);
  const anySize = !!journal.figure_any_width, tooBig = anySize ? "warning" : "error";
  const most = journal.figure_max_width_mm || (widths.length ? widths[0][1] : null);
  doc.descendants((n, pos) => {
    if (n.type !== N.figure) return true;
    const a = n.attrs;
    const label = `${journal.label} ${nums.fig.get(a.id) || "?"}`;
    const shown = (a.width || 0) - (a.cropLeft || 0) - (a.cropRight || 0);
    if (most && shown > most + 0.5) add(tooBig, anySize
      ? `${label} is ${Math.round(shown)} mm wide; ${name} takes figures of any size up to ${most} mm wide. Re-export it from mosaic.`
      : `${label} is ${Math.round(shown)} mm wide; ${name}’s widest is ${widths[0][1]} mm (${widths[0][0]}). Re-export it from mosaic.`, { pos: pos + 1, file: a.original || "", fix: { key: "figureFit", label: "Figure Sizes" } });
    // (deeper than the journal's page takes a figure)
    const depth = (a.height || 0) - (a.cropTop || 0) - (a.cropBottom || 0);
    if (journal.figure_depth_mm && depth > journal.figure_depth_mm + 0.5) add(tooBig, `${label} is ${Math.round(depth)} mm deep; ${name} takes figures up to ${journal.figure_depth_mm} mm deep${anySize ? " (its page’s text height)" : ""}.`, { pos: pos + 1, file: a.original || "", fix: { key: "figureFit", label: "Figure Sizes" } });
    if (journal.thesis && !a.alt) add("error", `${label} has no alt text (an accessible PDF needs it).`, { pos: pos + 1, fix: { key: "alt", label: "Add Alt Text", pos } });
    else if ((journal.submission || {}).alt_text && !a.alt) add("error", `${label} has no alt text (${name} asks for it under each figure legend).`, { pos: pos + 1, fix: { key: "alt", label: "Add Alt Text", pos } });
    return false;
  });
  // Figures from mosaic: their panel labels in the journal's look (c.labels: app.js labelStates, from
  // journalfigs.py; the journal's copy of each one's mosaic document where its own file has another's)
  const ls = c.labels;
  if (ls && (ls.figures || []).length) {
    const byId = new Map(ls.figures.map((f) => [f.id, f]));
    let off = 0, at = null;
    const edited = new Set();
    doc.descendants((n, pos) => {
      if (n.type !== N.figure) return true;
      const f = byId.get(n.attrs.id);
      if (!f) return false;
      const shows = n.attrs.journalCopy || "";
      if ((f.needs === true && shows !== f.copy) || (f.needs === false && shows !== "") || (!journal.mosaic_name && shows)) {
        off++;
        if (at == null) at = pos + 1;
      }
      if (f.needs === true && shows === f.copy && f.state === "edited") edited.add(baseName(f.copy));
      return false;
    });
    if (off) add("warning", journal.mosaic_name
      ? `${off} figure${off === 1 ? "" : "s"} from mosaic ${off === 1 ? "has" : "have"} panel labels not in ${name}’s style.`
      : `${off} figure${off === 1 ? " shows" : "s show"} another journal’s copy, not your own file.`, { pos: at, fix: { key: "relabelFigures", label: "Relabel" } });
    for (const file of edited) add("note", `${file} was changed after prose made it, so prose leaves it as it is.`);
    if (!ls.mosaic) add("note", "mosaic’s command line wasn’t found (or is older than its --journal option), so prose can’t check or relabel the figures’ panel labels.");
  }
  // Figures placed as an exported PDF with their mosaic document beside them (c.linkable: mosaicfigs.js):
  // linked to the document, they follow it as mosaic saves it
  const links = c.linkable || [];
  if (links.length) {
    const docs = [...new Set(links.map((f) => baseName(f.mosaic)))];
    const one = links.length === 1;
    add("note", `${one ? "A figure is placed from an exported PDF whose mosaic document is" : `${links.length} figures are placed from exported PDFs whose mosaic document${docs.length === 1 ? " is" : "s are"}`} beside ${one ? "it" : "them"} (${docs.join(", ")}). Linked to the mosaic document, ${one ? "it follows" : "they follow"} it each time mosaic saves it.`,
      { pos: links[0].pos + 1, fix: { key: "linkMosaic", label: links.length === 1 ? "Link It" : "Link Them" } });
  }
  // (Extended Data, where the journal has it: its figures and tables numbered as such, under an
  // "Extended Data" heading, set so, or in the Supplementary Information; else those the text names)
  if (formsOf(journal).extended) {
    const placed = nums.efig.size + nums.etbl.size;
    const supp = placed || supplementFigureCount(doc) || supplementaryFigures(doc).size;
    if (supp > 10) add(placed ? "error" : "warning", placed
      ? `${name} takes 10 Extended Data figures and tables at most; this document has ${supp}.`
      : `${name} allows 10 Extended Data figures; this document names ${supp} supplementary figures.`);
  }

  // (a journal with no Extended Data of its own: what's under a heading naming Extended Data, or set
  // so, is numbered with its supplementary figures and tables; said, with what they'll be called)
  if (!((journal.supplement || {}).extended)) {
    const ed = [];
    doc.descendants((n, pos) => {
      if ((n.type.name === "figure" || n.type.name === "table_figure") && n.attrs.id && nums.partOf.get(n.attrs.id) === "extended") ed.push({ id: n.attrs.id, pos });
      return !n.isTextblock;
    });
    if (ed.length) {
      const labels = ed.map((x) => itemLabel(x.id, nums)).filter(Boolean);
      const shown = labels.length > 6 ? `${labels.slice(0, 5).join(", ")} … ${labels[labels.length - 1]}` : labels.join(", ");
      add("note", `${name} has no Extended Data: the ${ed.length === 1 ? "item" : `${ed.length} items`} under an Extended Data heading or set so ${ed.length === 1 ? "is" : "are"} numbered with its supplementary ones (${shown}).`, { pos: ed[0].pos + 1 });
    }
  }

  // 6a'. Legend labels set by hand (legendlabels.js): printed as set, not the journal's; references
  // to the item still say the journal's
  {
    const own = ownLabels(doc);
    const items = own.filter((o) => o.what === "label"), panels = own.filter((o) => o.what === "panel");
    for (const o of items.slice(0, 12)) {
      const auto = itemLabel(o.id, nums) || "This item";
      add("note", o.off ? `${auto}’s legend label is taken out by hand: its legend prints with none (references to it still say “${auto}”).`
        : `${auto}’s legend label is set by hand: it prints “${o.text}” (references to it still say “${auto}”).`, { pos: o.pos + 1 });
    }
    if (panels.length) {
      const what = [...new Set(panels.map((o) => itemLabel(o.id, nums)).filter(Boolean))];
      add("note", `${panels.length === 1 ? "A panel label is" : `${panels.length} panel labels are`} set by hand or taken out${what.length ? ` (${what.slice(0, 6).join(", ")})` : ""}: printed as set, whatever the journal’s style.`, { pos: panels[0].pos });
    }
  }

  // 6b. The Supplementary Information: items the main text never refers to, figures and tables out
  // of the order the main text first refers to them, what some journals ask of its legends
  const supp = supplementOf(doc);
  if (supp && !supp.linked) {
    const si = supplementIssues(doc, nums);
    for (const it of si.unreferenced.slice(0, 12)) add("warning", `${it.label} isn’t referred to in the main text.`, { pos: it.pos + 1 });
    const words = { sfig: "figures", efig: "Extended Data figures", stbl: "tables", etbl: "Extended Data tables", sdata: "data files" };
    for (const kind of Object.keys(si.outOfOrder)) add("warning", `The supplement’s ${words[kind]} aren’t in the order the main text first refers to them.`, { fix: { key: "orderSupplement", label: "Put in Order", kind } });
    // (each supplementary figure's legend says which main figure it goes with, where the journal's
    // file asks it: supplement.legend_link, Cell's "related", The Plant Cell's "supports")
    const link = (journal.supplement || {}).legend_link;
    if (link) {
      const said = /\b(supports?|related to)\s+(fig\.?|figure)\s*\d/i;
      const silent = listItems(doc, nums).filter((i) => i.kind === "fig" && !said.test(i.text));
      if (silent.length) add("note", `${name} asks each supplementary figure’s legend to say which main figure it ${link === "related" ? "is related to (“…, related to Figure 1”)" : "supports (“Supports Figure 1”)"}: ${silent.slice(0, 6).map((i) => i.label).join(", ")}${silent.length > 6 ? "…" : ""}.`, { pos: silent[0].pos + 1 });
    }
  }

  // 7. Citations and cross-references: each with something to point to
  const refIds = new Set(references.map((r) => r.id));
  const missing = new Map();
  const dangling = [];
  doc.descendants((n, pos) => {
    if (n.type === N.citation) for (const k of n.attrs.keys) if (!refIds.has(k) && !missing.has(k)) missing.set(k, pos);
    if (n.type === N.xref) {
      const t = n.attrs.target, kind = idKind(t);
      // (a figure or table: numbered as whatever kind it is now, a supplementary one under a heading)
      const map = nums.kindOf.has(t) ? nums[nums.kindOf.get(t)] : kind === "sfig" ? (nums.sfig.has(t) ? nums.sfig : nums.efig) : kind === "snote" ? nums.sec : nums[kind];
      if (map && !map.has(t)) dangling.push(pos);
    }
    return true;
  });
  for (const [k, pos] of missing) add("error", `A citation with no reference: ${k}.`, { pos, fix: { key: "citationSources", label: "Sources…" } });
  // (figures, tables and equations that are gone: their references together, each standing for the
  // item that has the number it had, else ??; Point Them… points them at the one chosen, lostrefs.js)
  const lost = lostReferences(doc, nums);
  const grouped = new Set(lost.flatMap((g) => g.positions));
  const howMany = (g) => (g.count === 1 ? "A cross-reference" : `${g.count} cross-references`);
  for (const g of lost) {
    const repoint = { fix: { key: "repointRefs", label: "Point Them…" } };
    const what = g.kind.endsWith("tbl") ? "table" : g.kind.endsWith("eq") ? "equation" : "figure";
    if (g.standing) add("warning", `${howMany(g)} to a ${what} that’s gone: ${g.count === 1 ? "it shows" : "they show"} ${g.shows}, the number it had.`, { pos: g.pos, ...repoint });
    // (deleted here: ?? until a figure is put in its place, never the one that renumbered into its number)
    else if (g.deleted) add("error", `${howMany(g)} to a ${what} you deleted: ${g.count === 1 ? "it shows" : "they show"} ?? until a ${what} is put in its place.`, { pos: g.pos, ...repoint });
    else add("error", `${howMany(g)} to something no longer in the document (${g.count === 1 ? "it shows" : "they show"} ??).`, { pos: g.pos, ...repoint });
  }
  for (const pos of dangling.filter((p) => !grouped.has(p)).slice(0, 20)) add("error", "A cross-reference to something no longer in the document (it shows ??).", { pos });
  const cited = new Set();
  doc.descendants((n) => { if (n.type === N.citation) for (const k of n.attrs.keys) cited.add(k); return true; });
  const thin = references.filter((r) => cited.has(r.id) && (!r.title || !r.issued)).map((r) => r.id);
  if (thin.length) add("warning", `References missing their title or year, which the reference list would show as gaps: ${thin.slice(0, 8).join(", ")}${thin.length > 8 ? "…" : ""}.`);

  // 7b. The references' health (References ▸ Check References, refcheck.py): its last results for
  // what's cited now; not run yet, said so
  {
    const cited = new Set();
    doc.descendants((n) => { if (n.type === N.citation) for (const k of n.attrs.keys) cited.add(k); return true; });
    const fix = { key: "checkReferences", label: "Check References" };
    if (cited.size && !c.refHealth) {
      add("note", "The references haven't been checked: retracted papers, preprints since published, missing DOIs, the same paper twice.", { fix });
    } else if (c.refHealth) {
      const who = (k) => { const r = (c.references || []).find((x) => x.id === k); const a = ((r && r.author) || [])[0] || {}; return a.family || a.literal || k; };
      const now = c.refHealth.issues.filter((is) => !is.fixed && (is.key ? cited.has(is.key) : (is.keys || []).some((k) => cited.has(k))));
      const of = (kind) => now.filter((is) => is.kind === kind);
      if (of("retracted").length) add("error", `Cites ${of("retracted").length === 1 ? "a retracted paper" : `${of("retracted").length} retracted papers`}: ${of("retracted").map((is) => who(is.key)).join(", ")} (the Retraction Watch database).`, { fix });
      if (of("concern").length) add("warning", `Cites ${of("concern").length === 1 ? "a paper" : "papers"} with an expression of concern: ${of("concern").map((is) => who(is.key)).join(", ")}.`, { fix });
      if (of("published").length) add("note", `${of("published").length === 1 ? "A preprint cited has" : `${of("published").length} preprints cited have`} since been published: ${of("published").map((is) => who(is.key)).join(", ")}.`, { fix });
      if (of("doi").length) add("note", `${of("doi").length} reference${of("doi").length === 1 ? " has" : "s have"} no DOI that Crossref has one for.`, { fix });
      if (of("duplicate").length) add("note", `${of("duplicate").length === 1 ? "A paper is" : `${of("duplicate").length} papers are`} among the references twice.`, { fix });
    }
  }

  // 7c. The references' details (Check References' details pass, refaudit.js): each cited reference not
  // verified against its source, counted and named, as the export check lists them. c.refStatus: the
  // audit's word for a key ("verified", "changed", "unverified"), once it has read the references;
  // c.refMark (optional): how its mark was earned (refaudit.mark_view: "how", "old", "olderRules", "foundUnconfirmed", "evidenceHeld"), so the
  // count says which marks are of the first format or older rules and which verified ones rest on a person's check
  if (typeof c.refStatus === "function") {
    const cited = new Set();
    doc.descendants((n) => { if (n.type === N.citation) for (const k of n.attrs.keys) cited.add(k); return true; });
    const keys = references.filter((r) => cited.has(r.id)).map((r) => r.id);
    const not = keys.filter((k) => c.refStatus(k) !== "verified");
    const mark = (k) => (typeof c.refMark === "function" && c.refMark(k)) || {};
    if (not.length) {
      const changed = not.filter((k) => c.refStatus(k) === "changed").length;
      const old = not.filter((k) => mark(k).old).length;
      const older = not.filter((k) => mark(k).olderRules).length;
      const found = not.filter((k) => mark(k).foundUnconfirmed).length;
      const held = not.filter((k) => (mark(k).evidenceHeld || []).length || c.refStatus(k) === "evidence-held").length;
      const why = [changed ? `${changed} changed since ${changed === 1 ? "it was" : "they were"} verified` : "",
        old ? `${old} with a mark made before every printed detail had to be confirmed` : "",
        older ? `${older} with a mark made under older checking rules` : "",
        // (a DOI an app found: confirmed in the library app, never here: refaudit.js)
        found ? `${found} with a DOI an app found that nobody has confirmed: confirm ${found === 1 ? "it" : "each"} in your library app (archive ▸ Review DOIs Found by Title)` : "",
        // (a hold from the paper's PDF or the publisher's page: settled in archive, where the PDF is: refaudit.js)
        held ? `${held} held by a check of the paper’s PDF or the publisher’s page in archive: settle ${held === 1 ? "it" : "each"} there, or set ${held === 1 ? "it" : "each"} aside in Check References after checking the source` : ""].filter(Boolean).join("; ");
      add("error", `${not.length} of the ${keys.length} cited references ${not.length === 1 ? "isn’t" : "aren’t"} verified against ${not.length === 1 ? "its" : "their"} source${why ? ` (${why})` : ""}: ${not.slice(0, 8).join(", ")}${not.length > 8 ? "…" : ""}. A reader would see ${not.length === 1 ? "it" : "them"} as ${not.length === 1 ? "it is" : "they are"}.`,
        { fix: { key: "checkReferences", label: "Check References" } });
    }
    // (verified, but resting on a person: said, never an error)
    const byPerson = keys.filter((k) => c.refStatus(k) === "verified" && ["hand", "audit+hand"].includes(mark(k).how));
    if (byPerson.length) {
      const part = byPerson.filter((k) => mark(k).how === "audit+hand").length, hand = byPerson.length - part;
      add("note", `${byPerson.length} of the verified references rest on a person’s check against the source${part && hand ? ` (${part} for details the registry doesn’t give, ${hand} by hand)` : (hand ? " (by hand: no registry knows them)" : " (details the registry doesn’t give)")}: ${byPerson.slice(0, 8).join(", ")}${byPerson.length > 8 ? "…" : ""}.`,
        { fix: { key: "checkReferences", label: "Check References" } });
    }
  }

  // 7d. A cover letter: its highlighted paragraphs still to write, and what its journal asks a
  // letter to cover (journals.py COVER_LETTER)
  if (c.letter) {
    let todo = 0, at = null;
    doc.descendants((n, pos) => {
      if (n.isText && n.marks.some((m) => m.type.name === "highlight") && /^\[.*\]$/.test(n.text.trim())) { todo++; if (at === null) at = pos; }
      return true;
    });
    if (todo) add("warning", `${todo} highlighted paragraph${todo === 1 ? "" : "s"} still to write in the letter.`, { pos: at });
    const spec = c.letter.journal && c.letter.journal.cover_letter;
    if (spec && spec.points && spec.points.length) add("note", `${c.letter.journal.name} asks a cover letter to cover: ${spec.points.map((p) => p.replace(/\s*\(.*\)$/, "")).join("; ")}.`);
    if (spec && spec.reviewers === "form") add("note", `${c.letter.journal.name} takes suggested and excluded reviewers in its submission form, not the letter.`);
    if (!c.letter.letterhead) add("warning", "The letterhead has no name: File ▸ Your Details….", { fix: { key: "yourDetails", label: "Your Details…" } });
  }

  // 7c. Species and gene names not in italics (italics.js)
  if (c.italics) {
    const left = planItalics(doc, c.italics);
    if (left.length) {
      const names = [...new Set(left.map((f) => f.text.replace(/\u00A0/g, " ")))];
      add("warning", `${left.length} species or gene name${left.length === 1 ? " isn't" : "s aren't"} in italics: ${names.slice(0, 5).join(", ")}${names.length > 5 ? "…" : ""}.`,
        { pos: left[0].from, fix: { key: "italicize", label: "Italicize" } });
    }
  }

  // 8a. Table notes: a marker whose note was deleted; a table linked to a file still showing R's
  // tracked changes is fine (they're for co-authors to see)
  {
    let lost = 0, at = null;
    doc.descendants((n, pos) => {
      if (n.type !== N.table_figure) return true;
      const { missing } = tableNotes(n);
      if (missing.length) { lost += missing.length; if (at === null) at = pos + 1; }
      return false;
    });
    if (lost) add("warning", `${lost} table-note marker${lost === 1 ? " has" : "s have"} no note (the note was deleted): delete the marker, or write the note with Table ▸ Note.`, { pos: at });
  }

  // 8b. Abbreviations: used with no definition; definitions typed out in the text (prose spells each
  // out where it's first used, once taken in)
  if (c.abbreviations) {
    const missing = undefinedAbbreviations(doc, c.abbreviations);
    if (missing.length) add("note", `Abbreviations used with no definition: ${missing.slice(0, 10).map((m) => m.short).join(", ")}${missing.length > 10 ? "…" : ""}.`, { pos: missing[0].pos, fix: { key: "abbreviations", label: "Define…" } });
    let typed = 0, firstAt = null;
    doc.descendants((n, pos) => {
      if (n.type === N.title) return false;
      if (!n.isTextblock) return true;
      const found = definitionsIn(n.textContent);
      if (found.length && firstAt === null) firstAt = pos + 1;
      typed += found.length;
      return false;
    });
    if (typed) add("note", `${typed} abbreviation${typed === 1 ? " is" : "s are"} defined by hand in the text (“long form (SHORT)”): prose can spell ${typed === 1 ? "it" : "each"} out where it's first used instead.`, { pos: firstAt, fix: { key: "takeInAbbreviations", label: "Let prose Do It" } });
  }

  // 8a. The house style: P values, units, ranges, small numbers… not in the journal's way
  if (journal.house_style) {
    const fixes = planHouse(doc, journal.house_style);
    if (fixes.length) add("warning", `Not in ${name}’s house style: ${describeHouse(fixes)}.`, { pos: fixes[0].from, fix: { key: "houseStyle", label: "Put in Style" } });
  }
  // 8b. Legends' panel letters not in the journal's way (Nature's "a,", Cell's "(A)")
  if (journal.legends) {
    const fixes = planLegends(doc, journal.legends);
    if (fixes.length) add("warning", `Panel letters not written ${name}’s way (“${panelExample(journal.legends)}”): ${describeLegends(fixes)}.`, { pos: fixes[0].from, fix: { key: "legends", label: "Put in Style" } });
  }

  // 8c. Legends' prompts left unfilled (they never print), and legends that don't describe the panels
  // their figure prints, where its labels were read (panels.js)
  const figName = (id) => itemLabel(id, nums) || `${journal.label || "Figure"} ?`;
  const prompts = promptsLeft(doc);
  if (prompts.length) {
    const byFig = new Map();
    doc.descendants((n, pos) => {
      if (n.type !== N.figure) return !n.isTextblock;
      const mine = prompts.filter((p) => p.pos > pos && p.pos < pos + n.nodeSize);
      if (mine.length) byFig.set(n.attrs.id, mine);
      return false;
    });
    const list = [...byFig].map(([id, ps]) => `${figName(id)} (${ps.map((p) => (p.kind === "title" ? "title" : panelName(p.panel, journal.legends || undefined))).join(", ")})`);
    add("error", `Legend prompts still to fill in (they don’t print, so these legends would go without them): ${list.join("; ")}.`, { pos: prompts[0].pos });
  }
  doc.descendants((n, pos) => {
    if (n.type !== N.figure) return !n.isTextblock;
    const diff = compareLegend(n);
    if (!diff) return false;
    const names = (keys) => keys.map((k) => panelName(k, journal.legends || undefined));
    const and = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : xs[0]);
    if (diff.extra.length) add("warning", `${figName(n.attrs.id)}’s legend describes panel${diff.extra.length === 1 ? "" : "s"} ${and(names(diff.extra))}, which the figure doesn’t have.`, { pos: pos + 2 });
    if (diff.missing.length) add("warning", `${figName(n.attrs.id)}’s legend doesn’t describe panel${diff.missing.length === 1 ? "" : "s"} ${and(names(diff.missing))}, which the figure has.`, { pos: pos + 2 });
    return false;
  });

  // 8d. Figure references to panels their figure doesn't have ("Fig. 2k", Figure 2 has a–h), where
  // the figure's labels were read (panelrefs.js): each with Go To
  for (const m of missingPanels(doc, nums)) {
    // (the letters in the case the journal's references have them)
    const up = (((journal.figure_refs || {}).panels || {}).case) === "upper";
    const kased = (t) => (up ? t.replace(/[a-z](?![ivx]*\))/g, (c) => c.toUpperCase()) : t);
    const ps = m.missing.map(kased);
    add("warning", `${m.text} refers to panel${ps.length === 1 ? "" : "s"} ${ps.join(", ")}, which ${figName(m.id)} doesn’t have (its panels: ${kased(m.has)}).`, { pos: m.pos });
  }

  // 8. Mentions of placed figures that aren't linked to them (they wouldn't renumber), and typed
  // figure references not in the journal's form: Put in Form does both
  const refs = planDoc(doc, contextFor(doc, journal));
  if (refs.linked || refs.rewritten) {
    const l = refs.linked, r = refs.rewritten;
    const unlinked = l === 1 ? "1 mention of a placed figure isn’t linked to it, so it won’t renumber" : `${l} mentions of placed figures aren’t linked to them, so they won’t renumber`;
    const form = `${r} typed figure reference${r === 1 ? " isn’t" : "s aren’t"} in ${name}’s form`;
    const text = l && r ? `${unlinked}; ${form}.` : l ? `${unlinked}.` : `${form}.`;
    const first = Math.min(...refs.ops.map((o) => (o.from !== undefined ? o.from : o.at)));
    add("warning", text, { pos: first, fix: { key: "convertRefs", label: "Put in Form" } });
  }

  // 8b. Highlights and coloured text left in (easily forgotten): journals print them as they are
  for (const [type, what, key, label] of [[schema.marks.highlight, "Highlighted text", "removeHighlights", "Remove Highlights"],
    [schema.marks.color, "Coloured text", "removeColors", "Remove Colours"]]) {
    let runs = 0, at = null, inRun = false;
    doc.descendants((nd, pos) => {
      if (nd.isTextblock) inRun = false;
      if (!nd.isText) return true;
      const has = !!type.isInSet(nd.marks);
      if (has && !inRun) { runs++; if (at == null) at = pos; }
      inRun = has;
      return false;
    });
    if (runs) add("warning", `${what} left in (${runs} place${runs === 1 ? "" : "s"}): it goes to the journal as it is.`, { pos: at, fix: { key, label } });
  }

  // 9. Tracked changes and comments: the package's copy is clean
  let changes = 0;
  doc.descendants((nd) => { if (nd.marks.some((m) => m.type.name === "insertion" || m.type.name === "deletion")) changes++; return true; });
  const comments = c.commentCount || 0;
  if (changes || comments) add("note", `${changes ? "Tracked changes" : ""}${changes && comments ? " and " : ""}${comments ? `${comments} comment${comments === 1 ? "" : "s"}` : ""}: the package’s manuscript accepts the changes and leaves comments out; your document keeps them.`);
  // (comments whose words were deleted, kept beside where they were: comments.js; each with Go To)
  for (const d of c.detachedComments || []) {
    add("warning", `A comment${d.author ? ` from ${d.author}` : ""} ${d.text ? `lost its words (${quote(d.text)} was deleted)` : "is on no words"}: attach it to other words (select them, then Attach to Selection on its card) or delete it.`, { pos: d.pos });
  }
  // (to-dos still open, ticked on their comments: todos.js; each with Go To and Done)
  issues.push(...todoIssues(c.openTodos));

  const order = { error: 0, warning: 1, note: 2 };
  return issues.sort((a, b) => order[a.severity] - order[b.severity]);
}
