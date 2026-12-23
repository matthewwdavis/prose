// Combine and every part of a document: the Supplementary Information, the title and abstract,
// figures' pictures, headings' levels, citations, equations, footnotes, tables' notes, how words look.
// What a co-author changed there comes in tracked, or is said; nothing of theirs is left out unsaid.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { acceptAll, rejectAll } from "../src/settle.js";
import { combineOne } from "../src/combine.js";
import { compareDocs } from "../src/compare.js";
import { describeLost, describeYours, isSupplementCopy, fromOwnFile, authorNews } from "../src/combineparts.js";
import { restOfCopy, describeRest, editedReferences, describeEdited } from "../src/combinerest.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { computeNumbers } from "../src/numbering.js";

const N = schema.nodes, M = schema.marks;
const t = (s, ...marks) => schema.text(s, marks);
const inl = (c) => c.map((x) => (typeof x === "string" ? t(x) : x));
const p = (...c) => N.paragraph.create(null, inl(c));
const h = (level, x, id = "") => N.heading.create({ level, id }, t(x));
const cite = (...keys) => N.citation.create({ keys });
const xref = (target) => N.xref.create({ target });
const fig = (attrs, ...c) => N.figure.create({ id: "fig-a", asset: "a.png", width: 80, height: 40, ...attrs }, N.figcaption.create(null, inl(c)));
const eq = (tex, id = "eq-a") => N.math_display.create({ tex, id });
const table = (rows, { caption = "Counts.", note = "Per tree.", id = "tbl-a" } = {}) => N.table_figure.create({ id }, [N.table_caption.create(null, t(caption)),
  N.table.create(null, rows.map((r) => N.table_row.create(null, r.map((c) => N.table_cell.create(null, p(c)))))), ...(note ? [N.table_notes.create(null, N.table_note.create({ id: "n1" }, t(note)))] : [])]);
const data = (x) => N.data_file.create({ id: "sdata-a", asset: "d", name: "d.csv" }, N.figcaption.create(null, t(x)));
const supp = (...b) => N.supplement.create(null, b);
const link = (file) => N.supplement_link.create({ file, docId: "x", items: [] });
const P1 = p("Trees grow tall in the orchard."), P2 = p("Leaves are green in spring.");
const D = ({ title = "Leaf area", abstract = ["We measured leaf area."], body = [P1, P2], tail = null } = {}) => N.doc.create(null, [
  ...(title === null ? [] : [N.title.create(null, title ? t(title) : null)]), ...(abstract ? [N.abstract.create(null, abstract.map((x) => p(x)))] : []), ...body, ...(tail ? [tail] : [])]);
const NOTE = h(2, "Extra methods", "snote-a"), SOIL = p("Soil was sampled twice.");
const S = (...more) => D({ tail: supp(NOTE, SOIL, ...more) });
const after = (d, command) => { const st = EditorState.create({ doc: d, schema }); let out = d; command(st, (tr) => { out = st.apply(tr).doc; }); return out; };
const by = { author: "Nora", me: "Malcolm" };
const suppOf = (d) => (d.lastChild.type === N.supplement ? d.lastChild : null);
const words = (n) => { const out = []; n.forEach((c) => out.push(c.textContent)); return out; };

