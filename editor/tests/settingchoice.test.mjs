// A co-author's setting used in place of yours, and yours again (settingchoice.js): each a step ⌘Z takes back
import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { history, undo, redo } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { chooseSetting, usesTheirs, whyNot, follow } from "../src/settingchoice.js";
import { sharedRest, like } from "../src/sharedrest.js";
import { settingsChange, settingsOf } from "../src/docstyles.js";

const N = schema.nodes, t = (s, ...m) => schema.text(s, m);
// (as much of the app as a choice needs: app.js baseDispatch, dispatchSettings)
function open(settings, ...words) {
  const app = { settings, info: { journals: { nature: { name: "Nature" }, cell: { name: "Cell" }, science: { name: "Science" }, plant: { name: "Plant Notes", library: true, library_version: 3 } } }, chosen: [], dirty: 0,
    markDirty() { app.dirty++; }, settingChosen(key) { app.chosen.push(key); },
    rawDispatch(tr) { app.view.state = app.view.state.apply(tr); follow(app, tr); Object.assign(app.settings, settingsOf(tr, app.settings) || {}); },
    dispatchSettings(changes) { const tr = settingsChange(app.view.state, app.settings, changes); if (tr) app.rawDispatch(tr); } };
  app.view = { state: EditorState.create({ doc: N.doc.create(null, N.paragraph.create(null, words.length ? words : t("Trees."))), schema, plugins: [history()] }) };
  app.undo = () => undo(app.view.state, app.rawDispatch);
  app.redo = () => redo(app.view.state, app.rawDispatch);
  return app;
}
const offered = (app, base, theirs) => sharedRest({ offer: true, base: { meta: {}, settings: like(base, app.settings) }, ours: { meta: {}, settings: like(app.settings, app.settings), references: [] }, theirs: { meta: {}, settings: like(theirs, app.settings), references: [] } }).kept;

test("each used, put back, undone and done again, one step each; nothing taken by itself", () => {
  const was = () => ({ journal: "nature", raggedRight: false, abbreviations: [], styles: {}, exchanges: [], limits: null });
  const theirs = { ...was(), journal: "plant", raggedRight: true, abbreviations: [{ short: "ROS", long: "reactive oxygen species" }], styles: { h1: { size: 14 } }, exchanges: [{ from: "SFL1", to: "SFL-1" }] };
  const app = open(was()), items = offered(app, was(), theirs);
  assert.deepEqual(items.map((x) => x.key).sort(), ["abbreviations", "exchanges", "journal", "raggedRight", "styles"]);
  assert.deepEqual([app.settings, app.dirty], [was(), 0]);
  for (const item of items) {
    const doc = app.view.state.doc, reads = () => JSON.stringify(app.settings[item.key]), mine = reads(), hers = JSON.stringify(theirs[item.key]);
    chooseSetting(app, item, true, items);
    assert.deepEqual([reads(), usesTheirs(app, item)], [hers, true], item.key);
    app.undo();
    assert.deepEqual([reads(), usesTheirs(app, item)], [mine, false], `${item.key} undone`);
    app.redo();
    assert.equal(reads(), hers, `${item.key} done again`);
    chooseSetting(app, item, false, items);
    assert.deepEqual([reads(), usesTheirs(app, item)], [mine, false], `${item.key} mine`);
    app.undo();
    assert.equal(reads(), hers, `${item.key}: mine undone`);
    assert.ok(app.view.state.doc.eq(doc));
  }
});

test("a journal comes with its name and version as this computer has them, and yours with its own", () => {
  const app = open({ journal: "nature", journalName: undefined }), [item] = offered(app, { journal: "nature" }, { journal: "plant", journalName: "Plant Notes (old)", journalVersion: 1 });
  chooseSetting(app, item, true);
  assert.deepEqual(app.settings, { journal: "plant", journalName: "Plant Notes", journalVersion: 3 });
  chooseSetting(app, item, false);
  assert.deepEqual(app.settings, { journal: "nature" });
  assert.match(whyNot(app, offered(app, { journal: "nature" }, { journal: "my_own" })[0]), /isn’t on this computer/);
  const [file] = offered(app, { valuesFile: null }, { valuesFile: "/Users/x/values.csv", journal: "nature" });
  assert.deepEqual([whyNot(app, file, { away: true }), whyNot(app, file)], ["on their computer", ""]);
});

test("a setting changed since in another way isn't undone over; Back to Mine gives back what it took the place of", () => {
  const app = open({ journal: "nature" }), [item] = offered(app, { journal: "nature" }, { journal: "cell" });
  chooseSetting(app, item, true);
  app.settings.journal = "science";   // (Layout ▸ Journal)
  app.undo();
  assert.equal(app.settings.journal, "science");
  assert.equal(usesTheirs(app, item), false);
  chooseSetting(app, item, true);
  chooseSetting(app, item, false);
  assert.equal(app.settings.journal, "science");
});

test("two co-authors' journals: yours is yours, whoever's was taken before", () => {
  const app = open({ journal: "nature" }), items = [...offered(app, { journal: "nature" }, { journal: "cell" }), ...offered(app, { journal: "nature" }, { journal: "science" })];
  chooseSetting(app, items[0], true, items);
  chooseSetting(app, items[1], true, items);
  assert.deepEqual(items.map((x) => usesTheirs(app, x)), [false, true]);
  chooseSetting(app, items[1], false, items);
  assert.equal(app.settings.journal, "nature");
});

test("with a Layout version shown, the document's own journal is the one that changes; versions the text is in are never lost", () => {
  const v = (...n) => n.map((name) => ({ name, journal: null }));
  const app = open({ journal: "cell", versions: { list: v("Short", "Talk"), shown: "Short", all: "nature" } }, t("Trees "), t("grow.", schema.marks.version.create({ names: ["Talk"] })));
  const [j] = offered(app, { journal: "nature", versions: { list: v("Short", "Talk") } }, { journal: "science", versions: { list: v("Short", "Talk") } });
  chooseSetting(app, j, true);
  assert.deepEqual([app.settings.journal, app.settings.versions.all], ["cell", "science"]);
  app.undo();
  assert.equal(app.settings.versions.all, "nature");
  // (theirs has neither: the one shown closes, in the document's journal; the one with text in it stays)
  const [item] = offered(app, { journal: "nature", versions: { list: v("Short", "Talk") } }, { journal: "nature", versions: { list: v("Thesis") } });
  chooseSetting(app, item, true);
  assert.deepEqual([app.settings.versions.list.map((x) => x.name), app.settings.versions.shown, app.settings.journal], [["Thesis", "Talk"], null, "nature"]);
  app.undo();
  assert.deepEqual(app.settings.versions.list.map((x) => x.name), ["Short", "Talk"]);
});
