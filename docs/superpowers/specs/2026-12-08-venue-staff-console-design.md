# Venue staff console with a server-side vault (D1)

Status: draft for Glenn's approval, 2026-12-08. Builder check done; §7.4 decided by Glenn; §7.8 holds Claude's calls.

## 1. Intent

The three venue sites (Alderfield Airport, Larkspur Air, Windbell Grand Hotel) are lost-property systems
used by desk staff. Today each is one static page that shows the whole vault, including secret answers.
That page reads like a prototype, and anyone can read the secret answers in the public JavaScript
(`venue-config.js`).

Glenn wants each venue to feel like a real product. Each venue gets:

- a real staff sign-in, with one clickable demo account;
- an admin dashboard for managing found items, with a photo catalog;
- a database behind it.

The look follows the existing impeccable and Apple design principles.

**Why it matters for the competition:**

- Judges see a venue that looks used, not mocked.
- The privacy story becomes true end to end: secret answers, lockouts and claims live on the venue's
  server, and the browser only ever gets "match or not" plus the challenge question.
- The official challenge FAQ explicitly allows a site to "run its own server next to those files, for
  example for bookings and sign-in". The agent networks still run in the browser. Nothing in the MVP
  profile changes.

## 2. Who uses what

| Surface | Path | Who | Auth |
|---|---|---|---|
| Public desk page | `/` | Travelers who land on the venue (for example from a link Blanc gave them) | None |
| Agent files | `/agent-manifest.json`, `/*.network.json`, `/.well-known/*`, `/links.json`, `/agent-mcp.json` | Other agent sites (Blanc, checkers) | None, with CORS as today |
| Bridge and claim window | `/bridge/*` | Blanc, in a hidden iframe or a popup the traveler sees | None; exact `callerOrigins` as today |
| Staff sign-in | `/staff/` (signed out) | Desk staff | Sign-in form, plus **Continue as demo staff** |
| Staff console | `/staff/` (signed in) | Desk staff and supervisor | Session cookie |
| Venue API | `/api/*` | The pages above | Public routes are open and rate-limited; staff routes need a session |
| Staff media | `/media/*` | The staff console | Session |

**Personas** (as agreed in conversation):

- Rina, the traveler, uses Blanc and sees a venue only through the claim window, or the public desk
  page if she follows a link.
- Dimas, a Larkspur baggage agent, and Sari, a Windbell concierge, use the staff console. They log found
  items, look up the catalog, follow claims, hand items over, and ask Blanc to check the rest of a
  traveler's route.

## 3. Goals

1. A server-side vault per venue in Cloudflare D1. It is the single source of truth for items, secret
   answers, claim attempts, lockouts, claims and receipts. No secret answer, staff note or claimant detail
   is in any file served to the public.
2. A real sign-in: hashed passwords, server sessions, an HttpOnly cookie, and limits on attempts. One demo
   account, entered with a single click on **Continue as demo staff**. The visitor never types or sees a
   password.
3. A staff dashboard that reads as a normal admin product (Operate mode). It has these sections:
   - **Overview:** counts (in storage, awaiting claim, claimed, handed over, locked), items near the end of
     their retention period, recent activity, and today's blind-search requests (counts only, no query
     text).
   - **Catalog:** a photo grid and a table view, with filters (category, color, found date, status) and a
     text search.
   - **Item detail:** a photo, the public fields, and the private fields. The secret answer is hidden until
     staff choose **Reveal**, and every reveal is logged. It also shows the history timeline, claim
     attempts, a lockout with **Unlock**, and **Mark handed over**.
   - **Log a found item:** the existing intake fields plus an optional photo. The photo is resized in the
     browser to a WebP of at most about 150 KB and stored in D1.
   - **Claims:** receipts (claim code, integrity digest, time) and the handover state. The claimant name
     and contact are visible to staff only.
   - **Route check:** the Desk AI assistant we already built (venue to Blanc), moved here. Its copy speaks
     from the desk's point of view ("the traveler at your desk").
   - **Demo controls:** **Reset demo data**, for the demo account only.
