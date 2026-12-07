// Cloudflare Pages advanced-mode worker for blanc-travel. _routes.json sends only /api/* here;
// every other path is served as a static asset (with _headers) without running this code.
// The demo key is the Pages secret OPENROUTER_API_KEY, set by the site owner with
//   npx wrangler pages secret put OPENROUTER_API_KEY --project-name blanc-travel
// It is never in the repository, the page or a response.

import { RateLimiter, createDemoLlm, isDemoPath } from "./server/demo-llm.mjs";

const limiter = new RateLimiter();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (isDemoPath(url.pathname)) {
      return createDemoLlm({ apiKey: env.OPENROUTER_API_KEY || "", limiter }).handle(request);
    }
    return env.ASSETS.fetch(request);
  },
};
