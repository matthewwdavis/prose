// Writing together, in words: every sentence prose shows of it, in one place, so they can be read (and one day
// translated) together. Whoever reads them writes manuscripts, not programs: what happened, what becomes of their
// words, what to do. The server between two computers is called a relay in Settings alone, where its address is typed.
// (Browser-free: tests/livesays.test.mjs holds a sentence to every state, every reason and everything that waits.)

import { plural } from "./sharedtext.js";

const cap = (s) => s.replace(/^./u, (c) => c.toLocaleUpperCase());
// (the other person where they have no name: "your co-author")
export const SOMEONE = "your co-author";
const of = (who) => `${who}’s`;

// 1. Where this window stands (livestates.js STATES): the chip in the status bar. at: when, as text; here: they are
export const CHIP = {
  alone: () => "",
  starting: () => "Starting…",
  joining: () => "Joining…",
  live: ({ who, here, met, away }) => (here ? `Writing with ${who}` : met ? `${cap(who)} is away${away ? `, since ${away}` : ""}` : "Waiting for a co-author to join"),
  away: () => "Not connected: keep writing",
  apart: () => "Not connected: keep writing",
  returning: () => "Connected again: bringing in what you wrote…",
  ended: () => "",
};
// (what a click on it, or resting on it, says besides)
export const CHIP_NAME = "Writing Together";
export const chipDesc = ({ mine, who, file }) => `${!file ? `It’s ${of(who)} document, and saved there.` : mine ? "Your prose saves the document, for both of you." : `${of(cap(who))} prose saves the document, for both of you.`} Click for who’s here, and to leave or end`;
export const savedAt = (time) => `Saved for both ${/ at /.test(time) ? time : `at ${time}`}`;
export const waitingLine = (n) => `${plural(n, "change")} waiting`;
export const waitingDesc = (who, composing) => (composing ? `What ${who} wrote comes in when the word you’re composing is finished` : `What ${who} wrote comes in when you close this dialog or menu, so nothing moves under it`);

// 2. The line above the status bar
// (why it isn't connecting, as far as the server says)
const HOLDS = {
  busy: "The server that connects you has as many sessions as it can take just now.",
  slow: "The server that connects you is asking prose to go slower.",
  full: "Two people are writing in this session already, and that’s as many as can for now.",
  replaced: "",
  bad: "",
};
const NOWHERE = "The server that connects you can’t be reached. Either this computer is offline, or the server is, or it has done all it may do in one day (then it’s back tomorrow).";
export const holdUp = (detail) => HOLDS[detail] || NOWHERE;
export const LINE = {
  starting: ({ detail }) => `${holdUp(detail)} prose keeps trying; your document is as it was`,
  joining: ({ detail }) => `${holdUp(detail)} prose keeps trying; your document is as it was`,
  away: ({ since, detail }) => `Not connected since ${since}. ${detail && HOLDS[detail] ? `${HOLDS[detail]} ` : ""}What you write is kept on this computer and goes in by itself when the connection is back`,
  apart: ({ who, minutes }) => `Not connected for more than ${minutes} minutes. Keep writing: when you’re back, your changes go in tracked, so ${who} can see what’s new`,
  found: ({ by }) => `${by ? cap(by) : "Someone"} is writing in this document now. You can join`,
  returned: (n) => `You were away for a while, so what you wrote went in as tracked changes (${plural(n, "change")})`,
};
export const DO = {
  join: ["Join", "Write in it at the same time. Anything you haven’t saved goes in as tracked changes"],
  stop: ["Stop Trying", "Your document stays as it is, for you alone"],
  saveSelf: ["Save It Myself", "Saves the shared file from this computer and ends writing together in this window. Your co-author gets your changes, tracked, at their next save"],
};

