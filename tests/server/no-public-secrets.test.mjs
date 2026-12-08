// Seed secrets live in db/seed and only reach the venue's _worker.js/ bundle (Task 12).
// Nothing under sites/ (all of it is served as static files) may contain them.
import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { SEED as ALDERFIELD } from "../../db/seed/alderfield.mjs";
import { SEED as LARKSPUR } from "../../db/seed/larkspur.mjs";
import { SEED as WINDBELL } from "../../db/seed/windbell.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const VENUE_DIRS = ["sites/alderfield-airport", "sites/larkspur-air", "sites/windbell-grand"];

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (/\.(js|mjs|json|html|css|md|txt|hocon)$/.test(entry.name) || entry.name.startsWith("_")) yield full;
  }
}

test("no seed secret, staff note or seed claimant appears in any served file", async () => {
  const needles = [];
  for (const seed of [ALDERFIELD, LARKSPUR, WINDBELL]) {
    for (const item of seed.items) needles.push(item.internalDescription, item.staffNotes);
    for (const claim of seed.claims) needles.push(claim.claimantName, claim.claimantContact);
  }
  const leaks = [];
  for await (const file of walk(path.join(ROOT, "sites"))) {
    const text = await readFile(file, "utf8");
    for (const needle of needles) if (needle && text.includes(needle)) leaks.push(`${path.relative(ROOT, file)}: ${needle}`);
  }
  assert.deepEqual(leaks, []);
});

test("venue-config.js holds public desk facts only", async () => {
  for (const dir of VENUE_DIRS) {
    const text = await readFile(path.join(ROOT, dir, "venue-config.js"), "utf8");
    assert.ok(!text.includes("secretTokenGroups"), dir);
    assert.ok(!/\bitems\s*:/.test(text), dir);
  }
});
