// Numbered headings (Layout ▸ Numbered Headings): 1, 1.1, 1.1.1, shown before each heading as
// the pages, Word and LaTeX will number it. Back matter (References, Acknowledgements...) isn't
// numbered, nor a heading set not to be (right-click it). The same list is in the filter
// (prose/filters/prose.lua): keep them alike.

import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { leftOut, allLeftOut } from "./leaveout.js";
import { viewOf } from "./versionmarks.js";

export const BACK_MATTER = new Set([
  "references", "bibliography", "literature cited", "works cited", "acknowledgements", "acknowledgments",
  "acknowledgement", "acknowledgment", "author contributions", "author contribution", "contributions",
  "data availability", "data availability statement", "data and code availability", "code availability",
  "funding", "funding information", "competing interests", "competing interest", "conflict of interest",
  "conflicts of interest", "declarations", "declaration of interests", "ethics statement", "ethics declarations",
  "supplementary information", "supplementary material", "supplementary materials", "supplementary data",
  "supplemental information", "supplemental material", "supplemental materials", "supplemental data",
  "supporting information", "abbreviations", "additional information",
]);

export const isBackMatter = (text) => BACK_MATTER.has(text.trim().toLowerCase().replace(/[.:]$/, ""));

// Each heading's number by its position ("" for one not numbered). As the pages number them: one left
// out, or not in the version shown (versionmarks.js), takes none, and those after it count on without it
export function headingNumbers(source) {
  const doc = viewOf(source);
  const out = new Map();
  const counts = [0, 0, 0];
  doc.descendants((n, pos) => {
    if (leftOut(n)) return false;
    if (n.type.name !== "heading") return !n.isTextblock;
    if (allLeftOut(n) || n.attrs.unnumbered || isBackMatter(n.textContent)) { out.set(pos, ""); return false; }
    const l = Math.min(Math.max(n.attrs.level, 1), 3);
    counts[l - 1]++;
    for (let i = l; i < 3; i++) counts[i] = 0;
    out.set(pos, counts.slice(0, l).join("."));
    return false;
  });
  return out;
}

export const numbersKey = new PluginKey("headingNumbers");

// The numbers shown in the editor (a data-num on each heading, drawn before it); enabled() is read
// when the document changes or the switch is turned (a transaction with this plugin's meta)
export function headingNumbersPlugin(enabled) {
  const build = (doc) => {
    if (!enabled()) return DecorationSet.empty;
    const decos = [];
    for (const [pos, num] of headingNumbers(doc)) {
      const node = doc.nodeAt(pos);
      decos.push(Decoration.node(pos, pos + node.nodeSize, num ? { "data-num": num } : { class: "unnumbered" }));
    }
    return DecorationSet.create(doc, decos);
  };
  return new Plugin({
    key: numbersKey,
    state: {
      init: (_, state) => build(state.doc),
      apply: (tr, old, _o, state) => (tr.docChanged || tr.getMeta(numbersKey) ? build(state.doc) : old),
    },
    props: { decorations: (state) => numbersKey.getState(state) },
  });
}
