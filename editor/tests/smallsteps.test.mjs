// A document made into another by the smallest steps (smallsteps.js): always exactly the other one, whatever was
// done in between, and what someone else writes in it at the same moment is there afterwards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Transform } from "prosemirror-transform";
import { Room, randomSession, textActions, blockActions, historyActions, richDoc, appPlugins } from "./together.mjs";
import { gentleStep } from "../src/gentlesteps.js";
import { smallest } from "../src/smallsteps.js";
import { schema } from "../src/schema.js";

const N = schema.nodes, p = (s) => N.paragraph.create(null, s ? schema.text(s) : null), doc = (...c) => N.doc.create(null, [N.title.create(null, schema.text("Leaves")), ...c]);
const size = (tr) => tr.steps.reduce((n, s) => { s.getMap().forEach((a, b, c, d) => { n += b - a + d - c; }); return n; }, 0);

test("only what differs is touched: a word, a paragraph put in between two, a mark, a setting", () => {
  const a = doc(p("Leaves grow wide in wet summers."), p("Roots reach deep."), N.figure.create({ id: "f", asset: "x" }, N.figcaption.create(null, schema.text("Leaves."))));
  const b = doc(p("Leaves grow broad in wet summers."), p("New here."), p("Roots reach deep."), N.figure.create({ id: "f", asset: "x", alt: "A leaf" }, N.figcaption.create(null, schema.text("Leaves."))));
  const tr = new Transform(a);
  assert.equal(smallest(tr, b), true);
  assert.ok(tr.doc.eq(b));
  assert.ok(size(tr) <= "wide".length + "broad".length + "New here.".length + 2 + 4, `${size(tr)}`);
  const c = new Transform(a);
  assert.equal(smallest(c, a), true);
  assert.equal(c.steps.length, 0);
});

test("a section moved: the others aren't touched, and what someone types in one of them at the same moment stays there", () => {
  const h = (s) => N.heading.create({ level: 1, id: "" }, schema.text(s));
  const a = doc(h("Results"), p("Wide leaves."), h("Methods"), p("Two trees."), h("Discussion"), p("So be it."));
  const b = doc(h("Results"), p("Wide leaves."), h("Discussion"), p("So be it."), h("Methods"), p("Two trees."));
  const tr = new Transform(a);
  assert.equal(smallest(tr, b), true);
  const other = new Transform(a), at = a.content.size - 1;
  other.insert(at, schema.text(" Always."));
  const wide = tr.steps.map((s, i) => gentleStep(s, tr.docs[i]));
  const back = new Transform(other.doc);
  for (const s of wide) { const now = s.map(other.mapping); if (now) back.step(now); }
  assert.match(back.doc.textContent, /Always/);
});

test("from any document of a random session to any other: exactly that one", () => {
  let tried = 0, whole = 0;
  const seen = [];
  for (let seed = 1; seed <= 60; seed++) {
    seen.length = 0;
    randomSession(seed, { doc: richDoc(), threads: {}, plugins: appPlugins, track: seed % 2 === 0, turns: 25, actions: { ...textActions, ...blockActions, ...historyActions }, log: (what, who) => { if (seen.length < 40) seen.push(who.state.doc); } });
    for (let i = 0; i + 1 < seen.length; i += 3) {
      const tr = new Transform(seen[i]), to = seen[(i * 7 + 5) % seen.length];
      tried++;
      if (smallest(tr, to)) assert.ok(tr.doc.content.eq(to.content), `session ${seed}, ${i}`); else { whole++; assert.equal(tr.steps.length, 0); }
    }
  }
  assert.ok(whole < tried / 20, `${whole} of ${tried}`);
});
