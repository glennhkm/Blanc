# Blanc — Open Agentic Travel Lost & Found Network

**One report. Every stop on your journey checks its private vault — no open catalogs, no leaked IDs, code-verified claims.**

Built for **The Open Agentic Web Challenge** (MVP Profile 0.3).

## Architecture (4 Origins + Live Ecosystem Peer)

| Site | Role | Local Origin |
| --- | --- | --- |
| **Blanc** | Traveler investigation board & agent (`blanc_investigator`) | `http://localhost:8080` |
| **Alderfield Airport** | Fictional demo airport vault (`alderfield_vault`) | `http://127.0.0.1:8081` |
| **Larkspur Air** | Fictional demo airline vault (`larkspur_vault`) | `http://[::1]:8082` |
| **Windbell Grand Hotel** | Fictional demo hotel vault (`windbell_vault`) | `http://127.0.0.1:8083` |
| **FlightRights Desk** | Live third-party peer for Montreal Convention rights | `https://flightrights-desk.bedir-ai.workers.dev` |

## Requirements

- Node.js 22 or newer (zero external npm dependencies).

## Quick Commands

```bash
npm run check:all   # vendored-upstream hashes, runtime/shared parity, network checks, all tests
npm run dev         # serve all 4 origins locally, then open http://localhost:8080
```

## Upstream runtime

Every site runs the official Open Agentic Web runtime **unmodified**. A pinned copy lives in
[`vendor/agentify-website/`](./vendor/agentify-website/), with the upstream commit and a SHA-256
for every file in `UPSTREAM.json`. `npm run vendor:check` fails if any vendored byte changes.

To work against a live upstream checkout instead, set `BLANC_UPSTREAM=<path to agentic-web>`.
To refresh the pinned copy: `node scripts/vendor-upstream.mjs --from <path to agentic-web>`.

## License

Blanc is MIT — see [LICENSE](./LICENSE).

`vendor/agentify-website/` contains unmodified files from
[cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web) under the
Apache-2.0 license; see its [LICENSE](./vendor/agentify-website/LICENSE) and
[NOTICE](./vendor/agentify-website/NOTICE).
