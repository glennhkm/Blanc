import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { needsOwnKey, assistantStatus } from "../../shared/venue-kit/venue-mount.js";
import { createDemoLlm } from "../../shared/server/demo-llm.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const VENUES = {
  "alderfield-airport": "http://127.0.0.1:8081",
  "larkspur-air": "http://[::1]:8082",
  "windbell-grand": "http://127.0.0.1:8083",
};

test("each venue manifest names a same-origin funded router with a BYOK fallback", async () => {
  for (const [dir, origin] of Object.entries(VENUES)) {
    const manifest = JSON.parse(await readFile(path.join(ROOT, "sites", dir, "agent-manifest.json"), "utf8"));
    assert.deepEqual(manifest.llm_router, {
      base_url: `${origin}/api/demo/v1`,
      mock: false,
      publisher_funded: true,
      byok_router: "https://api.otari.ai/api/v1",
    }, dir);
  }
});

test("venue mount does not ask for a key when the top router is publisher-funded", () => {
  assert.equal(needsOwnKey({ publisherFunded: true, byokKey: "" }), false);
  assert.equal(needsOwnKey({ publisherFunded: false, byokKey: "" }), true);
  assert.equal(needsOwnKey({ publisherFunded: false, byokKey: "demo" }), true);
  assert.equal(needsOwnKey({ publisherFunded: false, byokKey: "sk-real" }), false);
  assert.equal(needsOwnKey({ publisherFunded: false, byokKey: "", mockLLM: true }), false);
  assert.equal(needsOwnKey({ publisherFunded: true, demoAvailable: false, byokKey: "" }), true);
});

test("funded route without a secret answers \"not set up\" and the venue still works", async () => {
  const demo = createDemoLlm({ apiKey: "" });
  const res = await demo.handle(new Request("http://127.0.0.1:8081/api/demo/v1/status"));
  const body = await res.json();
  assert.equal(body.available, false);
  const needsKey = needsOwnKey({ publisherFunded: true, demoAvailable: body.available, byokKey: "" });
  assert.deepEqual(assistantStatus({ needsKey, demo: body }), {
    source: "none",
    text: "Assistant ready. Add an AI key in settings below; the catalog and claims work without one.",
  });
});

test("the status says the built-in demo AI runs on the site owner's key, naming model and provider", async () => {
  const demo = createDemoLlm({ apiKey: "sk-test" });
  const body = await (await demo.handle(new Request("http://127.0.0.1:8081/api/demo/v1/status"))).json();
  assert.deepEqual(assistantStatus({ needsKey: false, demo: body }), {
    source: "demo",
    text: "Demo AI: Claude Haiku 5.5 on OpenRouter, paid for by this site's owner. Use is limited.",
  });
});

test("a visitor's own key wins, and the status says so", () => {
  assert.deepEqual(assistantStatus({ needsKey: false, byokKey: "sk-real", demo: { available: true } }), {
    source: "own",
    text: "Your AI provider is in use. Your key stays in this browser.",
  });
  assert.equal(assistantStatus({ needsKey: false, byokKey: "demo", demo: { available: true, model: "M", provider: "P" } }).source, "demo");
});

test("demo wording falls back to plain words when the status route names no model", () => {
  assert.equal(
    assistantStatus({ needsKey: false, demo: null }).text,
    "Demo AI, paid for by this site's owner. Use is limited."
  );
});

test("mock mode is named as such, never as the demo AI", () => {
  assert.deepEqual(assistantStatus({ needsKey: false, mockLLM: true }), { source: "mock", text: "Mock AI for local tests. Nothing is sent to a model." });
});

test("the assistant lives in the staff console as a desk assistant, not a key-only option", async () => {
  for (const dir of Object.keys(VENUES)) {
    const html = await readFile(path.join(ROOT, "sites", dir, "index.html"), "utf8");
    assert.doesNotMatch(html, /agent-app|your own key/, dir);
  }
  const app = await readFile(path.join(ROOT, "shared/venue-kit/console-app.js"), "utf8");
  assert.match(app, /desk assistant/);
});
