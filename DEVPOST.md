# Blanc — Devpost submission

Draft text for the Devpost form. Each `##` section maps to a form field. Everything here must stay
literally true; update it when the site changes.

---

## Tagline

One lost-item report, checked privately by every airport, airline and hotel on your trip, with no open catalogs, no personal data in searches and claims verified by code.

## Try it (for judges)

- **Live site:** https://blanc-travel.pages.dev (submit this URL; it serves `agent-manifest.json`)
- **No account and no API key needed.** Blanc pays for a small demo model. You can also bring your own OpenAI-compatible key (Otari, OpenAI, Anthropic or any router) from the **AI** button at the top right.
- **Best on:** Chrome or Edge on a desktop. It also works on a phone. Voice needs a browser with speech recognition; typing always works.

**Guided tour.** Tap **Take the tour**, or open https://blanc-travel.pages.dev/#tour. Four steps walk you through the path below. It uses the real search and the real claim window, and moves on only when each step has really happened.

**The 60-second path**

1. Open https://blanc-travel.pages.dev and tap the **Gray canvas backpack** example.
2. A consent card shows the exact text each venue will receive. Allow it.
3. Blanc's AI asks the three venues. Windbell Grand Hotel has a blind match (WG-204).
4. Tap **Answer on Windbell Grand Hotel's site**. Windbell's own window opens. Answer `green turtle`.
5. Back in Blanc you get a claim code and a receipt. Open **Receipt details** and change one byte to watch the integrity check fail.
6. Tap **Privacy** (top right) at any point to see what left your browser and what never did.

**Two more scenarios**

| Example | What to look for | Answer |
| --- | --- | --- |
| **Black airport earbuds** | Alderfield Airport matches (AF-102). Answer wrong three times and the claim locks, even after a reload or in a new window. | `MKP` |
| **Red suitcase on flight** | No venue matches. Blanc offers to ask FlightRights Desk, another team's live site, about your passenger rights. A card shows the exact question first. | — |

**Both sides of the desk (two roles).** You can play both the traveler and the venue staff. In Blanc's top bar, **Staff view** lists each venue's staff console and opens it in a new tab. Each console has **Traveler view** to come back.

| Role | Where | How |
| --- | --- | --- |
| Traveler | https://blanc-travel.pages.dev | No sign-in |
| Venue staff | **Staff view** in Blanc's top bar, or https://windbell-grand.pages.dev/staff/ (also Alderfield Airport and Larkspur Air) | Tap the one-click **demo account** |

In the staff console you can browse the photo catalog, log a found item with a sealed ownership question, reveal an answer (logged), unlock a lockout and see the claim you just made arrive. For the demo account, traveler details are masked, and the demo data restocks every 24 hours.

## Inspiration

Most found travel items never get back to their owners. Airports that publish numbers report return rates of about a quarter: ~25% at Boise Airport and ~28% at Phoenix Sky Harbor. The TSA estimates 90,000–100,000 items are left at its checkpoints each month. Search effort is not the problem: Denver International Airport returned items to ~90% of the people who actually filed a claim.

The real gaps are two:

- **Travelers don't know whom to ask.** Was it the airport, the airline or the hotel?
- **Venues can't publish what they hold.** An open catalog of found items invites fraudulent claims.

The open agentic web fixes both. Every venue keeps its own private vault on its own website, and one agent asks all of them on the traveler's behalf.

## What it does

A traveler tells Blanc what they lost, by voice or by text. Blanc's agent turns that into a structured search and asks each venue on the route to run a **blind search** of its private vault. The venues are an airport, an airline and a hotel, each on its own web origin.

- **Blind search.** A venue answers only "maybe, here is a candidate ID and a question only the owner can answer". It never reveals item details or the answer.
- **Proof inside the venue.** To claim, the traveler answers the venue's ownership question **in the venue's own window**. The venue's server checks it with deterministic code, with a 3-strike lockout. Blanc never sees the answer, the name or the contact.
- **A receipt Blanc can check.** Only a non-personal claim code and a SHA-256 integrity digest come back to Blanc, which recomputes it.
- **Two-way.** Venue desks have their own AI assistants. When a venue has no match, its assistant can ask Blanc's route check to blind-search the *other* venues on the route, after the desk agrees on a consent card.
- **Rights, not just items.** When an airline bag is lost, Blanc's second agent (`baggage_rights`) can ask FlightRights Desk, another team's live agentic site, about passenger compensation.

## How we built it

- **Official runtime, unmodified.** Every site runs the official Open Agentic Web runtime, byte-identical to upstream (commit `59efd72`). A SHA-256 for every vendored file is pinned in `UPSTREAM.json`, and CI fails on any changed byte.
- **Five agent networks on four origins**, all written in HOCON and compiled with the official `build_network.mjs`.
  - `blanc_investigator` + `baggage_rights` (Blanc hub): a two-agent network, the traveler's investigator and its rights agent.
  - `blanc_route_check` (Blanc hub, at `/route/`): a second agent site that venues can call.
  - `alderfield_vault`, `larkspur_vault`, `windbell_vault` (one per venue): each venue's desk assistant.
