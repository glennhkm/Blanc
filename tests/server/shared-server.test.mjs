import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { TEXT } from "../../shared/server/demo-llm.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const VENUES = ["sites/alderfield-airport", "sites/larkspur-air", "sites/windbell-grand"];
const COPIES = [
  ["shared/server/demo-llm.mjs", "server/demo-llm.mjs"],
  ["shared/server/worker.js", "_worker.js"],
  ["shared/server/routes.json", "_routes.json"],
];

test("Blanc carries the shared demo route and worker", async () => {
  for (const [source, target] of COPIES) {
    const expected = await readFile(path.join(ROOT, source));
    const actual = await readFile(path.join(ROOT, "sites/blanc", target));
    assert.ok(actual.equals(expected), `sites/blanc/${target} differs from ${source}`);
  }
});

test("venues route /api/* and /media/* to a worker built into dist, and serve the same demo AI", async () => {
  const expected = await readFile(path.join(ROOT, "shared/server/venue-routes.json"));
  for (const site of VENUES) {
    assert.ok((await readFile(path.join(ROOT, site, "_routes.json"))).equals(expected), site);
    await assert.rejects(readFile(path.join(ROOT, site, "_worker.js")), `${site} must not ship a worker in source`);
  }
  const worker = await readFile(path.join(ROOT, "shared/server/venue-worker.js"), "utf8");
  assert.match(worker, /from "\.\/demo-llm\.mjs"/);
});

test("the origin refusal names no single site", () => {
  assert.equal(TEXT.origin, "The demo AI only answers this site's own page.");
  assert.doesNotMatch(TEXT.origin, /Blanc/);
});

test("worker serves only /api/*", async () => {
  const routes = JSON.parse(await readFile(path.join(ROOT, "shared/server/routes.json"), "utf8"));
  assert.deepEqual(routes, { version: 1, include: ["/api/*"], exclude: [] });
});

test("the shared worker comment names no single project", async () => {
  const worker = await readFile(path.join(ROOT, "shared/server/worker.js"), "utf8");
  assert.doesNotMatch(worker, /blanc-travel/);
  assert.match(worker, /\.\/server\/demo-llm\.mjs/);
});
