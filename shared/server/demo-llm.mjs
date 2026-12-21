// demo-llm.mjs: the publisher-funded demo router every Blanc demo site serves (Open Agentic Web
// spec §4, "Default inference"). A page calls <its own origin>/api/demo/v1/chat/completions with
// no key; this handler adds the site's OpenRouter key, which lives only in the server's secret
// store (Cloudflare Pages secret OPENROUTER_API_KEY, or .dev.vars locally), and pins the model.
//
// Source of truth: blanc/shared/server/. scripts/sync-shared.mjs copies it to <site>/server/.
// It runs unchanged in the Cloudflare Pages worker (_worker.js) and in the local dev front
// (scripts/dev-front.mjs): plain Fetch API Request in, Response out.
//
// Guards, cheapest first: same-origin only, size and shape checks, a per-visitor and a
// global rate limit, the model pinned to Claude Haiku, output capped. Nothing is logged.

export const DEMO_PATH = "/api/demo/v1";
export const DEMO_MODEL = "anthropic/claude-haiku-5.5";
export const DEMO_MODEL_LABEL = "Claude Haiku 5.5";
export const DEMO_PROVIDER_LABEL = "OpenRouter";
export const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";

const MAX_BODY_BYTES = 256 * 1024;
const MAX_MESSAGES = 80;
const MAX_TOOLS = 32;
const MAX_OUTPUT_TOKENS = 1024;
const ROLES = new Set(["system", "user", "assistant", "tool"]);

const CONNECT_HINT = "Or connect your own provider in AI settings.";
export const TEXT = Object.freeze({
  origin: "The demo AI only answers this site's own page.",
  notSetUp: "The demo AI is not set up on this site yet. Connect your own provider in AI settings.",
  tooLong: `This conversation is too long for the demo. Start a new search. ${CONNECT_HINT}`,
  badRequest: "The demo AI could not read this request.",
  busy: `The demo AI is busy. Wait a minute and try again. ${CONNECT_HINT}`,
  limited: "You have reached the demo AI's free limit. Try again in a few minutes, or connect your own provider in AI settings.",
  usedUp: "The demo AI's free allowance is used up for now. To keep chatting, connect your own provider in AI settings.",
  failed: `The demo AI could not answer right now. Try again. ${CONNECT_HINT}`,
});

export function isDemoPath(pathname) {
  return typeof pathname === "string" && pathname.startsWith(`${DEMO_PATH}/`);
}

function plain(status, text, extra = {}) {
  return new Response(text, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extra,
    },
  });
}

/**
 * Fixed-window counters, one per visitor and one for everyone. In a Cloudflare isolate the
 * state is per isolate, so this is a soft guard; the hard budget is the spending limit set
 * on the OpenRouter key itself.
 */
export class RateLimiter {
  constructor({ perVisitor = 40, total = 400, windowMs = 10 * 60_000, now = Date.now } = {}) {
    this.perVisitor = perVisitor;
    this.total = total;
    this.windowMs = windowMs;
    this.now = now;
    this.windowStart = now();
    this.count = 0;
    this.visitors = new Map();
  }

  allow(visitor) {
    const t = this.now();
    if (t - this.windowStart >= this.windowMs) {
      this.windowStart = t;
      this.count = 0;
      this.visitors.clear();
    }
    const used = this.visitors.get(visitor) || 0;
    if (used >= this.perVisitor || this.count >= this.total) return false;
    this.visitors.set(visitor, used + 1);
    this.count += 1;
    return true;
  }
}

function validMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) return false;
  return messages.every((m) => m && typeof m === "object" && ROLES.has(m.role));
}

/** Build only the fields the demo pays for; everything else the page sent is dropped. */
function upstreamBody(input) {
  const body = {
    model: DEMO_MODEL,
    messages: input.messages,
    stream: true,
    max_tokens: Math.min(Number(input.max_tokens) > 0 ? Number(input.max_tokens) : MAX_OUTPUT_TOKENS, MAX_OUTPUT_TOKENS),
  };
  if (Array.isArray(input.tools) && input.tools.length) {
    body.tools = input.tools;
    body.tool_choice = input.tool_choice === "none" ? "none" : "auto";
  }
  return body;
}

