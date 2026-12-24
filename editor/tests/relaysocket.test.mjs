// The one script that may reach a relay (prose/ui/js/relaysocket.js), run as its worker is, with a WebSocket that ends as
// each engine ends one its policy refuses: Safari's with an error and a close, Chrome's (WebView2 on Windows, Qt's on Linux)
// with an error alone. Whoever asked is told once that it's closed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const SCRIPT = readFileSync(new URL("../../prose/ui/js/relaysocket.js", import.meta.url), "utf8");
const run = async (ends) => {
  const said = [];
  const self = { postMessage: (m) => said.push(m), close: () => said.push({ is: "worker over" }) };
  class WebSocket { constructor(url) { if (ends === "throws") throw Object.assign(new Error("no"), { name: "SecurityError" }); this.url = url; this.readyState = 0; setTimeout(() => ends(this), 1); } close() {} }
  runInNewContext(SCRIPT, { self, WebSocket, setTimeout });
  self.onmessage({ data: { do: "open", url: "wss://relay.example.org" } });
  await new Promise((r) => setTimeout(r, 40));
  return { said: said.map((m) => m.is), last: said.at(-1), self, all: said };
};

test("a connection that's refused is closed, said once, however the engine ends it", async () => {
  const safari = await run((s) => { s.readyState = 3; s.onerror({}); s.onclose({ code: 1006 }); });
  const later = await run((s) => { s.readyState = 3; s.onclose({ code: 1011 }); s.onerror({}); });
  const chrome = await run((s) => { s.readyState = 3; s.onerror({}); });
  const threw = await run("throws");
  assert.deepEqual([safari, later, chrome, threw].map((x) => x.said.filter((is) => is === "close").length), [1, 1, 1, 1]);
  assert.deepEqual(chrome.said, ["error", "close"]);
  assert.equal(safari.all.find((m) => m.is === "close").code, 1006);
  assert.equal(later.all.find((m) => m.is === "close").code, 1011);
  // (its worker isn't left standing)
  chrome.self.onmessage({ data: { do: "close", code: 1000 } });
  assert.equal(chrome.all.at(-1).is, "worker over");
});

test("an error with the connection still open closes nothing", async () => {
  const { said } = await run((s) => { s.readyState = 1; s.onopen({}); s.onerror({}); });
  assert.deepEqual(said, ["open", "error"]);
});
