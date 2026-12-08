// search_route: Blanc's deterministic fan-out when a venue asks it to check the rest of the route.
import test from "node:test";
import assert from "node:assert/strict";
import {
  searchRoute,
  SEARCH_ROUTE_SCHEMA,
  ROUTE_CALLER_ORIGINS,
} from "../../sites/blanc/js/route-search.js";

const ALDERFIELD = "http://127.0.0.1:8081";
const LARKSPUR = "http://[::1]:8082";
const WINDBELL = "http://127.0.0.1:8083";
const NOW = () => new Date("2026-12-07T10:00:00Z");
const BACKPACK = { category: "backpack", color: "gray", date: "2026-12-02", keywords: "canvas laptop" };

function reply(venueId, candidates = null) {
  return candidates
    ? { ok: true, venueId, matched: true, candidateCount: candidates.length, candidates }
    : { ok: true, venueId, matched: false, candidateCount: 0, candidates: [] };
}

const WG204 = {
  candidateId: "WG-204",
  venueDesk: "Lobby Concierge",
  foundDate: "2026-12-02",
  matchConfidence: "possible",
  challengePrompt: "What color and animal is the charm in the front pocket?",
};

function fakeSearch(byVenue = {}) {
  const calls = [];
  const search = async (venue, args) => {
    calls.push({ venueId: venue.venueId, args });
    const f = byVenue[venue.venueId];
    return typeof f === "function" ? f(venue, args) : f ?? reply(venue.venueId);
  };
  return { search, calls };
}

test("excludes the calling venue", async () => {
  const { search, calls } = fakeSearch({ windbell_grand: reply("windbell_grand", [WG204]) });
  const res = await searchRoute(BACKPACK, { callerOrigin: LARKSPUR, search, now: NOW });
  assert.equal(res.ok, true);
  assert.deepEqual(calls.map((c) => c.venueId).sort(), ["alderfield_airport", "windbell_grand"]);
  assert.deepEqual(res.results.map((r) => r.venueId), ["alderfield_airport", "windbell_grand"]);
  assert.equal(res.checkedAt, "2026-12-07T10:00:00.000Z");
});

test("each venue caller searches the other two", async () => {
  const own = { [ALDERFIELD]: "alderfield_airport", [LARKSPUR]: "larkspur_air", [WINDBELL]: "windbell_grand" };
  for (const [origin, venueId] of Object.entries(own)) {
    const { search, calls } = fakeSearch();
    const res = await searchRoute(BACKPACK, { callerOrigin: origin, search, now: NOW });
    assert.equal(res.ok, true, origin);
    assert.equal(calls.length, 2, origin);
    assert.ok(!calls.some((c) => c.venueId === venueId), origin);
    assert.ok(!res.results.some((r) => r.venueId === venueId), origin);
  }
});

test("unknown caller is refused", async () => {
  for (const callerOrigin of ["https://evil.example", "http://localhost:8080", "", undefined]) {
    const { search, calls } = fakeSearch();
    const res = await searchRoute(BACKPACK, { callerOrigin, search, now: NOW });
    assert.equal(res.ok, false, String(callerOrigin));
    assert.ok(res.reason);
    assert.equal(calls.length, 0);
  }
});

test("honors a venues subset and ignores the caller and unknown ids", async () => {
  const { search, calls } = fakeSearch();
  const res = await searchRoute(
    { ...BACKPACK, venues: ["windbell_grand", "larkspur_air", "nope"] },
    { callerOrigin: LARKSPUR, search, now: NOW }
  );
  assert.equal(res.ok, true);
  assert.deepEqual(calls.map((c) => c.venueId), ["windbell_grand"]);

  const none = fakeSearch();
  const empty = await searchRoute({ ...BACKPACK, venues: ["larkspur_air"] }, { callerOrigin: LARKSPUR, search: none.search, now: NOW });
  assert.equal(empty.ok, false);
  assert.equal(none.calls.length, 0);
});

