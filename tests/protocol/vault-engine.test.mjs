import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_CHALLENGE_ATTEMPTS,
  normalizeText,
  searchVault,
  verifyChallenge,
  createClaimReceipt,
  verifyClaimReceipt,
} from "../../shared/protocol/vault-engine.js";

const SAMPLE_ITEMS = [
  {
    candidateId: "WG-204",
    category: "backpack",
    colors: ["gray", "grey", "charcoal"],
    keywords: ["canvas", "laptop", "daypack"],
    foundDate: "2026-12-02",
    venueDesk: "Windbell Grand Lobby Concierge",
    challengePrompt: "What small charm or keychain is clipped inside the front zippered pocket?",
    secretTokenGroups: [["turtle", "tortoise"], ["green", "emerald"]],
    internalDescription: "Charcoal canvas backpack containing silver laptop and green turtle keychain",
    staffNotes: "Found near lounge sofa by staff Adi",
  },
  {
    candidateId: "WG-209",
    category: "electronics",
    colors: ["black"],
    keywords: ["headphones", "over-ear", "case"],
    foundDate: "2026-11-20",
    venueDesk: "Windbell Grand Lobby Concierge",
    challengePrompt: "What sticker is placed inside the headphone carrying case?",
    secretTokenGroups: [["rocket", "spaceship"]],
    internalDescription: "Black wireless headphones with red rocket sticker inside lid",
    staffNotes: "Found in Room 412",
  },
];

test("normalizeText lowercases, removes punctuation, and collapses whitespace", () => {
  assert.equal(normalizeText("  Green, TURTLE!! Key-Chain  "), "green turtle key chain");
});

test("searchVault matches gray backpack within +-2 days and NEVER leaks secret or internal fields", () => {
  const result = searchVault(SAMPLE_ITEMS, {
    category: "backpack",
    color: "Grey",
    date: "2026-12-03",
    keywords: "laptop",
  });

  assert.equal(result.matched, true);
  assert.equal(result.candidateCount, 1);
  assert.equal(result.candidates[0].candidateId, "WG-204");
  assert.equal(result.candidates[0].matchConfidence, "high");
  assert.equal(
    result.candidates[0].challengePrompt,
    "What small charm or keychain is clipped inside the front zippered pocket?"
  );

  const serialized = JSON.stringify(result).toLowerCase();
  assert.ok(!serialized.includes("turtle"), "secret answer token leaked");
  assert.ok(!serialized.includes("green"), "secret color token leaked");
  assert.ok(!serialized.includes("staff adi"), "internal staff notes leaked");
  assert.ok(!serialized.includes("secretTokenGroups".toLowerCase()), "secret schema key leaked");
});

test("searchVault returns matched false when the item was found well before the loss date", () => {
  const result = searchVault(SAMPLE_ITEMS, {
    category: "electronics",
    color: "black",
    date: "2026-12-03",
  });
  assert.equal(result.matched, false);
  assert.equal(result.candidateCount, 0);
  assert.deepEqual(result.candidates, []);
});

test("verifyChallenge accepts matching secret tokens regardless of case or extra words", () => {
  const state = { attempts: 0, locked: false };
  const res = verifyChallenge(
    SAMPLE_ITEMS[0],
    "There is a small GREEN turtle keychain clipped inside!",
    state
  );
  assert.equal(res.ok, true);
  assert.equal(res.locked, false);
  assert.match(res.claimCode, /^BLC-WG-204-[A-Z0-9]{6}$/);
});

test("verifyChallenge rejects wrong answers and locks out after 3 failed attempts", () => {
  const state = { attempts: 0, locked: false };
  assert.equal(MAX_CHALLENGE_ATTEMPTS, 3);

  const r1 = verifyChallenge(SAMPLE_ITEMS[0], "red car keychain", state);
  assert.equal(r1.ok, false);
  assert.equal(r1.locked, false);
  assert.equal(r1.attemptsRemaining, 2);

  const r2 = verifyChallenge(SAMPLE_ITEMS[0], "blue bear charm", state);
  assert.equal(r2.ok, false);
  assert.equal(r2.locked, false);
  assert.equal(r2.attemptsRemaining, 1);

  const r3 = verifyChallenge(SAMPLE_ITEMS[0], "yellow star", state);
  assert.equal(r3.ok, false);
  assert.equal(r3.locked, true);
  assert.equal(r3.attemptsRemaining, 0);

  // Even the right answer must be refused once locked
  const r4 = verifyChallenge(SAMPLE_ITEMS[0], "green turtle", state);
  assert.equal(r4.ok, false);
  assert.equal(r4.locked, true);
});

