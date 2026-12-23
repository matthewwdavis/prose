// Writing together: the keys, and sealing and opening the messages (docs/live-protocol.md, sections 2 to 4).
// Everything here is the web view's own Web Crypto (SHA-256, HKDF, AES-GCM); nothing is worked out by hand.

export const VERSION = 1;
export const LOG = 1, PRESENCE = 2;
export const HEAD = 34;                      // a frame's bytes before the ciphertext
const MOST = 32 * 1024 * 1024;               // content read from one message, at most

const utf8 = new TextEncoder(), text = new TextDecoder("utf-8", { fatal: true });
export const bytesOf = (s) => utf8.encode(s);

export function join(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
export const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export const fromHex = (s) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));

export function b64(b) {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** The bytes of a base64url text, or null when it isn't one. */
export function fromB64(s) {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s)) return null;
  try { return Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0)); } catch { return null; }
}

export const random = (n) => crypto.getRandomValues(new Uint8Array(n));
export const sha256 = async (...parts) => new Uint8Array(await crypto.subtle.digest("SHA-256", join(...parts)));

/** What this web view is missing for writing together ("" for nothing). */
export function missing() {
  if (typeof WebSocket === "undefined") return "WebSocket";
  if (!globalThis.crypto?.subtle) return "Web Crypto";
  if (typeof CompressionStream === "undefined" || typeof DecompressionStream === "undefined") return "CompressionStream";
  return "";
}

/** A session's key: 32 random bytes, as base64url text. */
export const newKey = () => b64(random(32));

/** What one session needs of its key; the key itself isn't kept. */
export async function sessionKeys(key) {
  const raw = fromB64(key);
  if (raw?.length !== 32) throw new Error("not a session key");
  const root = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveBits", "deriveKey"]);
  const how = (...info) => ({ name: "HKDF", hash: "SHA-256", salt: bytesOf("prose-live/1"), info: join(...info) });
  const bits = async (what, n) => new Uint8Array(await crypto.subtle.deriveBits(how(bytesOf(what)), root, n * 8));
  const id = await bits("session id", 16);
  return {
    id: hex(id),
    auth: b64(await bits("access", 32)),
    start: await sha256(bytesOf("prose-live/1 chain start"), id),
    seal: (kind, sender) => crypto.subtle.deriveKey(how(bytesOf(kind === LOG ? "log key" : "presence key"), sender), root,
      { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]),
  };
}

export const chain = (before, frame) => sha256(bytesOf("prose-live/1 chain"), before, frame);

// --- frames ------------------------------------------------------------------------------------------

function number(view, at, n) {
  view.setUint32(at, Math.floor(n / 2 ** 32));
  view.setUint32(at + 4, n >>> 0);
}

/** What a frame says about itself, unproved until it's opened; null when it isn't one. */
export function head(frame) {
  if (frame.length < HEAD + 16 || frame[0] !== VERSION || (frame[1] !== LOG && frame[1] !== PRESENCE)) return null;
  const view = new DataView(frame.buffer, frame.byteOffset);
  const read = (at) => view.getUint32(at) * 2 ** 32 + view.getUint32(at + 4);
  return { kind: frame[1], n: read(2), sender: frame.subarray(10, 26), from: hex(frame.subarray(10, 26)), counter: read(26) };
}

const nonce = (frame) => join(new Uint8Array(4), frame.subarray(26, 34));

/** The size a plaintext is brought to: a power of two from 256 to 64 KiB, then whole 64 KiB. */
export function padded(n) {
  const block = 65536;
  if (n > block) return Math.ceil(n / block) * block;
  let size = 256;
  while (size < n) size *= 2;
  return size;
}

async function through(stream, data, most = Infinity) {
  const writer = stream.writable.getWriter();
  // (a broken stream is told by the reading below)
  writer.write(data).catch(() => {});
  writer.close().catch(() => {});
  const parts = [], reader = stream.readable.getReader();
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return join(...parts);
    size += value.length;
    if (size > most) { reader.cancel().catch(() => {}); throw new Error("too much"); }
    parts.push(value);
  }
}

/** A sealed frame. before: the chain's value before a log message; none for presence. */
export async function sealFrame(key, { kind, n, sender, counter }, content, before = new Uint8Array(0)) {
  const plain = bytesOf(JSON.stringify(content));
  if (plain.length > MOST) return null;
  let body = plain, flags = 0;
  if (plain.length > 200) {
    const small = await through(new CompressionStream("deflate-raw"), plain);
    if (small.length < plain.length) { body = small; flags = 1; }
  }
  const inner = new Uint8Array(padded(5 + body.length));
  inner[0] = flags;
  new DataView(inner.buffer).setUint32(1, body.length);
  inner.set(body, 5);
  const top = new Uint8Array(HEAD), view = new DataView(top.buffer);
  top[0] = VERSION;
  top[1] = kind;
  number(view, 2, n);
  top.set(sender, 10);
  number(view, 26, counter);
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce(top), additionalData: join(top, before), tagLength: 128 }, key, inner);
  return join(top, new Uint8Array(sealed));
}

/** A frame's content, or undefined when it wasn't sealed with this key, for this place, after this chain. */
export async function openFrame(key, frame, before = new Uint8Array(0)) {
  try {
    const top = frame.subarray(0, HEAD);
    const inner = new Uint8Array(await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: nonce(top), additionalData: join(top, before), tagLength: 128 }, key, frame.subarray(HEAD)));
    const size = new DataView(inner.buffer).getUint32(1);
    if (inner[0] > 1 || size > inner.length - 5) return undefined;
    let body = inner.subarray(5, 5 + size);
    if (inner[0] === 1) body = await through(new DecompressionStream("deflate-raw"), body, MOST);
    return JSON.parse(text.decode(body));
  } catch { return undefined; }
}
