import test from "node:test";
import assert from "node:assert/strict";
import { createTurnGate } from "../../sites/blanc/js/turn-gate.js";

test("turn gate admits one turn at a time", () => {
  const gate = createTurnGate();
  assert.equal(gate.busy, false);
  assert.equal(gate.tryStart(), true);
  assert.equal(gate.busy, true);
  assert.equal(gate.tryStart(), false);
  gate.end();
  assert.equal(gate.busy, false);
  assert.equal(gate.tryStart(), true);
});

test("turn gate allows one venue search per visitor message", () => {
  const gate = createTurnGate();
  assert.equal(gate.claimSearch(), false, "search_venues only runs inside a live AI turn");
  gate.tryStart();
  assert.equal(gate.claimSearch(), true);
  assert.equal(gate.claimSearch(), false);
  gate.end();
  gate.tryStart();
  assert.equal(gate.claimSearch(), true);
});

test("reset frees the composer and makes the running turn stale", () => {
  const gate = createTurnGate();
  gate.tryStart();
  const old = gate.epoch;
  gate.reset();
  assert.equal(gate.busy, false);
  assert.equal(gate.isCurrent(old), false);
  assert.equal(gate.claimSearch(), false, "a stale turn cannot search after New");
  assert.equal(gate.tryStart(), true);
  const fresh = gate.epoch;
  gate.end(old); // the stale turn finishing must not end the new one
  assert.equal(gate.busy, true);
  gate.end(fresh);
  assert.equal(gate.busy, false);
});
