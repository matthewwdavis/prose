// Pictures of writing together (tools: PROSE_SNAPSHOT_ONLY=live-begin,live-with,…; -dark after any): one session
// through the real relay on this computer, with a second window as the co-author, kept from one picture to the next.
// begin and settings come before it's started, asks lets the co-author in by a link; made-up text only.

import { call } from "./rpc.js";
import { schema } from "./schema.js";
import * as says from "./livesays.js";
import { askWith, wordsHTML } from "./livepanel.js";
import { ben, secondWindow, person, PAGE_KEYS } from "./selftest-live.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, ms = 30000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (what()) return true; await wait(50); } throw new Error(`never came: ${what}`); };
const N = schema.nodes, t = (s) => schema.text(s), para = (s) => N.paragraph.create(null, t(s));
const dialog = () => document.querySelector("dialog[open]");
const shut = async () => { for (const type of ["pointerout", "mouseout", "pointerleave", "mouseleave"]) for (const b of document.querySelectorAll("#ribbon button")) b.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget: document.body })); for (let i = 0; i < 5 && dialog(); i++) { dialog().dispatchEvent(new Event("cancel")); await wait(80); } window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); };
let ready = null;

const cell = (s) => N.table_cell.create(null, para(s)), row = (...c) => N.table_row.create(null, c.map(cell));
async function begin(app) {
  const { relay } = await call("selftest_live_relay");
  app.dirty = false;
  await app.newDocument(true);
  app.prefs = { ...(await call("prefs_set", { together: true, relay, user_name: "Ana Ruiz" })), user_id: "id-ana" };
  const v = app.view;
  v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaf fall in a dry autumn")),
    para("Leaves fell early in the autumn of the dry year, first from the lowest branches and then from the crown."), para("Roots grew deep in wet soil. In the dry plots they stayed near the surface, where the litter kept some water."),
    para("Each tree was visited every week from August to November, and the leaves in the trap below it were dried and weighed."),
    N.table_figure.create({ id: "tbl-see" }, [N.table_caption.create(null, t("Leaves in the traps.")), N.table.create(null, [row("Plot", "Trees", "Leaves (g)"), row("Wet", "12", "431"), row("Dry", "12", "610")]), N.table_notes.create()]),
    para("The traps in the dry plots were full two weeks before the others.")]));
  person(app, PAGE_KEYS).track(false);
  app.path = `${(await call("selftest_dir")).replace(/\\/g, "/")}/Leaf fall.pwf`;
  app.name = "Leaf fall";
  await app.save(false);
  app.together.draw();
  app.refreshUI();
  app.buildMenus();
}
async function start(app) {
  app.run("liveStart");
  await until(() => app.together.state === "live", 60000);
  app.together.front = () => true;
}
async function join(app) {
  if (!ready.with) {
    app.run("liveLink");
    await until(() => dialog()?.querySelector(".live-link"));
    const link = dialog().querySelector(".live-link").value;
    ready.link = link;
  }
}

