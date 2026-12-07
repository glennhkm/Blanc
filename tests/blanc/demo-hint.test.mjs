import test from "node:test";
import assert from "node:assert/strict";
import { DEMO_SCENARIOS, demoHintFor } from "../../sites/blanc/js/blanc-config.js";

const byId = (id) => DEMO_SCENARIOS.find((s) => s.id === id);

test("the demo hint shows only on the scenario's target candidate", () => {
  const hero = byId("hero_backpack");
  const impostor = byId("impostor_lockout");
  assert.match(demoHintFor(hero, "windbell_grand", "WG-204"), /green turtle/);
  assert.match(demoHintFor(impostor, "alderfield_airport", "AF-102"), /MKP/);
  assert.equal(demoHintFor(impostor, "larkspur_air", "LA-301"), "");
  assert.equal(demoHintFor(impostor, "alderfield_airport", "AF-101"), "");
  assert.equal(demoHintFor(impostor, "windbell_grand", "AF-102"), "", "venue must match too");
});

test("no scenario, or a scenario without a target, gives no hint", () => {
  assert.equal(demoHintFor(null, "alderfield_airport", "AF-102"), "");
  assert.equal(demoHintFor(byId("unfound_suitcase"), "larkspur_air", "LA-301"), "");
});