4. A public desk page at `/` with the desk's location, hours, phone and retention period, plus "How to
   claim": search with Blanc, then prove it in this venue's window. It never shows inventory.
5. (Changed 2026-12-21, see §7.7: illustrations instead.) Stock photos for the 18 seed items, from Unsplash or Pexels. Each has no visible brand, does not
   reveal the secret detail the challenge asks about, and is credited in `CREDITS.md`.
6. All existing flows keep working, with the same public interfaces:
   - Blanc's blind search across three venues;
   - the claim popup and receipt;
   - the FlightRights escalation;
   - the venue-to-Blanc route check;
   - `check_partner` and the conformance tests.

## 4. Non-goals

- Account management UI, password reset and invitations. Staff accounts come from a seed or a small
  admin script.
- Multiple roles beyond one "staff" role.
- R2 or any other object storage. Photos live in D1.
- Computer-vision matching on photos. Photos are for staff only and never reach the search.
- Changing the agent protocol, the runtime, or Blanc's hub UI.
- A public assistant on `/`. The venue's AI assistant lives in the staff console only. The venue's
  network files stay public, because other sites call them.

**Anti-goals (a failure even if it works):**

- Any secret answer, staff note, photo or claimant detail reachable without a staff session.
- A demo that breaks for the next judge because an earlier judge claimed or locked a sample item.
- A sign-in that claims more security than it has.
- The Blanc hero flow (gray backpack, WG-204, "green turtle") failing.

## 5. Constraints

- Zero npm dependencies. Cloudflare D1 in production, through the Pages Functions binding. Locally and in
  tests, `node:sqlite` (built into Node 22.5+; this machine runs Node 24). One SQL dialect, written for
  SQLite.
- **D1 free tier:**
  - 5 M rows read per day;
  - 100 k rows written per day;
  - 500 MB per database;
  - 10 databases.

  Queries fail once a daily limit is hit, until 00:00 UTC. So every query is indexed and bounded, and
  every public route is rate-limited.
- One D1 database per venue (`alderfield-vault`, `larkspur-vault`, `windbell-vault`), bound as `VAULT_DB`
  in each venue's Pages project. Glenn creates them and applies the migrations with `npx wrangler`. Claude
  prepares the commands and never runs a deploy or touches secrets.
- **Server code must not be publicly downloadable**, because it contains seed secret answers. Use the
  Pages `_worker.js/` directory form, which Pages does not serve as assets. Keep seed data and migrations
  outside `sites/*` (for example `db/`), and import them into the worker build. **This must be verified in
  a spike before anything else is built.** If it fails, the fallback is to keep the seed secrets out of
  the deployed bundle: hash the answer tokens with a per-venue salt that is a Pages secret.
- **Local dev:**
  - `scripts/dev-front.mjs` already owns each venue's public origin, so it also serves `/api/*` and
    `/media/*`, with a file database under a git-ignored `.data/`.
  - The same request handler runs in production (Fetch API Request in, Response out), as `demo-llm.mjs`
    does today.
- Existing golden rules hold:
  - code decides;
  - `textContent` only;
  - honest refusals (`{ ok: false, reason }`);
  - schema keywords limited, with no `pattern`;
  - "integrity", never "signature";
  - origins are local in source and rewritten only in `dist/`.
- Glenn's process rules: TDD; `npm run check:all` is the gate; no commits or pushes unless asked.

## 6. Approaches considered

- **A. Server-side vault (chosen by Glenn).** D1 is the only source of truth. The blind search, the
  challenge check, the lockout and the receipt run in the venue's worker. The bridge, the claim window and
  the staff console call the venue's own `/api`. It costs the most work, and it is the only option that
  makes the secret answers actually private.
- **B. Hybrid.** D1 for sign-in and the dashboard only, while the search and the claim keep reading
  public JavaScript. Rejected: two sources of truth, and the secrets stay public.
- **C. A dashboard rendered on the server.** Rejected: it breaks the static-files-plus-worker pattern and
  is harder to test without dependencies.

