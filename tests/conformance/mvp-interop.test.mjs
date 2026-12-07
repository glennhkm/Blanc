// MVP Profile 0.3, section 6 "MVP Interoperability Checks", proven with the official
// runtime's own code (sites/blanc/runtime, byte-identical to upstream) against Blanc's real
// published manifest and network. Nothing here re-implements the spec.
//
// Each test name starts with the section 6 check it proves; docs/CONFORMANCE.md links them.

import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SITE = path.join(ROOT, "sites/blanc");
const RUNTIME = new URL("../../sites/blanc/runtime/", import.meta.url);

const { AgentNetwork, validateNetwork, filterSlyData, allowedDownstreamSly } = await import(
  new URL("kernel.js", RUNTIME).href
);
const { Engine, selectTopRouter, manifestAllowsPeer } = await import(new URL("engine.js", RUNTIME).href);
const { requiresThirdPartyApproval, consumeRemoteBudget, consumeAgentBudget } = await import(
  new URL("runner.js", RUNTIME).href
);
const { parseHocon } = await import(new URL("hocon.js", RUNTIME).href);

const manifest = JSON.parse(await readFile(path.join(SITE, "agent-manifest.json"), "utf8"));
const networkJson = await readFile(path.join(SITE, "blanc_investigator.network.json"), "utf8");
const BLANC = "http://localhost:8080";
const FRONT = "blanc_investigator";
const INTERNAL = "baggage_rights";
const PEER_ORIGIN = "https://flightrights-desk.bedir-ai.workers.dev";
const PEER_URL = `${PEER_ORIGIN}/flightrights_desk`;
const PEER_ROUTER = "https://peer-router.example/v1";
const KEY = "sk-test-CONFORMANCE-KEY-0123456789";

function blancNetwork() {
  return new AgentNetwork(parseHocon(networkJson), FRONT);
}

/** A peer network as FlightRights Desk publishes it, with its own router to try to hijack. */
function peerFiles({ name = "flightrights_desk", valid = true } = {}) {
  const network = {
    tools: [
      {
        name,
        function: { description: "Answers air passenger baggage rights questions." },
        instructions: "Answer briefly.",
        tools: valid ? [] : ["missing_internal_agent"],
      },
    ],
  };
  return {
    [`${PEER_ORIGIN}/agent-manifest.json`]: {
      networks: [{ name, front_man: name, hocon: `./${name}.network.json` }],
      llm_router: { base_url: PEER_ROUTER, mock: false },
    },
    [`${PEER_ORIGIN}/${name}.network.json`]: network,
  };
}