const CASES = {
  "the title": [D(), D({ title: "Leaf area and shape" })],
  "an abstract's words": [D(), D({ abstract: ["We measured the leaf area."] })],
  "an abstract's second paragraph": [D(), D({ abstract: ["We measured leaf area.", "It was large."] })],
  "an abstract added": [D({ abstract: null }), D()],
  "an abstract taken out": [D(), D({ abstract: null })],
  "words made italic": [D(), D({ body: [p("Trees grow ", t("tall", M.em.create()), " in the orchard."), P2] })],
  "a word linked": [D(), D({ body: [p("Trees grow tall in the ", t("orchard", M.link.create({ href: "https://example.org" })), "."), P2] })],
  "a paragraph centred": [D(), D({ body: [N.paragraph.create({ align: "center" }, P1.content), P2] })],
  "a heading's level": [D({ body: [h(1, "Results"), P1] }), D({ body: [h(2, "Results"), P1] })],
  "a list's first number": [D({ body: [N.ordered_list.create({ start: 1 }, N.list_item.create(null, p("one"))), P1] }), D({ body: [N.ordered_list.create({ start: 4 }, N.list_item.create(null, p("one"))), P1] })],
  "a figure's picture": [D({ body: [P1, fig({}, "The orchard.")] }), D({ body: [P1, fig({ asset: "b.png", width: 90 }, "The orchard.")] })],
  "a figure's legend": [D({ body: [P1, fig({}, "The orchard layout.")] }), D({ body: [P1, fig({}, "The orchard layout, north up.")] })],
  "a table's cell": [D({ body: [P1, table([["a", "b"], ["1", "2"]])] }), D({ body: [P1, table([["a", "b"], ["1", "3"]])] })],
  "a table's new row": [D({ body: [P1, table([["a", "b"]])] }), D({ body: [P1, table([["a", "b"], ["1", "3"]])] })],
  "a table's note": [D({ body: [P1, table([["a", "b"]])] }), D({ body: [P1, table([["a", "b"]], { note: "Per tree and year." })] })],
  "an equation": [D({ body: [P1, eq("a=b")] }), D({ body: [P1, eq("a=c")] })],
  "an equation in the text": [D({ body: [p("Here ", N.math_inline.create({ tex: "x" }), " holds.")] }), D({ body: [p("Here ", N.math_inline.create({ tex: "y" }), " holds.")] })],
  "a citation swapped": [D({ body: [p("Trees grow ", cite("a"), " tall.")] }), D({ body: [p("Trees grow ", cite("b"), " tall.")] })],
  "a citation added": [D({ body: [p("Trees grow tall.")] }), D({ body: [p("Trees grow ", cite("b"), " tall.")] })],
  "a cross-reference": [D({ body: [p("See ", xref("fig-a"), " here.")] }), D({ body: [p("See ", xref("fig-b"), " here.")] })],
  "a footnote's citation": [D({ body: [p("Trees", N.footnote.create(null, [t("See "), cite("a")]), " grow.")] }), D({ body: [p("Trees", N.footnote.create(null, [t("See "), cite("b")]), " grow.")] })],
  "the supplement's words": [S(), D({ tail: supp(NOTE, p("Soil was sampled three times.")) })],
  "the supplement's new note": [S(), S(h(2, "Second note", "snote-b"), p("More words here."))],
  "the supplement's new figure and table": [S(), S(fig({ id: "sfig-z" }, "A supplementary picture."), table([["x"]], { id: "stbl-z" }))],
  "the supplement's legend": [S(fig({ id: "sfig-z" }, "A supplementary picture.")), S(fig({ id: "sfig-z" }, "A large supplementary picture."))],
  "the supplement's picture": [S(fig({ id: "sfig-z" }, "A supplementary picture.")), S(fig({ id: "sfig-z", asset: "z.png" }, "A supplementary picture."))],
  "the supplement's table": [S(table([["1"]], { id: "stbl-z" })), S(table([["2"]], { id: "stbl-z" }))],
  "the supplement's equation": [S(eq("a=b", "seq-z")), S(eq("a=c", "seq-z"))],
  "the supplement's data file": [S(data("Raw counts.")), S(data("Raw counts per tree."))],
  "the supplement's order": [S(fig({ id: "sfig-y" }, "First one."), fig({ id: "sfig-z" }, "Second drawing.")), S(fig({ id: "sfig-z" }, "Second drawing."), fig({ id: "sfig-y" }, "First one."))],
  "the supplement added": [D(), S()],
  "the supplement taken out": [S(), D()],
  "a figure moved into the supplement": [D({ body: [P1, fig({}, "The orchard layout."), P2] }), D({ body: [P1, P2], tail: supp(fig({ id: "sfig-a" }, "The orchard layout.")) })],
};
const show = (d) => JSON.stringify(d.toJSON());