Images: Glenn chose free stock photos over AI-generated photos and SVG illustrations. Changed 2026-12-21: see §7.7.

## 7. Design decisions

### 7.1 Data model (SQLite, one database per venue)

The builder settles exact columns. These are required:

- **`items`:**
  - `candidate_id` (primary key, for example `LA-301`), `category`, `colors` (JSON), `keywords` (JSON);
  - `found_date`, `venue_desk`, `challenge_prompt`;
  - the secret answer groups (JSON), `internal_description`, `staff_notes`;
  - `status` (`stored`, `claimed`, `handed_over`, `expired`);
  - `photo_id` (nullable), `created_at`, `created_by`, `is_seed`.
- **`claim_attempts`:** keyed by candidate plus a visitor key (a salted IP hash for seed items, a fixed
  key for staff-logged items): count, `locked`, `last_attempt_at`.
- **`claims`:**
  - `claim_code`, `candidate_id`, `receipt_hash`, `issued_at`;
  - `claimant_name`, `claimant_contact`, `caller_origin`;
  - `handed_over_at`, `handed_over_by`.
- **`photos`:** `id`, `mime`, `bytes` (BLOB), `width`, `height`.
- **`staff`:** `id`, `email`, `display_name`, `password_hash` (PBKDF2-SHA256 with a per-user salt and an
  iteration count suited to Workers CPU limits), `is_demo`.
- **`sessions`:** the SHA-256 of a random token, `staff_id`, `expires_at`, `created_at`.
- **`events`:** an audit log of staff actions and public-route outcomes, never with query text or PII
  from travelers.
- **`rate_limits`:** a key (a hashed IP plus a bucket), a window and a count. Old rows are pruned
  opportunistically.

Indexes cover every `WHERE` used by the search and the dashboard filters.

### 7.2 API

The public routes keep exactly today's result shapes, so Blanc and the route check do not change:

- `GET /api/public/info`: what `getPublicInfo()` returns today.
- `POST /api/public/search`: what `store.search()` returns today (blind result, `candidateId`,
  `challengePrompt`).
- `POST /api/public/claim`: what `verifyAndIssueClaim()` returns today. The server re-validates
  everything. The lockout is now server-side and shared by every browser.

The `Origin` header must equal the venue's own origin, because the bridge page and the claim window are
same-origin. The `callerOrigin` check stays in the bridge action exactly as today, and the claim route
records which caller origin the bridge reported.

The staff routes need a session, and every write also needs `Origin` equal to the venue's origin:

- `POST /api/auth/login`, `POST /api/auth/demo`, `POST /api/auth/logout`, `GET /api/auth/me`;
- `GET /api/staff/overview`, `GET /api/staff/items`, `GET /api/staff/items/:id`, `POST /api/staff/items`;
- `POST /api/staff/items/:id/reveal` (logged), `POST /api/staff/items/:id/unlock`,
  `POST /api/staff/items/:id/handover`;
- `GET /api/staff/claims`;
- `POST /api/staff/demo/reset` (demo account only);
- `GET /media/:photoId` (session required).

Seed photos are imported into the `photos` table, so no item photo is ever a public static file.

Errors return `{ ok: false, reason }` with the right HTTP status. Nothing throws to the client.

### 7.3 Sessions and the cookie

- The cookie is `__Host-staff=<token>; Path=/; HttpOnly; Secure; SameSite=Strict`. On plain-http
  loopback in local dev, use a non-`__Host-` name without `Secure`. The cookie is scoped to the venue's
  origin.
- Sessions last 8 hours, which is one desk shift.
- **Continue as demo staff** calls `POST /api/auth/demo`. That creates a session for the seeded demo
  account (`is_demo = 1`, display name for example "Demo desk agent"). No password crosses the browser.
- The sign-in form also works for any account in `staff`.
- Wording on the sign-in page: "Demo account: one click, no password. Staff accounts sign in with
  email and password." No claim beyond what the server does.

### 7.4 Keeping the demo usable for every judge (decided by Glenn, 2026-12-08)

