import test from "node:test";
import assert from "node:assert/strict";
import {
  AI_PREF_KEY,
  describeAiState,
  planProviderSwitch,
  readAiPreference,
  writeAiPreference,
} from "../../sites/blanc/js/ai-settings.js";

const memoryStorage = (init = {}) => {
  const data = new Map(Object.entries(init));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
  };
};

test("the preference defaults to the demo and survives a broken storage", () => {
  assert.equal(readAiPreference(memoryStorage()), "demo");
  assert.equal(readAiPreference(memoryStorage({ [AI_PREF_KEY]: "own" })), "own");
  assert.equal(readAiPreference(memoryStorage({ [AI_PREF_KEY]: "nonsense" })), "demo");
  const throwing = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(readAiPreference(throwing), "demo");
  assert.doesNotThrow(() => writeAiPreference(throwing, "own"));
  const s = memoryStorage();
  writeAiPreference(s, "own");
  assert.equal(readAiPreference(s), "own");
});

test("demo mode is ready without any key and names the model", () => {
  const view = describeAiState({ preference: "demo", publisherFunded: true, hasKey: false, demo: { available: true } });
  assert.equal(view.active, "demo");
  assert.equal(view.tab, "demo");
  assert.equal(view.aiReady, true);
  assert.deepEqual(view.pill, { label: "Demo AI", tone: "on" });
  assert.equal(view.demo.ready, true);
  assert.match(view.demo.model, /Claude Haiku 5\.5/);
  assert.match(view.demo.detail, /OpenRouter/);
});

test("demo mode says so plainly when the site has no demo key", () => {
  const view = describeAiState({ preference: "demo", publisherFunded: true, hasKey: false, demo: { available: false } });
  assert.equal(view.aiReady, false);
  assert.equal(view.demo.ready, false);
  assert.deepEqual(view.pill, { label: "AI off", tone: "off" });
  assert.match(view.demo.state, /not available/i);
});

test("own-provider mode stays off until the visitor connects a provider", () => {
  const view = describeAiState({ preference: "own", publisherFunded: true, hasKey: false, demo: { available: true } });
  assert.equal(view.active, "none");
  assert.equal(view.tab, "own");
  assert.equal(view.aiReady, false);
  assert.deepEqual(view.pill, { label: "Connect AI", tone: "off" });
  assert.equal(view.own.connected, false);
  assert.equal(view.own.resume, null);
});

test("offers to reuse a saved setup instead of asking for the key again", () => {
  const view = describeAiState({
    preference: "own",
    publisherFunded: true,
    hasKey: false,
    savedProfiles: [{ id: "p1", name: "OpenRouter" }],
  });
  assert.deepEqual(view.own.resume, { id: "p1", name: "OpenRouter" });
});

test("a connected key always wins and is described without the key", () => {
  const view = describeAiState({
    preference: "demo",
    publisherFunded: false,
    hasKey: true,
    profile: { name: "OpenRouter", model: "openai/gpt-oss-20b:free" },
  });
  assert.equal(view.active, "own");
  assert.equal(view.tab, "own");
  assert.equal(view.aiReady, true);
  assert.deepEqual(view.pill, { label: "Your AI", tone: "on" });
  assert.equal(view.own.connected, true);
  assert.equal(view.own.line, "OpenRouter · openai/gpt-oss-20b:free");
  const bare = describeAiState({ preference: "own", hasKey: true, profile: null });
  assert.equal(bare.own.line, "Your provider · this site's model");
});

test("switching providers says exactly what must change", () => {
  assert.deepEqual(planProviderSwitch({ target: "demo", hasKey: true }), { preference: "demo", action: "deactivate-key" });
  assert.deepEqual(planProviderSwitch({ target: "demo", hasKey: false }), { preference: "demo", action: "none" });
  assert.deepEqual(planProviderSwitch({ target: "own", hasKey: false }), { preference: "own", action: "none" });
  assert.deepEqual(planProviderSwitch({ target: "own", hasKey: true }), { preference: "own", action: "none" });
  assert.deepEqual(planProviderSwitch({ target: "bogus", hasKey: false }), { preference: "demo", action: "none" });
});

test("aiXrayLabel names who reads the conversation", async () => {
  const { aiXrayLabel } = await import("../../sites/blanc/js/ai-settings.js");
  const demo = describeAiState({ preference: "demo", publisherFunded: true, demo: { available: true } });
  assert.deepEqual(aiXrayLabel(demo, null), { provider: "demo", label: "Claude Haiku 5.5 (OpenRouter)" });
  const own = describeAiState({ preference: "own", hasKey: true, profile: { name: "OpenRouter", model: "x/y" } });
  assert.deepEqual(aiXrayLabel(own, { name: "OpenRouter", model: "x/y" }), { provider: "own", label: "OpenRouter" });
  assert.deepEqual(aiXrayLabel(own, null), { provider: "own", label: "your provider" });
  const none = describeAiState({ preference: "own" });
  assert.equal(aiXrayLabel(none, null), null);
  const off = describeAiState({ preference: "demo", publisherFunded: false });
  assert.equal(aiXrayLabel(off, null), null);
});
