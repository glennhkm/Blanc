import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_CONSENT_CHARS,
  createPrivateVault,
  sanitizeOutboundQuery,
} from "../../shared/protocol/privacy-guard.js";

test("createPrivateVault keeps raw PII private and exposes only masked status in snapshot", () => {
  const vault = createPrivateVault({
    fullName: "Rina Pratama",
    email: "rina@example.com",
    phone: "+62-812-3456-7890",
    idNumber: "A9876543",
    secretDetails: "Green turtle keychain inside front pocket",
  });

  const snap = vault.snapshot();
  assert.equal(snap.policy, "deny-by-default");
  assert.deepEqual(snap.forwardedToPeers, []);
  assert.equal(snap.lockedFieldCount, 5);
  assert.equal(snap.fields.fullName, true);
  assert.equal(snap.fields.email, true);
  assert.equal(snap.fields.phone, true);
  assert.equal(snap.fields.idNumber, true);
  assert.equal(snap.fields.secretDetails, true);

  const serialized = JSON.stringify(snap);
  assert.ok(!serialized.includes("Rina"));
  assert.ok(!serialized.includes("rina@example.com"));
  assert.ok(!serialized.includes("812"));
  assert.ok(!serialized.includes("A9876543"));
  assert.ok(!serialized.includes("turtle"));
});

test("createPrivateVault supports partial update, ignores unknown keys, and clears all fields", () => {
  const vault = createPrivateVault({ fullName: "Rina Pratama" });
  assert.equal(vault.snapshot().lockedFieldCount, 1);

  const updated = vault.update({
    email: "rina@example.com",
    unknownSecret: "should-be-ignored",
    __proto__: { polluted: true },
  });
  assert.equal(updated.lockedFieldCount, 2);
  assert.equal(updated.fields.fullName, true);
  assert.equal(updated.fields.email, true);
  assert.equal(updated.fields.phone, false);
  assert.equal(Object.hasOwn(updated.fields, "unknownSecret"), false);
  assert.ok(!JSON.stringify(updated).includes("rina@example.com"));
  assert.ok(!JSON.stringify(updated).includes("should-be-ignored"));

  const cleared = vault.clear();
  assert.equal(cleared.lockedFieldCount, 0);
  assert.deepEqual(cleared.fields, {
    fullName: false,
    email: false,
    phone: false,
    idNumber: false,
    secretDetails: false,
  });
});

test("sanitizeOutboundQuery strips emails, phones, and ID numbers and stays within 140 chars", () => {
  assert.equal(MAX_CONSENT_CHARS, 140);

  const res = sanitizeOutboundQuery({
    category: "backpack",
    color: "gray",
    date: "2026-12-02",
    keywords: "canvas laptop rina@example.com +62 812-3456-7890 passport P1234567",
  });

  assert.equal(res.withinConsentLimit, true);
  assert.ok(res.charCount <= 140);
  assert.ok(!res.outboundText.includes("rina@example.com"));
  assert.ok(!res.outboundText.includes("812"));
  assert.ok(!res.outboundText.includes("P1234567"));
  assert.ok(res.strippedTypes.includes("email"));
  assert.ok(res.strippedTypes.includes("phone"));
  assert.ok(res.strippedTypes.includes("id_number"));
  assert.ok(res.outboundText.includes("gray"));
  assert.ok(res.outboundText.includes("backpack"));
  assert.ok(res.outboundText.includes("2026-12-02"));
});

test("sanitizeOutboundQuery strips PII from color, category, and date with deduplicated strippedTypes", () => {
  const res = sanitizeOutboundQuery({
    category: "backpack rina@example.com",
    color: "gray +62-812-3456-7890",
    date: "2026-12-02 passport P1234567 bob@example.com",
    keywords: "canvas +62 812-9999-0000",
  });

  assert.equal(res.outboundText, "Check lost gray backpack around 2026-12-02 (canvas)");
  assert.equal(
    res.strippedTypes.length,
    new Set(res.strippedTypes).size,
    "strippedTypes must be deduplicated"
  );
  assert.deepEqual(new Set(res.strippedTypes), new Set(["email", "id_number", "phone"]));
});