Every judge shares one database per venue, and the bridge iframe cannot carry a per-visitor cookie (it is
third-party inside Blanc). So:

- **Sample items are always ready.** A seed item stays in search results after a claim. Every claim is
  still recorded, with its receipt and claim code. The item detail shows the claim count and
  "Sample item: stays claimable for the demo".
- **Seed lockouts are per visitor.** For seed items, the three-strike lockout counts attempts per
  candidate and per visitor (a salted hash of the IP; the raw IP is never stored). One judge's wrong
  answers never lock another judge out. The lockout survives reloads and new windows from the same
  visitor, as the QA checklist expects.
- **Items logged by staff behave like real items.** They leave search results once claimed. Their
  lockout is per item and lasts until staff choose **Unlock**.
- **Claimant details are masked for the demo account.** Any session with `is_demo = 1` sees claimant
  names and contacts masked (for example "R••• P•••", "r•••@•••.com"), the fictional seed
  claims included (changed 2026-12-21, so the page matches its own notice). A real staff account sees them in full. The secret answers of sample items may be revealed,
  because they are fictional and already published in the README; every reveal is logged.
- **Real staff and the demo account share one vault** (Glenn, 2026-12-08). A demo session may reveal,
  unlock, hand over and claim at the desk only on sample items and items a demo session logged; on a real
  staff member's item it gets 403, and that item's staff notes are hidden from it.
- **Reset demo data** deletes what demo sessions created, and the claims, attempts and activity on sample
  and demo-made items older than the reset. It also puts each sample item's title, notes and picture
  back and deletes photos uploaded onto sample items (changed 2026-12-21). It never touches a real staff
  item's claims, attempts or audit trail. The same reset runs automatically after 24 hours.
- The dashboard says this plainly in a small "Demo vault" notice. The sign-in page says the demo account
  sees masked traveler details.

### 7.5 Venue AI assistant and route check

- The existing venue network and site actions run in the staff console. `search_lost_items` and
  `submit_local_claim` call the staff API.
- The route check (venue to Blanc) is unchanged in protocol. Its card and instruction copy shift to the
  desk's point of view.
- The venue network files stay at the root, so `check_partner` keeps passing.

### 7.6 Visual direction

- Operate mode under impeccable, applying Apple design. That means:
  - **Shell:** a quiet sidebar, a sticky top bar with the venue name, and a staff chip with sign-out.
  - **Type and accent:** system font, and each venue's existing accent (Alderfield blue `#0f4c81`,
    Larkspur red `#7f1d1d`, Windbell's accent).
  - **Catalog:** a grid of photo cards with a status pill, plus a dense table view.
  - **Item detail:** a side sheet that opens from the card and closes back to it (spatial consistency).
  - **Motion:** springs only for direct manipulation; reduced motion respected; dark mode via tokens.
- The sign-in page is a calm centered card: the venue mark, **Continue as demo staff** as the primary
  action, and the email and password form below it.
- **A visual checkpoint comes before the full build.** Claude renders one static mock of the Catalog
  and of the sign-in page for one venue. Glenn approves it, and then the build continues.

### 7.7 Photos

**Changed 2026-12-21 (Glenn):** the 18 sample items use illustrations drawn for this project instead of stock
photos. The rule that no picture shows the claim detail still holds. The selection and download steps below no
longer apply.

- **Selection:**
  - 18 stock photos (6 per venue) matching each seed item's category, color and description;
  - no visible brand or logo;
  - nothing that shows the detail the challenge question asks about (for example, the backpack photo must
    not show the turtle charm).
- **Downloads:** each needs Glenn's OK first, with the filename, source and size named.
- **Processing:** resized to about 1200 px on the long side as WebP, then stored as seed rows in the
  database, not as public files.
- **Credits:** in `CREDITS.md`, with the photographer, the source URL and the license.

### 7.8 Settled after the builder check (Claude's calls)

- **Seed items never expire.** Retention applies only to items logged after the seed, so the 2026-12-02
  sample items stay searchable after the 11 January deadline, while judges are still scoring. Blanc's
  hard-coded scenario dates stay as they are. The Overview's "near end of retention" counts only
  non-seed items.
