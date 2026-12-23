// A change to the document's references (its references.json: the details of the papers it cites) as a
// step of the editor's history, so it is one Undo like a change to the text: the Check References repair,
// Use Mine, a co-author's details taken in Combine, a reference marked verified. The text is unchanged;
// app.baseDispatch reads the step (refsOf) and puts the references it names into app.references, and an
// Undo or Redo puts them back. Saved like any other change to the references (History keeps them at each
// save: history.py's parts).
import { Step, StepResult, StepMap } from "prosemirror-transform";

const copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

// before / after: {key: the reference's record, or null where there is none (added, taken out)}
export class RefsStep extends Step {
  constructor(before, after) {
    super();
    this.before = copy(before) || {};
    this.after = copy(after) || {};
  }
  apply(doc) { return StepResult.ok(doc); }
  getMap() { return StepMap.empty; }
  invert() { return new RefsStep(this.after, this.before); }
  map() { return this; }
  toJSON() { return { stepType: "proseRefs", before: this.before, after: this.after }; }
  static fromJSON(schema, json) { return new RefsStep(json.before, json.after); }
}
Step.jsonID("proseRefs", RefsStep);

// The transaction that gives some references new records ({key: record | null}) as one step, against the
// references as they are; null when nothing would change
export function refsChange(state, references, changes) {
  const before = {}, after = {};
  for (const [key, rec] of Object.entries(changes || {})) {
    const was = (references || []).find((r) => r.id === key) || null;
    const now = rec ? { ...copy(rec), id: key } : null;
    if (JSON.stringify(was) === JSON.stringify(now)) continue;
    before[key] = copy(was);
    after[key] = now;
  }
  return Object.keys(after).length ? state.tr.step(new RefsStep(before, after)) : null;
}

// What a transaction does to the references: {key: record | null} in order, or null when nothing
export function refsOf(tr) {
  let out = null;
  for (const step of tr.steps) {
    if (step instanceof RefsStep) out = { ...(out || {}), ...copy(step.after) };
  }
  return out;
}

// The references with those changes made (a record replaced where it is, a new one at the end, null:
// taken out)
export function withRefs(references, changes) {
  const out = [];
  const done = new Set();
  for (const r of references || []) {
    if (r && Object.prototype.hasOwnProperty.call(changes, r.id)) {
      done.add(r.id);
      if (changes[r.id]) out.push(changes[r.id]);
    } else out.push(r);
  }
  for (const [key, rec] of Object.entries(changes)) if (!done.has(key) && rec) out.push(rec);
  return out;
}
