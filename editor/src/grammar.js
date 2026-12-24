// Grammar and style (the Grammar & Spelling tab). As you write, Harper checks each paragraph in the
// editor itself (its WebAssembly in a worker: nothing leaves this Mac); Check Thoroughly asks
// LanguageTool, run on this Mac too (prose/languagetool.py), for its many more rules. Issues are
// underlined (grammar wavy blue, style dotted amber, spelling wavy red), listed in the Grammar pane,
// and fixed, ignored or their rule turned off from the right-click menu; Rules… turns any of
// either checker's rules on or off. Citations, cross-references and equations are read as stand-ins
// ("[1]", "Fig. 1", "x"), so the sentence around them still reads right.
//
// Each source's issues are kept by the paragraph's text (its offsets in that text), so an edit
// elsewhere doesn't lose them and an edited paragraph is checked again (Harper) or loses LanguageTool's
// issues until the next thorough check.
import { WorkerLinter, LocalLinter, createBinaryModuleFromUrl, Dialect } from "harper.js";
import { schema } from "./schema.js";
import { call, fileUrl } from "./rpc.js";
import { openDialog, message, esc, partToRead } from "./dialogs.js";
import { waits } from "./insession.js";
import { IS_MAC } from "./keys.js";
import { BoxSpelling } from "./boxspell.js";
import { grammarKey, DIALECTS, DEFAULTS, LT_CATEGORIES, LT_SPELLING_RULES, blockText, textblocks, harperCategory, ltCategory, ignoreKey,
  exchangeList, exchangeMatches, macIssues, knownWords, spellingSkip, prevWord, sciKey, SCI_PARTS } from "./grammarcore.js";

import { bySentences, ltAgrees } from "./sentences.js";
export { grammarKey, DIALECTS, grammarPlugin } from "./grammarcore.js";

const N = schema.nodes;
// An issue in plain data (Harper's objects freed): rule, kind, message, offsets, suggestions
function fromHarper(rule, lint) {
  const span = lint.span();
  const out = { source: "Harper", rule, kind: lint.lint_kind(), category: harperCategory(lint.lint_kind()), message: lint.message(),
    problem: lint.get_problem_text(), start: span.start, end: span.end,
    suggestions: lint.suggestions().map((s) => ({ text: s.get_replacement_text(), kind: ["replace", "remove", "insert"][s.kind()] || "replace" })).slice(0, 6) };
  try { lint.free(); } catch { /* (already freed) */ }
  return out;
}

// Each Harper rule's state (on or off) in its structured configuration, by name
export function flatRules(structured) {
  const out = {};
  const walk = (settings) => settings.forEach((x) => {
    if (x.Bool) out[x.Bool.name] = !!x.Bool.state;
    else if (x.Group) walk(x.Group.child.settings);
    else if (x.OneOfMany) x.OneOfMany.names.forEach((n) => { out[n] = n === x.OneOfMany.name; });
  });
  walk(structured.settings || []);
  return out;
}

// A suggestion's words on its button or menu item
export const suggestionLabel = (s) => (s.kind === "remove" || !s.text ? "Remove" : s.kind === "insert" ? `Add “${esc(s.text)}”` : esc(s.text));

export class Grammar {
  constructor(app) {
    this.app = app;
    this.harper = new Map();   // paragraph text -> Harper's issues in it
    this.lt = new Map();       // paragraph text -> LanguageTool's issues (from the last thorough check)
    this.mac = new Map();      // paragraph text -> the Mac's misspelled words in it (macspell.py)
    this.guesses = new Map();  // a misspelled word -> the Mac's suggestions for it, once asked for
    this.issues = [];          // the issues now, in document order
    this.seq = 0;
    this.ltCategories = new Map(LT_CATEGORIES);
    this.ltSeen = new Map();   // rule id -> its description, for Rules…
    this.sci = undefined;      // the scientific dictionary's status (prose/scidict.py), once asked
    this.sciKnown = new Map(); // sciKey(previous word, word) -> whether the scientific dictionary has it
    this.logged = new Set();   // (each kind of failure written to prose's log once)
  }

  // A checker that failed, in prose's log (the problem report takes it along), once each
  log(what, e) {
    const text = `grammar: ${what}: ${(e && (e.message || e)) || "failed"}`;
    console.warn(text);
    if (this.logged.has(text) || this.logged.size > 50) return;
    this.logged.add(text);
    call("log_error", text).catch(() => {});
  }

  prefs() {
    const saved = this.app.prefs.grammar || {};
    const p = { ...DEFAULTS, ...saved };
    // (no system spelling on Windows and Linux: Harper's spelling is Check Spelling there, with its
    // suggestions, rather than the Mac's)
    if (!IS_MAC) {
      const on = this.app.prefs.spelling !== false;
      p.harperOff = on ? p.harperOff.filter((r) => r !== "SpellCheck") : [...new Set([...p.harperOff, "SpellCheck"])];
    }
    // (saved before LanguageTool's spelling had a switch of its own: its whole typo category was off)
    if (saved.ltSpelling === undefined) p.ltOffCategories = p.ltOffCategories.filter((c) => c !== "TYPOS");
    // (saved before Harper's "split words" was off by default: off once, then as the person leaves it)
    if (!saved.splitWordsOff) p.harperOff = [...new Set([...p.harperOff, "SplitWords"])];
    p.splitWordsOff = true;
    return p;
  }

  async savePrefs(changes) {
    const g = { ...this.prefs(), ...changes };
    try { this.app.prefs = await call("prefs_set", { grammar: g }); } catch { this.app.prefs = { ...this.app.prefs, grammar: g }; }
  }

  ignored() { return new Set(this.app.settings.grammarIgnored || []); }

  // Spelling exchanges: yours (every document) and this document's own
  exchanges() { return exchangeList(this.prefs().exchanges || [], this.app.settings.exchanges || []); }

