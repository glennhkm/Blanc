import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadDemoKey, parseDevVars, startBlancFront } from "../../scripts/dev-blanc-front.mjs";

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
  const front = await startBlancFront({ port: 0, upstreamPort: site.address().port, apiKey: "" });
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