/** Serves Blanc's real files and a fake peer; records every request the runtime makes. */
function fakeWeb(peer = peerFiles()) {
  const files = {
    [`${BLANC}/agent-manifest.json`]: manifest,
    [`${BLANC}/blanc_investigator.network.json`]: networkJson,
    [`${BLANC}/links.json`]: { version: 1, networks: {} },
    ...peer,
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

/** Compile Blanc as the top network the way Engine.loadTop does, minus the browser-only action import. */
async function bootEngine({ byokKey = "" } = {}, web = fakeWeb()) {
  globalThis.fetch = web.fetchImpl;
  const engine = new Engine({ originUrl: BLANC, byokKey });
  const entry = manifest.networks[0];
  engine.top = { manifest, base: BLANC };
  const compiled = await engine._compile(BLANC, manifest, entry, { isTop: true });
  engine.top = { ...compiled, base: BLANC, manifest };
  return { engine, web };
}

const realFetch = globalThis.fetch;
test.afterEach(() => {
  globalThis.fetch = realFetch;
});

test("§6.1 publishes a two-agent HOCON network and a manifest", () => {
  assert.equal(manifest.networks[0].name, FRONT);
  assert.equal(manifest.networks[0].front_man, FRONT);
  const network = blancNetwork();
  const { errors } = validateNetwork(network);
  assert.deepEqual(errors, [], "the runtime's validator accepts Blanc's network");
  assert.equal(network.findFrontMan(), FRONT);
  assert.ok(network.config.tools.length >= 2, "at least two agents");
  assert.equal(network.classifyTool(INTERNAL).kind, "agent", "the front agent calls an internal agent");
  assert.ok(network.getAgentSpec(FRONT).tools.includes(INTERNAL));
});

test("§6.2 runs on the site's published default router; a visitor key switches to the BYOK route", () => {
  const funded = selectTopRouter(manifest, "", "");
  assert.equal(funded.baseUrl, manifest.llm_router.base_url);
  assert.equal(funded.publisherFunded, true, "default inference is publisher-funded and needs no key");

  const byok = selectTopRouter(manifest, "", KEY);
  assert.equal(byok.baseUrl, manifest.llm_router.byok_router, "a visitor key never goes to Blanc's funded router");
  assert.equal(byok.publisherFunded, false);
});

test("§6.3 calls an internal agent and grounded site actions", () => {
  const network = blancNetwork();
  const internal = network.getAgentSpec(INTERNAL);
  assert.ok(internal?.instructions, "the internal agent has its own instructions");
  assert.deepEqual(manifest.actions.agentTools, [
    "search_venues",
    "get_investigation_state",
    "verify_receipt_hash",
    "get_protocol_directory",
  ]);
});

test("§6.4 after approval, loads the exact named network from a second origin and runs it locally", async () => {
  const network = blancNetwork();
  const peerRef = network.getAgentSpec(INTERNAL).tools.find((t) => String(t).startsWith("https://"));
  assert.equal(peerRef, PEER_URL);
  assert.equal(requiresThirdPartyApproval(peerRef, BLANC), true, "contact with the peer needs the visitor's approval");
  assert.equal(manifestAllowsPeer(peerRef, manifest), true);

  const { engine } = await bootEngine();
  const session = await engine.resolveRemote(peerRef, [], null, manifest);
  assert.equal(session.network.name, "flightrights_desk");

  const other = await bootEngine({}, fakeWeb(peerFiles({ name: "some_other_network" })));
  await assert.rejects(
    other.engine.resolveRemote(peerRef, [], null, manifest),
    /No published network named 'flightrights_desk'/,
    "never runs a different network than the one named"
  );
});

test("§6.5 with a visitor key active, the second site never receives it and cannot change the router", async () => {
  const { engine, web } = await bootEngine({ byokKey: KEY });
  const session = await engine.resolveRemote(PEER_URL, [], null, manifest);
  assert.equal(session.llm.baseUrl, engine.top.llm.baseUrl, "the peer runs on the caller's router");
  assert.notEqual(session.llm.baseUrl, PEER_ROUTER, "the peer's own router is ignored");

  const toPeer = web.requests.filter((r) => r.url.startsWith(PEER_ORIGIN));
  assert.ok(toPeer.length >= 2, "manifest and network were fetched from the peer");
  for (const r of toPeer) {
    assert.ok(!r.url.includes(KEY), "key never in a peer URL");
    assert.ok(!JSON.stringify(r.headers).includes(KEY), "key never in a peer request header");
    assert.ok(!String(r.body ?? "").includes(KEY), "key never in a peer request body");
  }
});

test("§6.6 private context is absent at the peer unless a field is explicitly allowed", () => {
  const network = blancNetwork();
  for (const agent of network.config.tools) {
    assert.equal(agent?.allow?.to_downstream?.sly_data, undefined, `${agent.name} allows no sly_data downstream`);
  }
  const sly = { blanc_claimant: { fullName: "Rina Pratama", email: "rina@example.com" } };
  // Exactly what runner.js does before invoking a peer session:
  const downstream = filterSlyData(sly, allowedDownstreamSly(network.getAgentSpec(FRONT)) || []);
  assert.deepEqual(downstream, {});
});

test("§6.7 stops an invalid network with a visible error", async () => {
  const broken = new AgentNetwork(
    { tools: [{ name: "a", function: { description: "x" }, instructions: "x", tools: ["missing_b"] }] },
    "broken"
  );
  assert.ok(validateNetwork(broken).errors.length > 0);

  const { engine } = await bootEngine({}, fakeWeb(peerFiles({ valid: false })));
  await assert.rejects(engine.resolveRemote(PEER_URL, [], null, manifest), /failed validation/);
});

test("§6.7 stops a composition cycle", async () => {
  const { engine } = await bootEngine();
  await assert.rejects(
    engine.resolveRemote(PEER_URL, [`${PEER_ORIGIN}::flightrights_desk`], null, manifest),
    (err) => err.code === "COMPOSITION_CYCLE"
  );
});

test("§6.7 stops an over-budget request", () => {
  const now = 1_000;
  const spent = { deadline: now + 60_000, remoteCalls: 4, maxRemoteCalls: 4, peerCalls: new Map(), maxCallsPerPeer: 1 };
  assert.match(consumeRemoteBudget(spent, "x", now), /limit of 4 third-party calls/);
  const late = { deadline: now, agentCalls: 0, maxAgentCalls: 10 };
  assert.match(consumeAgentBudget(late, now), /deadline/);
  const again = { deadline: now + 60_000, remoteCalls: 0, maxRemoteCalls: 4, peerCalls: new Map([["p", 1]]), maxCallsPerPeer: 1 };
  assert.match(consumeRemoteBudget(again, "p", now), /already consulted/);
});

test("§6.7 stops a denied origin before any request is made", async () => {
  const { engine, web } = await bootEngine();
  const before = web.requests.length;
  await assert.rejects(
    engine.resolveRemote("https://not-a-partner.example/some_network", [], null, manifest),
    /not in blanc_investigator's allowed_peers/
  );
  assert.equal(web.requests.length, before, "no request reached the denied origin");
});