test("createClaimReceipt produces verifiable SHA-256 digest and detects 1-byte tampering", async () => {
  const receipt = await createClaimReceipt({
    claimCode: "BLC-WG-204-AB12CD",
    candidateId: "WG-204",
    venueId: "windbell_grand",
    venueName: "Windbell Grand Hotel",
    pickupDesk: "Lobby Concierge Desk",
    pickupHours: "06:00-23:00 daily",
    issuedAt: "2026-12-03T07:00:00.000Z",
  });

  assert.equal(receipt.version, 1);
  assert.match(receipt.receiptHash, /^[a-f0-9]{64}$/);
  assert.equal("fullName" in receipt.payload, false);
  assert.equal("email" in receipt.payload, false);

  const checkValid = await verifyClaimReceipt(receipt);
  assert.equal(checkValid.valid, true);

  const tampered = structuredClone(receipt);
  tampered.payload.claimCode = "BLC-WG-204-AB12CE";
  const checkTampered = await verifyClaimReceipt(tampered);
  assert.equal(checkTampered.valid, false);
});

test("verifyChallenge blocks dictionary stuffing over 160 chars or 24 words without leaking match", () => {
  const state = { attempts: 0, locked: false };

  const tooManyWords =
    "red blue green yellow orange purple pink brown black white gray silver gold cat dog bird fish bear star moon sun tree car boat turtle";
  const rWords = verifyChallenge(SAMPLE_ITEMS[0], tooManyWords, state);
  assert.equal(rWords.ok, false);
  assert.equal(rWords.locked, false);
  assert.equal(rWords.attemptsRemaining, MAX_CHALLENGE_ATTEMPTS);
  assert.match(rWords.reason, /max 24 words \/ 160 characters/i);
  assert.equal(state.attempts, 0);

  const tooLongChars = `green turtle ${"a".repeat(160)}`;
  const rChars = verifyChallenge(SAMPLE_ITEMS[0], tooLongChars, state);
  assert.equal(rChars.ok, false);
  assert.equal(rChars.locked, false);
  assert.equal(rChars.attemptsRemaining, MAX_CHALLENGE_ATTEMPTS);
  assert.match(rChars.reason, /max 24 words \/ 160 characters/i);
  assert.equal(state.attempts, 0);
});

test("verifyChallenge normalizes malformed attemptState.attempts and enforces lockout", () => {
  const malformedStates = [
    { attempts: NaN, locked: false },
    { attempts: -5, locked: false },
    { attempts: undefined, locked: false },
    { attempts: "0", locked: false },
  ];

  for (const state of malformedStates) {
    const r1 = verifyChallenge(SAMPLE_ITEMS[0], "wrong answer", state);
    assert.equal(r1.ok, false);
    assert.equal(state.attempts, 1);
    assert.equal(r1.attemptsRemaining, 2);
  }
});

test("verifyChallenge uses word-boundary matching for multi-word synonyms and guards malformed groups", () => {
  const multiWordItem = {
    candidateId: "WG-301",
    secretTokenGroups: [["red car"]],
  };
  const state = { attempts: 0, locked: false };

  const falsePositive = verifyChallenge(multiWordItem, "bored carpet", state);
  assert.equal(falsePositive.ok, false);
  assert.equal(state.attempts, 1);

  const genuine = verifyChallenge(multiWordItem, "a small red car charm", state);
  assert.equal(genuine.ok, true);
  assert.match(genuine.claimCode, /^BLC-WG-301-[A-Z0-9]{6}$/);

  const malformedGroupItem = {
    candidateId: "WG-302",
    secretTokenGroups: [null, [""]],
  };
  const badRes = verifyChallenge(malformedGroupItem, "anything", { attempts: 0, locked: false });
  assert.equal(badRes.ok, false);
});

test("searchVault matches hyphenated/multi-word colors & keywords and ignores invalid items or empty category", () => {
  const items = [
    null,
    "invalid",
    {
      candidateId: "WG-401",
      category: "electronics",
      colors: ["navy-blue", "matte black"],
      keywords: ["over-ear", "noise-canceling"],
      foundDate: "2026-12-02",
      venueDesk: "Concierge",
      challengePrompt: "What sticker is inside?",
      secretTokenGroups: [["rocket"]],
    },
  ];

  const matched = searchVault(items, {
    category: "electronics",
    color: "blue",
    date: "2026-12-03",
    keywords: "over-ear",
  });
  assert.equal(matched.matched, true);
  assert.equal(matched.candidateCount, 1);
  assert.equal(matched.candidates[0].matchConfidence, "high");

  const emptyCat = searchVault(items, { category: "   ", color: "blue" });
  assert.equal(emptyCat.matched, false);
  assert.equal(emptyCat.candidateCount, 0);
});

