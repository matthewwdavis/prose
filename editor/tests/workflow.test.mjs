// The References tab's lists as toggles (in, and out again); the reference list placed at the end of
// the References section; a blank prose recognised
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { schema } from "../src/schema.js";
import * as cmd from "../src/commands.js";
import { refsPlugin, refsKey, citedInOrder } from "../src/refs.js";
import { isBlankDoc } from "../src/blankhint.js";

const N = schema.nodes;
const t = (s) => schema.text(s);
const apply = (state, c) => { let s = state; c(s, (tr) => { s = s.apply(tr); }); return s; };

test("Table of Contents and the lists: the button puts one in, and takes it out again", () => {
  let s = EditorState.create({ schema, doc: N.doc.create(null, [N.title.create(null, t("T")), N.paragraph.create(null, t("Text."))]) });
  s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, 4)));
  assert.equal(cmd.hasToc(s, "contents"), false);
  s = apply(s, cmd.toggleToc("contents"));
  s = apply(s, cmd.toggleToc("figures"));
  assert.equal(cmd.hasToc(s, "contents"), true);
  assert.equal(cmd.hasToc(s, "figures"), true);
  s = apply(s, cmd.toggleToc("contents"));
  assert.equal(cmd.hasToc(s, "contents"), false, "taken out");
  assert.equal(cmd.hasToc(s, "figures"), true, "the other list stays");
});

test("the reference list: at the end of the References section, the citations in the order cited", () => {
  const cite = (keys) => N.citation.create({ keys });
  const doc = N.doc.create(null, [N.title.create(null, t("T")), N.heading.create({ level: 1 }, t("Results")),
    N.paragraph.create(null, [t("Trees die "), cite(["b2020"]), t(" and grow "), cite(["a2019", "b2020"]), t(".")]),
    N.heading.create({ level: 1 }, t("References")), N.heading.create({ level: 1 }, t("Figure legends"))]);
  assert.deepEqual(citedInOrder(doc).keys, ["b2020", "a2019"]);
  assert.equal(citedInOrder(doc).at.get("b2020").length, 2);
  let s = EditorState.create({ schema, doc, plugins: [refsPlugin(() => {})] });
  s = s.apply(s.tr.setMeta(refsKey, [{ id: "b2020", html: "1. B. 2020." }, { id: "a2019", html: "2. A. 2019." }]));
  const decos = refsKey.get(s).props.decorations(s).find();
  assert.equal(decos.length, 1);
  let refsEnd = null;
  s.doc.forEach((n, off) => { if (n.textContent === "References") refsEnd = off + n.nodeSize; });
  assert.equal(decos[0].from, refsEnd, "right under the References heading, before the next section");
  const none = EditorState.create({ schema, doc: N.doc.create(null, [N.title.create(null, t("T")), N.paragraph.create(null, t("x"))]), plugins: [refsPlugin(() => {})] });
  assert.equal(refsKey.get(none).props.decorations(none.apply(none.tr.setMeta(refsKey, []))), null, "no References heading: no list in the text");
});

test("a blank prose: an empty title and one empty paragraph", () => {
  assert.equal(isBlankDoc(N.doc.create(null, [N.title.create(), N.paragraph.create()])), true);
  assert.equal(isBlankDoc(N.doc.create(null, [N.title.create(null, t("T")), N.paragraph.create()])), false);
  assert.equal(isBlankDoc(N.doc.create(null, [N.title.create(), N.paragraph.create(null, t("a"))])), false);
  // (a new document's author block under the title: still blank)
  assert.equal(isBlankDoc(N.doc.create(null, [N.title.create(), N.author_block.create(), N.paragraph.create()])), true);
  assert.equal(isBlankDoc(N.doc.create(null, [N.title.create(), N.author_block.create(), N.paragraph.create(null, t("a"))])), false);
});
