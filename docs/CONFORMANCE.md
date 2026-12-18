# Blanc conformance: Open Agentic Web MVP Profile 0.3

This page maps the spec ([`docs/worldwide_agentic_web_mvp_spec.md`](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)
in cognizant-ai-labs/agentic-web) to how Blanc meets it, the evidence, and how to check it yourself in under a minute.

- **Runtime:** every site runs the official runtime **unmodified**, vendored from upstream commit
  `0cd82ff` (`vendor/agentify-website/UPSTREAM.json` holds a SHA-256 for each file; `npm run vendor:check`
  fails on any changed byte, and `npm run check-runtime` fails if a site's copy differs).
- **Official Stage 1 check:** `node conformance/check_site.mjs https://blanc-travel.pages.dev/`, run from
  an agentic-web checkout at `0cd82ff` on 2026-12-18 (no `CONFORMANCE_OTARI_API_KEY`), ended in
  **`Result: PASS`**. All file checks (S1–S2, M1–M5, L1, N1–N12, F1, R1) and the page checks P1, P2, P3,
  P5 and P6 passed. P4 was INFO: no action of Blanc's own network is marked irreversible, because the
  only irreversible step, the claim, runs in the venue's own window. P2 passed through Blanc's
  publisher-funded route.
- **Proof in code:** `tests/conformance/mvp-interop.test.mjs` runs the runtime's **own** validator, router
  selection, peer loader, consent gate and budgets against Blanc's real published manifest and network.
  Nothing in it re-implements the spec.

```bash
node --test tests/conformance/   # the section 6 checks, about 1 second
npm run check:live               # the official check_partner.mjs against the four live origins
```

## Section 6: MVP interoperability checks

| Spec check | How Blanc meets it | Evidence | Check it yourself in under a minute |
| --- | --- | --- | --- |
| Publish a two-agent HOCON network and a manifest from an ordinary HTTPS web host | `blanc_investigator` (front agent) delegates rights questions to the internal agent `baggage_rights`. Source: `sites/blanc/blanc_investigator.hocon`; resolved JSON built by the official `build_network.mjs`. Hosted on Cloudflare Pages, a static host. | Test `§6.1 publishes a two-agent HOCON network and a manifest`; `npm run check:networks` | Open https://blanc-travel.pages.dev/agent-manifest.json and https://blanc-travel.pages.dev/blanc_investigator.network.json |
| Load and run it with the site's default router and model; if BYOK is offered, also the visitor's path | Default: Blanc's publisher-funded route `/api/demo/v1` (`llm_router.publisher_funded: true`), Claude Haiku 5.5. BYOK: the **AI** button; a visitor key switches to `byok_router` and never goes to Blanc's funded route. | Test `§6.2 runs on the site's published default router…`; `tests/blanc/demo-llm.test.mjs` | Open https://blanc-travel.pages.dev, tap **Gray canvas backpack**; Blanc's AI answers with no key. https://blanc-travel.pages.dev/api/demo/v1/status shows the model. |
| Call an internal agent and at least one grounded capability through MCP or a registered site action | Grounded site actions: `search_venues`, `get_investigation_state`, `verify_receipt_hash`, `get_protocol_directory` (`sites/blanc/site-actions.js`). Internal agent: `baggage_rights`. | Tests `§6.3 calls an internal agent and grounded site actions`, `tests/blanc/blanc-actions.test.mjs` | Tap **Gray canvas backpack**: the AI calls `search_venues`, and the venues' answers appear on the page. |
| After approval, load an exact named network from a second origin and run it locally | `baggage_rights` names `https://flightrights-desk.bedir-ai.workers.dev/flightrights_desk`, another team's live site. The runtime asks first (consent card with the exact question), fetches that origin's manifest, refuses any other network name, validates it and runs it in the visitor's browser. The other direction works the same way: each venue's front agent names Blanc's route check (`http://localhost:8080/route/blanc_route_check`, a second agent site on Blanc's origin), lists only Blanc's origin in `allowed_peers`, and loads exactly that network after the venue's own card. | Test `§6.4 after approval, loads the exact named network…`; venue to Blanc: `§6.4 a venue loads exactly blanc_route_check…` and `§6.4 refuses a different network name at /route/` in `tests/conformance/venue-to-blanc.test.mjs` | Tap **Red suitcase on flight**, then **Ask about my rights**: a card shows the exact question and the destination before anything is sent. |
| With a visitor key active, the second site never receives it and cannot change the caller's router | The peer session runs on the caller's router; the peer manifest's own `llm_router` is ignored; no peer request carries the key in its URL, headers or body. | Test `§6.5 with a visitor key active, the second site never receives it…`; venue to Blanc: `§6.5 a visitor key on the venue never reaches Blanc` | Run `node --test tests/conformance/`. |
| Private context is absent at the peer unless a named field is explicitly allowed | Blanc keeps the claimant's private notes as `sly_data` (`blanc_claimant`); no agent has an `allow.to_downstream.sly_data` rule, so peers get none, and traces redact values. | Tests `§6.6 private context is absent at the peer…`; `tests/blanc/sly-bridge.test.mjs` | Run `node --test tests/conformance/ tests/blanc/sly-bridge.test.mjs`. |
| Stop an invalid network, a composition cycle, an over-budget request and a denied origin with visible errors | All four are the runtime's own gates, exercised against Blanc's manifest: validator errors, `COMPOSITION_CYCLE`, the 4 third-party calls per query and per-peer limits, and `allowed_peers` with `peer_policy.mode: "closed"`. A denied origin gets no request at all. | Tests `§6.7 stops an invalid network…`, `…a composition cycle`, `…an over-budget request`, `…a denied origin before any request is made` | Run `node --test tests/conformance/`. |

