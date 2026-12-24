// Writing together, where one window stands with it: the states, what leads from one to another, and when a time
// away is a long one (docs/design.md, section 3, has it in words). writetogether.js keeps the state; nothing here
// knows of the editor or the relay.

// Away longer than this, or with more changes waiting than this, what you wrote meanwhile comes in as tracked
// changes with one Undo; a shorter time away, and it simply goes on. Minutes: past a coffee, the other person has
// moved on from the text as you knew it. Changes: a day's worth of typing sent at once is laid on theirs one by one
// (docs/design.md has the measurements).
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

// Why it ended: what the person is told (the name of whoever it was with, or "the other person"). Nothing is lost in
// any of them: the document here is whole, an ordinary one again
const REASONS = {
  left: () => "",
  closed: (who) => `${who} ended writing together. Everything is in your document, and saved in the shared file`,
  ended: () => "The relay doesn’t have this session any more, so writing together has ended. Your document has everything you wrote",
  "no-session": () => "The relay doesn’t have this session: it has ended, or it’s from another day",
  address: () => "The relay’s address in Settings isn’t one",
  code: () => "The relay asks for a starting code, and the one in Settings isn’t it",
  version: () => "The relay is made for another version of prose",
  window: () => "This computer’s web view can’t carry writing together",
  altered: () => "A message came that wasn’t what your co-author sent, so writing together has stopped. Your document has everything up to then",
  forked: () => "The relay gave the two of you different orders of what was written, so writing together has stopped. Save, and your co-author’s next save combines the two",
  lost: () => "The relay has lost part of what was written, so writing together has stopped. Save, and your co-author’s next save combines the two",
  withheld: () => "The relay is keeping back what your co-author wrote, so writing together has stopped. Save, and your co-author’s next save combines the two",
  protocol: () => "The relay said something prose doesn’t understand, so writing together has stopped",
  differs: () => "The two copies had come to differ, so writing together has stopped before it got worse. Save, and your co-author’s next save combines the two",
  full: () => "This session is as long as the relay allows. End it and start another: nothing is lost",
  "too-big": () => "Something you put in is too large to send, so writing together has stopped. It’s in your document: save, and it reaches your co-author with the file",
  format: () => "It was started by a later prose than this one: update prose to join",
  apart: () => "You were away for long, so your save went to the shared file the ordinary way, and writing together has ended here",
};
export const reason = (why, who = "The other person") => (REASONS[why] ?? (() => `Writing together has stopped (${why})`))(who);
export const FAULTS = Object.keys(REASONS).filter((k) => !["left", "closed", "apart"].includes(k));