test("each part of a document that they alone changed comes in tracked: accepted, the document is theirs; rejected, as it was sent", () => {
  for (const [name, [base, theirs]] of Object.entries(CASES)) {
    const res = combineOne(base, base, theirs, by);
    assert.ok(res.changes > 0, name);
    res.doc.check();
    assert.equal(show(after(res.doc, acceptAll)), show(theirs), name);
    assert.equal(show(after(res.doc, rejectAll)), show(base), name);
    assert.equal(res.conflicts.length + res.clashes.length + res.leftOut.length + res.said.length, 0, name);
    // (and saved and opened again: who made each change is still there)
    const again = pandocToDoc(docToPandoc(res.doc)).doc;
    assert.equal(show(after(again, rejectAll)), show(after(pandocToDoc(docToPandoc(res.doc)).doc, rejectAll)), name);
    let names = 0;
    again.descendants((n) => { if (n.marks.some((m) => m.attrs.author === "Nora")) names++; return true; });
    assert.ok(names > 0, `${name}, saved`);
    // Nothing of theirs: nothing comes in
    assert.equal(combineOne(base, theirs, base, by).changes, 0, name);
    assert.equal(show(combineOne(base, theirs, base, by).doc), show(theirs), name);
  }
});

test("the Supplementary Information, both of you: other words both come in, the same words both kept with a note, new material yours first", () => {
  const mine = D({ tail: supp(NOTE, p("Soil was sampled twice, by hand."), fig({ id: "sfig-m" }, "My picture.")) });
  const theirs = D({ tail: supp(NOTE, p("Moist soil was sampled twice."), fig({ id: "sfig-n" }, "Their picture.")) });
  const res = combineOne(S(), mine, theirs, by);
  assert.deepEqual(words(suppOf(after(res.doc, acceptAll))), ["Extra methods", "Moist soil was sampled twice, by hand.", "My picture.", "Their picture."]);
  assert.equal(show(after(res.doc, rejectAll)), show(mine));
  // (numbered where they end up)
  assert.deepEqual([...computeNumbers(after(res.doc, acceptAll)).sfig], [["sfig-m", 1], ["sfig-n", 2]]);
  const same = combineOne(S(), D({ tail: supp(NOTE, p("Soil was sampled daily.")) }), D({ tail: supp(NOTE, p("Soil was sampled weekly.")) }), by);
  assert.equal(same.clashes.length, 1);
  assert.match(same.clashes[0].text, /You and Nora both changed these words: keep one\. Yours: “daily”\. Nora: “weekly”\./);
  assert.ok(same.clashes[0].to > same.clashes[0].from);
  // Both added one: yours first
  const two = combineOne(D(), D({ tail: supp(p("My extra text.")) }), D({ tail: supp(p("Their notes on soil.")) }), by);
  assert.deepEqual(words(suppOf(two.doc)), ["My extra text.", "Their notes on soil."]);
  assert.deepEqual(words(suppOf(after(two.doc, rejectAll))), ["My extra text."]);
  // Two co-authors' copies, one after the other
  const ana = combineOne(S(), S(), D({ tail: supp(NOTE, p("Wet soil was sampled twice.")) }), { author: "Ana", me: "Malcolm" });
  const ben = combineOne(S(), ana.doc, D({ tail: supp(NOTE, p("Soil was sampled twice daily.")) }), { author: "Ben", me: "Malcolm", firstId: ana.next });
  assert.deepEqual(words(suppOf(after(ben.doc, acceptAll))), ["Extra methods", "Wet soil was sampled twice daily."]);
  assert.equal(show(after(ben.doc, rejectAll)), show(S()));
});

