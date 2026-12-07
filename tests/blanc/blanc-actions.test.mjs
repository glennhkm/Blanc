import test from "node:test";
import assert from "node:assert/strict";
import { ActionRegistry } from "../../sites/blanc/runtime/actions.js";
import { registerBlancSiteActions } from "../../sites/blanc/site-actions.js";
import { registerActions as registerBridgeActions } from "../../sites/blanc/bridge/bridge-actions.js";
import { BlancStore } from "../../sites/blanc/js/blanc-store.js";
import { createClaimReceipt } from "../../sites/blanc/protocol/vault-engine.js";

const SCOPE = { base: "http://localhost:8080", network: "blanc_investigator" };

function registerOn(registry, fn, ...args) {
  fn({ register: (def) => registry.register(SCOPE, def) }, ...args);
}

function getEntry(registry, name) {
  return [...registry.entries.values()].find((e) => e.name === name);
}

test("registerBlancSiteActions registers all 4 tools cleanly against official ActionRegistry", () => {
  const store = new BlancStore();
  const registry = new ActionRegistry();
  registerOn(registry, registerBlancSiteActions, store);

  const catalog = registry.catalog(SCOPE);
  assert.deepEqual(
    catalog.map((e) => e.name),
    [
      "get_investigation_state",
      "set_report_draft",
      "verify_receipt_hash",
      "get_protocol_directory",
    ]
  );

  const byName = Object.fromEntries(catalog.map((e) => [e.name, e]));
  assert.equal(byName.get_investigation_state.effect, "read");
  assert.equal(byName.set_report_draft.effect, "write");
  assert.equal(byName.verify_receipt_hash.effect, "read");
  assert.equal(byName.get_protocol_directory.effect, "read");
  for (const item of catalog) {
    assert.equal(item.availability, "local-only");
  }
});

test("registerBlancSiteActions adds search_venues when the page can run an AI search", async () => {
  const store = new BlancStore();
  const calls = [];
  const registry = new ActionRegistry();
  registerOn(registry, registerBlancSiteActions, {
    store,
    runAiSearch: async (args) => {
      calls.push(args);
      return { status: "done", venues: [], offerFlightRights: false };
    },
  });
  const catalog = registry.catalog(SCOPE);
  assert.deepEqual(
    catalog.map((e) => e.name),
    ["get_investigation_state", "set_report_draft", "verify_receipt_hash", "get_protocol_directory", "search_venues"]
  );
  const search = getEntry(registry, "search_venues");
  assert.equal(search.effect, "write");
  assert.ok(!JSON.stringify(search.inputSchema ?? {}).includes("pattern"));
  const out = await search.execute({ category: "backpack", color: "gray" });
  assert.equal(out.status, "done");
  assert.deepEqual(calls, [{ category: "backpack", color: "gray" }]);
  assert.throws(
    () =>
      registry.prepare({
        kind: "action",
        action: search.ref,
        arguments: { category: "backpack", color: "gray", venueIds: ["evil_venue"] },
      }),
    /Invalid arguments\.venueIds/
  );
  assert.match(getEntry(registry, "get_investigation_state").description, /when you need a venue link/);
});

test("get_investigation_state returns ok: true and leaks ZERO PII from privateVault", async () => {
  const store = new BlancStore();
  store.updatePrivateVault({
    fullName: "Rina Pratama",
    email: "rina@example.com",
    phone: "+62-812-3456-7890",
    idNumber: "P9876543",
    secretDetails: "Green turtle keychain inside front pocket",
  });

  const registry = new ActionRegistry();
  registerOn(registry, registerBlancSiteActions, store);

  const stateEntry = getEntry(registry, "get_investigation_state");
  const stateOut = await stateEntry.execute({});

  assert.equal(stateOut.ok, true);
  assert.equal(stateOut.privacyVault.lockedFieldCount, 5);
  const serialized = JSON.stringify(stateOut);
  assert.ok(!serialized.includes("Rina"));
  assert.ok(!serialized.includes("Pratama"));
  assert.ok(!serialized.includes("rina@example.com"));
  assert.ok(!serialized.includes("3456-7890"));
  assert.ok(!serialized.includes("P9876543"));
  assert.ok(!serialized.includes("turtle"));
});

