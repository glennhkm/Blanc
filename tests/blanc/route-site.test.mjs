// Blanc's second agent site, /route/, holds the one network venues call: blanc_route_check.
// It lives under Blanc's origin because the official build allows one network per manifest.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { NETWORK_TARGETS } from "../../scripts/build-all.mjs";
import { loadOriginsConfig } from "../../scripts/package-dist.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const ROUTE = path.join(ROOT, "sites/blanc/route");

test("route site manifest names blanc_route_check and exposes search_route", async () => {
  const m = JSON.parse(await readFile(path.join(ROUTE, "agent-manifest.json"), "utf8"));
  assert.equal(m.networks[0].name, "blanc_route_check");
  assert.equal(m.networks[0].hocon, "./blanc_route_check.network.json");
  assert.deepEqual(m.actions.agentTools, ["search_route"]);
  assert.equal(m.peer_policy.mode, "closed");
});

test("route site has CORS on its public agent files, not on its bridge", async () => {
  const headers = await readFile(path.join(ROOT, "sites/blanc/_headers"), "utf8");
  const blocks = Object.fromEntries(
    headers.split(/\n(?=\/)/).map((b) => [b.split("\n")[0].trim(), b])
  );
  for (const p of [
    "/route/agent-manifest.json",
    "/route/blanc_route_check.network.json",
    "/route/links.json",
    "/route/agent-mcp.json",
    "/route/.well-known/nsdeploy.json",
    "/route/.well-known/nsdeploy-agent.json",
  ]) {
    assert.match(blocks[p] || "", /Access-Control-Allow-Origin: \*/, p);
  }
  assert.ok(!Object.keys(blocks).some((k) => k.startsWith("/route/bridge") || k === "/route/*"));
  assert.match(blocks["/route/runtime/sandbox-worker.js"] || "", /Content-Security-Policy: default-src 'none'/);
});

test("build-all lists the route site", () => {
  assert.ok(
    NETWORK_TARGETS.some(
      (t) => t.dir === "sites/blanc/route" && t.hocon === "blanc_route_check.hocon" && t.name === "Blanc route check"
    )
  );
});

test("origins config declares the route site under Blanc, called from a venue origin", async () => {
  const config = await loadOriginsConfig();
  assert.deepEqual(config.sites.blanc.subsites, [
    { dir: "route", hocon: "blanc_route_check.hocon", callerSite: "larkspur" },
  ]);
});
