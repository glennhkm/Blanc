import test from "node:test";
import assert from "node:assert/strict";
import { checkClaimInputs } from "../../shared/protocol/claim-inputs.js";

const good = { candidateId: " wg-204 ", secretAnswer: " green turtle ", claimantName: " Rina P ", claimantContact: "rina@example.org" };

test("checkClaimInputs accepts a complete claim and trims it", () => {
  assert.deepEqual(checkClaimInputs(good), {
    ok: true,
    candidateId: "WG-204",
    name: "Rina P",
    contact: "rina@example.org",
    answer: "green turtle",
  });
});

test("checkClaimInputs refuses short name, short contact, empty answer, missing id", () => {
  assert.equal(checkClaimInputs({ ...good, candidateId: "" }).field, "candidateId");
  assert.equal(checkClaimInputs({ ...good, claimantName: "R" }).field, "claimantName");
  assert.equal(checkClaimInputs({ ...good, claimantContact: "1234" }).field, "claimantContact");
  assert.equal(checkClaimInputs({ ...good, secretAnswer: "   " }).field, "secretAnswer");
  assert.equal(checkClaimInputs(null).ok, false);
  assert.equal(checkClaimInputs([]).ok, false);
});
