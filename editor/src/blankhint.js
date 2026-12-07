// A blank prose: "Start typing, or drop a Word file here", with Open a Document… (a prose document or a
// Word file: File ▸ Open takes both), in the empty page until something is typed (or the document is
// one opened).
import { Plugin } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";

// Blank: an empty title and one empty paragraph (the author block between them, made from Document
// Info, as a new document has it: authorblock.js)
export function isBlankDoc(doc) {
  const kids = [];
  doc.forEach((n) => { if (n.type.name !== "author_block") kids.push(n); });
  return kids.length === 2 && kids[0].type.name === "title" && !kids[0].content.size
    && kids[1].type.name === "paragraph" && !kids[1].content.size && doc.lastChild === kids[1];
}

// Where the empty paragraph's text goes (the hint beside it)
function blankPos(doc) {
  return doc.content.size - doc.lastChild.nodeSize + 1;
}

export function blankHintPlugin(show, actions) {
  return new Plugin({
    props: {
      decorations(state) {
        if (!show() || !isBlankDoc(state.doc)) return null;
        const pos = blankPos(state.doc);   // (in the empty paragraph)
        return DecorationSet.create(state.doc, [Decoration.widget(pos, () => {
          const el = document.createElement("div");
          el.className = "blank-hint";
          el.contentEditable = "false";
          el.innerHTML = '<p class="bh-text">Start typing, or drop a Word file here.</p>'
            + '<p class="bh-buttons"><button data-a="open">Open a Document…</button></p>';
          el.addEventListener("mousedown", (e) => {
            const b = e.target.closest("button");
            if (!b) return;
            e.preventDefault();
            actions[b.dataset.a]();
          });
          return el;
        }, { side: 1, key: "blank-hint", ignoreSelection: true, stopEvent: () => true })]);
      },
    },
  });
}
