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

// 21 Dec 2026: the same again, with ⌘ let go after ⌘C and pressed again before the click, the thumb
// going down early for the ⌘V to come. That ⌘ is fresh by every sign above, so its press can't say what
// it's for; what's been done does. Since a copy, cut or paste, until something is typed, a paste is
// likely what's next, and a click with ⌘ places the cursor; a second one at the same spot selects the
// sentence after all (sentenceClick). And a sentence a ⌘-click selected is never what a ⌘V typed
// before ⌘ is let go pastes over: the text goes in where the click was (picked, pasteAt), which covers
// what was copied in another app. Following a reference with ⌘-click is as it was.

const MOD_KEY = { mac: "Meta", other: "Control" };

const GRACE = 1000;   // ms

const TYPED = new Set(["Backspace", "Delete", "Enter"]);

export function chordTracker(isMac, now = () => (typeof performance !== "undefined" ? performance.now() : Date.now())) {
  const key = isMac ? MOD_KEY.mac : MOD_KEY.other;
  // (fresh: ⌘ down now, pressed with nothing typed with it; last: the press let go last was so, at upAt)
  let fresh = false, down = false, last = false, upAt = -Infinity, atPress = false;
  // (copied: a copy, cut or paste, and nothing typed since; spot: where a click then put the cursor;
  // pick: the sentence selected in this press of ⌘, {pos, from, to})
  let copied = false, spot = null, pick = null;
  // (⌘ fresh for a click now: down and fresh, or let go a moment ago after a fresh press, its key
  // event having come before the click's)
  const freshNow = () => fresh || (!down && last && now() - upAt < GRACE);
  return {
    // A key event (keydown or keyup), from anywhere in the window
    key(e) {
      if (e.key === key) {
        pick = null;
        if (e.type === "keydown") { fresh = true; down = true; }
        else { if (down) { last = fresh; upAt = now(); } fresh = false; down = false; }
      } else if (e.type === "keydown" && (isMac ? e.metaKey : e.ctrlKey)) { fresh = false; last = false; }
      // (typed on: the copy isn't on its way to a click any more)
      else if (e.type === "keydown" && !e.metaKey && !e.ctrlKey && (String(e.key).length === 1 || TYPED.has(e.key))) { copied = false; spot = null; }
    },
    // A copy, cut or paste (the page's own events: the Edit menu's and the right-click menu's too)
    clipboard() { copied = true; spot = null; },
    // The window lost the keyboard (⌘ may be let go elsewhere)
    blur() { fresh = false; down = false; last = false; pick = null; },
    // The mouse button going down: whether ⌘ was pressed for this click
    press(e = null) {
      atPress = freshNow();
      if (e && !(isMac ? e.metaKey : e.ctrlKey)) spot = null;   // (a plain click between two ⌘-clicks: not the same spot twice)
    },
    // A click with ⌘ (Ctrl) pressed for it, not left down after a shortcut
    commandClick(e) {
      const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey;
      return mod && (freshNow() || atPress);
    },
    // A click at pos (the cursor now at head, null with text selected) that selects the sentence: one
    // with ⌘ pressed for it, and no paste likely next, or the second at the same spot
    sentenceClick(e, pos, head = null) {
      if (!this.commandClick(e)) return false;
      if (!copied || (spot === pos && head === pos)) return true;
      spot = pos;
      return false;
    },
    // The sentence a click at pos selected, and, as something is pasted, where it goes instead of over
    // that sentence: pos, when ⌘ hasn't been let go since and the sentence is still what's selected
    picked(pos, from, to) { pick = down ? { pos, from, to } : null; },
    pasteAt(from, to) {
      const p = pick;
      pick = null;
      return p && p.from === from && p.to === to ? p.pos : null;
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
    win.addEventListener("mousedown", (e) => t.press(e), true);
    for (const type of ["copy", "cut", "paste"]) win.addEventListener(type, () => t.clipboard(), true);
  }
  return t;
}
