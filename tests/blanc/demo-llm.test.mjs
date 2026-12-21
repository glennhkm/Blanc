import test from "node:test";
import assert from "node:assert/strict";
import {
  DEMO_MODEL,
  DEMO_PATH,
  RateLimiter,
  TEXT,
  createDemoLlm,
  isDemoPath,
} from "../../shared/server/demo-llm.mjs";
import { DEMO_LIMIT_NOTICES } from "../../sites/blanc/js/ai-turn.js";
import { LlmClient } from "../../sites/blanc/runtime/llm.js";

const SITE = "https://blanc.example";
const KEY = "test-openrouter-key";

function chatRequest(body, { origin = SITE, ip = "203.0.113.7", method = "POST", path = "/chat/completions" } = {}) {
  const headers = { "Content-Type": "application/json", "CF-Connecting-IP": ip };
  if (origin) headers.Origin = origin;
  return new Request(`${SITE}${DEMO_PATH}${path}`, {
    method,
    headers,
    body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  });
}

const validBody = () => ({
  model: "alibaba/qwen3.8-flash",
  messages: [
    { role: "system", content: "You are Blanc." },
    { role: "user", content: "I lost a gray backpack." },
  ],
  tools: [{ type: "function", function: { name: "website_x", parameters: { type: "object" } } }],
  tool_choice: "auto",
  temperature: 2,
  max_tokens: 50000,
  stream: true,
});

function fakeUpstream({ status = 200, body = "data: {\"model\":\"anthropic/claude-haiku-5.5\"}\n\ndata: [DONE]\n\n" } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return new Response(body, { status, headers: { "Content-Type": status === 200 ? "text/event-stream" : "application/json" } });
  };
  return { calls, fetchImpl };
}

/** Read a reply the way the page does: with the official runtime's own stream parser. */
async function readLikeThePage(res) {
  const deltas = [];
  const reply = await LlmClient.prototype._readSse.call({ trace: null }, res, (d) => deltas.push(d), null, undefined);
  return { ...reply, deltas };
}

async function assertLimitNotice(res, text) {
  assert.equal(res.status, 200, "an ordinary reply, so the router never looks down");
  assert.match(res.headers.get("Content-Type"), /^text\/event-stream/);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const reply = await readLikeThePage(res);
  assert.equal(reply.content, text);
  assert.deepEqual(reply.deltas, [text]);
  assert.equal(reply.finishReason, "stop");
  assert.deepEqual(reply.toolCalls, []);
  assert.equal(reply.model, null, "no model wrote this, so none is named");
}

test("recognizes only paths under the demo route", () => {
  assert.equal(isDemoPath(`${DEMO_PATH}/chat/completions`), true);
  assert.equal(isDemoPath(`${DEMO_PATH}/status`), true);
  assert.equal(isDemoPath("/api/demo"), false);
  assert.equal(isDemoPath("/index.html"), false);
});

test("forwards a chat to OpenRouter with the secret key and the model pinned to Claude Haiku", async () => {
  const { calls, fetchImpl } = fakeUpstream();
  const demo = createDemoLlm({ apiKey: KEY, fetchImpl });
  const res = await demo.handle(chatRequest(validBody()));
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type"), /text\/event-stream/);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.match(await res.text(), /\[DONE\]/);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${KEY}`);
  const sent = calls[0].body;
  assert.equal(DEMO_MODEL, "anthropic/claude-haiku-5.5");
  assert.equal(sent.model, DEMO_MODEL, "a page cannot pick a pricier model");
  assert.equal(sent.stream, true);
  assert.ok(sent.max_tokens <= 1024, "output is capped");
  assert.equal(sent.temperature, undefined, "unknown fields are dropped");
  assert.deepEqual(sent.messages, validBody().messages);
  assert.deepEqual(sent.tools, validBody().tools);
  assert.equal(sent.tool_choice, "auto");
});

test("never sends the key to the page", async () => {
  const { fetchImpl } = fakeUpstream({ status: 401, body: `{"error":"bad key ${KEY}"}` });
  const demo = createDemoLlm({ apiKey: KEY, fetchImpl });
  const res = await demo.handle(chatRequest(validBody()));
  const text = await res.text();
  assert.equal(res.status, 502);
  assert.ok(!text.includes(KEY));
  assert.match(res.headers.get("Content-Type"), /^text\/plain/);
});

test("refuses calls from another origin, or with no origin", async () => {
  const { calls, fetchImpl } = fakeUpstream();
  const demo = createDemoLlm({ apiKey: KEY, fetchImpl });
  const other = await demo.handle(chatRequest(validBody(), { origin: "https://evil.example" }));
  assert.equal(other.status, 403);
  const none = await demo.handle(chatRequest(validBody(), { origin: "" }));
  assert.equal(none.status, 403);
  assert.equal(calls.length, 0);
});

