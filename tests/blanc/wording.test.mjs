import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

// Finding F2: a SHA-256 digest proves integrity, not who issued a receipt.
// Nothing Blanc ships or documents may call it a signature.
const ROOT = path.resolve(import.meta.dirname, "../..");
const BANNED = /\bsignatures?\b|\bsigned\b|signatureValid/i;
const SKIP_DIRS = new Set(["runtime", "node_modules", ".wrangler"]);
const TEXT = /\.(js|mjs|html|css|json|hocon|md)$/;

async function* files(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(full);
    else if (TEXT.test(entry.name)) yield full;
  }
}

test("nothing Blanc ships or documents calls the receipt digest a signature", async () => {
  const hits = [];
  const roots = ["sites", "shared"].map((d) => path.join(ROOT, d));
  const docs = [path.join(ROOT, "README.md")];
  for (const root of roots) for await (const f of files(root)) docs.push(f);
  for (const f of docs) {
    const lines = (await readFile(f, "utf8")).split("\n");
    lines.forEach((line, i) => {
      if (BANNED.test(line)) hits.push(`${path.relative(ROOT, f)}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(hits, []);
});

const EXPLAINER = "It does not prove who issued it";

test("the receipt card and README explain integrity versus authorship", async () => {
  const page = await readFile(path.join(ROOT, "sites/blanc/page.js"), "utf8");
  assert.ok(page.includes(EXPLAINER), "receipt card explains what the digest proves");
  assert.ok(page.includes("Integrity check failed"), "tamper result says integrity, not tampering only");
  const readme = await readFile(path.join(ROOT, "README.md"), "utf8");
  assert.ok(readme.includes(EXPLAINER));
  assert.ok(/ECDSA P-256/.test(readme), "README names the production upgrade path");
});
