import test from "node:test";
import assert from "node:assert/strict";
import {
  SEARCH_VENUES_SCHEMA,
  buildSearchSummary,
  normalizeSearchArgs,
  withConsentTimeout,
} from "../../sites/blanc/js/ai-search.js";
import { VENUES } from "../../sites/blanc/js/blanc-config.js";

const ALL = ["alderfield_airport", "larkspur_air", "windbell_grand"];

test("normalizeSearchArgs keeps known venues and defaults to all three", () => {
  const some = normalizeSearchArgs({ category: "backpack", color: "gray", venueIds: ["windbell_grand", "evil_venue"] });
  assert.equal(some.ok, true);
  assert.deepEqual(some.venueIds, ["windbell_grand"]);

  const none = normalizeSearchArgs({ category: "backpack", color: "gray" });
  assert.deepEqual(none.venueIds, ALL);
  const onlyUnknown = normalizeSearchArgs({ category: "backpack", color: "gray", venueIds: ["evil_venue"] });
  assert.deepEqual(onlyUnknown.venueIds, ALL);
});

test("normalizeSearchArgs refuses unknown categories and missing color without throwing", () => {
  assert.deepEqual(normalizeSearchArgs({ category: "spaceship", color: "gray" }).field, "category");
  assert.equal(normalizeSearchArgs({ category: "spaceship", color: "gray" }).ok, false);
  assert.equal(normalizeSearchArgs({ category: "backpack", color: "" }).field, "color");
  assert.equal(normalizeSearchArgs(null).ok, false);
});

test("normalizeSearchArgs keeps keywords as given for the sanitizer", () => {
  const out = normalizeSearchArgs({ category: "backpack", color: "gray", date: "2026-12-02", keywords: "canvas jane@example.com" });
  assert.deepEqual(out.report, { category: "backpack", color: "gray", date: "2026-12-02", keywords: "canvas jane@example.com" });
});

test("buildSearchSummary never carries the challenge prompt", () => {
  const venue = VENUES.find((v) => v.venueId === "windbell_grand");
  const summary = buildSearchSummary(
    {
      cancelled: false,
      checked: ALL,
      declined: [],
      errors: [{ venueId: "larkspur_air", reason: "down" }],
      matches: [
        {
          venue,
          candidate: {
            candidateId: "WG-204",
            venueDesk: "Lobby Concierge Desk",
            foundDate: "2026-12-02",
            matchConfidence: "high",
            challengePrompt: "Name the keychain",
          },
        },
      ],
      offerFlightRights: false,
    },
    VENUES,
  );
  assert.equal(summary.status, "done");
  const text = JSON.stringify(summary);
  assert.ok(!text.includes("keychain"));
  assert.ok(!text.includes("challengePrompt"));
  assert.ok(!text.includes("Concierge"));
  const byName = Object.fromEntries(summary.venues.map((v) => [v.name, v]));
  assert.equal(byName["Windbell Grand Hotel"].status, "found");
  assert.equal(byName["Windbell Grand Hotel"].matches[0].candidateId, "WG-204");
  assert.equal(byName["Larkspur Air"].status, "error");
  assert.equal(byName["Alderfield Airport"].status, "not_found");
  assert.equal(summary.offerFlightRights, false);
});

test("buildSearchSummary reports cancelled and nothing sent", () => {
  assert.equal(buildSearchSummary({ cancelled: true, checked: [], declined: [], matches: [] }, VENUES).status, "cancelled");
  const none = buildSearchSummary({ cancelled: false, checked: [], declined: ALL, matches: [], offerFlightRights: false }, VENUES);
  assert.equal(none.status, "nothing_sent");
  assert.ok(none.venues.every((v) => v.status === "skipped"));
  assert.equal(buildSearchSummary(null, VENUES).status, "nothing_sent");
});

test("withConsentTimeout returns waiting_for_consent when the visitor has not answered", async () => {
  const never = new Promise(() => {});
  const out = await withConsentTimeout(never, 60000, { setTimer: (fn) => fn() });
  assert.deepEqual(out, { status: "waiting_for_consent" });
});

test("withConsentTimeout lets a settled search win", async () => {
  const out = await withConsentTimeout(Promise.resolve({ status: "done" }), 60000, { setTimer: () => 0 });
  assert.deepEqual(out, { status: "done" });
});

test("SEARCH_VENUES_SCHEMA uses only runtime keywords", () => {
  const text = JSON.stringify(SEARCH_VENUES_SCHEMA);
  assert.ok(!text.includes("pattern"));
  assert.equal(SEARCH_VENUES_SCHEMA.additionalProperties, false);
  assert.deepEqual(SEARCH_VENUES_SCHEMA.required, ["category", "color"]);
  assert.deepEqual(SEARCH_VENUES_SCHEMA.properties.venueIds.items.enum, ALL);
  assert.equal(SEARCH_VENUES_SCHEMA.properties.venueIds.maxItems, 3);
});

test("normalizeSearchArgs fills a missing date from the visitor's own words", () => {
  const filled = normalizeSearchArgs({ category: "luggage", color: "red" }, { fallbackDate: "2026-12-02" });
  assert.equal(filled.report.date, "2026-12-02");
  const kept = normalizeSearchArgs({ category: "luggage", color: "red", date: "2026-12-01" }, { fallbackDate: "2026-12-02" });
  assert.equal(kept.report.date, "2026-12-01");
  const junk = normalizeSearchArgs({ category: "luggage", color: "red" }, { fallbackDate: "Dec 2" });
  assert.equal(junk.report.date, "");
});

test("normalizeSearchArgs turns an Indonesian color into the English one venues index", () => {
  assert.equal(normalizeSearchArgs({ category: "luggage", color: "merah" }).report.color, "red");
  assert.equal(normalizeSearchArgs({ category: "backpack", color: "abu-abu" }).report.color, "gray");
  assert.equal(normalizeSearchArgs({ category: "backpack", color: "gray" }).report.color, "gray");
  assert.equal(normalizeSearchArgs({ category: "backpack", color: "teal" }).report.color, "teal");
});

test("buildSearchSummary tells the model exactly what was sent", () => {
  const out = buildSearchSummary(
    { cancelled: false, checked: ["larkspur_air"], declined: [], matches: [], offerFlightRights: true },
    VENUES,
    "Check lost red luggage around 2026-12-02",
  );
  assert.equal(out.sent, "Check lost red luggage around 2026-12-02");
  assert.equal(buildSearchSummary({ cancelled: true }, VENUES, "x").sent, undefined);
});