test("explains, in plain text, when the demo key is not set up", async () => {
  const { calls, fetchImpl } = fakeUpstream();
  const demo = createDemoLlm({ apiKey: "", fetchImpl });
  const res = await demo.handle(chatRequest(validBody()));
  assert.equal(res.status, 503);
  assert.match(res.headers.get("Content-Type"), /^text\/plain/);
  assert.match(await res.text(), /connect your own provider/i);
  assert.equal(calls.length, 0);
});

test("reports status without revealing the key", async () => {
  const on = createDemoLlm({ apiKey: KEY, fetchImpl: fakeUpstream().fetchImpl });
  const res = await on.handle(chatRequest(null, { method: "GET", path: "/status" }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body, { available: true, model: "Claude Haiku 5.5", provider: "OpenRouter" });

  const off = createDemoLlm({ apiKey: "", fetchImpl: fakeUpstream().fetchImpl });
  assert.equal((await (await off.handle(chatRequest(null, { method: "GET", path: "/status" }))).json()).available, false);
});

test("rejects malformed, oversized and wrong-method requests before spending anything", async () => {
  const { calls, fetchImpl } = fakeUpstream();
  const demo = createDemoLlm({ apiKey: KEY, fetchImpl });
  assert.equal((await demo.handle(chatRequest("{not json"))).status, 400);
  assert.equal((await demo.handle(chatRequest({ messages: [] }))).status, 400);
  assert.equal((await demo.handle(chatRequest({ messages: [{ role: "wizard", content: "x" }] }))).status, 400);
  const huge = { messages: [{ role: "user", content: "x".repeat(300_000) }] };
  assert.equal((await demo.handle(chatRequest(huge))).status, 413);
  assert.equal((await demo.handle(chatRequest(null, { method: "GET" }))).status, 405);
  assert.equal((await demo.handle(chatRequest(validBody(), { path: "/embeddings" }))).status, 404);
  assert.equal(calls.length, 0);
});

test("a visitor over the limit gets a chat reply asking for their own key", async () => {
  let t = 0;
  const limiter = new RateLimiter({ perVisitor: 2, total: 100, windowMs: 60_000, now: () => t });
  const { calls, fetchImpl } = fakeUpstream();
  const demo = createDemoLlm({ apiKey: KEY, fetchImpl, limiter });
  await demo.handle(chatRequest(validBody()));
  await demo.handle(chatRequest(validBody()));
  await assertLimitNotice(await demo.handle(chatRequest(validBody())), TEXT.limited);
  assert.equal(calls.length, 2, "the notice costs nothing");
  assert.match(TEXT.limited, /connect your own provider/i);
  await demo.handle(chatRequest(validBody(), { ip: "198.51.100.2" }));
  assert.equal(calls.length, 3, "other visitors still work");
  t = 61_000;
  await demo.handle(chatRequest(validBody()));
  assert.equal(calls.length, 4, "the window resets");
});

test("a global cap protects the key even across many visitors", async () => {
  const limiter = new RateLimiter({ perVisitor: 100, total: 2, windowMs: 60_000, now: () => 0 });
  const { calls, fetchImpl } = fakeUpstream();
  const demo = createDemoLlm({ apiKey: KEY, fetchImpl, limiter });
  await demo.handle(chatRequest(validBody(), { ip: "1.1.1.1" }));
  await demo.handle(chatRequest(validBody(), { ip: "2.2.2.2" }));
  await assertLimitNotice(await demo.handle(chatRequest(validBody(), { ip: "3.3.3.3" })), TEXT.limited);
  assert.equal(calls.length, 2);
});

test("a spent allowance is a chat reply, whichever way OpenRouter reports it", async () => {
  const keyLimit = JSON.stringify({
    error: { code: 403, message: `Budget limit exceeded ${KEY}`, metadata: { limit_source: "openrouter_key_limit" } },
  });
  for (const upstream of [{ status: 402, body: "{}" }, { status: 403, body: keyLimit }]) {
    const demo = createDemoLlm({ apiKey: KEY, fetchImpl: fakeUpstream(upstream).fetchImpl });
    await assertLimitNotice(await demo.handle(chatRequest(validBody())), TEXT.usedUp);
  }
  assert.match(TEXT.usedUp, /connect your own provider/i);
});

test("real provider faults stay errors", async () => {
  for (const [status, expected] of [[403, 502], [500, 502], [429, 429]]) {
    const demo = createDemoLlm({ apiKey: KEY, fetchImpl: fakeUpstream({ status, body: '{"error":{"message":"no"}}' }).fetchImpl });
    const res = await demo.handle(chatRequest(validBody()));
    assert.equal(res.status, expected);
    assert.match(res.headers.get("Content-Type"), /^text\/plain/);
  }
});

test("the page knows exactly the notices the server sends", () => {
  assert.deepEqual([...DEMO_LIMIT_NOTICES].sort(), [TEXT.limited, TEXT.usedUp].sort());
});
