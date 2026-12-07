import test from "node:test";
import assert from "node:assert/strict";
import { VENUES, ECOSYSTEM_PEERS, DEMO_SCENARIOS } from "../../sites/blanc/js/blanc-config.js";
import { parseVoiceReport } from "../../sites/blanc/js/voice-parser.js";
import { BlancStore } from "../../sites/blanc/js/blanc-store.js";
import { createClaimReceipt, verifyClaimReceipt } from "../../shared/protocol/vault-engine.js";

test("blanc-config defines 3 deep-frozen isolated venue stops, live FlightRights Desk peer, and 3 demo scenarios", () => {
  assert.equal(VENUES.length, 3);
  assert.deepEqual(
    VENUES.map((v) => v.venueId),
    ["alderfield_airport", "larkspur_air", "windbell_grand"]
  );
  assert.equal(ECOSYSTEM_PEERS.flightRights.origin, "https://flightrights-desk.bedir-ai.workers.dev");
  assert.equal(DEMO_SCENARIOS.length, 3);

  assert.equal(Object.isFrozen(VENUES[0]), true);
  assert.equal(Object.isFrozen(ECOSYSTEM_PEERS.flightRights), true);
  assert.equal(Object.isFrozen(DEMO_SCENARIOS[0].report), true);
  assert.equal(Object.isFrozen(DEMO_SCENARIOS[0].selectedVenueIds), true);
  assert.throws(() => {
    VENUES[0].venueName = "Mutated";
  }, TypeError);
});

test("parseVoiceReport extracts category, color, keywords and strips spoken PII from transcript", () => {
  const r1 = parseVoiceReport("I lost my gray canvas laptop backpack yesterday at the hotel!");
  assert.equal(r1.category, "backpack");
  assert.equal(r1.color, "gray");
  assert.ok(r1.keywords.includes("canvas"));
  assert.ok(r1.keywords.includes("laptop"));

  const r2 = parseVoiceReport("Missing red hardshell suitcase from my Larkspur Air flight");
  assert.equal(r2.category, "luggage");
  assert.equal(r2.color, "red");
  assert.ok(r2.keywords.includes("hardshell"));

  const r3 = parseVoiceReport("Black wireless earbuds left near the airport gate");
  assert.equal(r3.category, "electronics");
  assert.equal(r3.color, "black");
  assert.ok(r3.keywords.includes("earbuds"));

  const r4 = parseVoiceReport(
    "Lost my gray canvas backpack, email rina@example.com or call +62-812-3456-7890 ID 1234567890123456"
  );
  assert.equal(r4.category, "backpack");
  assert.equal(r4.color, "gray");
  assert.ok(!r4.transcript.includes("rina@example.com"));
  assert.ok(!r4.transcript.includes("812-3456-7890"));
  assert.ok(!r4.transcript.includes("1234567890123456"));
});

test("BlancStore manages route states, strips PII in outbound preview, and flags FlightRights escalation only when all stops finish", () => {
  const store = new BlancStore();
  store.updatePrivateVault({
    fullName: "Rina Pratama",
    email: "rina@example.com",
    phone: "+62-812-3456-7890",
    idNumber: "P9876543",
    secretDetails: "Green turtle keychain inside front pocket",
  });

  const okDraft = store.setReportDraft({
    category: "backpack",
    color: "gray",
    date: "2026-12-02",
    keywords: "canvas laptop rina@example.com",
  });
  assert.equal(okDraft.ok, true);

  const state = store.getState();
  assert.equal(state.privacyVault.lockedFieldCount, 5);
  assert.ok(!JSON.stringify(state).includes("rina@example.com"));
  assert.ok(!JSON.stringify(state).includes("turtle"));
  assert.ok(state.outboundPreview.withinConsentLimit);
  assert.ok(state.outboundPreview.strippedTypes.includes("email"));

  const sanitized = store.getSanitizedSearchArgs();
  assert.equal(sanitized.args.category, "backpack");
  assert.equal(sanitized.args.color, "gray");
  assert.equal(sanitized.args.keywords, "canvas laptop");
  assert.ok(!JSON.stringify(sanitized.args).includes("rina@example.com"));

  // Scenario 2: FlightRights stays false while Stop 3 is still idle or checking
  const loaded = store.loadScenario("unfound_suitcase");
  assert.equal(loaded.ok, true);
  assert.equal(Object.hasOwn(loaded.scenario, "samplePrivateVault"), false);
  assert.ok(!JSON.stringify(loaded).includes("daniel.demo@example.com"));
  assert.ok(!JSON.stringify(loaded).includes("Yellow ribbon"));

  store.setVenueStatus("alderfield_airport", "no_match", { matched: false, candidates: [] });
  store.setVenueStatus("larkspur_air", "no_match", { matched: false, candidates: [] });
  assert.equal(store.getState().shouldOfferFlightRights, false);

  store.setVenueStatus("windbell_grand", "checking");
  assert.equal(store.getState().shouldOfferFlightRights, false);

  store.setVenueStatus("windbell_grand", "no_match", { matched: false, candidates: [] });
  assert.equal(store.getState().shouldOfferFlightRights, true);
});

