// Venue-to-Blanc composition (a venue's assistant asks Blanc's route check), proven with the
// official runtime's own code against the real built venue and route files. Nothing here
// re-implements the spec; docs/CONFORMANCE.md links each test by its section 6 check.

import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const VENUE_DIR = path.join(ROOT, "sites/larkspur-air");
const ROUTE_DIR = path.join(ROOT, "sites/blanc/route");
const RUNTIME = new URL("../../sites/larkspur-air/runtime/", import.meta.url);

const { Engine, manifestAllowsPeer } = await import(new URL("engine.js", RUNTIME).href);
const { requiresThirdPartyApproval } = await import(new URL("runner.js", RUNTIME).href);

const readJson = async (file) => JSON.parse(await readFile(file, "utf8"));
const venueManifest = await readJson(path.join(VENUE_DIR, "agent-manifest.json"));
const venueNetwork = await readFile(path.join(VENUE_DIR, "larkspur_vault.network.json"), "utf8");
const routeManifest = await readJson(path.join(ROUTE_DIR, "agent-manifest.json"));
const routeNetwork = await readFile(path.join(ROUTE_DIR, "blanc_route_check.network.json"), "utf8");
const routeLinks = await readJson(path.join(ROUTE_DIR, "links.json"));

const LARKSPUR = "http://[::1]:8082";
const BLANC = "http://localhost:8080";
const ROUTE_URL = `${BLANC}/route/blanc_route_check`;
const KEY = "sk-test-VENUE-TO-BLANC-KEY-0123456789";

/** Serves the real venue and route files; records every request the runtime makes. */
function fakeWeb({ routeName = "blanc_route_check" } = {}) {
  const manifest = routeName === "blanc_route_check"
    ? routeManifest
    : { ...routeManifest, networks: [{ ...routeManifest.networks[0], name: routeName, front_man: routeName }] };
  const files = {
    [`${LARKSPUR}/agent-manifest.json`]: venueManifest,
    [`${LARKSPUR}/larkspur_vault.network.json`]: venueNetwork,
    [`${LARKSPUR}/links.json`]: { version: 1, networks: {} },
    [`${BLANC}/route/agent-manifest.json`]: manifest,
    [`${BLANC}/route/blanc_route_check.network.json`]: routeNetwork,
    [`${BLANC}/route/links.json`]: routeLinks,
  };
  const served = Object.fromEntries(Object.entries(files).map(([u, b]) => [new URL(u).href, b]));
  const requests = [];
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input)).href;
    requests.push({ url, headers: { ...(init.headers || {}) }, body: init.body ?? null });
    if (!(url in served)) return new Response("not found", { status: 404 });
    const body = served[url];
    return new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  return { fetchImpl, requests };
}

/**
 * Blanc's route site publishes its search_route action through a bridge iframe, which needs a
 * browser (proven live in Chromium, see the venue-to-Blanc plan's ledger). Here the runtime's
 * own per-site cache of loaded bridges stands in for it, and records which bridge it would load.
 */
class BridgeLoads extends Map {
  constructor() {
    super();
    this.asked = [];
  }
  has(key) {
    this.asked.push(key);
    return true;
  }
  get() {
    return Promise.resolve();
  }
}

/** Compile Larkspur as the top network the way Engine.loadTop does, minus the browser-only action import. */
async function bootVenue({ byokKey = "" } = {}, web = fakeWeb()) {
  globalThis.fetch = web.fetchImpl;
  const engine = new Engine({ originUrl: LARKSPUR, byokKey });
  engine.actions.remoteLoads = new BridgeLoads();
  const entry = venueManifest.networks[0];
  engine.top = { manifest: venueManifest, base: LARKSPUR };
  const compiled = await engine._compile(LARKSPUR, venueManifest, entry, { isTop: true });
  engine.top = { ...compiled, base: LARKSPUR, manifest: venueManifest };
  return { engine, web };
}

const realFetch = globalThis.fetch;
test.afterEach(() => {
  globalThis.fetch = realFetch;
});

test("§6.4 a venue loads exactly blanc_route_check from Blanc's origin after approval", async () => {
  assert.equal(requiresThirdPartyApproval(ROUTE_URL, LARKSPUR), true, "contact with Blanc needs the visitor's approval");
  assert.equal(manifestAllowsPeer(ROUTE_URL, venueManifest), true);
  const { engine } = await bootVenue();
  const session = await engine.resolveRemote(ROUTE_URL, [], null, venueManifest);
  assert.equal(session.network.name, "blanc_route_check");
  assert.ok(
    engine.actions.remoteLoads.asked.some((k) => k.startsWith(BLANC) && k.endsWith("::blanc_route_check")),
    "the runtime asks for Blanc's route bridge, scoped to blanc_route_check"
  );
});

test("§6.4 refuses a different network name at /route/", async () => {
  const { engine } = await bootVenue({}, fakeWeb({ routeName: "some_other_network" }));
  await assert.rejects(engine.resolveRemote(ROUTE_URL, [], null, venueManifest), /No published network named/);
});

test("§6.5 a visitor key on the venue never reaches Blanc", async () => {
  const { engine, web } = await bootVenue({ byokKey: KEY });
  const session = await engine.resolveRemote(ROUTE_URL, [], null, venueManifest);
  assert.equal(session.llm.baseUrl, engine.top.llm.baseUrl, "Blanc's route check runs on the venue's router");
  const toBlanc = web.requests.filter((r) => r.url.startsWith(BLANC));
  assert.ok(toBlanc.length >= 2, "manifest and network were fetched from Blanc");
  for (const r of toBlanc) {
    assert.ok(!r.url.includes(KEY), "key never in a URL to Blanc");
    assert.ok(!JSON.stringify(r.headers).includes(KEY), "key never in a header to Blanc");
    assert.ok(!String(r.body ?? "").includes(KEY), "key never in a body to Blanc");
  }
});

test("§6.7 a venue denies an origin it does not list", async () => {
  const { engine, web } = await bootVenue();
  const before = web.requests.length;
  await assert.rejects(
    engine.resolveRemote("https://not-a-partner.example/some_network", [], null, venueManifest),
    /allowed_peers/
  );
  assert.equal(web.requests.length, before, "no request reached the denied origin");
});

test("no composition cycle: venue → Blanc route check resolves cleanly", async () => {
  const { engine } = await bootVenue();
  const session = await engine.resolveRemote(ROUTE_URL, [`${LARKSPUR}::larkspur_vault`], null, venueManifest);
  assert.equal(session.network.name, "blanc_route_check");
});
