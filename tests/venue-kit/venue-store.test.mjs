import test from "node:test";
import assert from "node:assert/strict";
import { VenueStore } from "../../shared/venue-kit/venue-store.js";
import {
  registerVenueSiteActions,
  registerVenueBridgeActions,
} from "../../shared/venue-kit/venue-actions.js";
import { verifyClaimReceipt } from "../../shared/protocol/vault-engine.js";

const DEMO_VENUE = {
  venueId: "demo_hotel",
  venueName: "Demo Grand Hotel",
  venueType: "hotel",
  location: "Demo Bay",
  pickupDesk: "Lobby Concierge Desk",
  pickupHours: "06:00-23:00 daily",
  contactPhone: "+1-555-0199 (demo)",
  retentionDays: 30,
  allowedClaimOrigins: ["http://localhost:8080"],
  items: [
    {
      candidateId: "DH-101",
      category: "backpack",
      colors: ["gray", "grey"],
      keywords: ["canvas", "laptop"],
      foundDate: "2026-12-02",
      venueDesk: "Lobby Concierge Desk",
      challengePrompt: "What small charm is clipped inside the front zippered pocket?",
      secretTokenGroups: [["green", "emerald"], ["turtle", "tortoise"]],
      internalDescription: "Gray backpack with green turtle charm",
      staffNotes: "Found in lobby",
    },
  ],
};

test("VenueStore.getPublicInfo exposes only safe desk info and never item secrets", () => {
  const store = new VenueStore(DEMO_VENUE);
  const info = store.getPublicInfo();
  assert.equal(info.venueId, "demo_hotel");
  assert.equal(info.venueName, "Demo Grand Hotel");
  assert.equal(info.pickupDesk, "Lobby Concierge Desk");
  assert.equal(info.catalogPublic, false);
  const serialized = JSON.stringify(info).toLowerCase();
  assert.ok(!serialized.includes("turtle"));
  assert.ok(!serialized.includes("dh-101"));
});

test("VenueStore.search performs blind search and returns safe candidate prompt", () => {
  const store = new VenueStore(DEMO_VENUE);
  const res = store.search({ category: "backpack", color: "gray", date: "2026-12-02" });
  assert.equal(res.ok, true);
  assert.equal(res.matched, true);
  assert.equal(res.candidates[0].candidateId, "DH-101");
  assert.ok(!JSON.stringify(res).toLowerCase().includes("turtle"));
});

test("VenueStore.verifyAndIssueClaim validates claimant details, enforces 3-attempt lockout, and issues a non-PII SHA-256 receipt", async () => {
  const store = new VenueStore(DEMO_VENUE);

  const missingDetails = await store.verifyAndIssueClaim({
    candidateId: "DH-101",
    secretAnswer: "green turtle",
    claimantName: "",
    claimantContact: "",
  });
  assert.equal(missingDetails.ok, false);
  assert.equal(missingDetails.field, "claimantName");

  const w1 = await store.verifyAndIssueClaim({
    candidateId: "DH-101",
    secretAnswer: "blue bear",
    claimantName: "Rina Pratama",
    claimantContact: "rina@example.com",
  });
  assert.equal(w1.ok, false);
  assert.equal(w1.attemptsRemaining, 2);

  const okClaim = await store.verifyAndIssueClaim({
    candidateId: "DH-101",
    secretAnswer: "small green turtle keychain",
    claimantName: "Rina Pratama",
    claimantContact: "rina@example.com",
  });
  assert.equal(okClaim.ok, true);
  assert.match(okClaim.receipt.payload.claimCode, /^BLC-DH-101-[A-Z0-9]{6}$/);

  const verified = await verifyClaimReceipt(okClaim.receipt);
  assert.equal(verified.valid, true);

  const serialized = JSON.stringify(okClaim.publicReceipt);
  assert.ok(!serialized.includes("Rina"));
  assert.ok(!serialized.includes("rina@example.com"));
  assert.ok(!serialized.includes("turtle"));

  const dup = await store.verifyAndIssueClaim({
    candidateId: "DH-101",
    secretAnswer: "green turtle",
    claimantName: "Other Person",
    claimantContact: "other@example.com",
  });
  assert.equal(dup.ok, false);
});

