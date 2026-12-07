import test from "node:test";
import assert from "node:assert/strict";
import { parseVoiceReport } from "../../sites/blanc/js/voice-parser.js";

const TODAY = new Date(2026, 11, 5, 15, 30); // Sat 5 Dec 2026

test("earbuds at security yesterday → electronics, black, relative date, airport hint", () => {
  const r = parseVoiceReport("I left my black earbuds at security yesterday", { today: TODAY });
  assert.equal(r.category, "electronics");
  assert.equal(r.color, "black");
  assert.equal(r.date, "2026-12-04");
  assert.equal(r.dateText, "yesterday");
  assert.equal(r.dateRule, "relative");
  assert.deepEqual(r.venueHints, ["alderfield_airport"]);
});

test("grey rucksack on the plane, seat 14A, December second → airline hint", () => {
  const r = parseVoiceReport("grey rucksack on the plane, seat 14A, December second", { today: TODAY });
  assert.equal(r.category, "backpack");
  assert.equal(r.color, "gray");
  assert.equal(r.date, "2026-12-02");
  assert.equal(r.dateRule, "month-day");
  assert.deepEqual(r.venueHints, ["larkspur_air"]);
});

test("email is stripped and suitcase is still understood", () => {
  const r = parseVoiceReport("my email is a@b.com and I lost a red suitcase", { today: TODAY });
  assert.ok(!r.transcript.includes("a@b.com"));
  assert.equal(r.category, "luggage");
  assert.equal(r.color, "red");
});

test("several places spoken → several hints, in route order", () => {
  const r = parseVoiceReport(
    "I lost my grey canvas backpack yesterday, either on the plane or at my hotel",
    { today: TODAY }
  );
  assert.deepEqual(r.venueHints, ["larkspur_air", "windbell_grand"]);
});

test("venue names, flight numbers and hotel words map to venue ids", () => {
  const cases = [
    ["Left it at Alderfield gate B14", ["alderfield_airport"]],
    ["flight LK408, overhead bin", ["larkspur_air"]],
    ["on LK-212 last night", ["larkspur_air"]],
    ["in my room at the Windbell", ["windbell_grand"]],
    ["on the hotel shuttle", ["windbell_grand"]],
    ["at the checkpoint, then in the lobby", ["alderfield_airport", "windbell_grand"]],
  ];
  for (const [text, hints] of cases) {
    assert.deepEqual(parseVoiceReport(text, { today: TODAY }).venueHints, hints, text);
  }
});

test("no place words → no hints (check every stop); words inside other words do not count", () => {
  assert.deepEqual(parseVoiceReport("black wallet", { today: TODAY }).venueHints, []);
  assert.deepEqual(parseVoiceReport("left it in the restroom near the gateway shop", { today: TODAY }).venueHints, []);
});

test("no date spoken → empty date fields", () => {
  const r = parseVoiceReport("blue umbrella", { today: TODAY });
  assert.equal(r.date, "");
  assert.equal(r.dateText, "");
  assert.equal(r.dateRule, "");
});

test("dates are read from the PII-stripped transcript, never from stripped data", () => {
  const r = parseVoiceReport("call me on +62-812-3456-7890, lost a red suitcase on 2026-12-02", { today: TODAY });
  assert.equal(r.date, "2026-12-02");
  assert.ok(!r.dateText.includes("812"));
});

test("parseVoiceReport still works without options (defaults today to now)", () => {
  const r = parseVoiceReport("black earbuds");
  assert.equal(r.category, "electronics");
  assert.ok(Array.isArray(r.venueHints));
});

test("every venue hint id is a real configured venue", async () => {
  const { VENUES } = await import("../../sites/blanc/js/blanc-config.js");
  const ids = new Set(VENUES.map((v) => v.venueId));
  const r = parseVoiceReport("airport gate, then the plane, then the hotel lobby", { today: TODAY });
  assert.equal(r.venueHints.length, 3);
  for (const id of r.venueHints) assert.ok(ids.has(id), id);
  assert.deepEqual(r.venueHints, VENUES.map((v) => v.venueId), "hints follow route order");
});

