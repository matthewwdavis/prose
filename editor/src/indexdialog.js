// Insert ▸ Index Entry (indexentries.js): the words selected (or the word at the cursor) marked for
// the index, under a main entry and, if wanted, a sub-entry; this use only, or every use of the
// words in the document. The entries already on the words are listed, each with Remove. Marking
// isn't a tracked change: ⌘Z takes it back.

import { openDialog, esc } from "./dialogs.js";
import { schema } from "./schema.js";
import { hasToc } from "./commands.js";
import { entryWords, usesOf, markEntries, unmarkEntry, entriesAt, tidyTerm, entryLabel } from "./indexentries.js";

const N = schema.nodes;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export async function indexEntryDialog(app) {
  const view = app.view;
  const words = entryWords(view.state);
  if (!words) return app.flash("Select the words to put in the index first (or put the cursor in a word)");
  const $p = view.state.doc.resolve(words.from);
  if ($p.parent.type === N.title || $p.parent.type.spec.code) return app.flash(`The ${$p.parent.type === N.title ? "title" : "code box"} isn’t indexed: choose words in the text`);
  const here = entriesAt(view.state, words.from, words.to);
  const every = usesOf(view.state.doc, words.text);
  const body = document.createElement("div");
  body.className = "index-entry-dialog";
  body.innerHTML = `<p class="dialog-note">For “${esc(words.text.length > 60 ? `${words.text.slice(0, 59)}…` : words.text)}”. The index lists it under its main entry, with the page it’s on.</p>
    <label class="field">Main entry<input type="text" class="ix-term" spellcheck="true"></label>
    <label class="field">Sub-entry<input type="text" class="ix-sub" spellcheck="true" placeholder="Optional: listed under the main entry"></label>
    <div class="ix-scope">
      <label class="radio"><input type="radio" name="ix-scope" value="this" checked> This use</label>
      <label class="radio"><input type="radio" name="ix-scope" value="every"> Every use of “${esc(words.text)}” (${plural(every.length || 1, "place")} in the document)</label>
    </div>
    ${here.length ? `<div class="ix-here"><p class="dialog-note">Already in the index here:</p>${here.map((e, i) => `<div class="ix-here-row" data-i="${i}"><span>${esc(entryLabel(e.term, e.sub))}</span>
      <button type="button" class="ix-remove">Remove</button><button type="button" class="ix-remove-all">Remove Every Use</button></div>`).join("")}</div>` : ""}
    ${hasToc(view.state, "index") ? "" : '<p class="dialog-note">Insert ▸ Index puts the index itself where you want it (at the end, usually).</p>'}`;
  const termBox = body.querySelector(".ix-term");
  termBox.value = words.text.replace(/\s+/g, " ");
  // (an entry removed here: off the words straight away, ⌘Z puts it back)
  const remove = (e, all, row) => {
    const tr = unmarkEntry(app.view.state, e.term, e.sub, all ? null : words.from, all ? null : words.to);
    if (tr) app.rawDispatch(tr);
    row.remove();
    app.flash(all ? `“${entryLabel(e.term, e.sub)}” taken out of the index everywhere (⌘Z puts it back)` : `“${entryLabel(e.term, e.sub)}” taken off these words (⌘Z puts it back)`);
  };
  const got = await openDialog({ title: "Index Entry", body, width: 480,
    buttons: [{ label: "Cancel", value: null }, { label: "Mark", primary: true,
      value: (dlg) => ({ term: tidyTerm(dlg.querySelector(".ix-term").value), sub: tidyTerm(dlg.querySelector(".ix-sub").value),
        every: dlg.querySelector("input[name=ix-scope]:checked").value === "every" }) }],
    onOpen: (dlg) => {
      for (const row of dlg.querySelectorAll(".ix-here-row")) {
        const e = here[Number(row.dataset.i)];
        row.querySelector(".ix-remove").onclick = () => remove(e, false, row);
        row.querySelector(".ix-remove-all").onclick = () => remove(e, true, row);
      }
      setTimeout(() => { termBox.focus(); termBox.select(); }, 0);
    },
    validate: (v) => (v && !v.term ? "Type the main entry the index lists it under." : null) });
  if (!got) { view.focus(); return null; }
  return markIndexEntry(app, words, got);
}

// Mark the words (or every use of them): {term, sub, every}. The flash says how many
export function markIndexEntry(app, words, { term, sub = "", every = false }) {
  const state = app.view.state;
  const ranges = every ? usesOf(state.doc, words.text) : [{ from: words.from, to: words.to }];
  if (!ranges.length) ranges.push({ from: words.from, to: words.to });
  const tr = markEntries(state, ranges, term, sub);
  if (tr) app.rawDispatch(tr.scrollIntoView());
  app.view.focus();
  const label = entryLabel(tidyTerm(term), tidyTerm(sub));
  app.flash(`In the index: “${label}”${every ? `, ${plural(ranges.length, "use")}` : ""}${hasToc(app.view.state, "index") ? "" : ". Insert ▸ Index puts the index where you want it"}`, 6000);
  return { term, sub, count: ranges.length };
}
