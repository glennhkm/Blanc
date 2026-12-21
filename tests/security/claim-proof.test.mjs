// The published claim measurement must be what the current code really does, and must stay honest:
// every scripted bypass fails, every owner gets through, and lucky guesses are reported, not hidden.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { measureClaims, RESULTS_FILE } from "../../scripts/measure-claims.mjs";

const results = await measureClaims();

test("every seeded item in all three vaults is attacked and claimed", () => {
  assert.equal(results.venues, 3);
  assert.equal(results.items, 18);
  for (const attack of results.attacks) assert.ok(attack.tried > 0, attack.id);
});

test("no scripted bypass releases an item", () => {
  for (const attack of results.attacks) assert.equal(attack.released, 0, attack.id);
});

test("every real owner gets a receipt, and no receipt carries the owner's details", () => {
  for (const owner of results.owners) assert.equal(owner.succeeded, owner.tried, owner.id);
  assert.equal(results.privacy.receiptsWithPersonalDetails, 0);
});

test("no search reply carries a sealed answer or a staff note", () => {
  assert.ok(results.privacy.searchReplies >= 18);
  assert.equal(results.privacy.repliesWithPrivateDetails, 0);
});

test("lucky guesses are measured and published next to the bypasses", () => {
  assert.equal(results.guessing.tried, 18);
  assert.equal(results.guessing.released, 0, "three attempts from one address do not guess any sample item");
  // Attempts count per address, so many addresses still guess weak questions. Publish that, do not hide it.
  assert.ok(results.guessing.releasedToMany > 0);
});

test("the published results.json matches a fresh run", async () => {
  assert.deepEqual(JSON.parse(await readFile(RESULTS_FILE, "utf8")), results);
});

test("the page renders from results.json and names the limits", async () => {
  const dir = path.dirname(RESULTS_FILE);
  const html = await readFile(path.join(dir, "index.html"), "utf8");
  assert.match(html, /npm run measure:claims/);
  assert.match(html, /id="guess-count"/);
  assert.match(html, /id="guess-many"/);
  assert.match(await readFile(path.join(dir, "proof.js"), "utf8"), /fetch\("\.\/results\.json"/);
});
