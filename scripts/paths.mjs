// The only place that knows where the upstream agentify-website skill lives.
// Default: the vendored copy in vendor/agentify-website (standalone repo).
// Override: BLANC_UPSTREAM=<agentic-web checkout> to work against a live upstream tree.

import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const UPSTREAM = process.env.BLANC_UPSTREAM
  ? path.resolve(process.env.BLANC_UPSTREAM, "skills/agentify-website")
  : path.join(ROOT, "vendor/agentify-website");

export const PATHS = Object.freeze({
  root: ROOT,
  upstream: UPSTREAM,
  runtime: path.join(UPSTREAM, "runtime"),
  buildNetwork: path.join(UPSTREAM, "scripts/build_network.mjs"),
  serveSite: path.join(UPSTREAM, "scripts/serve_site.mjs"),
  checkPartner: path.join(UPSTREAM, "scripts/check_partner.mjs"),
});
