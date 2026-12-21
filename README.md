# Blanc — Open Agentic Travel Lost & Found Network

**One report. Every stop on your journey checks its private vault — no open catalogs, no leaked IDs, code-verified claims.**

Built for **The Open Agentic Web Challenge** (MVP Profile 0.3). Every site runs the official Open
Agentic Web runtime, unmodified.

A traveler tells Blanc what they lost, by voice or text. Blanc asks each venue on the route (an
airport, an airline, a hotel, each its own web origin) to run a **blind search** of its private
vault. To claim an item, the traveler proves ownership **inside the venue's own window**, where
deterministic code checks the answer with a 3-strike lockout. Only a non-personal claim code and a
SHA-256 integrity digest come back to Blanc.

## Try it in 60 seconds

1. Open **https://blanc-travel.pages.dev** in Chrome or Edge on a desktop.
2. Tap the **Gray canvas backpack** example, or say or type: *"I lost my gray canvas laptop backpack on December 2"*.
3. Blanc's AI asks the three venues, shows you the exact text each one receives, and finds a match at Windbell Grand Hotel.
4. Tap **Answer on Windbell Grand Hotel's site**. Windbell's own window opens; answer **green turtle** and enter any name and contact there.
5. Back in Blanc you get a claim code. Open **Receipt details** and flip one byte to watch the integrity check fail.

Tap **Privacy** (top right) at any point to see what left your browser and what never did.

No account and no API key are needed. The venues are fictional demos:

| Site | Role | Live origin |
| --- | --- | --- |
| **Blanc** | Traveler hub and agent (`blanc_investigator`) | https://blanc-travel.pages.dev |
| **Alderfield Airport** | Fictional airport vault (`alderfield_vault`) | https://alderfield-airport.pages.dev |
| **Larkspur Air** | Fictional airline vault (`larkspur_vault`) | https://larkspur-air.pages.dev |
| **Windbell Grand Hotel** | Fictional hotel vault (`windbell_vault`) | https://windbell-grand.pages.dev |
| **FlightRights Desk** | Another team's live site, for air-passenger rights | https://flightrights-desk.bedir-ai.workers.dev |

Each venue site opens on its staff console: the private inventory, and new items can be logged there.

## Demo scenarios

New here? **Take the tour** on the home page (or open `/#tour`) walks through the backpack example in
four steps. It runs the real search and the real claim window; only the report is a sample.

| Example | What happens | Answer in the venue window |
| --- | --- | --- |
| **Gray canvas backpack** | Only Windbell Grand Hotel has a blind match (WG-204). | `green turtle` |
| **Red suitcase on flight** | No venue matches (Larkspur holds a blue trolley). Blanc offers to ask FlightRights Desk about your rights, showing the exact question first. | — |
| **Black airport earbuds** | Alderfield Airport matches (AF-102). Answer wrong three times and the claim locks, even across reloads and new windows. | `MKP` |

**At Larkspur Air's desk.** The traffic also runs the other way. Open
https://larkspur-air.pages.dev, open **Desk AI assistant**, and ask about a gray canvas backpack
lost on 2026-12-02. Larkspur's vault has no match, so its assistant offers to ask Blanc's route
check (`blanc_route_check`). A card on Larkspur's page shows the exact question, Blanc's origin
and the venues Blanc will ask. After **Ask**, Blanc blind-searches Alderfield Airport and Windbell
Grand Hotel (never the calling venue) and replies with one line per venue: Windbell has WG-204,
claimed in Windbell's own window. Alderfield Airport and Windbell Grand Hotel can ask Blanc the
same way.

## Architecture

