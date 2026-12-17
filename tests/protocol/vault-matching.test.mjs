// Tiered blind matching: exact attributes give "high", near misses (color family, a category
// travelers often confuse, a date a few days off) give "possible", and replies are ranked and capped.
import test from "node:test";
import assert from "node:assert/strict";
import {
  searchVault,
  searchCategoriesFor,
  colorFamiliesOf,
  MAX_SEARCH_CANDIDATES,
  DATE_TOLERANCE_DAYS,
  DATE_HIGH_AFTER_DAYS,
} from "../../shared/protocol/vault-engine.js";

function item(id, over = {}) {
  return {
    candidateId: id,
    category: "backpack",
    colors: ["gray"],
    keywords: ["canvas"],
    foundDate: "2026-12-02",
    venueDesk: "Desk",
    challengePrompt: "What charm?",
    secretTokenGroups: [["frog"]],
    ...over,
  };
}

const ids = (res) => res.candidates.map((c) => c.candidateId);
const conf = (res, id) => res.candidates.find((c) => c.candidateId === id)?.matchConfidence;

test("date rule: 2 days of slack before the loss, high up to 7 days after it", () => {
  assert.equal(DATE_TOLERANCE_DAYS, 2);
  assert.equal(DATE_HIGH_AFTER_DAYS, 7);
  assert.equal(MAX_SEARCH_CANDIDATES, 5);
});

test("colorFamiliesOf maps shades to their family and ignores non-colors", () => {
  assert.deepEqual(colorFamiliesOf("navy"), ["blue"]);
  assert.deepEqual(colorFamiliesOf("Grey"), ["gray"]);
  assert.deepEqual(colorFamiliesOf("burgundy"), ["red"]);
  assert.deepEqual(colorFamiliesOf("tan").sort(), ["beige", "brown"]);
  assert.deepEqual(colorFamiliesOf("leather"), []);
});

test("a shade of the same family matches as possible, never high", () => {
  const vault = [item("A", { colors: ["navy"], keywords: ["canvas"] })];
  const res = searchVault(vault, { category: "backpack", color: "blue", keywords: "canvas" });
  assert.deepEqual(ids(res), ["A"]);
  assert.equal(conf(res, "A"), "possible");

  const shadeToShade = searchVault([item("B", { colors: ["cobalt"] })], { category: "backpack", color: "navy" });
  assert.deepEqual(ids(shadeToShade), ["B"]);
});

test("a color from another family never matches", () => {
  const res = searchVault([item("A", { colors: ["navy"] })], { category: "backpack", color: "red" });
  assert.equal(res.matched, false);
  assert.deepEqual(res.candidates, []);
});

test("searchCategoriesFor lists the category first, then the ones travelers confuse it with", () => {
  assert.deepEqual(searchCategoriesFor("backpack"), ["backpack", "luggage"]);
  assert.deepEqual(searchCategoriesFor("Luggage"), ["luggage", "backpack"]);
  assert.deepEqual(searchCategoriesFor("wallet"), ["wallet", "documents"]);
  assert.deepEqual(searchCategoriesFor("clothing"), ["clothing", "accessory"]);
  assert.deepEqual(searchCategoriesFor("electronics"), ["electronics"]);
  assert.deepEqual(searchCategoriesFor("   "), []);
});

test("a related category matches as possible; an unrelated one never does", () => {
  const vault = [item("BAG", { category: "backpack", colors: ["gray"], keywords: ["canvas"] })];
  const related = searchVault(vault, { category: "luggage", color: "gray", keywords: "canvas" });
  assert.deepEqual(ids(related), ["BAG"]);
  assert.equal(conf(related, "BAG"), "possible");

  const unrelated = searchVault(vault, { category: "electronics", color: "gray" });
  assert.equal(unrelated.matched, false);
});

test("an item found up to 2 days before the loss date can still be high", () => {
  const q = { category: "backpack", color: "gray", date: "2026-12-02", keywords: "canvas" };
  assert.equal(conf(searchVault([item("A", { foundDate: "2026-12-02" })], q), "A"), "high");
  assert.equal(conf(searchVault([item("A", { foundDate: "2026-11-30" })], q), "A"), "high");
});