// (what goes wrong is said in the picture)
export async function togetherScene(app, which) { try { await shown(app, which); } catch (e) { await shut(); call("log_error", `${which}: ${e.message} ${app.live && ready?.with ? `(there: ${await ben("told")}; here: ${JSON.stringify([app.live.here, app.live.paths.version, app.live.live.me])})` : ""}`); app.flash(`${which}: ${e.message}`, 60000); await wait(300); } }
async function shown(app, which) {
  const [, what, theme] = which.split("-");
  delete app.together.model;
  await shut();
  await app.setTheme({ theme: theme || "light", pageWhite: false, accent: "blue" });
  if (!ready) { ready = {}; await begin(app); }
  if (what === "begin") { app.run("liveTogether"); await until(dialog); return wait(400); }
  if (what === "settings") {
    app.run("preferences");
    await until(() => dialog()?.querySelector(".together-head"));
    await wait(500);
    dialog().querySelector(".together-try").click();
    await until(() => /answers/.test(dialog().querySelector(".together-said").textContent));
    dialog().querySelector(".together-head").scrollIntoView({ block: "start" });
    return wait(300);
  }
  if (!app.live) await start(app);
  if (what === "alone") return wait(400);
  if (what === "link") { await join(app); return wait(300); }
  if (!ready.with) {
    await join(app);
    await shut();
    if (!ready.second) { const no = await secondWindow(() => {}); if (no) throw new Error(no); ready.second = true; }
    ben("knock", { link: ready.link, pageKeys: PAGE_KEYS, name: "Ben Okafor" });
    await until(() => dialog()?.textContent.includes("Let them in only if"), 60000);
    if (what === "asks") return wait(300);
    [...dialog().querySelectorAll("button")].find((b) => b.textContent === "Let In").click();
    await ben("letIn");
    ready.with = true;
    await until(() => app.live.other?.here);
    await ben("front");
    person(app, PAGE_KEYS).track(true);
    await until(() => app.live.track);
    await wait(700);
    await ben("do", [["type", "from the lowest", 0, "mostly "], ["over", "early", "two weeks early"], ["comment", "the litter", "Do we have moisture data for these plots?"]]);
    await person(app, PAGE_KEYS).all([["type", "wet soil", 0, "the "], ["over", "stayed", "remained"]]);
    // (a key without its release is a key held: the symbols it offers are closed again)
    await wait(900);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
    if (!await app.save(false)) throw new Error("not saved");
    await app.setView({ comments: true });
  }
  if (what === "asks") return wait(300);
  const drawn = ["away", "apart", "returned", "fault", "found", "starting"].includes(what);   // (a line drawn as it is then, below)
  if (!drawn) await ben("cursor", { words: "every week from August", from: 0, end: 22 });
  if (!drawn) await until(() => document.querySelector("#editor .their-caret"));
  const name = () => app.live.nameCursor?.(app.live.other.sender, 60000);
  if (what === "with") { document.querySelector('.ribbon-tab[data-tab="review"]').click(); await person(app, PAGE_KEYS).select("Roots grew", 0); name(); await app.render(); return wait(900); }
  if (what === "cells") { await ben("cursor", { cells: ["12", "610"] }); await wait(900); document.querySelector("#editor .their-cell")?.scrollIntoView({ block: "center" }); return wait(500); }
  if (what === "panel") { app.run("liveTogether"); await until(dialog); dialog().querySelector(".live-during").open = true; return wait(400); }
  if (what === "menu") { [...document.querySelectorAll("#status .live-face")][1].click(); return wait(400); }
  if (what === "leave" || what === "end") { app.run(what === "leave" ? "liveLeave" : "liveEnd"); await until(dialog); return wait(300); }
  if (what === "asking") { askWith(says.ASK.asking(), { extra: wordsHTML(["maple", "seven", "river", "cloud"]), width: 500, buttons: [{ label: "Cancel", value: "cancel" }] }); return wait(300); }
  if (what === "relay") { app.together.question("otherRelay", { by: "Ana Ruiz", host: "relay.example.org", have: false }, "Connect", { width: 500 }); return wait(300); }
  if (what === "waits") {
    document.querySelector('.ribbon-tab[data-tab="insert"]').click();
    await wait(300);
    const b = app.ribbon.buttons.find((x) => x.el.disabled && x.waited && x.el.offsetParent)?.el, r = b.getBoundingClientRect(), at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true };
    for (const type of ["pointerover", "mouseover", "pointermove", "mousemove"]) b.dispatchEvent(new (type.startsWith("p") ? PointerEvent : MouseEvent)(type, at));
    return wait(1600);
  }
  if (what === "reads") {
    Object.defineProperty(app.live, "starter", { get: () => false, configurable: true });
    try { app.run("docInfo"); await until(dialog); } finally { delete app.live.starter; }
    return wait(300);
  }
  if (what === "waiting") { app.run("liveTogether"); await until(dialog); await ben("do", [["type", "full two", 0, "already "]]); await until(() => document.querySelector("#status .live-waits")?.textContent, 20000); return wait(300); }
  if (what === "gone") { await ben("cut"); await until(() => document.querySelector("#status .live-face.away"), 60000); return wait(300); }
  if (what === "back") { await ben("back"); await until(() => !document.querySelector("#status .live-face.away"), 60000); return wait(300); }
  // (states that take minutes or a fault to come to: the same line, as it's drawn then)
  const { together } = app, model = together.constructor.prototype.model;
  const lines = { away: says.LINE.away({ since: "14:02", detail: "" }), apart: says.LINE.apart({ who: "Ben Okafor", minutes: 10 }), returned: says.LINE.returned(3), fault: says.reason("forked", "Ben Okafor"), found: says.LINE.found({ by: "Ben Okafor" }), starting: says.LINE.starting({ detail: "" }) };
  const buttons = { away: [[...says.DO.saveSelf, () => {}]], apart: [[...says.DO.saveSelf, () => {}]], found: [[...says.DO.join, () => {}]], starting: [[...says.DO.stop, () => {}]], returned: [["Review", "Goes to the first of them", () => {}], ["Undo", "Takes them out again, in one step", () => {}]] };
  together.model = function shown() {
    const m = model.call(this), text = ["away", "apart"].includes(what) ? says.CHIP.away() : what === "starting" ? says.CHIP.starting() : m?.who?.text;
    if (["fault", "found"].includes(what)) return { who: null, line: { key: what, text: lines[what], buttons: buttons[what] || [], close: () => {} } };
    const who = m.who && { ...m.who, text };
    if (who) who.element = () => together.panes.strip(who);
    return { ...m, who, line: { key: what, text: lines[what], buttons: buttons[what] || [], close: what === "returned" ? () => {} : undefined } };
  };
  together.draw();
  await wait(400);
}
