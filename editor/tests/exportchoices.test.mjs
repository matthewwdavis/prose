// What an export asks before it's made (exportchoices.js): leaving out the figures' pictures or
// legends in every format, Google Docs and the author details for Word.
import { test } from "node:test";
import assert from "node:assert/strict";
import { choicesFor, anyChoice, choicesHtml } from "../src/exportchoices.js";

const boxes = (html) => [...html.matchAll(/<input type="checkbox" class="([\w-]+)"( checked)?>/g)].map((m) => m[1] + (m[2] ? " on" : ""));

test("every format with figures asks about their pictures and their legends, both off", () => {
  for (const kind of ["pdf", "docx", "latex"]) {
    const c = choicesFor(kind, { figures: true });
    assert.equal(c.figures, true, kind);
    const html = choicesHtml(kind, c);
    assert.deepEqual(boxes(html).slice(0, 2), ["ec-pictures", "ec-legends"], kind);
    assert.ok(html.includes("Leave out figure pictures") && html.includes("Leave out figure legends"), kind);
  }
});

test("Google Docs is asked for Word only, off, and only with figures (nothing else differs)", () => {
  assert.deepEqual(boxes(choicesHtml("docx", choicesFor("docx", { figures: true }))), ["ec-pictures", "ec-legends", "ec-google"]);
  assert.deepEqual(boxes(choicesHtml("pdf", choicesFor("pdf", { figures: true }))), ["ec-pictures", "ec-legends"]);
  assert.equal(anyChoice(choicesFor("docx", {})), false);
});

test("nothing to choose, nothing asked: a PDF without figures; authors are Word's alone", () => {
  assert.equal(anyChoice(choicesFor("pdf", { figures: false, authors: 3 })), false);
  assert.equal(anyChoice(choicesFor("latex", { authors: 3 })), false);
  assert.deepEqual(choicesFor("docx", { authors: 3 }), { figures: false, google: false, details: true });
});

test("the author details keep the answer the document remembers; the figures' never do", () => {
  const c = choicesFor("docx", { figures: true, authors: 2 });
  const html = choicesHtml("docx", c, { authors: 2, blanks: 1, details: true });
  assert.deepEqual(boxes(html), ["ec-pictures", "ec-legends", "ec-google", "ec-details on"]);
  assert.ok(html.includes("(1 of 2 authors have a blank)"));
});

test("Copy for Google Docs is a copy that comes back: whole, and not asked again", () => {
  assert.deepEqual(choicesFor("docx", { figures: true, authors: 1, google: true }), { figures: false, google: false, details: true });
  assert.equal(anyChoice(choicesFor("docx", { figures: true, google: true })), false);
});
