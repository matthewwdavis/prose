// Citations side by side joined into one (citejoin.js): papers cited one at a time (archive's Cite in
// prose, a drop, the picker clicked once per paper) used to stay separate citations, drawn "123"; a
// document's neighbours (a manuscript draft: "...contested for over a decade[@a][@b][@c]") are joined on
// opening, and a citation put in next to another joins it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { history, undo } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { docToPandoc } from "../src/pandoc.js";
import { computeNumbers, citeLabel } from "../src/numbering.js";
import { joinNeighbours, joinAround, joinedAttrs, neighbourRuns, joinNotice } from "../src/citejoin.js";
globalThis.location ||= { pathname: "/ui/index.html", search: "" };
const { ArchiveLink } = await import("../src/archivelink.js");

const N = schema.nodes;
const t = (s, marks) => schema.text(s, marks);
const cite = (keys, more = {}) => N.citation.create({ keys, ...more });
const doc = (...inl) => N.doc.create(null, [N.title.create(null, t("Shoots")), N.paragraph.create(null, inl)]);
const cites = (d) => { const out = []; d.descendants((n) => { if (n.type === N.citation) out.push(n.attrs); return true; }); return out; };
const joined = (d) => { const tr = EditorState.create({ doc: d }).tr; joinNeighbours(tr); return tr.doc; };

test("three citations side by side (as in a manuscript draft) become one citation of the three papers, numbered 1–3", () => {
  const d = doc(t("contested for over a decade"), cite(["stamler"]), cite(["savory"]), cite(["riely"]), t(" and has led to"));
  assert.equal(neighbourRuns(d).length, 1);
  const out = joined(d);
  assert.deepEqual(cites(out).map((a) => a.keys), [["stamler", "savory", "riely"]]);
  assert.equal(out.textContent, "Shootscontested for over a decade and has led to");
  let pos = null;
  out.descendants((n, p) => { if (n.type === N.citation) pos = p; return true; });
  assert.equal(citeLabel(cites(out)[0].keys, computeNumbers(out), pos), "1–3");
});

test("only spaces between: joined, the spaces go; words between, a comment on one, or another form: kept apart", () => {
  assert.deepEqual(cites(joined(doc(t("x"), cite(["a"]), t("  "), cite(["b"]), t(".")))).map((a) => a.keys), [["a", "b"]]);
  assert.equal(joined(doc(t("x"), cite(["a"]), t("  "), cite(["b"]), t("."))).textContent, "Shootsx.");
  assert.equal(cites(joined(doc(cite(["a"]), t(" and "), cite(["b"])))).length, 2);
  assert.equal(cites(joined(doc(cite(["a"]), cite(["b"], { form: "intext" })))).length, 2);
  const c = schema.marks.comment ? schema.marks.comment.create({ id: "c1" }) : null;
  if (c) assert.equal(cites(joined(doc(cite(["a"]).mark([c]), cite(["b"])))).length, 2);
});

test("each paper keeps its own text: the first's text before, the last's after, a page between stays with its paper", () => {
  const a = joinedAttrs([cite(["a"], { prefix: "see", suffix: "p. 3" }), cite(["b", "c"], { suffix: "Fig. 2" })]);
  assert.deepEqual(a.keys, ["a", "b", "c"]);
  assert.equal(a.prefix, "see");
  assert.equal(a.suffix, "Fig. 2");
  assert.deepEqual(a.each, { a: { prefix: "", suffix: "p. 3" } });
  // (the same paper twice: once)
  assert.deepEqual(joinedAttrs([cite(["a"]), cite(["a", "b"])]).keys, ["a", "b"]);
});

test("a joined citation goes out as one citation of several papers (Word, LaTeX and every export: pandoc's one Cite)", () => {
  const pd = docToPandoc(joined(doc(t("x"), cite(["a"]), cite(["b"]), cite(["c"]))));
  const found = [];
  const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === "object") { if (v.t === "Cite") found.push(v.c[0].map((c) => c.citationId)); Object.values(v).forEach(walk); } };
  walk(pd.blocks);
  assert.deepEqual(found, [["a", "b", "c"]]);
});

test("the join is one ⌘Z away", () => {
  let state = EditorState.create({ doc: doc(t("x"), cite(["a"]), cite(["b"])), plugins: [history()] });
  const tr = state.tr;
  joinNeighbours(tr);
  state = state.apply(tr);
  assert.equal(cites(state.doc).length, 1);
  undo(state, (u) => { state = state.apply(u); });
  assert.deepEqual(cites(state.doc).map((a) => a.keys), [["a"], ["b"]]);
});

test("archive's Cite in prose (and a drop) right after a citation adds its paper to that citation", () => {
  const d = doc(t("decade"), cite(["stamler"]), t(" more"));
  let state = EditorState.create({ doc: d });
  // (the cursor just after the citation: title "Shoots" 8, paragraph opens at 8, "decade" 9..15, citation 15..16)
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 16)));
  const view = { get state() { return state; }, dispatch(tr) { state = state.apply(tr); }, focus() {} };
  const app = { view, addReferences: (items) => items.map((it) => it.key), joinCitationsAround: (tr, pos) => joinAround(tr, pos) };
  const link = new ArchiveLink(app);
  link.insertAt([{ key: "savory", csl: { id: "savory" } }]);
  link.insertAt([{ key: "riely", csl: { id: "riely" } }]);
  assert.deepEqual(cites(state.doc).map((a) => a.keys), [["stamler", "savory", "riely"]]);
  assert.equal(state.doc.textContent, "Shootsdecade more");
});

test("the notice on opening says how many were joined, in the journal's words; turned back on, the shorter notice", () => {
  assert.equal(joinNotice(3, "open"), "Joined 3 citations that sat side by side, as the journal prints them.");
  assert.equal(joinNotice(1, "open"), "Joined 1 citation that sat side by side, as the journal prints them.");
  assert.equal(joinNotice(2), "Joined 2 citations that sat side by side, as the journal prints them.");
  assert.equal(joinNotice(2, "switch"), "Joined 2 citations into the one beside them.");
  assert.equal(joinNotice(1, "switch"), "Joined 1 citation into the one beside it.");
});