test("the Supplementary Information taken out, or in a file of its own: what can't come in is said", () => {
  const changed = D({ tail: supp(NOTE, p("Soil was sampled three times.")) });
  const gone = combineOne(S(), D(), changed, by);
  assert.equal(gone.leftOut.length, 1);
  assert.match(gone.leftOut[0].text, /^Nora changed the Supplementary Information, which you've taken out since it was sent\. Theirs: “Soil was sampled three times\.”/);
  assert.ok(gone.notes.length === 1 && gone.leftOut[0].to > gone.leftOut[0].from);   // (on the words before where it was)
  assert.equal(suppOf(gone.doc), null);
  assert.equal(combineOne(S(), D(), S(), by).leftOut.length, 0);
  // Yours in a file of its own since: theirs said, the link kept
  const own = combineOne(S(), D({ tail: link("si.pwf") }), changed, by);
  assert.equal(own.doc.lastChild.type.name, "supplement_link");
  assert.match(own.said.join(" "), /“si\.pwf”.*“Soil was sampled three times\.”/);
  // Theirs in a file of its own: yours stays
  const moved = combineOne(S(), S(), D({ tail: link("nora-si.pwf") }), by);
  assert.equal(show(moved.doc), show(S()));
  assert.match(moved.said.join(" "), /moved the Supplementary Information into a file of its own \(“nora-si\.pwf”\)/);
  assert.match(combineOne(D({ tail: link("a.pwf") }), D({ tail: link("a.pwf") }), D({ tail: link("b.pwf") }), by).said.join(" "), /“b\.pwf”/);
  assert.match(combineOne(D({ tail: link("a.pwf") }), D({ tail: link("a.pwf") }), D(), by).said.join(" "), /took out/);
  assert.deepEqual(combineOne(D({ tail: link("a.pwf") }), D({ tail: link("a.pwf") }), D({ tail: link("a.pwf") }), by).said, []);
  // They took it out, you changed it since: yours kept, noted
  const kept = combineOne(S(), D({ tail: supp(NOTE, p("Soil was sampled three times.")) }), D(), by);
  assert.match(kept.conflicts[0].text, /Nora deleted this paragraph, which you changed/);
  assert.equal(show(after(kept.doc, rejectAll)).replace(/,"marks":\[\{"type":"comment".*?\]/g, ""), show(changed));
});

test("a figure you moved into the Supplementary Information since: what they changed in its legend, and their reference to it, follow it there", () => {
  const sent = D({ body: [P1, fig({}, "The orchard layout."), P2] });
  const mine = D({ body: [P1, P2], tail: supp(NOTE, fig({ id: "sfig-a" }, "The orchard layout.")) });
  const theirs = D({ body: [P1, fig({}, "The orchard layout, north up."), p("Leaves are green in spring, see ", xref("fig-a"), ".")] });
  const res = combineOne(sent, mine, theirs, by);
  const all = after(res.doc, acceptAll);
  assert.deepEqual(words(suppOf(all)), ["Extra methods", "The orchard layout, north up."]);
  assert.equal(all.child(3).lastChild.type.name, "text");
  let target = null;
  all.descendants((n) => { if (n.type === N.xref) target = n.attrs.target; return true; });
  assert.equal(target, "sfig-a");
  assert.equal(res.leftOut.length, 0);
  assert.equal(show(after(res.doc, rejectAll)), show(mine));
});

test("both changed how the same words look, or the same picture: both kept side by side, noted; your new legend and their new picture go together", () => {
  const look = (m) => D({ body: [p("Trees grow ", t("tall", m), " in the orchard."), P2] });
  const both = combineOne(D(), look(M.strong.create()), look(M.em.create()), by);
  assert.match(both.clashes[0].text, /You and Nora both changed how these words look: keep one/);
  assert.equal(show(after(both.doc, acceptAll)).replace(/\{"type":"comment"[^}]*\}\},?/g, "").includes('"em"'), true);
  const f = (attrs, legend) => D({ body: [P1, fig(attrs, legend)] });
  const pics = combineOne(f({}, "The orchard."), f({ asset: "m.png" }, "The orchard."), f({ asset: "n.png" }, "The orchard."), by);
  assert.match(pics.clashes[0].text, /You and Nora both changed this figure legend: keep one|You and Nora both changed this figure/);
  const got = combineOne(f({}, "The orchard layout."), f({}, "The whole orchard layout."), f({ asset: "n.png" }, "The orchard layout."), by);
  const res = after(got.doc, acceptAll).lastChild;
  assert.deepEqual([res.attrs.asset, res.textContent, got.clashes.length], ["n.png", "The whole orchard layout.", 0]);
  // An equation both changed: both there, its text in the report
  const e = (x) => D({ body: [P1, eq(x)] });
  const eqs = combineOne(e("a=b"), e("a=m"), e("a=n"), by);
  assert.match(eqs.clashes[0].text, /You and Nora both changed this equation: keep one\. Yours, first: the equation “a=m”\. Nora: the equation “a=n”, after it\./);
  assert.equal(show(after(eqs.doc, rejectAll)), show(e("a=m")));
  const l = (n) => D({ body: [h(n, "Results"), P1] });
  assert.match(combineOne(l(1), l(2), l(3), by).clashes[0].text, /both changed this heading: keep one\. Yours, first: its level “2”\. Nora: its level “3”, after it\./);
});

