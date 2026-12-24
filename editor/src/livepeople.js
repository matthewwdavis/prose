// Writing together, who's in it: a name, initials and a colour for each, and where their cursor is, as it's sent and as
// it's found again in a text that has moved on. (Browser-free: tests/livepeople.test.mjs; what's drawn is livecursors.js.)

// The colours, --who-0 to --who-3 in together.css, for a light and a dark window: as far from each other for colour-blind
// eyes as four readable ones can be (tests/livepeople.test.mjs measures it). Two write together for now; the others are
// for who comes after someone has left, as a colour stays the same person's
export const COLOURS = 4;

/** The colour of someone who comes: the one they had, else the first nobody has. Both windows work it out from the
 *  notes in the log, which are in one order for everyone, so both see the same. */
export function colourFor(people, { id = null, was = null } = {}) {
  const had = (was && people.get(was)) || (id && [...people.values()].find((p) => p.id === id && p.left));   // (not one still here: the same person at a second computer)
  if (had?.colour !== undefined) return had.colour;
  const taken = new Set([...people.values()].map((p) => p.colour));
  for (let i = 0; i < COLOURS; i++) if (!taken.has(i)) return i;
  return people.size % COLOURS;
}

/** "AR" of Ana Ruiz, "M" of Mika, "李" of 李雷; "?" of nobody. */
export function initials(name) {
  const words = String(name || "").trim().split(/[\s.\-–—]+/u).filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (!words.length) return "?";
  const first = (w) => [...w.replace(/^[^\p{L}\p{N}]+/u, "")][0].toLocaleUpperCase();
  // (written without spaces, a name's first sign says enough)
  if (words.length === 1 || /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(words[0])) return first(words[0]);
  return first(words[0]) + first(words[words.length - 1]);
}

// --- where a cursor is -----------------------------------------------------------------------------------------------
// Sent as [version, anchor, head, kind]: places in the text as everyone has it at that version of the log (what the
// sender has typed and not sent yet taken off). kind: "t" text, "n" a figure, an equation…, "c" a table's cells.
// Whoever gets it takes it along through the changes since: past what that person put in there (their cursor goes with
// their typing, so nothing needs sending for a letter typed), and before what anyone else did.

/** A selection's ends and kind. */
export const endsOf = (sel) => (sel.$anchorCell ? [sel.$anchorCell.pos, sel.$headCell.pos, "c"] : sel.node ? [sel.from, sel.to, "n"] : [sel.anchor, sel.head, "t"]);

/** A place in the text here, in the text everyone has: `steps` (yours, not sent yet) taken off again. */
export function placeBefore(pos, steps) {
  for (let i = steps.length - 1; i >= 0; i--) pos = steps[i].getMap().invert().map(pos, -1);
  return pos;
}

/** The changes to the text, by version: for how long a cursor sent a moment ago can still be placed. */
export class Moves {
  constructor(version = 0, most = 400) { Object.assign(this, { version, most, list: [] }); }
  add(map, by) { this.list.push([map, by]); this.version++; if (this.list.length > this.most) this.list.shift(); }
  /** [anchor, head, kind] at this version, of what `who` said at an earlier one; null while it can't be known. */
  place([v, a, h, kind], who) {
    const first = this.version - this.list.length;
    if (v > this.version || v < first) return null;
    for (const [map, by] of this.list.slice(v - first)) { const side = by === who ? 1 : -1; a = map.map(a, side); h = map.map(h, side); }
    return [a, h, kind];
  }
}
export const through = ([a, h, kind], steps, side) => { for (const s of steps) { const m = s.getMap(); a = m.map(a, side); h = m.map(h, side); } return [a, h, kind]; };

/** Says when to send: at once, then no sooner than `every` ms after the last, with the newest there is. */
export class Pace {
  constructor(every, send, { now = Date.now, later = (run, ms) => setTimeout(run, ms), clear = (t) => clearTimeout(t) } = {}) { Object.assign(this, { every, send, now, later, clear, last: -Infinity, timer: null }); }
  ask() {
    if (this.timer) return;
    const wait = this.last + this.every - this.now();
    if (wait <= 0) return this.go();
    this.timer = this.later(() => { this.timer = null; this.go(); }, wait);
  }
  go() { if (this.send() !== false) this.last = this.now(); }
  stop() { this.clear(this.timer); this.timer = null; }
}
// Between two messages about where your cursor is, ms. Whoever watches sees where someone is, not each step on the way
export const CURSOR_EVERY = 400;
