// Calls into Python (prose/app/api.py) over the local server, and URLs for its files.

const BASE = location.pathname.replace(/ui\/index\.html$/, "");
const WIN = new URLSearchParams(location.search).get("win");   // (this window's number: each request says who's asking)

// (the calls not answered yet, each with when it was made: what a stuck self-test check was waiting for)
export const pending = new Map();
let lastCall = 0;

export async function call(method, ...args) {
  const id = ++lastCall;
  pending.set(id, { method, t: Date.now() });
  let data;
  try {
    const res = await fetch(BASE + "rpc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ method, args, win: WIN }),
    });
    data = await res.json();
  } finally {
    pending.delete(id);
  }
  if (data.error) {
    const err = new Error(data.error);
    err.trace = data.trace;
    throw err;
  }
  return data.result;
}

export const fileUrl = (path) => BASE + path;
export const assetUrl = (docId, asset, page = 1, scale = 2) =>
  `${BASE}asset/${encodeURIComponent(docId)}/${encodeURIComponent(asset)}?page=${page}&scale=${scale}`;
export const pageUrl = (docId, rev, index, scale) =>
  `${BASE}page/${encodeURIComponent(docId)}/${rev}/${index}.png?scale=${scale.toFixed(2)}`;
