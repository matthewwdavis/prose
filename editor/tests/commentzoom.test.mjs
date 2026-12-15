// Comments zoom with the page, as Word's do (17 Nov 2026: "There is weird behavior with the
// comments when zooming out. They stay super large and overlap the manuscript"). The comments' column
// hangs inside the zoomed page (index.html, app.css), so it's at the page's zoom, a pinch's stretch
// included, and always just right of the page; the room kept for it zooms too; the cards' places are
// worked out in the column's own pixels (cardlayout.js columnPlaces); Page Width and Whole Page fit the
// page and its comments both (zoom.js); the grey of Tab completion and the spelling underlines laid
// over a comment's box at its zoom (boxcomplete.js zoomOf).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cardTops, columnPlaces } from "../src/cardlayout.js";
import { fitWidthZoom, wholePageZoom } from "../src/zoom.js";
import { zoomOf } from "../src/boxcomplete.js";
import { COMMENTS_GAP_PX, COMMENTS_CARD_PX, COMMENTS_EDGE_PX, columnMargin, marginScale } from "../src/beside.js";

const html = readFileSync(new URL("../../prose/ui/index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../../prose/ui/css/app.css", import.meta.url), "utf8");
// (the rule for exactly this selector, at the start of a line: not one ending with it)
const rule = (sel) => {
  const m = new RegExp(`(^|\n)\s*${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{`).exec(css);
  assert.ok(m, `no rule for ${sel}`);
  const i = m.index + m[0].length - 1;
  return css.slice(i, css.indexOf("}", i));
};
const px = (r, prop) => {
  const m = new RegExp(`(?:^|[;{\\s])${prop}:\\s*(-?\\d+)px`).exec(r);
  return m ? Number(m[1]) : null;
};