- **Grounded site actions.**
  - Blanc: `search_venues`, `get_investigation_state`, `verify_receipt_hash`, `get_protocol_directory`.
  - Venues share `search_lost_items` and `get_venue_info` through the runtime's `nsdeploy-actions-v1` action bridge.
- **The agents run in the visitor's browser.** Servers exist only where a real venue would have one:
  - each venue's vault is a Cloudflare Pages worker backed by that venue's own D1 database;
  - each site has a small publisher-funded AI route on its own origin.
- **Stack.** Plain HTML, CSS and JavaScript with **zero npm dependencies**; Cloudflare Pages, Pages Functions workers and D1; Web Speech API for voice; Web Crypto for SHA-256.
- **Testing.** 594 `node:test` tests, including conformance tests that run the runtime's own validator, peer loader, consent gate and budgets against Blanc's published manifest. Every push to `main` runs the full gate, deploys the four sites and checks them live.
- **Official Stage 1 check: PASS.** `conformance/check_site.mjs` on https://blanc-travel.pages.dev passes every file check and the page checks P1, P2, P3, P5 and P6. P4 is reported as INFO, because the only irreversible step (the claim) runs in the venue's own window, outside Blanc's network.

## Security and prompt-injection resistance

Security shaped the design from the first line. Full threat model: [`docs/THREAT-MODEL.md`](docs/THREAT-MODEL.md).

- **Code decides, the model explains.** Matching, the ownership check, the lockout and receipt verification are deterministic code. A prompt injection can make the AI *say* something wrong, but it cannot approve a claim. The cards on the page come from code and are the source of truth.
- **Untrusted input stays data.** Venue replies, partner replies and partner networks are treated as data, not instructions. Peer networks run under the runtime's limits: 4 third-party calls per message, one call per peer, a 90-second deadline, and cycle and depth checks.
- **No personal data in searches.**
  - Outbound text is built by code from category, color, date and keywords.
  - It passes a sanitizer that strips emails, phone numbers and ID numbers, and is capped at 140 characters.
  - A question to a partner that still contains personal details is not sent at all.
- **Consent before every contact.** One card shows the exact text each venue or partner will receive. Nothing is sent until the visitor allows it, and 60 seconds of silence cancels.
- **Closed peer policy.** Blanc contacts only the four origins in `allowed_peers`; any other origin is refused before a request is made. Writes accept only Blanc's exact origin, never `*`.
- **Private context, deny by default.** Private notes travel only as `sly_data`. No agent forwards them, and traces redact them.
- **Measured, not just claimed.** We ran scripted impostors and scripted owners against all 18 sample items, through the same server code the venues run. Results: https://blanc-travel.pages.dev/proof/ (repeat with `npm run measure:claims`).
  - Bypasses that released an item: **0 of 230** (word lists, parallel guesses, returning after a lockout, posting from another site, malformed input and more).
  - Rightful owners who got their receipt: **90 of 90**.
  - Lucky guesses: trying the most common answers released **0 of 18** items from one network address. Our first run released 5, so those questions now ask for two details.
  - Known limit: attempts are counted per address, and the same guesser with ten addresses still got **11 of 18**. A real venue should always ask for two details and check ID at pickup.
- **Lockout that resists abuse.**
  - Three wrong answers lock the item for that visitor, counted on the venue's server, so a reload or a new window does not reset it.
  - Attempts are counted atomically, so parallel guesses cannot get past three.
  - The lockout is per visitor, so a stranger cannot lock out the real owner.
- **Keys handled like credit cards.**
  - Blanc's own AI key is a server secret, never in the page or the repository.
  - The demo route answers only its own page, pins the model, caps output and rate-limits visitors. A spending limit on the key is the hard cap. When the free allowance runs out, the visitor gets an ordinary chat reply asking them to connect their own provider, and Blanc still searches the venues without AI.
  - A visitor's own key goes straight to the provider they chose, never to Blanc's server and never to a partner.
- **Staff side.** PBKDF2 password hashes, hashed session tokens in HttpOnly SameSite=Strict cookies, rate-limited sign-in and an audit log for revealed answers.
- **Honest crypto wording.** The receipt digest proves **integrity**, not who issued it. A production venue would add a server-side signing key; the README explains this.

## Challenges we ran into

- **Making a claim safe across origins.** The ownership answer must never pass through Blanc, so the claim runs in a popup on the venue's own origin. Its messages are accepted only from that window and that origin.
- **Keeping the runtime untouched.** All of Blanc's behavior wraps the official runtime from the outside, so the site stays byte-identical to upstream and easy to update.
- **A lockout that holds.** It survives reloads and new windows and resists parallel guesses, yet cannot be used to lock out the real owner.
- **Our own test broke our claim check.** An answer could be a sentence, so an impostor could send a list of 20 animals and have one match: a single list released items. Now one attempt is one guess, and a list gets the same reply as any wrong answer.
- **A demo that costs nothing to try but cannot be farmed.** We needed a free model route for judges that bots cannot drain and that never sees a visitor's own key.

