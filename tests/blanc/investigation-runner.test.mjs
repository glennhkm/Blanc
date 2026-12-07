import test from "node:test";
import assert from "node:assert/strict";
import {
  runInvestigation,
  sanitizeCandidates,
  shouldOfferFlightRights,
  MAX_CANDIDATES_PER_VENUE,
} from "../../sites/blanc/js/investigation-runner.js";
import { VENUES } from "../../sites/blanc/js/blanc-config.js";

const ARGS = Object.freeze({ category: "backpack", color: "gray", date: "2026-12-02" });
const PREVIEW = Object.freeze({ outboundText: "Check lost gray backpack around 2026-12-02", charCount: 42, strippedTypes: [] });

const candidate = (id, extra = {}) => ({
  candidateId: id,
  venueDesk: "Lobby Concierge Desk",
  foundDate: "2026-12-02",
  matchConfidence: "high",
  challengePrompt: "What small charm is clipped inside the front pocket?",
  ...extra,
});

const noMatch = (venueId) => ({ ok: true, venueId, matched: false, candidateCount: 0, candidates: [] });
const match = (venueId, candidates) => ({ ok: true, venueId, matched: true, candidateCount: candidates.length, candidates });

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function baseOptions(overrides = {}) {
  const updates = [];
  return {
    updates,
    options: {
      venues: VENUES,
      args: ARGS,
      preview: PREVIEW,
      askConsent: async (venues) => venues.map((v) => v.venueId),
      search: async (venue) => noMatch(venue.venueId),
      onUpdate: (venueId, status, payload) => updates.push([venueId, status, payload]),
      signal: new AbortController().signal,
      ...overrides,
    },
  };
}

test("unticked venues are never searched and end declined; consent sees every venue and the exact preview", async () => {
  const searched = [];
  let consentArgs = null;
  const { options, updates } = baseOptions({
    askConsent: async (venues, preview) => {
      consentArgs = { ids: venues.map((v) => v.venueId), preview };
      return ["alderfield_airport", "windbell_grand"];
    },
    search: async (venue) => {
      searched.push(venue.venueId);
      return venue.venueId === "windbell_grand" ? match("windbell_grand", [candidate("WG-204")]) : noMatch(venue.venueId);
    },
  });

  const result = await runInvestigation(options);

  assert.deepEqual(consentArgs.ids, VENUES.map((v) => v.venueId));
  assert.equal(consentArgs.preview, PREVIEW);
  assert.deepEqual(searched.sort(), ["alderfield_airport", "windbell_grand"]);
  assert.deepEqual(result.declined, ["larkspur_air"]);
  assert.deepEqual(result.checked.sort(), ["alderfield_airport", "windbell_grand"]);
  assert.equal(result.cancelled, false);
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].venue.venueId, "windbell_grand");
  assert.equal(result.matches[0].candidate.candidateId, "WG-204");
  assert.ok(updates.some(([id, s]) => id === "larkspur_air" && s === "declined"));
  assert.ok(!updates.some(([id, s]) => id === "larkspur_air" && s === "checking"));
});

test("approved searches start concurrently", async () => {
  const pending = new Map();
  const started = [];
  const { options } = baseOptions({
    search: (venue) => {
      started.push(venue.venueId);
      const d = deferred();
      pending.set(venue.venueId, d);
      return d.promise;
    },
  });

  const run = runInvestigation(options);
  await new Promise((r) => setImmediate(r));
  assert.equal(started.length, 3, "all three searches must start before any resolves");
  for (const [id, d] of pending) d.resolve(noMatch(id));
  const result = await run;
  assert.equal(result.checked.length, 3);
});

test("a venue answering as a different venue is an error and its candidates are dropped", async () => {
  const { options, updates } = baseOptions({
    search: async (venue) =>
      venue.venueId === "larkspur_air" ? match("windbell_grand", [candidate("WG-204")]) : noMatch(venue.venueId),
  });
  const result = await runInvestigation(options);
  assert.equal(result.matches.length, 0);
  assert.deepEqual(result.errors, [{ venueId: "larkspur_air", reason: "Venue answered as a different venue." }]);
  assert.ok(updates.some(([id, s]) => id === "larkspur_air" && s === "error"));
});

test("candidates are allow-listed, length-checked and capped", () => {
  const leaky = candidate("WG-204", {
    secretTokenGroups: [["green"], ["turtle"]],
    internalDescription: "Gray backpack with green turtle",
    staffNotes: "Found in lobby",
  });
  const [clean] = sanitizeCandidates([leaky]);
  assert.deepEqual(Object.keys(clean).sort(), ["candidateId", "challengePrompt", "foundDate", "matchConfidence", "venueDesk"]);
  assert.ok(!JSON.stringify(clean).includes("turtle"));

  assert.equal(sanitizeCandidates([candidate("X".repeat(33))]).length, 0, "id over 32 chars");
  assert.equal(sanitizeCandidates([candidate("WG-1", { venueDesk: "d".repeat(121) })]).length, 0, "desk over 120");
  assert.equal(sanitizeCandidates([candidate("WG-1", { challengePrompt: "p".repeat(201) })]).length, 0, "prompt over 200");
  assert.equal(sanitizeCandidates([candidate("")]).length, 0, "empty id");
  assert.equal(sanitizeCandidates([candidate("WG-1", { foundDate: 20261202 })]).length, 0, "non-string field");
  assert.equal(sanitizeCandidates([null, "x", [], candidate("WG-1")]).length, 1, "junk entries skipped");
  assert.deepEqual(sanitizeCandidates("not an array"), []);

  const many = Array.from({ length: 9 }, (_, i) => candidate(`WG-${200 + i}`));
  assert.equal(MAX_CANDIDATES_PER_VENUE, 5);
  assert.equal(sanitizeCandidates(many).length, 5);
});

