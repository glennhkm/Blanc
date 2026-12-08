# Venue Staff Console (D1 vault) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each venue (Alderfield, Larkspur, Windbell) gets a server-side vault in D1, a real staff sign-in with a one-click demo account, a photo catalog dashboard, and a public desk page. Blanc's flows keep the same public result shapes.

**Architecture:**
- **One request handler** (`shared/server/vault/`) does all vault work: Fetch `Request` in, `Response` out, over a tiny async DB adapter.
  - In production the venue's Pages `_worker.js/` directory runs it on D1 (`env.VAULT_DB`).
  - Locally `scripts/dev-front.mjs` runs it on `node:sqlite` (`.data/<venue>.sqlite`).
- **The browser keeps only public code.**
  - The bridge actions and the claim window call the venue's own `/api/public/*`.
  - The staff console at `/staff/` calls `/api/auth/*` and `/api/staff/*`.
  - Seed secrets live in `db/seed/` and are bundled only into `_worker.js/`.
- **The schema is created by the worker on first use.** `ensureVault` runs once per isolate. Glenn only creates each D1 database and binds it.

**Tech Stack:** plain ES modules; `node:sqlite` (`DatabaseSync`) for tests and dev; Cloudflare D1 in production; WebCrypto (PBKDF2, SHA-256); `node:test`. Zero npm dependencies.

**Spec:** `docs/superpowers/specs/2026-12-08-venue-staff-console-design.md` (approved by Glenn on 2026-12-08). Read it before Task 1. Section numbers below (§) refer to it.

## Global Constraints

**Code and wording rules**
- Zero npm dependencies. `npx wrangler` is run only by Glenn, never by the executor. That covers deploy, `d1`, `secret` and `pages dev`.
- DOM writes use `textContent` only. No `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval` or `new Function`.
- Honest refusals: handlers return `{ ok: false, reason }` (plus `field` where a form field is at fault) and never throw to the client. HTTP status 400/401/403/404/409/413/429/503 matches the cause.
- Schemas use only `type`, `properties`, `required`, `additionalProperties: false`, `enum`, `minLength`, `maxLength`, `format` and `description`. No `pattern`.
- Say "integrity" or "SHA-256 digest", never "signature". Every venue still shows the fictional-demo notice.

**Generated files and secrets**
- Never edit generated files by hand: `sites/*/runtime`, `sites/*/kit`, `sites/*/protocol`, `sites/*/server`, `sites/*/_worker.js`, `sites/*/_routes.json`, `*.network.json` and `.well-known/*`. Edit `shared/` or `.hocon`, then run `npm run sync:all` and `npm run build:networks`.
- Never read or print `.dev.vars` or `OPENROUTER_API_KEY`. Never enter a password, credential or token anywhere.
- Source keeps local origins. Only `scripts/package-dist.mjs` writes production origins, and only into `dist/`.
- No seed secret may sit in any file a browser can fetch: secret answer groups, `internalDescription`, `staffNotes`, or seed claimant details.

**Process**
- TDD. `npm run check:all` is the gate for every task. Do not commit or push unless Glenn asks; print a suggested commit message instead. The plan's "Commit" steps mean "print the suggested message".
- Downloads need Glenn's explicit OK first, naming the filename, source and size.
- **Copy, verbatim from the spec:**
  - Sign-in line: "Demo account: one click, no password. Staff accounts sign in with email and password."
  - Seed item line: "Sample item: stays claimable for the demo".
  - Mask format: "R••• P•••", "r•••@•••.com".
- **Fixed values:**
  - Sessions last 8 hours.
  - Cookie in production: `__Host-staff=<token>; Path=/; HttpOnly; Secure; SameSite=Strict`. On plain-http loopback: `staff=<token>; Path=/; HttpOnly; SameSite=Strict`.
  - The demo reset runs automatically 24 hours after the last one.
  - `MAX_CHALLENGE_ATTEMPTS` stays 3.

## Review Focus

1. **A foreign or missing `Origin` on a write.** Any POST whose `Origin` is not exactly the venue's own origin gets 403 and changes nothing. That includes a missing `Origin`, `null`, and the same host on another port. (Task 4 test `rejects cross-origin and origin-less writes`.)
2. **Two judges on one seed item.** Visitor A's three wrong answers never lock visitor B. Visitor A stays locked after a reload. (Task 3 test `seed lockout is per visitor and survives a new request`.)
3. **The same staff-logged item claimed twice at once.** Exactly one receipt is issued, and the other call gets 409 "already claimed". (Task 3 test `concurrent claims on a staff item issue one receipt`.)
4. **A demo session reading claimant details.** They are masked everywhere: the claims list, item detail and the overview's recent activity. Only fictional seed claims are shown in full. (Task 7 test `demo session never sees unmasked claimant details`.)
5. **The vault is not bound or is over quota** (`env.VAULT_DB` missing, or a D1 error). Public routes answer 503 "<venue> could not be reached right now." Blanc shows the venue as unreachable, and the other venues still answer. (Task 4 test `missing VAULT_DB answers 503 without throwing`, plus the Task 5 bridge test `network failure becomes an honest refusal`.)

---

## File structure

**New: server (never served as assets)**

| File | Responsibility |
|---|---|
| `shared/server/vault/db.mjs` | `createSqliteDb`, `createD1Db`: one async adapter over both |
| `shared/server/vault/schema.mjs` | `SCHEMA_SQL`, `ensureVault(db, { seed, now })`: tables, indexes, seed, salt |
| `shared/server/vault/vault-service.mjs` | Public vault logic: info, search, blind candidate, claim (lockout rules of §7.4) |
| `shared/server/vault/staff-service.mjs` | Staff logic: overview, items, reveal, unlock, handover, claims, desk claim, intake, reset, masking |
| `shared/server/vault/auth.mjs` | PBKDF2 hashing, sessions, cookie helpers |
| `shared/server/vault/http.mjs` | `json()`, origin checks, body caps, visitor key, `RateLimiter` reuse |
| `shared/server/vault/vault-api.mjs` | `createVaultApi(...)`, `isVaultPath()`: the router |
| `shared/server/venue-worker.js` | Pages entry for venues: demo AI + vault + assets |
| `shared/server/venue-routes.json` | `{"version":1,"include":["/api/*","/media/*"],"exclude":[]}` |
| `db/seed/{alderfield,larkspur,windbell}.mjs` | Seed items with secrets, seed claims, the demo staff row |
| `db/seed/photos/<venue>/<candidateId>.webp` | Seed photos (Task 11) |
| `scripts/add-staff.mjs` | Creates a real staff account: SQL for D1, or writes to the local DB |