  // Harper, set up the first time it's wanted: in a worker, else in the page itself
  linter() {
    if (!this.lintP) {
      this.lintP = (async () => {
        const url = new URL(fileUrl("ui/harper/harper_wasm_slim_bg.wasm"), location.href).href;
        const binary = createBinaryModuleFromUrl(url, "slim");
        const dialect = Dialect[this.prefs().dialect] ?? Dialect.American;
        let l;
        try { l = new WorkerLinter({ binary, dialect }); await l.setup(); this.inWorker = true; } catch (e) {
          console.warn("Harper in a worker:", e && e.message);
          this.inWorker = false;
          l = new LocalLinter({ binary, dialect });
          await l.setup();
        }
        // (each rule's own default, before the person's choices: Rules… saves only differences from it)
        this.harperDefaults = flatRules(await l.getStructuredLintConfig());
        await this.applyRules(l);
        return l;
      })().catch((e) => { this.lintP = null; throw e; });
    }
    return this.lintP;
  }

  async applyRules(l) {
    const p = this.prefs();
    const cfg = await l.getDefaultLintConfig();   // (from Harper's defaults each time, so a rule turned back on is on)
    for (const r of p.harperOff) if (r in cfg) cfg[r] = false;
    for (const r of p.harperOn) if (r in cfg) cfg[r] = true;
    this.harperConfig = cfg;
    await l.setLintConfig(cfg);
    await l.setDialect(Dialect[p.dialect] ?? Dialect.American);
    if (p.words.length) await l.importWords(p.words);
    this.harper.clear();
  }

  async lintText(text) {
    const l = await this.linter();
    const org = await l.organizedLints(text, { language: "plaintext" });
    const out = [];
    for (const [rule, lints] of Object.entries(org)) for (const lint of lints) out.push(fromHarper(rule, lint));
    return bySentences(out, text, this.harperRuleOn("LongSentences"));
  }

  // Whether one of Harper's rules is on, as Harper was last set (its defaults and Rules…)
  harperRuleOn(name) {
    const p = this.prefs();
    if (this.harperConfig && name in this.harperConfig) return !!this.harperConfig[name];
    return p.harperOn.includes(name) || !p.harperOff.includes(name);
  }

