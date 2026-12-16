// The hero hides the route list behind one button whose label is computed from the venues, so it
// stays true as venues join and still says what is happening while the list is closed.
import test from "node:test";
import assert from "node:assert/strict";
import { routeSummary } from "../../sites/blanc/js/route-summary.js";

const v = (status) => ({ venueId: status, status });

test("idle route counts the places", () => {
  assert.deepEqual(routeSummary([v("idle"), v("idle"), v("idle")]), { label: "Checks 3 places", tone: "idle" });
  assert.deepEqual(routeSummary([v("idle")]), { label: "Checks 1 place", tone: "idle" });
});

test("a running search says so", () => {
  assert.deepEqual(routeSummary([v("checking"), v("no_match"), v("idle")]), { label: "Checking 3 places", tone: "busy" });
  assert.equal(routeSummary([v("awaiting_consent"), v("idle")]).tone, "busy");
});

test("a match is named before anything else", () => {
  assert.deepEqual(routeSummary([v("matched"), v("checking"), v("verified")]), { label: "Found at 2 places", tone: "found" });
  assert.deepEqual(routeSummary([v("matched"), v("no_match")]), { label: "Found at 1 place", tone: "found" });
});

test("no venues or bad input still gives a label", () => {
  assert.deepEqual(routeSummary([]), { label: "No places yet", tone: "idle" });
  assert.deepEqual(routeSummary(undefined), { label: "No places yet", tone: "idle" });
});