test("strips personal details and caps at 140", async () => {
  const { search, calls } = fakeSearch();
  const res = await searchRoute(
    { ...BACKPACK, keywords: "call me 0812-3456-7890 rina@example.com laptop sticker" },
    { callerOrigin: LARKSPUR, search, now: NOW }
  );
  assert.equal(res.ok, true);
  assert.ok(!res.searchedText.includes("0812"));
  assert.ok(!res.searchedText.includes("rina@example.com"));
  assert.ok(res.strippedTypes.length > 0);
  assert.ok(res.searchedText.length <= 140);
  for (const c of calls) {
    const sent = JSON.stringify(c.args);
    assert.ok(!sent.includes("0812") && !sent.includes("rina@example.com"), sent);
  }
});

test("maps payloads to the public shape only", async () => {
  const leaky = { ...WG204, secretAnswer: "green turtle", internalNote: "staff only" };
  const { search } = fakeSearch({ windbell_grand: { ...reply("windbell_grand", [leaky]), pickupPhone: "x", vaultDump: [1] } });
  const res = await searchRoute(BACKPACK, { callerOrigin: LARKSPUR, search, now: NOW });
  const wg = res.results.find((r) => r.venueId === "windbell_grand");
  assert.equal(wg.status, "matched");
  assert.equal(wg.candidates[0].candidateId, "WG-204");
  assert.equal(wg.candidates[0].challengePrompt, WG204.challengePrompt);
  assert.equal(wg.venueName, "Windbell Grand Hotel");
  assert.equal(wg.venueType, "hotel");
  assert.equal(wg.pageUrl, "http://127.0.0.1:8083/");
  const text = JSON.stringify(res);
  for (const leak of ["green turtle", "staff only", "pickupPhone", "vaultDump", "secretAnswer", "internalNote"]) {
    assert.ok(!text.includes(leak), leak);
  }
});

test("no match maps to no_match", async () => {
  const { search } = fakeSearch();
  const res = await searchRoute(BACKPACK, { callerOrigin: LARKSPUR, search, now: NOW });
  for (const r of res.results) {
    assert.equal(r.status, "no_match");
    assert.equal(r.candidates, undefined);
  }
});

test("slow or failing venue becomes unreachable, others still answer", async () => {
  const { search } = fakeSearch({
    alderfield_airport: () => new Promise(() => {}),
    windbell_grand: reply("windbell_grand", [WG204]),
  });
  const t0 = Date.now();
  const res = await searchRoute(BACKPACK, { callerOrigin: LARKSPUR, search, timeoutMs: 50, now: NOW });
  assert.ok(Date.now() - t0 < 1000);
  const by = Object.fromEntries(res.results.map((r) => [r.venueId, r.status]));
  assert.deepEqual(by, { alderfield_airport: "unreachable", windbell_grand: "matched" });

  const broken = fakeSearch({
    alderfield_airport: async () => { throw new Error("bridge down"); },
    windbell_grand: { ok: true, venueId: "someone_else", matched: false },
  });
  const res2 = await searchRoute(BACKPACK, { callerOrigin: LARKSPUR, search: broken.search, now: NOW });
  assert.deepEqual(res2.results.map((r) => r.status), ["unreachable", "unreachable"]);
});

test("rejects invalid input", async () => {
  for (const bad of [
    { ...BACKPACK, category: "spaceship" },
    { ...BACKPACK, date: "02-12-2026" },
    { ...BACKPACK, color: "" },
    null,
  ]) {
    const { search, calls } = fakeSearch();
    const res = await searchRoute(bad, { callerOrigin: LARKSPUR, search, now: NOW });
    assert.equal(res.ok, false, JSON.stringify(bad));
    assert.ok(res.reason);
    assert.equal(calls.length, 0);
  }
});

test("ROUTE_CALLER_ORIGINS is exactly the three venue origins", () => {
  assert.deepEqual([...ROUTE_CALLER_ORIGINS], [ALDERFIELD, LARKSPUR, WINDBELL]);
  assert.ok(!ROUTE_CALLER_ORIGINS.includes("*"));
});

test("schema uses only runtime-supported keywords and names the venues", () => {
  const text = JSON.stringify(SEARCH_ROUTE_SCHEMA);
  assert.ok(!text.includes('"pattern"'));
  assert.equal(SEARCH_ROUTE_SCHEMA.additionalProperties, false);
  assert.deepEqual(SEARCH_ROUTE_SCHEMA.required, ["category", "color"]);
  assert.deepEqual(SEARCH_ROUTE_SCHEMA.properties.venues.items.enum, ["alderfield_airport", "larkspur_air", "windbell_grand"]);
});
