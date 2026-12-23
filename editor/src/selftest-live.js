// The self-test's check that this window can carry writing together (liverelay.js): that it has what the
// protocol needs on the editor's own page (Web Crypto, compression, a WebSocket to another address), and
// that two sessions in it talk through the real relay, which api_shared.py's selftest_live_relay starts on this computer.

import { call } from "./rpc.js";
import { knock, openDoor, readLink } from "./livedoor.js";
import { join, missing, newKey, start } from "./liverelay.js";

const until = async (what, ms = 30000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (what()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };

export async function liveChecks({ check }) {
  await check("Writing together: this window can seal, open and carry messages through a relay, two people have one log, and a link lets someone in", async () => {
    const lacks = missing();
    if (lacks) return `this window has no ${lacks}`;
    const { relay } = await call("selftest_live_relay");
    if (!relay) return true;   // (not a checkout: no relay here to talk to)
    const all = [];
    try {
      const key = newKey(), logs = [[], []];
      let people = [];
      const a = start(key, { relay }), b = join(key, { relay });
      all.push(a, b);
      a.onSteps((e) => logs[0].push(...e.steps));
      b.onSteps((e) => logs[1].push(...e.steps));
      a.onPresence((p) => { people = p; });
      // (b may come before the session is there: then it's joined again)
      if (!await until(() => a.status.state === "live")) return `a: ${JSON.stringify(a.status)}`;
      let c = b;
      if (!await until(() => b.status.state !== "connecting") || b.status.state !== "live") {
        c = join(key, { relay });
        all.push(c);
        logs[1].length = 0;
        c.onSteps((e) => logs[1].push(...e.steps));
        if (!await until(() => c.status.state === "live")) return `b: ${JSON.stringify(c.status)}`;
      }
      c.setPresence({ name: "Dana" });
      const write = async (h, name) => {
        for (let i = 0; i < 20;) {
          const r = await h.send([{ name, i, text: "é 𝛼 birch ".repeat(i * 20) }], name, h.version);
          if (r.accepted) i++; else await new Promise((done) => setTimeout(done, 20));
        }
      };
      await Promise.race([Promise.all([write(a, "a"), write(c, "b")]), new Promise((done) => setTimeout(done, 30000))]);
      if (!await until(() => logs[0].length === 40 && logs[1].length === 40)) return `logs of ${logs.map((l) => l.length)}: ${JSON.stringify([a.status, c.status])}`;
      if (JSON.stringify(logs[0]) !== JSON.stringify(logs[1])) return "two different logs";
      if (!await until(() => people[0]?.data?.name === "Dana")) return "nobody seen";
      const door = openDoor({ invitation: { relay, key }, onAsk: (x) => { if (x.name === "Robin") x.letIn(); } });
      all.push(door.live);
      if (!await until(() => door.live.status.state === "live")) return `door: ${JSON.stringify(door.live.status)}`;
      const guest = knock(readLink(door.link), { name: "Robin" });
      all.push(guest.live);
      const got = await Promise.race([guest.answer, new Promise((done) => setTimeout(done, 30000))]);
      return got?.key === key || `the door gave ${JSON.stringify(got)}`;
    } finally {
      for (const h of all) h.stop("closed");
      await call("selftest_live_relay", false);
    }
  });
}
