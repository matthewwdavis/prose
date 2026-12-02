// Command search (commandsearch.js, on labapp's web/cmdsearch.js shared with mosaic): prose's
// commands come from its menus themselves, each with its shortcut and menu; ⇧⌘P opens it, ⌘/ stays
// Leave Out (Matthew, 2 Dec 2026)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { searchItems, MENU_ITEM, SEARCH_KEYS, PREF } from "../src/commandsearch.js";
import { rank } from "../../prose/_labapp/web/cmdsearch.js";
import { keyLabel } from "../src/keys.js";

// (the shape of app.menuSpec: menus, submenus, ticks, separators, Open Recent, the Window menu)
const SPEC = [
  { title: "File", items: [{ title: "New…", action: "new", keys: "⌘N" }, { title: "Open Recent", recent: true }, "-",
    { title: "Print Preview", action: "printPreview", keys: "⌥⌘P" }, { title: "Export as PDF…", action: "exportPdf", keys: "⌘P" },
    { title: "Copy Co-author Emails…", action: "coauthorEmails" }, { title: "Submission Package…", action: "submissionPackage" }] },
  { title: "View", items: [{ title: "Appearance", items: [{ title: "Dark", action: "themeDark", check: true }] },
    { title: "Print Preview", action: "printPreview", keys: "⌥⌘P" }] },
  { title: "Format", items: [{ title: "Leave Out", action: "leaveOut", keys: "⌘/" }, { title: "Put Back In", action: "putBackIn" }] },
  { title: "Review", items: [{ title: "Track Changes", action: "trackToggle", keys: "⇧⌘E", check: false },
    { title: "Submission Package…", action: "submissionPackage" }] },
  { title: "Window", window: true, items: [] },
  { title: "Help", help: true, items: [MENU_ITEM, "-", { title: "Sample Document", action: "sampleDocument" }] },
];

test("every command in the menus, once, with its shortcut, tick and menu; not Search Commands… itself", () => {
  const items = searchItems(SPEC);
  assert.deepEqual(items.map((i) => i.id), ["new", "printPreview", "exportPdf", "coauthorEmails", "submissionPackage",
    "themeDark", "leaveOut", "putBackIn", "trackToggle", "sampleDocument"]);
  const dark = items.find((i) => i.id === "themeDark");
  assert.deepEqual(dark.path, ["View", "Appearance"]);
  assert.equal(dark.checked, true);
  assert.equal(items.find((i) => i.id === "leaveOut").keys, "⌘/");
  assert.equal(items.find((i) => i.id === "exportPdf").keys, "⌘P");
});

test("found by a few letters: words, letters in order, a menu's name", () => {
  const items = searchItems(SPEC);
  const first = (q, recent = []) => rank(items, q, recent)[0]?.item.id;
  assert.equal(first("track"), "trackToggle");
  assert.equal(first("tc"), "trackToggle");
  assert.equal(first("leave"), "leaveOut");
  assert.equal(first("emails"), "coauthorEmails");
  assert.equal(first("appearance dark"), "themeDark");
  assert.equal(first("pack"), "submissionPackage");
  assert.equal(first("", ["sampleDocument"]), "sampleDocument");   // (the ones used lately on top)
});

test("⇧⌘P on a Mac, Ctrl+Shift+P elsewhere: in the Help menu, and not ⌘/ (Leave Out)", () => {
  assert.equal(SEARCH_KEYS, "⇧⌘P");
  assert.deepEqual(MENU_ITEM, { title: "Search Commands…", action: "commandSearch", keys: "⇧⌘P" });
  assert.equal(keyLabel(SEARCH_KEYS, false), "Ctrl+Shift+P");
  assert.equal(PREF, "recentCommands");
  const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  assert.match(app, /title: "Help", help: true, items: \[SEARCH_MENU_ITEM,/);
  assert.match(app, /commandSearch: \(\) => commandSearch\(this,/);
  assert.match(app, /"Mod-\/": run\("leaveOut"\)/);
  // (no other menu item or key takes ⇧⌘P)
  assert.equal((app.match(/keys: "⇧⌘P"|"Mod-Shift-p"|"Mod-P"/gi) || []).length, 0);
});
