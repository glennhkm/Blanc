import test from "node:test";
import assert from "node:assert/strict";
import { parseSpokenDate, isValidCalendarDate } from "../../sites/blanc/js/date-parser.js";

// Saturday 5 December 2026, local calendar day.
const TODAY = new Date(2026, 11, 5, 15, 30);

const CASES = [
  ["on 2026-12-02", "2026-12-02", "iso"],
  ["yesterday", "2026-12-04", "relative"],
  ["the day before yesterday", "2026-12-03", "relative"],
  ["earlier today", "2026-12-05", "relative"],
  ["this morning", "2026-12-05", "relative"],
  ["tonight", "2026-12-05", "relative"],
  ["last night", "2026-12-04", "relative"],
  ["three days ago", "2026-12-02", "relative"],
  ["3 days ago", "2026-12-02", "relative"],
  ["a week ago", "2026-11-28", "relative"],
  ["two weeks ago", "2026-11-21", "relative"],
  ["last wednesday", "2026-12-02", "weekday"],
  ["on wednesday", "2026-12-02", "weekday"],
  ["last saturday", "2026-11-28", "weekday"],
  ["December 2nd", "2026-12-02", "month-day"],
  ["dec 2", "2026-12-02", "month-day"],
  ["2 December", "2026-12-02", "month-day"],
  ["the 2nd of December", "2026-12-02", "month-day"],
  ["December second", "2026-12-02", "month-day"],
  ["on the second of december", "2026-12-02", "month-day"],
  ["November twenty-first", "2026-11-21", "month-day"],
  ["november thirtieth", "2026-11-30", "month-day"],
  ["December 2, 2026", "2026-12-02", "month-day"],
  ["December 20", "2025-12-20", "month-day"],
];

for (const [input, iso, rule] of CASES) {
  test(`parseSpokenDate("${input}") → ${iso} (${rule})`, () => {
    const r = parseSpokenDate(input, TODAY);
    assert.equal(r.iso, iso);
    assert.equal(r.rule, rule);
    assert.ok(r.matchedText.length > 0, "matchedText must name the phrase that was read");
    assert.ok(input.toLowerCase().includes(r.matchedText.toLowerCase()), "matchedText must come from the input");
  });
}

const REJECTED = [
  ["February 30", "invalid calendar date"],
  ["my flight LK408 on the 4th", "bare day without month is ambiguous"],
  ["call me at 2026 1202", "not a date"],
  ["400 days ago", "lookback capped at 365"],
  ["2027-01-15", "future ISO date"],
  ["December 20, 2026", "explicit future year is not rolled back"],
  ["I may have left it in March", "month without a day"],
  ["", "empty"],
];

for (const [input, why] of REJECTED) {
  test(`parseSpokenDate("${input}") → "" (${why})`, () => {
    const r = parseSpokenDate(input, TODAY);
    assert.equal(r.iso, "");
    assert.equal(r.rule, "");
  });
}

test("parseSpokenDate tolerates non-string input and defaults today to now", () => {
  assert.equal(parseSpokenDate(undefined).iso, "");
  assert.equal(parseSpokenDate(null, TODAY).iso, "");
  assert.match(parseSpokenDate("today").iso, /^\d{4}-\d{2}-\d{2}$/);
});

test("the day before yesterday is not read as yesterday", () => {
  assert.equal(parseSpokenDate("I think it was the day before yesterday, not yesterday", TODAY).iso, "2026-12-03");
});

test("relative dates cross month and year boundaries", () => {
  const jan2 = new Date(2027, 0, 2, 9, 0);
  assert.equal(parseSpokenDate("three days ago", jan2).iso, "2026-12-30");
  assert.equal(parseSpokenDate("December 31st", jan2).iso, "2026-12-31");
});

test("isValidCalendarDate accepts real dates only", () => {
  assert.equal(isValidCalendarDate("2026-12-02"), true);
  assert.equal(isValidCalendarDate("2028-02-29"), true);
  assert.equal(isValidCalendarDate("2026-02-29"), false);
  assert.equal(isValidCalendarDate("2026-13-01"), false);
  assert.equal(isValidCalendarDate("26-12-02"), false);
  assert.equal(isValidCalendarDate(undefined), false);
});

test("describeDateReading says how a spoken date was read, and stays quiet for typed ISO dates", async () => {
  const { describeDateReading } = await import("../../sites/blanc/js/date-parser.js");
  assert.equal(
    describeDateReading(parseSpokenDate("yesterday", TODAY)),
    "I read “yesterday” as Fri 4 Dec 2026."
  );
  assert.equal(
    describeDateReading(parseSpokenDate("December 20", TODAY)),
    "I read “December 20” as Sat 20 Dec 2025."
  );
  assert.equal(describeDateReading(parseSpokenDate("2026-12-02", TODAY)), "");
  assert.equal(describeDateReading(parseSpokenDate("on the 4th", TODAY)), "");
  assert.equal(describeDateReading(null), "");
});

// --- Bahasa Indonesia ---
const ID_CASES = [
  ["kemarin", "2026-12-04", "relative"],
  ["hilang kemarin lusa", "2026-12-03", "relative"],
  ["hari ini", "2026-12-05", "relative"],
  ["tadi pagi di bandara", "2026-12-05", "relative"],
  ["3 hari yang lalu", "2026-12-02", "relative"],
  ["dua minggu lalu", "2026-11-21", "relative"],
  ["hari Senin", "2026-11-30", "weekday"],
  ["Senin lalu", "2026-11-30", "weekday"],
  ["hari Minggu", "2026-11-29", "weekday"],
  ["Sabtu lalu", "2026-11-28", "weekday"],
  ["tanggal 2 Desember", "2026-12-02", "month-day"],
  ["2 Des 2026", "2026-12-02", "month-day"],
  ["20 Desember", "2025-12-20", "month-day"],
  ["Desember 2", "2026-12-02", "month-day"],
];

for (const [input, iso, rule] of ID_CASES) {
  test(`Indonesian "${input}" → ${iso} (${rule})`, () => {
    const r = parseSpokenDate(input, TODAY);
    assert.equal(r.iso, iso);
    assert.equal(r.rule, rule);
    assert.ok(r.matchedText.length > 0);
  });
}

for (const vague of ["minggu lalu", "minggu ini", "jam 3 sore", "beberapa hari lalu"]) {
  test(`Indonesian "${vague}" is too vague → no date`, () => {
    assert.equal(parseSpokenDate(vague, TODAY).iso, "");
  });
}
