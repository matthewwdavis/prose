// The self-test's check for authors who contributed equally (Document Info's "Contributed equally",
// authorblock.js EQUAL), run in the window's WebKit by selftest.js: chosen in the dialog as one
// clicks there, the marks and note in the block and on the typeset pages, one step of the history,
// and the journal's own way after a switch. It makes its own document, so it runs alone too.

import { undo, redo } from "prosemirror-history";
import { schema } from "./schema.js";
import { call } from "./rpc.js";
import { authorBlocks } from "./authorblock.js";
import { withAuthorIds } from "./credit.js";

const N = schema.nodes;

export async function equalContributionChecks({ check, app, wait }) {
  const v = app.view;
  const until = async (cond, ms = 4000) => { for (let i = 0; i < ms / 50 && !cond(); i += 1) await wait(50); return !!cond(); };
  const pageText = async () => {
    await app.render();
    const lines = [];
    for (let p = 0; p < 2; p++) { try { lines.push(...(await call("selftest_page_lines", app.docId, app.lastRender.rev, p)).lines.map((l) => l.text)); } catch { break; } }
    return lines.join(" ");
  };

  await check("Authors who contributed equally (9 Dec 2026): Document Info's “Contributed equally” puts two authors in a group, the card shows its mark; the block and the pages print Ana López¹† and Li Wei²*† with “†These authors contributed equally to this work.”; ⌘Z takes the groups back in one step and ⇧⌘Z puts them back; in Cell the note is numbered on from the affiliations", async () => {
    const t = (text) => schema.text(text);
    const r = {};
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    app.meta.authors = withAuthorIds([{ given: "Ana", family: "López", affiliation: "1" }, { given: "Li", family: "Wei", affiliation: "2", corresponding: true, email: "li@x.edu" },
      { given: "Sam", family: "Kerr", affiliation: "1" }]);
    app.meta.affiliations = [{ id: "1", name: "Department of Roots" }, { id: "2", name: "Department of Shoots" }];
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Roots in shade")), N.author_block.create(),
      N.heading.create({ level: 1 }, t("Introduction")), N.paragraph.create(null, t("Roots grew."))]));
    authorBlocks.refresh();
    await wait(30);
    // 1. Document Info: Group 1 for Ana and Li, as one picks it
    const opened = app.documentInfo();
    await until(() => document.querySelector("dialog[open] .docinfo .author-card .equal"));
    const dlg = document.querySelector("dialog[open]");
    const cards = [...dlg.querySelectorAll(".author-card")];
    for (const c of cards.slice(0, 2)) {
      const sel = c.querySelector(".equal");
      sel.value = "1";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }
    await wait(30);
    r.cardMarks = cards.map((c) => c.querySelector(".equal-mark").textContent).join("|") === "†|†|";
    [...dlg.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "OK").click();
    await opened;
    r.stored = app.meta.authors.map((a) => a.equal || "").join("|") === "1|1|";
    // 2. The block and the pages
    await wait(50);
    const block = document.querySelector(".ProseMirror .prose-author-block");
    const shown = block ? block.textContent : "";
    r.block = /Ana López1†/.test(shown) && /Li Wei2\*†/.test(shown) && /†These authors contributed equally to this work\./.test(shown) || shown.slice(0, 300);
    const pages = await pageText();
    r.pages = (pages.match(/These authors contributed equally to this work\./g) || []).length === 1 && /Ana López\s*1\s*†/.test(pages) || pages.slice(0, 400);
    // 3. One step of the history
    undo(v.state, v.dispatch);
    await wait(30);
    r.undone = app.meta.authors.every((a) => !a.equal);
    redo(v.state, v.dispatch);
    await wait(30);
    r.redone = app.meta.authors.map((a) => a.equal || "").join("|") === "1|1|";
    // 4. Cell's way: numbered on from the affiliations, its own words
    app.settings.journal = "cell";
    authorBlocks.refresh();
    await wait(50);
    const cell = (document.querySelector(".ProseMirror .prose-author-block") || {}).textContent || "";
    r.cell = /Ana López1,3/.test(cell) && /3These authors contributed equally/.test(cell) || cell.slice(0, 300);
    app.settings.journal = "nature";
    authorBlocks.refresh();
    app.dirty = false;
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });
}
