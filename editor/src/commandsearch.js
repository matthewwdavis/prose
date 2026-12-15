// Command search (Help ▸ Search Commands…, ⇧⌘P; Ctrl+Shift+P off the Mac): type a few letters of
// any command in prose's menus and Return runs it (Matthew, 2 Dec 2026: ⌘⇧P, as in mosaic). The box
// is labapp's (web/cmdsearch.js and cmdsearch.css, shared with mosaic): each command with its
// shortcut, its menu and its tick, letters in order find one ("tc" Track Changes), the ones used
// lately on top (kept in the settings as recentCommands), Escape closes it.
//
// The commands are read from the menus themselves (app.menuSpec) each time it opens, so a command
// added to a menu is found with no more to do, and one a menu leaves out for now (Restore from
// Backup… until prose is signed in for backups) isn't. ⌘/ stays Leave Out (leaveout.js).
//
// Browser-free apart from commandSearch() and installSearchKey(): the tests import it
// (tests/commandsearch.test.mjs); the box itself is checked in selftest.js.

import { openCommandSearch, menuItems, isSearchKey, SEARCH_KEYS } from "../../prose/_labapp/web/cmdsearch.js";
import { IS_MAC, keyLabel } from "./keys.js";

export { SEARCH_KEYS };
export const PREF = "recentCommands";

// The commands in prose's menus, as the search lists them (not Search Commands… itself)
export function searchItems(spec) {
  return menuItems(spec, { skip: ["commandSearch"] });
}

// The menu item, for the Help menu
export const MENU_ITEM = { title: "Search Commands…", action: "commandSearch", keys: SEARCH_KEYS };

// Opens the search over the window (not over another dialog). save(prefs) keeps a setting.
export function commandSearch(app, save = () => Promise.resolve(), doc = document) {
  if (doc.querySelector("dialog[open]:not(.labapp-cmdsearch)")) return null;
  const before = doc.activeElement;
  const box = openCommandSearch(doc, {
    items: () => searchItems(app.menuSpec()),
    run: (it) => app.run(it.id),
    recent: () => (Array.isArray(app.prefs?.[PREF]) ? app.prefs[PREF] : []),
    keep: (ids) => {
      app.prefs = { ...app.prefs, [PREF]: ids };
      Promise.resolve(save({ [PREF]: ids })).catch(() => {});
    },
    keys: (k) => keyLabel(k),
    className: "prose-cmdsearch",
    // (the keys back where they were: the page, a comment's box, the Find bar…)
    restore: () => {
      if (before && before.isConnected && before !== doc.body && typeof before.focus === "function") before.focus({ preventScroll: true });
      else app.view?.focus();
    },
  });
  // (typed codes and held keys' symbols are the document's and text boxes', not a command's name: symbolkeys.js)
  box.el.dataset.noSymbols = "";
  return box;
}

// ⇧⌘P anywhere in the window, the page or a box (before the page's own keys); the Mac's menu bar has
// it too, for when the window's keys go elsewhere
export function installSearchKey(app, win = typeof window !== "undefined" ? window : null, mac = IS_MAC) {
  if (!win) return;
  win.addEventListener("keydown", (e) => {
    if (!isSearchKey(e, mac)) return;
    e.preventDefault();
    e.stopPropagation();
    app.run("commandSearch");
  }, true);
}
