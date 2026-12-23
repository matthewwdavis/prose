// A co-author's save besides its text: what comes in, and the settings that stay as yours (sharedrest.js)
import test from "node:test";
import assert from "node:assert/strict";
import { sharedRest, keptLine, like, WORDS, QUIET } from "../src/sharedrest.js";

const go = (b, o, t, more = {}) => sharedRest({ base: { meta: {}, settings: b }, ours: { meta: {}, settings: o, references: [] }, theirs: { meta: {}, settings: t, references: [] }, ...more });
const was = { journal: "nature", raggedRight: false, styles: {}, font: null };

test("settings only they changed stay as yours, each named with what it is there and here", () => {
  const { rest, kept } = go(was, was, { ...was, journal: "cell", journalName: "Cell", raggedRight: true, styles: { h1: { size: 14 } }, font: { font: "Arial", size: 11 }, limits: { abstract: 150 } });
  assert.deepEqual([rest.settings, rest.taken.settings, rest.clashes.settings], [{}, [], []]);
  assert.deepEqual(kept.map((x) => [x.key, x.both]), [["journal", false], ["journalName", false], ["raggedRight", false], ["styles", false], ["font", false], ["limits", false]].filter(([k]) => k !== "journalName"));
  const names = { nature: "Nature", cell: "Cell" };
  assert.deepEqual(kept.map((x) => keptLine(x, "Dana’s", (k) => names[k])), ["The journal: Cell in Dana’s version, Nature here", "The text’s right edge: on in Dana’s version, off here",
    "The styles: Heading 1", "The font: Arial 11 pt in Dana’s version, the journal’s here", "The limits"]);
  assert.deepEqual(kept[0].theirs, { journal: "cell", journalName: "Cell", journalVersion: undefined, journalWanted: undefined });
});

test("one you both changed is said too, one said before only when it's different again", () => {
  const { kept } = go(was, { ...was, journal: "science" }, { ...was, journal: "cell" });
  assert.match(keptLine(kept[0], "Dana’s"), /^The journal: cell in Dana’s version, science here \(you both changed it\)$/);
  assert.equal(go(was, was, { ...was, journal: "cell" }, { told: kept }).kept.length, 0);
  assert.equal(go(was, was, { ...was, journal: "pnas" }, { told: kept }).kept.length, 1);
  assert.equal(go(was, { ...was, journal: "cell" }, { ...was, journal: "cell" }).kept.length, 0, "the same in both");
});

test("words written about the paper come in, and what prose notes for itself, unsaid", () => {
  const theirs = { ...was, abbreviations: [{ short: "ROS", long: "reactive oxygen species" }], terms: [{ name: "ecoli" }], blocksPlaced: true, googleDoc: { id: "g" } };
  const { rest, kept } = go(was, was, theirs);
  assert.deepEqual([kept, rest.settings, rest.taken.settings.sort()], [[], { abbreviations: theirs.abbreviations, terms: theirs.terms, blocksPlaced: true, googleDoc: { id: "g" } }, ["abbreviations", "terms"]]);
  assert.ok(!WORDS.some((k) => QUIET.includes(k)));
  const info = sharedRest({ base: { meta: { keywords: ["leaf"] }, settings: {} }, ours: { meta: { keywords: ["leaf"] }, settings: {}, references: [] }, theirs: { meta: { keywords: ["leaf", "root"] }, settings: {}, references: [] } });
  assert.deepEqual([info.rest.meta, info.rest.taken.meta], [{ keywords: ["leaf", "root"] }, ["keywords"]]);
});

test("Layout versions added on both sides: hers used would keep yours too", () => {
  const v = (...n) => ({ list: n.map((name) => ({ name })), shown: null, all: null });
  const { rest, kept } = go({ versions: v("Short") }, { versions: v("Short", "Talk") }, { versions: v("Short", "Thesis") });
  assert.equal("versions" in rest.settings, false);
  assert.deepEqual(kept[0].theirs.versions.list.map((x) => x.name), ["Short", "Talk", "Thesis"]);
});

test("a theme is one thing with its look", () => {
  const { kept } = go({}, {}, { look: { a: 1 }, docTheme: "calm" });
  assert.deepEqual(kept.map((x) => [x.key, Object.keys(x.theirs)]), [["look", ["look", "docTheme"]]]);
  assert.deepEqual(go({}, {}, { docTheme: "calm" }).kept.map((x) => x.key), ["docTheme"]);
});

test("which Layout version shows, on either side, is no setting changed: the document's own journal counts", () => {
  const list = [{ id: "v1", journal: "cell" }], doc = { ...was, versions: { list, shown: null } };
  const shown = { ...was, journal: "cell", journalName: "Cell", versions: { list, shown: "v1", all: "nature" } };
  for (const [ours, theirs] of [[doc, shown], [shown, doc], [shown, shown]]) assert.deepEqual(go(like(doc, ours), like(ours, ours), like(theirs, ours)).kept, []);
  const { kept } = go(like(doc, shown), like(shown, shown), like({ ...doc, journal: "pnas" }, shown));
  assert.deepEqual(kept.map((x) => [x.key, x.theirs.journal, x.mine.journal]), [["journal", "pnas", "nature"]]);
});

test("a list of words you both changed is offered; where nothing comes in by itself (Review and History ▸ Combine), so is one only they changed", () => {
  const abbr = (...n) => n.map((short) => ({ short, long: `${short} in full` })), b = { ...was, abbreviations: abbr("ABA") };
  const both = go(b, { ...was, abbreviations: abbr("ABA", "JA") }, { ...was, abbreviations: abbr("ABA", "ROS") });
  assert.deepEqual([both.rest.settings, both.rest.clashes.settings, both.kept.map((x) => x.key)], [{}, [], ["abbreviations"]]);
  assert.equal(keptLine(both.kept[0], "Dana’s"), "The abbreviations: ROS, JA (you both changed it)");
  const offer = go(b, b, { ...b, journal: "cell", abbreviations: abbr("ROS"), blocksPlaced: true }, { offer: true });
  assert.deepEqual([offer.rest.settings, offer.rest.taken.settings, offer.kept.map((x) => x.key).sort()], [{ blocksPlaced: true }, [], ["abbreviations", "journal"]]);
  assert.equal(keptLine(offer.kept.find((x) => x.key === "journal"), "", undefined, "“Short draft”"), "The journal: cell in “Short draft”, nature here");
});
