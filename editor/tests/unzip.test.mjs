// The tests read files out of a .docx or .prose with unzip.mjs (Node alone), never the unzip
// program: Windows has none (the CI's Windows runner failed with "spawnSync unzip ENOENT")
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipEntry } from "./unzip.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const PANDOC = process.env.PANDOC || (existsSync("/opt/anaconda3/envs/prose/bin/pandoc") ? "/opt/anaconda3/envs/prose/bin/pandoc" : "pandoc");

test("no test runs the unzip program", () => {
  const using = readdirSync(here).filter((f) => f.endsWith(".mjs"))
    .filter((f) => /execFileSync\(\s*["']unzip["']|spawnSync\(\s*["']unzip["']/.test(readFileSync(join(here, f), "utf8")));
  assert.deepEqual(using, []);
});

test("a Word file's document.xml read out of it", () => {
  const dir = mkdtempSync(join(tmpdir(), "prose-unzip-"));
  try {
    const docx = join(dir, "a.docx");
    execFileSync(PANDOC, ["-f", "markdown", "-o", docx], { input: "Birch and *alder* leaves.\n" });
    const xml = unzipEntry(docx, "word/document.xml").toString("utf8");
    assert.match(xml, /^<\?xml/);
    assert.match(xml, /Birch and/);
    assert.throws(() => unzipEntry(docx, "word/none.xml"), /no word\/none\.xml/);
    assert.throws(() => unzipEntry(join(here, "unzip.mjs"), "x"), /not a ZIP file/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
