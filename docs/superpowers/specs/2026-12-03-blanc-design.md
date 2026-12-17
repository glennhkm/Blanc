# Blanc — Open Agentic Web Design Specification

**Date:** 2026-12-03  
**Target Competition:** The Open Agentic Web Challenge (Cognizant AI Lab / MIT Media Lab NANDA / Mozilla Otari / AWS) — Deadline: 11 January 2027 (16:00 UTC)  
**Target Spec Conformance:** Worldwide Agentic Web MVP Profile 0.3  
**Project Folder:** `/home/glennhkm/Documents/Agentic Web/blanc/` (independent open-source MIT repository)

---

## 1. Product Vision & Scope

**Blanc** is a browser-native, multi-origin **Travel Lost & Found Network** built on the Open Agentic Web specification.

### Core Problem
Most found travel items never get back to their owners. Airports that publish numbers report return rates of about a quarter: ~25% at Boise Airport and ~28% at Phoenix Sky Harbor. At East Midlands Airport, almost 4,000 items were handed in during 2023, but only around 1,000 were ever reported lost by their owners. TSA alone estimates 90,000–100,000 items are left at its checkpoints **each month**. The gap is not search effort: Denver International Airport says it returned items to ~90% of the people who actually filed a claim. Travelers often don't know whom to ask (airport vs. airline vs. hotel), and venues cannot publish open catalogs of found items without inviting fraudulent claims.