test("a comment of yours on a paragraph they changed stays on its words; one of theirs on no words that are here is said", () => {
  const on = (x) => D({ body: [p(t("Trees", M.comment.create({ id: "1" })), x), P2] });
  const ours = { 1: { thread: [{ author: "Malcolm", text: "Which?" }] } };
  const res = combineOne(on(" grow tall."), on(" grow tall."), on(" grow very tall."), { ...by, ours,
    threads: { ...ours, 9: { thread: [{ author: "Nora", text: "Cut this?" }] }, 8: { thread: [{ author: "Nora", text: "Done." }], resolved: true } } });
  let held = "";
  res.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type === M.comment && m.attrs.id === "1")) held += n.text; return true; });
  assert.equal(held, "Trees");
  assert.deepEqual(res.lost, [{ author: "Nora", text: "Cut this?", on: "" }]);
  assert.match(describeLost(res.lost, "Nora"), /A comment from Nora is on no words .*“Cut this\?”/);
  assert.equal(describeLost([], "Nora"), "");
});

test("a Word copy: prose's own settings, looks and Supplementary Information aren't in it, so aren't taken as changed; its figures keep their pictures", () => {
  const sent = D({ body: [h(1, "Results"), p("Trees grow tall, ", xref("fig-a"), "."), fig({}, "The orchard layout.")], tail: supp(NOTE, SOIL) });
  const spell = (n) => (n.type === N.xref ? "Fig. 1" : null);
  const back = D({ body: [N.heading.create({ level: 1, unnumbered: true }, t("Results")), p(t("Trees", M.font.create({ family: "Arial" })), " grow very tall, Fig. 1."), N.figure.create({ id: "fig-w", asset: "w.png", width: 70 }, N.figcaption.create(null, t("Fig. 1 | The orchard layout, north up.")))] });
  const res = combineOne(sent, sent, back, { ...by, word: { spell } });
  assert.equal(show(after(res.doc, rejectAll)), show(sent));
  assert.equal(show(after(res.doc, acceptAll)), show(D({ body: [h(1, "Results"), p("Trees grow very tall, ", xref("fig-a"), "."), fig({}, "The orchard layout, north up.")], tail: supp(NOTE, SOIL) })));
  assert.equal(res.conflicts.length, 0);
  // The Supplementary Information's own Word file: only that part
  const si = combineOne(sent, sent, D({ title: "Supplementary Information", abstract: null, body: [h(2, "Extra methods"), p("Soil was sampled three times.")] }), { ...by, word: true, part: "supplement" });
  assert.equal(show(after(si.doc, acceptAll)), show(D({ body: [h(1, "Results"), p("Trees grow tall, ", xref("fig-a"), "."), fig({}, "The orchard layout.")], tail: supp(NOTE, p("Soil was sampled three times.")) })));
});

