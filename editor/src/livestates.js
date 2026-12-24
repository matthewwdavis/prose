// Writing together, where one window stands with it: the states, what leads from one to another, and when a time
// away is a long one (docs/design.md, section 3, has it in words). writetogether.js keeps the state; nothing here
// knows of the editor or the relay.

import { WHY_ENDED } from "./livesays.js";

// Away longer than this, or with more changes waiting than this, what you wrote meanwhile comes in as tracked
// changes with one Undo; a shorter time away, and it simply goes on. Minutes: past a coffee, the other person has
// moved on from the text as you knew it. Changes (a letter is one): several paragraphs they haven't seen, to be read
// and accepted like any other work.
export const LONG = { minutes: 10, changes: 2000 };
export const isLong = (ms, changes) => changes > 0 && (ms > LONG.minutes * 60000 || changes > LONG.changes);

export const STATES = {
  alone: { start: "starting", join: "joining" },
  starting: { ready: "live", fault: "ended", leave: "ended" },
  joining: { ready: "live", fault: "ended", leave: "ended" },
  live: { lost: "away", fault: "ended", leave: "ended", closed: "ended" },
  // (the connection's gone: you go on writing; it's tried again by itself)
  away: { back: "live", long: "apart", backLong: "returning", fault: "ended", leave: "ended" },
  // (gone for long: a save is an ordinary one again, and ends it here)
  apart: { backLong: "returning", back: "live", fault: "ended", leave: "ended" },
  // (the others' changes are in; yours are going in tracked)
  returning: { ready: "live", lost: "away", fault: "ended", leave: "ended" },
  ended: { start: "starting", join: "joining", seen: "alone" },
};

/** The state after an event; the same one where the event means nothing in it. */
export const after = (state, event) => STATES[state]?.[event] ?? state;
export const together = (state) => ["live", "away", "apart", "returning"].includes(state);

// Why it ended: what the person is told is livesays.js's
export { reason } from "./livesays.js";
export const FAULTS = Object.keys(WHY_ENDED).filter((k) => !["left", "closed", "apart"].includes(k));