  soon(delay = 500) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.run().catch((e) => this.log("checking", e)), delay);
  }

  // Every paragraph's issues now: Harper's (checked again where a paragraph changed) and LanguageTool's
  // (where a paragraph is as it was checked), less the ignored ones
  async run() {
    const seq = ++this.seq;
    const live = this.prefs().live;
    const doc = this.app.view.state.doc;
    const blocks = textblocks(doc).map((b) => ({ ...b, ...blockText(b.node, b.pos) }));
    // (each checker on its own: one that fails, Harper not loading or the Mac's not answering, leaves
    // the others' issues, and says why in prose's log)
    if (live) {
      try {
        for (const b of blocks) {
          if (!b.text.trim() || this.harper.has(b.text)) continue;
          this.harper.set(b.text, await this.lintText(b.text));
          if (seq !== this.seq) return;   // (asked again since)
        }
      } catch (e) { this.log("Harper", e); }
      if (this.harper.size > 4000) this.harper = new Map([...this.harper].slice(-2000));
    }
    // The Mac's spelling, for the paragraphs not checked yet (a few dozen at a time, after a pause in
    // typing: soon()); Windows and Linux have Harper's
    const spelling = this.macSpelling();
    if (spelling) {
      const todo = [...new Set(blocks.map((b) => b.text).filter((t) => t.trim() && !this.mac.has(t)))];
      for (let i = 0; i < todo.length; i += 40) {
        const part = todo.slice(i, i + 40);
        let got = null;
        try { got = await call("spelling_check", part, this.app.spellingLanguage()); } catch (e) { this.log("the Mac's spelling", e); }
        if (!Array.isArray(got)) break;
        part.forEach((t, k) => this.mac.set(t, macIssues(t, got[k])));
        if (seq !== this.seq) return;   // (asked again since)
      }
      if (this.mac.size > 4000) this.mac = new Map([...this.mac].slice(-2000));
    }
    if (seq !== this.seq || doc !== this.app.view.state.doc) { this.soon(150); return; }
    // The scientific dictionary's answer for the flagged words prose doesn't know yet: one call, each
    // word asked once
    await this.askDictionary(blocks, live, spelling);
    if (seq !== this.seq || doc !== this.app.view.state.doc) { this.soon(150); return; }
    const ignored = this.ignored();
    const known = this.knownWords();
    const issues = [];
    const exchanges = this.exchanges();
    // (each issue's number from what it is and the paragraph it's in, not its place in the list: an
    // issue found above doesn't renumber those below, so their paragraphs aren't drawn again)
    const taken = new Set();
    const idOf = (key) => {
      let h = 0;
      for (let k = 0; k < key.length; k++) h = (h * 31 + key.charCodeAt(k)) | 0;
      h = (h >>> 1) || 1;
      while (taken.has(h)) h = (h % 0x7ffffffe) + 1;
      taken.add(h);
      return h;
    };
    for (const b of blocks) {
      // (your spelling exchanges, whether or not Harper checks as you type)
      const mine = exchanges.length ? exchangeMatches(b.text, exchanges).map(({ start, end, entry }) => ({
        source: "Spelling exchange", rule: `exchange:${entry.from.toLowerCase()}`, ruleName: `${entry.from} → ${entry.to}`, kind: "Exchange",
        category: "spelling", exchange: true, message: `Your spelling: ${entry.to}`, problem: b.text.slice(start, end), start, end,
        suggestions: [{ text: entry.to, kind: "replace" }] })) : [];
      for (const list of [mine, live ? this.harper.get(b.text) : null, this.lt.get(b.text), spelling ? this.mac.get(b.text) : null]) {
        for (const i of list || []) {
          if (i.end <= i.start || i.end > b.text.length) continue;
          if (ignored.has(ignoreKey(i, b.text))) continue;
          // (a word prose knows, in capitals, with a digit, or in an address: no spelling checker's)
          if (i.category === "spelling" && !i.exchange && spellingSkip(b.text, i.start, i.end, known)) continue;
          // (one about a stand-in only: a citation's "[1]" isn't the writer's)
          if (b.stand.slice(i.start, i.end).every(Boolean)) continue;
          const from = b.starts[i.start], to = b.ends[i.end - 1];
          issues.push({ ...i, id: idOf(`${i.source}|${i.rule}|${i.start}|${i.end}|${b.text}`), from, to, text: b.text });
        }
      }
    }
    issues.sort((a, b) => a.from - b.from || a.to - b.to);
    this.issues = issues;
    this.app.rawDispatch(this.app.view.state.tr.setMeta(grammarKey, { issues }).setMeta("addToHistory", false));
    this.app.grammarPane?.render();
    this.app.updateStatus?.();
  }

  setDoc() {   // (another document: what was checked doesn't carry over to it)
    this.lt.clear();
    this.soon(50);
  }

  // The Mac's spelling: on a Mac, with Grammar & Spelling ▸ Check Spelling on
  macSpelling() { return IS_MAC && this.app.prefs.spelling !== false; }

  // The words no spelling checker flags: species and gene names, your abbreviations, words you've
  // added, and the scientific dictionary's (sci: false leaves those out)
  knownWords(sci = true) {
    let abbreviations = [];
    try { abbreviations = [...this.app.abbrevDefs().keys()]; } catch { /* (none yet) */ }
    return knownWords({ lists: this.app.italicLists?.() || null, abbreviations, words: this.prefs().words || [],
      sci: sci && this.sciActive() ? this.sciKnown : null });
  }

  // The scientific dictionary (prose/scidict.py): installed, or your own words gathered, and a part on
  sciActive() { return !!this.sci && (this.sci.installed || !!this.sci.mine) && (this.prefs().sciParts || []).length > 0; }

  async loadSci() {
    try { this.sci = await call("scidict_status"); } catch (e) { this.sci = null; this.log("the scientific dictionary", e); }
    return this.sci;
  }

  // The words flagged as misspelled that prose doesn't know: asked of the scientific dictionary once each
  async askDictionary(blocks, live, spelling) {
    if (this.sci === undefined) await this.loadSci();
    if (!this.sciActive()) return;
    const known = this.knownWords(false), want = new Map();
    for (const b of blocks) {
      for (const list of [live ? this.harper.get(b.text) : null, this.lt.get(b.text), spelling ? this.mac.get(b.text) : null]) {
        for (const i of list || []) {
          if (i.category !== "spelling" || i.exchange || i.end <= i.start || i.end > b.text.length) continue;
          if (spellingSkip(b.text, i.start, i.end, known)) continue;
          const word = b.text.slice(i.start, i.end).replace(/['’]s$/, ""), prev = prevWord(b.text, i.start), k = sciKey(prev, word);
          if (!this.sciKnown.has(k)) want.set(k, [word, prev]);
        }
      }
    }
    if (!want.size) return;
    const keys = [...want.keys()].slice(0, 1000);
    let got;
    try { got = await call("scidict_known", keys.map((k) => want.get(k)), this.prefs().sciParts); } catch (e) { this.log("the scientific dictionary", e); return; }
    keys.forEach((k, n) => this.sciKnown.set(k, !!(Array.isArray(got) && got[n])));
    if (this.sciKnown.size > 20000) this.sciKnown = new Map([...this.sciKnown].slice(-10000));
  }

  // One word's spelling (the right-click menu, the pane's suggestions): the Mac's, in the document's
  // English, with the scientific dictionary's nearest words (api.py's spelling)
  async spellingOf(word, prev = "") {
    try {
      return await call("spelling", word, this.app.spellingLanguage(), this.sciActive() ? this.prefs().sciParts : null, prev || "");
    } catch (e) { this.log("the right-click spelling", e); return { misspelled: false, guesses: [] }; }
  }

  // One word's spelling by Harper, the spelling checker on Windows and Linux (a text box's right-click
  // menu, whose underlines are Harper's there: boxIssues): {misspelled, guesses}, or null when Harper is off
  async harperSpellingOf(word) {
    if (IS_MAC || !this.prefs().live || this.prefs().harperOff.includes("SpellCheck")) return null;
    try {
      const hit = (await this.lintText(word)).find((i) => i.category === "spelling" && i.start === 0 && i.end === word.length);
      return { misspelled: !!hit, guesses: hit ? hit.suggestions.filter((g) => g.kind === "replace" && g.text).map((g) => g.text) : [] };
    } catch (e) { this.log("Harper's spelling", e); return null; }
  }

  // A plain text box's misspelled words (a comment's reply box, alt text, the statements, the decision
  // letter: boxspell.js), by the same checker as the text: the Mac's dictionary (Harper's spelling on
  // Windows and Linux), less the words prose knows and those you ignored. -> [{start, end}]
  async boxIssues(text) {
    if (!text.trim()) return [];
    let found = [];
    if (this.macSpelling()) {
      if (!this.mac.has(text)) {
        const got = await call("spelling_check", [text], this.app.spellingLanguage());
        if (!Array.isArray(got)) return [];
        this.mac.set(text, macIssues(text, got[0]));
      }
      found = this.mac.get(text) || [];
      await this.askDictionary([{ text }], false, true);
    } else if (!IS_MAC && this.prefs().live && !this.prefs().harperOff.includes("SpellCheck")) {
      found = (await this.lintText(text)).filter((i) => i.category === "spelling");
    }
    const known = this.knownWords(), ignored = this.ignored();
    return found.filter((i) => i.end > i.start && i.end <= text.length && !ignored.has(ignoreKey(i, text)) && !spellingSkip(text, i.start, i.end, known))
      .map((i) => ({ start: i.start, end: i.end }));
  }

  // Spelling in a plain text box, as in the text (boxspell.js). Once per box
  box(ta) {
    if (!ta || ta.__spelling) return ta && ta.__spelling;
    this.boxes ||= new Set();
    for (const b of this.boxes) if (!b.ta.isConnected) this.boxes.delete(b);
    const b = new BoxSpelling(ta, { check: (text) => this.boxIssues(text), on: () => this.app.prefs.spelling !== false });
    this.boxes.add(b);
    return b;
  }

  // The boxes checked again (a word learned or added to the Dictionary)
  boxesAgain() {
    for (const b of this.boxes || []) if (b.ta.isConnected) b.soon(0); else this.boxes.delete(b);
  }

  // An issue's suggestions: a Mac spelling issue's are the Mac's guesses, once asked for (guess())
  suggestionsOf(issue) { return issue.mac ? (this.guesses.get(issue.problem) || []) : issue.suggestions; }

  // The Mac's guesses for misspelled words not asked about yet; the pane drawn again with them
  async guess(words) {
    const todo = [...new Set(words)].filter((w) => !this.guesses.has(w)).slice(0, 40);
    if (!todo.length) return;
    for (const w of todo) this.guesses.set(w, []);   // (asked: not again while the answer comes)
    for (const w of todo) {
      const sp = await this.spellingOf(w);
      this.guesses.set(w, ((sp && sp.guesses) || []).slice(0, 3).map((g) => ({ text: g, kind: "replace" })));
    }
    this.app.grammarPane?.render();
  }

  // Learn Spelling: the word into your Mac's dictionary (every app's), and the text checked again
  async learnSpelling(word) {
    try { await call("learn_spelling", word); } catch { /* (the Mac's own: nothing more to do) */ }
    this.learned(word);
    this.app.flash(`“${word}” is in your Mac's dictionary now, for every app`, 5000);
  }

  learned(word) {
    for (const [text, list] of this.mac) if (list.some((i) => i.problem === word)) this.mac.delete(text);
    this.run();
    this.boxesAgain();
  }

  issue(id) {
    return grammarKey.getState(this.app.view.state).issues.find((i) => i.id === Number(id)) || null;
  }

  // The issue under a position (the right-click menu)
  at(pos) {
    return grammarKey.getState(this.app.view.state).issues.find((i) => pos >= i.from && pos <= i.to) || null;
  }

  // A suggestion taken: its words in place of the issue's (as typed, so Track Changes records it)
  fix(issue, suggestion) {
    const v = this.app.view;
    const now = this.issue(issue.id) || issue;
    const tr = suggestion.kind === "insert" ? v.state.tr.insertText(suggestion.text, now.to)
      : suggestion.kind === "remove" || !suggestion.text ? v.state.tr.delete(now.from, now.to) : v.state.tr.insertText(suggestion.text, now.from, now.to);
    v.dispatch(tr.setMeta("onlyIfThere", true).scrollIntoView());
    v.focus();
  }

  // Fix All: every issue of the rule (a spelling exchange's every occurrence) fixed at once
  fixAll(issue) {
    const v = this.app.view;
    const all = grammarKey.getState(v.state).issues.filter((i) => i.rule === issue.rule && i.source === issue.source).sort((a, b) => b.from - a.from);
    if (!all.length) return 0;
    const tr = v.state.tr;
    for (const i of all) {
      const s = i.suggestions[0];
      if (!s) continue;
      if (s.kind === "insert") tr.insertText(s.text, i.to);
      else if (s.kind === "remove" || !s.text) tr.delete(i.from, i.to);
      else tr.insertText(s.text, i.from, i.to);
    }
    v.dispatch(tr.setMeta("onlyIfThere", true).scrollIntoView());
    v.focus();
    this.app.flash(`Replaced ${all.length}: ${issue.ruleName || issue.rule} (⌘Z puts them back)`, 6000);
    return all.length;
  }

  count(issue) { return grammarKey.getState(this.app.view.state).issues.filter((i) => i.rule === issue.rule && i.source === issue.source).length; }

  // Grammar & Spelling ▸ Spelling Exchanges…: yours, for every document, and this document's own; one
  // to add from a selection (right-click ▸ Add Spelling Exchange…)
  async exchangesDialog(add = "") {
    const p = this.prefs();
    const mine = [...(p.exchanges || [])], own = [...(this.app.settings.exchanges || [])];
    if (add) mine.push({ from: add, to: add });
    const row = (e, k) => `<div class="ex-row"><input class="ex-from" value="${esc(e.from)}" placeholder="SFL1" data-k="${k}">
      <span>→</span><input class="ex-to" value="${esc(e.to)}" placeholder="SFL-1"><button class="ex-del" title="Remove" aria-label="Remove">×</button></div>`;
    const body = document.createElement("div");
    body.className = "exchanges-dialog";
    body.innerHTML = `<p class="note">Typing a word on the left gives the one on the right when you finish it (Backspace straight after puts back what you typed); where the left one is already in the text, it's underlined, with Fix and Fix All. Whole words, any case.</p>
      <h3>Mine: every document</h3><div class="ex-list" data-list="mine">${mine.map(row).join("")}</div><button class="ex-add" data-list="mine">Add</button>
      <h3>This document's own</h3><div class="ex-list" data-list="own">${own.map(row).join("")}</div><button class="ex-add" data-list="own">Add</button>`;
    body.addEventListener("click", (e) => {
      if (e.target.classList.contains("ex-del")) e.target.closest(".ex-row").remove();
      if (e.target.classList.contains("ex-add")) {
        const list = body.querySelector(`.ex-list[data-list="${e.target.dataset.list}"]`);
        list.insertAdjacentHTML("beforeend", row({ from: "", to: "" }, 0));
        list.lastElementChild.querySelector(".ex-from").focus();
      }
    });
    const reads = waits(this.app, "settings");   // (writing together: this document's own are whoever started's to change)
    partToRead(body, '.ex-list[data-list="own"] :is(input, button), .ex-add[data-list="own"]', reads);
    const read = (name) => [...body.querySelectorAll(`.ex-list[data-list="${name}"] .ex-row`)]
      .map((r) => ({ from: r.querySelector(".ex-from").value.trim(), to: r.querySelector(".ex-to").value.trim() })).filter((e) => e.from && e.to && e.from !== e.to);
    const choice = await openDialog({ title: "Spelling Exchanges", body, width: 560,
      onOpen: () => { if (add) { const last = body.querySelector('.ex-list[data-list="mine"]').lastElementChild; last?.querySelector(".ex-to").select(); } },
      buttons: [{ label: "Cancel", value: null }, { label: "Save", value: "save" }, { label: "Save and Replace All", value: "all", primary: true }] });
    if (!choice) return;
    await this.savePrefs({ exchanges: read("mine") });
    if (!reads) { this.app.settings.exchanges = read("own"); this.app.markDirty(); }
    await this.run();
    if (choice === "all") {
      const v = this.app.view;
      const all = grammarKey.getState(v.state).issues.filter((i) => i.exchange).sort((a, b) => b.from - a.from);
      if (all.length) {
        const tr = v.state.tr;
        for (const i of all) tr.insertText(i.suggestions[0].text, i.from, i.to);
        v.dispatch(tr.setMeta("onlyIfThere", true));
      }
      this.app.flash(all.length ? `Replaced ${all.length} in this document (⌘Z puts them back)` : "Nothing in this document to replace", 6000);
    }
  }

  async ignore(issue) {
    const list = [...this.ignored(), ignoreKey(issue, issue.text)];
    this.app.settings.grammarIgnored = list;
    this.app.markDirty();
    await this.run();
  }

  async ruleOff(issue) {
    const p = this.prefs();
    if (issue.source === "Harper") {
      await this.savePrefs({ harperOff: [...new Set([...p.harperOff, issue.rule])], harperOn: p.harperOn.filter((r) => r !== issue.rule) });
      const l = await this.linter();
      await this.applyRules(l);
    } else {
      await this.savePrefs({ ltOffRules: [...new Set([...p.ltOffRules, issue.rule])] });
      for (const [text, list] of this.lt) this.lt.set(text, list.filter((i) => i.rule !== issue.rule));
    }
    await this.run();
    this.app.flash(`Turned off: ${issue.ruleName || issue.rule} (Grammar & Spelling ▸ Rules… turns it back on)`, 7000);
  }

  async addWord(word) {
    const p = this.prefs();
    await this.savePrefs({ words: [...new Set([...p.words, word])] });
    const l = await this.linter();
    await l.importWords([word]);
    this.harper.clear();
    await this.run();
    this.boxesAgain();
  }

  async setLive(on) {
    await this.savePrefs({ live: on });
    if (on) this.linter().catch(() => {});
    await this.run();
    this.app.refreshUI();
    this.app.flash(on ? "Checking grammar and style as you type (Harper, on this computer)" : "No checking as you type (Check Thoroughly still checks when you ask)", 6000);
  }

  async setDialect(name) {
    await this.savePrefs({ dialect: name });
    const l = await this.linter();
    await this.applyRules(l);
    this.lt.clear();
    this.mac.clear();   // (the Mac's spelling in the new dialect)
    this.guesses.clear();
    await this.run();
    this.app.applySpellingLanguage?.();
  }

  // Next or previous issue from the cursor (⌘; and ⇧⌘;), selected
  step(dir) {
    const v = this.app.view, issues = grammarKey.getState(v.state).issues;
    if (!issues.length) { this.app.flash("No grammar or style issues"); return; }
    const at = dir > 0 ? v.state.selection.to : v.state.selection.from;
    const i = dir > 0 ? (issues.find((x) => x.from >= at && !(x.from === v.state.selection.from && x.to === v.state.selection.to)) || issues[0])
      : ([...issues].reverse().find((x) => x.to <= at && !(x.from === v.state.selection.from && x.to === v.state.selection.to)) || issues[issues.length - 1]);
    this.app.selectRange(i.from, i.to);
    this.app.flash(i.message, 8000);
  }

  // Check Thoroughly: LanguageTool on this Mac (installed the first time, with the person's go-ahead)
  async thorough() {
    const app = this.app;
    let st;
    try { st = await call("grammar_lt_status"); } catch (e) { return message("Couldn't start the thorough check", e.message); }
    if (!st.installed) {
      if (!(await this.install(st))) return;
    }
    const p = this.prefs();
    const texts = [...new Set(textblocks(app.view.state.doc).map((b) => blockText(b.node, b.pos).text).filter((t) => t.trim()))];
    if (!texts.length) { app.flash("Nothing to check yet"); return; }
    const lang = (DIALECTS.find((d) => d[0] === p.dialect) || DIALECTS[0])[2];
    let job;
    const offRules = [...p.ltOffRules, ...(p.ltSpelling ? [] : LT_SPELLING_RULES)];
    try { job = await call("grammar_lt_check_start", texts, lang, offRules, p.ltOffCategories); } catch (e) { return message("Couldn't start the thorough check", e.message); }
    const res = await app.watchJob(job, "Thorough check");
    if (!res) return;
    for (const [i, matches] of res.results.entries()) {
      this.lt.set(texts[i], matches.map((m) => {
        if (m.category && !this.ltCategories.has(m.category)) this.ltCategories.set(m.category, m.categoryName || m.category);
        this.ltSeen.set(m.rule, m.description || m.rule);
        return { source: "LanguageTool", rule: m.rule, ruleName: m.description, kind: m.issueType, category: ltCategory(m.issueType, m.category, m.rule), ltCategory: m.category,
          message: m.message, problem: texts[i].slice(m.offset, m.offset + m.length), start: m.offset, end: m.offset + m.length,
          suggestions: (m.replacements || []).slice(0, 6).map((r) => ({ text: r, kind: r === "" ? "remove" : "replace" })) };
      }).filter((m) => ltAgrees(m.rule, texts[i], m.start, m.end)));
    }
    await this.run();
    const n = this.issues.filter((i) => i.source === "LanguageTool").length;
    app.grammarPane?.open();
    app.flash(`Thorough check: ${n} issue${n === 1 ? "" : "s"} found by LanguageTool${res.ngrams ? " (with n-gram data)" : ""}`, 8000);
  }

  // The first thorough check: LanguageTool and Java downloaded into prose's folder, then the n-gram
  // data offered
  async install(st) {
    const app = this.app;
    const ok = await openDialog({ title: "Check Thoroughly", width: 520,
      body: Object.assign(document.createElement("div"), { innerHTML: `<p>The thorough check uses <b>LanguageTool</b>, which runs on this computer: your text stays here.</p>
        <p>The first time, prose downloads it into its own folder: LanguageTool (${st.lt_mb} MB) and the Java it runs on (${st.java_mb} MB), about ${st.disk_mb} MB on disk. ${st.free_gb} GB is free.</p>
        <p class="note">While it's checking it uses about 1 GB of memory; prose stops it 10 minutes after the last check.</p>` }),
      buttons: [{ label: "Cancel", value: false }, { label: "Download", value: true, primary: true }] });
    if (!ok) return false;
    let job;
    try { job = await call("grammar_lt_install_start", false); } catch (e) { await message("Couldn't download LanguageTool", e.message); return false; }
    const done = await app.exportPanel("languagetool", job);
    if (!done) return false;
    // The n-gram data: offered once, as the person asked
    const again = await call("grammar_lt_status");
    if (!again.ngrams) await this.offerNgrams(again);
    return true;
  }

  async offerNgrams(st) {
    const app = this.app;
    const ok = await openDialog({ title: "LanguageTool's n-gram data", width: 520,
      body: Object.assign(document.createElement("div"), { innerHTML: `<p>LanguageTool can also use <b>n-gram data</b>: counts of how words go together, which help it catch confused words (their/there, affect/effect).</p>
        <p>It's a ${st.ngram_gb} GB download, and about ${st.ngram_disk_gb} GB on disk once unpacked. ${st.free_gb} GB is free.${st.free_gb < st.ngram_need_gb ? ` <b>That isn't enough: it needs ${st.ngram_need_gb} GB free while it unpacks.</b>` : ""}</p>
        <p class="note">It downloads in the background; checking works without it meanwhile. Grammar & Spelling ▸ LanguageTool… offers it again later.</p>` }),
      buttons: [{ label: "Not Now", value: false }, { label: "Download", value: true, primary: true }] });
    if (!ok || st.free_gb < st.ngram_need_gb) return false;
    let job;
    try { job = await call("grammar_lt_install_start", true); } catch (e) { await message("Couldn't download the n-gram data", e.message); return false; }
    app.watchJob(job, "N-gram data").then((r) => { if (r) app.flash("LanguageTool's n-gram data is ready: thorough checks use it from now on", 8000); });
    return true;
  }

  // Grammar & Spelling ▸ LanguageTool…: what's installed, the n-gram data, stopping it now
  async ltDialog() {
    let st;
    try { st = await call("grammar_lt_status"); } catch (e) { return message("LanguageTool", e.message); }
    const body = document.createElement("div");
    body.innerHTML = `<p>${st.installed ? `LanguageTool is installed (${st.installed_mb} MB, in prose's folder)` : "LanguageTool isn't installed yet: Check Thoroughly downloads it."}</p>
      <p>${st.running ? "It's running now; it stops 10 minutes after the last check." : "It isn't running (it starts for a thorough check)."}</p>
      <p>N-gram data: ${st.ngrams ? "installed." : "not installed."}</p>`;
    const buttons = [{ label: "Close", value: null, primary: true }];
    if (st.running) buttons.unshift({ label: "Stop It Now", value: "stop" });
    if (st.installed && !st.ngrams) buttons.unshift({ label: "Download N-gram Data…", value: "ngrams" });
    const choice = await openDialog({ title: "LanguageTool", body, width: 480, buttons });
    if (choice === "stop") { await call("grammar_lt_stop"); this.app.flash("LanguageTool stopped"); }
    if (choice === "ngrams") await this.offerNgrams(st);
  }

  // Grammar & Spelling ▸ Rules…: every rule of both checkers, on or off; Harper's in its groups
  async rulesDialog() {
    let l;
    try { l = await this.linter(); } catch (e) { return message("Couldn't load the grammar checker", e.message); }
    const [structured, desc] = await Promise.all([l.getStructuredLintConfig(), l.getLintDescriptions()]);
    const p = this.prefs();
    const now = flatRules(structured);
    const on = (name) => !!now[name];
    const human = (n) => n.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2");
    const plain = (md) => esc(String(md || "").replace(/[`*_]/g, ""));
    const rows = (settings) => settings.map((x) => {
      if (x.Bool) return `<label class="rule" data-name="${esc(x.Bool.name)}"><input type="checkbox" data-rule="${esc(x.Bool.name)}" ${on(x.Bool.name) ? "checked" : ""}><span><b>${esc(human(x.Bool.name))}</b> ${plain(desc[x.Bool.name])}</span></label>`;
      if (x.Group) return `<details class="rule-group"><summary><input type="checkbox" class="group-box"> <b>${esc(x.Group.label)}</b> <span class="note">${esc(x.Group.description)}</span></summary>${rows(x.Group.child.settings)}</details>`;
      if (x.OneOfMany) return x.OneOfMany.names.map((n) => `<label class="rule" data-name="${esc(n)}"><input type="checkbox" data-rule="${esc(n)}" ${on(n) ? "checked" : ""}><span><b>${esc(human(n))}</b> ${plain(desc[n])}</span></label>`).join("");
      return "";
    }).join("");
    const body = document.createElement("div");
    body.className = "rules-dialog";
    body.innerHTML = `<input type="search" class="rule-search" placeholder="Find a rule">
      <h3>As you type (Harper)</h3><div class="rule-list">${rows(structured.settings)}</div>
      <h3>Check Thoroughly (LanguageTool)</h3><p class="note">Every style rule is on (LanguageTool's “picky” level). Turn off a kind of issue here, or one rule from an issue's right-click menu.</p>
      <div class="lt-cats">${[...this.ltCategories].map(([id, name]) => `<label class="rule"><input type="checkbox" data-ltcat="${esc(id)}" ${p.ltOffCategories.includes(id) ? "" : "checked"}><span>${esc(name)}</span></label>`).join("")}
        <label class="rule"><input type="checkbox" data-ltspell ${p.ltSpelling ? "checked" : ""}><span>Spelling (the Mac checks spelling already)</span></label></div>
      ${p.ltOffRules.length ? `<p class="note">Rules you turned off (tick to turn back on):</p><div class="lt-rules">${p.ltOffRules.map((r) => `<label class="rule"><input type="checkbox" data-ltrule="${esc(r)}"><span>${esc(this.ltSeen.get(r) || r)}</span></label>`).join("")}</div>` : ""}`;
    // A group's box: all its rules on or off
    const sync = () => body.querySelectorAll("details.rule-group").forEach((g) => {
      const boxes = [...g.querySelectorAll("input[data-rule]")], n = boxes.filter((b) => b.checked).length;
      const box = g.querySelector(".group-box");
      box.checked = n === boxes.length;
      box.indeterminate = n > 0 && n < boxes.length;
    });
    sync();
    body.addEventListener("change", (e) => {
      if (e.target.classList.contains("group-box")) e.target.closest("details").querySelectorAll("input[data-rule]").forEach((b) => { b.checked = e.target.checked; });
      sync();
    });
    body.addEventListener("click", (e) => { if (e.target.classList.contains("group-box")) e.stopPropagation(); }, true);
    body.querySelector(".rule-search").addEventListener("input", (e) => {
      const q = e.target.value.trim().toLowerCase();
      body.querySelectorAll(".rule[data-name]").forEach((r) => { r.style.display = !q || r.textContent.toLowerCase().includes(q) ? "" : "none"; });
      body.querySelectorAll("details.rule-group").forEach((g) => { if (q) g.open = [...g.querySelectorAll(".rule[data-name]")].some((r) => r.style.display !== "none"); });
    });
    const ok = await openDialog({ title: "Grammar and Style Rules", body, width: 720,
      buttons: [{ label: "Cancel", value: false }, { label: "Save", value: true, primary: true }] });
    if (!ok) return;
    const harperOff = [], harperOn = [];
    body.querySelectorAll("input[data-rule]").forEach((b) => {
      const name = b.dataset.rule, byDefault = !!(this.harperDefaults || {})[name];
      if (!b.checked && byDefault) harperOff.push(name);
      else if (b.checked && !byDefault) harperOn.push(name);
    });
    const ltOffCategories = [...body.querySelectorAll("input[data-ltcat]")].filter((b) => !b.checked).map((b) => b.dataset.ltcat);
    const back = new Set([...body.querySelectorAll("input[data-ltrule]")].filter((b) => b.checked).map((b) => b.dataset.ltrule));
    const ltSpelling = !!body.querySelector("input[data-ltspell]").checked;
    await this.savePrefs({ harperOff: [...new Set(harperOff)], harperOn: [...new Set(harperOn)], ltOffCategories, ltSpelling, ltOffRules: p.ltOffRules.filter((r) => !back.has(r)) });
    await this.applyRules(l);
    for (const [text, list] of this.lt) this.lt.set(text, list.filter((i) => !ltOffCategories.includes(i.ltCategory)));
    await this.run();
    this.app.flash("Rules saved: the next thorough check uses LanguageTool's as set", 6000);
  }

  // Grammar & Spelling ▸ Dictionary…: the scientific dictionary (downloaded the first time, with your
  // go-ahead), its four parts on or off; and your own words the checkers take as written (one a line)
  async dictionaryDialog() {
    const p = this.prefs();
    const st = (await this.loadSci()) || { installed: false, parts: [], sources: [] };
    const on = new Set(p.sciParts || []);
    const count = (id) => ((st.parts || []).find((x) => x.id === id) || {}).words || 0;
    const body = document.createElement("div");
    body.className = "dictionary-dialog";
    const parts = SCI_PARTS.map(([id, name, note]) => `<label class="rule"><input type="checkbox" data-sci="${id}" ${on.has(id) ? "checked" : ""}>
      <span><b>${esc(name)}</b> <span class="note">${esc(note)}${count(id) ? ` (${count(id).toLocaleString("en-US")} words)` : id === 4 ? " (not gathered yet)" : ""}</span></span></label>`).join("");
    body.innerHTML = `<h3>Scientific dictionary</h3>${st.installed
      ? `<p class="note">Spelling leaves these words alone and offers them as corrections; Tab completion offers them as you type. Untick a part to leave it out.</p>
        <div class="sci-parts">${parts}</div>
        <p class="note">${st.mine ? `Your own words: gathered ${esc(st.mine.built)} from ${st.mine.documents} documents and ${st.mine.references} references.` : "Your own words aren't gathered yet."}
          Gather Again reads your recent documents and your reference library again.</p>
        <p class="note sci-sources">From ${(st.sources || []).map(esc).join("; ")}.</p>`
      : `<p>A <b>scientific dictionary</b> stops spelling flagging scientific words (aneuploidy, kinetochore, <i>Helianthus</i>, µmol), offers them as corrections, and gives Tab completion its words: life sciences and medicine, species and genes, chemistry and units, and the terms that recur in your own documents and library.</p>
        <p class="note">prose downloads it from its publishers (MeSH, the Gene Ontology, NCBI Taxonomy, ChEBI, SCOWL): about ${st.download_mb || 139} MB, checked and built into about ${st.disk_mb || 40} MB in prose's folder. ${st.free_gb ?? "?"} GB is free. Your own words are gathered on this computer, never sent anywhere.</p>`}
      <h3>Your words</h3>
      <p class="note">Words the checkers take as written: names, species, genes, terms. One a line. A word in lowercase counts in any case (at the start of a sentence too). ${IS_MAC ? "(Spelling's own Learn Spelling, on the right-click menu, is the Mac's.)" : "(The spelling check takes them as written too.)"}</p>
      <textarea class="dictionary" rows="10" style="width:100%;font:13px var(--ui)">${esc(p.words.join("\n"))}</textarea>`;
    const extra = st.installed ? { label: "Gather Again", value: "mine" } : { label: `Download (${st.download_mb || 139} MB)`, value: "download" };
    const choice = await openDialog({ title: "Dictionary", body, width: 560, buttons: [{ label: "Cancel", value: null }, extra, { label: "Save", value: "save", primary: true }] });
    if (!choice) return;
    const words = [...new Set(body.querySelector("textarea").value.split(/\n/).map((w) => w.trim()).filter(Boolean))];
    const sciParts = st.installed ? [...body.querySelectorAll("input[data-sci]")].filter((b) => b.checked).map((b) => Number(b.dataset.sci)) : (p.sciParts || DEFAULTS.sciParts);
    const partsChanged = JSON.stringify(sciParts) !== JSON.stringify(p.sciParts || []);
    await this.savePrefs({ words, sciParts });
    if (partsChanged) this.sciChanged();
    const l = await this.linter().catch((e) => { this.log("Harper", e); return null; });
    if (l) { await l.clearWords(); await this.applyRules(l); }
    await this.run();
    if (choice === "download") await this.installSci();
    if (choice === "mine") await this.gatherMine();
  }

  // The scientific dictionary or its parts changed: words asked about again, completion's words read again
  sciChanged(status) {
    if (status) this.sci = status;
    this.sciKnown.clear();
    this.guesses.clear();
    this.app.completion?.reload();
    this.soon(50);
  }

  // The scientific dictionary downloaded and built (prose/scidict.py), the status bar showing how far
  async installSci() {
    let job;
    try { job = await call("scidict_install_start"); } catch (e) { return message("Couldn't download the scientific dictionary", e.message); }
    const st = await this.app.watchJob(job, "Scientific dictionary");
    if (!st) return;
    this.sciChanged(st);
    const n = (st.parts || []).reduce((a, x) => a + (x.words || 0), 0);
    this.app.flash(`The scientific dictionary is ready: ${n.toLocaleString("en-US")} words (Grammar & Spelling ▸ Dictionary… turns its parts on and off)`, 8000);
  }

  // Your own words (part 4) gathered again from your recent documents and your library
  async gatherMine() {
    let job;
    try { job = await call("scidict_mine_start"); } catch (e) { return message("Couldn't gather your words", e.message); }
    const res = await this.app.watchJob(job, "Your words");
    if (!res) return;
    this.sciChanged(await this.loadSci());
    this.app.flash(`Your own words: ${res.words} from ${res.documents} documents and ${res.references} references`, 6000);
  }
}

// The Grammar pane: the issues in order, each with Go To, its suggestions, Ignore and Turn Off Rule;
// Check Thoroughly at the top
export class GrammarPane {
  constructor(app, el) { this.app = app; this.el = el; }
  get visible() { return document.body.classList.contains("show-grammar"); }
  toggle() { if (this.visible) this.close(); else this.open(); }
  open() {
    if (this.app.checkPane?.visible) this.app.checkPane.close();
    if (this.app.refPane?.visible) this.app.refPane.close();
    document.body.classList.add("show-grammar");
    this.render();
    this.app.layoutSoon?.();
    this.app.refreshUI();
  }
  close() {
    document.body.classList.remove("show-grammar");
    this.app.layoutSoon?.();
    this.app.refreshUI();
  }
  render() {
    if (!this.visible) return;
    const g = this.app.grammar, issues = g.issues;
    const counts = { grammar: 0, style: 0, spelling: 0 };
    for (const i of issues) counts[i.category]++;
    const live = g.prefs().live;
    this.el.innerHTML = `<header class="labapp-pane-head"><h2>Grammar</h2><button class="gp-close" title="Close" aria-label="Close">×</button></header>
      <div class="gp-top"><button class="gp-thorough primary">Check Thoroughly</button><span class="note">${live ? "Harper checks as you type" : "Checking as you type is off"}; Check Thoroughly adds LanguageTool's.</span></div>
      <p class="gp-summary">${issues.length ? `${counts.grammar} grammar · ${counts.style} style${counts.spelling ? ` · ${counts.spelling} spelling` : ""}` : "No issues found."}</p>
      <ol class="gp-list">${issues.slice(0, 400).map((i) => `<li class="gp-${i.category}" data-id="${i.id}">
        <div class="gp-msg">${esc(i.message)}</div>
        <div class="gp-ctx">“${esc(i.problem)}” <span class="gp-src">${esc(i.source)} · ${esc(i.ruleName || i.rule)}</span></div>
        <div class="gp-acts"><button data-act="go">Go To</button>${g.suggestionsOf(i).slice(0, 3).map((s, k) => `<button data-act="fix" data-k="${k}">${suggestionLabel(s)}</button>`).join("")}
          ${i.exchange ? `${g.count(i) > 1 ? `<button data-act="all">Fix All (${g.count(i)})</button>` : ""}<button data-act="ignore">Ignore</button><button data-act="edit">Edit Exchanges…</button>`
            : i.mac ? '<button data-act="ignore">Ignore</button><button data-act="learn">Learn Spelling</button>'
            : '<button data-act="ignore">Ignore</button><button data-act="off">Turn Off Rule</button>'}</div></li>`).join("")}</ol>`;
    this.el.querySelector(".gp-close").onclick = () => this.close();
    this.el.querySelector(".gp-thorough").onclick = () => g.thorough();
    this.el.querySelector(".gp-list").onclick = (e) => {
      const b = e.target.closest("button[data-act]");
      if (!b) return;
      const issue = g.issue(b.closest("li").dataset.id);
      if (!issue) return;
      if (b.dataset.act === "go") this.app.selectRange(issue.from, issue.to);
      else if (b.dataset.act === "fix") g.fix(issue, g.suggestionsOf(issue)[Number(b.dataset.k)]);
      else if (b.dataset.act === "learn") g.learnSpelling(issue.problem);
      else if (b.dataset.act === "ignore") g.ignore(issue);
      else if (b.dataset.act === "off") g.ruleOff(issue);
      else if (b.dataset.act === "all") g.fixAll(issue);
      else if (b.dataset.act === "edit") g.exchangesDialog();
    };
    // (the Mac's suggestions for the misspelled words shown: asked for now, the pane drawn again with them)
    const words = issues.slice(0, 400).filter((i) => i.mac && !g.guesses.has(i.problem)).map((i) => i.problem);
    if (words.length) g.guess(words);
  }
}
