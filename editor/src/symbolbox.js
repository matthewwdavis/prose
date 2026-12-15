// Insert ▸ Symbol's box (app.js insertSymbol): a click on a symbol puts it in at the cursor and the
// box closes, as Word's Symbol menu does (22 Nov 2026: it stayed open after each one).
// (Browser-free, so the tests can give it a stand-in for the box.)

// The box's clicks wired: pick(symbol) puts it in. Returns the dialog's onOpen(dlg, finish), which
// keeps its finish to close the box with, then focus()es the search field
export function symbolPicks(body, pick, focus = () => {}) {
  let finish = null;
  body.addEventListener("click", (e) => {
    const b = e.target?.closest?.(".sym");
    if (!b) return;
    pick(b.dataset.c);
    finish?.(b.dataset.c);
  });
  return (dlg, done) => { finish = done; focus(); };
}