test("the comments' column is inside the page, so the page's zoom (and a pinch's stretch) is theirs too", () => {
  const page = /<div id="page">([\s\S]*?)<\/div><\/div>/.exec(html);
  assert.ok(page && page[1].includes('<div id="comments"'), "#comments inside #page");
  assert.equal(html.split('id="comments"').length, 2, "only one #comments");
  assert.match(rule("#page"), /position:\s*relative/);
  // Just right of the page: from its right edge, a gap, at the top of the page
  const col = rule("#comments");
  assert.match(col, /left:\s*100%/);
  assert.match(col, /(?:^|[;{\s])top:\s*0(?:px)?;/);
  assert.ok(!/(?:^|[;{\s])right:/.test(col), "not pinned to the window's right edge");
  // (its width the gap and the cards: 20 px, then 250 px of cards)
  assert.equal(px(col, "width"), 270);
  assert.equal(px(col, "padding-left"), 20);
  assert.match(col, /box-sizing:\s*border-box/);
  // Scaled as a picture by the zoom (WebKit keeps CSS-zoomed text at 9 px at least: tall cards)
  assert.match(col, /transform:\s*scale\(var\(--zoom,\s*1\)\)/);
  assert.match(col, /transform-origin:\s*0 0/);
});

test("the room kept right of the page for the comments zooms with them; none without them", () => {
  const holder = rule("#page-holder");
  assert.match(holder, /padding:[^;]*calc\(var\(--comments-edge\)\s*\+\s*var\(--comments-room\)\s*\*\s*var\(--zoom,\s*1\)\)/);
  assert.equal(px(holder, "--comments-room"), 0);
  const shown = rule("body.show-comments:not(.markup-none):not(.markup-original) #page-holder");
  assert.equal(px(shown, "--comments-room"), 270);   // the gap and the cards (250 px), at 100%
  // Pages Beside: the cards, their gap and the edge right of them as beside.js counts them
  const beside = rule("body.layout-beside.show-comments:not(.markup-none):not(.markup-original) #page-holder");
  assert.equal(px(beside, "--comments-room"), COMMENTS_GAP_PX + COMMENTS_CARD_PX);
  assert.equal(px(beside, "--comments-edge"), COMMENTS_EDGE_PX);
  const besideCol = rule("body.layout-beside #comments");
  assert.equal(px(besideCol, "width"), COMMENTS_GAP_PX + COMMENTS_CARD_PX);
  assert.equal(px(besideCol, "padding-left"), COMMENTS_GAP_PX);
  // (no column placed by hand any more)
  assert.ok(!css.includes("--beside-cr"));
});

test("each card level with its words at any zoom: placed in the column's own pixels", () => {
  // Words at 300, 520 and 900 px on screen, the column's top at 100, cards 60 px tall on screen
  for (const k of [0.5, 1, 2, 0.6 * 1.25]) {
    const tops = [300, 520, 900], heights = [60 * k, 60 * k, 60 * k];
    const ys = columnPlaces(tops, heights, 100, k);
    // (the zoom stretches the column's pixels back: each card's top on screen is its words')
    ys.forEach((y, i) => assert.ok(Math.abs(100 + y * k - tops[i]) < 1e-9, `zoom ${k}: card ${i} at ${100 + y * k}, words at ${tops[i]}`));
  }
  // At 100% the same as before
  assert.deepEqual(columnPlaces([110, 120, 500], [50, 50, 50], 100, 1), cardTops([10, 20, 400], [50, 50, 50]));
});

test("cards close together: one under another, the gap between them zoomed with them", () => {
  // At 50% two cards 80 px tall on screen (160 in the column), their words 10 px apart on screen
  const ys = columnPlaces([200, 210], [80, 80], 100, 0.5);
  assert.deepEqual(ys, [200, 200 + 160 + 8]);
  // (on screen: the second 84 px below the first, its gap 4 px: half of 8, as the cards are half size)
  assert.equal((ys[1] - ys[0]) * 0.5, 84);
  // The active card level with its words at 200%, those above it moved up
  const zs = columnPlaces([500, 500], [100, 100], 100, 2, 1);
  assert.equal(100 + zs[1] * 2, 500);
  assert.ok(100 + (zs[0] + 50) * 2 <= 500 - 8);   // (the one above ends before it starts)
  // (a zoom that's unknown: as at 100%)
  assert.deepEqual(columnPlaces([110], [50], 100, 0), [10]);
});

test("Page Width and Whole Page leave room for the comments beside the page", () => {
  // An A4 page (794 px), the comments' column 270 px at 100%: both zoomed to fit 1588 px
  assert.equal(fitWidthZoom(1588, 794, 270), 1.49);   // 1588 / 1064 = 1.4925…
  assert.ok((794 + 270) * fitWidthZoom(1588, 794, 270) <= 1588);
  assert.equal(fitWidthZoom(1588, 794), 2);           // (none shown: the page alone)
  assert.equal(fitWidthZoom(1588, 794, 0), 2);
  // Whole Page: the width counts the comments too
  assert.equal(wholePageZoom(800, 2000, 794, 1123, 270), 0.75);
  assert.equal(wholePageZoom(1600, 800, 794, 1123, 270), 0.71);   // (the height decides)
});

test("the grey of Tab completion and spelling underlines over a comment's box: moved in the box's zoomed pixels", () => {
  assert.equal(zoomOf(100, "200px"), 0.5);
  assert.equal(zoomOf(400, "200px"), 2);
  assert.equal(zoomOf(0, "200px"), 1);    // (not laid out)
  assert.equal(zoomOf(100, ""), 1);
  assert.equal(zoomOf(100, undefined), 1);
});

test("Pages Beside: the column's margin as it comes out on screen, measured, not assumed to zoom", () => {
  // (this WebKit: the zoomed page's own margin isn't stretched by the zoom; at 50% a margin worked
  // out as if it were came out twice as far, the column slid right and the comments lay over it)
  assert.equal(columnMargin(343, 24), 319);          // stretched 1×: the margin is the distance
  assert.equal(columnMargin(343, 24, 0.5), 638);     // a web view that zooms it: twice as much at 50%
  assert.equal(columnMargin(343, 24, 0), 319);       // (unknown: as 1×)
  // Measured: a 638 px margin that came out 638 px on screen is 1×; 319 px, 0.5×
  assert.equal(marginScale(638, 638), 1);
  assert.equal(marginScale(319, 638), 0.5);
  // (too little margin to tell, or nothing measured: none)
  assert.equal(marginScale(3, 4), null);
  assert.equal(marginScale(NaN, 600), null);
  assert.equal(marginScale(-50, 600), null);
  // Set again from the measure, the column's left edge lands where it's meant to
  const f = marginScale(638, 638), x = 343;
  assert.equal(24 + columnMargin(x, 24, f) * f, x);
});
