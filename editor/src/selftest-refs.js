// The self-test's check for references to tables and equations edited where they stand (refedit.js,
// refwords.js), run in the window by selftest.js as one works in them: Backspace and typing through the
// editor's own keys, the right-click menu and its dialog. It makes its own document, so it runs alone too.

import { TextSelection } from "prosemirror-state";
import { undo } from "prosemirror-history";
import { schema } from "./schema.js";

const N = schema.nodes;

export async function refChecks({ check, app, wait, settleDialog }) {
  const v = app.view;
  const until = async (ok, ms = 4000) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await wait(50); return !!ok(); };

  await check("A linked table or equation reference is edited in place: Backspace takes off one character and the number typed links it (Table 2 to 3, equation (3) to (1)); Table 9 stays text, marked, and ⌘Z puts the reference back; right-click ▸ Change Table… lists only tables, Remove Link leaves text and Link to Its Table links it again", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const r = {}, seen = {};
    const t = (x) => schema.text(x), x = (target) => N.xref.create({ target, form: "label" });
    const table = (id, part) => N.table_figure.create({ id, ...(part ? { part } : {}) }, [N.table_caption.create(null, t(`Trees of ${id}.`)),
      N.table.create(null, N.table_row.create(null, N.table_cell.create(null, N.paragraph.create(null, t("1")))))]);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("References")),
      N.paragraph.create(null, [t("One ("), x("tbl-r2"), t(") two ("), x("eq-r3"), t(") three ("), x("tbl-s1"), t(").")]),
      ...[1, 2, 3].map((n) => table(`tbl-r${n}`)), ...[1, 2, 3].map((n) => N.math_display.create({ id: `eq-r${n}`, tex: `x = ${n}` })), table("tbl-s1", "supp"), table("tbl-s2", "supp")]));
    const para = () => v.state.doc.child(1), start = () => v.state.doc.child(0).nodeSize + 1;
    const refs = () => { const out = []; para().forEach((c, off) => { if (c.type === N.xref) out.push({ at: start() + off, id: c.attrs.target }); }); return out; };
    const spans = () => [...v.dom.querySelectorAll("p span.xref")].map((e) => e.textContent).join("|");
    const read = () => { let s = ""; para().forEach((c) => { s += c.isText ? c.text : "[]"; }); return s; };
    const go = async (at) => { v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at))); await wait(10); };
    const type = async (text) => {
      for (const ch of text) {
        const { from, to } = v.state.selection;
        if (!v.someProp("handleTextInput", (f) => f(v, from, to, ch))) v.dispatch(v.state.tr.insertText(ch, from, to));
        await wait(0);
      }
    };
    // (Backspace as the window's keys give it; where no command takes it, the character before)
    const back = async () => {
      if (!v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "Backspace", keyCode: 8 })))) v.dispatch(v.state.tr.delete(v.state.selection.from - 1, v.state.selection.from));
      await wait(0);
    };
    r.shown = await until(() => spans() === "Table 2|equation (3)|Supplementary Table 1");
    // 1. Table 2 to Table 3; the cursor stays there
    await go(refs()[0].at + 1);
    await back();
    r.back = read().startsWith("One (Table ) two (") && await until(() => !!v.dom.querySelector(".xref-editing"));
    await type("3");
    r.cursor = v.state.selection.$from.parentOffset === "One (Table 3".length;
    await go(start());
    r.table = await until(() => spans() === "Table 3|equation (3)|Supplementary Table 1") && refs()[0].id === "tbl-r3";
    // 2. equation (3) to equation (1), its bracket left open
    await go(refs()[1].at + 1);
    await back();
    await back();
    await type("1");
    await go(start());
    r.equation = await until(() => spans() === "Table 3|equation (1)|Supplementary Table 1") && refs()[1].id === "eq-r1";
    // 3. Table 9: none, marked; undone, the reference again
    await go(refs()[0].at + 1);
    await back();
    await type("9");
    await go(start());
    r.none = await until(() => /^There’s no Table 9 /.test(v.dom.querySelector(".xref-none")?.title || "")) && refs().length === 2;
    for (let i = 0; i < 4 && refs().length < 3; i++) undo(v.state, v.dispatch);
    r.undone = await until(() => spans() === "Table 3|equation (1)|Supplementary Table 1" && !v.dom.querySelector(".xref-none"));
    // 4. The right-click menu
    const menu = async (el, label) => {
      const b = el.getClientRects()[0];   // (its first line: broken over two, the middle of the box around both is outside it)
      el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 }));
      await wait(30);
      const items = [...document.querySelectorAll(".context-menu .cm-item")];
      seen.menu = items.map((i) => i.textContent);
      const it = items.find((i) => i.textContent === label);
      if (it) it.click(); else app.contextMenu.close();
      return !!it;
    };
    const dlg = await menu(v.nodeDOM(refs()[2].at), "Change Table…") && await settleDialog();
    seen.listed = dlg ? [...dlg.querySelectorAll(".xref-row b")].map((b) => b.textContent).join("|") : null;
    r.listed = seen.listed === "Table 1|Table 2|Table 3|Supplementary Table 1|Supplementary Table 2";
    if (dlg) {
      dlg.querySelector('input[value="tbl-s2"]').click();
      [...dlg.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Change")?.click();
    }
    r.changed = await until(() => spans() === "Table 3|equation (1)|Supplementary Table 2");
    r.unlink = await menu(v.nodeDOM(refs()[2].at), "Remove Link") && await until(() => refs().length === 2) && read().endsWith("(Supplementary Table 2).");
    r.relink = await menu(v.dom.querySelector("p .plain-ref"), "Link to Its Table") && await until(() => spans() === "Table 3|equation (1)|Supplementary Table 2");
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, spans: spans(), text: read(), ...seen });
  });
}