// 3. Why it ended. Nothing is lost in any of them: the document here is whole, an ordinary one again
const NEXT = "Save, and your co-author’s next save brings the two together";
// (whoever came by a link has no shared file: what they have is theirs to keep, and to send)
const SEND = (who) => `Save to keep a copy of your own, and send it to ${who}: Review ▸ Combine brings your changes in there`;
export const WHY_ENDED = {
  left: () => "",
  closed: (who, next, file) => `${cap(who)} ended writing together. You have everything${file ? ", and it’s saved in the shared file" : " you both wrote. Save to keep a copy of your own"}`,
  ended: (who, next = NEXT) => `This session is over: the server that connected you no longer has it. You have everything you wrote. ${next}`,
  "no-session": () => "That session has ended, or it’s from another day. Start a new one, or ask your co-author to",
  address: () => "The relay’s address in Settings ▸ Write together isn’t complete. It looks like relay.example.org",
  code: () => "The starting code in Settings ▸ Write together isn’t the right one. Ask whoever runs the relay for it",
  version: () => "The server that connects you is made for another version of prose. Update prose; if it’s up to date, whoever runs the server has to update that",
  window: () => "This computer’s system is too old for writing together: it can’t seal what you write. Updating the system helps",
  altered: (who, next = NEXT) => `Something arrived that isn’t what your co-author’s prose sent, so writing together has stopped. You have everything up to then. ${next}`,
  forked: (who, next = NEXT) => `The server gave the two of you different versions of what was written, so writing together has stopped. You have everything you wrote. ${next}`,
  lost: (who, next = NEXT) => `The server has lost some of what was written, so writing together has stopped. You have everything you wrote. ${next}`,
  withheld: (who, next = NEXT) => `The server isn’t passing on all that your co-author wrote, so writing together has stopped. You have everything you wrote. ${next}`,
  protocol: (who, next = NEXT) => `The server answered in a way prose doesn’t understand, so writing together has stopped. You have everything you wrote. ${next}`,
  differs: (who, next = NEXT) => `The two copies had begun to differ, so prose stopped writing together before it got worse. You have everything you wrote. ${next}`,
  full: () => "This session has become as long as one can be. Everything is in your document: save it, and start a new one",
  "too-big": (who, next = NEXT) => `Something you put in is too large to send, so writing together has stopped. It’s in your document. ${next}`,
  format: () => "Your co-author has a later prose than this one. Update prose, then join again",
  apart: () => "You saved the shared file yourself, so writing together has ended in this window. Your co-author gets your changes, tracked, at their next save",
};
/** Why it ended, for who has the shared file, or (file: false) came by a link. */
export const reason = (why, who = SOMEONE, file = true) => (WHY_ENDED[why] ?? ((_, next) => `Writing together has stopped. You have everything you wrote. ${next}`))(who, file ? NEXT : SEND(who), file);

// 4. What's said once, in passing or in the line until it's closed
export const SAY = {
  closedBefore: ({ who }) => `${cap(who)} ended writing together just before your last words arrived. They’re here in your window, and not in the shared file yet: save the document to put them there`,
  linkGuest: ({ who, keys, figures }) => `You’re writing in ${of(who)} document, which is saved there. ${keys} keeps a copy of your own.${figures ? ` The pictures stay with ${of(who)} file: you see their places and legends` : ""}`,
  took: ({ who }) => `Your prose saves the document for both of you from now on: ${who} has gone`,
  gave: ({ who }) => `${of(cap(who))} prose saves the document for both of you again`,
  savedBy: ({ who }) => `Saved for both of you, by ${of(who)} prose`,
  notSavedMine: () => "Not saved yet: the document is saved for both of you, and you’re not connected. What you write is kept on this computer meanwhile",
  notSavedTheirs: ({ who }) => `Not saved yet: ${of(who)} prose saves this document, and you’re not connected. What you write is kept on this computer, and goes in when you’re back`,
  notSavedAsked: ({ who }) => `Not saved yet: ${of(who)} prose has a question for ${who} first. What you both wrote is on both computers`,
  notSavedSilent: ({ who }) => `Not saved yet: ${of(who)} prose hasn’t answered. What you both wrote is on both computers`,
  notEnded: ({ who }) => `Not ended yet: ${of(who)} prose saves the document first, and may have a question for ${who} about that`,
  theyEnded: ({ who }) => `${cap(who)} ended writing together`,
  noInvitation: () => "prose can’t write beside this document, so your co-author can’t join from the file. Send them a link instead: Review ▸ Invite by Link…",
  copied: ({ name }) => `Saved a copy, ${name}. You’re still writing in the shared document`,
  linkCopied: () => "Link copied",
  asksThird: ({ who }) => `${who ? cap(who) : "Someone"} asked to come in by the link. Two can write together for now`,
  trackTurned: ({ who, on }) => `${cap(who)} turned Track Changes ${on ? "on" : "off"}, for both of you`,
  noCursor: ({ who }) => `${cap(who)} hasn’t put the cursor in the text yet`,
};
// (and heard by a screen reader, politely: who comes and goes)
export const HEARD = {
  came: (who) => `${cap(who)} has joined`,
  went: (who) => `${cap(who)} has left`,
  lost: (who) => `${cap(who)} is away`,
  again: (who) => `${cap(who)} is back`,
  away: () => "Not connected. Keep writing: it goes in when the connection is back",
  back: () => "Connected again",
};

