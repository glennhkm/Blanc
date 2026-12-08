import test from "node:test";
import assert from "node:assert/strict";
import { createVenueApi } from "../../shared/venue-kit/venue-api.js";
import { registerVenueBridgeActions, registerVenueSiteActions } from "../../shared/venue-kit/venue-actions.js";

const BASE = "http://127.0.0.1:8083/";

function stubFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ path: u.pathname + u.search, method: init.method || "GET", body: init.body ? JSON.parse(init.body) : undefined, init });
    const hit = routes[`${init.method || "GET"} ${u.pathname}`];
    if (!hit) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify(hit.body), { status: hit.status || 200, headers: { "Content-Type": "application/json" } });
  };
  return { fetchImpl, calls };
}

function fakeActions() {
  const defs = new Map();
  return { defs, register: (d) => defs.set(d.name, d) };
}

const SEARCH_BODY = {
  ok: true, venueId: "windbell_grand", venueName: "Windbell Grand Hotel", pickupDesk: "Lobby", pickupHours: "24h",
  matched: true, candidateCount: 1,
  candidates: [{ candidateId: "WG-204", venueDesk: "Lobby", foundDate: "2026-12-02", matchConfidence: "high", challengePrompt: "Charm?" }],
};

test("venue-api: network failure becomes an honest refusal", async () => {
  const api = createVenueApi({ base: BASE, venueName: "Windbell Grand Hotel", fetchImpl: async () => { throw new TypeError("Failed to fetch"); } });
  for (const call of [() => api.getPublicInfo(), () => api.search({ category: "backpack", color: "gray" }), () => api.getBlindCandidate("WG-204"), () => api.claim({})]) {
    const res = await call();
    assert.equal(res.ok, false);
    assert.match(res.reason, /Windbell Grand Hotel could not be reached right now/);
  }
});

test("venue-api: a non-JSON reply becomes an honest refusal; a JSON refusal passes through", async () => {
  const html = createVenueApi({ base: BASE, fetchImpl: async () => new Response("<html>", { status: 502 }) });
  assert.equal((await html.getPublicInfo()).ok, false);
  const { fetchImpl } = stubFetch({ "GET /api/public/candidate": { status: 404, body: { ok: false, reason: "No vault record found" } } });
  const api = createVenueApi({ base: BASE, fetchImpl });
  assert.deepEqual(await api.getBlindCandidate("NOPE"), { ok: false, reason: "No vault record found" });
});

test("venue-api: posts JSON to its own origin's API paths", async () => {
  const { fetchImpl, calls } = stubFetch({ "POST /api/public/search": { body: SEARCH_BODY }, "GET /api/public/candidate": { body: { ok: true } } });
  const api = createVenueApi({ base: BASE, fetchImpl });
  await api.search({ category: "backpack", color: "gray" });
  await api.getBlindCandidate("WG 204/x");
  assert.equal(calls[0].path, "/api/public/search");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].init.headers["Content-Type"], "application/json");
  assert.equal(calls[1].path, "/api/public/candidate?id=WG+204%2Fx");
});

test("bridge search_lost_items returns the API body unchanged", async () => {
  const { fetchImpl } = stubFetch({ "POST /api/public/search": { body: SEARCH_BODY } });
  const actions = fakeActions();
  registerVenueBridgeActions(actions, { venueName: "Windbell Grand Hotel", allowedClaimOrigins: ["http://localhost:8080"] }, null, { api: createVenueApi({ base: BASE, fetchImpl }) });
  const def = actions.defs.get("search_lost_items");
  assert.deepEqual(def.callerOrigins, ["*"]);
  assert.deepEqual(await def.execute({ category: "backpack", color: "gray" }), SEARCH_BODY);
  assert.equal(actions.defs.get("get_venue_info").availability, "bridge");
});

test("site submit_local_claim is a desk claim and returns the public receipt only", async () => {
  const receipt = { version: 1, payload: { claimCode: "BLC-WG-204-ABCDEF" }, receiptHash: "f".repeat(64) };
  const publicReceipt = { ok: true, claimCode: "BLC-WG-204-ABCDEF", receiptHash: "f".repeat(64) };
  const { fetchImpl, calls } = stubFetch({ "POST /api/staff/claims": { body: { ok: true, receipt, publicReceipt } } });
  const actions = fakeActions();
  let issued = null;
  registerVenueSiteActions(actions, { api: createVenueApi({ base: BASE, fetchImpl }), onClaimIssued: (r) => { issued = r; } });
  const def = actions.defs.get("submit_local_claim");
  assert.equal(def.effect, "irreversible");
  const res = await def.execute({ candidateId: "WG-204", secretAnswer: "green turtle", claimantName: "Rina P", claimantContact: "rina@example.org" });
  assert.deepEqual(res, publicReceipt);
  assert.deepEqual(issued, receipt);
  assert.equal(calls[0].path, "/api/staff/claims");
  assert.equal(calls[0].init.credentials, "same-origin");
});

test("staff methods hit the right paths and methods", async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push(`${init.method} ${new URL(url).pathname}${new URL(url).search}`);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const api = createVenueApi({ base: "http://127.0.0.1:8083/", fetchImpl });
  await api.me();
  await api.signInDemo();
  await api.signIn({ email: "a@b.example", password: "x" });
  await api.signOut();
  await api.overview();
  await api.items({ q: "WG", status: "", limit: 30 });
  await api.item("WG-204");
  await api.reveal("WG-204");
  await api.unlock("WG-204");
  await api.handover("WG-204", "C-1");
  await api.editItem("WG-204", { title: "Backpack" });
  await api.createItem({ category: "wallet" });
  await api.claims();
  await api.resetDemo();
  assert.deepEqual(seen, [
    "GET /api/auth/me",
    "POST /api/auth/demo",
    "POST /api/auth/login",
    "POST /api/auth/logout",
    "GET /api/staff/overview",
    "GET /api/staff/items?q=WG&limit=30",
    "GET /api/staff/items/WG-204",
    "POST /api/staff/items/WG-204/reveal",
    "POST /api/staff/items/WG-204/unlock",
    "POST /api/staff/items/WG-204/handover",
    "POST /api/staff/items/WG-204/edit",
    "POST /api/staff/items",
    "GET /api/staff/claims",
    "POST /api/staff/demo/reset",
  ]);
});
