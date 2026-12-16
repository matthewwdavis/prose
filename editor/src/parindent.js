// Paragraph indents as the template prints them (its look's "paragraph-indent-mm": bioRxiv (house style),
// one tab, 0.5 in): under each heading the first paragraph flush and every later one with its first
// line indented, whatever comes between (a figure, a table, a list, an equation). Paragraphs before
// the first heading (the front matter), in lists, quotes, tables, legends and notes, empty ones, and
// one centred or right-aligned by hand aren't indented; one deleted with Track Changes on isn't
// counted, as it isn't printed. The same rule as the pages and exports (prose.lua paragraph_indents).
//
// The later paragraphs get the class "par-later" whatever the template; app.css indents them by
// --par-indent, which app.js applyGeometry sets only for a template with an indent, so a switch of
// template needs nothing here.

import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema } from "./schema.js";

const N = schema.nodes;
// (containers whose paragraphs are the text's own, as the filter walks into its Divs)
const INSIDE = new Set(["landscape", "supplement", "paper_chapter"]);

// The positions of the paragraphs to indent: [{pos, size}]
export function laterParagraphs(doc) {
  const out = [];
  let n = null;   // (paragraphs since the last heading; null before the first)
  const walk = (parent, start) => {
    parent.forEach((node, offset) => {
      const pos = start + offset;
      if (node.type === N.heading) { n = 0; return; }
      if (INSIDE.has(node.type.name)) { walk(node, pos + 1); return; }
      if (node.type !== N.paragraph || n === null || !node.content.size) return;
      if (node.marks.some((m) => m.type.name === "deletion")) return;
      n += 1;
      if (n > 1 && !["center", "right"].includes(node.attrs.align)) out.push({ pos, size: node.nodeSize });
    });
  };
  walk(doc, 0);
  return out;
}

export const parIndentKey = new PluginKey("parIndent");

export function parIndentPlugin() {
  const make = (doc) => DecorationSet.create(doc, laterParagraphs(doc).map((p) => Decoration.node(p.pos, p.pos + p.size, { class: "par-later" })));
  return new Plugin({
    key: parIndentKey,
    state: {
      init: (_, state) => make(state.doc),
      apply: (tr, old) => (tr.docChanged ? make(tr.doc) : old),
    },
    props: { decorations: (state) => parIndentKey.getState(state) },
  });
}
