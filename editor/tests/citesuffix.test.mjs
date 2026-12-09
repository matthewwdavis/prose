// A quotation dragged from archive cites its paper with its page: the page is the citation's text
// after (citeforms.js, "p. 4"), kept through pandoc both ways.
import { test } from "node:test";
import assert from "node:assert/strict";
import { schema } from "../src/schema.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";

globalThis.location ||= { pathname: "/ui/index.html", search: "" };
const { citationAttrs, quoteOf } = await import("../src/archivelink.js");

const words = (inls) => inls.map((x) => (x.t === "Str" ? x.c : x.t === "Space" ? " " : "")).join("");

test("a quotation's page is the citation's text after; none without a page", () => {
  const q = quoteOf(JSON.stringify({ text: "Plants grew", key: "Okafor2019-ab", locator: "4" }));
  assert.deepEqual(citationAttrs([q.key], q.suffix), { keys: ["Okafor2019-ab"], suffix: "p. 4" });
  assert.deepEqual(citationAttrs(["k"], ", pp. 4-6"), { keys: ["k"], suffix: "pp. 4-6" });
  assert.deepEqual(citationAttrs(["k"], ""), { keys: ["k"] });
});

test("a citation with a page survives pandoc both ways", () => {
  const node = schema.nodes.citation.create(citationAttrs(["Okafor2019-ab"], ", p. 4"));
  const doc = schema.node("doc", null, [schema.node("paragraph", null, [schema.text("“Plants grew” "), node])]);
  const pd = docToPandoc(doc);
  const cite = pd.blocks.flatMap((b) => b.c || []).find((x) => x && x.t === "Cite");
  assert.ok(cite, "a Cite in pandoc's document");
  assert.equal(cite.c[0][0].citationId, "Okafor2019-ab");
  assert.equal(words(cite.c[0][0].citationSuffix), ", p. 4");
  const { doc: back } = pandocToDoc(pd);
  let got = null;
  back.descendants((n) => { if (n.type === schema.nodes.citation) got = n; return true; });
  assert.deepEqual(got.attrs.keys, ["Okafor2019-ab"]);
  assert.equal(got.attrs.suffix, "p. 4");
});
