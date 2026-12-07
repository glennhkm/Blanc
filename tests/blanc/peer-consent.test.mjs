import test from "node:test";
import assert from "node:assert/strict";
import { PEER_ALLOW, PEER_DECLINE, checkPeerRequest, settleWithin } from "../../sites/blanc/js/peer-consent.js";

test("checkPeerRequest allows up to 140 characters", () => {
  assert.deepEqual(checkPeerRequest("a".repeat(140)), { ok: true });
  assert.deepEqual(checkPeerRequest("Is a delayed bag on a European flight covered for compensation?"), { ok: true });
});

test("checkPeerRequest refuses over 140 characters", () => {
  assert.deepEqual(checkPeerRequest("a".repeat(141)), { ok: false, why: "too-long" });
});

test("checkPeerRequest refuses personal details", () => {
  assert.deepEqual(checkPeerRequest("Bag lost on LK 214, email jane@example.com"), { ok: false, why: "personal-details" });
  assert.deepEqual(checkPeerRequest("Call me on +62 812 3456 7890 about my bag"), { ok: false, why: "personal-details" });
});

test("checkPeerRequest refuses empty text", () => {
  assert.deepEqual(checkPeerRequest(""), { ok: false, why: "empty" });
  assert.deepEqual(checkPeerRequest("   "), { ok: false, why: "empty" });
  assert.deepEqual(checkPeerRequest(undefined), { ok: false, why: "empty" });
});

test("decline is the runtime's only refusal value", () => {
  assert.equal(PEER_DECLINE, "decline");
  assert.equal(PEER_ALLOW, "allow");
});

test("settleWithin declines a card nobody answers", async () => {
  const never = new Promise(() => {});
  assert.equal(await settleWithin(never, 60000, PEER_DECLINE, { setTimer: (fn) => fn(), clearTimer: () => {} }), PEER_DECLINE);
  let cleared = false;
  const answered = await settleWithin(Promise.resolve(PEER_ALLOW), 60000, PEER_DECLINE, {
    setTimer: () => 7,
    clearTimer: (id) => (cleared = id === 7),
  });
  assert.equal(answered, PEER_ALLOW);
  assert.equal(cleared, true);
});