// 5. Questions and notices: {title, text (paragraphs), note}
export const ASK = {
  noRelay: () => ({ title: "One thing to set up first", text: ["Writing together needs a relay: a small server that passes what you write between your two computers, sealed so that it can’t read it. Put its address in Settings ▸ Write together."] }),
  saveFirst: () => ({ title: "Save the document first", text: ["Your co-author joins from the shared file, and your prose saves what you both write there. Save this document in a folder you share, then start."] }),
  started: ({ by }) => ({ title: "Someone has started already", text: [`${by ? cap(by) : "Someone"} is writing in this document now. Join them?`] }),
  nobody: ({ name }) => ({ title: "Nobody has started", text: [`Nobody is writing together in “${name}” just now. If your co-author has only just started, wait until your shared folder is up to date and try again; or start it yourself.`] }),
  newer: () => ({ title: "Update prose to join", text: ["Your co-author has a later prose than this one."] }),
  otherRelay: ({ by, host, have }) => ({ title: `Connect through ${host}?`, text: [`${by ? `${of(cap(by))} session` : "This session"} is passed between your computers by the server at ${host}${have ? ", which isn’t the one in your Settings" : ""}. It only sees sealed text: it can’t read what you write.`], note: "Connect if you know who the invitation is from. prose remembers your answer." }),
  notPlaced: () => ({ title: "Not joined", text: ["This window has changes prose can’t fit into what’s being written now: it doesn’t have the version you both started from. Nothing has changed here.", "Save, wait until the file has reached your co-author, and join again."] }),
  goBack: ({ who }) => ({ title: "Go back to writing together?", text: [`You were writing${who ? ` with ${who}` : " together"} in this document when prose stopped. Going back brings in what was written since, and sends what you wrote.`] }),
  leave: ({ who, mine, file, alone }) => ({ title: "Leave writing together?", text: !file ? [`The document is ${of(who)}, and saved there. The text stays in this window, for you to keep a copy of.`] : alone ? ["Nobody else is here, so this ends it. The document is saved first and stays open for you."]
    : [`${mine ? `Your prose saves the document first; from then on ${of(who)} prose saves it.` : `${of(cap(who))} prose saves the document, now and from then on.`} ${cap(who)} can go on writing.`, "The document stays open here. You can join again while it lasts."] }),
  end: ({ who, mine, alone }) => ({ title: "End writing together for everyone?", text: alone ? ["The document is saved first and stays open for you. Invitations to it stop working."]
    : [`${mine ? "Your prose" : `${of(cap(who))} prose`} saves the document first, with everything you both wrote. Then it’s an ordinary shared document again, open in both windows, and you write by turns.`, `${cap(who)} is told that you ended it.`] }),
  another: () => ({ title: "Leave writing together?", text: ["Opening another document in this window means leaving what you’re writing together. What you both wrote is saved first."] }),
  startFirst: () => ({ title: "Start first", text: ["A link lets someone into what you’re writing together. Start that first: Review ▸ Start Writing Together."] }),
  noLink: () => ({ title: "No link this time", text: ["The server that connects you didn’t answer. Try again in a moment."] }),
  link: () => ({ title: "Invite by link", text: ["Send this link to one co-author, in a message only they read. They open it in prose, with Review ▸ Join by Link…, and you’re asked whether to let them in.", "It works once, and only while you’re writing together."] }),
  asks: ({ who }) => ({ title: `${who ? cap(who) : "Someone"} asks to come in`, text: ["Ask them which four words their prose shows: on the phone, for example. Let them in only if they’re the same as these:"], note: "The same words mean it’s really them, and that nobody is between you. They can then read and change this document." }),
  asking: () => ({ title: "Asking to come in", text: ["Your co-author is being asked to let you in. Tell them these four words when they ask: their prose shows the same ones."], note: "If theirs are different, press Cancel: someone else may be using the link." }),
  notIn: () => ({ title: "Not let in", text: ["Your co-author didn’t let you in, or the link has been used or taken back. Ask them for a new one."] }),
  badLink: () => ({ title: "That isn’t a link to join by", text: ["It starts with prose://join. Copy all of it from the message."] }),
  newerLink: () => ({ title: "Update prose to join", text: ["The link was made by a later prose than this one."] }),
  pasteLink: () => ({ title: "Join by link", text: ["Paste the link your co-author sent you"] }),
  couldnt: ({ why }) => ({ title: "Couldn’t join", text: [why] }),
  badAddress: () => ({ title: "That isn’t a relay’s address", text: ["It looks like relay.example.org, and the connection has to be a secure one (wss://). Nothing can start until it’s put right."] }),
  begin: () => ({ title: "Write together", text: ["You and a co-author write in this document at the same time, each seeing the other’s words as they’re typed. Changes are tracked under each name."] }),
};
export const BEGIN = {
  liveStart: ["Start", "Others can join from the shared file. Your prose saves it for everyone"],
  liveJoin: ["Join", "Your co-author has started, and you have the same shared file"],
  liveJoinLink: ["Join by Link…", "Your co-author sent you a link. You don’t need the file"],
};

