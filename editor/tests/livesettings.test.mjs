// Which of a document's settings are everyone's during a session and which stay each person's own (livesettings.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { PERSONAL, SHARED, sharedSettings, withMine } from "../src/livesettings.js";

test("every setting a document can have is on one of the two lists, and on one alone", () => {
  const dir = new URL("../src/", import.meta.url), used = new Set();
  for (const f of readdirSync(dir)) if (f.endsWith(".js") && !f.startsWith("selftest")) for (const m of readFileSync(new URL(f, dir), "utf8").matchAll(/(?:this|app)\.settings\.([a-zA-Z]+)\s*=[^=]/g)) used.add(m[1]);
  const load = readFileSync(new URL("app.js", dir), "utf8"), at = load.indexOf("this.settings = { journal: this.info");
  for (const m of load.slice(at, load.indexOf("};", at)).matchAll(/(?:^|[{,]\s*)([a-zA-Z]+): /gm)) used.add(m[1]);
  assert.ok(used.size > 30);
  const known = [...SHARED, ...Object.keys(PERSONAL)];
  assert.deepEqual([...used].filter((k) => !known.includes(k)), []);
  assert.equal(new Set(known).size, known.length);
});

const VS = { list: [{ name: "Paper", journal: null }, { name: "Thesis", journal: "general" }], shown: null, all: null };

test("yours aren't sent, and aren't replaced by the others'", () => {
  const mine = { id: "d1", journal: "nature", grammarIgnored: ["a"], googleDocs: [{ id: "g" }], hyphenate: false, versions: VS }, theirs = { id: "d2", journal: "science", grammarIgnored: ["b"], hyphenate: true, versions: VS, copyOf: { n: 1 } };
  const sent = sharedSettings(theirs);
  for (const k of Object.keys(PERSONAL)) assert.ok(!(k in sent), k);
  assert.deepEqual(withMine(sent, mine), { id: "d1", journal: "science", grammarIgnored: ["a"], googleDocs: [{ id: "g" }], hyphenate: true, versions: VS });
});

test("which version you look at is your own, with the journal its pages are in; the versions themselves are everyone's", () => {
  // (the starter looks at the Thesis version, the other at Paper: each has the same document)
  const starter = { journal: "general", versions: { ...VS, shown: "Thesis", all: "nature" } }, sent = sharedSettings(starter);
  assert.deepEqual([sent.journal, sent.versions.shown], ["nature", null]);
  const other = withMine(sent, { versions: { ...VS, shown: "Paper" } });
  assert.deepEqual([other.journal, other.versions.shown, other.versions.all], ["nature", "Paper", "nature"]);
  assert.deepEqual(sharedSettings(other), sent, "nothing for either to put right");
  const thesis = withMine(sent, { versions: { ...VS, shown: "Thesis" } });
  assert.equal(thesis.journal, "general");
  assert.deepEqual(sharedSettings(thesis), sent);
  // (one that's been taken out isn't shown any more)
  assert.equal(withMine({ journal: "nature", versions: { ...VS, list: [VS.list[0]] } }, { versions: { ...VS, shown: "Thesis" } }).versions.shown, null);
});

test("a journal this computer hasn't got stays the document's", () => {
  assert.equal(sharedSettings({ journal: "general", journalWanted: "bmc-plants" }).journal, "bmc-plants");
});
