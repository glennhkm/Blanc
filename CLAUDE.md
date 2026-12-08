# CLAUDE.md — Blanc

Context for coding agents working in this folder. Read this file fully before touching code.

## What Blanc is

**Blanc** is a voice-first, multi-origin **travel lost & found network**, built on the Open Agentic Web spec (MVP Profile 0.3). A traveler files one report. Blanc asks each venue on their route (airport, airline, hotel, each its own web origin) to run a **blind search** of its private vault. To claim an item, the traveler proves ownership **inside the venue's own window**, checked by deterministic code with a 3-strike lockout. Only a non-personal claim code and a SHA-256 integrity digest come back.

- Competition: **The Open Agentic Web Challenge** (Cognizant AI Lab, MIT Media Lab NANDA, Mozilla Otari, AWS) on Devpost.
- Deadline: **Mon 11 Jan 2027, 08:00 PT (23:00 WIB)**. Internal freeze: **Sat 9 Jan 2027, 23:00 WIB**.
- Judging is 25% each: Technological Implementation, Design, Potential Impact, Quality of the Idea. The demo video must be under 2 minutes, and all work must be open source.
- Owner: Glenn (Jakarta, WIB). Talk to him in **Indonesian**. Code, UI and docs are in **English**.

## Where things are

| Path | What |
|---|---|
| `docs/superpowers/specs/2026-12-03-blanc-design.md` | Design spec |
| `docs/superpowers/plans/2026-12-03-stage-1-foundation.md` … `2026-12-04-stage-3-blanc-hub.md` | Stages 1–3. Implemented, but checkboxes were not ticked |
| `docs/superpowers/plans/2026-12-05-stage-4-7-harden-deploy-submit.md` | **Current plan. Start here.** Section 0 lists the open findings F1–F10 |
| `shared/protocol/` | `schema.js`, `vault-engine.js` (blind search, challenge, receipts), `privacy-guard.js` (sly_data vault, PII stripping, 140-char limit) |
| `shared/venue-kit/` | Venue API client, actions, claim popup window, staff console (`console-*.js`, `console.css`), assistant mount |
| `shared/server/` | Pages workers: `worker.js` (Blanc), `venue-worker.js` (venues), `demo-llm.mjs` (funded AI route) |
| `shared/server/vault/` | Venue vault server: D1/`node:sqlite` adapter, schema and seed loader, public vault API, staff auth and staff API |
| `db/seed/` | Private fictional seed per venue (secrets, notes, sample claims) and `photos/<venue>/*.webp`. Bundled only into `dist/<venue>/_worker.js/`, never served |
| `sites/alderfield-airport`, `sites/larkspur-air`, `sites/windbell-grand` | Fictional venues (ports :8081, `[::1]`:8082, :8083) |
| `sites/blanc/` | Hub (:8080): `page.js` (zero-key canvas), `site.js` (runtime boot / BYOK), `js/*` |
| `scripts/` | `paths` (upstream location), `vendor-upstream`, `sync-runtime`, `sync-shared`, `build-all`, `dev-all` |
| `tests/` | `node:test` suites |

**Generated or copied folders: never edit these by hand.**
- `vendor/agentify-website/` comes from upstream via `scripts/vendor-upstream.mjs`.
- `sites/*/runtime/` comes from the official runtime via `npm run sync-runtime`.
- `sites/*/protocol/` and `sites/*/kit/` come from `shared/` via `npm run sync-shared`.
- `*.network.json` and `.well-known/*` come from `.hocon` via `npm run build:networks`.

Edit the source (`shared/`, `.hocon`), then sync or build.

## Commands

```bash
npm test                 # all node:test suites
npm run sync:all         # runtime + shared into every site
npm run build:networks   # compile .hocon → .network.json (official build_network.mjs)
npm run check:all        # vendor hashes + parity checks + network --check + tests (the gate)
npm run dev              # serve all 4 origins locally; open http://localhost:8080
npm run package:prod     # dist/ with production origins from config/origins.json (source untouched)
npm run check:live       # check_partner + header checks against the deployed production sites
```

Requires Node.js 22 or newer. There are **zero npm dependencies**; keep it that way. Deploy-time tools such as `npx wrangler` are run ad hoc and never added to `package.json`.

## Golden rules

1. **Code decides, model explains.** Matching, challenge checks, lockout and receipts are deterministic JS. Never move a decision into LLM instructions.
2. **No PII leaves the browser in a search.** Outbound requests go through `sanitizeOutboundQuery` and stay ≤ 140 chars. Claimant name and contact are typed **only** inside the venue's own window.
3. **Exact origins for writes.** `claim_lost_item` uses exact `callerOrigins`, never `"*"`. Blind reads may use `"*"` because their output is non-sensitive.
4. **Official runtime is byte-identical.** Never patch `runtime/`. Customize behavior in `site.js` / `page.js` by wrapping booted instances.
5. **DOM safety.** Use `textContent` only. No `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval` or `new Function`. A test audits this.
6. **Honest refusals.** Action handlers return `{ ok: false, reason, field }`; they do not throw.
7. **Schemas** may use only the runtime-supported JSON Schema keywords (`type`, `properties`, `required`, `additionalProperties: false`, `enum`, `minLength`, `maxLength`, `format`, `description`). No `pattern`.
8. **Fictional data only.** Every venue shows the fictional-demo notice. No real company data, and nothing from Glenn's employer.
9. **Honest wording.** A SHA-256 digest proves **integrity**, not authorship. Do not call it a "signature" (finding F2).
10. **TDD.** Write the failing test first, then implement, then run `npm run check:all` before claiming a task is done.
11. **Git.** `.agent/config.yml` has `auto_commit: false`. Do not commit or push unless Glenn asks; print a suggested commit message instead.

## Gotchas

- Local origins are deliberate. Blanc on `localhost` keeps its BYOK cookie away from venues on `127.0.0.1` / `[::1]`. `serve_site.mjs` allows plain `http` only on loopback.
- Origins are hard-coded to the local profile in source. Production origins are applied only into `dist/` by `scripts/package-dist.mjs` (plan Task 5.2). Never edit source origins to production values.
- `window.open` for the claim popup must run **synchronously inside the click handler**, or popup blockers fire.
- The runtime allows at most 4 remote calls per message. Blanc links exactly 4 peers: 3 venues and FlightRights Desk.
- FlightRights Desk (`https://flightrights-desk.bedir-ai.workers.dev`) is **another team's live site**. Treat it as a dependency that can be down.
- Firefox has no `SpeechRecognition`, so the typed fallback must always work.
- The default model is `alibaba/qwen3.8-flash` via the Otari router, as the upstream provider docs recommend. Some Otari models fail without `max_tokens`.
- Upstream lives in `vendor/agentify-website/` (pinned, hashed in `UPSTREAM.json`). Never edit it; `scripts/paths.mjs` is the only file that knows its location. Set `BLANC_UPSTREAM=<agentic-web checkout>` to use a live tree instead, and re-vendor with `node scripts/vendor-upstream.mjs --from <checkout>`.
