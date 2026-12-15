// A comment's box grows with its words and never scrolls (18 Nov 2026: "if I type 3 lines in
// a comment, the entire comment pane gets fuzzy. When I post the comment, it goes away"). A box that
// scrolled got a layer of its own in WebKit, which took the whole comments' column (scaled to the
// page's zoom as a picture) onto one drawn at 100% and stretched: blurred. boxgrow.js; the in-window
// check is in selftest.js ("a comment's box grows…").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fitHeight, BoxGrow } from "../src/boxgrow.js";

const css = readFileSync(new URL("../../prose/ui/css/app.css", import.meta.url), "utf8");

test("a box's height is its words and padding (its scroll height) and its borders, to the whole pixel above", () => {
  assert.equal(fitHeight(40, 1, 1), 42);
  assert.equal(fitHeight(40.2, 1, 1), 43);
  assert.equal(fitHeight(0, 0, 0), 0);
  assert.equal(fitHeight("x", undefined, null), 0);
});

test("the comment boxes can't scroll or be pulled shorter than their words", () => {
  const m = /\n\.comment-card textarea \{([^}]*)\}/.exec(css);
  assert.ok(m, "no .comment-card textarea rule");
  assert.match(m[1], /resize:\s*none/);
  assert.match(m[1], /overflow:\s*hidden/);
  assert.doesNotMatch(m[1], /resize:\s*vertical/);
});

// A box as the web view would have it: lines of 16 px, padding 4 px top and bottom, 1 px borders, two
// rows at least (its rows attribute, what height "auto" gives)
function fakeBox(lines = 1) {
  const listeners = {};
  const ta = {
    isConnected: true, offsetWidth: 200, lines, value: "x".repeat(lines * 30), style: { height: "" }, writes: 0,
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    type(n) { this.lines = n; this.value = "x".repeat(n * 30); for (const fn of listeners.input || []) fn(); },
    // (no overflow: scrolling, a box's own height: its rows, 2, at "auto")
    get scrollHeight() { return Math.max(2, this.lines) * 16 + 8; },
    get clientHeight() { const h = parseFloat(this.style.height); return Number.isFinite(h) ? h - 2 : 40; },
  };
  const style = ta.style;
  ta.style = new Proxy(style, { set(o, k, v) { o[k] = v; ta.writes++; return true; } });
  return ta;
}

test("a box grows a line at a time as it's typed in, and shrinks back when words are taken out; its card is placed again only when its height changed", () => {
  globalThis.getComputedStyle = () => ({ borderTopWidth: "1px", borderBottomWidth: "1px" });
  const grown = [];
  const g = new BoxGrow((ta) => grown.push(ta.style.height));
  const ta = fakeBox(1);
  g.add(ta);
  assert.equal(g.fit(ta), true);
  assert.equal(ta.style.height, "42px");     // (two rows: 32 + 8 padding + 2 borders)
  ta.type(2);
  assert.equal(ta.style.height, "42px");     // (still two rows: no change, no new places)
  ta.type(3);
  assert.equal(ta.style.height, "58px");     // (the third line: one more row, not a scroll bar)
  ta.type(7);
  assert.equal(ta.style.height, "122px");
  ta.type(1);
  assert.equal(ta.style.height, "42px");     // (taken back out: two rows again)
  assert.deepEqual(grown, ["42px", "58px", "122px", "42px"]);
});

test("typing that still fits writes nothing to the box (no second layout a key); a line more or words taken out fit it again", () => {
  globalThis.getComputedStyle = () => ({ borderTopWidth: "1px", borderBottomWidth: "1px" });
  const g = new BoxGrow();
  const ta = fakeBox(1);
  g.add(ta);
  g.fit(ta);
  const w0 = ta.writes;
  ta.type(1);
  ta.type(2);
  assert.equal(ta.writes, w0, "still two rows: untouched");
  ta.type(3);
  assert.ok(ta.writes > w0, "a third line: grown");
  assert.equal(ta.style.height, "58px");
  const w1 = ta.writes;
  ta.lines = 2; ta.value = "x".repeat(50);   // (words taken out: a line fewer)
  g.typed(ta);
  assert.ok(ta.writes > w1);
  assert.equal(ta.style.height, "42px");
});

test("a hidden box (an inactive card's) is left until it's shown; none at all is nothing", () => {
  globalThis.getComputedStyle = () => ({ borderTopWidth: "1px", borderBottomWidth: "1px" });
  const g = new BoxGrow();
  const ta = fakeBox(5);
  ta.offsetWidth = 0;
  assert.equal(g.fit(ta), false);
  assert.equal(ta.style.height, "");
  ta.offsetWidth = 180;
  assert.equal(g.fit(ta), true);
  assert.equal(ta.style.height, "90px");
  assert.equal(g.fit(null), false);
  assert.equal(g.fit(undefined), false);
});

test("the comment cards keep their boxes fitted: added before Tab completion and spelling, fitted before the cards are measured", () => {
  const src = readFileSync(new URL("../src/comments.js", import.meta.url), "utf8");
  const reply = src.indexOf("this.grow.add(ta)"), complete = src.indexOf("this.app.completion?.box(ta)");
  assert.ok(reply > 0 && reply < complete, "the reply box grows before completion draws over it");
  const edit = src.indexOf("this.grow.add(eb)"), completeEdit = src.indexOf("this.app.completion?.box(eb)");
  assert.ok(edit > 0 && edit < completeEdit, "the edit box too");
  assert.doesNotMatch(src, /eb\.rows = /, "no guessed height for the edit box");
  const fitted = src.indexOf("for (const m of made) { this.grow.fit(m.ta); this.grow.fit(m.eb); }"), placed = src.indexOf("this.place(anchors, at, focusNew)");
  assert.ok(fitted > 0 && fitted < placed, "fitted before the cards are placed");
});