test("describeCategory gives a natural noun phrase with the right article", async () => {
  const { describeCategory } = await import("../../sites/blanc/js/voice-parser.js");
  assert.equal(describeCategory("luggage"), "a piece of luggage");
  assert.equal(describeCategory("electronics"), "an electronic item");
  assert.equal(describeCategory("accessory"), "an accessory");
  assert.equal(describeCategory("backpack"), "a backpack");
  assert.equal(describeCategory("documents"), "a document");
  assert.equal(describeCategory("clothing"), "a clothing item");
  assert.equal(describeCategory("nonsense"), "an item");
});

// --- Bahasa Indonesia (mapped to the same canonical English values) ---

test("Glenn's live sentence: payung … berwarna navy → accessory, navy, umbrella", () => {
  const r = parseVoiceReport("payung saya hilang di bali berwarna navy", { today: TODAY });
  assert.equal(r.category, "accessory");
  assert.equal(r.color, "navy");
  assert.ok(r.keywords.split(" ").includes("umbrella"), r.keywords);
});

test("Indonesian backpack, color, date and airport hint", () => {
  const r = parseVoiceReport("tas ransel abu-abu saya tertinggal di bandara kemarin", { today: TODAY });
  assert.equal(r.category, "backpack");
  assert.equal(r.color, "gray");
  assert.equal(r.date, "2026-12-04");
  assert.deepEqual(r.venueHints, ["alderfield_airport"]);
});

test("biru dongker is navy, not blue; pesawat hints the airline", () => {
  const r = parseVoiceReport("koper biru dongker hilang di pesawat LK-408", { today: TODAY });
  assert.equal(r.category, "luggage");
  assert.equal(r.color, "navy");
  assert.ok(r.venueHints.includes("larkspur_air"));
});

test("dompet kulit cokelat di lobi hotel → wallet, brown, leather, hotel hint", () => {
  const r = parseVoiceReport("dompet kulit cokelat di lobi hotel", { today: TODAY });
  assert.equal(r.category, "wallet");
  assert.equal(r.color, "brown");
  assert.ok(r.keywords.split(" ").includes("leather"), r.keywords);
  assert.deepEqual(r.venueHints, ["windbell_grand"]);
});

test("'jam 3' is a time, not a watch; merah muda is pink, not red", () => {
  const r = parseVoiceReport("jam 3 sore saya kehilangan ponsel", { today: TODAY });
  assert.equal(r.category, "electronics");
  const p = parseVoiceReport("syal merah muda", { today: TODAY });
  assert.equal(p.category, "clothing");
  assert.equal(p.color, "pink");
});

test("Indonesian words never reach the outbound venue text", async () => {
  const { sanitizeOutboundQuery } = await import("../../shared/protocol/privacy-guard.js");
  const r = parseVoiceReport("payung lipat saya hilang di bali berwarna navy kemarin", { today: TODAY });
  const out = sanitizeOutboundQuery({ category: r.category, color: r.color, date: r.date, keywords: r.keywords });
  assert.match(out.outboundText, /umbrella/);
  assert.match(out.outboundText, /navy/);
  for (const word of ["payung", "lipat", "hilang", "bali", "kemarin", "saya"]) {
    assert.doesNotMatch(out.outboundText.toLowerCase(), new RegExp(`\\b${word}\\b`), word);
  }
});

test("kacamata hitam means sunglasses, not a black item", () => {
  const r = parseVoiceReport("kacamata hitam saya hilang", { today: TODAY });
  assert.equal(r.category, "accessory");
  assert.equal(r.color, "");
  assert.ok(r.keywords.split(" ").includes("sunglasses"), r.keywords);
  assert.equal(parseVoiceReport("kacamata hitam merah", { today: TODAY }).color, "red");
});