test("the Supplementary Information's own Word file: known for what it is, its contents list and printed numbers no change, a data file's legend the data file's", () => {
  const strong = (x) => t(x, M.strong.create());
  const sent = S(fig({ id: "sfig-z" }, "A supplementary picture."), data("Raw counts."));
  const file = D({ title: "Supplementary Information for Leaf area", abstract: null, body: [p(strong("This PDF file includes:")), p("Supplementary Fig. 1"), p("Captions for Supplementary Data 1"),
    h(2, "Supplementary Note 1: Extra methods"), p("Soil was sampled three times."), N.figure.create({ id: "fig-w", asset: "w.png" }, N.figcaption.create(null, [strong("Supplementary Figure 1 |"), t(" A supplementary picture.")])),
    p(strong("Supplementary Data 1 |"), " Raw counts per tree. (d.csv)")] });
  assert.equal(isSupplementCopy(sent, file), true);
  assert.equal(isSupplementCopy(sent, sent), false);
  assert.equal(isSupplementCopy(D(), D()), false);
  const res = combineOne(sent, sent, file, { ...by, word: true, part: "supplement" });
  assert.equal(show(after(res.doc, acceptAll)), show(D({ tail: supp(NOTE, p("Soil was sampled three times."), fig({ id: "sfig-z" }, "A supplementary picture."), data("Raw counts per tree.")) })));
  assert.equal(show(after(res.doc, rejectAll)), show(sent));
  assert.equal(fromOwnFile([p("Supplementary Note 1: kept")], [p("Supplementary Note 1: kept")])[0].textContent, "Supplementary Note 1: kept");
});

test("a co-author's prose copy: Document Info three ways, the settings and reference details they changed named, not taken", () => {
  const a = [{ given: "Ana", family: "Silva" }], more = [...a, { given: "Zed", family: "Oak" }];
  const ref = (over) => ({ id: "x", title: "A <i>paper</i>", volume: "3", ...over });
  const args = { base: { meta: { authors: a, keywords: ["k"] }, settings: { journal: "nature", mainCites: [] } }, ours: { meta: { authors: a, keywords: ["mine"] }, settings: { journal: "nature", mainCites: [] } },
    theirs: { meta: { authors: more, keywords: ["theirs"] }, settings: { journal: "cell", mainCites: ["q"] } } };
  const rest = restOfCopy(args);
  assert.deepEqual([rest.meta, rest.settings, rest.references], [{ authors: more }, {}, []]);
  const said = describeRest(rest, "Nora’s copy").join(" ");
  assert.match(said, /From Nora’s copy: the authors/);
  assert.match(said, /kept as this draft has it: the keywords/);
  assert.doesNotMatch(said, /journal/);   // (its settings are listed one by one, to use or not: sharedrest.js)
  // (the version it was made from not known: Document Info isn't taken, only named)
  const blind = restOfCopy({ ...args, base: { meta: {}, settings: args.ours.settings }, known: false });
  assert.deepEqual(blind.meta, {});
  assert.match(describeRest(blind, "Nora’s copy").join(" "), /not brought in: the authors and the keywords\./);
  const edited = editedReferences([ref()], [ref()], [ref({ volume: "4", abstract: "new" })]);
  assert.match(describeEdited(edited, "Nora"), /Nora changed the details of a reference, which stays as here: “A paper” \(volume\)/);
  assert.deepEqual(editedReferences([ref()], [ref({ volume: "4" })], [ref({ volume: "4" })]), []);
  assert.deepEqual(editedReferences([ref()], [ref({ volume: "4" })], [ref()]), []);
});

