// The venue vault's HTTP surface. Fetch API Request in, Response out: the same code runs in the
// venue's Cloudflare Pages worker (D1) and in scripts/dev-front.mjs (node:sqlite).
//
//   GET  /api/public/info          desk facts (no inventory)
//   POST /api/public/search        blind search: match or not, candidateId, challenge prompt
//   GET  /api/public/candidate?id= the challenge prompt for one candidate (claim window)
//   POST /api/public/claim         deterministic check, lockout, SHA-256 receipt
//   /api/auth/*, /api/staff/*, /media/*  staff routes (session required)
//
// Every POST must come from this venue's own origin. Errors are { ok: false, reason }.

import { RateLimiter } from "../demo-llm.mjs";
import { ensureVault, readMeta } from "./schema.mjs";
import { createVaultService } from "./vault-service.mjs";
import { authRoute, requireStaff } from "./auth.mjs";
import { createAutoReset, staffRoute } from "./staff-service.mjs";
import {
  TEXT,
  allowStored,
  clientIp,
  foreignOrigin,
  json,
  readJson,
  refuse,
  sameOrigin,
  unreachableText,
  visitorKey,
} from "./http.mjs";

const PREFIXES = ["/api/public/", "/api/auth/", "/api/staff/", "/media/"];
const PUBLIC_BODY_BYTES = 4 * 1024;
export const LIMITS = Object.freeze({
  publicPerMinute: 60,
  claimsPer10Minutes: 10,
});

export function isVaultPath(pathname) {
  return typeof pathname === "string" && PREFIXES.some((p) => pathname.startsWith(p));
}

const CODE_STATUS = { not_found: 404, already_claimed: 409 };

function exactOrigins(list) {
  return new Set((Array.isArray(list) ? list : []).filter((o) => typeof o === "string" && o && o !== "*"));
}

/**
 * @param {{ db: object, config: object, seed?: object, photos?: Map<string, Uint8Array>,
 *   now?: () => number, limiter?: RateLimiter }} options
 */
export function createVaultApi({ db, config, seed, photos, now = Date.now, limiter }) {
  const publicLimiter =
    limiter || new RateLimiter({ perVisitor: LIMITS.publicPerMinute, total: 100_000, windowMs: 60_000, now });
  const allowedCallers = exactOrigins(config?.allowedClaimOrigins);
  const service = createVaultService({ db, config, now });
  const maybeReset = createAutoReset();

  async function publicRoute(ctx) {
    const { request, url, method } = ctx;
    const path = url.pathname;
    const routes = {
      "/api/public/info": "GET",
      "/api/public/candidate": "GET",
      "/api/public/search": "POST",
      "/api/public/claim": "POST",
    };
    const expected = routes[path];
    if (!expected) return refuse(404, TEXT.notFound);
    if (method !== expected) return refuse(405, TEXT.method, {});
    if (expected === "POST" ? !sameOrigin(request) : foreignOrigin(request)) return refuse(403, TEXT.origin);
    if (!publicLimiter.allow(clientIp(request))) return refuse(429, TEXT.busy, {});

    if (path === "/api/public/info") return json(200, await service.info());
    if (path === "/api/public/candidate") {
      const res = await service.candidate(url.searchParams.get("id") || "");
      return json(res.ok ? 200 : CODE_STATUS[res.code] || 400, res);
    }
    const body = await readJson(request, PUBLIC_BODY_BYTES);
    if (!body.ok) return body.response;
    if (path === "/api/public/search") {
      const res = await service.search(body.value);
      return json(res.ok ? 200 : 400, res);
    }
    // /api/public/claim
    const input = body.value && typeof body.value === "object" ? body.value : {};
    if (!allowedCallers.has(input.callerOrigin)) {
      return refuse(403, "This venue does not take claims for that caller.");
    }
    const salt = (await readMeta(db, "visitor_salt")) || "";
    const visitor = await visitorKey(request, salt);
    const allowed = await allowStored(db, `claim:${visitor}`, { max: LIMITS.claimsPer10Minutes, windowMs: 600_000, now });
    if (!allowed) return refuse(429, TEXT.busy);
    const res = await service.claim(input, { visitorKey: visitor, callerOrigin: input.callerOrigin });
    return json(res.ok ? 200 : CODE_STATUS[res.code] || 400, res);
  }

  return {
    service,
    /** @param {Request} request */
    async handle(request) {
      const url = new URL(request.url);
      try {
        await ensureVault(db, { seed, photos, now });
        await maybeReset(db, { seed, photos, now });
        const ctx = { request, url, method: request.method, db, config, seed, photos, now, service };
        if (url.pathname.startsWith("/api/public/")) return await publicRoute(ctx);
        if (url.pathname.startsWith("/api/auth/")) return await authRoute(ctx);
        const session = await requireStaff(ctx);
        if (session instanceof Response) return session;
        return await staffRoute(ctx, session);
      } catch (err) {
        console.error("vault error", err?.message || err);
        return refuse(503, unreachableText(config?.venueName));
      }
    },
  };
}
