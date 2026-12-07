// ai-turn.js: pure helpers for one AI turn in the Blanc canvas.
//
// The official runtime streams a turn as events (engine.streamTurn). The canvas shows only
// the user-visible text, as plain text in a Blanc bubble, and needs to know whether the
// search action ran so a failed turn never searches twice. No DOM here.

export const SEARCH_TOOL = "website_search_venues";

/** Reduce model Markdown to readable plain text. Line based; never parses HTML. */
export function toPlainText(markdown) {
  const lines = String(markdown ?? "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  for (const raw of lines) {
    let line = raw;
    if (/^\s*```/.test(line)) continue; // fence markers; keep the inner text
    if (/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line)) continue; // table rule
    if (/^\s*\|.*\|\s*$/.test(line)) {
      line = line
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((cell) => cell.trim())
        .filter(Boolean)
        .join(" — ");
    }
    line = line
      .replace(/^\s{0,3}#{1,6}\s+/, "")
      .replace(/^\s{0,3}>\s?/, "")
      .replace(/^\s*(?:[-*+•]|\d{1,3}[.)])\s+/, "")
      .replace(/!?\[([^\]]*)\]\(([^)\s]+)\)/g, "$1 ($2)")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/(\*\*|__)(.+?)\1/g, "$2")
      .replace(/(^|[^\w*])[*_]([^*_\n]+?)[*_](?=[^\w*]|$)/g, "$1$2")
      .replace(/\s+$/, "");
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * The human-facing part of a final answer, as the runtime's own chat shows it (ui.js
 * visibleText): no ```cruse-ui``` blocks, and an AAOSA envelope is reduced to its Response
 * or its Requirements. Then plain text.
 */
export function visibleReply(text) {
  let out = String(text ?? "").replace(/```cruse-ui[\s\S]*?```/gi, "").trim();
  const open = out.search(/```cruse-ui/i);
  if (open >= 0) out = out.slice(0, open).trim();
  out = unwrapEnvelope(out);
  return toPlainText(out);
}

function unwrapEnvelope(text) {
  const t = text.replace(/<\/?tool_(?:response|call)>/gi, "").trim();
  if (!/"Mode"\s*:/.test(t) || !t.includes("{")) return t;
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (end <= start) return t;
  let obj = null;
  try {
    obj = JSON.parse(t.slice(start, end + 1));
  } catch {
    return t;
  }
  if (!obj || typeof obj !== "object" || obj.Mode === undefined || (obj.Name === undefined && obj.Inquiry === undefined)) {
    return t;
  }
  if (typeof obj.Response === "string" && obj.Response.trim()) return obj.Response.trim();
  if (Array.isArray(obj.Requirements)) {
    const asks = obj.Requirements.map((r) => r && (r.description || r.title)).filter((q) => typeof q === "string" && q);
    if (asks.length) return asks.join("\n");
  }
  return "";
}

/**
 * Read a runtime turn stream. Never throws.
 * @returns {Promise<{ ok: boolean, text: string, searchStarted: boolean, error: string }>}
 */
export async function consumeTurnStream(stream, { onDelta, onToolStarted, onToolEnded } = {}) {
  let joined = "";
  let searchStarted = false;
  let completed = null;
  let error = "";
  try {
    for await (const event of stream) {
      const type = event?.type;
      if (type === "agent.output.delta") {
        if (event.visibility !== "user" || typeof event.delta !== "string") continue;
        joined += event.delta;
        onDelta?.(event.delta);
      } else if (type === "tool.started") {
        const name = String(event.tool?.name || "");
        if (name === SEARCH_TOOL) searchStarted = true;
        onToolStarted?.(name);
      } else if (type === "tool.completed" || type === "tool.failed") {
        onToolEnded?.(String(event.tool?.name || ""));
      } else if (type === "turn.completed") {
        completed = event.result || {};
      } else if (type === "turn.failed") {
        error = String(event.error?.message || event.error || "The AI turn failed.");
      }
    }
  } catch (err) {
    if (!error) error = String(err?.message || err || "The AI turn failed.");
  }
  if (completed && !error) {
    const text = visibleReply(typeof completed.text === "string" && completed.text.trim() ? completed.text : joined);
    return { ok: true, text, searchStarted, error: "" };
  }
  return { ok: false, text: visibleReply(joined), searchStarted, error: error || "The AI turn ended early." };
}

/** What the canvas does after a failed turn. */
export function decideFallback({ searchStarted = false, parsed = null } = {}) {
  if (searchStarted) return "none";
  const category = String(parsed?.category || "");
  if (category && category !== "other") return "quick-search";
  return "ask-again";
}

/** Stops calling the AI after `limit` failures in a row, until the page reloads. */
export class AiBackoff {
  #limit;
  #streak = 0;
  #closed = false;

  constructor(limit = 3) {
    this.#limit = Math.max(1, Number(limit) || 3);
  }

  fail() {
    this.#streak += 1;
    if (this.#streak >= this.#limit) this.#closed = true;
  }

  succeed() {
    if (!this.#closed) this.#streak = 0;
  }

  get open() {
    return !this.#closed;
  }
}
