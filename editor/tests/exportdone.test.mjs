// The export panel when an export finishes (exportdone.js): which finished exports close by
// themselves, and the countdown (held while the pointer is over it or the keyboard is in it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { exportNotes, closesByItself, CloseTimer, CLOSE_AFTER_MS, FADE_MS } from "../src/exportdone.js";

// Timers that run only when the test moves the clock on
function fakeClock() {
  let now = 0, next = 1;
  const due = new Map();
  return {
    set: (f, ms) => { const id = next++; due.set(id, { at: now + ms, f }); return id; },
    clear: (id) => { due.delete(id); },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const [id, t] = [...due.entries()].sort((a, b) => a[1].at - b[1].at)[0] || [];
        if (id === undefined || t.at > end) break;
        due.delete(id);
        now = t.at;
        t.f();
      }
      now = end;
    },
    pending: () => due.size,
  };
}

const timer = (opts = {}) => {
  const clock = fakeClock();
  const log = [];
  const t = new CloseTimer({ timers: clock, onFade: () => log.push("fade"), onUnfade: () => log.push("unfade"), onClose: () => log.push("close"), ...opts });
  return { t, clock, log };
};

const closes = (kind, result, j) => closesByItself({ notes: exportNotes(kind, result, j) });

test("a plain success closes by itself: PDF, Word, LaTeX that compiles, cover letter, downloads", () => {
  assert.equal(closes("pdf", { path: "/a/x.pdf", accessible: true }), true);
  assert.equal(closes("pdf", { path: "/a/x.pdf", accessible: false, reason: "a figure has no alt text" }, { name: "Nature" }), true);
  assert.equal(closes("docx", { path: "/a/x.docx" }), true);
  assert.equal(closes("docx", { path: "/a/x.docx", supplement: "/a/x – Supplementary Information.docx" }), true);
  assert.equal(closes("latex", { path: "/a/x.zip", pdf: true }, { name: "Nature" }), true);
  assert.equal(closes("pdf", { path: "/a/letter.pdf", typeset: "latex" }), true);
  assert.equal(closes("languagetool", { path: "/lt" }), true);
  assert.equal(closes("wordnet", { path: "/wn" }), true);
});

test("a success with a warning stays: LaTeX that didn't compile, the standard look, a provisional template, figures made pictures, a thesis PDF not accessible, a letter without its design", () => {
  assert.equal(closes("latex", { pdf: false }, { name: "Nature" }), false);
  assert.equal(closes("latex", { pdf: true, notes: ["Your fonts and styles couldn't be typeset in LaTeX"] }, { name: "Nature" }), false);
  assert.equal(closes("latex", { pdf: true }, { name: "Genome Research", latex_provisional: true }), false);
  assert.equal(closes("pdf", { accessible: true, figures: "pictures (600 dpi)" }, { thesis: true }), false);
  assert.equal(closes("pdf", { accessible: false, reason: "a figure has no alt text" }, { thesis: true }), false);
  assert.equal(closes("pdf", { typeset: "typst", note: "Tectonic isn't here, so prose's own pages made the PDF" }), false);
});

test("the Submission Package always stays: it lists the files it made", () => {
  const notes = exportNotes("package", { files: ["Manuscript.pdf", "Fig1.pdf", "Read me.txt"], notes: [] });
  assert.deepEqual(notes, [{ text: "In the folder: Manuscript.pdf, Fig1.pdf, Read me.txt.", level: "summary" }]);
  assert.equal(closesByItself({ notes }), false);
  const warned = exportNotes("package", { files: ["Manuscript.pdf"], notes: ["Fig1.tif is 31.0 MB"] });
  assert.equal(warned[1].level, "warning");
});

test("a failure stays, and Settings can turn closing by itself off", () => {
  assert.equal(closesByItself({ failed: true, notes: [] }), false);
  assert.equal(closesByItself({ notes: [], prefs: { exportAutoClose: false } }), false);
  assert.equal(closesByItself({ notes: [], prefs: { exportAutoClose: true } }), true);
  assert.equal(closesByItself({ notes: [], prefs: {} }), true);   // (on unless turned off)
});

test("the notes say what they said before, the supplement's file named", () => {
  assert.deepEqual(exportNotes("pdf", { accessible: true }), [{ text: "An accessible PDF (PDF/UA-1, tagged for screen readers).", level: "info" }]);
  assert.deepEqual(exportNotes("docx", { supplement: "/a/b/x – Supporting information.docx" }),
    [{ text: "Its Supplementary Information is beside it: x – Supporting information.docx.", level: "info" }]);
  assert.deepEqual(exportNotes("latex", { pdf: true, supplement: "/a/x.zip" }, {}), [{ text: "It compiles: the zip includes manuscript.pdf as a check.", level: "info" }]);
});

