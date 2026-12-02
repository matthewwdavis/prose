// The self-test's checks for LaTeX-style typing (plan 2 Dec, B2: latextyping.js), run in the
// window's WebKit by selftest.js. Typing goes in key by key, as the window types (type), on a fresh
// line (line).

export async function termChecks({ check, app, wait, line, type }) {
  const v = app.view;
  const backspace = () => v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "Backspace" })));
  const dialog = async (sel) => { let d = null; for (let i = 0; i < 80 && !(d = document.querySelector(`dialog[open] ${sel}`)?.closest("dialog")); i++) await wait(25); return d; };

  await check("LaTeX-style typing: -- and --- make – and —, \\- a hyphenation point, ``…'' curly quotes, ~ a non-breaking space only between two characters (Fig.~2, not ~5 cm); Backspace straight after puts back what was typed; Settings has the switch beside the symbol codes", async () => {
    await line();
    const r = {};
    type("Pages 4--7---and ``tall'' trees, hyphen\\-ation, Fig.~2 but ~5 cm.");
    const text = () => v.state.doc.lastChild.textContent;
    r.typed = text() === "Pages 4–7—and “tall” trees, hyphen­ation, Fig. 2 but ~5 cm.";
    type(" a--");
    backspace();
    r.undone = text().endsWith(" a--");
    // (AutoCorrect's own still theirs: --> an arrow, \mu µ)
    type(" b --> c \\mu ");
    r.autocorrect = text().endsWith(" b → c µ ");
    // Settings: the switch, just after the symbol codes and Markdown-style typing
    const p = app.citationSources();
    const dlg = await dialog(".latex-typing");
    const box = dlg && dlg.querySelector(".latex-typing");
    r.settings = !!box && box.checked && box.closest("label").previousElementSibling?.querySelector(".md-typing") !== null;
    if (dlg) [...dlg.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Cancel").click();
    await p;
    // Off: as typed (-- the em dash of before)
    app.prefs.latexTyping = false;
    type(" x--y Fig.~3");
    r.off = text().endsWith(" x—y Fig.~3");
    app.prefs.latexTyping = true;
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, text: text() });
  });
}