**New: browser**

| File | Responsibility |
|---|---|
| `shared/protocol/claim-inputs.js` | `checkClaimInputs()`, pure and shared by server and console |
| `shared/venue-kit/venue-api.js` | `createVenueApi({ base })`: fetch client that never throws |
| `shared/venue-kit/console-*.js`, `console.css` | Staff console modules (flat files, because `kit/` sync is flat) |
| `sites/<venue>/staff/index.html`, `sites/<venue>/staff/app.js` | Console entry |

**Changed**
- `shared/venue-kit/venue-actions.js`, `venue-claim-window.js`, `venue-mount.js`, `venue-peer-consent.js` (copy only)
- `sites/<venue>/venue-config.js`: public facts only
- `sites/<venue>/index.html`, `page.js`: public desk page
- `site-actions.js`; `site.js` is removed
- `bridge/bridge-actions.js`; `agent-manifest.json` (brand, `sample_queries`); `*.hocon` (desk copy)
- `scripts/sync-shared.mjs`, `dev-front.mjs`, `dev-all.mjs`, `package-dist.mjs`, `check-live.mjs`; `.gitignore` (`.data/`)
- Docs: README, THREAT-MODEL, CONFORMANCE, QA-CHECKLIST, CLAUDE.md, CREDITS.md

**Removed:** `shared/venue-kit/venue-store.js`, `venue-page.js` and their tests (ported in Tasks 3 and 5).

---

### Task 1: Spike: `_worker.js/` privacy, D1/SQLite parity, PBKDF2 cost

Throwaway. The probe lives in `tmp/spike/` (git-ignored) and is never committed.

**Files:**
- Create: `tmp/spike/public/index.html`, `tmp/spike/public/_routes.json`
- Create: `tmp/spike/public/_worker.js/index.js`, `tmp/spike/public/_worker.js/secret.js`, `tmp/spike/public/_worker.js/blob.js`
- Create: `tmp/spike/wrangler.toml`, `tmp/spike/local-check.mjs`

- [ ] **Step 1: Build the probe**
  - `secret.js` exports `SPIKE_MARKER = "SPIKE-SECRET-7f3a91"`.
  - `blob.js` exports a base64 string of about 900 KB of random bytes. This is the size of six seed photos.
  - `index.js` routes `/api/spike/check`. It:
    - runs `CREATE TABLE IF NOT EXISTS t(id TEXT PRIMARY KEY, n INTEGER, b BLOB)`;
    - runs an `INSERT … ON CONFLICT(id) DO UPDATE SET n = n + 1`, a `SELECT` with a bound parameter, and a BLOB round trip (64 KB, compared byte for byte);
    - runs a `batch` of two statements;
    - times PBKDF2-SHA256 at 10 000, 50 000 and 100 000 iterations;
    - sets a `__Host-spike=1; Path=/; HttpOnly; Secure; SameSite=Strict` cookie;
    - returns JSON `{ sqlOk, blobOk, batchOk, pbkdf2Ms: {…}, markerLength: SPIKE_MARKER.length }`.
  - Every other path goes to `env.ASSETS`.
  - `_routes.json` includes `/api/*`.
  - `wrangler.toml`: `name="blanc-spike"`, `pages_build_output_dir="./public"`, `compatibility_date="2026-12-01"`, and one `[[d1_databases]]` with binding `VAULT_DB`, name `blanc-spike`, and `database_id` left as `"<paste id>"`.
- [ ] **Step 2: Local half.** `tmp/spike/local-check.mjs` runs the same statements through `node:sqlite` and prints the same JSON keys.
  Run: `node tmp/spike/local-check.mjs`
  Expected: `sqlOk: true, blobOk: true, batchOk: true`.
- [ ] **Step 3: STOP.** Hand Glenn these commands and wait for him to run them and paste back the `pages.dev` URL. He types `y` at any wrangler prompt himself.

```bash
cd "/home/glennhkm/Documents/Agentic Web/blanc/tmp/spike"
npx wrangler d1 create blanc-spike        # paste database_id into wrangler.toml
npx wrangler pages project create blanc-spike --production-branch main
npx wrangler pages deploy
```

- [ ] **Step 4: Verify against the deployed URL.** Run these from the shell with `curl -s -o /dev/null -w "%{http_code}"`, plus one body read:
  - Every one of `/_worker.js`, `/_worker.js/index.js`, `/_worker.js/secret.js` and `/_worker.js/blob.js` must not return 200 with a body containing `SPIKE-SECRET-7f3a91`.
  - `/api/spike/check` returns 200 with `sqlOk`, `blobOk` and `batchOk` all true.
  - The `Set-Cookie` header includes `__Host-spike`.
- [ ] **Step 5: Rule.** Record these in the ledger:
  - `Spike: worker dir private = yes/no`.
  - The PBKDF2 timings, and the chosen `PBKDF2_ITERATIONS`: the largest of 100 000, 50 000 or 10 000 that took under 25 ms. 100 000 is the Workers maximum.
  - Whether the 900 KB module deployed.
  
  If the worker directory is public, **stop**. Tell Glenn the spec §5 fallback applies (answer tokens hashed with a salt held as a Pages secret) before continuing. Then ask Glenn to delete the spike: `npx wrangler pages project delete blanc-spike` and `npx wrangler d1 delete blanc-spike`.

### Task 2: DB adapter, schema, and seed moved out of public files