test("sanitizeOutboundQuery preserves valid ISO dates without false-positive phone stripping", () => {
  const res = sanitizeOutboundQuery({
    category: "wallet",
    color: "black",
    date: "2026-12-02",
    keywords: "lost on 2026-12-02 near gate 4",
  });

  assert.equal(res.outboundText, "Check lost black wallet around 2026-12-02 (lost on 2026-12-02 near gate 4)");
  assert.deepEqual(res.strippedTypes, []);
});

test("sanitizeOutboundQuery strips 16-digit NIK, labeled numeric passport, parenthesized and compact phones", () => {
  const nikOnly = sanitizeOutboundQuery({
    category: "pouch",
    keywords: "NIK 3174012345678901",
  });
  assert.deepEqual(nikOnly.strippedTypes, ["id_number"]);
  assert.ok(!nikOnly.outboundText.includes("3174012345678901"));

  const res = sanitizeOutboundQuery({
    category: "pouch",
    color: "olive",
    date: "2026-12-02",
    keywords: "NIK 3174012345678901 passport: 123456789 (021) 555-1234 call 5551234",
  });

  assert.ok(!res.outboundText.includes("3174012345678901"));
  assert.ok(!res.outboundText.includes("123456789"));
  assert.ok(!res.outboundText.includes("021"));
  assert.ok(!res.outboundText.includes("555-1234"));
  assert.ok(!res.outboundText.includes("5551234"));
  assert.ok(res.strippedTypes.includes("id_number"));
  assert.ok(res.strippedTypes.includes("phone"));
  assert.equal(res.outboundText, "Check lost olive pouch around 2026-12-02 (call)");
});

test("createPrivateVault and sanitizeOutboundQuery handle null, non-object inputs, and whitespace-only date safely", () => {
  const vault = createPrivateVault(null);
  assert.equal(vault.snapshot().lockedFieldCount, 0);
  assert.equal(vault.update(null).lockedFieldCount, 0);
  assert.equal(vault.update("invalid").lockedFieldCount, 0);
  assert.equal(vault.update(["bad"]).lockedFieldCount, 0);

  const fromNull = sanitizeOutboundQuery(null);
  assert.equal(fromNull.outboundText, "");
  assert.equal(fromNull.charCount, 0);
  assert.deepEqual(fromNull.strippedTypes, []);
  assert.equal(fromNull.withinConsentLimit, true);

  const whitespaceDate = sanitizeOutboundQuery({
    category: "keys",
    color: "silver",
    date: "   \t\n  ",
    keywords: "brass ring",
  });
  assert.equal(whitespaceDate.outboundText, "Check lost silver keys (brass ring)");
  assert.ok(!whitespaceDate.outboundText.includes("around"));
});

test("sanitizeOutboundQuery handles exact 140 vs 141 char boundary and lone UTF-16 high surrogates", () => {
  // Base prefix: "Check lost bag (" = 16 chars, ")" = 1 char => 17 chars overhead.
  const exact140 = sanitizeOutboundQuery({
    category: "bag",
    keywords: "a".repeat(140 - 17),
  });
  assert.equal(exact140.charCount, 140);
  assert.equal(exact140.withinConsentLimit, true);
  assert.ok(!exact140.outboundText.endsWith("…"));

  const over141 = sanitizeOutboundQuery({
    category: "bag",
    keywords: "a".repeat(141 - 17),
  });
  assert.equal(over141.charCount, 140);
  assert.equal(over141.withinConsentLimit, true);
  assert.ok(over141.outboundText.endsWith("…"));

  // Place a surrogate-pair emoji ("🐢" = 2 UTF-16 code units) across indices 138-139.
  // Prefix "Check lost bag (" is 16 chars, so 122 "x" puts emoji at index 138..139, followed by "zz)".
  const withEmoji = sanitizeOutboundQuery({
    category: "bag",
    keywords: `${"x".repeat(122)}🐢zz`,
  });
  assert.ok(withEmoji.charCount <= 140);
  assert.equal(withEmoji.withinConsentLimit, true);
  assert.ok(withEmoji.outboundText.endsWith("…"));
  assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(withEmoji.outboundText), false);
});

