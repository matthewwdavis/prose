// What you type straight after a label isn't bold because the label is. Text takes the bold of the
// character before the cursor, so words added to a legend already written, after its panel letter
// ("(a) |Timeline", where the letter, or the space after it from a Word file, is bold), and words added
// in parentheses after a figure reference (whose letters, comma or space a template prints in bold),
// came out bold. When the cursor is moved there (a click, an arrow key) or text is deleted back to
// there, typing starts regular; the ribbon's Bold shows it, and ⌘B turns it on as ever. Not while
// you're typing on: bold you turned on stays on.
// (Browser-free: the tests import it.)

import { Plugin, PluginKey } from "prosemirror-state";
import { schema } from "./schema.js";
import { theirs } from "./turns.js";
import { legendParts, legendText } from "./legends.js";
import { blockText, findRefs } from "./figrefs.js";

const N = schema.nodes, M = schema.marks;
const WORD = /[\p{L}\p{N}]/u;

// The marks typing at the cursor should start with, or null when it's right as it is
export function plainMarks(state) {
  const { $from, empty } = state.selection;
  const block = $from.parent;
  if (!empty || !block.inlineContent || block.type.spec.code || state.storedMarks) return null;
  const marks = $from.marks();
  if (!M.strong.isInSet(marks)) return null;
  const regular = M.strong.removeFromSet(marks);
  const { s, bold } = legendText(block);
  const at = $from.parentOffset;
  // (the words after the cursor are bold: bold text, being added to)
  let next = at;
  while (next < s.length && /[\s\u00A0]/.test(s[next])) next++;
  const legend = block.type === N.figcaption && $from.depth > 1 && $from.node($from.depth - 1).type === N.figure;
  const labels = legend ? legendParts(block).tokens : [];
  const inLabel = (i) => labels.some((t) => i >= t.start && i < t.end);
  if (next < s.length && bold[next] && WORD.test(s[next]) && !inLabel(next)) return null;
  // In a legend: just after a panel's label (spaces and stops between), or within one
  const last = labels.filter((t) => t.start < at).pop();
  if (last && (at < last.end || !WORD.test(s.slice(last.end, at)))) return regular;
  // Anywhere: the bold here is only a label's or a reference's letters, or spaces and stops
  let from = at > 0 ? at : 0, to = from;
  while (from > 0 && bold[from - 1]) from--;
  while (to < s.length && bold[to]) to++;
  const refs = legend ? [] : findRefs(blockText(block), { live: (i) => block.nodeAt(i) }).filter((r) => r.start >= from && r.end <= to);
  for (let i = from; i < to; i++) if (WORD.test(s[i]) && !inLabel(i) && !refs.some((r) => i >= r.start && i < r.end)) return null;
  return regular;
}

export function plainTypingPlugin() {
  return new Plugin({
    key: new PluginKey("plainTyping"),
    appendTransaction(trs, old, state) {
      const changed = trs.some((tr) => tr.docChanged);
      if ((!changed && !trs.some((tr) => tr.selectionSet)) || trs.some(theirs)) return null;
      // (typing on: what's typed keeps its own bold)
      if (changed && state.doc.content.size > old.doc.content.size) return null;
      const marks = plainMarks(state);
      return marks ? state.tr.setStoredMarks(marks) : null;
    },
  });
}