// 6. The panel: who's here, who saves, and what waits
export const PANEL = {
  title: "Writing together",
  you: (name) => (name ? `${name} (you)` : "You"),
  here: (time) => `Here since ${time}`, away: (time) => `Away since ${time}`, left: (time) => `Left ${/ at /.test(time) ? time : `at ${time}`}`, waiting: "Nobody else is here yet. A co-author who opens the shared file sees that you’re writing, and can join; or send them a link",
  go: ["Go to Their Cursor", "Shows where they are; your own cursor stays where it is"],
  goShort: "Show Cursor",
  saves: ({ mine, who, file }) => (mine ? "Your prose saves the document, for both of you" : `${of(cap(who))} prose saves the document${file ? ", for both of you" : ""}`),
  notYet: "Not saved yet since you started",
  cursors: "Other People’s Cursors",
  cursorsDesc: "Show in the text where the other person’s cursor is, and what they’ve selected",
  during: "During a session",
  duringNote: ({ mine, who }) => `Some things wait until you finish writing together${mine ? "" : `, and some are ${of(who)} to change`}:`,
  button: ["Write Together", "Write in this document at the same time as a co-author: start, join, or see who’s here"],
};

// 7. What waits meanwhile (insession.js has which commands): one sentence each, shown wherever the command is
const UNTIL = "Waits until you finish writing together";
export const WAITS = {
  restore: `${UNTIL}: going back to another version would replace what your co-author is writing`,
  combine: `${UNTIL}: combining would replace what your co-author is writing`,
  compare: `${UNTIL}: comparing needs a document that isn’t changing`,
  reopen: `${UNTIL}: opening the file again would replace what your co-author is writing`,
  whole: `${UNTIL}: it would replace what your co-author is writing`,
  figures: `${UNTIL}: a new picture or data file wouldn’t reach your co-author yet`,
  moving: `${UNTIL}: moving a figure, table or equation could leave your co-author’s words behind`,
  references: `${UNTIL}: a new reference wouldn’t reach your co-author’s library. You can cite any that’s already in the document`,
  checking: `${UNTIL}: checking the references is for one person to do`,
  supplement: `${UNTIL}: the Supplementary Information stays where it is`,
  files: `${UNTIL}: it’s linked to a file on one computer only`,
  settings: "Only the person who started can change this while you write together",
  details: "Only the person who started can change this while you write together",
};
// (the same, as a list in the panel)
export const WAITING = {
  restore: "Going back to another version, from File ▸ History or a backup", combine: "Combining with a co-author’s copy", compare: "Comparing documents", reopen: "Opening the file again",
  whole: "Bringing in a whole Word document", figures: "Adding and replacing figures and data files", moving: "Moving figures, tables and equations", references: "Adding references that aren’t in the document yet",
  checking: "Check References", supplement: "Adding, removing or splitting off the Supplementary Information", files: "Linked tables and numbers, cover letters, responses to reviewers",
  settings: "The journal, the styles and the document’s other settings", details: "Document Info, the statements and CRediT roles",
};
export const READ_ONLY = `${WAITS.settings}. You can read it here`;

// 8. Settings ▸ Write together
export const SETTINGS = {
  head: "Write together (trying it out)",
  on: "Write in one document at the same time as a co-author. Off: prose shows none of it and connects to nothing for it",
  relay: "Relay", code: "Starting code (kept with this computer’s passwords)", kept: "One is kept; type to change it",
  about: "Only whoever starts needs these. The relay passes on what you both write, sealed: it can’t read it.",
  test: "Try the Connection", trying: "Trying…",
  joined: (hosts) => `Also use the relays of sessions you’ve joined: ${hosts}`,
};
export const trackDesc = ({ on, by, time }) => `One switch for both of you while you write together. ${by ? `${by} turned it ${on ? "on" : "off"}${time ? ` ${/ at /.test(time) ? time : `at ${time}`}` : ""}. ` : ""}Click to turn it ${on ? "off" : "on"}, for both`;
