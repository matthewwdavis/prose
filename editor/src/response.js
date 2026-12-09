// Response to Reviewers (Review ▸ Response to Reviewers…): a document answering a decision letter
// point by point. The letter, pasted, is split into its reviewers (Reviewer 1, Referee #2, the
// Editor) and their points (numbered, bulleted, or one per paragraph), under Major and Minor
// comments where the letter has them; the comments in the manuscript come in too, by whoever made
// them, each with the text it's on and where. Each point is quoted (in italics, labelled R1.1,
// R1.2, E.1...) with a "Response:" to write beneath it.

import { schema } from "./schema.js";

const N = schema.nodes, M = schema.marks;

const REVIEWER = /^\s*(?:(?:reviewer|referee)\s*(?:#|no\.?|number)?\s*(\d{1,2}|[a-z]\b|one|two|three|four|five)\b|((?:associate|academic|handling|senior|reviewing)?\s*editor(?:'s|s'|s)?)(?:\s+(?:comments?|remarks?|report))?\b|(editorial\s+(?:comments?|board|office)))[^\n]{0,80}$/i;
const GROUP = /^\s*((?:major|minor|specific|general|additional|other|detailed|technical|small|key)\s+(?:comments?|points?|issues?|concerns?|remarks?|suggestions?|revisions?))\s*:?\s*$/i;
const MARKER = /^\s*(?:\(?(\d{1,2}|[a-z]|[ivx]{1,4})[.)]|[•\-–*·]|(?:comment|point|q)\s*\d+\s*[:.)]?)\s+/i;
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5 };

// The reviewers' sections of a letter: [{name, short ("R1", "E"), groups: [{title, points: [text]}]}]
export function parseLetter(text) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  const sections = [];
  let section = null, group = null, point = null, blank = false;
  const newSection = (name, short) => {
    section = { name, short, groups: [] };
    sections.push(section);
    group = null;
    point = null;
  };
  const ensureGroup = () => {
    if (!section) newSection("Editor", "E");
    if (!group) { group = { title: null, points: [], numbered: false }; section.groups.push(group); }
  };
  let reviewers = 0;
  let closed = false;   // (after a signing off, until the next reviewer: the signature)
  const SIGNOFF = /^\s*(sincerely|yours (?:sincerely|truly|faithfully)|best (?:wishes|regards)|kind regards|warm regards|regards|with (?:best|kind) (?:wishes|regards))\b/i;
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) { blank = true; continue; }
    const r = line.length <= 100 ? REVIEWER.exec(line) : null;
    if (!r && (closed || SIGNOFF.test(line))) { closed = true; point = null; continue; }
    closed = false;
    if (r && !/[.!?]\s+\S/.test(line.replace(/\b(?:no|dr|vs|et al)\./gi, ""))) {   // (a heading, not a sentence that mentions the editor)
      if (r[1]) {
        const n = WORDS[r[1].toLowerCase()] || (/^\d+$/.test(r[1]) ? Number(r[1]) : r[1].toUpperCase());
        reviewers++;
        newSection(`Reviewer ${n}`, `R${n}`);
      } else newSection(/editorial/i.test(line) ? "Editorial comments" : "Editor", "E");
      blank = false;
      // (the first comment on the heading's line: "Reviewer 1: The manuscript is…")
      const rest = /:\s+(.+)$/.exec(line);
      if (rest && rest[1].split(/\s+/).length >= 4 && !/^\(?remarks|comments to/i.test(rest[1])) {
        ensureGroup();
        point = rest[1].trim();
        group.points.push(point);
      }
      continue;
    }
    const g = GROUP.exec(line);
    if (g) {
      ensureGroup();
      group = { title: g[1].replace(/^./, (c) => c.toUpperCase()), points: [], numbered: false };
      section.groups.push(group);
      point = null;
      blank = false;
      continue;
    }
    ensureGroup();
    if (MARKER.test(line)) {
      group.numbered = true;
      point = line.trim();
      group.points.push(point);
    } else if (point !== null && !(blank && !group.numbered)) {
      // (a wrapped line of the point; after a blank line, a numbered point's next paragraph too)
      group.points[group.points.length - 1] += (blank ? "\n" : " ") + line.trim();
      point = group.points[group.points.length - 1];
    } else {
      point = line.trim();
      group.points.push(point);
    }
    blank = false;
  }
  // (a letter's greeting and signing off aren't points; sections and groups with nothing in them go)
  const letterly = /^(dear\b|to whom\b|sincerely|yours\b|best\b|kind regards|regards|with (?:best|kind)|thank you for (?:submitting|your submission))/i;
  for (const s of sections) {
    for (const gr of s.groups) gr.points = gr.points.filter((pt) => !letterly.test(pt) && !(s.short === "E" && pt.split(/\s+/).length < 4));
    s.groups = s.groups.filter((gr) => gr.points.length);
  }
  return sections.filter((s) => s.groups.some((gr) => gr.points.length));
}

