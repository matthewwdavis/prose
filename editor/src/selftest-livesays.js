// What the self-test's check with two windows writing together (selftest-live.js) says when it fails: how far it
// got, and which window isn't what the relay's changes make. So a run on GitHub that fails there, on a system
// that isn't at hand, tells what to look at. (Browser-free: the tests import it.)

export const PARTS = ["the text and its tracked changes", "what the document keeps of its own", "the comments", "where the comments on no words are",
  "the comments as the pane has them", "the references", "the journal", "the styles"];

// The two documents (each a list, a text for each of PARTS) and, where it's known, what the changes in the
// relay's order make of the one both began with (the parts it has, by place): null when they're alike
export function whatDiffers(mine, other, relay = []) {
  const out = [];
  mine.forEach((a, k) => {
    const b = other[k];
    if (a === b) return;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    const near = (s) => `…${s.slice(Math.max(0, i - 60), i + 90)}…`, there = relay[k];
    const whose = there === undefined ? "" : there === a ? "the other window's isn't what the relay's changes make: " : there === b ? "this window's isn't what the relay's changes make: " : "neither is what the relay's changes make: ";
    out.push(`${PARTS[k]}: ${whose}this window ${near(a)} the other ${near(b)}`);
  });
  return out.length ? out.join("; ") : null;
}

// How each of the two stands with the relay ({state, why, at, relay, waiting}): what hasn't arrived where
export function whereTheyStand(mine, other) {
  const one = (who, s) => (!s ? `${who} says nothing` : `${who} is ${s.state}${s.why ? ` (${s.why})` : ""}, has taken in ${s.at} of the ${s.relay} changes it knows of${s.waiting ? ", and has something still to send or take in" : ""}`);
  return `${one("this window", mine)}; ${one("the other", other)}`;
}

// A check in stages: run(at) says each stage as it comes to it, and gives true or what's wrong. The answer
// (true, or the stage it stopped at and why), also when something throws or it takes longer than ms
export async function inStages(run, ms) {
  let stage = "starting", n = 0, timer = null;
  const at = (name) => { stage = name; n++; };
  const late = new Promise((done) => { timer = setTimeout(() => done(`not finished after ${ms / 1000} s`), ms); });
  const got = await Promise.race([Promise.resolve().then(() => run(at)).catch((e) => e?.message || String(e)), late]);
  clearTimeout(timer);
  return got === true || `stopped at stage ${n}, ${stage}: ${got || "no reason given"}`;
}
