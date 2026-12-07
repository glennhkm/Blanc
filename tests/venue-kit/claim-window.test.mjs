import test from "node:test";
import assert from "node:assert/strict";
import { createClaimWindow } from "../../shared/venue-kit/venue-claim-window.js";
import { initVenuePage } from "../../shared/venue-kit/venue-page.js";
import { mountVenueAssistant } from "../../shared/venue-kit/venue-mount.js";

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
  items: [
    {
      candidateId: "WG-204",
      category: "backpack",
      colors: ["gray", "grey"],
      keywords: ["canvas"],
      foundDate: "2026-12-02",
      venueDesk: "Lobby Concierge Desk",
      challengePrompt: "What small charm is clipped inside the front zippered pocket?",
      secretTokenGroups: [["green"], ["turtle"]],
    },
  ],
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

test("createClaimWindow refuses unknown candidateId immediately without opening UI", () => {
  const win = createClaimWindow(SAMPLE_CONFIG);
  const def = win.definition();
  const res = def.execute({ candidateId: "NO-SUCH-ID" }, { callerOrigin: "http://localhost:8080" });
  assert.equal(res.ok, false);
  assert.match(res.reason, /NO-SUCH-ID/);
});

test("createClaimWindow returns clean refusal in non-browser Node environment for valid candidateId", () => {
  const win = createClaimWindow(SAMPLE_CONFIG);
  const def = win.definition();
  const res = def.execute({ candidateId: "WG-204" }, { callerOrigin: "http://localhost:8080" });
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

test("initVenuePage and mountVenueAssistant handle non-browser Node environment safely", async () => {
  const page = initVenuePage(SAMPLE_CONFIG);
  assert.equal(page.store.getPublicInfo().venueId, "windbell_grand");
  const mounted = await mountVenueAssistant(page, SAMPLE_CONFIG, "http://127.0.0.1:8083/site.js");
  assert.equal(mounted, null);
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
