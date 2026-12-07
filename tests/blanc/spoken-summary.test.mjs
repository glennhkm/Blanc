import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSpokenSummary,
  MAX_SPOKEN_CHARS,
  readAloudPreference,
  saveReadAloudPreference,
  shouldSpeak,
} from "../../sites/blanc/js/spoken-summary.js";
import { VENUES, DEMO_SCENARIOS } from "../../sites/blanc/js/blanc-config.js";

const venue = (id) => VENUES.find((v) => v.venueId === id);
const SECRET_CANDIDATE = Object.freeze({
  candidateId: "WG-204",
  venueDesk: "Lobby Concierge Desk",
  foundDate: "2026-12-02",
  matchConfidence: "high",
  challengePrompt: "What color and animal is the keychain? (green turtle)",
});

const result = (overrides = {}) => ({
  cancelled: false,
  matches: [],
  checked: VENUES.map((v) => v.venueId),
  declined: [],
  errors: [],
  offerFlightRights: false,
  ...overrides,
});

const BACKPACK = { color: "gray", category: "backpack" };

test("one match reads the exact friendly sentence", () => {
  const text = buildSpokenSummary(
    result({ matches: [{ venue: venue("windbell_grand"), candidate: SECRET_CANDIDATE }] }),
    BACKPACK
  );
  assert.equal(
    text,
    "Good news. Windbell Grand Hotel may have your gray backpack. Tap Verify to answer their question in their own window."
  );
});

test("several candidates at one venue still name that venue once", () => {
  const v = venue("alderfield_airport");
  const text = buildSpokenSummary(
    result({ matches: [{ venue: v, candidate: SECRET_CANDIDATE }, { venue: v, candidate: { ...SECRET_CANDIDATE, candidateId: "AF-1" } }] }),
    { color: "black", category: "electronics" }
  );
  assert.match(text, /^Good news\. Alderfield Airport may have your black device\./);
});

test("matches at two venues are both named; three or more are counted", () => {
  const two = buildSpokenSummary(
    result({
      matches: [
        { venue: venue("alderfield_airport"), candidate: SECRET_CANDIDATE },
        { venue: venue("larkspur_air"), candidate: SECRET_CANDIDATE },
      ],
    }),
    BACKPACK
  );
  assert.match(two, /Alderfield Airport and Larkspur Air may have your gray backpack/);
  const three = buildSpokenSummary(
    result({ matches: VENUES.map((v) => ({ venue: v, candidate: SECRET_CANDIDATE })) }),
    BACKPACK
  );
  assert.match(three, /3 places may have your gray backpack/);
});

test("no match with the FlightRights offer mentions FlightRights Desk", () => {
  const text = buildSpokenSummary(result({ offerFlightRights: true }), { color: "red", category: "luggage" });
  assert.match(text, /FlightRights Desk/);
  assert.match(text, /red bag/);
});

test("no match without the offer says so plainly", () => {
  const text = buildSpokenSummary(result(), BACKPACK);
  assert.match(text, /No venue/i);
  assert.doesNotMatch(text, /FlightRights/);
});

test("unreachable venues are mentioned; nothing sent and cancelled cases are handled", () => {
  assert.match(
    buildSpokenSummary(result({ errors: [{ venueId: "larkspur_air", reason: "x" }] }), BACKPACK),
    /could not be reached/i
  );
  assert.match(buildSpokenSummary(result({ checked: [], declined: ["a"] }), BACKPACK), /no venue was contacted/i);
  assert.equal(buildSpokenSummary(result({ cancelled: true }), BACKPACK), "");
  assert.equal(buildSpokenSummary(null, BACKPACK), "");
});

test("never speaks candidate secrets or private vault values, and stays within 220 characters", () => {
  assert.equal(MAX_SPOKEN_CHARS, 220);
  const scenarios = DEMO_SCENARIOS.map((s) => s.samplePrivateVault);
  const outputs = [
    buildSpokenSummary(result({ matches: [{ venue: venue("windbell_grand"), candidate: SECRET_CANDIDATE }] }), BACKPACK),
    buildSpokenSummary(
      result({
        matches: VENUES.map((v) => ({ venue: v, candidate: SECRET_CANDIDATE })),
        errors: [{ venueId: "x", reason: "y" }],
      }),
      { color: "a".repeat(200), category: "backpack" }
    ),
    buildSpokenSummary(result({ offerFlightRights: true, errors: [{ venueId: "x", reason: "y" }] }), BACKPACK),
  ];
  for (const text of outputs) {
    assert.ok(text.length <= 220, `${text.length}: ${text}`);
    for (const secret of ["turtle", "WG-204", "Lobby Concierge", "keychain"]) assert.ok(!text.includes(secret), secret);
    for (const vault of scenarios) for (const value of Object.values(vault)) assert.ok(!text.includes(value));
  }
});

function memoryStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
}

test("read-aloud preference defaults to on, persists, and survives broken storage", () => {
  assert.equal(readAloudPreference(memoryStorage()), true);
  const s = memoryStorage();
  saveReadAloudPreference(s, false);
  assert.equal(readAloudPreference(s), false);
  saveReadAloudPreference(s, true);
  assert.equal(readAloudPreference(s), true);
  const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
  assert.equal(readAloudPreference(broken), true);
  assert.doesNotThrow(() => saveReadAloudPreference(broken, false));
  assert.equal(readAloudPreference(null), true);
});

test("speech happens only for mic reports, with the toggle on, in a browser that can speak", () => {
  assert.equal(shouldSpeak({ fromVoice: true, enabled: true, canSpeak: true }), true);
  assert.equal(shouldSpeak({ fromVoice: false, enabled: true, canSpeak: true }), false);
  assert.equal(shouldSpeak({ fromVoice: true, enabled: false, canSpeak: true }), false);
  assert.equal(shouldSpeak({ fromVoice: true, enabled: true, canSpeak: false }), false);
  assert.equal(shouldSpeak({}), false);
});