test("registerVenueSiteActions & registerVenueBridgeActions register expected effects and callerOrigins", () => {
  const store = new VenueStore(DEMO_VENUE);
  const siteDefs = [];
  registerVenueSiteActions({ register: (d) => siteDefs.push(d) }, store);

  const siteNames = siteDefs.map((d) => d.name);
  assert.deepEqual(siteNames, ["get_venue_info", "search_lost_items", "submit_local_claim"]);
  assert.equal(siteDefs[0].effect, "read");
  assert.equal(siteDefs[1].effect, "read");
  assert.equal(siteDefs[2].effect, "irreversible");

  const bridgeDefs = [];
  const fakeClaimWindow = {
    definition: () => ({
      name: "claim_lost_item",
      effect: "irreversible",
      availability: "bridge",
      confirmsInWindow: true,
      callerOrigins: ["http://localhost:8080"],
      inputSchema: { type: "object", additionalProperties: false, required: ["candidateId"], properties: { candidateId: { type: "string" } } },
      execute: () => ({ ok: false, reason: "stub" }),
    }),
  };
  registerVenueBridgeActions({ register: (d) => bridgeDefs.push(d) }, DEMO_VENUE, fakeClaimWindow);

  const bridgeNames = bridgeDefs.map((d) => d.name);
  assert.deepEqual(bridgeNames, ["get_venue_info", "search_lost_items", "claim_lost_item"]);
  assert.deepEqual(bridgeDefs[0].callerOrigins, ["*"]);
  assert.deepEqual(bridgeDefs[1].callerOrigins, ["*"]);
  assert.deepEqual(bridgeDefs[2].callerOrigins, ["http://localhost:8080"]);
  assert.equal(bridgeDefs[2].confirmsInWindow, true);
});

test("VenueStore.verifyAndIssueClaim enforces 3-attempt lockout across case variants and refuses subsequent right answer", async () => {
  const store = new VenueStore(DEMO_VENUE);

  const a1 = await store.verifyAndIssueClaim({
    candidateId: "dh-101",
    secretAnswer: "red fox",
    claimantName: "Rina Pratama",
    claimantContact: "rina@example.com",
  });
  assert.equal(a1.ok, false);
  assert.equal(a1.locked, false);
  assert.equal(a1.attemptsRemaining, 2);

  const a2 = await store.verifyAndIssueClaim({
    candidateId: "DH-101",
    secretAnswer: "blue bear",
    claimantName: "Rina Pratama",
    claimantContact: "rina@example.com",
  });
  assert.equal(a2.ok, false);
  assert.equal(a2.locked, false);
  assert.equal(a2.attemptsRemaining, 1);

  const a3 = await store.verifyAndIssueClaim({
    candidateId: "Dh-101",
    secretAnswer: "yellow duck",
    claimantName: "Rina Pratama",
    claimantContact: "rina@example.com",
  });
  assert.equal(a3.ok, false);
  assert.equal(a3.locked, true);
  assert.equal(a3.attemptsRemaining, 0);

  // 4th attempt with the correct secret must still be refused after lockout
  const a4 = await store.verifyAndIssueClaim({
    candidateId: "DH-101",
    secretAnswer: "green turtle",
    claimantName: "Rina Pratama",
    claimantContact: "rina@example.com",
  });
  assert.equal(a4.ok, false);
  assert.equal(a4.locked, true);
  assert.equal(a4.attemptsRemaining, 0);
});

test("VenueStore.verifyAndIssueClaim prevents concurrent double-claim race", async () => {
  const store = new VenueStore(DEMO_VENUE);
  const validPayload = {
    candidateId: "DH-101",
    secretAnswer: "green turtle",
    claimantName: "Rina Pratama",
    claimantContact: "rina@example.com",
  };

  const [r1, r2] = await Promise.all([
    store.verifyAndIssueClaim(validPayload),
    store.verifyAndIssueClaim({ ...validPayload, candidateId: "dh-101" }),
  ]);

  const successes = [r1, r2].filter((r) => r.ok);
  const failures = [r1, r2].filter((r) => !r.ok);
  assert.equal(successes.length, 1);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].field, "candidateId");
  assert.match(failures[0].reason, /already in progress|already been verified/i);
});

