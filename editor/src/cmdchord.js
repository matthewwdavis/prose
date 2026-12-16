// ⌘-click (Ctrl-click off the Mac) selects the sentence, as in Word (app.js clickSentence), and
// follows a cross-reference at once (clickXref). It counts as one only when ⌘ went down for it:
// ⌘ still held from ⌘C or ⌘X (copy, then click where it goes, then ⌘V, all without letting go)
// makes the click a plain click, which only places the cursor. 22 Nov 2026: a click after
// a cut or copy selected the whole sentence, and the paste replaced it.
//
// The page's own key events say which: ⌘ pressed (keydown "Meta") makes a fresh ⌘; a shortcut
// typed with it (any other key while ⌘ is down), letting go of it, or the window losing the
// keyboard ends it. A mouse event's metaKey alone can't tell the two apart. It's taken as the mouse
// button goes down: ⌘ let go before the button comes up (WebKit can hand the page the key first)
// is still that click's ⌘.
//
// WebKit hands the page key events and mouse events in queues of their own, so ⌘ let go can even
// reach the page before the click it was pressed for, when the page is busy (and always in the
// self-test's real clicks, whose ⌘, press, release and ⌘ come within microseconds: 27 Nov 2026,
// the ⌘-click check failed so). A click that says ⌘ is down while the page has seen it let go is
// such a click: it's that press's, fresh if nothing was typed with it, for a second after (GRACE).

const MOD_KEY = { mac: "Meta", other: "Control" };

const GRACE = 1000;   // ms

export function chordTracker(isMac, now = () => (typeof performance !== "undefined" ? performance.now() : Date.now())) {
  const key = isMac ? MOD_KEY.mac : MOD_KEY.other;
  // (fresh: ⌘ down now, pressed with nothing typed with it; last: the press let go last was so, at upAt)
  let fresh = false, down = false, last = false, upAt = -Infinity, atPress = false;
  // (⌘ fresh for a click now: down and fresh, or let go a moment ago after a fresh press, its key
  // event having come before the click's)
  const freshNow = () => fresh || (!down && last && now() - upAt < GRACE);
  return {
    // A key event (keydown or keyup), from anywhere in the window
    key(e) {
      if (e.key === key) {
        if (e.type === "keydown") { fresh = true; down = true; }
        else { if (down) { last = fresh; upAt = now(); } fresh = false; down = false; }
      } else if (e.type === "keydown" && (isMac ? e.metaKey : e.ctrlKey)) { fresh = false; last = false; }
    },
    // The window lost the keyboard (⌘ may be let go elsewhere)
    blur() { fresh = false; down = false; last = false; },
    // The mouse button going down: whether ⌘ was pressed for this click
    press() { atPress = freshNow(); },
    // A click with ⌘ (Ctrl) pressed for it, not left down after a shortcut
    commandClick(e) {
      const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey;
      return mod && (freshNow() || atPress);
    },
    // ⌘ (Ctrl) reported on the click but not pressed for it: take it as a plain click
    staleCommand(e) {
      const mod = isMac ? e.metaKey : e.ctrlKey;
      return mod && !(freshNow() || atPress);
    },
  };
}

// The tracker for this window, listening from the start (capture: before any handler stops a key)
export function installChord(isMac, win = typeof window !== "undefined" ? window : null) {
  const t = chordTracker(isMac);
  if (win) {
    win.addEventListener("keydown", (e) => t.key(e), true);
    win.addEventListener("keyup", (e) => t.key(e), true);
    win.addEventListener("blur", () => t.blur());
    win.addEventListener("mousedown", () => t.press(), true);
  }
  return t;
}
