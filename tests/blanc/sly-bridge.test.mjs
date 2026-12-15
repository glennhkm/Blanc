import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { attachClaimantSlyData, CLAIMANT_SLY_KEY } from "../../sites/blanc/js/sly-bridge.js";

function fakeEngine() {
  const calls = [];
  return {
    calls,
    async runTurn(text, options = {}) {
      calls.push({ text, options });
      return { text: "ok" };
    },
  };
}

test("runTurn receives the claimant vault as sly_data, alongside the runtime's own keys", async () => {
  const engine = fakeEngine();
  let vault = Object.freeze({ fullName: "Rina Pratama" });
  attachClaimantSlyData(engine, () => vault);

  const callerOptions = { slyData: { backend_token: "demo-token" }, interaction: { id: 1 } };
  await engine.runTurn("hello", callerOptions);
  const sent = engine.calls[0].options;
  assert.equal(CLAIMANT_SLY_KEY, "blanc_claimant");
  assert.deepEqual(sent.slyData, { backend_token: "demo-token", blanc_claimant: { fullName: "Rina Pratama" } });
  assert.deepEqual(sent.interaction, { id: 1 }, "other options pass through");
  assert.deepEqual(callerOptions.slyData, { backend_token: "demo-token" }, "caller options are not mutated");

  vault = Object.freeze({ email: "rina@example.com" });
  await engine.runTurn("again");
  assert.deepEqual(engine.calls[1].options.slyData, { blanc_claimant: { email: "rina@example.com" } }, "read fresh each turn");
});

test("an empty vault adds no sly_data key", async () => {
  const engine = fakeEngine();
  attachClaimantSlyData(engine, () => Object.freeze({}));
  await engine.runTurn("hi", { slyData: { backend_token: "t" } });
  assert.deepEqual(engine.calls[0].options.slyData, { backend_token: "t" });
});

test("a throwing vault reader never breaks the turn", async () => {
  const engine = fakeEngine();
  attachClaimantSlyData(engine, () => {
    throw new Error("boom");
  });
  const result = await engine.runTurn("hi");
  assert.equal(result.text, "ok");
  assert.deepEqual(engine.calls[0].options.slyData, {});
});

test("attaching twice does not double-wrap; missing engine is a no-op", async () => {
  const engine = fakeEngine();
  assert.equal(attachClaimantSlyData(engine, () => ({ phone: "1" })), true);
  assert.equal(attachClaimantSlyData(engine, () => ({ phone: "2" })), false);
  await engine.runTurn("hi");
  assert.equal(engine.calls.length, 1);
  assert.equal(attachClaimantSlyData(null, () => ({})), false);
  assert.equal(attachClaimantSlyData({}, () => ({})), false);
});

test("the investigator network never lets sly_data cross to peers or tools", async () => {
  const url = new URL("../../sites/blanc/blanc_investigator.network.json", import.meta.url);
  const network = JSON.parse(await readFile(url, "utf8"));
  const tools = Array.isArray(network.tools) ? network.tools : [];
  assert.ok(tools.length > 0);
  for (const tool of tools) {
    const downstream = tool?.allow?.to_downstream?.sly_data;
    assert.equal(downstream, undefined, `${tool.name} must not forward sly_data downstream`);
  }
});

test("no agent in any of our networks has an allow block, so no sly_data crosses a site boundary", async () => {
  // Since upstream 2026-12-12 the calling agent's allow block decides what a peer gets and what
  // comes back, and the front-man's to_upstream decides what a caller gets. None may exist.
  const files = [
    "sites/blanc/blanc_investigator.network.json",
    "sites/blanc/route/blanc_route_check.network.json",
    "sites/alderfield-airport/alderfield_vault.network.json",
    "sites/larkspur-air/larkspur_vault.network.json",
    "sites/windbell-grand/windbell_vault.network.json",
  ];
  for (const file of files) {
    const network = JSON.parse(await readFile(new URL(`../../${file}`, import.meta.url), "utf8"));
    for (const tool of network.tools) assert.equal(tool.allow, undefined, `${file}: ${tool.name}`);
  }
});

// --- Proof with the runtime's own code against Blanc's real compiled network ---

const RUNTIME = new URL("../../sites/blanc/runtime/", import.meta.url);

test("runtime pins: peers get allow-filtered sly_data and traces redact it (re-review if this fails)", async () => {
  const runner = await readFile(new URL("runner.js", RUNTIME), "utf8");
  const engine = await readFile(new URL("engine.js", RUNTIME), "utf8");
  assert.ok(
    runner.includes(
      "const downstreamSly = filterSlyData(ctx.slyData, allowedDownstreamSly(callerSpec) || []);"
    ),
    "peer calls must still filter sly_data through the calling agent's allow block"
  );
  assert.ok(
    runner.includes("const accepted = filterSlyData(returned, allowedFromDownstreamSly(callerSpec));"),
    "sly_data a peer returns must pass the calling agent's from_downstream allow block"
  );
  assert.ok(
    engine.includes("return filterSlyData(slyData, allowedUpstreamSly(network.getAgentSpec(network.findFrontMan())));"),
    "only allow.to_upstream keys leave a turn as private data shown to the visitor"
  );
  assert.ok(
    engine.includes("requestPayload: { ...request, sly_data: redactSlyData(request.sly_data) },"),
    "remote_call traces must still redact sly_data"
  );
  for (const file of ["llm.js", "model.js"]) {
    const src = await readFile(new URL(file, RUNTIME), "utf8");
    assert.ok(!/sly_?data/i.test(src), `${file} must not touch sly_data (it would reach the LLM)`);
  }
});

test("with Blanc's real network, a peer call carries no claimant data and the trace shows no values", async () => {
  const { AgentNetwork, filterSlyData, allowedDownstreamSly, redactSlyData } = await import(
    new URL("kernel.js", RUNTIME).href
  );
  const config = JSON.parse(await readFile(new URL("../blanc_investigator.network.json", RUNTIME), "utf8"));
  const network = new AgentNetwork(config, "blanc_investigator");
  const frontMan = network.findFrontMan();
  assert.ok(frontMan, "network has a front man");

  const ctxSly = { backend_token: "demo", blanc_claimant: { fullName: "Rina Pratama", email: "rina@example.com" } };
  // Exactly what runner.js does before invoking a peer session, for every agent that could call one:
  let downstream = {};
  for (const tool of config.tools) {
    downstream = filterSlyData(ctxSly, allowedDownstreamSly(network.getAgentSpec(tool.name)) || []);
    assert.deepEqual(downstream, {}, `${tool.name}: peers receive no sly_data at all`);
  }
  assert.ok(!JSON.stringify(redactSlyData(downstream) ?? {}).includes("Rina"));
  // And if a future allow block ever let the key through, the trace still shows no values:
  assert.deepEqual(redactSlyData(ctxSly), { backend_token: "<redacted>", blanc_claimant: "<redacted>" });
});
