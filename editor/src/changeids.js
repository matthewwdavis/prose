// The number each tracked change is known by (its mark's id), and who's writing. (Browser-free: the
// tests import it.)
//
// Two computers must never give two changes one number, with nothing to ask: accepting or rejecting the one
// would settle the other, and two people's words would read as one change. So a new change gets a random
// number, below 2^52 (10,000 changes in a document: about 1 chance in 90 million that any two meet).
//
// They stay numbers, and whole ones JavaScript holds exactly: an older prose takes the number a change is
// saved with (`sid`) as it is, but gives each stretch of a change whose sid isn't one a number of its own,
// so a change in two pieces came apart there. It also numbers its own as the highest there and one more,
// which has room above 2^52 to go on. Changes made together (a combine) are numbered on from one random
// start: any of those numbers is as good as another.

import { PluginKey } from "prosemirror-state";

const LEAST = 2 ** 33, MOST = 2 ** 52;   // (never as small as the 1, 2, 3 of documents from before)

export function newChangeId() {
  const [a, b] = crypto.getRandomValues(new Uint32Array(2)), id = (a % 2 ** 20) * 2 ** 32 + b;
  return id < LEAST ? id + LEAST : id;
}

// A number for some text, the same on every computer (cyrb53's mixing, 52 bits of it)
export function changeIdFrom(text) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  const id = ((b >>> 0) % 2 ** 20) * 2 ** 32 + (a >>> 0);
  return id < LEAST ? id + LEAST : id;
}

// Opening a document: the number a stretch of a change has (sid: as saved, or undefined). A sid that isn't a
// number, or none (a Word file's changes): one worked out from what's there, so two computers opening the
// file agree, and stretches with one sid stay one change
export function openedChangeId(sid, { kind = "", author = "", date = "", nth = 0 } = {}) {
  const n = sid === undefined || sid === null || String(sid).trim() === "" ? NaN : Number(sid);
  if (Number.isSafeInteger(n)) return n;
  return changeIdFrom(sid === undefined || sid === null || String(sid).trim() === "" ? `${nth} ${kind} ${author} ${date}` : `sid ${sid}`);
}

// Who's writing in this editor (track.js authorPlugin knows): the name on the changes it records
export const authorKey = new PluginKey("changeAuthor");
export const NOBODY_NAMED = "Unknown author";
export const authorOf = (state) => authorKey.get(state)?.spec.author() || NOBODY_NAMED;