test("VenueStore.getBlindCandidate, post-claim search exclusion, and malformed inputs are handled safely", async () => {
  const store = new VenueStore(DEMO_VENUE);

  // Unknown and malformed candidate IDs
  assert.equal(store.getBlindCandidate("UNKNOWN-999"), null);
  assert.equal(store.getBlindCandidate(null), null);
  assert.equal(store.getBlindCandidate(123), null);

  // Unclaimed candidate (case-insensitive)
  const unclaimed = store.getBlindCandidate("dh-101");
  assert.equal(unclaimed.alreadyClaimed, false);
  assert.equal(unclaimed.candidateId, "DH-101");
  assert.equal(unclaimed.venueDesk, "Lobby Concierge Desk");
  assert.ok(!JSON.stringify(unclaimed).toLowerCase().includes("turtle"));

  // Malformed search and claim inputs do not throw or burn attempts
  const badSearchNull = store.search(null);
  assert.equal(badSearchNull.ok, false);
  assert.equal(badSearchNull.field, "category");
  const badSearchArr = store.search([]);
  assert.equal(badSearchArr.ok, false);

  const badClaimNull = await store.verifyAndIssueClaim(null);
  assert.equal(badClaimNull.ok, false);
  assert.equal(badClaimNull.field, "candidateId");

  const badClaimNonString = await store.verifyAndIssueClaim({
    candidateId: "DH-101",
    secretAnswer: ["green", "turtle"],
    claimantName: 12345,
    claimantContact: { email: "rina@example.com" },
  });
  assert.equal(badClaimNonString.ok, false);
  assert.equal(badClaimNonString.field, "claimantName");

  // Malformed VenueStore config and items
  const emptyStore = new VenueStore([]);
  assert.equal(emptyStore.findItemById("DH-101"), null);
  assert.equal(emptyStore.search({ category: "backpack", color: "gray" }).matched, false);

  const dirtyItemsStore = new VenueStore({
    ...DEMO_VENUE,
    items: [null, "bad", [], ...DEMO_VENUE.items],
  });
  assert.equal(dirtyItemsStore.findItemById("DH-101")?.candidateId, "DH-101");
  assert.equal(dirtyItemsStore.search({ category: "backpack", color: "gray" }).matched, true);

  // Claim the item, then verify getBlindCandidate and search exclusion
  const claim = await store.verifyAndIssueClaim({
    candidateId: "DH-101",
    secretAnswer: "green turtle",
    claimantName: "Rina Pratama",
    claimantContact: "rina@example.com",
  });
  assert.equal(claim.ok, true);

  const claimedView = store.getBlindCandidate("DH-101");
  assert.deepEqual(claimedView, { alreadyClaimed: true, candidateId: "DH-101" });

  const afterSearch = store.search({ category: "backpack", color: "gray", date: "2026-12-02" });
  assert.equal(afterSearch.ok, true);
  assert.equal(afterSearch.matched, false);
  assert.equal(afterSearch.candidateCount, 0);
  assert.deepEqual(afterSearch.candidates, []);
});

