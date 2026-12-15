// A defined term's use in the text (terms.js): an inline object that shows its definition's text,
// formatting and all, as last brought up to date. name: the term's name (\ecoli); runs: its text as
// [{text, marks: ["em", …]}]. Its text counts as text (word counts, Find, checks), as a linked
// value's number does. Kept apart from terms.js so schema.js can take it without a loop.

// The formatting a term's text can have
export const TERM_FORMATS = ["strong", "em", "underline", "strikeout", "smallcaps", "caps", "superscript", "subscript"];

export const runsText = (runs) => (Array.isArray(runs) ? runs.map((r) => (r && r.text) || "").join("") : "");

// A mark's DOM spec with the text (or the spec inside it) in its hole
function fill(spec, inner) {
  if (spec === 0) return inner;
  if (!Array.isArray(spec)) return inner;
  return spec.map((x, i) => (i === 0 ? x : fill(x, inner)));
}

function runSpec(run, schema) {
  let spec = run.text;
  const order = TERM_FORMATS.filter((m) => (run.marks || []).includes(m));
  for (const name of order.reverse()) {
    const type = schema.marks[name];
    if (!type) continue;
    spec = fill(type.spec.toDOM(type.create(), true), spec);
  }
  return spec;
}

function runsOf(dom) {
  try {
    const runs = JSON.parse(dom.getAttribute("data-runs") || "null");
    if (Array.isArray(runs)) return runs.filter((r) => r && typeof r.text === "string").map((r) => ({ text: r.text, marks: (r.marks || []).filter((m) => TERM_FORMATS.includes(m)) }));
  } catch { /* its text, below */ }
  return [{ text: dom.textContent || "", marks: [] }];
}

export const TERM_NODE = {
  group: "inline", inline: true, atom: true,
  attrs: { name: { default: "" }, runs: { default: [] } },
  leafText: (node) => runsText(node.attrs.runs),
  parseDOM: [{ tag: "span.term[data-name]", getAttrs: (dom) => ({ name: dom.getAttribute("data-name") || "", runs: runsOf(dom) }) }],
  toDOM: (node) => ["span", { class: "term", "data-name": node.attrs.name, "data-runs": JSON.stringify(node.attrs.runs || []),
    title: `\\${node.attrs.name}: a defined term (Insert ▸ Defined Terms)` },
  ...(node.attrs.runs || []).filter((r) => r && r.text).map((r) => runSpec(r, node.type.schema))],
};
