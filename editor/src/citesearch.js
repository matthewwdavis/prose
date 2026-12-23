// Searching references, as Insert Citation searches them (the same rules as citations.py's
// match_score, which searches Zotero, Paperpile and .bib files; this searches the document's own
// references): every word typed has to be in the entry somewhere, in any order, part of a word too
// ("polyp" finds polyploidy), without accents ("Muller" finds Müller, "Bradai" Bradaï), in an
// author's name (any author's, given names too), the title, the year, the journal, the DOI or the
// citation key. "et al.", "and", commas and the like don't get in the way ("Smith et al., 2020").
// The best matches come first: a surname or a whole word before a word's start before a part of one.

const FOLD = { "ß": "ss", "æ": "ae", "Æ": "ae", "œ": "oe", "Œ": "oe", "ø": "o", "Ø": "o", "ł": "l", "Ł": "l",
  "đ": "d", "Đ": "d", "ð": "d", "þ": "th", "ı": "i", "'": "", "’": "", "‘": "", "ʼ": "", "`": "", "´": "" };
const FOLD_RE = new RegExp(`[${Object.keys(FOLD).join("")}]`, "g");
const FILLER = new Set(["et", "al", "and", "eg", "see", "cf"]);
const DOI = /\b(10\.\d{4,9}\/\S+)/i;
// (each field's weight: a whole word, a word's start, a part of a word)
const WEIGHTS = { name: [12, 8, 2], given: [5, 4, 1], year: [10, 0, 0], title: [6, 4, 2], journal: [4, 3, 1],
  key: [5, 4, 2], doi: [6, 6, 3], other: [2, 1, 1] };

// DOIs: the one rule for "the same DOI", Python's (refprep.doi_key) ported exactly; both are checked
// against the same cases (tests/data/doi_cases.json). What it does, in order (refprep.bare_doi, then
// labapp's ids.bare_doi): what's written before it taken off ("https://doi.org/", "dx.", "www.",
// "doi:", "DOI ", "urn:doi:"), an address's %xx decoded, spaces and the punctuation after it taken off
// (a closing bracket only when it has no opening one); a DOI is what then starts "10." with a "/";
// compared with its ASCII letters in lower case only (labapp ids.ascii_lower: a character outside
// ASCII that looks like one, the Kelvin sign "K", is never folded into it).

// Python's whitespace (str.isspace and re's \s): JavaScript's \s and trim() differ (U+001C-U+001F
// and U+0085 are spaces to Python, U+FEFF isn't)
const WS = "\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const strip = (s) => s.replace(new RegExp(`^[${WS}]+|[${WS}]+$`, "g"), "");
const rstrip = (s) => s.replace(new RegExp(`[${WS}]+$`), "");
// Python's re.IGNORECASE on a word: "s" matches "ſ" too, "i" matches "İ" and "ı"
const ci = (word) => [...word].map((c) => `[${c}${c.toUpperCase()}${c === "s" ? "\u017f" : ""}${c === "i" ? "\u0130\u0131" : ""}]`).join("");
const DOI_LEAD = new RegExp(`^(?:(?:${ci("http")}${ci("s")}?://)?(?:${ci("www")}\\.|${ci("dx")}\\.)?${ci("doi")}\\.${ci("org")}/|${ci("urn")}:${ci("doi")}:|${ci("doi")}[${WS}]*[:=][${WS}]*|${ci("doi")}[${WS}]+(?=10\\.))`);
const DOI_URL = new RegExp(`^(?:${ci("http")}${ci("s")}?://)?(?:${ci("www")}\\.|${ci("dx")}\\.)?${ci("doi")}\\.${ci("org")}/`);
const LAB_LEAD = new RegExp(`^(?:${ci("http")}${ci("s")}?://(?:${ci("dx")}\\.)?${ci("doi")}\\.${ci("org")}/|${ci("doi")}:[${WS}]*)`);
const TRAIL = ".,;:)]}>'\"";
const count = (s, c) => s.split(c).length - 1;
// (a closing bracket the DOI opened is its own: "10.1002/abc(2019)", "10.5555/a<b>")
const PAIRS = { ")": "(", "]": "[", "}": "{", ">": "<" };

// Python's urllib.parse.unquote: each run of ASCII with %xx in it decoded as UTF-8, what isn't UTF-8
// replaced (U+FFFD), a "%" not followed by two hex digits kept
function unquote(s) {
  if (!s.includes("%")) return s;
  return s.replace(/[\x00-\x7f]+/g, (run) => {
    if (!run.includes("%")) return run;
    const parts = run.split("%");
    const bytes = [...parts[0]].map((c) => c.charCodeAt(0));
    for (const item of parts.slice(1)) {
      if (/^[0-9a-fA-F]{2}/.test(item)) bytes.push(parseInt(item.slice(0, 2), 16), ...[...item.slice(2)].map((c) => c.charCodeAt(0)));
      else bytes.push(37, ...[...item].map((c) => c.charCodeAt(0)));
    }
    return new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(bytes));
  });
}

// labapp ids._strip_doi
function stripDoi(doi) {
  let d = strip(unquote(strip(String(doi))).replace(LAB_LEAD, ""));
  while (d && TRAIL.includes(d[d.length - 1]) && !(d[d.length - 1] in PAIRS && count(d, PAIRS[d[d.length - 1]]) >= count(d, d[d.length - 1]))) d = d.slice(0, -1);
  return strip(d);
}

