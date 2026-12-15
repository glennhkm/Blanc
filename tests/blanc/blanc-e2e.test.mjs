import test from "node:test";
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { PATHS } from "../../scripts/paths.mjs";

import { ActionRegistry } from "../../sites/blanc/runtime/actions.js";
import { registerBlancSiteActions } from "../../sites/blanc/site-actions.js";
import { BlancStore } from "../../sites/blanc/js/blanc-store.js";

const execFileAsync = promisify(execFile);
const BLANC_ROOT = path.resolve(import.meta.dirname, "../..");
const BLANC_SITE_DIR = path.join(BLANC_ROOT, "sites/blanc");
const SERVE_SCRIPT = PATHS.serveSite;
const CHECK_PARTNER = PATHS.checkPartner;

const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
const EXPECTED_PEERS = [
  "http://127.0.0.1:8081",
  "http://[::1]:8082",
  "http://127.0.0.1:8083",
  "https://flightrights-desk.bedir-ai.workers.dev",
];

async function collectFiles(dir, ignoreDirs = new Set()) {
  const out = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (ignoreDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await collectFiles(full, ignoreDirs)));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

async function startServer(siteDir) {
  const server = spawn(
    process.execPath,
    [SERVE_SCRIPT, siteDir, "--host", "127.0.0.1", "--port", "0"],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  let stdoutBuf = "";
  let stderrBuf = "";
  let baseUrl;
  try {
    baseUrl = await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn, val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(val);
      };
      const timer = setTimeout(() => {
        finish(reject, new Error(`Startup timeout.\nstdout: ${stdoutBuf}\nstderr: ${stderrBuf}`));
      }, 5000);

      server.stdout.on("data", (chunk) => {
        stdoutBuf += chunk.toString();
        const match = stdoutBuf.match(/^Open (http:\/\/127\.0\.0\.1:\d+\/)/m);
        if (match) finish(resolve, match[1].replace(/\/$/, ""));
      });
      server.stderr.on("data", (chunk) => {
        stderrBuf += chunk.toString();
      });
      server.once("error", (err) => finish(reject, err));
      server.once("exit", (code, sig) => {
        finish(reject, new Error(`Exited early (code=${code}, sig=${sig})\n${stderrBuf}`));
      });
    });
  } catch (err) {
    await stopServer(server);
    throw err;
  }
  return { server, baseUrl };
}

async function stopServer(server) {
  if (!server || server.pid === undefined || server.exitCode !== null || server.signalCode !== null) {
    return;
  }
  const exited = new Promise((resolve) => server.once("exit", resolve));
  server.kill("SIGINT");
  const killTimer = setTimeout(() => {
    if (server.exitCode === null && server.signalCode === null) {
      server.kill("SIGKILL");
    }
  }, 2000);
  try {
    await exited;
  } finally {
    clearTimeout(killTimer);
  }
}

