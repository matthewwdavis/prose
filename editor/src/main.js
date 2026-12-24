// Entry point: start the editor, and run the self-test when asked (PROSE_SMOKE=1: the self-test's
// build, selftest-entry.js, puts it beside the editor; the editor's own build doesn't carry it).

import { MathfieldElement } from "mathlive";
import { App } from "./app.js";
import { call } from "./rpc.js";
import { installDialogDrag } from "./dragdialog.js";
import { installTypingMeter } from "./typingmeter.js";
import { sizeNotices } from "./sizenotice.js";

window.__proseErrors = [];
// (each kept in prose's log too, the first few of a session, which Help ▸ Report a Problem takes along)
const noteError = (text, where = "") => {
  window.__proseErrors.push(text);
  if (window.__proseErrors.length <= 30) call("log_error", where ? `${text} (${where})` : text).catch(() => {});
};
const settles = sizeNotices();
window.addEventListener("error", (e) => { if (!settles(String(e.message))) noteError(String(e.message), e.filename ? `${String(e.filename).split("/").pop()}:${e.lineno}` : ""); });
window.addEventListener("unhandledrejection", (e) => noteError(String((e.reason && e.reason.message) || e.reason)));
// (anything the page's security policy refuses: prose/ui/index.html; the self-test reports these)
document.addEventListener("securitypolicyviolation", (e) => noteError(`refused by the page's security policy (${e.violatedDirective}): ${e.blockedURI || e.sample || "inline"}`));

// MathLive's fonts sit beside the editor (prose/ui/mathlive); no keyboard sounds
MathfieldElement.fontsDirectory = "../mathlive/fonts";
MathfieldElement.soundsDirectory = null;

const app = new App();
window.PR = {
  app,
  menu: (action) => app.run(action),
  menuEdit: (action) => app.menuEdit(action),
};

installDialogDrag();   // (any dialog moves by its title: dragdialog.js)
app.start().then(async () => {
  // (how long typing really takes, noted in the log when it's slow: typingmeter.js)
  try { installTypingMeter(app, (line) => call("log_error", line).catch(() => {})); } catch (e) { console.warn("typing meter:", e.message); }
  if (new URLSearchParams(location.search).get("selftest")) {
    const st = window.__proseSelfTest;
    if (!st) {
      window.__selftest = { passed: 0, total: 1, failed: ["this build of the editor has no self-test in it (js/editor-selftest.js)"], errors: [] };
      document.body.dataset.selftest = "done";
      return;
    }
    window.PR.pasteSample = (which) => st.pasteSample(app, which);
    window.PR.mosaicFigure = () => st.placeMosaicFigure(app);
    window.PR.miniSample = () => st.miniSample(app);
    window.PR.scene = (which) => st.scene(app, which);
    window.__selftest = await st.runSelfTest(app);
    document.body.dataset.selftest = "done";
  }
}).catch((e) => {
  noteError(`start: ${e.message}`);
  document.body.insertAdjacentHTML("beforeend", `<div class="fatal">prose couldn't start: ${String(e.message)}</div>`);
  document.body.dataset.selftest = "done";
});
