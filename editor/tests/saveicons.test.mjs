// Home ▸ File's icons (ribbon.js): Save, Save As and Save Checkpoint, stroke icons on the 24-unit
// grid with one line weight, round ends and corners, in the text's colour (so they follow light,
// dark and the glass); Save the plain disk, Save As and Checkpoint the same disk cut back for a
// pencil and a bookmark, all of them inside the grid.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ICONS, SAVE_PATHS } from "../src/ribbon.js";

// The points a path of M, L, H, V and Z (and their relative forms) passes through, absolute
function points(d) {
  const out = [];
  let x = 0, y = 0, sx = 0, sy = 0;
  for (const [, c, args] of d.matchAll(/([MLHVZmlhvz])([^MLHVZmlhvz]*)/g)) {
    const n = (args.match(/-?(?:\d*\.\d+|\d+)/g) || []).map(Number);
    const rel = c === c.toLowerCase();
    const C = c.toUpperCase();
    if (C === "Z") { x = sx; y = sy; continue; }
    const step = C === "H" || C === "V" ? 1 : 2;
    for (let i = 0; i < n.length; i += step) {
      if (C === "H") x = rel ? x + n[i] : n[i];
      else if (C === "V") y = rel ? y + n[i] : n[i];
      else { x = rel ? x + n[i] : n[i]; y = rel ? y + n[i + 1] : n[i + 1]; }
      if (C === "M" && i === 0) { sx = x; sy = y; }
      out.push([x, y]);
    }
  }
  return out;
}

test("Home ▸ File's three icons: stroke icons on the 24 grid, one line weight, round ends, the text's colour", () => {
  for (const name of ["save", "saveAs", "checkpoint"]) {
    const svg = ICONS[name];
    assert.ok(svg, name);
    assert.match(svg, /viewBox="0 0 24 24"/, name);
    assert.match(svg, /fill="none"/, `${name}: lines only`);
    assert.match(svg, /stroke="currentColor"/, `${name}: the text's colour`);
    assert.match(svg, /stroke-width="1\.7"/, `${name}: the one line weight`);
    assert.match(svg, /stroke-linecap="round"/, name);
    assert.match(svg, /stroke-linejoin="round"/, name);
    assert.ok(svg.includes(`d="${SAVE_PATHS[name]}"`), `${name}: its drawing`);
    // (inside the grid with room for the line's round end: half of 1.7)
    for (const [x, y] of points(SAVE_PATHS[name])) {
      assert.ok(x >= 0.85 && x <= 23.15 && y >= 0.85 && y <= 23.15, `${name}: ${x},${y} inside the grid`);
    }
  }
});

test("Save is the disk; Save As and Checkpoint are the same disk, cut back at the lower right for a pencil and a bookmark", () => {
  assert.equal(SAVE_PATHS.save, "M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6");
  const cut = "M12 20H5V4h11l3 3v4M8 4v5h7V4M8 20v-6h4v6";
  assert.ok(SAVE_PATHS.saveAs.startsWith(cut));
  assert.ok(SAVE_PATHS.checkpoint.startsWith(cut));
  assert.notEqual(SAVE_PATHS.saveAs, SAVE_PATHS.checkpoint);
  // (what's added sits in the corner the disk gave up: right of x 12, below y 11)
  for (const name of ["saveAs", "checkpoint"]) {
    const extra = points(SAVE_PATHS[name].slice(cut.length));
    assert.ok(extra.length >= 4, name);
    for (const [x, y] of extra) assert.ok(x > 12.5 && y > 11.5, `${name}: ${x},${y} in the corner`);
  }
});