test("submit_local_claim invokes onClaimIssued and still returns publicReceipt if onClaimIssued throws", async () => {
  // 1. Normal onClaimIssued callback receives full receipt; execute returns non-PII publicReceipt
  const store1 = new VenueStore(DEMO_VENUE);
  const issuedReceipts = [];
  const defs1 = [];
  registerVenueSiteActions(
    { register: (d) => defs1.push(d) },
    { store: store1, onClaimIssued: (r) => issuedReceipts.push(r) }
  );
  const submit1 = defs1.find((d) => d.name === "submit_local_claim");

  const res1 = await submit1.execute({
    candidateId: "DH-101",
    secretAnswer: "green turtle",
    claimantName: "Rina Pratama",
    claimantContact: "rina@example.com",
  });
  assert.equal(res1.ok, true);
  assert.match(res1.claimCode, /^BLC-DH-101-[A-Z0-9]{6}$/);
  assert.equal(issuedReceipts.length, 1);
  assert.equal(issuedReceipts[0].payload.claimCode, res1.claimCode);
  assert.ok(!JSON.stringify(res1).includes("Rina"));
  assert.ok(!JSON.stringify(res1).includes("rina@example.com"));

  // 2. Throwing onClaimIssued must NOT swallow the already-issued publicReceipt
  const store2 = new VenueStore(DEMO_VENUE);
  const defs2 = [];
  let callbackRan = false;
  registerVenueSiteActions(
    { register: (d) => defs2.push(d) },
    {
      store: store2,
      onClaimIssued: () => {
        callbackRan = true;
        throw new Error("Simulated DOM render error");
      },
    }
  );
  const submit2 = defs2.find((d) => d.name === "submit_local_claim");

  const origError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args);
  let res2;
  try {
    res2 = await submit2.execute({
      candidateId: "DH-101",
      secretAnswer: "green turtle",
      claimantName: "Rina Pratama",
      claimantContact: "rina@example.com",
    });
  } finally {
    console.error = origError;
  }

  assert.equal(callbackRan, true);
  assert.equal(logged.length, 1);
  assert.equal(res2.ok, true);
  assert.match(res2.claimCode, /^BLC-DH-101-[A-Z0-9]{6}$/);
  assert.ok(!JSON.stringify(res2).includes("Rina"));
});

test("VenueStore.addStaffItem syncs new items and claims across instances sharing origin storage without leaking secrets", async () => {
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };

  const staffConsoleStore = new VenueStore(DEMO_VENUE, { storage: mockStorage });
  const bridgeStore = new VenueStore(DEMO_VENUE, { storage: mockStorage });

  const added = staffConsoleStore.addStaffItem({
    category: "accessory",
    color: "blue",
    keywords: "folding umbrella",
    foundDate: "2026-12-03",
    challengePrompt: "What metal engraving is on the umbrella handle?",
    secretAnswer: "gold anchor",
  });
  assert.equal(added.ok, true);
  assert.equal(added.item.candidateId, "DH-102");

  // Bridge store immediately discovers the newly logged item blindly without leaking secret tokens
  const found = bridgeStore.search({ category: "accessory", color: "blue", keywords: "umbrella" });
  assert.equal(found.ok, true);
  assert.equal(found.matched, true);
  assert.equal(found.candidates[0].candidateId, "DH-102");
  assert.ok(!JSON.stringify(found).toLowerCase().includes("anchor"));

  // Claim completed in bridge popup immediately updates Staff Console inventory status to claimed
  const claim = await bridgeStore.verifyAndIssueClaim({
    candidateId: "DH-102",
    secretAnswer: "gold anchor",
    claimantName: "Rina Pratama",
    claimantContact: "rina@example.com",
  });
  assert.equal(claim.ok, true);

  const staffView = staffConsoleStore.getStaffInventory().find((it) => it.candidateId === "DH-102");
  assert.equal(staffView.status, "claimed");
  assert.equal(staffView.claimCode, claim.publicReceipt.claimCode);

  staffConsoleStore.resetDemoVaultState();
  assert.equal(staffConsoleStore.getStaffInventory().length, 1);
  assert.equal(staffConsoleStore.getStaffInventory()[0].status, "in_vault");
});

// --- F1: challenge lockout must survive popup reopen / page reload / other tabs ---

