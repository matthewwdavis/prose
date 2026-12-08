// A citation's words after a paper (its suffixes: ", p. 4"), as a quotation dragged from archive or a
// Word file's citation with its page brings them: kept through pandoc both ways.
import { test } from "node:test";
import assert from "node:assert/strict";
import { schema } from "../src/schema.js";
import { docToPandoc, pandocToDoc, suffixInlines, suffixText } from "../src/pandoc.js";

const cite = (id, suffix = []) => ({ citationId: id, citationPrefix: [], citationSuffix: suffix, citationMode: { t: "NormalCitation" }, citationNoteNum: 0, citationHash: 0 });

test("suffix text and pandoc's inlines, both ways", () => {
  assert.deepEqual(suffixInlines(", p. 4"), [{ t: "Str", c: "," }, { t: "Space" }, { t: "Str", c: "p." }, { t: "Space" }, { t: "Str", c: "4" }]);
  assert.deepEqual(suffixInlines(" for a review"), [{ t: "Space" }, { t: "Str", c: "for" }, { t: "Space" }, { t: "Str", c: "a" }, { t: "Space" }, { t: "Str", c: "review" }]);
  assert.deepEqual(suffixInlines(""), []);
  assert.equal(suffixText(suffixInlines(", p. 4")), ", p. 4");
  assert.equal(suffixText(suffixInlines(" for more")), " for more");
});

test("a citation with a page survives pandoc both ways; one without has none", () => {
  const pd = { "pandoc-api-version": [1, 23], meta: {}, blocks: [{ t: "Para", c: [
    { t: "Str", c: "“Plants" }, { t: "Space" }, { t: "Str", c: "grew”" }, { t: "Space" },
    { t: "Cite", c: [[cite("Okafor2019-ab", suffixInlines(", p. 4")), cite("Lee2020")], [{ t: "Str", c: "[@Okafor2019-ab, p. 4; @Lee2020]" }]] }] }] };
  const { doc } = pandocToDoc(pd);
  let node = null;
  doc.descendants((n) => { if (n.type === schema.nodes.citation) node = n; return true; });
  assert.deepEqual(node.attrs.keys, ["Okafor2019-ab", "Lee2020"]);
  assert.deepEqual(node.attrs.suffixes, { "Okafor2019-ab": ", p. 4" });
  const back = docToPandoc(doc);
  const c = back.blocks[0].c.find((x) => x.t === "Cite");
  assert.deepEqual(c.c[0][0].citationSuffix, suffixInlines(", p. 4"));
  assert.deepEqual(c.c[0][1].citationSuffix, []);
  const { doc: plain } = pandocToDoc({ ...pd, blocks: [{ t: "Para", c: [{ t: "Cite", c: [[cite("Lee2020")], []] }] }] });
  plain.descendants((n) => { if (n.type === schema.nodes.citation) assert.deepEqual(n.attrs.suffixes, {}); return true; });
});