| Figure | Source |
|---|---|
| ~90,000–100,000 items left at TSA checkpoints per month | [TSA FAQ](https://www.tsa.gov/travel/frequently-asked-questions/how-many-lost-and-found-items-are-found-tsa-annually) |
| ~25% return rate at Boise Airport | [KIVI TV (Boise)](https://www.kivitv.com/boise-airport/rushing-through-boi-heres-what-happens-to-the-items-you-leave-behind) |
| ~28% return rate at Phoenix Sky Harbor | [Phoenix New Times](https://www.phoenixnewtimes.com/news/lost-your-teeth-at-phoenix-sky-harbor-airport-theres-an-office-for-that-16825225) |
| ~4,000 items handed in at East Midlands Airport in 2023; ~1,000 reported lost | [EMA media centre](https://mediacentre.eastmidlandsairport.com/the-weird-things-left-behind-at-east-midlands-airport/) |
| Items returned to ~90% of the 11,000 people who filed claims at DEN (rate per claimant, not per item) | [CBS Colorado](https://www.cbsnews.com/colorado/news/dia-releases-lost-items-statistics/) |

*Dropped:* the earlier "roughly 50% never returned" line and the "552,000 unclaimed TSA items" figure. Neither could be traced to a primary source (re-checked 2026-12-05).

### Core Solution
- A traveler files **one report** on **Blanc** (text or voice) describing their route and lost item.
- **Blanc** asks each venue along the route across separate web origins after explicit user **Consent Cards**.
- Each venue keeps its inventory **private**: its shared `read` action (`search_lost_items`, `callerOrigins: ["*"]`) performs a **blind search** and returns only whether a candidate exists plus a **secret challenge prompt** — never item details or answers.
- To claim a matched item, the venue opens its own **cross-origin popup window** (`claim_lost_item`, `effect: "irreversible"`, `confirmsInWindow: true`), where the traveler answers the secret challenge and enters contact details **directly on the venue's origin**.
- **Deterministic JavaScript code** (not the LLM) checks the secret answer (with a 3-attempt lockout) and issues a **Web Crypto SHA-256 Claim Receipt**. Only the non-PII receipt (`claimCode`, venue desk, hours, `receiptHash`) returns to Blanc.
- If an airline bag is not found, Blanc can consult a live third-party ecosystem peer — **FlightRights Desk** (`https://flightrights-desk.bedir-ai.workers.dev/flightrights_desk`) — to check Montreal Convention baggage compensation rights.

### Product Manager Boundaries
- **North Star Metric (Hackathon):** 100% Stage-1 MVP 0.3 conformance + judge experiences the full blind-search → consent → popup-verification → SHA-256 receipt flow in **< 30 seconds** without needing an API key, plus full BYOK AI agent support.
- **UI Language:** English only (global judges, < 2 min English demo video).
- **Explicit Non-Goals (Won't Build for v1):**
  - Photo/computer-vision matching (runtime is text/JSON-first).
  - Real payment/courier shipping checkout.
  - Server-side staff login or external database (100% static browser hosting).
  - More than 4 peer networks per message (respecting runtime's `maxRemoteCalls = 4`).

---

## 2. System Architecture (4 Origins + 1 Live Ecosystem Peer)

| # | Site Name | Role | Local Dev Origin | Production Origin Pattern |
|---|---|---|---|---|
| 1 | **Blanc** | Traveler investigation hub (`blanc_investigator`) | `http://localhost:8080` | `https://blanc-travel.pages.dev` |
| 2 | **Alderfield Airport** | Fictional demo airport vault (`alderfield_vault`) | `http://127.0.0.1:8081` | `https://alderfield-airport.pages.dev` |
| 3 | **Larkspur Air** | Fictional demo airline vault (`larkspur_vault`) | `http://[::1]:8082` | `https://larkspur-air.pages.dev` |
| 4 | **Windbell Grand Hotel** | Fictional demo hotel vault (`windbell_vault`) | `http://127.0.0.1:8083` | `https://windbell-grand.pages.dev` |
| 5 | **FlightRights Desk** | Live third-party ecosystem peer (checked via `check_partner.mjs`) | Live HTTPS | `https://flightrights-desk.bedir-ai.workers.dev` |

### Why These Local Origins?
- `build_network.mjs` and `serve_site.mjs` allow plain `http://` exclusively on `["localhost", "127.0.0.1", "[::1]"]`.
- Hosting **Blanc** on `localhost` isolates its loopback BYOK cookie away from all three venue origins (`127.0.0.1` and `[::1]`), while `127.0.0.1:8081` and `127.0.0.1:8083` remain distinct browser origins (different ports).
- Every fictional demo venue displays a clear footer notice: *"Fictional demo venue for the Open Agentic Web Challenge — no real lost property is stored."*

---

## 3. Shared Blanc Vault Protocol (`blanc/shared/protocol/`)

All three venues and Blanc share a pure-ESM, zero-dependency protocol layer (`Node 22+` and modern browsers):

### 3.1 `vault-engine.js`
- `normalizeText(value)` — Lowercases, strips punctuation, collapses whitespace.
- `searchVault(items, query)` — Blind matching across `category`, `color`, `date` (the item must be found no more than 2 days before the loss date and any time after it, within retention; "high" only up to 7 days after), and optional `keywords`; color families (navy ⊂ blue) and confusable categories (backpack ↔ luggage, wallet ↔ documents, clothing ↔ accessory) widen recall but only as "possible"; replies are ranked and capped at 5.
  - **Strict Confidentiality Invariant:** Output objects contain ONLY `{ candidateId, venueDesk, foundDate, matchConfidence, challengePrompt }`. Fields `secretKeywords`, `internalDescription`, and `staffNotes` are NEVER returned.
- `verifyChallenge(item, submittedAnswer, attemptState)` — Deterministic check verifying that all required token groups in `item.secretTokenGroups` appear in `normalizeText(submittedAnswer)`.
  - Enforces `MAX_ATTEMPTS = 3`. Once `attempts >= 3`, returns `{ ok: false, locked: true, attemptsRemaining: 0, reason }` without verifying further answers.
  - On success, generates a deterministic-format unique claim code (e.g. `BLC-WG-204-XXXX`) using `crypto.getRandomValues` and returns `{ ok: true, claimCode, locked: false, attemptsRemaining }`.
- `createClaimReceipt(details)` — Computes a canonical JSON payload (strictly non-PII: `version`, `claimCode`, `candidateId`, `venueId`, `venueName`, `pickupDesk`, `pickupHours`, `issuedAt`) and hashes it with `crypto.subtle.digest("SHA-256", ...)`, returning `{ version: 1, payload, receiptHash }`.
- `verifyClaimReceipt(receipt)` — Recomputes the SHA-256 digest of `receipt.payload` and returns `{ valid: boolean, expectedHash, actualHash }`. Any 1-byte mutation returns `valid: false`.

### 3.2 `privacy-guard.js`
- `createPrivateVault(input)` — Creates a browser-local private context container (`sly_data`) holding claimant PII (`fullName`, `email`, `phone`, `idNumber`, `secretDetails`) with a `snapshot()` reader that returns only masked metadata for UI display (`{ policy: "deny-by-default", forwardedToPeers: [], lockedFieldCount, fields: { fullName, email, phone, idNumber, secretDetails } }`) without leaking raw values.
- `sanitizeOutboundQuery({ category, color, date, keywords })` — Redacts accidental emails, phone numbers, and passport/ID/NIK codes across all outbound fields while preserving valid ISO dates, builds a concise plain-text request guaranteed `<= 140` characters (matching the runtime consent card preview limit), and returns `{ outboundText, charCount, strippedTypes, withinConsentLimit }`.

### 3.3 `schema.js`
- Exports `SEARCH_LOST_ITEMS_SCHEMA` and `CLAIM_LOST_ITEM_SCHEMA` strictly complying with `runtime/actions.js` allowed JSON Schema keywords (`type`, `properties`, `required`, `additionalProperties: false`, `enum`, `minLength`, `maxLength`, `description` — zero unsupported keywords like `pattern`).
- Exports `ITEM_CATEGORIES` (`["backpack", "luggage", "electronics", "wallet", "documents", "accessory", "clothing", "other"]`).

---

## 4. Security, Privacy & Error-Handling Design

1. **Deny-by-Default Private Context (`sly_data`):** Blanc never forwards claimant name, email, phone, ID, or secret clues in search requests to partner venues.
2. **Code Decides, Model Explains:** Venue search matching, challenge answer validation, 3-attempt anti-fraud lockout, and SHA-256 receipt digests execute solely in deterministic JavaScript, never inside LLM instructions.
3. **Cross-Origin Origin Scoping:**
   - `search_lost_items`: `effect: "read"`, `availability: "bridge"`, `callerOrigins: ["*"]` (safe because output is blind and non-PII).
   - `claim_lost_item`: `effect: "irreversible"`, `availability: "bridge"`, `confirmsInWindow: true`, `callerOrigins: [BLANC_ORIGIN]` (exact origin only — never `"*"`).
4. **Honest Refusals:** All action handlers return `{ ok: false, reason, field }` for invalid input or failed verification instead of throwing, so the runtime never misreports a validation error as `status: "unknown"`.
5. **Unchanged Runtime & Strict Hosting Headers:** Each site copies `skills/agentify-website/runtime/` unchanged and ships `_headers` setting `Access-Control-Allow-Origin: *` on public agent files, no `X-Frame-Options` blocking `bridge/`, and strict CSP on `runtime/sandbox-worker.js`.
6. **Grouped Per-Origin Consent:** Before any search leaves the browser, Blanc shows one consent card listing every venue origin with its own checkbox, plus the exact ≤ 140-char outbound text. Venues hinted by the report (e.g. an airline flight code) are pre-ticked; un-ticked origins are never contacted. Cancelling while the card is open contacts nobody.
7. **Persistent Claim Lockout:** The 3-strike lockout is stored in the venue's own origin storage (`blanc_attempts_v1_<venueId>`) and survives reloads and new popups. When storage is unavailable it falls back to memory and reads the stricter of the two (fail closed); each venue page states which mode is active.
8. **Integrity, Not Authorship:** The receipt's SHA-256 digest lets anyone detect that a receipt was altered. It does **not** prove who issued it, so Blanc never calls it a "signature". Authenticated receipts (e.g. a venue-held signing key) are out of scope for v1.
9. **Private Vault as Runtime `sly_data`:** In BYOK mode the traveler's private notes ride along as `sly_data` key `blanc_claimant`. The runtime never places `sly_data` in an LLM prompt, forwards to peers only allow-listed keys (none for `blanc_investigator`), and redacts it in the trace.

---

## 5. Multi-Stage Delivery Breakdown

Because Blanc spans 4 deployable sites plus ecosystem integration, delivery is decomposed into clean, independently testable stages:

- **Stage 1 (Current Plan):** Independent repo foundation (`blanc/`), official runtime sync & integrity verifier, shared Blanc Vault Protocol (`vault-engine.js`, `privacy-guard.js`, `schema.js`) with full Node 22+ TDD suite, and multi-origin local dev runner.
- **Stage 2:** Three independent venue sites (`alderfield-airport`, `larkspur-air`, `windbell-grand`) built on the shared protocol, with `bridge-actions.js`, `claim-window.js`, `.hocon`, `agent-manifest.json`, `build_network.mjs --check`, and Node tests.
- **Stage 3:** Main **Blanc** site (*Detective Travel Board*, interactive route map, Zero-Key 1-click scenarios, Web Speech voice input, Privacy X-Ray panel, SHA-256 receipt verifier, `blanc_investigator.hocon` linked to 3 venues + live `FlightRights Desk`, and full tests).
- **Stage 4–7:** 4-origin HTTPS deployment (`_headers`, CORS/CSP), end-to-end security & community conformance audit, PR to `docs/agentic_websites.md` + NANDA Index registration, < 2 min human-voiced YouTube demo video, and Devpost submission.