test("set_report_draft updates draft, calls syncFromStore(), and rejects invalid dates and PII-only colors without throwing", async () => {
  const store = new BlancStore();
  let syncCalls = 0;
  const pageAdapter = {
    store,
    syncFromStore() {
      syncCalls += 1;
    },
  };

  const registry = new ActionRegistry();
  registerOn(registry, registerBlancSiteActions, pageAdapter);
  const draftEntry = getEntry(registry, "set_report_draft");

  // Valid update triggers syncFromStore()
  const okRes = await draftEntry.execute({
    category: "luggage",
    color: "navy",
    date: "2026-12-03",
    keywords: "hardshell trolley rina@example.com",
  });
  assert.equal(okRes.ok, true);
  assert.equal(syncCalls, 1);
  assert.equal(store.getState().report.category, "luggage");
  assert.equal(store.getState().report.color, "navy");
  assert.equal(store.getState().report.date, "2026-12-03");
  assert.ok(!JSON.stringify(store.getState()).includes("rina@example.com"));

  // Invalid calendar rollover date is rejected cleanly without throwing or syncing
  const badDate = await draftEntry.execute({
    category: "backpack",
    color: "gray",
    date: "2026-02-31",
  });
  assert.equal(badDate.ok, false);
  assert.equal(badDate.field, "date");
  assert.equal(syncCalls, 1);
  assert.equal(store.getState().report.date, "2026-12-03");

  // PII-only color is rejected cleanly without throwing, leaking, or syncing
  const piiColor = await draftEntry.execute({
    category: "backpack",
    color: "rina@example.com",
  });
  assert.equal(piiColor.ok, false);
  assert.equal(piiColor.field, "color");
  assert.equal(syncCalls, 1);
  assert.equal(store.getState().report.color, "navy");
  assert.ok(!JSON.stringify(store.getState()).includes("rina@example.com"));

  // Throwing syncFromStore is caught cleanly without failing set_report_draft
  const throwingRegistry = new ActionRegistry();
  const throwingStore = new BlancStore();
  registerOn(throwingRegistry, registerBlancSiteActions, {
    store: throwingStore,
    syncFromStore() {
      throw new Error("Simulated DOM sync error");
    },
  });
  const throwingDraftEntry = getEntry(throwingRegistry, "set_report_draft");
  const origConsoleError = console.error;
  console.error = () => {};
  try {
    const res = await throwingDraftEntry.execute({ category: "wallet", color: "brown" });
    assert.equal(res.ok, true);
    assert.equal(throwingStore.getState().report.category, "wallet");
    assert.equal(throwingStore.getState().report.color, "brown");
  } finally {
    console.error = origConsoleError;
  }
});

test("site-actions get_protocol_directory and ActionRegistry.prepare/execute roundtrip succeed", async () => {
  const store = new BlancStore();
  const registry = new ActionRegistry();
  registerOn(registry, registerBlancSiteActions, store);

  const dirEntry = getEntry(registry, "get_protocol_directory");
  const plan = registry.prepare({ kind: "action", action: dirEntry.ref, arguments: {} });
  const receipts = await registry.execute(plan, async () => true, "test-inv-1");
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].status, "succeeded");
  assert.equal(receipts[0].result.ok, true);
  assert.equal(receipts[0].result.protocol, "blanc-vault-protocol/v1");
  assert.equal(receipts[0].result.venues.length, 3);
  assert.equal(receipts[0].result.ecosystemPeers[0].name, "FlightRights Desk");
});

test("verify_receipt_hash returns valid: true for real SHA-256 receipt and valid: false for 1-byte tampered hash", async () => {
  const store = new BlancStore();
  const registry = new ActionRegistry();
  registerOn(registry, registerBlancSiteActions, store);

  const verifyEntry = getEntry(registry, "verify_receipt_hash");
  const signed = await createClaimReceipt({
    claimCode: "BLC-WG-204-AB12CD",
    candidateId: "WG-204",
    venueId: "windbell_grand",
    venueName: "Windbell Grand Hotel",
    pickupDesk: "Lobby Concierge Desk",
    pickupHours: "24 hours daily",
    issuedAt: "2026-12-04T02:00:00.000Z",
  });

  const okCheck = await verifyEntry.execute({
    ...signed.payload,
    receiptHash: signed.receiptHash,
  });
  assert.deepEqual(okCheck, { ok: true, valid: true });

  // Flip 1 hex byte (first 2 hex chars, or 1 nibble) of the 64-hex SHA-256 digest
  const firstByte = parseInt(signed.receiptHash.slice(0, 2), 16);
  const flippedByte = (firstByte ^ 0x01).toString(16).padStart(2, "0");
  const tamperedHash = `${flippedByte}${signed.receiptHash.slice(2)}`;
  assert.notEqual(tamperedHash, signed.receiptHash);
  assert.equal(tamperedHash.length, 64);

  const tamperedCheck = await verifyEntry.execute({
    ...signed.payload,
    receiptHash: tamperedHash,
  });
  assert.deepEqual(tamperedCheck, { ok: true, valid: false });

  // Also check payload tampering detection
  const tamperedPayloadCheck = await verifyEntry.execute({
    ...signed.payload,
    pickupDesk: "Unauthorized Side Gate",
    receiptHash: signed.receiptHash,
  });
  assert.deepEqual(tamperedPayloadCheck, { ok: true, valid: false });

  // Uppercase valid SHA-256 hex is normalized and accepted
  const uppercaseCheck = await verifyEntry.execute({
    ...signed.payload,
    receiptHash: signed.receiptHash.toUpperCase(),
  });
  assert.deepEqual(uppercaseCheck, { ok: true, valid: true });

  // Non-hex 64-char string is rejected cleanly
  const nonHexCheck = await verifyEntry.execute({
    ...signed.payload,
    receiptHash: "g".repeat(64),
  });
  assert.deepEqual(nonHexCheck, { ok: true, valid: false });

  // Whitespace-only payload field is rejected cleanly
  const whitespaceFieldCheck = await verifyEntry.execute({
    ...signed.payload,
    pickupDesk: "   ",
    receiptHash: signed.receiptHash,
  });
  assert.deepEqual(whitespaceFieldCheck, { ok: true, valid: false });

  // Direct null / undefined calls return a static safe reason without leaking TypeError details
  for (const badInput of [null, undefined]) {
    const res = await verifyEntry.execute(badInput);
    assert.deepEqual(res, { ok: false, valid: false, reason: "Invalid receipt payload." });
    assert.ok(!/TypeError|Cannot read/i.test(res.reason));
  }
});

