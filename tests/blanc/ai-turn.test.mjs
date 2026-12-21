import test from "node:test";
import assert from "node:assert/strict";
import {
  AiBackoff,
  DEMO_LIMIT_NOTICES,
  SEARCH_TOOL,
  consumeTurnStream,
  decideFallback,
  toPlainText,
} from "../../sites/blanc/js/ai-turn.js";

async function* events(list, throwAfter = null) {
  for (const e of list) yield e;
  if (throwAfter) throw new Error(throwAfter);
}

test("toPlainText strips markdown but keeps words", () => {
  assert.equal(toPlainText("**Good news**: the _gray_ backpack"), "Good news: the gray backpack");
  assert.equal(toPlainText("- one\n- two"), "one\ntwo");
  assert.equal(toPlainText("1. first\n2. second"), "first\nsecond");
  assert.equal(toPlainText("| Venue | Status |\n|---|---|\n| Alderfield | Match |"), "Venue — Status\nAlderfield — Match");
  assert.equal(toPlainText("```js\nconst a = 1;\n```"), "const a = 1;");
  assert.equal(toPlainText("[Visit](https://x.test)"), "Visit (https://x.test)");
  assert.equal(toPlainText("## Result\nFound it"), "Result\nFound it");
  assert.equal(toPlainText("a\n\n\n\nb"), "a\n\nb");
  assert.equal(toPlainText("`code` here"), "code here");
  assert.equal(toPlainText(""), "");
  assert.equal(toPlainText(null), "");
});

test("consumeTurnStream streams only user-visible deltas", async () => {
  const deltas = [];
  const out = await consumeTurnStream(
    events([
      { type: "turn.started" },
      { type: "agent.output.delta", delta: "Hel", visibility: "user" },
      { type: "agent.output.delta", delta: "x", visibility: "developer" },
      { type: "agent.output.delta", delta: "lo", visibility: "user" },
      { type: "turn.completed", result: { text: "Hello **there**" } },
    ]),
    { onDelta: (t) => deltas.push(t) },
  );
  assert.deepEqual(deltas, ["Hel", "lo"]);
  assert.deepEqual(out, { ok: true, limited: false, text: "Hello there", searchStarted: false, error: "" });
});

test("consumeTurnStream falls back to joined deltas when the result has no text", async () => {
  const out = await consumeTurnStream(
    events([
      { type: "agent.output.delta", delta: "Hi ", visibility: "user" },
      { type: "agent.output.delta", delta: "*you*", visibility: "user" },
      { type: "turn.completed", result: {} },
    ]),
  );
  assert.equal(out.ok, true);
  assert.equal(out.text, "Hi you");
});

test("consumeTurnStream marks the search tool", async () => {
  const names = [];
  const out = await consumeTurnStream(
    events([
      { type: "tool.started", tool: { name: SEARCH_TOOL } },
      { type: "tool.completed", tool: { name: SEARCH_TOOL } },
      { type: "turn.completed", result: { text: "Done" } },
    ]),
    { onToolStarted: (n) => names.push(n), onToolEnded: (n) => names.push(`end:${n}`) },
  );
  assert.equal(SEARCH_TOOL, "website_search_venues");
  assert.deepEqual(names, [SEARCH_TOOL, `end:${SEARCH_TOOL}`]);
  assert.equal(out.searchStarted, true);
});

test("consumeTurnStream reports failure without throwing", async () => {
  const failed = await consumeTurnStream(events([{ type: "turn.failed", error: "LLM HTTP 429" }], "boom"));
  assert.equal(failed.ok, false);
  assert.equal(failed.error, "LLM HTTP 429");

  const thrown = await consumeTurnStream(events([], "network down"));
  assert.equal(thrown.ok, false);
  assert.ok(thrown.error.length > 0);

  const noEnd = await consumeTurnStream(events([{ type: "agent.output.delta", delta: "hi", visibility: "user" }]));
  assert.equal(noEnd.ok, false, "a stream without turn.completed is not a success");
});

test("consumeTurnStream keeps searchStarted when the turn fails after the search", async () => {
  const out = await consumeTurnStream(
    events([{ type: "tool.started", tool: { name: SEARCH_TOOL } }, { type: "turn.failed", error: "x" }]),
  );
  assert.equal(out.ok, false);
  assert.equal(out.searchStarted, true);
});

test("decideFallback", () => {
  assert.equal(decideFallback({ searchStarted: true }), "none");
  assert.equal(decideFallback({ searchStarted: false, parsed: { category: "backpack", color: "gray" } }), "quick-search");
  assert.equal(decideFallback({ searchStarted: false, parsed: { category: "other", color: "" } }), "ask-again");
  assert.equal(decideFallback({ searchStarted: false, parsed: { category: "backpack", color: "" } }), "quick-search");
  assert.equal(decideFallback({ searchStarted: false }), "ask-again");
});

test("AiBackoff closes after 3 failures in a row and resets on success", () => {
  const b = new AiBackoff();
  assert.equal(b.open, true);
  b.fail();
  b.fail();
  assert.equal(b.open, true);
  b.succeed();
  b.fail();
  b.fail();
  assert.equal(b.open, true);
  b.fail();
  assert.equal(b.open, false);
  const one = new AiBackoff(1);
  one.fail();
  assert.equal(one.open, false);
});

test("visibleReply drops cruse-ui blocks and AAOSA envelopes like the runtime's own chat", async () => {
  const { visibleReply } = await import("../../sites/blanc/js/ai-turn.js");
  assert.equal(visibleReply('Found it.\n```cruse-ui\n{"version":1}\n```'), "Found it.");
  assert.equal(visibleReply('Hi\n```cruse-ui\n{"version":1'), "Hi");
  assert.equal(visibleReply('{"Name":"x","Mode":"Fulfill","Response":"**Done**"}'), "Done");
  assert.equal(visibleReply('<tool_response>{"Name":"x","Mode":"Determine","Requirements":[{"description":"What color?"}]}</tool_response>'), "What color?");
  assert.equal(visibleReply('{"Name":"x","Mode":"Determine"}'), "");
  assert.equal(visibleReply("Plain **text**"), "Plain text");
});

test("consumeTurnStream cleans the final text the same way", async () => {
  const out = await consumeTurnStream(
    events([{ type: "turn.completed", result: { text: '{"Name":"b","Mode":"Fulfill","Response":"Ready"}' } }]),
  );
  assert.equal(out.text, "Ready");
});

test("a demo limit notice is not an AI answer, so the canvas still searches", async () => {
  for (const notice of DEMO_LIMIT_NOTICES) {
    const out = await consumeTurnStream(events([{ type: "turn.completed", result: { text: notice } }]));
    assert.equal(out.ok, false);
    assert.equal(out.limited, true);
    assert.equal(out.text, notice);
    assert.equal(out.searchStarted, false);
  }
});