test("a success closes after the delay: a fade, then closed", () => {
  const { t, clock, log } = timer();
  t.begin();
  clock.advance(CLOSE_AFTER_MS - 1);
  assert.deepEqual(log, []);
  clock.advance(1);
  assert.deepEqual(log, ["fade"]);
  clock.advance(FADE_MS);
  assert.deepEqual(log, ["fade", "close"]);
  assert.equal(clock.pending(), 0);
});

test("with reduced motion it just closes: no fade", () => {
  const { t, clock, log } = timer({ reduced: true });
  t.begin();
  clock.advance(CLOSE_AFTER_MS);
  assert.deepEqual(log, ["close"]);
});

test("the pointer over it holds it; leaving starts the countdown again from the beginning", () => {
  const { t, clock, log } = timer();
  t.begin();
  clock.advance(3000);
  t.enter();
  clock.advance(60000);
  assert.deepEqual(log, []);
  t.leave();
  clock.advance(CLOSE_AFTER_MS - 1);
  assert.deepEqual(log, []);
  clock.advance(1 + FADE_MS);
  assert.deepEqual(log, ["fade", "close"]);
});

test("the pointer coming back while it fades brings it back and holds it", () => {
  const { t, clock, log } = timer();
  t.begin();
  clock.advance(CLOSE_AFTER_MS + FADE_MS / 2);
  t.enter();
  clock.advance(10000);
  assert.deepEqual(log, ["fade", "unfade"]);
  t.leave();
  clock.advance(CLOSE_AFTER_MS + FADE_MS);
  assert.deepEqual(log, ["fade", "unfade", "fade", "close"]);
});

test("over it already when the export finishes: it waits for the pointer to leave", () => {
  const { t, clock, log } = timer();
  t.enter();
  t.begin();
  clock.advance(60000);
  assert.deepEqual(log, []);
  t.leave();
  clock.advance(CLOSE_AFTER_MS + FADE_MS);
  assert.deepEqual(log, ["fade", "close"]);
});

test("the keyboard in it holds it; focus leaving starts the countdown again", () => {
  const { t, clock, log } = timer();
  t.begin();
  clock.advance(2000);
  t.focusIn();
  clock.advance(60000);
  assert.deepEqual(log, []);
  t.focusOut();
  clock.advance(CLOSE_AFTER_MS + FADE_MS);
  assert.deepEqual(log, ["fade", "close"]);
});

test("focus on the Cancel button while exporting doesn't hold the finished panel", () => {
  const { t, clock, log } = timer();
  t.focusIn();   // (showModal puts focus on Cancel)
  t.begin();     // (the finished panel holds focus itself)
  clock.advance(CLOSE_AFTER_MS + FADE_MS);
  assert.deepEqual(log, ["fade", "close"]);
});

test("closed by hand (OK, Show in Finder, Escape): the countdown stops and never closes it again", () => {
  const { t, clock, log } = timer();
  t.begin();
  clock.advance(1000);
  t.stop();
  t.leave();
  clock.advance(60000);
  assert.deepEqual(log, []);
  assert.equal(clock.pending(), 0);
});

test("bound to the panel: mouseenter/mouseleave and focus on something in it", () => {
  const { t, clock, log } = timer();
  const el = new EventTarget();
  el.contains = (x) => x === el || x === child;
  const child = {};
  t.bind(el);
  t.begin();
  el.dispatchEvent(new Event("mouseenter"));
  clock.advance(10000);
  assert.deepEqual(log, []);
  el.dispatchEvent(new Event("mouseleave"));
  clock.advance(2000);
  // (focus on the panel itself doesn't hold it)
  el.dispatchEvent(new Event("focusin"));
  clock.advance(CLOSE_AFTER_MS + FADE_MS);
  assert.deepEqual(log, ["fade", "close"]);
});

// 17 Nov 2026: "the export window disappears, but prose is still working through temp
// files". Switching to Finder takes focus out of the panel (WebKit sends focusout to its Cancel
// button), and that started the countdown while the export was still running
test("while the export is still running, nothing starts the countdown: focus leaving (switching to Finder), the pointer passing over", () => {
  const { t, clock, log } = timer();
  const el = new EventTarget();
  el.contains = (x) => x === el;
  t.bind(el);
  t.focusIn();    // (showModal: focus on Cancel)
  t.focusOut();   // (the window stops being the active one: Finder in front)
  el.dispatchEvent(new Event("mouseenter"));
  el.dispatchEvent(new Event("mouseleave"));
  clock.advance(10 * 60000);
  assert.deepEqual(log, []);
  assert.equal(clock.pending(), 0);
  // Finished: now the countdown runs
  t.begin();
  clock.advance(CLOSE_AFTER_MS + FADE_MS);
  assert.deepEqual(log, ["fade", "close"]);
});
