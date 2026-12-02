// To-dos, as \todo in LaTeX: a margin comment ticked as To-do (the To-do box on its card, or Review ▸
// New To-do). The To-do List (todopane.js, beside the page) shows the open ones; ticking Done there,
// or Done on the card, closes one (it's resolved: Reopen opens it again). Warn, don't block: Check for
// Submission lists each open to-do as an error, and the Submission Package says how many are still
// open, with Show them, but can still be made. Kept in the thread (review.json): todo: true.

const quote = (t, n = 60) => `“${t.length > n ? `${t.slice(0, n - 1)}…` : t}”`;
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

export const isTodo = (t) => !!(t && t.todo);
// (a to-do with something written in it, not yet done)
export const isOpenTodo = (t) => !!(t && t.todo && !t.resolved && t.thread && t.thread.length);
export const isDoneTodo = (t) => !!(t && t.todo && t.resolved && t.thread && t.thread.length);

// Ticked or unticked as a to-do (the thread changed in place); whether it changed
export function setTodo(threads, id, on) {
  const t = threads[id];
  if (!t || !!t.todo === !!on) return false;
  if (on) t.todo = true;
  else delete t.todo;
  return true;
}

// The to-dos, open or done (which), in the order they come in the document: [{id, pos, words, text,
// author, date, detached}]. places: id -> {from, to, detached} (comments.js places); doc: for the
// words each is on
export function todoList(threads, places, doc, which = "open") {
  const pick = which === "done" ? isDoneTodo : isOpenTodo;
  const out = [];
  for (const [id, t] of Object.entries(threads || {})) {
    if (!pick(t)) continue;
    const p = places.get(id);
    let words = "";
    if (p && p.detached) words = p.detached.text || "";
    else if (p && doc) { try { words = doc.textBetween(p.from, p.to, " ", " "); } catch { words = ""; } }
    const first = t.thread[0] || {};
    out.push({ id, pos: p ? p.from : null, words: squash(words), text: squash(first.text) || (first.image ? "(a drawing)" : ""),
      author: first.author || "", date: first.date || "", detached: !!(p && p.detached) });
  }
  return out.sort((a, b) => (a.pos ?? Infinity) - (b.pos ?? Infinity));
}

// "3 to-dos still open"
export const openLine = (n) => `${n} to-do${n === 1 ? "" : "s"} still open`;

// For Check for Submission (check.js): each open to-do an error, with Go To and Done
export function todoIssues(todos) {
  return (todos || []).map((t) => ({
    severity: "error",
    text: `To-do still open: ${t.text ? quote(t.text) : "(nothing written)"}${t.words ? ` (on ${quote(t.words, 40)})` : ""}${t.author ? `, from ${t.author}` : ""}. Tick Done when it’s done.`,
    ...(typeof t.pos === "number" ? { pos: t.pos } : {}),
    fix: { key: "todoDone", label: "Done", id: t.id },
  }));
}
