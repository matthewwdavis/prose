// Citations side by side joined into one (Matthew, 10 Dec 2026). Papers cited one at a time (archive's
// Cite in prose, a drop from archive, the picker clicked once per paper) used to land as separate
// citations next to each other, drawn "123" or "(Smith, 2020)(Jones, 2021)". A citation put in right
// next to another (nothing between them, or only spaces) now joins it, and so do neighbours already in
// a document when it's opened: one citation of all their papers, which the journal's style then draws
// grouped ("1–3", "(Smith, 2020; Jones, 2021)"), and every export, the reference list and archive's
// links see as one. Each paper's own text (a page) stays with it (citeforms.js each).
//
// It's an edit like any other citation edit: ⌘Z takes it back, Track Changes tracks it. Only
// citations "In Brackets" with the same marks (comments) join; one with a tracked insertion or
// deletion stays as it is. The switch: the citation's right-click menu, Join Citations Side by
// Side (settings.joinCitations, per document; the notice's Keep Separate turns it off too).

import { formOf, eachOf } from "./citeforms.js";

const TRACKED = new Set(["insertion", "deletion", "modification"]);

// A citation that can join its neighbour: in brackets, not part of a tracked change
function joinable(node) {
  if (!node || node.type.name !== "citation" || !(node.attrs.keys || []).length) return false;
  if (formOf(node.attrs).form !== "normal") return false;
  return !node.marks.some((m) => TRACKED.has(m.type.name));
}

const sameMarks = (a, b) => a.marks.length === b.marks.length && a.marks.every((m, i) => m.eq(b.marks[i]));
const blank = (node) => node.isText && /^\s*$/.test(node.text) && !node.marks.some((m) => TRACKED.has(m.type.name));

// One paper's text before and after it inside a citation (i: its place)
function partsOf(attrs) {
  const keys = attrs.keys || [];
  const { prefix, suffix } = formOf(attrs);
  const each = eachOf(attrs) || {};
  return keys.map((k, i) => ({
    key: k,
    prefix: i === 0 ? prefix : (each[k] || {}).prefix || "",
    suffix: i === keys.length - 1 ? suffix : (each[k] || {}).suffix || "",
  }));
}

// The attrs of the one citation these join into, or null when they can't (the same paper twice with
// its own text: which to keep isn't clear). The first's text before, the last's after; between, each
// paper's own
export function joinedAttrs(nodes) {
  const parts = [];
  for (const n of nodes) {
    for (const p of partsOf(n.attrs)) {
      const had = parts.find((q) => q.key === p.key);
      if (!had) { parts.push(p); continue; }
      if (p.prefix || p.suffix) return null;
    }
  }
  const keys = parts.map((p) => p.key);
  const each = {};
  parts.forEach((p, i) => {
    const prefix = i > 0 ? p.prefix : "", suffix = i < parts.length - 1 ? p.suffix : "";
    if (prefix || suffix) each[p.key] = { prefix, suffix };
  });
  return {
    ...nodes[0].attrs, keys, form: "normal",
    prefix: parts[0].prefix, suffix: parts[parts.length - 1].suffix,
    each: Object.keys(each).length ? each : null,
  };
}

// The runs of citations side by side in [from, to]: [{from, to, nodes, first}] (first: the first's position)
export function neighbourRuns(doc, from = 0, to = doc.content.size) {
  const runs = [];
  doc.nodesBetween(from, to, (block, bpos) => {
    if (!block.inlineContent) return true;
    let run = null, gap = [];   // (gap: spaces after the run's last citation)
    const close = () => { if (run && run.nodes.length > 1) runs.push(run); run = null; gap = []; };
    block.forEach((child, offset) => {
      const pos = bpos + 1 + offset;
      if (joinable(child)) {
        if (run && sameMarks(run.nodes[0], child)) {
          run.nodes.push(child);
          run.to = pos + child.nodeSize;
          gap = [];
          return;
        }
        close();
        run = { first: pos, from: pos, to: pos + child.nodeSize, nodes: [child] };
        return;
      }
      if (run && blank(child)) { gap.push(child); return; }
      close();
    });
    close();
    return false;
  });
  return runs.filter((r) => r.to > from && r.from < to);
}

// Join the runs in [from, to] of tr's document, in tr (the last run first, so earlier positions hold).
// The count of citations joined into others
export function joinNeighbours(tr, from = 0, to = tr.doc.content.size) {
  const runs = neighbourRuns(tr.doc, from, to);
  let joined = 0;
  for (const run of runs.reverse()) {
    const attrs = joinedAttrs(run.nodes);
    if (!attrs) continue;
    tr.delete(run.from + run.nodes[0].nodeSize, run.to);
    tr.setNodeMarkup(run.from, null, attrs);
    joined += run.nodes.length - 1;
  }
  return joined;
}

// The notice after a join (n: the count joined; why "open": on opening, else the switch turned back
// on). Both come with Keep Separate (app.js joinNeighbourCitations)
export function joinNotice(n, why = "open") {
  const count = n === 1 ? "1 citation" : `${n} citations`;
  return why === "open"
    ? `Joined ${count} that sat side by side, as the journal prints them.`
    : `Joined ${count} into the one beside ${n === 1 ? "it" : "them"}.`;
}

// Join the neighbours in the paragraph around pos (just after something was cited there)
export function joinAround(tr, pos) {
  const $p = tr.doc.resolve(Math.min(Math.max(pos, 0), tr.doc.content.size));
  if (!$p.parent.inlineContent) return 0;
  return joinNeighbours(tr, $p.start(), $p.end());
}
