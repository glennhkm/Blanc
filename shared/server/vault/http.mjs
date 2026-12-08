// Small HTTP helpers for the venue vault API. Fetch API only: runs in Workers and Node.

export const TEXT = Object.freeze({
  origin: "This vault only answers its own pages.",
  tooLarge: "This request is too large.",
  badJson: "The vault could not read this request.",
  notFound: "Not found.",
  method: "This method is not allowed here.",
  busy: "Too many requests. Wait a minute and try again.",
  signIn: "Sign in to continue.",
});

export function unreachableText(venueName) {
  return `${venueName || "This venue"} could not be reached right now.`;
}

export function json(status, body, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extra,
    },
  });
}

export function refuse(status, reason, extra = {}) {
  return json(status, { ok: false, reason, ...extra });
}

/** Origin header equals this request's own origin (scheme, host and port). */
export function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return Boolean(origin) && origin === new URL(request.url).origin;
}

/** A GET may omit Origin (browsers do for same-origin GETs) but may not name another origin. */
export function foreignOrigin(request) {
  const origin = request.headers.get("Origin");
  return Boolean(origin) && origin !== new URL(request.url).origin;
}

export function clientIp(request) {
  return request.headers.get("CF-Connecting-IP") || request.headers.get("X-Blanc-Client-IP") || "local";
}

export async function sha256Hex(text) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** "v:" + SHA-256(salt + ip). The raw IP is never stored. */
export async function visitorKey(request, salt) {
  return `v:${await sha256Hex(`${salt}${clientIp(request)}`)}`;
}

/**
 * Read a JSON body of at most maxBytes.
 * @returns {Promise<{ ok: true, value: any } | { ok: false, response: Response }>}
 */
export async function readJson(request, maxBytes) {
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > maxBytes) return { ok: false, response: refuse(413, TEXT.tooLarge) };
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) return { ok: false, response: refuse(413, TEXT.tooLarge) };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, response: refuse(400, TEXT.badJson) };
  }
}

/**
 * A fixed-window counter in the database (shared by every isolate, unlike RateLimiter).
 * @returns {Promise<boolean>} true while the key is under max in this window
 */
export async function allowStored(db, key, { max, windowMs, now }) {
  const t = now();
  const windowStart = Math.floor(t / windowMs) * windowMs;
  const row = await db.first(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
     ON CONFLICT(key, window_start) DO UPDATE SET count = count + 1 RETURNING count`,
    key, windowStart
  );
  if (row && Number(row.count) === 1) {
    // First hit in a new window: prune this key's old windows and anything over a day old.
    await db.run("DELETE FROM rate_limits WHERE window_start < ? AND (key = ? OR window_start < ?)", windowStart, key, t - 86_400_000);
  }
  return Number(row?.count ?? max + 1) <= max;
}
