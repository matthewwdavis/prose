// What a change touched (touched.js): against the plain way, each map's ranges carried through all the later ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { touchedBy } from "../src/touched.js";

test("the places a change touched, for changes of many steps: every one covered, none twice", () => {
  let seed = 7;
  const below = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
  for (let round = 0; round < 300; round++) {
    const { tr } = EditorState.create({ doc: schema.nodes.doc.create(null, [schema.nodes.title.create(null, schema.text("Birch")), schema.nodes.paragraph.create(null, schema.text("one two three four five six seven eight nine ten"))]) });
    for (let k = 1 + below(6); k > 0; k--) { const a = 8 + below(tr.doc.content.size - 12), b = a + below(4); if (below(3)) tr.insertText("xyz".slice(0, 1 + below(3)), a); else tr.delete(a, Math.min(b, tr.doc.content.size - 1)); }
    const got = touchedBy(tr), plain = [];
    tr.mapping.maps.forEach((map, i) => map.forEach((s, e, a, b) => { const rest = tr.mapping.slice(i + 1); plain.push([rest.map(a, -1), rest.map(b, 1)]); }));
    for (const [a, b] of plain) assert.ok(got.some(([x, y]) => x <= a && y >= b), `round ${round}: ${a}-${b} in ${JSON.stringify(got)}`);
    for (const [x, y] of got) assert.ok(plain.some(([a]) => a === x) && plain.some(([, b]) => b === y), `round ${round}: ${x}-${y} is one that was touched`);
    assert.ok(got.every(([x], i) => !i || x > got[i - 1][1]));
  }
});

test("three thousand letters written away from the other person are one document again in a moment", async () => {
  const { pair } = await import("./lifecycles.mjs"), { relayProcess, until } = await import("./liverelays.mjs");
  const relay = await relayProcess(), p = await pair(relay.address, "far#"), { ann, ben } = p;
  try {
    await ann.app.together.start();
    await until(() => ann.live, "Ann's session");
    await until(async () => await ben.app.together.look(), "the invitation");
    await ben.app.together.join();
    await until(() => ben.live, "Ben in it");
    ben.drop();
    ben.app.select(44);
    for (let i = 0; i < 3000; i++) await ben.app.type(i % 6 ? "a" : " ");
    ann.app.select(11);
    for (let i = 0; i < 300; i++) await ann.app.type(i % 6 ? "b" : " ");
    let longest = 0, last = performance.now();
    const beat = setInterval(() => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; }, 5);
    ben.back();
    await until(() => ben.live && !ben.app.live.waiting && !ben.app.live.back && ann.doc.eq(ben.doc), "one text", 120000);
    clearInterval(beat);
    // (0.1 s on the computer it was written on; it was 40 s with every letter looked for by itself)
    assert.ok(longest < 5000, `${Math.round(longest)} ms with nothing else done`);
  } finally { p.over(); await relay.close(); }
});