test("your comments they resolved or deleted, and author lines typed over in Word, are said", () => {
  const th = (text, resolved = false) => ({ thread: [{ author: "Malcolm", text }], resolved });
  const ours = { 1: th("One?"), 2: th("Two?"), 3: th("Three?", true) };
  assert.deepEqual(describeYours({ 1: th("One?", true), 3: th("Three?", true) }, ours, { 1: th("One?"), 2: th("Two?") }, "Nora"),
    ["Nora resolved a comment that is still open here: “One?”.", "Nora deleted a comment that is still open here: “Two?”."]);
  assert.deepEqual(describeYours({ 1: th("One?") }, ours, null, "Nora"), []);
  const on = D({ body: [p(t("Trees", M.comment.create({ id: "7" })), " grow.")] });
  const res = combineOne(D({ body: [p("Trees grow.")] }), D({ body: [p("Trees grow.")] }), on, { ...by, ours: { 1: th("One?") }, threads: { 7: th("One?", true) } });
  assert.equal(res.yours[1].resolved, true);
  const meta = { authors: [{ given: "Ana", family: "Silva" }], affiliations: [{ id: "a1", name: "Plants, Davis" }] };
  assert.equal(authorNews(meta, meta, "Nora"), "");
  assert.equal(authorNews({}, meta, "Nora"), "");
  assert.match(authorNews({ ...meta, affiliations: [{ id: "a1", name: "Trees, Davis" }] }, meta, "Nora"), /“Trees, Davis”.*“Plants, Davis”.*Document Info/);
});

test("Compare shows the Supplementary Information's changes in it, and a citation swapped for another", () => {
  const got = compareDocs(S(), D({ tail: supp(NOTE, p("Soil was sampled three times.")) }));
  got.doc.check();
  assert.equal(show(after(got.doc, rejectAll)), show(S()));
  const [a, b] = CASES["a citation swapped"];
  assert.equal(show(after(compareDocs(a, b).doc, acceptAll)), show(b));
  assert.equal(show(after(compareDocs(a, b).doc, rejectAll)), show(a));
});

