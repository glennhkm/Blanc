// Cloudflare Pages worker for a Blanc venue (Alderfield, Larkspur, Windbell).
// Source of truth: blanc/shared/server/venue-worker.js. scripts/package-dist.mjs copies it into
// dist/<venue>/_worker.js/ with a generated index.js that binds the venue's config, its private
// seed (db/seed/<venue>.mjs) and seed photos. The _worker.js/ directory is never served as an
// asset, so the seed's secret answers stay on the server.
//
// Bindings (set by the site owner in the Pages project):
//   VAULT_DB            the venue's D1 database (alderfield-vault, larkspur-vault, windbell-vault)
//   OPENROUTER_API_KEY  the publisher-funded demo AI key (a Pages secret)

import { RateLimiter, createDemoLlm, isDemoPath } from "./demo-llm.mjs";
import { createD1Db } from "./vault/db.mjs";
import { createVaultApi, isVaultPath } from "./vault/vault-api.mjs";
import { refuse, unreachableText } from "./vault/http.mjs";

function decodePhotos(photos) {
  const map = new Map();
  for (const [file, base64] of Object.entries(photos || {})) {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    map.set(file, bytes);
  }
  return map;
}

/**
 * @param {{ config: object, seed: object, photos?: Record<string, string> }} options photos: file -> base64
 */
export function createVenueWorker({ config, seed, photos = {} }) {
  const demoLimiter = new RateLimiter();
  const apis = new WeakMap();
  let decoded = null;

  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (isDemoPath(url.pathname)) {
        return createDemoLlm({ apiKey: env.OPENROUTER_API_KEY || "", limiter: demoLimiter }).handle(request);
      }
      if (isVaultPath(url.pathname)) {
        if (!env.VAULT_DB) return refuse(503, unreachableText(config?.venueName));
        let api = apis.get(env.VAULT_DB);
        if (!api) {
          decoded = decoded || decodePhotos(photos);
          api = createVaultApi({ db: createD1Db(env.VAULT_DB), config, seed, photos: decoded });
          apis.set(env.VAULT_DB, api);
        }
        return api.handle(request);
      }
      return env.ASSETS.fetch(request);
    },
  };
}
