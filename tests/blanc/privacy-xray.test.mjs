import test from "node:test";
import assert from "node:assert/strict";
import { buildXrayModel, MAX_CONTACT_LOG } from "../../sites/blanc/js/privacy-xray.js";
import { BlancStore } from "../../sites/blanc/js/blanc-store.js";
import { DEMO_SCENARIOS } from "../../sites/blanc/js/blanc-config.js";

const contact = (i, extra = {}) => ({
  host: `127.0.0.1:${8000 + i}`,
  at: `2026-12-05T10:00:${String(i % 60).padStart(2, "0")}Z`,
  action: "search_lost_items",
  requestChars: 60 + i,
  ...extra,
});

test("vault section holds field names and booleans only — no raw value from any scenario leaks", () => {
  for (const scenario of DEMO_SCENARIOS) {
    const store = new BlancStore();
    store.loadScenario(scenario.id);
    const state = store.getState();
    const model = buildXrayModel(state, []);
    const json = JSON.stringify(model);
    for (const raw of Object.values(scenario.samplePrivateVault)) {
      assert.ok(!json.includes(raw), `${scenario.id} leaked "${raw}"`);
    }
    assert.equal(model.vault.policy, "deny-by-default");
    assert.equal(model.vault.heldCount, 5);
    assert.deepEqual(
      model.vault.fields.map((f) => [f.key, f.held]),
      [["fullName", true], ["email", true], ["phone", true], ["idNumber", true], ["secretDetails", true]]
    );
    for (const f of model.vault.fields) assert.equal(typeof f.label, "string");
  }
});

test("a hostile state carrying raw strings in vault fields is reduced to booleans", () => {
  const model = buildXrayModel(
    { privacyVault: { policy: "anything", fields: { fullName: "Rina Pratama", email: "", phone: 0 } } },
    []
  );
  assert.ok(!JSON.stringify(model).includes("Rina"));
  assert.equal(model.vault.policy, "deny-by-default");
  assert.equal(model.vault.fields.find((f) => f.key === "fullName").held, true);
  assert.equal(model.vault.fields.find((f) => f.key === "email").held, false);
  assert.equal(model.vault.heldCount, 1);
});

test("outbound section mirrors the outbound preview, with readable stripped labels", () => {
  const model = buildXrayModel(
    {
      outboundPreview: {
        outboundText: "Check lost gray backpack around 2026-12-02",
        charCount: 42,
        strippedTypes: ["email", "phone", "id_number", "weird"],
        sanitizedFields: { keywords: "should not be copied" },
      },
    },
    []
  );
  assert.deepEqual(model.outbound, {
    text: "Check lost gray backpack around 2026-12-02",
    charCount: 42,
    limit: 140,
    withinLimit: true,
    stripped: ["email removed", "phone removed", "ID number removed"],
  });
});

test("no outbound section before anything was prepared to leave", () => {
  assert.equal(buildXrayModel({}, []).outbound, null);
  assert.equal(buildXrayModel({ outboundPreview: { outboundText: "" } }, []).outbound, null);
});

test("contact log is whitelisted, newest first, and capped", () => {
  const log = [
    contact(1, { body: "Rina Pratama", headers: { cookie: "x" } }),
    contact(2, { action: "claim_lost_item", requestChars: "12" }),
    contact(3, { action: "drop_tables" }),
    { host: 42 },
    null,
  ];
  const model = buildXrayModel({}, log);
  assert.equal(model.contacts.length, 2);
  assert.deepEqual(model.contacts[0], {
    host: "127.0.0.1:8002",
    at: "2026-12-05T10:00:02Z",
    action: "claim_lost_item",
    requestChars: 0,
    personalDataSent: "none",
  });
  assert.deepEqual(Object.keys(model.contacts[1]).sort(), ["action", "at", "host", "personalDataSent", "requestChars"]);
  assert.ok(!JSON.stringify(model).includes("Rina"));

  const many = Array.from({ length: 70 }, (_, i) => contact(i));
  const capped = buildXrayModel({}, many).contacts;
  assert.equal(MAX_CONTACT_LOG, 50);
  assert.equal(capped.length, 50);
  assert.equal(capped[0].host, "127.0.0.1:8069", "newest first");
  assert.deepEqual(buildXrayModel({}, "nope").contacts, []);
});

test("receipts section reports integrity, never personal data", () => {
  const model = buildXrayModel(
    {
      receipts: [
        { claimCode: "BLC-WG-204-ABCD", venueName: "Windbell Grand Hotel", integrityValid: true, pickupDesk: "Lobby" },
        { claimCode: "BLC-AF-102-WXYZ", venueName: "Alderfield Airport", integrityValid: false },
        { claimCode: 7 },
      ],
    },
    []
  );
  assert.deepEqual(model.receipts, [
    { claimCode: "BLC-WG-204-ABCD", venueName: "Windbell Grand Hotel", integrity: "verified" },
    { claimCode: "BLC-AF-102-WXYZ", venueName: "Alderfield Airport", integrity: "not verified" },
  ]);
  assert.ok(!JSON.stringify(model).toLowerCase().includes("signature"));
});

test("buildXrayModel tolerates junk input", () => {
  const model = buildXrayModel(null, undefined);
  assert.equal(model.vault.heldCount, 0);
  assert.equal(model.outbound, null);
  assert.deepEqual(model.contacts, []);
  assert.deepEqual(model.receipts, []);
});

test("the X-Ray says where spoken audio is processed, only when a mic session decided it", () => {
  assert.equal(buildXrayModel({}, []).speech, null);
  assert.deepEqual(buildXrayModel({ speechProcessing: "on-device" }, []).speech, {
    where: "on-device",
    label: "On-device",
  });
  assert.deepEqual(buildXrayModel({ speechProcessing: "service" }, []).speech, {
    where: "service",
    label: "Processed by your browser's speech service",
  });
  assert.equal(buildXrayModel({ speechProcessing: "mars" }, []).speech, null);
});

test("the X-Ray says conversation text goes to the AI model, only when an AI is in use", () => {
  assert.equal(buildXrayModel({}, []).ai, null);
  assert.equal(buildXrayModel({}, [], null).ai, null);
  assert.deepEqual(buildXrayModel({}, [], { provider: "demo", label: "Claude Haiku 5.5 (OpenRouter)" }).ai, {
    label: "Claude Haiku 5.5 (OpenRouter)",
  });
  assert.equal(buildXrayModel({}, [], { provider: "own", label: "" }).ai, null);
  assert.equal(buildXrayModel({}, [], { provider: "own", label: "x".repeat(200) }).ai.label.length <= 80, true);
});

test("partner questions appear in the contact log", () => {
  const model = buildXrayModel({}, [
    { host: "flightrights-desk.bedir-ai.workers.dev", at: "2026-12-07T10:00:00.000Z", action: "ask_partner", requestChars: 60 },
  ]);
  assert.equal(model.contacts.length, 1);
  assert.equal(model.contacts[0].action, "ask_partner");
});
