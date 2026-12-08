import test from "node:test";
import assert from "node:assert/strict";
import { createClaimWindow } from "../../shared/venue-kit/venue-claim-window.js";
import { mountVenueAssistant } from "../../shared/venue-kit/venue-mount.js";

/** A venue API stub: WG-204 exists, everything else is unknown. Records claims. */
function stubApi() {
  const claims = [];
  return {
    claims,
    async getBlindCandidate(id) {
      return id === "WG-204"
        ? { ok: true, candidateId: "WG-204", venueDesk: "Lobby Concierge Desk", foundDate: "2026-12-02", challengePrompt: "What charm?" }
        : { ok: false, reason: `No vault record found for candidate ID "${id}".` };
    },
    async claim(input) {
      claims.push(input);
      return { ok: true };
    },
  };
}

const SAMPLE_CONFIG = {
  venueId: "windbell_grand",
  venueName: "Windbell Grand Hotel",
  venueType: "hotel",
  location: "Windbell Bay",
  pickupDesk: "Lobby Concierge Desk",
  pickupHours: "06:00-23:00 daily",
  contactPhone: "+1-555-0142 (demo)",
  retentionDays: 30,
  allowedClaimOrigins: ["http://localhost:8080", "*"],
};

test("createClaimWindow produces strict bridge irreversible definition with exact callerOrigins (filtering out '*')", () => {
  const win = createClaimWindow(SAMPLE_CONFIG);
  const def = win.definition();
  assert.equal(def.name, "claim_lost_item");
  assert.equal(def.effect, "irreversible");
  assert.equal(def.availability, "bridge");
  assert.equal(def.confirmsInWindow, true);
  assert.deepEqual(def.callerOrigins, ["http://localhost:8080"]);
  assert.ok(!def.callerOrigins.includes("*"), "write window must never allow '*'");
  assert.deepEqual(def.inputSchema.required, ["candidateId"]);
});

test("createClaimWindow refuses unknown candidateId immediately without opening UI", async () => {
  const win = createClaimWindow(SAMPLE_CONFIG, { api: stubApi() });
  const def = win.definition();
  const res = await def.execute({ candidateId: "NO-SUCH-ID" }, { callerOrigin: "http://localhost:8080" });
  assert.equal(res.ok, false);
  assert.match(res.reason, /NO-SUCH-ID/);
});

test("createClaimWindow returns clean refusal in non-browser Node environment for valid candidateId", async () => {
  const win = createClaimWindow(SAMPLE_CONFIG, { api: stubApi() });
  const def = win.definition();
  const res = await def.execute({ candidateId: "WG-204" }, { callerOrigin: "http://localhost:8080" });
  assert.equal(res.ok, false);
  assert.match(res.reason, /browser window/i);
});

test("createClaimWindow filters out non-http(s), empty, wildcard, path-bearing, and duplicate callerOrigins", () => {
  const win = createClaimWindow({
    ...SAMPLE_CONFIG,
    allowedClaimOrigins: [
      "",
      "   ",
      "*",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "https://blanc.example.com/some/path",
      "http://localhost:8080",
      "http://localhost:8080",
      "https://blanc.example.com",
    ],
  });
  const def = win.definition();
  assert.deepEqual(def.callerOrigins, ["http://localhost:8080", "https://blanc.example.com"]);
});

test("mountVenueAssistant handles a non-browser Node environment safely", async () => {
  const mounted = await mountVenueAssistant({ api: stubApi(), venueConfig: SAMPLE_CONFIG, siteBase: "http://127.0.0.1:8083/" });
  assert.equal(mounted, null);
});

test("the claim window refuses a caller the venue API cannot reach, without opening UI", async () => {
  const api = { getBlindCandidate: async () => ({ ok: false, reason: "Windbell Grand Hotel could not be reached right now." }) };
  const res = await createClaimWindow(SAMPLE_CONFIG, { api }).definition().execute({ candidateId: "WG-204" }, { callerOrigin: "http://localhost:8080" });
  assert.deepEqual(res, { ok: false, reason: "Windbell Grand Hotel could not be reached right now." });
});

test("createClaimWindow returns a defensive copy of callerOrigins and rejects trailing-slash or credentialed origins", () => {
  const win = createClaimWindow({
    ...SAMPLE_CONFIG,
    allowedClaimOrigins: [
      "http://localhost:8080/",
      "https://user:pass@blanc.example.com",
      "https://user@blanc.example.com",
      "http://localhost:8080",
      "https://blanc.example.com",
    ],
  });
  const def1 = win.definition();
  assert.deepEqual(def1.callerOrigins, ["http://localhost:8080", "https://blanc.example.com"]);
  def1.callerOrigins.push("*");
  const def2 = win.definition();
  assert.deepEqual(def2.callerOrigins, ["http://localhost:8080", "https://blanc.example.com"]);
});