test("a match whose candidates are all invalid is an error, not a silent no-match", async () => {
  const { options } = baseOptions({
    search: async (venue) =>
      venue.venueId === "windbell_grand"
        ? match("windbell_grand", [candidate("X".repeat(40))])
        : noMatch(venue.venueId),
  });
  const result = await runInvestigation(options);
  assert.equal(result.matches.length, 0);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].venueId, "windbell_grand");
});

test("a throwing or refusing venue errors alone; the others still complete", async () => {
  const { options } = baseOptions({
    search: async (venue) => {
      if (venue.venueId === "alderfield_airport") throw new Error("bridge timeout");
      if (venue.venueId === "larkspur_air") return { ok: false, reason: "Venue offline" };
      return match("windbell_grand", [candidate("WG-204")]);
    },
  });
  const result = await runInvestigation(options);
  assert.equal(result.matches.length, 1);
  assert.deepEqual(
    result.errors.sort((a, b) => a.venueId.localeCompare(b.venueId)),
    [
      { venueId: "alderfield_airport", reason: "bridge timeout" },
      { venueId: "larkspur_air", reason: "Venue offline" },
    ]
  );
});

test("abort mid-flight resolves cancelled and emits no further updates", async () => {
  const controller = new AbortController();
  const pending = [];
  const { options, updates } = baseOptions({
    signal: controller.signal,
    search: (venue) => {
      const d = deferred();
      pending.push([venue.venueId, d]);
      return d.promise;
    },
  });
  const run = runInvestigation(options);
  await new Promise((r) => setImmediate(r));
  const before = updates.length;
  controller.abort();
  const result = await run;
  for (const [id, d] of pending) d.resolve(match(id, [candidate("WG-204")]));
  await new Promise((r) => setImmediate(r));
  assert.equal(result.cancelled, true);
  assert.equal(updates.length, before, "no updates after abort");
});

test("abort while the consent card is open contacts nobody", async () => {
  const controller = new AbortController();
  const searched = [];
  const { options } = baseOptions({
    signal: controller.signal,
    askConsent: async (venues) => {
      controller.abort();
      return venues.map((v) => v.venueId);
    },
    search: async (venue) => {
      searched.push(venue.venueId);
      return noMatch(venue.venueId);
    },
  });
  const result = await runInvestigation(options);
  assert.equal(result.cancelled, true);
  assert.deepEqual(searched, []);
});

test("cancelling the consent card (non-array answer) declines everyone", async () => {
  const searched = [];
  const { options } = baseOptions({
    askConsent: async () => null,
    search: async (venue) => {
      searched.push(venue.venueId);
      return noMatch(venue.venueId);
    },
  });
  const result = await runInvestigation(options);
  assert.deepEqual(searched, []);
  assert.equal(result.declined.length, 3);
  assert.equal(result.offerFlightRights, false);
});

test("consent answers naming unknown venues are ignored", async () => {
  const searched = [];
  const { options } = baseOptions({
    askConsent: async () => ["evil_venue", "windbell_grand"],
    search: async (venue) => {
      searched.push(venue.venueId);
      return noMatch(venue.venueId);
    },
  });
  await runInvestigation(options);
  assert.deepEqual(searched, ["windbell_grand"]);
});

test("offerFlightRights only when nothing matched, the airline was checked with no match, and it is a bag", async () => {
  const run = async (args, search, approve) => {
    const { options } = baseOptions({
      args,
      search,
      ...(approve ? { askConsent: async () => approve } : {}),
    });
    return (await runInvestigation(options)).offerFlightRights;
  };
  const suitcase = { ...ARGS, category: "luggage", color: "red" };
  const none = async (v) => noMatch(v.venueId);
  assert.equal(await run(suitcase, none), true);
  assert.equal(await run(ARGS, none), true, "backpack counts as a bag");
  assert.equal(await run({ ...ARGS, category: "electronics" }, none), false);
  assert.equal(await run(suitcase, none, ["alderfield_airport", "windbell_grand"]), false, "airline not checked");
  assert.equal(
    await run(suitcase, async (v) => (v.venueId === "windbell_grand" ? match("windbell_grand", [candidate("WG-1")]) : noMatch(v.venueId))),
    false,
    "something matched"
  );
});

test("shouldOfferFlightRights is the single shared rule", () => {
  const s = (larkspur, others = "no_match") => [
    { venueId: "alderfield_airport", status: others },
    { venueId: "larkspur_air", status: larkspur },
  ];
  assert.equal(shouldOfferFlightRights({ category: "luggage", statuses: s("no_match") }), true);
  assert.equal(shouldOfferFlightRights({ category: "luggage", statuses: s("checking") }), false, "still pending");
  assert.equal(shouldOfferFlightRights({ category: "luggage", statuses: s("no_match", "verified") }), false);
  assert.equal(shouldOfferFlightRights({ category: "luggage", statuses: s("error") }), false);
  assert.equal(shouldOfferFlightRights({ category: "luggage", statuses: [] }), false);
  assert.equal(shouldOfferFlightRights({}), false);
});