test("registerBlancSiteActions eagerly rejects invalid storeOrPage with TypeError", () => {
  const registry = new ActionRegistry();
  for (const badStore of [null, undefined, {}]) {
    assert.throws(
      () => registerOn(registry, registerBlancSiteActions, badStore),
      TypeError
    );
  }
});

test("ActionRegistry.prepare enforces additionalProperties: false and schema bounds on set_report_draft and verify_receipt_hash", async () => {
  const store = new BlancStore();
  const registry = new ActionRegistry();
  registerOn(registry, registerBlancSiteActions, store);

  const draftEntry = getEntry(registry, "set_report_draft");
  const verifyEntry = getEntry(registry, "verify_receipt_hash");

  // set_report_draft schema enforcement
  assert.throws(
    () =>
      registry.prepare({
        kind: "action",
        action: draftEntry.ref,
        arguments: { category: "backpack", color: "gray", email: "leak@example.com" },
      }),
    /Unexpected arguments\.email/
  );
  assert.throws(
    () =>
      registry.prepare({
        kind: "action",
        action: draftEntry.ref,
        arguments: { category: "backpack", color: "a" },
      }),
    /Invalid arguments\.color/
  );
  assert.throws(
    () =>
      registry.prepare({
        kind: "action",
        action: draftEntry.ref,
        arguments: { category: "backpack", color: "gray", date: "2026-02-31" },
      }),
    /Invalid arguments\.date/
  );
  assert.throws(
    () =>
      registry.prepare({
        kind: "action",
        action: draftEntry.ref,
        arguments: { category: "spaceship", color: "gray" },
      }),
    /Invalid arguments\.category/
  );

  // verify_receipt_hash schema enforcement
  const signed = await createClaimReceipt({
    claimCode: "BLC-WG-204-AB12CD",
    candidateId: "WG-204",
    venueId: "windbell_grand",
    venueName: "Windbell Grand Hotel",
    pickupDesk: "Lobby Concierge Desk",
    pickupHours: "24 hours daily",
    issuedAt: "2026-12-04T02:00:00.000Z",
  });
  const validArgs = { ...signed.payload, receiptHash: signed.receiptHash };

  assert.throws(
    () =>
      registry.prepare({
        kind: "action",
        action: verifyEntry.ref,
        arguments: { ...validArgs, extraField: "nope" },
      }),
    /Unexpected arguments\.extraField/
  );
  assert.throws(
    () =>
      registry.prepare({
        kind: "action",
        action: verifyEntry.ref,
        arguments: { ...validArgs, receiptHash: signed.receiptHash.slice(0, 63) },
      }),
    /Invalid arguments\.receiptHash/
  );
  assert.throws(
    () =>
      registry.prepare({
        kind: "action",
        action: verifyEntry.ref,
        arguments: { ...validArgs, claimCode: "AB" },
      }),
    /Invalid arguments\.claimCode/
  );
});

test("bridge/bridge-actions.js exposes ONLY read-only get_protocol_directory with callerOrigins ['*'] and full directory", async () => {
  const registry = new ActionRegistry();
  registerOn(registry, registerBridgeActions);

  const entries = [...registry.entries.values()];
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, "get_protocol_directory");
  assert.equal(entries[0].effect, "read");
  assert.equal(entries[0].availability, "bridge");
  assert.deepEqual(entries[0].callerOrigins, ["*"]);

  const dir = await entries[0].execute({});
  assert.equal(dir.ok, true);
  assert.equal(dir.protocol, "blanc-vault-protocol/v1");
  assert.equal(dir.venues.length, 3);
  assert.deepEqual(
    dir.venues.map((v) => v.venueId),
    ["alderfield_airport", "larkspur_air", "windbell_grand"]
  );
  assert.ok(Array.isArray(dir.ecosystemPeers));
  assert.equal(dir.ecosystemPeers.length, 1);
  assert.equal(dir.ecosystemPeers[0].name, "FlightRights Desk");
  assert.equal(
    dir.ecosystemPeers[0].networkUrl,
    "https://flightrights-desk.bedir-ai.workers.dev/flightrights_desk"
  );
});