// refprep.bare_doi: the DOI as it prints (a value that isn't one comes back as it was, trimmed); %-codes
// read only in a doi.org address's path, a "%" in a DOI written bare kept as written
function doiText(doi) {
  const text = strip(String(doi));
  let d = strip(text.replace(DOI_LEAD, ""));
  if (d.includes("%") && DOI_URL.test(text)) d = unquote(d);
  while (d && (".,;".includes(d[d.length - 1]) || (d[d.length - 1] === ")" && count(d, "(") < count(d, ")")))) d = rstrip(d.slice(0, -1));
  if (!(d.startsWith("10.") && d.includes("/"))) return text;
  return stripDoi(d.replace(/%/g, "%25"));
}

// A DOI's letters compared in any case, its ASCII letters only (labapp ids.ascii_lower)
export function asciiLower(s) {
  return String(s ?? "").replace(/[A-Z]+/g, (c) => c.toLowerCase());
}

// refprep.doi_key: the DOI as compared, or "" for a value that isn't a DOI (or isn't text)
export function doiKey(doi) {
  if (typeof doi !== "string") return "";
  const bare = doiText(doi);
  return bare.startsWith("10.") && bare.includes("/") ? asciiLower(bare) : "";
}

// The same DOI (refprep.same_doi): never two values that aren't DOIs
export function sameDoi(a, b) {
  const k = doiKey(a);
  return !!k && k === doiKey(b);
}

// The DOI as it prints and links (refprep.bare_doi), or "" for a value that isn't a DOI
export function bareDoi(doi) {
  return doiKey(doi) ? doiText(doi) : "";
}

// Text as searching compares it: lower case, no accents, apostrophes out (D’Amico = DAmico)
export function fold(s) {
  return String(s ?? "").replace(FOLD_RE, (c) => FOLD[c]).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(FOLD_RE, (c) => FOLD[c]);
}

const words = (s) => fold(s).match(/[\p{L}\p{N}]+/gu) || [];

// A search's words (folded, the fillers left out) and a DOI in it; null for nothing to find
export function parseQuery(q) {
  q = String(q || "").trim();
  if (!q) return null;
  const m = DOI.exec(q);
  if (m) return { doi: doiKey(m[1]) || asciiLower(m[1]), words: [] };   // (a DOI as compared: doiKey)
  let ws = words(q).filter((w) => !FILLER.has(w));
  if (!ws.length) ws = words(q);
  return ws.length ? { doi: null, words: ws } : null;
}

const PREPARED = new WeakMap();   // (each entry's words, worked out once)

// An entry's words by field (CSL JSON)
function fieldsOf(item) {
  let got = PREPARED.get(item);
  if (got) return got;
  const names = [], given = [];
  for (const a of [...(item.author || []), ...(item.editor || [])]) {
    if (!a || typeof a !== "object") continue;
    const ws = words([a["non-dropping-particle"], a.family, a.literal].filter(Boolean).join(" "));
    names.push(...ws);
    if (ws.length > 1) names.push(ws.join(""));   // (Sánchez-Romero as one word too)
    given.push(...words(a.given || ""));
  }
  const parts = item.issued && item.issued["date-parts"];
  let year = parts && parts[0] && parts[0][0] ? String(parts[0][0]) : "";
  if (!year && item.issued) year = (String(item.issued.raw || item.issued.literal || "").match(/\d{4}/) || [""])[0];
  const kw = Array.isArray(item.keyword) ? item.keyword.join(" ") : item.keyword || "";
  got = [
    ["name", names], ["given", given], ["year", year ? [year] : []],
    ["title", words(`${item.title || ""} ${item["title-short"] || ""}`)],
    ["journal", words(["container-title", "container-title-short", "collection-title", "event-title"].map((k) => item[k] || "").join(" "))],
    ["key", [...words(item.id || ""), fold(item.id || "")]],
    ["doi", doiKey(item.DOI) ? [doiKey(item.DOI)] : []],
    ["other", words(`${kw} ${item.PMID || ""} ${item.publisher || ""}`)],
  ];
  PREPARED.set(item, got);
  return got;
}

// How well an entry (CSL JSON) matches a search (parseQuery's, or its text): 0 for not at all
export function matchScore(query, item) {
  if (typeof query === "string") query = parseQuery(query);
  if (!query || !item || typeof item !== "object") return 0;
  const fields = fieldsOf(item);
  if (query.doi) {
    const doi = (fields.find(([f]) => f === "doi")[1] || [])[0] || "";
    return doi && (doi === query.doi || doi.includes(query.doi)) ? 50 : 0;
  }
  let total = 0;
  for (const w of query.words) {
    let best = 0;
    for (const [field, ws] of fields) {
      const [whole, start, part] = WEIGHTS[field];
      for (const x of ws) {
        const got = x === w ? whole : x.startsWith(w) ? start : x.includes(w) ? part : 0;
        if (got > best) best = got;
      }
    }
    if (!best) return 0;
    total += best;
  }
  return total;
}

// The entries that match, the best first (in their own order where they match as well): [item]
export function searchEntries(q, items, limit = Infinity) {
  const query = parseQuery(q);
  if (!query) return items.slice(0, limit);
  return items.map((it, i) => [matchScore(query, it), i, it]).filter(([s]) => s > 0)
    .sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, limit).map(([, , it]) => it);
}

// The same paper: the same DOI, else the same title (folded) and year: a library's entry already
// among the document's references is shown once, as the document's
export function samePaper(a, b) {
  if (!a || !b) return false;
  if (a.DOI && b.DOI) return sameDoi(a.DOI, b.DOI);   // (a lookalike character is another DOI)
  const year = (x) => (x.issued && x.issued["date-parts"] && x.issued["date-parts"][0] ? String(x.issued["date-parts"][0][0]) : "");
  const t = (x) => words(x.title || "").join(" ");
  return !!t(a) && t(a) === t(b) && year(a) === year(b);
}
