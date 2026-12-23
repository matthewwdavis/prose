// Writing together: steps of the document as they're sent (liverelay.js send), and read again as they arrive.
// (Browser-free: the tests import it.)

import { Step } from "prosemirror-transform";
import { schema } from "./schema.js";

// prosemirror-transform (1.12.5) makes the reverse of some changes of marks, which Track Changes makes many
// of, a set of changes, and the reverse of that a set within a set; it writes that out, and then won't read it
// ("Invalid JSON for MarkSetStep"). One set of all of them, in order, does the same
const flat = (json) => (json.stepType === "markSet" ? json.steps.flatMap(flat) : [json]);
export function stepToSend(step) {
  const json = step.toJSON();
  return json.stepType === "markSet" ? { ...json, steps: flat(json) } : json;
}

// (throws where it isn't a step this prose knows)
export const stepReceived = (json) => Step.fromJSON(schema, json);
