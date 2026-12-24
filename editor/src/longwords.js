// Long words in the typing view: a word of LONG characters or more (a URL, a DNA sequence, an
// accession or file name; no ordinary word is that long) is marked "long-word", which app.css lets
// break after any character, so it never runs off the page or widens a table's column past it. The
// pages and exports break it the same way (prose/filters/longwords.lua, prose/longwords.py); shorter
// words still break only between words.

import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { touchedBy } from "./touched.js";

export const LONG = 22;
const RUN = new RegExp(`[^\\s\\uFFFC]{${LONG},}`, "gu");

// The long words in a textblock at pos: [{from, to}] (an inline object, a citation or an equation,
// ends a word, as it does on the pages)
export function longWordsIn(node, pos) {
  let text = "";
  node.forEach((child) => { text += child.isText ? child.text : "￼".repeat(child.nodeSize); });
  const out = [];
  for (const m of text.matchAll(RUN)) {
    // (positions count UTF-16 units, as ProseMirror's do)
    out.push({ from: pos + 1 + m.index, to: pos + 1 + m.index + m[0].length });
  }
  return out;
}

function decorate(doc, from = 0, to = doc.content.size) {
  const decos = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true;
    for (const w of longWordsIn(node, pos)) decos.push(Decoration.inline(w.from, w.to, { class: "long-word" }));
    return false;
  });
  return decos;
}

export const longWordsKey = new PluginKey("longWords");

export function longWordsPlugin() {
  return new Plugin({
    key: longWordsKey,
    state: {
      init: (_, state) => DecorationSet.create(state.doc, decorate(state.doc)),
      apply(tr, set) {
        if (!tr.docChanged) return set;
        set = set.map(tr.mapping, tr.doc);
        // (only the textblocks the change touched are looked at again)
        for (const [a, b] of touchedBy(tr)) {
          const from = Math.max(0, Math.min(a, tr.doc.content.size)), to = Math.max(from, Math.min(b, tr.doc.content.size));
          // (the whole textblocks around the change)
          const $a = tr.doc.resolve(from), $b = tr.doc.resolve(to);
          const start = $a.depth ? $a.before(Math.max(1, $a.depth)) : from, end = $b.depth ? $b.after(Math.max(1, $b.depth)) : to;
          set = set.remove(set.find(start, end));
          set = set.add(tr.doc, decorate(tr.doc, start, end));
        }
        return set;
      },
    },
    props: { decorations: (state) => longWordsKey.getState(state) },
  });
}
