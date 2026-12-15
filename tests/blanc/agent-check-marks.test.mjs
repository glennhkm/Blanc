import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

// The organizer's Stage 1 page check (conformance/check_site.mjs) tries the reference
// runtime's #ns-input first, which Blanc mounts hidden. The data-agent-check marks point it
// at the composer a visitor actually uses.
const ROOT = path.resolve(import.meta.dirname, "../..");

test("Blanc's visible composer carries the Stage 1 check marks", async () => {
  const html = await readFile(path.join(ROOT, "sites/blanc/index.html"), "utf8");
  assert.match(html, /<input[^>]*id="chat-input"[^>]*data-agent-check="input"/);
  assert.match(html, /<button[^>]*id="chat-send-btn"[^>]*data-agent-check="send"/);
  assert.equal((html.match(/data-agent-check="input"/g) || []).length, 1);
});
