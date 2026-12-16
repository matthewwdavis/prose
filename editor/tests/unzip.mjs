// One file out of a ZIP (a .docx, a .prose), for the tests: Node alone, as `unzip -p` would give it,
// since Windows has no unzip program (the CI's Windows runner failed with "spawnSync unzip ENOENT")
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

export function unzipEntry(file, name) {
  const buf = readFileSync(file);
  // The end of the central directory: its signature, searched for from the end (a comment may follow)
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error(`${file}: not a ZIP file`);
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error(`${file}: a broken central directory`);
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28), extraLen = buf.readUInt16LE(at + 30), noteLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const entry = buf.toString("utf8", at + 46, at + 46 + nameLen);
    if (entry === name) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return inflateRawSync(data);
      throw new Error(`${file}: ${name} is packed in a way this reader doesn't know (${method})`);
    }
    at += 46 + nameLen + extraLen + noteLen;
  }
  throw new Error(`${file}: no ${name} in it`);
}