test("Blanc site has zero imports escaping sites/blanc/ and zero unsafe DOM sinks", async () => {
  const files = await collectFiles(BLANC_SITE_DIR, new Set(["runtime", ".well-known"]));
  const jsFiles = files.filter((f) => f.endsWith(".js") || f.endsWith(".mjs"));
  assert.ok(jsFiles.length >= 6, "Expected custom Blanc JS modules");

  const importRe = /(?:from|import\s*\()\s*["']([^"']+)["']/g;
  const unsafeRe = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\s*\()/;

  for (const file of jsFiles) {
    const content = await readFile(file, "utf8");
    const rel = path.relative(BLANC_SITE_DIR, file);
    assert.ok(!unsafeRe.test(content), `Unsafe DOM/eval sink found in ${rel}`);

    for (const match of content.matchAll(importRe)) {
      const spec = match[1];
      if (!spec.startsWith(".")) continue;
      const resolved = path.resolve(path.dirname(file), spec);
      assert.ok(
        resolved.startsWith(BLANC_SITE_DIR + path.sep),
        `Import "${spec}" in ${rel} escapes sites/blanc/`
      );
    }
  }
});

test("Blanc manifest, compiled network, and CALL_BUDGET satisfy MVP 0.3 federation rules", async () => {
  const manifest = JSON.parse(await readFile(path.join(BLANC_SITE_DIR, "agent-manifest.json"), "utf8"));
  const network = JSON.parse(
    await readFile(path.join(BLANC_SITE_DIR, "blanc_investigator.network.json"), "utf8")
  );

  assert.equal(manifest.peer_policy.mode, "closed");
  assert.deepEqual(manifest.allowed_peers, EXPECTED_PEERS);
  assert.deepEqual(manifest.networks[0].sample_queries, network.metadata.sample_queries);

  const front = network.tools.find((t) => t.name === "blanc_investigator");
  assert.ok(front, "blanc_investigator front agent must exist");
  // Venues are searched by the search_venues site action through their bridges. FlightRights
  // Desk stays a peer agent, reached only through the internal baggage_rights agent. Each
  // agent lists the website tools it calls by name (toolbox agents, upstream runtime 2026-12-11).
  assert.deepEqual(front.tools, [
    "website_search_venues",
    "website_get_investigation_state",
    "website_verify_receipt_hash",
    "website_get_protocol_directory",
    "baggage_rights",
  ]);
  const rights = network.tools.find((t) => t.name === "baggage_rights");
  assert.deepEqual(rights.tools, [
    "website_get_investigation_state",
    "https://flightrights-desk.bedir-ai.workers.dev/flightrights_desk",
  ]);
  assert.deepEqual(Object.keys(rights.function.parameters.properties), ["request"], "callers pass plain text");
  for (const name of front.tools.filter((t) => t.startsWith("website_"))) {
    assert.ok(network.tools.some((t) => t.name === name && t.toolbox === name), `${name} is a toolbox agent`);
  }
  assert.deepEqual(manifest.actions.agentTools, [
    "search_venues",
    "get_investigation_state",
    "verify_receipt_hash",
    "get_protocol_directory",
  ]);

  // Expand replacement strings and verify CALL_BUDGET < 16,000 chars
  let expanded = front.instructions;
  for (const [k, v] of Object.entries(network.commondefs?.replacement_strings || {})) {
    expanded = expanded.replaceAll(`{${k}}`, v);
  }
  assert.ok(expanded.length < 5000, `Expanded instructions too long: ${expanded.length}`);

  const registry = new ActionRegistry();
  const scope = { base: "http://localhost:8080", network: "blanc_investigator" };
  registerBlancSiteActions({ register: (d) => registry.register(scope, d) }, {
    store: new BlancStore(),
    runAiSearch: async () => ({}),
  });
  const toolsJson = JSON.stringify(registry.catalog(scope));
  const totalBudget = expanded.length + toolsJson.length;
  assert.ok(totalBudget < 16000, `CALL_BUDGET exceeded 16000 chars (${totalBudget})`);
});

test("Blanc _headers grants CORS * on public JSON files and strict CSP on sandbox-worker.js", async () => {
  const headers = await readFile(path.join(BLANC_SITE_DIR, "_headers"), "utf8");
  for (const p of [
    "/agent-manifest.json",
    "/blanc_investigator.network.json",
    "/links.json",
    "/agent-mcp.json",
    "/.well-known/nsdeploy.json",
    "/.well-known/nsdeploy-agent.json",
  ]) {
    assert.ok(headers.includes(`${p}\n  Access-Control-Allow-Origin: *`), `Missing CORS * for ${p}`);
  }
  assert.ok(
    headers.includes(`/runtime/sandbox-worker.js\n  Content-Security-Policy: ${WORKER_CSP}`),
    "Missing strict CSP on /runtime/sandbox-worker.js"
  );
});

test("Live Blanc Hub passes official serve_site.mjs + check_partner.mjs discovery check", async () => {
  const { server, baseUrl } = await startServer(BLANC_SITE_DIR);
  try {
    const { stdout } = await execFileAsync(
      process.execPath,
      [CHECK_PARTNER, `${baseUrl}/blanc_investigator`, "--origin", "http://127.0.0.1:8081"],
      { cwd: BLANC_ROOT, timeout: 15000 }
    );
    assert.match(stdout, /^OK:.*can be called from http:\/\/127\.0\.0\.1:8081\./m);
    assert.match(stdout, /Its bridge loads .*\/bridge\/bridge-actions\.js\./);
  } finally {
    await stopServer(server);
  }
});