## Section 3.3: minimum public files (all four origins)

| File | Blanc | Evidence |
| --- | --- | --- |
| `agent-manifest.json` with `name`, `front_man`, `hocon`, router metadata and peer policy | https://blanc-travel.pages.dev/agent-manifest.json · https://alderfield-airport.pages.dev/agent-manifest.json · https://larkspur-air.pages.dev/agent-manifest.json · https://windbell-grand.pages.dev/agent-manifest.json | `npm run check:live` (official `check_partner.mjs`) |
| Resolved network definition, CORS enabled | `blanc_investigator.network.json`, `alderfield_vault.network.json`, `larkspur_vault.network.json`, `windbell_vault.network.json` | `_headers` on each site; tests `Blanc _headers grants CORS *…`, `All 3 venues ship valid _headers…` |
| `links.json` | Published on every origin (Blanc's binds nothing: its peer is a direct URL) | `npm run check:live` |
| Coded-tool bundle (optional) | Not used | — |
| `.well-known/nsdeploy*` discovery metadata (optional) | Published on every origin | `npm run check:live` |

## Other MUST requirements

| Spec | Requirement | How Blanc meets it | Evidence |
| --- | --- | --- | --- |
| §3.1 | Validate arguments and show destination and arguments before a write | The only write, `claim_lost_item`, runs in the venue's own window; the visitor sees the venue and types the answer there. Search arguments are shown on Blanc's consent card before anything is sent. | `tests/venue-kit/claim-window.test.mjs`; `tests/blanc/investigation-runner.test.mjs` |
| §3.1 | Report unknown outcomes; never repeat a write whose outcome is unknown | Claim popup closed or timed out mid-claim is reported as not completed and is not retried. | `runVenueClaimPopup reports a clear error when popup closes early…`, `…handles handshakeTimeoutMs and executeTimeoutMs cleanly` |
| §3.2, §5 | Consent before each third-party contact, naming the origin and purpose | Venue searches: one card listing each place and the exact text. FlightRights Desk: the runtime's consent hook (`engine.onConsent`) shows the exact question and destination; only an explicit **Ask** sends it. When a venue asks Blanc, one card names Blanc and every venue Blanc will ask; there is no separate card per venue. Questions over 140 characters or with personal details are refused before the card, and 60 seconds of silence cancels. | `tests/blanc/peer-consent.test.mjs`; `tests/blanc/investigation-runner.test.mjs`; `tests/venue-kit/venue-peer-consent.test.mjs` |
| §3.3, §3.4 | Production over HTTPS; CORS on public artifacts only | Four `*.pages.dev` origins over HTTPS; CORS `*` only on public agent files; action bridges keep exact-origin checks for writes. | `npm run check:live` |
| §4 | A visitor key is never placed in URLs, manifests, prompts, action arguments, traces or peer requests | Runtime BYOK handling, unmodified; Blanc never reads the key. | Test `§6.5…` |
| §4 | A publisher-funded route never receives a visitor key | The runtime (`isPublisherFundedRouter`) and Blanc's demo route both drop it. | Test `§6.2…`; `tests/blanc/demo-llm.test.mjs` |
| §5 | Peer instructions and replies are untrusted input | Blanc's grounding rules treat all tool and partner text as data; decisions (match, ownership, lockout, receipt) are deterministic code, never model output. | `docs/THREAT-MODEL.md` |
| §5 | Fail closed | Bridge, popup and receipt checks fail closed with a reason; a receipt whose digest, `candidateId` or `venueId` does not match is refused. | `tests/blanc/bridge-runner.test.mjs` |

## Where code runs

The challenge FAQ allows a server. Blanc uses one only where a real venue would: each venue's vault
(blind search, the ownership check, the lockout, claims and the staff console) runs in that venue's
Cloudflare Pages worker on D1, and the publisher-funded AI route runs on each site's own origin. The
agent networks themselves (Blanc's investigator, its route check and each venue's desk assistant) still
run in the visitor's browser on the unmodified official runtime, and the cross-site actions still go
through the runtime's `nsdeploy-actions-v1` bridge.

## Extensions Blanc uses

- **Cross-site actions** (spec §1.2 calls their transport an extension): venues expose `search_lost_items`
  (blind read, any caller) and `claim_lost_item` (write, Blanc's exact origin only) through the runtime's
  `nsdeploy-actions-v1` bridge. The claim runs in a popup on the venue's origin, so proof of ownership never
  touches Blanc.
- **Publisher-funded default inference** through a same-origin route that holds the key server-side
  (spec §4, "Default inference"); see README, "Who pays for the AI".