function memoryStorage() {
  const m = new Map();
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

const TWO_ITEM_VENUE = {
  ...DEMO_VENUE,
  items: [
    ...DEMO_VENUE.items,
    {
      ...DEMO_VENUE.items[0],
      candidateId: "DH-102",
      challengePrompt: "What is written on the luggage tag inside?",
      secretTokenGroups: [["kestrel"]],
    },
  ],
};

function claimWith(store, candidateId, answer) {
  return store.verifyAndIssueClaim({
    candidateId,
    secretAnswer: answer,
    claimantName: "Test User",
    claimantContact: "test@example.com",
  });
}

test("lockout survives a brand-new VenueStore on the same origin storage (popup reopen)", async () => {
  const storage = memoryStorage();
  const first = new VenueStore(DEMO_VENUE, { storage });
  assert.equal((await claimWith(first, "DH-101", "red cat")).attemptsRemaining, 2);
  assert.equal((await claimWith(first, "DH-101", "blue dog")).attemptsRemaining, 1);

  const reopened = new VenueStore(DEMO_VENUE, { storage }); // closing and reopening the claim popup
  const third = await claimWith(reopened, "DH-101", "pink owl");
  assert.equal(third.ok, false);
  assert.equal(third.locked, true);
  assert.equal(third.attemptsRemaining, 0);

  const afterLock = new VenueStore(DEMO_VENUE, { storage });
  const correct = await claimWith(afterLock, "DH-101", "green turtle");
  assert.equal(correct.ok, false, "correct answer must still be refused after lockout");
  assert.equal(correct.locked, true);
});

test("a failure recorded by another tab is seen by a long-lived store before it verifies", async () => {
  const storage = memoryStorage();
  const longLived = new VenueStore(DEMO_VENUE, { storage });
  const otherTab = new VenueStore(DEMO_VENUE, { storage });
  await claimWith(longLived, "DH-101", "red cat");
  await claimWith(otherTab, "DH-101", "blue dog");
  const third = await claimWith(longLived, "DH-101", "pink owl");
  assert.equal(third.locked, true, "long-lived store must count the other tab's failure");
});

test("attempt state is per candidate and resetDemoVaultState clears it", async () => {
  const storage = memoryStorage();
  const store = new VenueStore(TWO_ITEM_VENUE, { storage });
  for (const answer of ["a1 x", "a2 y", "a3 z"]) await claimWith(store, "DH-101", answer);
  assert.equal((await claimWith(store, "DH-101", "green turtle")).locked, true);

  const other = await claimWith(new VenueStore(TWO_ITEM_VENUE, { storage }), "DH-102", "wrong");
  assert.equal(other.locked, false);
  assert.equal(other.attemptsRemaining, 2);

  store.resetDemoVaultState();
  const fresh = new VenueStore(TWO_ITEM_VENUE, { storage });
  const ok = await claimWith(fresh, "DH-101", "green turtle");
  assert.equal(ok.ok, true, "reset must reopen the locked candidate");
});

test("persisted attempt records ignore malformed JSON and non-integer counters", async () => {
  const storage = memoryStorage();
  const key = new VenueStore(DEMO_VENUE, { storage }).attemptsStorageKey;

  storage.setItem(key, '{"DH-101":{"attempts":"999","locked":"yes"}}');
  let state = new VenueStore(DEMO_VENUE, { storage }).getAttemptState("DH-101");
  assert.deepEqual({ attempts: state.attempts, locked: state.locked }, { attempts: 0, locked: false });

  storage.setItem(key, "not json");
  state = new VenueStore(DEMO_VENUE, { storage }).getAttemptState("DH-101");
  assert.deepEqual({ attempts: state.attempts, locked: state.locked }, { attempts: 0, locked: false });

  storage.setItem(key, '[{"attempts":3}]');
  state = new VenueStore(DEMO_VENUE, { storage }).getAttemptState("DH-101");
  assert.equal(state.locked, false);
});

test("attempt records stay free of claimant PII and answers", async () => {
  const storage = memoryStorage();
  const store = new VenueStore(DEMO_VENUE, { storage });
  await claimWith(store, "DH-101", "red cat");
  const raw = storage.getItem(store.attemptsStorageKey);
  assert.ok(raw, "attempts must be written to origin storage");
  for (const leak of ["Test User", "test@example.com", "red cat", "turtle"]) {
    assert.ok(!raw.includes(leak), `attempt record leaked "${leak}"`);
  }
});

test("getPublicInfo reports lockout persistence mode honestly", () => {
  assert.equal(new VenueStore(DEMO_VENUE, { storage: memoryStorage() }).getPublicInfo().lockoutPersistence, "origin-storage");
  assert.equal(new VenueStore(DEMO_VENUE, { storage: null }).getPublicInfo().lockoutPersistence, "memory");
});