- **Desk-assisted claims.** `submit_local_claim` in the console calls a new
  `POST /api/staff/claims`, for a traveler standing at the desk. It runs the same deterministic
  check and counts toward the same lockout. Staff type the traveler's answer and details. The claim
  records `caller_origin` as `desk:<staff id>`.
- **`/` no longer loads the runtime.** The venue's network and manifest stay public at the root, so
  `check_partner` and the conformance tests keep passing. The manifest's brand and `sample_queries`
  are rewritten for desk staff (for example "Lost property desk assistant (staff)"). Check-live and
  the tests are updated to match.

## 8. What changes elsewhere

- **`shared/venue-kit`:**
  - `VenueStore`'s localStorage vault is retired for venue data.
  - The bridge actions and the claim window call `/api/public/*`.
  - `venue-page.js` is replaced by the public desk page and the staff console app.
- **`shared/protocol/vault-engine.js`:** stays the deterministic core (search, challenge, receipt). It now
  runs on the server (Workers and Node), and is still shared and unit-tested.
- **`venue-config.js`:** becomes public desk facts only. The secret item data moves to `db/seed/`.
- **Dev and build scripts:**
  - `scripts/dev-front.mjs`: venue API and media routes on a `node:sqlite` file database.
  - `scripts/dev-all.mjs`: no change in shape.
  - `scripts/package-dist.mjs`: builds `_worker.js/` per venue, keeps the origin rewrite, and checks that
    no seed secret appears in any served file (a post-condition test).
- **Tests:**
  - the vault API against `node:sqlite`;
  - sign-in and sessions;
  - the rate limits;
  - the demo restock and lockout expiry;
  - a "no secret in served files" check;
  - the existing integration and conformance suites, adapted.
- **Docs:**
  - README: architecture and running it locally, plus the D1 setup commands for Glenn.
  - THREAT-MODEL:
    - sessions;
    - the lockout DoS, now mitigated by expiry and **Unlock**;
    - claimant PII now on the venue's server;
    - D1 quota exhaustion.
  - CONFORMANCE: the server is allowed by the challenge FAQ; the networks still run in the browser.
  - QA-CHECKLIST.

## 9. Order of work (for the plan)

1. A spike: prove that the `_worker.js/` directory is not served as assets on Pages, and that D1 plus
   `node:sqlite` run the same SQL.
2. The schema, migrations and seed, plus the vault API with today's public shapes. Tests first.
3. Switch the bridge and the claim window to the API. Blanc's flows and the conformance tests must stay
   green.
4. Sign-in and sessions.
5. The visual checkpoint (mocks), approved by Glenn.
6. The staff console sections, then the public desk page.
7. The stock photos: Glenn approves each download. (No longer needed since 2026-12-21, see §7.7.)
8. Packaging, docs, live checks on all three venues and Blanc, and the gate.

## 10. Left to the builder

- Exact column types, index names and the migration file layout.
- The PBKDF2 iteration count within Workers CPU limits (measure it).
- The rate-limit numbers. They must keep a single judge's normal use well under the free tier.
- How the console app is split into modules, and the routing inside `/staff/` (hash-based is fine).
- Empty, loading and error states for every view. They are required, but their copy is the builder's
  call within the honest-wording rules.

## 11. Open risks

- **Spike risk:** if the `_worker.js/` directory turns out to be public, use the fallback (§5) and say so.
- **Third-party iframe storage:** the bridge iframe is cross-site inside Blanc. Anything that relied on
  the venue's localStorage inside the bridge must move to the API, and nothing may rely on cookies there.
- **Quota exhaustion by abuse:** rate limits are soft (one worker instance) and D1 has hard daily caps. If
  they are hit, the venue answers "could not be reached" until 07:00 WIB, and Blanc still shows the other
  venues.
- **Scope against the freeze (Sat 9 Jan 2027, 23:00 WIB):** if time runs short, cut in this order: the
  table view, the photo upload on intake, then the Overview's charts. Never cut the security goals.
