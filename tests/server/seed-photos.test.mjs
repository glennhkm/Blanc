import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SEEDS = ["alderfield", "larkspur", "windbell"];

// Seed photos are optional (Glenn, 2026-12-08: photos are added through the live console). Any seed item
// that does name a photo must ship a small WebP and a credit line.
test("every seed item that names a photo has a small, credited WebP", async () => {
  let credits = null;
  for (const key of SEEDS) {
    const { SEED } = await import(`../../db/seed/${key}.mjs`);
    for (const item of SEED.items) {
      if (!item.photo) continue;
      credits ??= await readFile(path.join(ROOT, "CREDITS.md"), "utf8");
      const file = path.join(ROOT, "db/seed/photos", key, item.photo);
      const bytes = await readFile(file);
      assert.equal(bytes.subarray(0, 4).toString("latin1"), "RIFF", item.candidateId);
      assert.equal(bytes.subarray(8, 12).toString("latin1"), "WEBP", item.candidateId);
      assert.ok((await stat(file)).size <= 150 * 1024, `${item.candidateId} is at most 150 KB`);
      const line = credits.split("\n").find((l) => l.includes(item.candidateId));
      assert.ok(line, `${item.candidateId} is credited`);
      assert.match(line, /https:\/\/(unsplash\.com|www\.pexels\.com)\//, `${item.candidateId} source URL`);
      assert.match(line, /(Unsplash|Pexels) License/, `${item.candidateId} license`);
      assert.match(line, /\| [^|]*[A-Za-z][^|]* \|/, `${item.candidateId} photographer`);
    }
  }
});