/**
 * The allowance is spent: an ordinary 200 chat reply, in the same stream format, that asks for
 * the visitor's own provider. An error status would make the router look down. It names no
 * model, because none wrote it.
 */
function limitNotice(text) {
  const chunk = (delta, finish_reason) => `data: ${JSON.stringify({
    id: "blanc-demo-limit",
    object: "chat.completion.chunk",
    choices: [{ index: 0, delta, finish_reason }],
  })}\n\n`;
  return sse(chunk({ role: "assistant", content: text }, null) + chunk({}, "stop") + "data: [DONE]\n\n");
}

function sse(body) {
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** OpenRouter reports a spent key limit as 402 or 403; a 403 can also be a real refusal. */
async function allowanceSpent(upstream) {
  if (upstream.status === 402) return true;
  if (upstream.status !== 403) return false;
  const body = await upstream.text().catch(() => "");
  return /openrouter_key_limit|(?:budget|key) limit exceeded/i.test(body);
}

function upstreamFailure(status) {
  if (status === 429) return plain(429, TEXT.busy, { "Retry-After": "60" });
  return plain(502, TEXT.failed);
}

/**
 * @param {{ apiKey?: string, fetchImpl?: typeof fetch, limiter?: RateLimiter, referer?: string }} options
 */
export function createDemoLlm({ apiKey = "", fetchImpl = fetch, limiter = new RateLimiter() } = {}) {
  async function chat(request, url) {
    if (request.method !== "POST") return plain(405, TEXT.badRequest, { Allow: "POST" });
    const origin = request.headers.get("Origin");
    if (!origin || origin !== url.origin) return plain(403, TEXT.origin);
    if (!apiKey) return plain(503, TEXT.notSetUp);

    const declared = Number(request.headers.get("Content-Length") || 0);
    if (declared > MAX_BODY_BYTES) return plain(413, TEXT.tooLong);
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return plain(413, TEXT.tooLong);

    let input;
    try {
      input = JSON.parse(raw);
    } catch {
      return plain(400, TEXT.badRequest);
    }
    if (!input || typeof input !== "object" || !validMessages(input.messages)) return plain(400, TEXT.badRequest);
    if (input.tools !== undefined && (!Array.isArray(input.tools) || input.tools.length > MAX_TOOLS)) {
      return plain(400, TEXT.badRequest);
    }

    const visitor = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Blanc-Client-IP") || "local";
    if (!limiter.allow(visitor)) return limitNotice(TEXT.limited);

    let upstream;
    try {
      upstream = await fetchImpl(OPENROUTER_CHAT_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "HTTP-Referer": url.origin,
          "X-Title": "Blanc demo",
        },
        body: JSON.stringify(upstreamBody(input)),
        signal: request.signal,
      });
    } catch {
      return plain(502, TEXT.failed);
    }
    if (!upstream.ok || !upstream.body) {
      if (await allowanceSpent(upstream)) return limitNotice(TEXT.usedUp);
      // Never copy the body into the reply: provider errors can echo request details.
      await upstream.body?.cancel().catch(() => {});
      return upstreamFailure(upstream.status);
    }
    return sse(upstream.body);
  }

  function status() {
    return new Response(
      JSON.stringify({ available: Boolean(apiKey), model: DEMO_MODEL_LABEL, provider: DEMO_PROVIDER_LABEL }),
      { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }
    );
  }

  return {
    /** @param {Request} request */
    async handle(request) {
      const url = new URL(request.url);
      const sub = url.pathname.slice(DEMO_PATH.length);
      if (sub === "/status") {
        return request.method === "GET" ? status() : plain(405, TEXT.badRequest, { Allow: "GET" });
      }
      if (sub === "/chat/completions") return chat(request, url);
      return plain(404, "Not found.");
    },
  };
}
