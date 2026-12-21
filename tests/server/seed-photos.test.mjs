import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SEEDS = ["alderfield", "larkspur", "windbell"];

// Every sample item ships a picture drawn for this project (Glenn, 2026-12-21), so no stock license applies.
test("every seed item has a small, credited WebP with its editable source", async () => {
  const credits = await readFile(path.join(ROOT, "CREDITS.md"), "utf8");
  for (const key of SEEDS) {
    const { SEED } = await import(`../../db/seed/${key}.mjs`);
    for (const item of SEED.items) {
      const id = item.candidateId;
      assert.equal(item.photo, `${id}.webp`, `${id} names its picture`);
      const file = path.join(ROOT, "db/seed/photos", key, item.photo);
      const bytes = await readFile(file);
      assert.equal(bytes.subarray(0, 4).toString("latin1"), "RIFF", id);
      assert.equal(bytes.subarray(8, 12).toString("latin1"), "WEBP", id);
      assert.ok((await stat(file)).size <= 60 * 1024, `${id} is at most 60 KB`);
      assert.deepEqual([item.photoWidth, item.photoHeight], [1200, 900], id);
      assert.match(await readFile(path.join(ROOT, "db/seed/illustrations", key, `${id}.svg`), "utf8"), /^<svg /, `${id} source`);
      assert.ok(credits.includes(id), `${id} is credited`);
    }
  }
});

test("a sample picture carries no text that could give away a sealed answer", async () => {
  for (const key of SEEDS) {
    const { SEED } = await import(`../../db/seed/${key}.mjs`);
    for (const item of SEED.items) {
      const svg = await readFile(path.join(ROOT, "db/seed/illustrations", key, `${item.candidateId}.svg`), "utf8");
      assert.doesNotMatch(svg, /<(text|image|title|desc|script|foreignObject)\b/, item.candidateId);
    }
  }
});
