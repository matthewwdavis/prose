// A built-in journal's id that has changed: the editor maps a document's ids as the Python side does
// (journalids.js; prose/journals.py current_settings; tests/test_journal_rename.py)
import { test } from "node:test";
import assert from "node:assert/strict";
import { currentKey, currentSettings } from "../src/journalids.js";

const RENAMED = { journal_before: "journal_now" };   // (a made-up table, as the app's info sends the real one: renamedJournals)

test("an old id is its new one; any other key, a journal of your own's too, stays", () => {
  assert.equal(currentKey("journal_before", RENAMED), "journal_now");
  assert.equal(currentKey("nature", RENAMED), "nature");
  assert.equal(currentKey("my_journal_before", RENAMED), "my_journal_before");
  assert.equal(currentKey(undefined, RENAMED), undefined);
  assert.equal(currentKey("toString", RENAMED), "toString");   // (only the table's own entries)
  assert.equal(currentKey("journal_before", undefined), "journal_before");   // (an older app with no table: as it is)
});

test("a document's journal, the journal its cover letter is for and its versions' journals are mapped", () => {
  const old = { journal: "journal_before", forJournal: "journal_before", submission: true,
    versions: { list: [{ name: "Preprint", journal: "journal_before" }, { name: "Paper", journal: "nature" }], shown: "Paper", all: "journal_before" } };
  const got = currentSettings(old, RENAMED);
  assert.deepEqual(got, { journal: "journal_now", forJournal: "journal_now", submission: true,
    versions: { list: [{ name: "Preprint", journal: "journal_now" }, { name: "Paper", journal: "nature" }], shown: "Paper", all: "journal_now" } });
  assert.equal(old.journal, "journal_before", "the settings passed in are left as they were");
  const same = { journal: "nature", versions: { list: [{ name: "A", journal: null }] } };
  assert.equal(currentSettings(same, RENAMED), same, "nothing to change: the same object");
  assert.equal(currentSettings(null, RENAMED), null);
});
