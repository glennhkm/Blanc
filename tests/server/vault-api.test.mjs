import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createSqliteDb } from "../../shared/server/vault/db.mjs";
import { createVaultApi, isVaultPath } from "../../shared/server/vault/vault-api.mjs";
import { createVenueWorker } from "../../shared/server/venue-worker.js";
import { SEED } from "../../db/seed/windbell.mjs";
import { VENUE_CONFIG } from "../../sites/windbell-grand/venue-config.js";

const ORIGIN = "http://127.0.0.1:8083";
const NOW = () => Date.parse("2026-12-05T10:00:00Z");

function makeApi() {
  const raw = new DatabaseSync(":memory:");
  const api = createVaultApi({ db: createSqliteDb(raw), config: VENUE_CONFIG, seed: SEED, now: NOW });
  return { raw, api };
}

function req(path, { method = "GET", origin = ORIGIN, body, ip = "203.0.113.7", headers = {} } = {}) {
  const h = new Headers({ "X-Blanc-Client-IP": ip, ...headers });
  if (origin !== false) h.set("Origin", origin);
  if (body !== undefined) h.set("Content-Type", "application/json");
  return new Request(`${ORIGIN}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
}

const claimBody = {
  candidateId: "WG-204",
  secretAnswer: "green turtle",
  claimantName: "Rina Putri",
  claimantContact: "rina@example.org",
  callerOrigin: "http://localhost:8080",
};

test("isVaultPath covers the vault, auth, staff and media paths only", () => {
  for (const p of ["/api/public/info", "/api/auth/demo", "/api/staff/items", "/media/abc"]) assert.equal(isVaultPath(p), true, p);
  for (const p of ["/", "/api/demo/v1/status", "/staff/", "/mediafile", "/api/publicx"]) assert.equal(isVaultPath(p), false, p);
});

test("info, search, candidate, claim keep today's shapes", async () => {
  const { api } = makeApi();
  const info = await (await api.handle(req("/api/public/info", { origin: false }))).json();
  assert.deepEqual(Object.keys(info).sort(), [
    "catalogPublic", "contactPhone", "location", "lockoutPersistence", "ok", "pickupDesk", "pickupHours",
    "policyNote", "retentionDays", "today", "venueId", "venueName", "venueType",
  ]);
  const searchRes = await api.handle(req("/api/public/search", { method: "POST", body: { category: "backpack", color: "gray", date: "2026-12-02" } }));
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.headers.get("cache-control"), "no-store");
  const search = await searchRes.json();
  assert.equal(search.candidates[0].candidateId, "WG-204");
  assert.deepEqual(Object.keys(search.candidates[0]).sort(), ["challengePrompt", "candidateId", "foundDate", "matchConfidence", "venueDesk"].sort());
  const cand = await (await api.handle(req("/api/public/candidate?id=WG-204", { origin: false }))).json();
  assert.deepEqual(Object.keys(cand).sort(), ["candidateId", "challengePrompt", "foundDate", "ok", "venueDesk"]);
  const claimRes = await api.handle(req("/api/public/claim", { method: "POST", body: claimBody }));
  assert.equal(claimRes.status, 200);
  const claim = await claimRes.json();
  assert.equal(claim.ok, true);
  assert.match(claim.publicReceipt.receiptHash, /^[0-9a-f]{64}$/);
  assert.equal(claim.receipt.payload.claimCode, claim.publicReceipt.claimCode);
});

test("unknown candidate is 404 and a wrong answer is 400 with attempts remaining", async () => {
  const { api } = makeApi();
  assert.equal((await api.handle(req("/api/public/candidate?id=WG-999", { origin: false }))).status, 404);
  const wrong = await api.handle(req("/api/public/claim", { method: "POST", body: { ...claimBody, secretAnswer: "red fox" } }));
  assert.equal(wrong.status, 400);
  assert.equal((await wrong.json()).attemptsRemaining, 2);
});

test("rejects cross-origin and origin-less writes", async () => {
  const { raw, api } = makeApi();
  await api.handle(req("/api/public/info", { origin: false })); // creates the vault
  const before = raw.prepare("SELECT COUNT(*) AS n FROM claims").get().n;
  for (const origin of [false, "null", "http://127.0.0.1:9999", "http://localhost:8080"]) {
    const res = await api.handle(req("/api/public/claim", { method: "POST", origin, body: claimBody }));
    assert.equal(res.status, 403, String(origin));
    assert.equal((await res.json()).ok, false);
  }
  const foreignGet = await api.handle(req("/api/public/info", { origin: "http://evil.example" }));
  assert.equal(foreignGet.status, 403);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM claims").get().n, before);
});

test("claim with callerOrigin outside allowedClaimOrigins is 403", async () => {
  const { api } = makeApi();
  const res = await api.handle(req("/api/public/claim", { method: "POST", body: { ...claimBody, callerOrigin: "http://evil.example" } }));
  assert.equal(res.status, 403);
});

test("oversize body is 413", async () => {
  const { api } = makeApi();
  const res = await api.handle(req("/api/public/search", { method: "POST", body: { category: "backpack", color: "x".repeat(5000) } }));
  assert.equal(res.status, 413);
});

test("malformed JSON is 400", async () => {
  const { api } = makeApi();
  const res = await api.handle(
    new Request(`${ORIGIN}/api/public/search`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: "{" })
  );
  assert.equal(res.status, 400);
});

test("search rate limit answers 429 on the 61st call", async () => {
  const { api } = makeApi();
  const body = { category: "backpack", color: "gray" };
  for (let i = 0; i < 60; i += 1) assert.equal((await api.handle(req("/api/public/search", { method: "POST", body }))).status, 200, `call ${i + 1}`);
  const over = await api.handle(req("/api/public/search", { method: "POST", body }));
  assert.equal(over.status, 429);
  assert.match((await over.json()).reason, /Too many requests/);
  assert.equal((await api.handle(req("/api/public/search", { method: "POST", body, ip: "198.51.100.2" }))).status, 200);
});

test("claim rate limit answers 429 on the 11th claim in 10 minutes", async () => {
  const { api } = makeApi();
  for (let i = 0; i < 10; i += 1) await api.handle(req("/api/public/claim", { method: "POST", body: claimBody }));
  assert.equal((await api.handle(req("/api/public/claim", { method: "POST", body: claimBody }))).status, 429);
});

test("unknown vault route is 404 and wrong method is 405", async () => {
  const { api } = makeApi();
  assert.equal((await api.handle(req("/api/public/nope", { origin: false }))).status, 404);
  assert.equal((await api.handle(req("/api/public/search", { origin: false }))).status, 405);
});

test("/media/x without a session is 401", async () => {
  const { api } = makeApi();
  assert.equal((await api.handle(req("/media/x", { origin: false }))).status, 401);
});

test("missing VAULT_DB answers 503 without throwing", async () => {
  const worker = createVenueWorker({ config: VENUE_CONFIG, seed: SEED, photos: {} });
  const assets = { fetch: async () => new Response("asset") };
  const res = await worker.fetch(req("/api/public/info", { origin: false }), { ASSETS: assets });
  assert.equal(res.status, 503);
  assert.match((await res.json()).reason, /Windbell Grand Hotel could not be reached right now/);
  assert.equal(await (await worker.fetch(req("/index.html", { origin: false }), { ASSETS: assets })).text(), "asset");
  const demo = await worker.fetch(req("/api/demo/v1/status", { origin: false }), { ASSETS: assets });
  assert.equal((await demo.json()).available, false);
});

test("a database failure answers 503 without throwing", async () => {
  const broken = { all: () => Promise.reject(new Error("D1 quota")), first: () => Promise.reject(new Error("D1 quota")), run: () => Promise.reject(new Error("D1 quota")), batch: () => Promise.reject(new Error("D1 quota")), exec: () => Promise.reject(new Error("D1 quota")) };
  const api = createVaultApi({ db: broken, config: VENUE_CONFIG, seed: SEED, now: NOW });
  const res = await api.handle(req("/api/public/info", { origin: false }));
  assert.equal(res.status, 503);
  assert.equal((await res.json()).ok, false);
});
