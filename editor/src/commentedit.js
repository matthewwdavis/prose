// Editing and deleting your own comments (comments.js draws the Edit and Delete links and the edit
// box; commentsteps.js makes the changes): whose a message is, an id for each message, a message
// edited, and, for Combine, a co-author's older copy of a thread matched message by message, so an edited
// message's old text and a deleted reply don't come back. (Browser-free: the tests import it.)
//
// A message: {id, author, authorId?, date, text, image?, edited?, earlier?}
//   id        its own, kept for good (given to messages that have none when they're shown or loaded)
//   authorId  the id of the prose that typed it (prefs.user_id): yours stay yours if you change
//             your name in Preferences
//   edited    when it was last edited (ISO); its date stays the one it was written on
//   earlier   a short fingerprint of each text it had before (not the text: what you took out
//             isn't kept in the file), so a co-author's older copy of it is known for what it is
// A thread may have removed: [{id, h}], the replies deleted from it (id and fingerprint), so Combine
// doesn't bring them back from an older copy.

// What a message says, as compared: prose's Word-file prefix ("(was: …) ", "(text deleted: “…”) ")
// taken off, spaces as one
export const said = (m) => String((m && typeof m === "object" ? m.text : m) || "").replace(/^\((?:was: .*?|text deleted: “.*?”)\) /s, "").replace(/\s+/g, " ").trim();

// A fingerprint of a text (FNV-1a, 32 bits), as compared (said)
export const textHash = (m) => hash(said(m));
function hash(s, h = 0x811c9dc5) {
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

const nameKey = (s) => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();

// Whether a message is yours, me = {name, id}: typed in this prose (its authorId, whatever name it
// carries), or under your name (spaces at the ends and capitals don't matter): imported comments
// under your name count. A message with no author (an anonymous PDF note) is nobody's.
export function isMine(m, me = {}) {
  if (!m || !nameKey(m.author)) return false;
  if (me.id && m.authorId && m.authorId === me.id) return true;
  return !!nameKey(me.name) && nameKey(m.author) === nameKey(me.name);
}

// Ids nobody else can make at the same moment: the time, and 60 random bits
const randomTail = () => { const b = new Uint32Array(3); globalThis.crypto.getRandomValues(b); return [...b].map((x) => (x % 0x100000).toString(36).padStart(4, "0")).join(""); };
export const newMessageId = () => `m${Date.now().toString(36)}${randomTail()}`;
export const newCommentId = () => `c${Date.now().toString(36)}${randomTail()}`;

// Every message given an id if it has none (a document from before messages had them, a Word file's): made
// from what the message says and which comment it's in, so the same message gets the same id on every
// computer that opens it. How many were given
export function ensureIds(threads) {
  let n = 0;
  for (const [id, t] of Object.entries(threads || {})) n += withIds(id, (t && t.thread) || []);
  return n;
}

// (taken: the ids and messages there already, where these are to join them)
export function withIds(id, messages, taken = []) {
  const ids = new Set([...taken, ...messages].map((m) => m && m.id).filter(Boolean));
  let n = 0;
  for (const m of messages) {
    if (!m || m.id) continue;
    let k = 0, made;
    do { const s = JSON.stringify([id, m.author || "", m.date || "", m.text || "", m.image || "", k++]); made = `m${hash(s)}${hash(`${s}.`, 0x1000193)}`; } while (ids.has(made));
    ids.add(m.id = made);
    n++;
  }
  return n;
}

export const findMessage = (thread, msgId) => ((thread && thread.thread) || []).find((m) => m.id === msgId) || null;

// A message with new words: marked edited (when), the old words' fingerprint kept (earlier: others
// known already). The message itself isn't changed
export function editedMessage(m, text, now = new Date().toISOString(), earlier = []) {
  const h = textHash(m), was = [...(m.earlier || []), ...(earlier || [])].filter((x, i, all) => x !== h && all.indexOf(x) === i);
  return { ...m, text, edited: now, earlier: [...was, h].filter((x) => x !== textHash(text) || x === h) };
}

// Whether a co-author's first message is the same message as one of yours: the same id, or the
// same words (theirs may be an older copy of yours, from before you edited it)
export function sameFirst(ours, theirs) {
  if (!ours || !theirs) return false;
  if (ours.id && theirs.id && ours.id === theirs.id) return true;
  if (ours.author && theirs.author && nameKey(ours.author) !== nameKey(theirs.author)) return false;
  return said(ours) === said(theirs) || (ours.earlier || []).includes(textHash(theirs));
}

// A co-author's copy of one of your threads, matched message by message: {messages: their messages
// you don't have (to add), edits: [{msgId, text, edited, earlier}] (a message of theirs they edited
// after your copy of it)}. A message is one you have if it has the same id, the same words, or
// words it had before an edit; a reply you deleted (removed) stays deleted.
export function threadNews(ours, theirs) {
  const mine = (ours && ours.thread) || [];
  const ids = new Map(mine.filter((m) => m.id).map((m) => [m.id, m]));
  const gone = new Set(((ours && ours.removed) || []).flatMap((r) => [r.id && `id:${r.id}`, r.h && `h:${r.h}`]).filter(Boolean));
  const words = new Set(mine.map(said));
  const before = new Set(mine.flatMap((m) => m.earlier || []));
  const messages = [], edits = [];
  ((theirs && theirs.thread) || []).forEach((m, k) => {
    if (m.id && ids.has(m.id)) {
      const o = ids.get(m.id);
      // (the same message, edited since by them: theirs is newer)
      if (m.text !== o.text && m.edited && (!o.edited || m.edited > o.edited)) edits.push({ msgId: o.id, text: m.text, edited: m.edited, earlier: m.earlier || [] });
      return;
    }
    if (k === 0) return;   // (the first message: the thread's own, matched already)
    if ((m.id && gone.has(`id:${m.id}`)) || gone.has(`h:${textHash(m)}`)) return;
    if (words.has(said(m)) || before.has(textHash(m))) return;
    messages.push({ ...m });
  });
  return { messages, edits };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// When it was edited, as the mark's tooltip says it: "16 Nov 20:41" (the year too if not this year)
export function editedWhen(iso, now = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : ""} ${two(d.getHours())}:${two(d.getMinutes())}`;
}
