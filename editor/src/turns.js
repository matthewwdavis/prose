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

// Someone else's change, come in (livesession.js); your own not sent yet are made again on top of it
export const theirs = (tr) => tr.getMeta("collab$") !== undefined;

// What a plugin keeps for a Backspace straight after something it did ({at, …places}): gone with your next
// change or move, but carried through someone else's change, as the cursor is
export function straightAfter(kept, tr) {
  if (!kept || !theirs(tr)) return tr.docChanged || tr.selectionSet ? null : kept;
  const moved = (x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, PLACES.has(k) && typeof v === "number" ? tr.mapping.map(v, -1) : k === "moves" ? v.map(moved) : v]));
  return tr.docChanged ? moved(kept) : kept;
}
// ⌘Z (or ⇧⌘Z: the command) while people write together: your own last change that's still there to take back.
// One that someone else has settled since (they rejected your words, or accepted that you'd deleted some) leaves
// nothing to take back, and is passed over; without this the key would seem dead
export function passingOver(command, view) {
  return (state, dispatch) => {
    if (!dispatch) return command(state);
    for (let any = false; ; any = true) {
      let did = false;
      if (!command(view().state, (tr) => { did = says(tr); dispatch(tr); })) return any;
      if (did) return true;
    }
  };
}
// Whether a change does something: to the text, its marks, its comments; or beside it, to the references or the settings
const BESIDE = new Set(["proseRefs", "proseSettings", "proseStyle", "proseChoice", "proseShared"]);
const says = (tr) => tr.steps.some((s, i) => { const was = tr.docs[i], now = tr.docs[i + 1] || tr.doc; return now === was ? BESIDE.has(s.jsonID) : now.attrs.comments !== was.attrs.comments || !now.eq(was); });

// (a place alone, by the cursor)
export const carried = (at, tr) => (at == null ? at : tr.mapping.map(at, -1));

// Whether a change put in, took out or changed a node of this kind
export function touches(tr, type) {
  let hit = false;
  const look = (doc, from, to) => { if (!hit && to >= from) doc.nodesBetween(Math.max(0, from), Math.min(doc.content.size, to), (n) => { if (n.type === type) hit = true; return !hit && !n.isTextblock; }); };
  tr.steps.forEach((step, i) => step.getMap().forEach((a, b, c, d) => { if (b > a) look(tr.docs[i], a, b); if (d > c) look(tr.docs[i + 1] || tr.doc, c, d); }));
  return hit;
}
const PLACES = new Set(["at", "from", "to", "start", "end"]);

// prosemirror-tables' plugin, which fills up a table's short rows after any change, made to keep to that. Two
// people's changes together can leave a row short (a row put in as a column is): that's filled up with the next
// thing done here, a click in the table, before a command meets it. Once, not by each of them: by the one who
// started (mine: insession.js doesByItself), as soon as the others' change is in (livesession.js take)
// (the same for a whole document, as a change; null where no table needs it)
export function tablesFilled(state) {
  try { return fixTables(state)?.setMeta("addToHistory", false) || null; } catch (e) { console.warn("The table couldn't be put right:", e); return null; }
}
export function tablesPlugin(mine = () => true) {
  const { appendTransaction, ...spec } = tableEditing().spec;
  let late = false;
  return new Plugin({
    ...spec,
    appendTransaction(trs, old, state) {
      // (one that's past what the library puts right is left as it is: never an error in the middle of typing)
      try {
        if (late && !notOurs(trs) && mine()) {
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
