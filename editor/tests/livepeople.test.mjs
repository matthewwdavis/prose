// Who's in a session (livepeople.js): names' initials, the colour each has and how far the colours are from each other,
// where a cursor is once the text has moved on, and how often it's said.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { StepMap } from "prosemirror-transform";
import { COLOURS, CURSOR_EVERY, Moves, Pace, colourFor, initials, placeBefore, through } from "../src/livepeople.js";

test("initials: first and last name, one sign for one word, in any writing", () => {
  assert.deepEqual(["Ana Ruiz", "Mika", "jean-luc picard", "Ana María de la Cruz", "李雷", "Émile Zola", "  ", "", null, "R. A. Fisher", "🌿 Fern"].map(initials), ["AR", "M", "JP", "AC", "李", "ÉZ", "?", "?", "?", "RF", "F"]);
});

test("a colour each, the same in every window, kept by who comes back, and free again for nobody else", () => {
  const people = new Map(), come = (sender, id, was) => { const colour = colourFor(people, { id, was }); people.set(sender, { id, colour }); return colour; };
  assert.equal(come("a", "ann"), 0);
  assert.equal(come("b", "ben"), 1);
  assert.equal(come("b2", "ben", "b"), 1, "back after a crash");
  people.get("b2").left = 5;
  assert.equal(come("b3", "ben"), 1, "back after leaving");
  assert.equal(come("c", "cy"), 2);
  assert.equal(come("a2", "ann"), 3, "the same person on a second computer, both there: two colours");
  for (let i = 0; i < 9; i++) { const c = come(`x${i}`, `x${i}`); assert.ok(c >= 0 && c < COLOURS); }
});

// The colours themselves, as the stylesheet has them: read as text on what's behind them, and told apart, by colour-blind
// eyes too (Machado et al. 2009, at its strongest; the distance is OKLab's, times 100)
const css = readFileSync(new URL("../../prose/ui/css/together.css", import.meta.url), "utf8");
const themes = readFileSync(new URL("../../prose/themes.py", import.meta.url), "utf8");
const block = (start) => { const i = css.indexOf(start); assert.ok(i >= 0, start); return css.slice(i, css.indexOf("}", i)); };
const palette = (start) => { const b = block(start); return { who: [...b.matchAll(/--who-(\d): (#[0-9a-f]{6})/g)].map((m) => m[2]), on: (/--on-who: (#[0-9a-f]+)/.exec(b)[1]).replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3") }; };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const light = (h) => { const [r, g, b] = rgb(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const EYES = { usual: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]], tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]] };
const seen = (h, eyes) => {
  const l = rgb(h).map(lin), [r, g, b] = EYES[eyes].map((x) => Math.max(0, x[0] * l[0] + x[1] * l[1] + x[2] * l[2]));
  const [L, M, S] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
  return [0.2104542553 * L + 0.793617785 * M - 0.0040720468 * S, 1.9779984951 * L - 2.428592205 * M + 0.4505937099 * S, 0.0259040371 * L + 0.7827717662 * M - 0.808675766 * S];
};
const apart = (a, b, eyes) => { const x = seen(a, eyes), y = seen(b, eyes); return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };

test("the colours: readable as text in a light and a dark window (4.5:1), and apart for every kind of eye", () => {
  const own = (theme, key) => new RegExp(`"${theme}": \\{[\\s\\S]*?"${key}": "(#[0-9a-f]+)"`).exec(themes)[1].replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3");
  for (const [theme, at] of [["light", ":root {"], ["dark", ':root[data-theme="dark"] {']]) {
    const { who, on } = palette(at);
    assert.equal(who.length, COLOURS);
    for (const c of who) {
      for (const key of ["page", "surface", "chrome"]) assert.ok(contrast(c, own(theme, key)) >= 4.5, `${c} on the ${theme} ${key}: ${contrast(c, own(theme, key)).toFixed(2)}`);
      assert.ok(contrast(c, on) >= 4.5, `the initials on ${c}`);
    }
    for (const eyes of Object.keys(EYES)) for (let i = 0; i < who.length; i++) for (let j = 0; j < i; j++) assert.ok(apart(who[i], who[j], eyes) >= 12, `${who[i]} and ${who[j]}, ${eyes}: ${apart(who[i], who[j], eyes).toFixed(1)}`);
  }
  // (a white page in a dark window has the light ones)
  assert.deepEqual(palette(':root[data-page="white"] .ProseMirror {'), palette(":root {"));
});

const put = (at, n) => new StepMap([at, 0, n]), take = (at, n) => new StepMap([at, n, 0]), step = (map) => ({ getMap: () => map });

test("a cursor goes with its own person's typing, and stays before what others put in at the same place", () => {
  const m = new Moves(5);
  m.add(put(10, 3), "ben");   // Ben types three letters where his cursor is
  m.add(put(13, 2), "ann");   // Ann two at the same place
  m.add(put(2, 4), "ann");
  assert.deepEqual(m.place([5, 10, 10, "t"], "ben"), [17, 17, "t"]);
  assert.deepEqual(m.place([5, 10, 10, "t"], "cy"), [14, 14, "t"]);
  m.add(take(0, 40), "ann");
  assert.deepEqual(m.place([5, 10, 10, "t"], "ben"), [0, 0, "t"]);
});

test("a cursor from a version that's not here yet waits; from one long gone it isn't guessed", () => {
  const m = new Moves(0, 10);
  assert.equal(m.place([1, 3, 3, "t"], "ben"), null);
  for (let i = 0; i < 12; i++) m.add(put(0, 1), "ann");
  assert.equal(m.version, 12);
  assert.equal(m.place([1, 3, 3, "t"], "ben"), null);
  assert.deepEqual(m.place([2, 3, 3, "t"], "ben"), [13, 13, "t"]);
});

test("said in the text as everyone has it: what's typed and not sent taken off, and found again after it", () => {
  const mine = [step(put(10, 4)), step(put(3, 2))];
  assert.equal(placeBefore(16, mine), 10);
  assert.equal(placeBefore(4, mine), 3);
  assert.deepEqual(through([placeBefore(16, mine), placeBefore(4, mine), "t"], mine, 1), [16, 5, "t"]);
});

test("said at once, then no more often than its pace, with the last place always said", () => {
  let now = 0, timers = [];
  const said = [], pace = new Pace(CURSOR_EVERY, () => { said.push(now); }, { now: () => now, later: (run, ms) => { const t = { at: now + ms, run }; timers.push(t); return t; }, clear: (t) => { timers = timers.filter((x) => x !== t); } });
  const to = (end) => { for (; now < end; now += 10) { for (const t of timers.filter((x) => x.at <= now)) { timers = timers.filter((x) => x !== t); t.run(); } if (now % 30 === 0 && now < 3000) pace.ask(); } };
  to(5000);   // (a key held down for 3 s: an arrow 33 times a second)
  assert.equal(said[0], 0);
  assert.ok(said.length <= 3000 / CURSOR_EVERY + 2, `${said.length} times`);
  for (let i = 1; i < said.length; i++) assert.ok(said[i] - said[i - 1] >= CURSOR_EVERY);
  assert.ok(said.at(-1) >= 2970, "the last move");
  pace.ask();
  pace.ask();
  pace.stop();
  assert.equal(timers.length, 0);
});
test("what needn't be said doesn't use up the pace", () => {
  let now = 0, said = 0, worth = false;
  const pace = new Pace(400, () => { if (!worth) return false; said++; }, { now: () => now });
  for (; now < 100; now += 10) pace.ask();
  worth = true;
  pace.ask();
  assert.equal(said, 1);
});