test("sanitizeOutboundQuery truncates overly long text cleanly and completes quickly on ReDoS-like input", () => {
  const res = sanitizeOutboundQuery({
    category: "luggage",
    color: "navy",
    date: "2026-12-02",
    keywords: "very ".repeat(40) + "long description",
  });

  assert.ok(res.charCount <= 140);
  assert.equal(res.withinConsentLimit, true);

  const start = performance.now();
  const redosRes = sanitizeOutboundQuery({
    category: "bag",
    keywords: "a.".repeat(25000),
  });
  const redosWithAtRes = sanitizeOutboundQuery({
    category: "bag",
    keywords: `${"a.".repeat(25000)}@example`,
  });
  const elapsedMs = performance.now() - start;

  assert.ok(redosRes.charCount <= 140);
  assert.equal(redosRes.withinConsentLimit, true);
  assert.ok(redosWithAtRes.charCount <= 140);
  assert.equal(redosWithAtRes.withinConsentLimit, true);
  assert.ok(elapsedMs < 200, `Expected fast linear completion, got ${elapsedMs.toFixed(1)}ms`);
});

test("sanitizeOutboundQuery strips bare 10-19 digit numeric IDs and 'passport number' labels while preserving ISO dates", () => {
  const bareId = sanitizeOutboundQuery({
    category: "wallet",
    color: "black",
    date: "2026-12-02",
    keywords: "card 1234567890123456 leather",
  });
  assert.ok(!bareId.outboundText.includes("1234567890123456"));
  assert.equal(bareId.sanitizedFields.keywords, "card leather");
  assert.equal(bareId.sanitizedFields.date, "2026-12-02");
  assert.deepEqual(bareId.strippedTypes, ["id_number"]);

  const labeledId = sanitizeOutboundQuery({
    category: "documents",
    color: "navy",
    keywords: "passport number 1234567890123456 cover",
  });
  assert.ok(!labeledId.outboundText.includes("1234567890123456"));
  assert.equal(labeledId.sanitizedFields.keywords, "cover");
  assert.deepEqual(labeledId.strippedTypes, ["id_number"]);

  const e164Phone = sanitizeOutboundQuery({
    category: "backpack",
    color: "gray",
    keywords: "call +6281234567890 canvas",
  });
  assert.ok(!e164Phone.outboundText.includes("6281234567890"));
  assert.ok(!e164Phone.outboundText.includes("+"));
  assert.equal(e164Phone.sanitizedFields.keywords, "call canvas");
  assert.deepEqual(e164Phone.strippedTypes, ["phone"]);
});

test("createPrivateVault.ownerNote returns only the owner's secret detail, for local display", () => {
  const vault = createPrivateVault({
    fullName: "Rina Pratama",
    email: "rina@example.com",
    secretDetails: "  Green turtle keychain  ",
  });
  assert.equal(vault.ownerNote(), "Green turtle keychain");
  assert.ok(!JSON.stringify(vault.snapshot()).includes("turtle"), "snapshot stays masked");
  vault.clear();
  assert.equal(vault.ownerNote(), "");
});

test("createPrivateVault.exportForSlyData returns a frozen copy of non-empty fields only", () => {
  const vault = createPrivateVault({ fullName: "Rina Pratama", email: "", secretDetails: "green turtle" });
  const exported = vault.exportForSlyData();
  assert.deepEqual({ ...exported }, { fullName: "Rina Pratama", secretDetails: "green turtle" });
  assert.equal(Object.isFrozen(exported), true);
  vault.update({ fullName: "Changed" });
  assert.equal(exported.fullName, "Rina Pratama", "export is a copy, not a live view");
  vault.clear();
  assert.deepEqual({ ...vault.exportForSlyData() }, {});
});
