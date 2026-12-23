// The self-test's waits that must end: a dialog an action opens, and a check as a whole.
//
// 9 Dec 2026: the nightly's full self-test stopped for good at "Switching Nature → PLOS → Cell →
// Nature…". changeJournal asks the server about the figures' files before its dialog opens; on a
// loaded Mac that took more than the second the check gave the dialog, so the check found none, no
// one pressed Apply, and its `await done` waited on the open dialog for ever. Given the action's own
// promise, the wait for its dialog now lasts until the dialog opens or the action has finished (a
// minute at most), not a fixed second; and a check that still doesn't finish ends as a failure, its
// dialogs cancelled, so the run goes on to the next.

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// The dialog open (isOpen's answer) once it opens; null if `done` (the action that opens it, when
// given) finishes first, or after `quickMs` without one (`longMs` when `done` is given)
export async function dialogOf(isOpen, done = null, { quickMs = 1000, longMs = 60000, step = 25, wait = pause } = {}) {
  let over = false;
  if (done && typeof done.then === "function") done.then(() => { over = true; }, () => { over = true; });
  const tries = Math.ceil((done ? longMs : quickMs) / step);
  for (let i = 0; i < tries && !isOpen() && !over; i++) await wait(step);
  return isOpen() || null;
}

// fn() run with a time limit: {value} or {error}, or {timedOut: true} when it hasn't finished in ms
// (then onTimeout() is called, to let go of what it waits on, and fn given `graceMs` more to end)
export async function withinLimit(fn, ms, { onTimeout = () => {}, graceMs = 3000 } = {}) {
  let timer;
  const run = (async () => fn())().then((value) => ({ value }), (error) => ({ error }));
  const limit = new Promise((r) => { timer = setTimeout(() => r({ timedOut: true }), ms); });
  const got = await Promise.race([run, limit]);
  clearTimeout(timer);
  if (got.timedOut) {
    try { onTimeout(); } catch { /* (nothing more to let go of) */ }
    await Promise.race([run, pause(graceMs)]);
  }
  return got;
}

// Answers from Python that come late, as they do on a slow or busy machine, so a check that only
// passes when they're quick can be found on a fast one (PROSE_SELFTEST_SLOW, window.py). spec: the
// calls and how many ms later each is answered, "render=1500,figure_place=400" ("render": the
// typeset pages; "figure_place": where on them a followed reference's item printed)
export function slowSpec(spec = "") {
  const out = {};
  for (const part of String(spec || "").split(",")) {
    const m = /^\s*(\w+)\s*=\s*(\d+)\s*$/.exec(part);
    if (m) out[m[1]] = Number(m[2]);
  }
  return out;
}

export function slowAnswers(spec, win = globalThis, wait = pause) {
  const slow = slowSpec(spec), real = win.fetch;
  if (!Object.keys(slow).length) return slow;
  win.fetch = async (...args) => {
    const got = await real.apply(win, args);
    let method = "";
    try { method = JSON.parse(args[1].body).method; } catch { /* (not a call into Python) */ }
    if (slow[method]) await wait(slow[method]);
    return got;
  };
  return slow;
}

// Every open dialog cancelled, as Escape cancels it (dialogs.js: its "cancel" finishes it with null)
export function cancelDialogs(doc = globalThis.document) {
  if (!doc) return 0;
  const open = [...doc.querySelectorAll("dialog[open]")];
  for (const d of open) d.dispatchEvent(new Event("cancel", { cancelable: true }));
  return open.length;
}