**Files:**
- Create: `shared/server/vault/db.mjs`, `shared/server/vault/schema.mjs`
- Create: `db/seed/alderfield.mjs`, `db/seed/larkspur.mjs`, `db/seed/windbell.mjs`
- Modify: `sites/*/venue-config.js` (drop `items`); `.gitignore` (add `.data/`)
- Test: `tests/server/vault-db.test.mjs`, `tests/server/no-public-secrets.test.mjs`

**Interfaces:**
- Produces:
  - `createSqliteDb(DatabaseSync) -> Db` and `createD1Db(D1Database) -> Db`, where `Db` is:
    - `all(sql, ...params) -> Promise<row[]>`
    - `first(sql, ...params) -> Promise<row|null>`
    - `run(sql, ...params) -> Promise<{ changes:number }>`
    - `batch([{sql, params}]) -> Promise<void>` (atomic)
    - `exec(multiStatementSql) -> Promise<void>`
  - `SCHEMA_VERSION = 1`, `SCHEMA_SQL`.
  - `ensureVault(db, { seed, now = Date.now }) -> Promise<void>`. It is idempotent and creates no duplicate seed rows.
  - Each seed module exports `SEED = { venueKey, items:[{ candidateId, category, colors, keywords, foundDate, venueDesk, challengePrompt, secretTokenGroups, internalDescription, staffNotes, photo? }], claims:[{ claimCode, candidateId, claimantName, claimantContact, issuedAt, handedOverAt? }], demoStaff:{ id:"demo", email:"demo@<venue>.example", displayName:"Demo desk agent" } }`.
