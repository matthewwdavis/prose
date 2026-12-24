// No name used in the editor's source that nothing gives it: an import forgotten is a mistake esbuild says nothing about,
// and it shows only when somebody comes to that line (Word Count did nothing for anyone, 24 December 2026).
// How it's found, with esbuild alone: every word of the source that isn't a browser's own is offered to the bundle as an
// export of one made-up file ("inject"), and esbuild takes from there just those that nothing else in reach defines.
import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const sources = (dir) => readdirSync(dir, { recursive: true }).filter((f) => /\.m?js$/.test(f)).map((f) => readFileSync(`${dir}/${f}`, "utf8"));
const RESERVED = new Set(("await break case catch class const continue debugger default delete do else enum export extends false finally for function if implements import in instanceof interface let new null package " +
  "private protected public return static super switch this throw true try typeof var void while with yield arguments eval undefined NaN Infinity async").split(" "));
const NODES = new Set(["process", "global", "Buffer", "setImmediate", "clearImmediate"]);   // (a window hasn't)
// What a window gives a page (what Node has too is taken from Node). Its short common words, "name", "status", "open"…,
// aren't here: written alone they're a local name forgotten, and window.open says what it means
const BROWSER = new Set(("window document self location navigator innerWidth innerHeight devicePixelRatio scrollX scrollY getSelection getComputedStyle matchMedia requestAnimationFrame " +
  "cancelAnimationFrame requestIdleCallback cancelIdleCallback addEventListener removeEventListener dispatchEvent postMessage alert confirm prompt scrollTo scrollBy " +
  "caches CSS Node NodeFilter Element HTMLElement HTMLInputElement HTMLTextAreaElement HTMLSelectElement HTMLButtonElement HTMLImageElement HTMLAnchorElement HTMLIFrameElement HTMLCanvasElement HTMLDialogElement SVGElement " +
  "Text Range Selection Document DocumentFragment DOMParser XMLSerializer MutationObserver ResizeObserver IntersectionObserver PerformanceObserver KeyboardEvent MouseEvent PointerEvent WheelEvent InputEvent FocusEvent " +
  "CompositionEvent ClipboardEvent DragEvent UIEvent TransitionEvent AnimationEvent DataTransfer DOMRect DOMPoint DOMMatrix Path2D Image Audio FileReader FileList XMLHttpRequest Worker SharedWorker customElements " +
  "ShadowRoot localStorage sessionStorage indexedDB visualViewport CSSStyleSheet ImageData OffscreenCanvas createImageBitmap FontFace ClipboardItem EventSource Notification ").split(" "));

async function undefinedIn(entry, texts) {
  const words = new Set(texts.join("\n").match(/[A-Za-z_$][\w$]*/g));
  const names = [...words].filter((w) => !RESERVED.has(w) && !BROWSER.has(w) && (!(w in globalThis) || NODES.has(w)) && !w.startsWith("__proto"));
  const mark = (w) => `nobody gives «${w}»`;
  const out = await build({
    ...entry, bundle: true, write: false, format: "esm", packages: "external", logLevel: "silent", loader: { ".json": "json" }, inject: ["offered:names"],
    plugins: [{ name: "offered", setup(b) {
      b.onResolve({ filter: /^offered:names$/ }, () => ({ path: "names", namespace: "offered", sideEffects: false }));
      b.onLoad({ filter: /.*/, namespace: "offered" }, () => ({ contents: names.map((w, i) => `const _${i} = ${JSON.stringify(mark(w))}; export { _${i} as ${w} };`).join("\n") }));
    } }],
  });
  return [...new Set([...out.outputFiles[0].text.matchAll(/nobody gives (?:«|\\xAB|\\u00AB)([\w$]+)/g)].map((m) => m[1]))].sort();
}

test("a forgotten import is found, wherever the word stands", async () => {
  const contents = 'import { known } from "x"; const own = 1; export function f(a) { const o = { spare: 1, own }; return known(a, o.spare) + forgotten(a) + (typeof halfway) + document.title.length; }';
  assert.deepEqual(await undefinedIn({ stdin: { contents, resolveDir: at(".") } }, [contents]), ["forgotten", "halfway"]);
});

test("every name in the editor, and in its self-test, is somebody's", async () => {
  const texts = [...sources(at("../src")), ...sources(at("../../prose/_labapp/web"))];
  // (the self-test's build has the whole editor in it)
  assert.deepEqual(await undefinedIn({ entryPoints: [at("../src/selftest-entry.js")] }, texts), []);
});