test("an item found more than 2 days before the loss date never matches", () => {
  const q = { category: "backpack", color: "gray", date: "2026-12-02", keywords: "canvas" };
  assert.equal(searchVault([item("A", { foundDate: "2026-11-29" })], q).matched, false);
  assert.equal(searchVault([item("A", { foundDate: "2026-10-02" })], q).matched, false);
});

test("an item found up to 7 days after the loss date can be high", () => {
  const q = { category: "backpack", color: "gray", date: "2026-12-02", keywords: "canvas" };
  assert.equal(conf(searchVault([item("A", { foundDate: "2026-12-04" })], q), "A"), "high");
  assert.equal(conf(searchVault([item("A", { foundDate: "2026-12-09" })], q), "A"), "high");
});

test("an item found more than 7 days after the loss date still matches, as possible", () => {
  const q = { category: "backpack", color: "gray", date: "2026-12-02", keywords: "canvas" };
  assert.equal(conf(searchVault([item("A", { foundDate: "2026-12-10" })], q), "A"), "possible");
  assert.equal(conf(searchVault([item("A", { foundDate: "2026-12-30" })], q), "A"), "possible");
  assert.equal(conf(searchVault([item("A", { foundDate: "2027-03-01" })], q), "A"), "possible");
});

test("without a date, an item's found date never excludes it", () => {
  const res = searchVault([item("A", { foundDate: "2025-01-01" })], { category: "backpack", color: "gray", keywords: "canvas" });
  assert.equal(conf(res, "A"), "high");
});

test("among equal matches, the one found nearer the loss date ranks first", () => {
  const vault = [item("LATE", { foundDate: "2026-12-20" }), item("SOON", { foundDate: "2026-12-12" })];
  const res = searchVault(vault, { category: "backpack", color: "gray", date: "2026-12-02", keywords: "canvas" });
  assert.deepEqual(ids(res), ["SOON", "LATE"]);
});

test("high needs exact category, exact color, a close or absent date and a shared keyword", () => {
  const vault = [item("A")];
  assert.equal(conf(searchVault(vault, { category: "backpack", color: "gray", keywords: "canvas" }), "A"), "high");
  assert.equal(conf(searchVault(vault, { category: "backpack", color: "gray", keywords: "leather" }), "A"), "possible");
  assert.equal(conf(searchVault(vault, { category: "backpack", color: "gray" }), "A"), "possible");
});

test("replies are ranked: high first, then exact color, exact category, nearer date, then id", () => {
  const vault = [
    item("FAMILY", { colors: ["charcoal"] }), // gray family, exact category
    item("RELATED", { category: "luggage" }), // exact color, related category
    item("FAR", { foundDate: "2026-12-12" }), // exact everything, found 10 days after
    item("HIGH"), // exact everything, close date, keyword
    item("NEAR-B", { keywords: ["leather"] }), // exact, no keyword
    item("NEAR-A", { keywords: ["leather"] }),
  ];
  const res = searchVault(vault, { category: "backpack", color: "gray", date: "2026-12-02", keywords: "canvas" });
  assert.deepEqual(ids(res).slice(0, 1), ["HIGH"]);
  assert.deepEqual(ids(res), ["HIGH", "NEAR-A", "NEAR-B", "FAR", "RELATED"]);
  assert.equal(res.candidates.length, MAX_SEARCH_CANDIDATES);
  assert.ok(!ids(res).includes("FAMILY"), "the weakest match is the one cut by the cap");
});

test("a reply carries at most 5 candidates and candidateCount counts only what is sent", () => {
  const vault = Array.from({ length: 9 }, (_, i) => item(`X-${i}`));
  const res = searchVault(vault, { category: "backpack", color: "gray" });
  assert.equal(res.candidates.length, 5);
  assert.equal(res.candidateCount, 5);
  assert.equal(res.matched, true);
});

test("widened matching still returns only the five public fields", () => {
  const vault = [item("A", { colors: ["navy"], internalDescription: "frog charm", staffNotes: "room 12" })];
  const res = searchVault(vault, { category: "backpack", color: "blue" });
  assert.deepEqual(Object.keys(res.candidates[0]).sort(), [
    "candidateId", "challengePrompt", "foundDate", "matchConfidence", "venueDesk",
  ]);
  assert.ok(!JSON.stringify(res).includes("frog"));
});