```
                         Traveler (voice or text)
                                   │
                    ┌──────────────▼──────────────┐
                    │  Blanc hub                  │  official runtime + Blanc canvas
                    │  blanc-travel.pages.dev     │  AI leads; code searches, checks, verifies
                    └──┬──────────┬──────────┬────┘
      blind search     │          │          │       question ≤ 140 chars, no PII
   (category, color,   │          │          │      ┌──────────────────────────┐
    date, keywords)    │          │          └─────►│ FlightRights Desk (peer) │
          ┌────────────▼┐  ┌──────▼──────┐  ┌▼─────────────┐  └──────────────────────────┘
          │ Alderfield  │  │ Larkspur Air│  │ Windbell     │
          │ Airport     │  │             │  │ Grand Hotel  │   each: its own origin, private
          │ vault       │  │ vault       │  │ vault        │   vault, claim window, staff console
          └─────────────┘  └─────────────┘  └──────────────┘
                 claim: the venue's own window → claim code + SHA-256 digest

      any venue's assistant ──(consent card, ≤ 140 chars, no PII)──► Blanc route check
      (/route/blanc_route_check) ──blind search──► the other two venues, one line each
```

- **Code decides, the model explains.** Matching, the ownership check, the lockout and receipt
  verification are deterministic JavaScript. The AI turns a spoken report into a search and
  explains the results; it never decides a match or a claim.
- **Two-way.** A venue's assistant can ask Blanc's route check, a second agent site at
  `/route/` on Blanc's origin. Its one action, `search_route`, accepts only the three venue
  origins, never searches the caller, re-sanitizes the question and changes nothing.
- **One link per origin.** Blanc links exactly four peers (three venues and FlightRights Desk),
  through the runtime's action bridge. Writes (`claim_lost_item`) accept only Blanc's exact
  origin; blind reads may accept any caller because they return nothing sensitive.
- **If the AI is down**, Blanc still works: a deterministic parser reads the report and runs the
  same search.
- **Each venue runs its own vault server.** A venue's public page is static, but its vault lives on
  that venue's server: a Cloudflare Pages worker (`_worker.js/`, never served as a file) backed by
  the venue's own D1 database. Blind search and the claim window call `/api/public/*`; the staff
  console at `/staff/` signs in to `/api/staff/*`. Secret answers, staff notes and claimant
  details never reach a browser without a staff session, and the agent networks still run in the
  visitor's browser.
- **The staff console** (`/staff/` on each venue) is a sample staff page with one demo account.
  Staff browse the photo catalog, log found items with a sealed ownership question, edit an item's
  photo, title and notes (what the blind search reads stays as logged), reveal an
  answer (logged), unlock a lockout, claim an item at the desk, mark it handed over, and ask Blanc
  to check the rest of a traveler's route. The demo account sees traveler details masked, and the
  demo data restocks itself every 24 hours.

## Privacy guarantees

- **No personal details leave the browser in a search.** Outbound text passes a sanitizer that
  strips emails, phone numbers and ID numbers, and is capped at 140 characters.
- **You see every outbound request first.** One consent card shows the exact text each venue (or
  FlightRights Desk) will receive, and nothing is sent until you allow it.
- **Proof stays with the venue.** Your answer, name and contact are typed only inside the venue's
  own window. Blanc never sees them.
- **Private notes stay private.** Notes you add in the Privacy panel are kept in a page-local
  vault and are never sent to any venue or to the AI.
- **Voice** uses the browser's speech recognition. Where an on-device language pack is installed,
  it stays on the device; the page says which one is in use.

## Claim receipts: integrity, not authorship

A successful claim returns a claim code and a SHA-256 digest of the receipt. Blanc recomputes
the digest, and the receipt card lets you change 1 byte to watch the integrity check fail.

A SHA-256 digest proves the receipt was not altered after issue. It does not prove who issued it;
on a static site a venue cannot hold a secret signing key. A production venue would sign receipts
server-side (e.g. ECDSA P-256) and publish its public key.

## Who pays for the AI

Blanc and each venue fund a small demo so judges and travelers need no key (spec §4,
publisher-funded default inference). Each page calls its own origin's `/api/demo/v1` with no key
(for example `https://blanc-travel.pages.dev/api/demo/v1`). That route runs in the site's own
Cloudflare Pages worker (the same shared code on all four sites), adds the OpenRouter key from the
Pages secret `OPENROUTER_API_KEY`, and forwards the request. The key is never in the browser and
never in this repository. The site owner sets it once per Pages project:

```bash
npx wrangler pages secret put OPENROUTER_API_KEY --project-name blanc-travel
npx wrangler pages secret put OPENROUTER_API_KEY --project-name alderfield-airport
npx wrangler pages secret put OPENROUTER_API_KEY --project-name larkspur-air
npx wrangler pages secret put OPENROUTER_API_KEY --project-name windbell-grand
```

Without the secret, that site's demo says "not set up" and the page still works without AI.

Guards on the demo route:

- Only the site's own page may call it (exact `Origin` check), so one site cannot spend another's.
- The model is pinned to **Claude Haiku 5.5**, and output is capped at 1,024 tokens per reply.
- Requests are limited in size, and rate-limited per visitor and overall. These counters live in
  one worker instance, so they are a soft guard.
- **The hard budget is the spending limit set on the OpenRouter key itself.** All four sites
  share one key, so one limit caps all of them.
- Nothing is logged.

Visitors can switch to their own provider from the **AI** button (top right); their key is then
kept in their browser and sent only to that provider.

## Run it locally

Requires Node.js 22 or newer. There are no npm dependencies.

```bash
npm run dev         # serve all 4 origins, then open http://localhost:8080
npm run measure:claims  # impostors vs. owners against all 18 items; results at /proof/
npm run check:all   # vendored-upstream hashes, runtime/shared parity, network checks, all tests
```

The local origins are `localhost:8080` (Blanc), `127.0.0.1:8081` (Alderfield), `[::1]:8082`
(Larkspur) and `127.0.0.1:8083` (Windbell): different hosts, so each one is a separate origin.
For the demo AI locally, put `OPENROUTER_API_KEY=...` in `.dev.vars` (git-ignored); without it,
Blanc uses the deterministic fallback.

Locally, each venue's vault is a `node:sqlite` file in `.data/` (git-ignored), created and seeded
from `db/seed/<venue>.mjs` on first start. Delete the file to start fresh.

### Venue vaults on Cloudflare D1 (site owner, once)

Each venue has its own D1 database, bound to its Pages project as `VAULT_DB`:

```bash
npx wrangler d1 create alderfield-vault
npx wrangler d1 create larkspur-vault
npx wrangler d1 create windbell-vault
```

Then, in the Cloudflare dashboard, open each venue's Pages project → Settings → Bindings, add a D1
binding named `VAULT_DB` that points to that venue's database (production and preview). The worker
creates the tables and loads the fictional seed on its first request. To add a real staff account
(the password is typed, never echoed), run `node scripts/add-staff.mjs --venue <venue> --email ... --name ...`
and run the `wrangler d1 execute` command it prints.

Deploying: every push to `main` runs `check:all`, deploys the four sites to Cloudflare Pages and
runs `npm run check:live` (see `.github/workflows/deploy.yml`). By hand:
`npm run package:prod && node scripts/deploy.mjs --run && npm run check:live`.
`npm run package:prod` builds each venue's private `_worker.js/` (server code, config, seed and seed
photos) and refuses to finish if any seed secret would be served as a file.

## Limitations

- **The venues are fictional demos** with sample data and one shared demo staff account. Anyone
  can sign in as demo staff, so the demo data restocks every 24 hours and traveler details are
  masked for that account.
- **The lockout counts per visitor** (a salted hash of the network address), so one visitor cannot
  lock an item for everyone. Visitors behind one shared address share a counter; staff can Unlock.
- **Receipts prove integrity, not authorship** (see above).
- **The sanitizer is regex-based and best-effort.** It catches common emails, phone numbers and
  ID numbers, not every way to write personal details.
- **Voice input** needs a browser with speech recognition (Chrome, Edge, Safari). Firefox has
  none, so typing is the fallback.
- **FlightRights Desk is another team's site** and can be offline; Blanc checks first and says so.
- **The demo AI is rate-limited.** When it is busy or its free allowance is spent, Blanc says so and
  falls back to the deterministic search. A spent allowance is an ordinary 200 chat reply asking for
  the visitor's own provider, not an error.

## Upstream runtime

A pinned copy of the official runtime lives in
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