## Accomplishments that we're proud of

- A complete multi-origin flow: blind search → consent → proof in the venue's window → SHA-256 receipt.
- Traffic in both directions, from Blanc to venues and from venues back to Blanc.
- A live connection to another team's agentic site (FlightRights Desk).
- Every decision that matters is made by deterministic code, with tests to prove it.
- The official Stage 1 check passes on the live site.

## What we learned

- The agentic web works best when sites keep their data and share **capabilities**, not catalogs.
- Consent cards that show the exact outbound text build more trust than any privacy policy.
- Keeping the model out of decisions makes an agent easier to secure *and* easier to explain.

## What's next for Blanc

- Signed receipts with a server-side key and a published public key, so a receipt proves who issued it.
- Real venue onboarding: a venue can add Blanc's blind-search actions to its own lost-property system and let any agentic site query it.
- More venue types: train stations, ride-hailing, event venues.

## Community contribution

- **Any venue can join from its own website.** The guide has the code to copy: https://blanc-travel.pages.dev/join/
  - **Register two actions:** a blind search and a claim window.
  - **Keep the vault on the venue's own server.** Its secret answers and the traveler's contact details stay with the venue.
  - **Run "Check my venue"** on that page. It calls the site the way Blanc does and lists anything that would stop it from working.
  - **Ask to be added.** Blanc's route is a closed list by design, so each venue is reviewed first.
- **Callable by any agentic site.** Each venue shares `search_lost_items` and `get_venue_info` with any caller through the official action bridge. They are blind reads, so they return nothing sensitive.
- **Built with another team.** Blanc's `baggage_rights` agent loads FlightRights Desk, another team's network, after the visitor agrees, and runs it in the visitor's browser.
- **A reusable pattern.** Blind search plus proof in the owner's own window works for any lost-and-found network, and for any case where a site must check ownership without publishing its data.
- **Open source (MIT)** at https://github.com/glennhkm/Blanc, with the threat model and a spec conformance map in `docs/`.

## Partner sites and what each one does

| Site | Role | Origin |
| --- | --- | --- |
| **Blanc** | Traveler hub and investigator agent. Also hosts the route check venues can call. | https://blanc-travel.pages.dev |
| **Alderfield Airport** | Fictional airport: private vault, claim window, desk assistant, staff console | https://alderfield-airport.pages.dev |
| **Larkspur Air** | Fictional airline: private vault, claim window, desk assistant, staff console | https://larkspur-air.pages.dev |
| **Windbell Grand Hotel** | Fictional hotel: private vault, claim window, desk assistant, staff console | https://windbell-grand.pages.dev |
| **FlightRights Desk** | Another team's live site, used for air-passenger rights. It can be offline; Blanc checks first and says so. | https://flightrights-desk.bedir-ai.workers.dev |

All four Blanc sites are listed in Blanc's `agent-manifest.json` (`allowed_peers`). The airport, airline and hotel are independent sites we built, each with its own origin, vault and database, to show how real venues would behave.

## Synthetic data

**All venue data is fictional demo data.** Alderfield Airport, Larkspur Air and Windbell Grand Hotel are not real businesses, and every venue page says so. The sample items, ownership questions and claims are made up. The problem statistics in "Inspiration" are real and sourced in the design spec.

## Built with

`javascript` · `html` · `css` · `open-agentic-web` · `nanda` · `hocon` · `cloudflare-pages` · `cloudflare-d1` · `web-speech-api` · `web-crypto` · `sha-256` · `openrouter` · `otari` · `byok`

## Keywords

lost and found, travel, airport, airline, hotel, open agentic web, multi-origin, cross-site agents, agent network, peer agents, action bridge, blind search, privacy, PII stripping, consent card, prompt injection resistance, security, deterministic verification, lockout, integrity, SHA-256 receipt, sly_data, deny by default, closed peer policy, BYOK, publisher-funded, zero dependencies, voice input, staff console, two roles, community contribution, interoperability, conformance PASS

---

## Video plan (under 2 minutes)

| Time | Shot |
| --- | --- |
| 0:00–0:12 | The problem: travelers don't know whom to ask, and venues can't publish what they hold. |
| 0:12–0:40 | Speak the gray backpack report → consent card with the exact outbound text → three venues answer. |
| 0:40–1:05 | Windbell's own window: answer the question → claim code → flip one byte → integrity check fails. |
| 1:05–1:20 | Earbuds: three wrong answers → locked, still locked after a reload. |
| 1:20–1:35 | Staff console: the claim arrives at Windbell's desk; reveal is logged. |
| 1:35–1:50 | Privacy panel and the security list: code decides, no PII, consent, closed peers. |
| 1:50–1:58 | Stage 1 conformance `Result: PASS` and the live URL. |

Mark any sped-up segment on screen. Narrate in English, or add English subtitles.