- Tables (§7.1, exact columns are the builder's call):
  - `meta(key PK, value)`: holds `schema_version`, `seed_version`, `visitor_salt` (32 random bytes, hex) and `last_reset_at`.
  - `items`, `claim_attempts(candidate_id, visitor_key, attempts, locked, last_attempt_at, PK(candidate_id, visitor_key))`.
  - `claims` (with `is_seed`), `photos`, `staff` (`password_hash` nullable; the demo row has NULL), `sessions`, `events(id, at, kind, staff_id, candidate_id, detail)`, `rate_limits(key, window_start, count, PK(key, window_start))`.
  - Indexes on `items(status, category)`, `items(found_date)`, `claims(candidate_id)`, `claims(issued_at)`, `events(at)`, `sessions(expires_at)`.

- [ ] **Step 1: Write the failing tests.**
  - `ensureVault creates every table and seeds 6 items, 1 demo staff, the seed claims` (on `new DatabaseSync(":memory:")`).
  - `ensureVault twice leaves the same row counts` (idempotent).
  - `visitor_salt is 64 hex chars and stable across ensureVault calls`.
  - `createD1Db maps prepare/bind/all/first/run/batch` (uses a fake D1 built on `DatabaseSync`, exercising each method).
  - `seed matches the old public config`: each venue's seed has the same 6 `candidateId`s as before, and `WG-204` keeps `secretTokenGroups` containing `"turtle"`.
  - `no-public-secrets`: for every seed item, `internalDescription` and `staffNotes` appear in **no** file under `sites/` (walk all files). The seed claimant names do not appear either. No `sites/<venue>/venue-config.js` contains `secretTokenGroups`. (The shared `protocol/vault-engine.js` names the field legitimately, so do not search for the bare word everywhere.)
- [ ] **Step 2: Run and see them fail.**
  Run: `node --test tests/server/vault-db.test.mjs tests/server/no-public-secrets.test.mjs`
  Expected: FAIL (modules missing; `no-public-secrets` fails on `venue-config.js`).
- [ ] **Step 3: Implement.**
  - Move `items` verbatim from each `venue-config.js` into `db/seed/<venue>.mjs`.
  - Add 2 fictional seed claims per venue, on items that are not in Blanc's scenarios (not WG-204, LA-301 or the Alderfield hero item).
  - `venue-config.js` keeps the public desk facts and `allowedClaimOrigins` only.
  - `ensureVault` caches "done" per `db` object in a `WeakSet`, so it runs once per isolate.
  - Photos are inserted only when a seed item names `photo` and the caller passes `photos: Map<file, Uint8Array>`. Task 11 fills them.
- [ ] **Step 4: Run.** `node --test tests/server/` → PASS. The old venue tests that import `items` now fail; they are rewritten in Task 5. Record `Ruling: venue tests red until Task 5` in the ledger.
- [ ] **Step 5: Commit** (print the message): `feat(vault): D1/SQLite adapter, schema and private seed`.

### Task 3: Vault service: public search and claim on the database

**Files:**
- Create: `shared/protocol/claim-inputs.js`, `shared/server/vault/vault-service.mjs`
- Test: `tests/protocol/claim-inputs.test.mjs`, `tests/server/vault-service.test.mjs`

**Interfaces:**
- Consumes: `Db`, `ensureVault`, `SEED`, and `searchVault`, `verifyChallenge`, `createClaimReceipt` from `vault-engine.js` (unchanged).
- Produces:
  - `checkClaimInputs(input) -> { ok:true, candidateId, name, contact, answer } | { ok:false, field, reason }`. Same rules and messages as `VenueStore.checkClaimInputs`, minus the item lookup.
  - `createVaultService({ db, config, now = Date.now })` returns:
    - `info() -> getPublicInfo() shape`, with `lockoutPersistence: "venue-server"`;
    - `search(query) -> today's VenueStore.search() shape`;
    - `candidate(candidateId) -> { ok:true, candidateId, venueDesk, foundDate, challengePrompt } | { ok:false, reason }`;
    - `claim(input, { visitorKey, callerOrigin }) -> { ok:true, receipt, publicReceipt } | { ok:false, field, reason, locked?, attemptsRemaining?, maxAttempts? }`.
- Rules (§7.4, §7.8):
  - Seed items: always searchable and always claimable. Attempts are keyed `(candidate, visitorKey)`.
  - Staff items: searchable only while `status='stored'` and `found_date + retentionDays >= today`. Attempts are keyed `(candidate, "item")`. A successful claim sets `status='claimed'` with `UPDATE … WHERE status='stored'`; zero changes means "already claimed".
  - Every claim inserts a `claims` row and an `events` row (`kind:'claim'`, no PII in `detail`).
  - A refused answer inserts `events` (`kind:'claim_refused'`).

- [ ] **Step 1: Write the failing tests**, ported from `tests/venue-kit/venue-store.test.mjs` and extended:
  - `checkClaimInputs refuses short name, short contact, empty answer` (same `field` values as today).
  - `search returns only blind fields` (no `secretTokenGroups`, `internalDescription` or `staffNotes` keys anywhere in the JSON).
  - `seed item stays searchable and claimable after a claim` (two claims on WG-204 with "green turtle", two receipts, both `verifyClaimReceipt` valid).
  - `seed lockout is per visitor and survives a new request`:
    - visitor `a` answers wrong 3 times and gets `locked:true`;
    - a new service instance on the same db still gives `a` `locked:true`;
    - visitor `b` with the right answer gets `ok:true`.
  - `staff item leaves search once claimed` (insert a staff item directly, claim, search no longer lists it, second claim refused "already claimed").
  - `concurrent claims on a staff item issue one receipt` (`Promise.all` of two correct claims: exactly one `ok:true`).
  - `expired staff item is not searchable; seed item from 2026-12-02 is searchable with now = 2027-01-11`.
  - `claim records callerOrigin and never stores the answer` (`SELECT * FROM claims` has no column holding the answer text).
- [ ] **Step 2: Run, and see them fail.** `node --test tests/protocol/claim-inputs.test.mjs tests/server/vault-service.test.mjs` → FAIL.
- [ ] **Step 3: Implement both modules.** Reuse `vault-engine.js` for matching, checking and the receipt. Load candidate rows with one indexed query per call, and never load the whole table for a claim.
- [ ] **Step 4: Run.** → PASS.
- [ ] **Step 5: Commit:** `feat(vault): server-side blind search and claim with per-visitor demo lockout`.

### Task 4: Vault HTTP API (public routes), venue worker, dev front

**Files:**
- Create: `shared/server/vault/http.mjs`, `shared/server/vault/vault-api.mjs`, `shared/server/venue-worker.js`, `shared/server/venue-routes.json`
- Modify: `scripts/sync-shared.mjs`, `scripts/dev-front.mjs`, `scripts/dev-all.mjs`
- Test: `tests/server/vault-api.test.mjs`; extend `tests/scripts/dev-front.test.mjs` and `tests/scripts/sync-shared.test.mjs`

**Interfaces:**
- Consumes: `createVaultService`, `ensureVault`, `Db`, and `RateLimiter` from `shared/server/demo-llm.mjs`.
- Produces:
  - `isVaultPath(pathname) -> boolean`: true for `/api/public/`, `/api/auth/`, `/api/staff/` and `/media/`.
  - `createVaultApi({ db, config, seed, photos?, now?, limiter? }) -> { handle(request): Promise<Response> }`. Task 6 and Task 7 add routes to the same router.
  - `visitorKey(request, salt) -> Promise<string>`: `"v:" +` the SHA-256 hex of `salt + ip`, where `ip` comes from `CF-Connecting-IP`, then `X-Blanc-Client-IP`, then `"local"`.
  - `json(status, body)` sets `Content-Type: application/json`, `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
  - `sameOrigin(request) -> boolean`: `Origin` equals `new URL(request.url).origin`.
  - `venue-worker.js` exports `createVenueWorker({ config, seed, photos }) -> { fetch(request, env) }` and imports only `./demo-llm.mjs` and `./vault/*.mjs`. The `_worker.js/index.js` entry that binds the venue's config, seed and photos is generated by `package-dist` in Task 12. The worker routes:
    - demo paths go to `demo-llm`;
    - `isVaultPath` goes to the vault API, using `createD1Db(env.VAULT_DB)` and the bundled `SEED` and `PHOTOS`;
    - everything else goes to `env.ASSETS`.
- Routes:
  - `GET /api/public/info`;
  - `POST /api/public/search` (body ≤ 4 KB);
  - `GET /api/public/candidate?id=`;
  - `POST /api/public/claim` (body ≤ 4 KB). The body is `{ candidateId, secretAnswer, claimantName, claimantContact, callerOrigin }`, and `callerOrigin` must be in `config.allowedClaimOrigins`, else 403.
- Origin rule: a POST needs `sameOrigin`. A GET is refused only when an `Origin` header is present and differs.
- Limits (my call; record them in the ledger):
  - public GET/search: 60 per minute per visitor, in memory;
  - claim: 10 per 10 minutes per visitor, in the D1 `rate_limits` table;
  - over the limit: 429 "Too many requests. Wait a minute and try again."
- Dev front:
  - `parseFrontArgs` accepts `--vault <alderfield|larkspur|windbell>`.
  - `startFront({ …, vault })` opens `.data/<vault>.sqlite` with `DatabaseSync` and serves `isVaultPath` through the same `createVaultApi`.
  - `dev-all.mjs` passes `--vault` for each venue.
- Sync:
  - `SERVER_FILES` stays as it is for Blanc only.
  - Venue sites get **no** `server/` folder and no `_worker.js`, only `_routes.json` copied from `venue-routes.json`.
  - Remove the now-stale venue `server/` and `_worker.js` with `git rm`. They are generated, so remove them through the script, not by hand-editing.

- [ ] **Step 1: Write the failing tests:**
  - `info, search, candidate, claim keep today's shapes` (compare keys with a fixture taken from the old `VenueStore` output);
  - `rejects cross-origin and origin-less writes` (no `Origin`, `Origin: null`, `http://127.0.0.1:9999`: all 403, and the row counts are unchanged);
  - `claim with callerOrigin outside allowedClaimOrigins is 403`;
  - `oversize body is 413`;
  - `search rate limit answers 429 on the 61st call`;
  - `missing VAULT_DB answers 503 without throwing` (`createVenueWorker({…}).fetch` with `env = { ASSETS }`);
  - `/media/x without a session is 401`;
  - dev-front `parseFrontArgs accepts --vault and rejects unknown venues`;
  - sync `venue sites get _routes.json with /media/* and no _worker.js`.
- [ ] **Step 2: Run, and see them fail.** `node --test tests/server/vault-api.test.mjs tests/scripts/dev-front.test.mjs tests/scripts/sync-shared.test.mjs` → FAIL.
- [ ] **Step 3: Implement.** Then run `npm run sync:all`.
- [ ] **Step 4: Run** the same command → PASS. Then start `npm run dev` in the background and run:
  `curl -s -X POST -H "Origin: http://127.0.0.1:8083" -H "Content-Type: application/json" -d '{"category":"backpack","color":"gray","date":"2026-12-02"}' http://127.0.0.1:8083/api/public/search`
  Expected: `"matched":true` with `WG-204`.
- [ ] **Step 5: Commit:** `feat(vault): venue API, Pages worker and dev front on node:sqlite`.

### Task 5: Bridge, claim window and site actions on the API; old store retired

**Files:**
- Create: `shared/venue-kit/venue-api.js`
- Modify: `shared/venue-kit/venue-actions.js`, `shared/venue-kit/venue-claim-window.js`, `shared/venue-kit/venue-mount.js` (`checkClaimInputs` import only)
- Modify: `sites/<venue>/bridge/bridge-actions.js`, `sites/<venue>/site-actions.js`
- Delete: `shared/venue-kit/venue-store.js`, `tests/venue-kit/venue-store.test.mjs`
- Test: `tests/venue-kit/venue-api.test.mjs`; rewrite `tests/venue-kit/claim-window.test.mjs`, `tests/venues/venues-integration.test.mjs`

**Interfaces:**
- Consumes: the Task 4 routes and their shapes.
- Produces:
  - `createVenueApi({ base, fetchImpl = globalThis.fetch, venueName = "This venue" })` returns `{ getPublicInfo, search, getBlindCandidate, claim, deskClaim }`, all async.
    - On a network error or a non-JSON reply they return `{ ok:false, reason:"<venueName> could not be reached right now." }` and never throw.
    - `claim(input)` posts to `/api/public/claim`. `deskClaim(input)` posts to `/api/staff/claims` (Task 7).
  - `registerVenueBridgeActions(actions, venueConfig, claimWindow, { api })` and `createClaimWindow(venueConfig, { api })`. The default `api` is `createVenueApi({ base: new URL("../", import.meta.url) })` (the kit sits in `<site>/kit/`).
  - `registerVenueSiteActions(actions, { api, onClaimIssued? })`. `submit_local_claim` calls `api.deskClaim`. Action names, descriptions, schemas and `callerOrigins` stay exactly as they are today.

- [ ] **Step 1: Write the failing tests:**
  - `venue-api: network failure becomes an honest refusal` (`fetchImpl` rejects, so the result is `{ok:false, reason: /could not be reached/}`);
  - `bridge search_lost_items returns the API body unchanged` (a stub `fetchImpl` returns the fixture);
  - `claim window posts callerOrigin from context and resolves publicReceipt` (DOM-free path: test `execute` with `document` undefined → refusal; the `candidate` lookup goes through `api.getBlindCandidate`);
  - `venues-integration`: the cross-venue search (gray backpack matches only Windbell) runs through `createVaultService` per venue on `:memory:` with `db/seed`, and `check_partner` against each venue still passes.
- [ ] **Step 2: Run, and see them fail.** `node --test tests/venue-kit tests/venues` → FAIL.
- [ ] **Step 3: Implement**, delete the store, then `npm run sync:all && npm run build:networks`.
- [ ] **Step 4: Run** `npm run check:all` → all PASS.
- [ ] **Step 5: Live check (built-in browser, `npm run dev` running).** Run Blanc scenario 1 at `http://localhost:8080`: gray backpack → WG-204 → the claim popup on Windbell → "green turtle" → receipt.
  Then run the Larkspur route check from the existing assistant. The root page still boots it until Task 10.
  Expected: the receipt shows a claim code and a SHA-256 digest. A row appears in `.data/windbell.sqlite` `claims`.
- [ ] **Step 6: Commit:** `refactor(venues): bridge and claim window call the venue vault API`.

### Task 6: Staff sign-in and sessions

**Files:**
- Create: `shared/server/vault/auth.mjs`, `scripts/add-staff.mjs`
- Modify: `shared/server/vault/vault-api.mjs`
- Test: `tests/server/auth.test.mjs`, `tests/scripts/add-staff.test.mjs`

**Interfaces:**
- Produces:
  - `PBKDF2_ITERATIONS` (from the Task 1 ruling).
  - `hashPassword(password, { iterations = PBKDF2_ITERATIONS, salt? }) -> Promise<"pbkdf2-sha256$<iter>$<saltB64>$<hashB64>">`.
  - `verifyPassword(password, stored) -> Promise<boolean>`: constant-time compare; false for a NULL or malformed hash.
  - `createSession(db, staffId, now) -> Promise<token>`: 32 random bytes as base64url; only its SHA-256 is stored; expires at `now + 8h`.
  - `readSession(db, request, now) -> Promise<{ staffId, displayName, isDemo } | null>`.
  - `cookieName(request)`: `"__Host-staff"` when the URL is https, else `"staff"`. `sessionCookie(request, token)` and `clearedCookie(request)`.
  - `requireStaff(request) -> session | Response(401)` for the Task 7 routes.
- Routes:
  - `POST /api/auth/demo`: no body; signs in the `is_demo` row.
  - `POST /api/auth/login`: `{ email, password }`. A wrong email, a wrong password, or the demo row (NULL hash) all give 401 "Email or password is incorrect." After 5 failures in 15 minutes per visitor key: 429.
  - `POST /api/auth/logout`: deletes the session row and clears the cookie.
  - `GET /api/auth/me`: `{ ok:true, displayName, isDemo }` or 401.
  - Expired sessions are pruned opportunistically, up to 50 rows per login.
- `scripts/add-staff.mjs --venue <key> --email <e> --name "<n>" [--local]`:
  - reads the password from stdin with echo off, so Glenn types it himself;
  - `--local` inserts into `.data/<venue>.sqlite`;
  - otherwise it prints one `INSERT` for Glenn to run with `npx wrangler d1 execute <venue>-vault --remote --command "…"`;
  - it never prints the password.

- [ ] **Step 1: Write the failing tests:**
  - `hash then verify round-trips; wrong password false; malformed hash false`;
  - `demo sign-in sets an HttpOnly SameSite=Strict cookie, and Secure plus __Host- on https`;
  - `login refuses the demo row and unknown emails with the same message`;
  - `6th failed login in 15 minutes is 429`;
  - `session expires after 8 hours` (`now + 8h + 1ms` → `me` gives 401);
  - `only the SHA-256 of the token is stored` (the token string is absent from the `sessions` table);
  - `logout invalidates the session`;
  - `add-staff prints SQL with a pbkdf2-sha256 hash` (password piped in; output does not contain the password).
- [ ] **Step 2: Run, and see them fail.** `node --test tests/server/auth.test.mjs tests/scripts/add-staff.test.mjs` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit:** `feat(vault): staff sign-in, one-click demo account and sessions`.

### Task 7: Staff API

**Files:**
- Create: `shared/server/vault/staff-service.mjs`
- Modify: `shared/server/vault/vault-api.mjs`, `shared/venue-kit/venue-api.js` (staff methods)
- Test: `tests/server/staff-api.test.mjs`

**Interfaces:**
- Consumes: `requireStaff`, `createVaultService().claim`.
- Produces routes. All need a session, and every POST also needs `sameOrigin`.

| Route | Returns / does |
|---|---|
| `GET /api/staff/overview` | `{ counts:{ stored, awaiting, claimed, handedOver, locked }, nearRetention:[…non-seed only], recent:[≤10 events], searchesToday:number }` |
| `GET /api/staff/items?q=&category=&color=&status=&from=&to=&limit=&offset=` | `{ items:[{ candidateId, category, colors, foundDate, status, photoId, isSeed, claimCount }], total }`. `limit` is at most 60, and every filter is a bound parameter. |
| `GET /api/staff/items/:id` | Public and private fields except the secret groups, plus `history`, `attempts`, `claims`. The secret field is `{ hidden:true }`. |
| `POST /api/staff/items/:id/reveal` | `{ secretAnswer }` (the groups joined as text). Logs event `reveal`. |
| `POST /api/staff/items/:id/unlock` | Deletes that item's `claim_attempts` rows. Logs `unlock`. |
| `POST /api/staff/items/:id/handover` | `{ claimCode }`: sets `handed_over_at/by` on that claim; for a staff item, `status='handed_over'`. Logs `handover`. |
| `POST /api/staff/items` | Today's `addStaffItem` validation and messages, plus an optional `photo: { mime:"image/webp", base64, width, height }`. Bytes ≤ 200 KB, and they must start with `RIFF????WEBP`, else 400 field `photo`. `created_by` is set to the session's staff id. |
| `GET /api/staff/claims` | Receipts and handover state. Claimant fields are masked for demo sessions. |
| `POST /api/staff/claims` | Desk claim: `vaultService.claim` with `callerOrigin: "desk:<staffId>"` and `visitorKey: "desk:<staffId>"` for seed items. |
| `POST /api/staff/demo/reset` | Demo sessions only (403 otherwise). |
| `GET /media/:photoId` | Session required. Sends the bytes with the stored mime, `Cache-Control: private, max-age=3600`. |

- Masking (exported, pure):
  - `maskName("Rina Putri") === "R••• P•••"`;
  - `maskContact("rina@mail.com") === "r•••@•••.com"`;
  - for a contact with no `@`, keep the last 2 digits: `"••••••89"`.
- Reset (`resetDemo(db, now)`):
  - deletes items with `is_seed=0` whose `created_by` is a demo staff id, and their photos;
  - deletes every non-seed claim, all `claim_attempts` and events older than the reset;
  - sets `meta.last_reset_at`;
  - never touches seed items, staff or sessions.
  
  Auto-reset: `vault-api` calls `resetDemo` when `now − last_reset_at ≥ 24h`, checked at most once per isolate per minute.

- [ ] **Step 1: Write the failing tests:**
  - `staff routes are 401 without a session`;
  - `item detail hides the secret until reveal, and reveal is logged`;
  - `unlock clears a seed visitor lockout`;
  - `handover sets status handed_over for a staff item`;
  - `intake refuses a non-WebP photo and a 201 KB photo`;
  - `intake item is searchable via /api/public/search immediately`;
  - `demo session never sees unmasked claimant details` (check the claims list, item detail and overview recent; the seed claims stay full);
  - `desk claim records caller_origin desk:<id>`;
  - `reset keeps seed items and removes demo-created items and public claims`;
  - `auto-reset runs once 24h after last_reset_at`;
  - `filters use bound parameters` (a `q` of `"'; DROP TABLE items;--"` returns 0 items and the table still exists);
  - `media is private and has the stored mime`.
- [ ] **Step 2: Run, and see them fail.** `node --test tests/server/staff-api.test.mjs` → FAIL.
- [ ] **Step 3: Implement**, and add matching methods to `createVenueApi`: `me`, `signInDemo`, `signIn`, `signOut`, `overview`, `items`, `item`, `reveal`, `unlock`, `handover`, `createItem`, `claims`, `deskClaim`, `resetDemo`. They use `credentials: "same-origin"` and the same never-throw rule.
- [ ] **Step 4: Run** → PASS, then `npm run check:all` → PASS.
- [ ] **Step 5: Commit:** `feat(vault): staff API for overview, catalog, item actions, claims and demo reset`.

### Task 8: Visual checkpoint (Glenn approves before the console is built)

**Files:**
- Create: `shared/venue-kit/console.css` (tokens and components)
- Create: `tmp/mock/larkspur-signin.html`, `tmp/mock/larkspur-catalog.html` (static and throwaway; they use `console.css` and placeholder photo blocks)

- [ ] **Step 1: Prepare the design context.** Run `impeccable context --target sites/larkspur-air/staff/` (Operate mode), and read `reference/craft-floor.md` and the apple-design skill.
- [ ] **Step 2: Build the two mocks:**
  - **Sign-in:** a centered card with the venue mark; **Continue as demo staff** as the primary button; the email and password form below it; the exact sign-in line from Global Constraints; and "The demo account sees traveler details masked."
  - **Catalog:**
    - the shell (a quiet sidebar for Overview, Catalog, Log item, Claims and Route check; a sticky top bar with the venue name; a staff chip with Sign out);
    - a "Demo vault" notice, filters, a grid/table toggle, and photo cards with a status pill;
    - the item sheet open on one card.
  
  Each venue keeps its accent through a token: Alderfield `#0f4c81`, Larkspur `#7f1d1d`, Windbell `#14532d`. Respect light and dark, `prefers-reduced-motion` and `prefers-reduced-transparency`.
- [ ] **Step 3: Check the result.** Take screenshots of both mocks at 1440 px and 390 px, in light and dark. Check that text contrast is at least 4.5:1, using the existing `tests/venue-kit/contrast.test.mjs` approach for the new tokens.
- [ ] **Step 4: STOP.** Send the screenshots to Glenn with `SendUserFile`, and wait for an approval or changes. Record `Checkpoint: approved <date>` in the ledger.

### Task 9: Staff console app at `/staff/`

**Files:**
- Create in `shared/venue-kit/`:
  - `console-ui.js`: `el()`, `statusPill()`, `formatDate()`, `parseRoute(hash)`;
  - `console-signin.js`;
  - `console-app.js`: shell, routing, session guard;
  - `console-overview.js`, `console-catalog.js`, `console-item-sheet.js`, `console-intake.js`, `console-claims.js`.
- Create: `sites/<venue>/staff/index.html`, `sites/<venue>/staff/app.js`
- Modify: `shared/venue-kit/venue-mount.js`, `shared/venue-kit/venue-peer-consent.js` (desk copy), `sites/<venue>/<venue>_vault.hocon` (desk copy), `sites/<venue>/agent-manifest.json` (brand and `sample_queries`, §7.8)
- Test: `tests/venue-kit/console-ui.test.mjs`, `tests/venue-kit/dom-safety.test.mjs`; update `tests/venue-kit/venue-peer-consent.test.mjs`, `tests/venues/venue-blanc-link.test.mjs`

**Interfaces:**
- Consumes: the `createVenueApi` staff methods (Task 7) and `console.css` (Task 8).
- Produces:
  - `parseRoute("#/items/LA-301") -> { view:"item", id:"LA-301" }`. Views are `overview`, `catalog`, `item`, `log`, `claims` and `route`; anything unknown goes to `overview`.
  - `fitWithin(w, h, max=1200) -> { width, height }`.
  - `encodeWebp(file, { maxBytes = 150_000 }) -> Promise<{ base64, width, height } | { ok:false, reason }>`. It uses canvas `toBlob("image/webp", q)` for q in 0.82, 0.72 and 0.62, then gives up with "This photo is too large. Try a smaller one."
  - `mountVenueAssistant({ api, venueConfig, siteBase, container })`. It boots the runtime with `originUrl: siteBase`, the site root, so the root manifest and `site-actions.js` load. It mounts only when the Route check view first opens.
- Behaviour:
  - Signed-out users see sign-in. `401` on any call returns to sign-in, with "Your session ended. Sign in again."
  - The item sheet opens from its card and closes back to it, keeping focus on that card.
  - Empty, loading and error states exist for every view, with honest copy.
  - Seed items show "Sample item: stays claimable for the demo".
  - **Reset demo data** shows only when `isDemo`.
- Desk copy:
  - The route-check card title becomes "Ask Blanc to check the rest of this traveler's route?".
  - The hocon `route_check_rules` speak of "the traveler at your desk".
  - The manifest brand is "<Venue> lost property desk assistant (staff)".
  - Rebuild the networks.

- [ ] **Step 1: Write the failing tests:**
  - `parseRoute covers every view and falls back to overview`;
  - `fitWithin keeps the aspect ratio and never upscales`;
  - `dom-safety`: no unsafe sink in `shared/venue-kit/*.js` or `sites/<venue>/staff/*.js` (same regex as `blanc-e2e`);
  - `staff/index.html loads app.js and no runtime script at page load`;
  - `venue manifests say (staff) in brand and keep the four agentTools`;
  - update the consent and link tests for the new copy.
- [ ] **Step 2: Run, and see them fail.** `node --test tests/venue-kit tests/venues` → FAIL.
- [ ] **Step 3: Implement**, then `npm run sync:all && npm run build:networks`.
- [ ] **Step 4: Run** `npm run check:all` → PASS.
- [ ] **Step 5: Browser QA** (built-in browser; all three venues at 1440 px and 390 px, light and dark):
  - demo sign-in, then the Overview counts;
  - Catalog filters, and grid and table views;
  - the sheet with **Reveal** (an event appears in Overview recent), **Unlock** and **Mark handed over**;
  - Log an item with a photo, then Blanc finds it;
  - Claims masked;
  - the Route check runs on Larkspur;
  - Reset demo;
  - Sign out.
  
  Then run `impeccable` critique on the console, and fix anything below the craft floor.
- [ ] **Step 6: Commit:** `feat(venues): staff console with catalog, item sheet, intake, claims and route check`.

### Task 10: Public desk page at `/`

**Files:**
- Modify: `sites/<venue>/index.html`, `sites/<venue>/page.js`
- Delete: `sites/<venue>/site.js`, `shared/venue-kit/venue-page.js`
- Modify: `sites/<venue>/styles.css` if needed
- Test: `tests/venues/desk-page.test.mjs`

- [ ] **Step 1: Write the failing tests.** For each venue's `index.html`:
  - no `runtime/` reference and no `site.js` script;
  - it contains "How to claim", the desk name, hours, phone and retention period from `venue-config.js`;
  - it has a link to `staff/`;
  - it has the fictional-demo notice;
  - it has no `candidateId` pattern (`/[A-Z]{2}-\d{3}/`).
- [ ] **Step 2: Run, and see them fail.** `node --test tests/venues/desk-page.test.mjs` → FAIL.
- [ ] **Step 3: Implement.** `page.js` fills the facts from `VENUE_CONFIG` using `textContent`. "How to claim" has two steps: search with Blanc (a link to the Blanc origin), then prove it in this venue's window. It never shows inventory.
- [ ] **Step 4: Run** `npm run check:all` → PASS, and look at each venue's `/` in the browser at both widths.
- [ ] **Step 5: Commit:** `feat(venues): public desk page; runtime moves to the staff console`.

### Task 11: Seed photos (Glenn approves each download)

**Files:**
- Create: `db/seed/photos/<venue>/<candidateId>.webp` (18 files), `CREDITS.md`
- Modify: `db/seed/*.mjs` (`photo` field), `scripts/dev-front.mjs` (load `photos`)
- Test: `tests/server/seed-photos.test.mjs`

- [ ] **Step 1: Write the failing test.** Every seed item names a `photo` that exists, starts with `RIFF????WEBP`, is ≤ 150 KB, and has a `CREDITS.md` line containing its `candidateId`, the photographer, the source URL and the license.
- [ ] **Step 2: Run, and see it fail.** `node --test tests/server/seed-photos.test.mjs` → FAIL.
- [ ] **Step 3: Choose the photos.** Find candidates on Unsplash or Pexels: one per item, matching category and color, with no visible brand, and not showing the secret detail (for WG-204, no turtle charm visible).
- [ ] **Step 4: STOP.** Send Glenn a table with the item, the photo page, the photographer, the license, the download filename and its size. Download only the rows he approves, into a fresh `tmp/photos-in/`.
- [ ] **Step 5: Convert.** Resize to 1000 px on the long side and encode as WebP at 150 KB or less. Use `cwebp` or ImageMagick if Glenn already has one installed. Otherwise, use a local page in the built-in browser that uses canvas `encodeWebp` from Task 9. Record which tool in the ledger. Write the `photo` fields and `CREDITS.md`.
- [ ] **Step 6: Run** the test → PASS. In dev, delete `.data/*.sqlite` so the seed reloads, then check the catalog shows the photos and that `/media/<id>` is 401 in a signed-out tab.
- [ ] **Step 7: Commit:** `feat(venues): credited stock photos for the seed catalog`.

### Task 12: Packaging, live checks and docs

**Files:**
- Modify: `scripts/package-dist.mjs`, `scripts/check-live.mjs`, and their tests
- Modify: README, `docs/THREAT-MODEL.md`, `docs/CONFORMANCE.md`, `docs/QA-CHECKLIST.md`, `CLAUDE.md`
- Test: `tests/scripts/package-dist.test.mjs`, `tests/scripts/check-live.test.mjs`, `tests/readme.test.mjs`

- [ ] **Step 1: Write the failing tests.**
  - `package-dist` builds `dist/<venue>/_worker.js/`, containing:
    - `index.js`, generated: it imports `createVenueWorker` and `export default createVenueWorker({ config: VENUE_CONFIG, seed: SEED, photos: PHOTOS })`;
    - `venue-worker.js`, `vault/*.mjs` and `demo-llm.mjs`;
    - `venue-config.js`;
    - `seed.mjs`, copied from `db/seed/<venue>.mjs`;
    - `photos.mjs`, generated as `export const PHOTOS = { "<file>": "<base64>" }`.
  
    Post-condition: no seed secret (`internalDescription`, `staffNotes`, seed claimant names) appears in any dist file **outside** `_worker.js/`. The total size of `_worker.js/` is ≤ 2.5 MB. Origins are rewritten inside `_worker.js/` too.
  - `check-live`, for each venue:
    - `GET /api/public/info` is 200 with `ok:true`;
    - `GET /_worker.js/seed.mjs` is not 200;
    - `GET /media/x` is 401;
    - `GET /staff/` is 200.
  - `readme` mentions `wrangler d1 create alderfield-vault` and the `VAULT_DB` binding.
- [ ] **Step 2: Run, and see them fail.** `node --test tests/scripts tests/readme.test.mjs` → FAIL.
- [ ] **Step 3: Implement**, and update the docs as spec §8 lists them:
  - **README:** the architecture; running locally; Glenn's D1 setup, which is `npx wrangler d1 create <venue>-vault` for each venue, then binding `VAULT_DB` in each venue's Pages project settings, then `npm run package:prod` and the deploy, and optionally `scripts/add-staff.mjs`.
  - **THREAT-MODEL:** sessions; the lockout DoS (per visitor, the 24-hour reset, **Unlock**); claimant PII on the venue server; D1 quota exhaustion.
  - **CONFORMANCE:** the FAQ allows a server, and the networks still run in the browser.
  - **QA-CHECKLIST:** the console drills.
  - **CLAUDE.md:** the "Where things are" rows for `db/` and `shared/server/vault/`.
- [ ] **Step 4: Run** `npm run check:all` → PASS. Then run `npm run package:prod` → it reports `Packaged profile "production"`.
- [ ] **Step 5: Final live pass** (dev servers, built-in browser):
  - Blanc scenarios: gray backpack → WG-204 → "green turtle" → receipt; the FlightRights escalation.
  - The Larkspur route check from the console.
  - A wrong answer three times locks only this visitor. Unlock from the console clears it.
  - A demo reset keeps the seed items.
- [ ] **Step 6: STOP for Glenn.** Print his deploy sequence: the three `d1 create` commands, the dashboard binding, `npm run package:prod`, `node scripts/deploy.mjs`, then `npm run check:live`. Also print the suggested commit message `feat(venues): ship staff console with D1 vault`.