test("BlancStore rejects invalid inputs, calendar rollovers, PII-only colors, and PII crossing char 80", () => {
  const store = new BlancStore();

  assert.equal(store.setReportDraft(null).ok, false);
  assert.equal(store.setReportDraft([]).ok, false);

  const badDate = store.setReportDraft({
    category: "backpack",
    color: "gray",
    date: "2026-02-31",
  });
  assert.equal(badDate.ok, false);
  assert.equal(badDate.field, "date");

  const piiColor = store.setReportDraft({
    category: "backpack",
    color: "rina@example.com",
  });
  assert.equal(piiColor.ok, false);
  assert.equal(piiColor.field, "color");
  assert.ok(!JSON.stringify(store.getSanitizedSearchArgs().args).includes("rina@example.com"));

  const nullColor = store.setReportDraft({ color: null });
  assert.equal(nullColor.ok, false);
  assert.equal(nullColor.field, "color");

  const objColor = store.setReportDraft({ color: {} });
  assert.equal(objColor.ok, false);
  assert.equal(objColor.field, "color");

  // Duplicate and empty selectedVenueIds
  const emptyVenues = store.setReportDraft({ selectedVenueIds: ["unknown_venue"] });
  assert.equal(emptyVenues.ok, false);
  assert.equal(emptyVenues.field, "selectedVenueIds");

  store.loadScenario("hero_backpack");
  assert.equal(store.getState().activeScenarioId, "hero_backpack");

  const dedupVenues = store.setReportDraft({
    selectedVenueIds: ["windbell_grand", "windbell_grand", "alderfield_airport"],
  });
  assert.equal(dedupVenues.ok, true);
  assert.deepEqual(dedupVenues.state.selectedVenueIds, ["windbell_grand", "alderfield_airport"]);
  assert.equal(dedupVenues.state.activeScenarioId, null);

  // PII crossing the 80-character boundary in keywords must be stripped BEFORE slicing
  const boundaryPii = store.setReportDraft({
    category: "backpack",
    color: "gray",
    keywords: `${"a".repeat(75)} rina@example.com`,
  });
  assert.equal(boundaryPii.ok, true);
  assert.ok(!JSON.stringify(boundaryPii.state).includes("rina"));
  assert.equal(boundaryPii.state.report.keywords, "a".repeat(75));
  assert.ok(boundaryPii.state.outboundPreview.strippedTypes.includes("email"));
});

test("BlancStore setVenueStatus handles null payload and resets match fields on non-match transitions", () => {
  const store = new BlancStore();
  store.setVenueStatus("windbell_grand", "matched", {
    matched: true,
    candidates: [{ candidateId: "WG-204" }],
    message: "Matched WG-204",
  });
  assert.equal(store.getState().venues.find((v) => v.venueId === "windbell_grand").matched, true);

  const afterNull = store.setVenueStatus("windbell_grand", "no_match", null);
  assert.equal(afterNull.matched, false);
  assert.deepEqual(afterNull.candidates, []);

  // Defensive cloning of ecosystemPeers in getState()
  const s1 = store.getState();
  s1.ecosystemPeers.flightRights.name = "Tampered";
  assert.equal(store.getState().ecosystemPeers.flightRights.name, "FlightRights Desk");
});

test("BlancStore recordReceipt validates claimCode, allow-lists fields, strips PII extras, and marks venue verified", async () => {
  const store = new BlancStore();

  assert.equal(store.recordReceipt(null).ok, false);
  assert.equal(store.recordReceipt([]).ok, false);
  assert.equal(store.recordReceipt({ claimCode: "   " }).ok, false);
  assert.equal(store.recordReceipt({ claimCode: 12345 }).ok, false);
  assert.equal(store.recordReceipt({ claimCode: "rina@example.com" }).ok, false);

  const envelope = await createClaimReceipt({
    claimCode: "BLC-WG-204-234567",
    candidateId: "WG-204",
    venueId: "windbell_grand",
    venueName: "Windbell Grand Hotel",
    pickupDesk: "Lobby Concierge Desk",
    pickupHours: "06:00 - 23:00 daily",
    issuedAt: "2026-12-04T09:00:00.000Z",
  });

  const recorded = store.recordReceipt({
    ...envelope.payload,
    receiptHash: envelope.receiptHash,
    signatureValid: true,
    receiptEnvelope: {
      ...envelope,
      extraInjected: "drop-me",
      payload: { ...envelope.payload, email: "rina@example.com" },
    },
    email: "rina@example.com",
    fullName: "Rina Pratama",
    secretAnswer: "green turtle",
  });

  assert.equal(recorded.ok, true);
  const state = store.getState();
  const serialized = JSON.stringify(state);
  assert.ok(!serialized.includes("rina@example.com"));
  assert.ok(!serialized.includes("Rina Pratama"));
  assert.ok(!serialized.includes("green turtle"));
  assert.ok(!serialized.includes("drop-me"));

  assert.equal(state.receipts.length, 1);
  assert.equal(state.receipts[0].claimCode, "BLC-WG-204-234567");
  assert.equal(state.receipts[0].signatureValid, true);
  assert.equal(state.venues.find((v) => v.venueId === "windbell_grand").status, "verified");

  // receiptEnvelope preserved with strictly the 7 canonical keys and passes verifyClaimReceipt
  const verifyRes = await verifyClaimReceipt(state.receipts[0].receiptEnvelope);
  assert.equal(verifyRes.valid, true);

  // Mutating returned receipt from getState() does not mutate internal store state
  state.receipts[0].claimCode = "TAMPERED";
  assert.equal(store.getState().receipts[0].claimCode, "BLC-WG-204-234567");
});

test("BlancStore.getOwnerNote exposes the owner's private note for local display only", () => {
  const store = new BlancStore();
  assert.equal(store.getOwnerNote(), "");
  store.loadScenario("hero_backpack");
  assert.match(store.getOwnerNote(), /green turtle/i);
  assert.ok(!JSON.stringify(store.getState()).toLowerCase().includes("turtle"), "state stays masked");
  assert.ok(!JSON.stringify(store.getSanitizedSearchArgs()).toLowerCase().includes("turtle"), "never in outbound args");
});