test("searchVault rejects invalid calendar rollover dates like 2026-02-31", () => {
  const items = [
    {
      candidateId: "WG-402",
      category: "backpack",
      colors: ["black"],
      keywords: ["canvas"],
      foundDate: "2026-03-03",
      venueDesk: "Concierge",
      challengePrompt: "What charm?",
      secretTokenGroups: [["star"]],
    },
  ];

  // 2026-02-31 would silently roll over to 2026-03-03 under naive Date.UTC
  const res = searchVault(items, {
    category: "backpack",
    color: "black",
    date: "2026-02-31",
  });
  assert.equal(res.matched, false);
  assert.equal(res.candidateCount, 0);
});

test("verifyClaimReceipt strictly rejects extra injected fields, missing issuedAt, and non-string fields", async () => {
  const validReceipt = await createClaimReceipt({
    claimCode: "BLC-WG-204-AB12CD",
    candidateId: "WG-204",
    venueId: "windbell_grand",
    venueName: "Windbell Grand Hotel",
    pickupDesk: "Lobby Concierge Desk",
    pickupHours: "06:00-23:00 daily",
    issuedAt: "2026-12-03T07:00:00.000Z",
  });

  // Extra injected field (even with original valid hash of the 7 canonical fields)
  const injected = structuredClone(validReceipt);
  injected.payload.email = "attacker@example.com";
  assert.equal((await verifyClaimReceipt(injected)).valid, false);

  // Missing issuedAt
  const missingIssuedAt = structuredClone(validReceipt);
  delete missingIssuedAt.payload.issuedAt;
  assert.equal((await verifyClaimReceipt(missingIssuedAt)).valid, false);

  // Empty string field
  const emptyField = structuredClone(validReceipt);
  emptyField.payload.pickupDesk = "   ";
  assert.equal((await verifyClaimReceipt(emptyField)).valid, false);

  // Non-string field
  const nonStringField = structuredClone(validReceipt);
  nonStringField.payload.candidateId = 204;
  assert.equal((await verifyClaimReceipt(nonStringField)).valid, false);
});

// One attempt is one guess: an answer that lists alternatives never passes, even when one of them is right.
const UMBRELLA = {
  candidateId: "AF-104",
  title: "Navy folding umbrella",
  colors: ["navy"],
  keywords: ["umbrella", "compact"],
  challengePrompt: "What wooden animal shape is carved on the umbrella handle?",
  secretTokenGroups: [["duck", "mallard"]],
  internalDescription: "Compact navy folding umbrella with carved wooden duck handle",
};

test("a list of guesses is refused, costs an attempt and reads like any wrong answer", () => {
  const wrong = verifyChallenge(UMBRELLA, "fox", { attempts: 0, locked: false });
  for (const list of ["cat duck owl", "duck, or an owl or a fox", "dog cat bear lion fox owl duck penguin tiger wolf frog"]) {
    const state = { attempts: 0, locked: false };
    const res = verifyChallenge(UMBRELLA, list, state);
    assert.equal(state.attempts, 1, list);
    assert.deepEqual(res, wrong, `${list}: the reply must not hint that one word was right`);
  }
});

test("an owner may answer in a full sentence, repeat the question and add one detail", () => {
  for (const answer of [
    "duck",
    "It's a duck!",
    "I think it was a small wooden mallard duck, carved on the handle of my navy umbrella",
    "a duck with a beak",
  ]) {
    assert.equal(verifyChallenge(UMBRELLA, answer, { attempts: 0, locked: false }).ok, true, answer);
  }
});

test("a wrong answer tells the claimant to give one short answer", () => {
  assert.match(verifyChallenge(UMBRELLA, "fox", { attempts: 0, locked: false }).reason, /one short answer/i);
});

test("when the question asks for a color, the item's own color is a guess too", () => {
  const charger = {
    candidateId: "WG-205",
    title: "White USB-C laptop charger",
    colors: ["white"],
    challengePrompt: "What colored tape is wrapped around the cable plug?",
    secretTokenGroups: [["orange", "tangerine"]],
    internalDescription: "White USB-C laptop charger with orange electrical tape on plug",
  };
  const ask = (answer) => verifyChallenge(charger, answer, { attempts: 0, locked: false }).ok;
  assert.equal(ask("orange black white"), false);
  assert.equal(ask("orange tape on my white charger"), true);
});

test("a shape whose synonym is also a color name does not make other colors count as guesses", () => {
  const passport = {
    candidateId: "AF-105",
    title: "Burgundy passport cover",
    colors: ["burgundy"],
    challengePrompt: "What gold emblem is embossed on the front of the passport cover?",
    secretTokenGroups: [["compass", "rose"]],
    internalDescription: "Burgundy leather passport cover with gold compass rose",
  };
  assert.equal(verifyChallenge(passport, "Burgundy leather cover with a gold compass", { attempts: 0, locked: false }).ok, true);
});
