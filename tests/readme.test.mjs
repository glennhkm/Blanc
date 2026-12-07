import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

// The README is the judges' entry point (plan Tasks 5.5 and 7.5). Pin what it must hold.
const ROOT = path.resolve(import.meta.dirname, "..");
const readme = await readFile(path.join(ROOT, "README.md"), "utf8");
const origins = JSON.parse(await readFile(path.join(ROOT, "config/origins.json"), "utf8"));
const { DEMO_MODEL_LABEL } = await import("../sites/blanc/server/demo-llm.mjs");

test("README links every live production origin", () => {
  for (const url of Object.values(origins.profiles.production)) assert.ok(readme.includes(url), url);
});

test("README has the sections a judge needs", () => {
  for (const heading of [
    "## Try it in 60 seconds",
    "## Demo scenarios",
    "## Architecture",
    "## Privacy guarantees",
    "## Who pays for the AI",
    "## Run it locally",
    "## Limitations",
  ]) {
    assert.ok(readme.includes(heading), heading);
  }
});

test("README gives the scenario answers that the demo hints use", () => {
  assert.ok(readme.includes("green turtle"));
  assert.ok(readme.includes("MKP"));
});

test("README records the inference funding decision honestly (Task 5.5)", () => {
  assert.ok(readme.includes(DEMO_MODEL_LABEL), "names the pinned demo model");
  assert.ok(readme.includes("OPENROUTER_API_KEY"), "says where the key lives");
  assert.match(readme, /spending limit/i, "names the hard budget");
  assert.match(readme, /never (in|reaches) the browser/i, "the key never reaches the page");
});

test("README never shows a local origin as the place to try Blanc", () => {
  const tryIt = readme.split("## Try it in 60 seconds")[1].split("\n## ")[0];
  assert.ok(!/localhost|127\.0\.0\.1|\[::1\]/.test(tryIt));
});
