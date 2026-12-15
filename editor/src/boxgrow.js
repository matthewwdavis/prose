// A comment's box grows with what's typed in it, as Word's and Google Docs' do, and never scrolls
// (18 Nov 2026: "if I type 3 lines in a comment, the entire comment pane gets fuzzy. When I
// post the comment, it goes away").
//
// Why it blurred: the comments' column is scaled as a picture, at the page's zoom (app.css #comments,
// transform: scale). A box with more lines than it shows scrolls, and WebKit gives a scrolling box a
// layer of its own, which takes the whole column onto one layer drawn at 100% and then stretched to
// the zoom: its words blur at any zoom but 100% until the box stops scrolling (the comment posted, the
// box emptied). A box as tall as its words never scrolls, so the column is drawn as part of the page.
// (app.css also gives the box overflow: hidden and no handle to pull it shorter.)

// The height (CSS px, border-box: app.css * { box-sizing }) that shows all of a box's words: its
// scroll height (the words and its padding) and its borders, to the whole pixel above
export function fitHeight(scrollHeight, borderTop = 0, borderBottom = 0) {
  return Math.ceil((Number(scrollHeight) || 0) + (Number(borderTop) || 0) + (Number(borderBottom) || 0));
}

// The comment cards' boxes (comments.js): each one fitted to its words as they're typed, when it's
// shown (an inactive card's box is hidden: app.css) and when the column's width changes (a narrow
// window: shorter lines, more of them). onGrow(box): a box's height changed, so its card did too.
export class BoxGrow {
  constructor(onGrow = () => {}) {
    this.onGrow = onGrow;
    this.widths = new WeakMap();   // (each box's width when last fitted)
    this.lengths = new WeakMap();  // (and how much was in it)
    this.observer = typeof ResizeObserver === "function"
      ? new ResizeObserver((seen) => {
        // (its width changed, or it was hidden and is shown: its height changing is its own doing)
        for (const s of seen) {
          const w = s.contentRect.width;
          if (!w || w === this.widths.get(s.target)) continue;
          this.widths.set(s.target, w);
          this.fit(s.target);
        }
      })
      : null;
  }

  // A box to keep fitted. Before Tab completion's and spelling's own listeners (comments.js), so the
  // grey and the underlines laid over it are drawn at its new height
  add(ta) {
    ta.addEventListener("input", () => this.typed(ta));
    this.observer?.observe(ta);
  }

  // A key typed: nothing written to the box unless its words no longer fit it (a line more) or some
  // were taken out (it may be a line shorter). Its height set again on every key made the web view
  // lay the page out twice a key, once here and once for Tab completion's grey (3 ms a key, not 2:
  // selftest.js "Tab completes the word in a comment's reply box")
  typed(ta) {
    const len = ta.value.length, was = this.lengths.get(ta);
    this.lengths.set(ta, len);
    if (was !== undefined && len >= was && ta.scrollHeight <= ta.clientHeight) return false;
    return this.fit(ta);
  }

  // The cards drawn again: the old boxes let go
  clear() {
    this.observer?.disconnect();
  }

  // Fitted to its words now; true if its height changed. A hidden box is left (fitted when shown).
  fit(ta) {
    if (!ta || !ta.isConnected || !ta.offsetWidth) return false;
    this.lengths.set(ta, ta.value.length);
    const before = ta.style.height;
    ta.style.height = "auto";   // (its rows, 2: the least it ever shows)
    const cs = getComputedStyle(ta);
    const want = `${fitHeight(ta.scrollHeight, parseFloat(cs.borderTopWidth), parseFloat(cs.borderBottomWidth))}px`;
    ta.style.height = want;
    if (want === before) return false;
    // (the spelling underlines laid over it drawn again at its new size: boxspell.js)
    ta.__spelling?.refresh();
    this.onGrow(ta);
    return true;
  }
}
