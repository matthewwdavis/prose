// Whose turn it is to put something right after a change (ids, a table's cells, names): the one who made the
// change, straight after making it. (Browser-free: the tests import it.)
//
// So nothing is added after a change that came from someone else (they've done it), nor after ⌘Z and ⇧⌘Z
// (the document is as it was, put right then). The history would count what's added with what's undone, and
// miss it when others' changes come in: words taken back came back wrong, or not at all.
import { Plugin } from "prosemirror-state";
import { tableEditing, fixTables } from "prosemirror-tables";

const from = (tr) => tr.getMeta("appendedTransaction") || tr;
export const notOurs = (trs) => trs.some((tr) => [tr, from(tr)].some((t) => t.getMeta("history$") || t.getMeta("collab$")));

// prosemirror-tables' plugin, which fills up a table's short rows after any change, made to keep to that. Two
// people's changes together can leave a row short (a row put in as a column is): that's filled up with the next
// thing done here, a click in the table, before a command meets it
export function tablesPlugin() {
  const { appendTransaction, ...spec } = tableEditing().spec;
  let late = false;
  return new Plugin({
    ...spec,
    appendTransaction(trs, old, state) {
      // (one that's past what the library puts right is left as it is: never an error in the middle of typing)
      try {
        if (late && !notOurs(trs)) {
          late = false;
          const tr = fixTables(state);
          if (tr) return tr.setMeta("addToHistory", false);
        }
        const tr = appendTransaction.call(this, trs, old, state);
        if (!tr || !tr.docChanged || !notOurs(trs)) return tr;
        late = true;
      } catch (e) { console.warn("The table couldn't be put right:", e); }
      return null;
    },
  });
}
