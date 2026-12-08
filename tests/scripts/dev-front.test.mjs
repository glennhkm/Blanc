import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { headersForPath, loadDemoKey, parseDevVars, parseFrontArgs, parseHeadersFile, startFront } from "../../scripts/dev-front.mjs";

test("reads the demo key from the environment first, then .dev.vars", async () => {
  assert.deepEqual(parseDevVars('# c\nOPENROUTER_API_KEY="abc"\nOTHER = x \n'), { OPENROUTER_API_KEY: "abc", OTHER: "x" });
  const dir = await mkdtemp(path.join(os.tmpdir(), "blanc-devvars-"));
  const file = path.join(dir, ".dev.vars");
  await writeFile(file, "OPENROUTER_API_KEY=from-file\n");
  assert.equal(await loadDemoKey({ env: {}, file }), "from-file");
  assert.equal(await loadDemoKey({ env: { OPENROUTER_API_KEY: "from-env" }, file }), "from-env");
  assert.equal(await loadDemoKey({ env: {}, file: path.join(dir, "missing") }), "");
});

test("serves the demo route itself and passes every other path to the site server", async () => {
  const site = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain", "X-From": "site" });
    res.end(`site:${req.url}`);
  });
  await new Promise((r) => site.listen(0, "127.0.0.1", r));
  const front = await startFront({ port: 0, upstreamPort: site.address().port, apiKey: "" });
  const base = `http://127.0.0.1:${front.address().port}`;
  try {
    const page = await fetch(`${base}/index.html?x=1`);
    assert.equal(page.headers.get("x-from"), "site");
    assert.equal(await page.text(), "site:/index.html?x=1");

    const status = await fetch(`${base}/api/demo/v1/status`);
    assert.deepEqual(await status.json(), { available: false, model: "Claude Haiku 5.5", provider: "OpenRouter" });

    const chat = await fetch(`${base}/api/demo/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: base },
      body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
    });
    assert.equal(chat.status, 503, "no key locally means not set up, never a call out");
  } finally {
    front.close();
    site.close();
  }
});

test("front arguments name a loopback host, a public port and a private upstream port", () => {
  assert.deepEqual(parseFrontArgs([]), { host: "127.0.0.1", port: 8080, upstreamPort: 18080, siteDir: "", vault: "" });
  assert.deepEqual(parseFrontArgs(["--host", "::1", "--port", "8082", "--upstream", "18082"]), { host: "::1", port: 8082, upstreamPort: 18082, siteDir: "", vault: "" });
  assert.throws(() => parseFrontArgs(["--host", "0.0.0.0"]), /loopback/);
  assert.throws(() => parseFrontArgs(["--port", "x"]), /Ports/);
  assert.throws(() => parseFrontArgs(["--nope", "1"]), /Unknown/);
  assert.equal(parseFrontArgs(["--site", "sites/blanc"]).siteDir, "sites/blanc");
});

test("a venue front on [::1] serves its own demo route", async () => {
  const site = http.createServer((req, res) => res.end("venue"));
  await new Promise((r) => site.listen(0, "127.0.0.1", r));
  const front = await startFront({ host: "::1", port: 0, upstreamPort: site.address().port, apiKey: "" });
  const base = `http://[::1]:${front.address().port}`;
  try {
    assert.equal(await (await fetch(`${base}/`)).text(), "venue");
    const refused = await fetch(`${base}/api/demo/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:8080" },
      body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
    });
    assert.equal(refused.status, 403, "another origin cannot spend this venue's demo");
  } finally {
    front.close();
    site.close();
  }
});

test("the front applies the site's _headers like Pages does, so sub-path agent files get CORS", async () => {
  const rules = parseHeadersFile("/a.json\n  Access-Control-Allow-Origin: *\n\n/route/a.json\n  Access-Control-Allow-Origin: *\n  X-Two: 2\n# comment\n");
  assert.deepEqual(headersForPath(rules, "/route/a.json"), { "Access-Control-Allow-Origin": "*", "X-Two": "2" });
  assert.deepEqual(headersForPath(rules, "/route/b.json"), {});

  const dir = await mkdtemp(path.join(os.tmpdir(), "blanc-front-headers-"));
  await writeFile(path.join(dir, "_headers"), "/route/agent-manifest.json\n  Access-Control-Allow-Origin: *\n");
  const site = http.createServer((req, res) => res.end("{}"));
  await new Promise((r) => site.listen(0, "127.0.0.1", r));
  const front = await startFront({ port: 0, upstreamPort: site.address().port, apiKey: "", siteDir: dir });
  const base = `http://127.0.0.1:${front.address().port}`;
  try {
    assert.equal((await fetch(`${base}/route/agent-manifest.json`)).headers.get("access-control-allow-origin"), "*");
    assert.equal((await fetch(`${base}/route/private.json`)).headers.get("access-control-allow-origin"), null);
  } finally {
    front.close();
    site.close();
  }
});

test("parseFrontArgs accepts --vault and rejects unknown venues", () => {
  assert.equal(parseFrontArgs(["--vault", "larkspur"]).vault, "larkspur");
  assert.throws(() => parseFrontArgs(["--vault", "gotham"]), /vault/);
});

test("a venue front serves the vault API from a local SQLite file", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "blanc-front-vault-"));
  const site = http.createServer((req, res) => res.end("static"));
  await new Promise((r) => site.listen(0, "127.0.0.1", r));
  const front = await startFront({ port: 0, upstreamPort: site.address().port, apiKey: "", vault: "windbell", dataDir: dir });
  const base = `http://127.0.0.1:${front.address().port}`;
  try {
    const res = await fetch(`${base}/api/public/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: base },
      body: JSON.stringify({ category: "backpack", color: "gray", date: "2026-12-02" }),
    });
    const body = await res.json();
    assert.equal(body.candidates[0].candidateId, "WG-204");
    assert.equal(await (await fetch(`${base}/index.html`)).text(), "static");
    assert.equal((await fetch(`${base}/media/x`)).status, 401);
  } finally {
    front.close();
    site.close();
  }
});