test("3,000 made-up documents with a supplement: theirs alone, accepted is theirs and rejected as sent; with yours, rejected is yours, and every new word of theirs is in the text or in a note", () => {
  let seed = 23;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const WORDS = "trees leaves roots bark grow tall green wide spring orchard soil shade water light".split(" ");
  const LOOKS = [[], [], [], [M.em.create()], [M.strong.create()]];
  let made = 0;
  const word = () => ({ w: WORDS[rnd(WORDS.length)], m: rnd(4) ? [] : LOOKS[rnd(5)] });
  const fresh = (si) => ({ kind: ["p", "p", "p", "h", "fig", "eq", "tbl", "list", ...(si ? ["data"] : [])][rnd(si ? 9 : 8)], si, id: ++made, words: Array.from({ length: 4 + rnd(4) }, word), v: 1, cite: rnd(3) ? null : "a" });
  const line = (x) => [t(`B${x.id} `), ...x.words.flatMap((w) => [t(w.w, ...w.m), t(" ")]), ...(x.cite ? [cite(x.cite), t(" ")] : []), t("end.")];
  const block = (x) => {
    const pre = x.si ? "s" : "";
    return { p: () => p(...line(x)), h: () => N.heading.create({ level: x.v }, line(x)), fig: () => fig({ id: `${pre}fig-${x.id}`, asset: `${x.id}-${x.v}.png` }, ...line(x)),
      eq: () => eq(`x_{${x.id}} = ${x.v}`, `${pre}eq-${x.id}`), tbl: () => table([[`h${x.id}`, `v${x.v}`], ["1", "2"]], { id: `${pre}tbl-${x.id}`, caption: `T${x.id} ${x.words.map((w) => w.w).join(" ")}.` }),
      list: () => N.bullet_list.create(null, [N.list_item.create(null, p(...line(x))), N.list_item.create(null, p(`Last of ${x.id}.`))]), data: () => N.data_file.create({ id: `sdata-${x.id}`, asset: "d" }, N.figcaption.create(null, line(x))) }[x.kind]();
  };
  const make = (d) => D({ title: d.title, abstract: d.abstract, body: [...d.body.map(block), p("The end.")], tail: d.supp ? supp(p("Supplement."), ...d.supp.map(block)) : null });
  const edit = (d, tag) => {
    const out = JSON.parse(JSON.stringify(d), (k, v) => v);
    const looks = (xs) => xs && xs.forEach((x) => x.words.forEach((w) => { w.m = w.m.map((m) => schema.markFromJSON(m)); }));
    looks(out.body); looks(out.supp);
    let n = 0;
    for (let k = 1 + rnd(4); k > 0; k--) {
      const list = out.supp && rnd(2) ? out.supp : out.body, si = list === out.supp, what = rnd(9);
      const x = list[rnd(list.length)];
      if (what === 0) list.splice(rnd(list.length + 1), 0, fresh(si));
      else if (what === 1 && list.length > 1) list.splice(list.indexOf(x), 1);
      else if (what === 2) { if (x) x.v = x.v === 1 ? 2 : 1; }
      else if (what === 3) { if (x) x.cite = tag; }
      else if (what === 4) { if (x) x.words[rnd(x.words.length)].m = LOOKS[3 + rnd(2)]; }
      else if (what === 5 && !rnd(4)) out.supp = out.supp ? null : [fresh(true)];
      else if (what === 6 && !rnd(3)) out.title += ` ${tag}`;
      else if (what === 7 && !rnd(3)) out.abstract = out.abstract ? null : ["A summary."];
      else if (x) x.words.splice(rnd(x.words.length), rnd(2), { w: `${tag}${++n}`, m: [] });
    }
    return out;
  };
  for (let k = 0; k < 3000; k++) {
    const b = { title: "Leaves", abstract: rnd(3) ? ["A summary."] : null, body: Array.from({ length: 2 + rnd(3) }, () => fresh(false)), supp: rnd(4) ? Array.from({ length: 1 + rnd(3) }, () => fresh(true)) : null };
    const base = make(b), mine = make(edit(b, "mine")), theirs = make(edit(b, "nora"));
    const say = () => `${k}\nbase   ${base}\nmine   ${mine}\ntheirs ${theirs}`;
    const alone = combineOne(base, base, theirs, by);
    alone.doc.check();
    assert.equal(show(after(alone.doc, acceptAll)), show(theirs), say());
    assert.equal(show(after(alone.doc, rejectAll)), show(base), say());
    assert.equal(alone.clashes.length + alone.conflicts.length + alone.said.length, 0, say());
    assert.equal(show(combineOne(base, mine, base, by).doc), show(mine), say());
    const both = combineOne(base, mine, theirs, by);
    both.doc.check();
    const bare = (d) => { const st = EditorState.create({ doc: d, schema }); return show(st.tr.removeMark(0, d.content.size, M.comment).doc); };
    assert.equal(bare(after(both.doc, rejectAll)), bare(mine), say());
    const told = [...both.clashes, ...both.conflicts, ...both.leftOut].map((x) => x.text).join(" ") + both.said.join(" ") + both.gone.join(" ");
    const has = both.doc.textContent + told;
    for (const w of new Set(theirs.textContent.match(/nora\d+/g) || [])) assert.ok(has.includes(w), `${w} ${say()}`);
    // (a citation, a picture or an equation of theirs that isn't in the document: something is noted)
    const things = (d) => { const out = []; d.descendants((n) => { if (n.type === N.citation && n.attrs.keys[0] === "nora") out.push("nora"); if (n.attrs.asset) out.push(n.attrs.asset); if (n.attrs.tex) out.push(n.attrs.tex); return true; }); return out; };
    const [had, here] = [new Set(things(base)), new Set(things(both.doc))];
    for (const x of things(theirs)) if (!had.has(x) && !here.has(x)) assert.ok(told, `${x} ${say()}`);
    const second = combineOne(base, alone.doc, mine, { author: "Ben", me: "Malcolm", firstId: alone.next });
    assert.equal(bare(after(second.doc, rejectAll)), bare(base), say());
  }
});