// The manuscript's comments as reviewers' points: [{name, short, groups: [{title: null, points}]}],
// each point {text, quote, where}, in the order they come in the text. A comment whose words were
// deleted (detached: id -> {pos, text}, anchors.js) comes in too, where its words were, its point
// quoting the deleted words ({deleted: true})
export function commentSections(threads, anchors, doc, whereOf, detached = new Map()) {
  const byAuthor = new Map();
  const items = [...[...anchors.entries()].map(([id, a]) => [id, a.from, { quote: doc.textBetween(a.from, a.to, " ", " ").trim() }]),
    ...[...detached.entries()].filter(([id]) => !anchors.has(id)).map(([id, d]) => [id, Math.min(d.pos, doc.content.size), { quote: String(d.text || "").trim(), deleted: true }])]
    .sort((a, b) => a[1] - b[1]);
  for (const [id, at, q] of items) {
    const t = threads[id];
    if (!t || !t.thread.length || t.resolved) continue;
    const author = t.thread[0].author || "Comments";
    const text = t.thread.map((m, k) => (k ? `${m.author || "Reply"}: ${m.text}` : m.text)).join("\n");
    if (!byAuthor.has(author)) byAuthor.set(author, []);
    byAuthor.get(author).push({ text, quote: q.quote, ...(q.deleted ? { deleted: true } : {}), where: whereOf(at) });
  }
  return [...byAuthor.entries()].map(([name, points], k) => ({ name: `Comments from ${name}`, short: `C${k + 1}`, groups: [{ title: null, points }] }));
}

// The response document
export function buildResponse({ manuscript, sections, date = new Date() }) {
  const p = (content) => N.paragraph.create(null, content);
  const t = (s, marks) => (s ? schema.text(s, marks) : null);
  const blocks = [];
  blocks.push(N.title.create(null, t("Response to Reviewers")));
  blocks.push(p([t("Manuscript: ", [M.strong.create()]), t(manuscript || "Untitled")].filter(Boolean)));
  blocks.push(p(t(date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }))));
  blocks.push(p(t("We thank the editor and the reviewers for their careful reading and helpful comments. Our responses follow each comment below; the reviewers' comments are in italics, and the changes in the manuscript are shown with Track Changes.")));
  for (const s of sections) {
    blocks.push(N.heading.create({ level: 1 }, t(s.name)));
    let k = 0;
    for (const g of s.groups) {
      if (g.title) blocks.push(N.heading.create({ level: 2 }, t(g.title)));
      for (const pt of g.points) {
        k++;
        const label = `${s.short}.${k}`;
        const item = typeof pt === "string" ? { text: pt } : pt;
        const quoteParas = [];
        const lines = String(item.text).split("\n").filter((x) => x.trim());
        lines.forEach((line, i) => {
          const parts = [];
          if (i === 0) parts.push(t(`${label} `, [M.strong.create()]));
          const quoted = item.quote && `“${item.quote.length > 160 ? `${item.quote.slice(0, 157)}…` : item.quote}”`;
          if (i === 0 && item.quote) parts.push(t(`${item.deleted ? `On words since deleted, ${quoted}` : `On ${quoted}`}${item.where ? ` (${item.where})` : ""}: `, [M.em.create()]));
          parts.push(t(line, [M.em.create()]));
          quoteParas.push(p(parts.filter(Boolean)));
        });
        blocks.push(N.blockquote.create(null, quoteParas.length ? quoteParas : [p(t(label, [M.strong.create()]))]));
        blocks.push(p(t("Response: ", [M.strong.create()])));
      }
    }
  }
  return N.doc.create(null, blocks);
}
