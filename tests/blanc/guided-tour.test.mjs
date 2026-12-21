// The guided tour never fakes a result: it only moves when the real page reports a real event.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { TOUR, createTour, nextPhase, tourView } from "../../sites/blanc/js/guided-tour.js";
import { DEMO_SCENARIOS } from "../../sites/blanc/js/blanc-config.js";
import { SEED as WINDBELL } from "../../db/seed/windbell.mjs";
import { verifyChallenge } from "../../sites/blanc/protocol/vault-engine.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const walk = (...events) => events.reduce((phase, e) => nextPhase(phase, typeof e === "string" ? { type: e } : e), "off");
const match = { type: "matched", venueId: TOUR.venueId, candidateId: TOUR.candidateId };

test("the happy path is five phases over four numbered steps", () => {
  assert.equal(walk("start"), "report");
  assert.equal(walk("start", "sent"), "asking");
  assert.equal(walk("start", "sent", "consent"), "consent");
  assert.equal(walk("start", "sent", "consent", "allowed"), "searching");
  assert.equal(walk("start", "sent", "consent", "allowed", match), "claim");
  assert.equal(walk("start", "sent", "consent", "allowed", match, "claim-open"), "window");
  assert.equal(walk("start", "sent", "consent", "allowed", match, "claim-open", "receipt"), "receipt");
  const steps = ["report", "asking", "consent", "searching", "claim", "window", "receipt"].map((p) => tourView(p).step);
  assert.deepEqual(steps, [1, 1, 2, 2, 3, 3, 4]);
});

test("events that are not next change nothing", () => {
  assert.equal(walk("start", "receipt"), "report");
  assert.equal(walk("start", "sent", match), "asking");
  assert.equal(walk("consent"), "off");
  const wrong = { type: "matched", venueId: "alderfield_airport", candidateId: "AF-102" };
  assert.equal(walk("start", "sent", "consent", "allowed", wrong), "searching");
});

test("every dead end says what happened and offers a way on", () => {
  const ends = {
    "no-search": walk("start", "sent", "turn-ended"),
    declined: walk("start", "sent", "consent", "declined"),
    "no-match": walk("start", "sent", "consent", "allowed", "search-ended"),
    refused: walk("start", "sent", "consent", "allowed", match, "claim-open", "claim-failed"),
  };
  for (const [phase, reached] of Object.entries(ends)) {
    assert.equal(reached, phase);
    assert.ok(tourView(phase).text.length > 10, phase);
    assert.ok(tourView(phase).actions.length > 0, phase);
  }
  assert.equal(nextPhase("no-search", { type: "sent" }), "asking");
  assert.equal(nextPhase("no-search", { type: "consent" }), "consent", "a late search still counts");
  assert.equal(nextPhase("declined", { type: "sent" }), "asking");
  assert.equal(nextPhase("no-match", { type: "sent" }), "asking");
  assert.equal(nextPhase("refused", { type: "claim-open" }), "window");
});

test("the search ending after a match, or an AI turn ending later, keeps the claim step", () => {
  assert.equal(nextPhase("claim", { type: "search-ended" }), "claim");
  assert.equal(nextPhase("claim", { type: "turn-ended" }), "claim");
  assert.equal(nextPhase("consent", { type: "turn-ended" }), "consent");
});

test("the visitor's own report, New and End tour stop the tour from any phase", () => {
  for (const phase of ["report", "consent", "claim", "window", "receipt", "refused"]) {
    for (const type of ["own-report", "reset", "end"]) assert.equal(nextPhase(phase, { type }), "off", `${phase} ${type}`);
  }
});

test("the tour's sample and answer are real: the vault's own check accepts them", async () => {
  const scenario = DEMO_SCENARIOS.find((s) => s.id === TOUR.scenarioId);
  assert.deepEqual({ ...scenario.hintFor }, { venueId: TOUR.venueId, candidateId: TOUR.candidateId });
  const item = WINDBELL.items.find((i) => i.candidateId === TOUR.candidateId);
  const verdict = await verifyChallenge(item, TOUR.answer, { attempts: 0, locked: false });
  assert.equal(verdict.ok, true);
  assert.ok(tourView("claim").text.includes(TOUR.answer));
  assert.ok(tourView("window").text.includes(TOUR.answer));
});

test("createTour renders only on a phase change and ignores events while off", () => {
  const seen = [];
  const tour = createTour({ render: (phase) => seen.push(phase) });
  tour.event("consent");
  tour.event("start");
  tour.event("receipt");
  tour.event("sent");
  assert.deepEqual(seen, ["report", "asking"]);
  assert.equal(tour.phase, "asking");
  assert.equal(tour.active, true);
  tour.event("end");
  assert.equal(tour.active, false);
});

test("the page has a labelled tour region and a start button", async () => {
  const html = await readFile(path.join(ROOT, "sites/blanc/index.html"), "utf8");
  assert.match(html, /<button[^>]*id="tour-start-btn"[^>]*>\s*Take the tour\s*<\/button>/);
  const region = html.match(/<section[^>]*id="tour-bar"[^>]*>/)?.[0] || "";
  assert.match(region, /aria-label="Guided tour"/);
  assert.match(region, /\bhidden\b/);
  assert.match(html, /id="tour-text"[^>]*aria-live="polite"/);
});
