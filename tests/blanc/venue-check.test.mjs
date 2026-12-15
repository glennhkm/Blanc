// "Check my venue" calls a venue's bridge the way Blanc does and reports, step by step, anything
// that would stop Blanc from using it. The bridge client is injected so every path runs here.
import test from "node:test";
import assert from "node:assert/strict";

import { runVenueCheck, SEARCH_PROBE } from "../../sites/blanc/join/venue-check.js";
import { searchVault } from "../../shared/protocol/vault-engine.js";

const CATALOG = [
  { name: "get_venue_info", effect: "read", availability: "bridge" },
  { name: "search_lost_items", effect: "read", availability: "bridge" },
  { name: "claim_lost_item", effect: "irreversible", availability: "bridge" },
];
const GOOD_REPLY = { ok: true, venueId: "v", ...searchVault([], SEARCH_PROBE) };

function fakeClient({ connect = async () => {}, catalog = CATALOG, reply = GOOD_REPLY } = {}) {
  const log = { created: [], requests: [], disposed: 0 };
  class Client {
    constructor(url, brand) { log.created.push({ url, brand }); }
    connect() { return connect(); }
    async request(type, payload) {
      log.requests.push({ type, payload });
      if (type === "catalog") return typeof catalog === "function" ? catalog() : catalog;
      if (type === "execute") return typeof reply === "function" ? reply() : reply;
      throw new Error("unexpected");
    }
    dispose() { log.disposed += 1; }
  }
  return { Client, log };
}

const statuses = (res) => res.steps.map((s) => `${s.id}:${s.status}`);

test("the probe is one neutral blind search with no personal detail", () => {
  assert.deepEqual(SEARCH_PROBE, { category: "other", color: "gray" });
  assert.ok(Object.isFrozen(SEARCH_PROBE));
});

test("a protocol-ready venue passes every step", async () => {
  const { Client, log } = fakeClient();
  const res = await runVenueCheck("https://desk.example.com/x", { ClientClass: Client });
  assert.equal(res.ok, true);
  assert.deepEqual(statuses(res), ["address:pass", "bridge:pass", "catalog:pass", "search:pass"]);
  assert.equal(log.created[0].url, "https://desk.example.com/bridge/action-bridge.html");
  const exec = log.requests.find((r) => r.type === "execute");
  assert.equal(exec.payload.name, "search_lost_items");
  assert.deepEqual(exec.payload.args, SEARCH_PROBE);
  assert.equal(log.disposed, 1);
});

test("a bad address stops before any frame opens", async () => {
  const { Client, log } = fakeClient();
  const res = await runVenueCheck("http://desk.example.com", { ClientClass: Client });
  assert.equal(res.ok, false);
  assert.deepEqual(statuses(res), ["address:fail", "bridge:skip", "catalog:skip", "search:skip"]);
  assert.match(res.steps[0].problems[0], /https/);
  assert.equal(log.created.length, 0);
});

test("a bridge that cannot be opened fails the bridge step and is disposed", async () => {
  const { Client, log } = fakeClient({ connect: async () => { throw new Error("frame blocked"); } });
  const res = await runVenueCheck("desk.example.com", { ClientClass: Client });
  assert.deepEqual(statuses(res), ["address:pass", "bridge:fail", "catalog:skip", "search:skip"]);
  assert.match(res.steps[1].problems.join(" "), /bridge\/action-bridge\.html/);
  assert.equal(log.disposed, 1);
});

test("a bridge that never answers times out", async () => {
  const { Client, log } = fakeClient({ connect: () => new Promise(() => {}) });
  const res = await runVenueCheck("desk.example.com", { ClientClass: Client, timeoutMs: 20 });
  assert.deepEqual(statuses(res), ["address:pass", "bridge:fail", "catalog:skip", "search:skip"]);
  assert.match(res.steps[1].problems.join(" "), /did not answer/);
  assert.equal(log.disposed, 1);
});

test("a catalog without claim_lost_item fails before any search runs", async () => {
  const { Client, log } = fakeClient({ catalog: CATALOG.filter((c) => c.name !== "claim_lost_item") });
  const res = await runVenueCheck("desk.example.com", { ClientClass: Client });
  assert.deepEqual(statuses(res), ["address:pass", "bridge:pass", "catalog:fail", "search:skip"]);
  assert.match(res.steps[2].problems.join(" "), /claim_lost_item/);
  assert.equal(log.requests.some((r) => r.type === "execute"), false);
});

test("a reply that leaks a secret fails the search step and names the field", async () => {
  const reply = {
    ok: true, venueId: "v", matched: true,
    candidates: [{ candidateId: "A-1", venueDesk: "D", foundDate: "2026-12-01", matchConfidence: "possible", challengePrompt: "Q?", secretAnswer: "red" }],
  };
  const { Client } = fakeClient({ reply });
  const res = await runVenueCheck("desk.example.com", { ClientClass: Client });
  assert.deepEqual(statuses(res), ["address:pass", "bridge:pass", "catalog:pass", "search:fail"]);
  assert.match(res.steps[3].problems.join(" "), /secretAnswer/);
});

test("a search that throws is reported, not thrown", async () => {
  const { Client } = fakeClient({ reply: () => { throw new Error("Action refused"); } });
  const res = await runVenueCheck("desk.example.com", { ClientClass: Client });
  assert.equal(res.steps[3].status, "fail");
  assert.match(res.steps[3].problems.join(" "), /Action refused/);
});

test("onStep sees each step as it settles", async () => {
  const { Client } = fakeClient();
  const seen = [];
  await runVenueCheck("desk.example.com", { ClientClass: Client, onStep: (s) => seen.push(`${s.id}:${s.status}`) });
  assert.deepEqual(seen, ["address:pass", "bridge:pass", "catalog:pass", "search:pass"]);
});

test("loopback http is accepted only when allowed", async () => {
  const { Client } = fakeClient();
  assert.equal((await runVenueCheck("http://127.0.0.1:8081", { ClientClass: Client })).steps[0].status, "fail");
  assert.equal((await runVenueCheck("http://127.0.0.1:8081", { ClientClass: Client, allowLoopbackHttp: true })).ok, true);
});
