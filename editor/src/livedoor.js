// Writing together: how a co-author gets the session's key (docs/live-protocol.md, section 2). Beside the shared
// document it's in the invitation, a small hidden file. A link holds the key of a door only: whoever has the link
// can ask to come in, and is given the session's key once the person who made the link lets them in. Both see
// the same four words, to read to each other when it matters who is asking.
import { b64, bytesOf, fromB64, join as bytes, newKey, random, same, sha256 } from "./livecrypt.js";
import { join, relayAddress, start } from "./liverelay.js";
import { WORDS } from "./livewords.js";

/** The text of the file beside a shared document, and its reading: { relay, key }, or null; with from (the place
 *  in the log to join at, liverelay.js place(); null: its beginning), by (who wrote it) and since (when the session
 *  was joined to the file, in seconds). `newer` is set when it was made by a later prose. */
export const writeInvitation = ({ relay, key, from = null, by = "", since = Date.now() / 1000 }) =>
  JSON.stringify({ "prose-live": 1, relay: relayAddress(relay), key, from, by, since, at: Date.now() / 1000 }) + "\n";

export function readInvitation(text) {
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  if (Number.isInteger(o?.["prose-live"]) && o["prose-live"] > 1) return { newer: true };
  const relay = relayAddress(o?.relay);
  if (o?.["prose-live"] !== 1 || !relay || fromB64(o.key)?.length !== 32) return null;
  const f = o.from, whole = (n) => Number.isSafeInteger(n) && n >= 0;
  const from = f && whole(f.n) && whole(f.version) && fromB64(f.chain)?.length === 32 ? { n: f.n, version: f.version, chain: f.chain } : null;
  return { relay, key: o.key, from, by: String(o.by ?? "").slice(0, 80), since: Number(o.since) || 0 };
}

export const writeLink = ({ relay, key }) => `prose://join#1.${b64(bytesOf(relayAddress(relay)))}.${key}`;

/** A link's { relay, key }, wherever in the pasted text it is; null when there's none. */
export function readLink(text) {
  const m = /prose:\/\/join\/?#(\d+)\.([A-Za-z0-9_-]+)(?:\.([A-Za-z0-9_-]+))?/.exec(String(text ?? ""));
  if (!m) return null;
  if (m[1] !== "1") return { newer: true };
  const at = fromB64(m[2]), relay = at && relayAddress(new TextDecoder().decode(at));
  return relay && fromB64(m[3])?.length === 32 ? { relay, key: m[3] } : null;
}

const P256 = { name: "ECDH", namedCurve: "P-256" };
const pair = async () => {
  const keys = await crypto.subtle.generateKey(P256, false, ["deriveBits"]);
  return { secret: keys.privateKey, open: new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey)) };
};

// The key that seals the invitation for one newcomer (P: theirs, Q: the host's); it seals one message only.
async function sealKey(secret, other, door, P, Q, use) {
  const theirs = await crypto.subtle.importKey("raw", other, P256, false, []);
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, secret, 256);
  const root = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: fromB64(door), info: bytes(bytesOf("door seal"), P, Q) },
    root, { name: "AES-GCM", length: 256 }, false, [use]);
}
const once = { name: "AES-GCM", iv: new Uint8Array(12), tagLength: 128 };

const promise = (P, r) => sha256(bytesOf("prose-live/1 door commit"), P, r);
const words = async (P, Q, r) => Array.from((await sha256(bytesOf("prose-live/1 door words"), P, Q, r)).subarray(0, 4), (x) => WORDS[x]);

const GOT = 5000;   // how long someone let in has to say they have the key

/** Make a link and wait behind it. invitation: the live session's (writeInvitation's), or what gives it when someone
 *  is let in (then relay is the door's). onAsk is called for each person who asks: { name, words, letIn(), refuse() }. close() takes the link back. */
export function openDoor({ invitation, relay = invitation.relay, code, onAsk, onStatus, timing, carrier }) {
  const key = newKey();
  const live = start(key, { relay, code, timing, carrier });
  const asking = new Map();   // sender -> { name, commit, mine, asked }
  if (onStatus) live.onStatus(onStatus);
  live.onNote(async ({ name, data, from, mine }) => {
    if (mine) return;
    const a = asking.get(from);
    if (name === "ask" && !a && fromB64(data?.commit)?.length === 32) {
      const one = { name: String(data.name ?? "").slice(0, 80), commit: fromB64(data.commit), mine: pair() };
      one.got = new Promise((done) => { one.has = done; });
      asking.set(from, one);
      live.note("answer", { to: from, key: b64((await one.mine).open) });
    } else if (name === "got" && a) a.has();
    else if (name === "reveal" && a && !a.asked) {
      const P = fromB64(data?.key), r = fromB64(data?.r);
      if (P?.length !== 65 || r?.length !== 32 || !same(await promise(P, r), a.commit)) return;
      a.asked = true;
      const { secret, open: Q } = await a.mine;
      let answered = false;
      const answer = (say) => async () => { if (!answered) { answered = true; await say(); } };
      onAsk({
        name: a.name,
        words: await words(P, Q, r),
        letIn: answer(async () => {
          const seal = await sealKey(secret, P, key, P, Q, "encrypt");
          const sealed = await crypto.subtle.encrypt(once, seal, bytesOf(writeInvitation(typeof invitation === "function" ? await invitation() : invitation)));
          await live.note("in", { to: from, sealed: b64(new Uint8Array(sealed)) });
          // (the door's shut after this: not before they have it)
          await Promise.race([a.got, new Promise((r) => setTimeout(r, GOT))]);
        }),
        refuse: answer(() => live.note("no", { to: from })),
      });
    }
  });
  return { link: writeLink({ relay, key }), live, close: () => live.close({ end: true }) };
}

/** Ask to come in by a link ({ relay, key } from readLink). onWords is given the four words. `answer` becomes the
 *  live session's { relay, key }, or null (refused, or the link was taken back). */
export function knock({ relay, key }, { name, onWords, onStatus, timing, carrier }) {
  const live = join(key, { relay, timing, carrier });
  const mine = pair(), r = random(32);
  let Q = null, settle, letIn = false;
  const answer = new Promise((done) => { settle = done; });
  const leave = (what) => { settle(what); live.close(); };
  live.onStatus((s) => { onStatus?.(s); if (s.state === "stopped" && !letIn) settle(null); });   // (let in, and the door closed behind it while the answer's being opened)
  mine.then(async ({ open: P }) => live.note("ask", { name, commit: b64(await promise(P, r)) }));
  live.onNote(async ({ name: what, data, mine: own }) => {
    if (own || data?.to !== live.me) return;
    const { secret, open: P } = await mine;
    if (what === "answer" && !Q && fromB64(data.key)?.length === 65) {
      Q = fromB64(data.key);
      live.note("reveal", { key: b64(P), r: b64(r) });
      onWords?.(await words(P, Q, r));
    } else if (what === "no") leave(null);
    else if (what === "in" && Q) {
      letIn = true;
      try {
        const seal = await sealKey(secret, Q, key, P, Q, "decrypt");
        const got = readInvitation(new TextDecoder().decode(await crypto.subtle.decrypt(once, seal, fromB64(data.sealed))));
        await live.note("got", {});
        leave(got);
      } catch { leave(null); }
    }
  });
  return { answer, live, close: () => leave(null) };
}
