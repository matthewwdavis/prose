// The comments' threads as part of the document: kept on it (its `comments` attribute, schema.js), so a
// change to a comment is a step of the document's own history like any other (commentsteps.js), and an
// earlier state of the document has the threads it had then. The words a comment is on are its marks
// on the text; where one with no words was is anchors.js. (Browser-free: the tests import it.)
//
// A state never changes: each step makes the next one. What's deleted is kept here, out of sight,
// for as long as the document is open: a comment deleted (gone), a message deleted or taken back (off).
// Undo puts it back in its place, and words written into it by someone who hadn't seen it go bring it
// back. None of that is saved: what's saved (review.json) is `live`, as before.
//
// Nothing in a Threads can be listed from outside (the entries are private), and that's on purpose:
// the editor compares a document's attributes to tell whether it must be drawn again, and a reply
// changes nothing on the page. Compare two with sameThreads.

import { textHash } from "./commentedit.js";

const freeze = (x) => { if (x && typeof x === "object" && !Object.isFrozen(x)) { Object.freeze(x); for (const v of Object.values(x)) freeze(v); } return x; };
const clone = (x) => JSON.parse(JSON.stringify(x));

// One comment: rank (its place among the others in the file), gone (deleted), fields (what the thread
// has beside its messages: resolved, todo…), list ([{m, off}]: its messages; off: "deleted", "undone"
// or null) and live, the thread as everything else reads it: {thread: [messages], resolved, …}
function entry({ rank, gone = false, fields, list }) {
  const removed = [...(fields.removed || []), ...list.filter((x) => x.off === "deleted").map((x) => ({ id: x.m.id, h: textHash(x.m) }))];
  const live = { ...fields, thread: list.filter((x) => !x.off).map((x) => x.m) };
  for (const k of ["resolved", "todo"]) if (live[k] === null) delete live[k];   // (null: taken off again, its place among the fields kept)
  if (removed.length) live.removed = removed; else delete live.removed;
  return { rank, gone, fields: freeze(fields), list: list.map((x) => ({ m: freeze(x.m), off: x.off || null })), live: freeze(live) };
}

export class Threads {
  #entries;
  #live = null;

  constructor(entries = new Map()) { this.#entries = entries; }

  // From what's saved: {id: thread}, in its order
  static from(threads) {
    const entries = new Map();
    let rank = 0;
    for (const [id, t] of Object.entries(threads || {})) entries.set(id, fresh(t, rank++));
    return new Threads(entries);
  }

  static fromJSON(json) {
    return new Threads(new Map(((json && json.entries) || []).map(([id, e]) => [id, entry(clone(e))])));
  }

  // Everything, what's deleted too: for another computer's copy of the document as it is now
  toJSON() {
    const inOrder = (fields) => Object.fromEntries(Object.keys(fields).sort().filter((k) => fields[k] !== null || k === "thread").map((k) => [k, fields[k]]));
    return { entries: this.ids().map((id) => { const { rank, gone, fields, list } = this.#entries.get(id); return [id, { rank, gone, fields: inOrder(fields), list }]; }) };
  }

  // In the order they're saved in: by rank, and by id where two have the same (two people's new
  // comments), so it's the same on every computer whichever came first there
  ids() {
    return [...this.#entries.keys()].sort((a, b) => this.#entries.get(a).rank - this.#entries.get(b).rank || (a < b ? -1 : a > b ? 1 : 0));
  }

  get(id) { return this.#entries.get(id) || null; }

  // The comments there are, {id: thread}. Not to be changed in place: a change is a step
  get live() {
    if (!this.#live) this.#live = Object.freeze(Object.fromEntries(this.ids().filter((id) => !this.#entries.get(id).gone).map((id) => [id, this.#entries.get(id).live])));
    return this.#live;
  }

  get size() { return this.#entries.size; }

  // The rank a new comment gets: after the others
  nextRank() { return Math.max(-1, ...[...this.#entries.values()].map((e) => e.rank)) + 1; }

  // The state with this comment as given ({rank, gone, fields, list}, those left out as they are)
  with(id, change) {
    const next = new Map(this.#entries);
    next.set(id, entry({ ...(this.#entries.get(id) || {}), ...change }));
    return new Threads(next);
  }
}

// A thread as it's written ({thread: [messages], resolved, …}) as an entry
export function fresh(thread, rank) {
  const { thread: messages, ...fields } = clone(thread);
  // (`thread` keeps its place among the fields, so what's saved again is the same text)
  return entry({ rank, fields: Object.keys(thread).reduce((o, k) => { o[k] = k === "thread" ? null : fields[k]; return o; }, {}), list: (messages || []).map((m) => ({ m, off: null })) });
}

export const NO_THREADS = new Threads();

const read = new WeakMap();
// A document's threads (one read from JSON has them as plain data)
export function threadsOf(doc) {
  const c = doc && doc.attrs && doc.attrs.comments;
  if (!c) return NO_THREADS;
  if (c instanceof Threads) return c;
  if (!read.has(c)) read.set(c, Threads.fromJSON(c));
  return read.get(c);
}

export const sameThreads = (a, b) => JSON.stringify(threadsOf(a)) === JSON.stringify(threadsOf(b));
