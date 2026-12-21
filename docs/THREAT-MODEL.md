# Blanc threat model

What Blanc protects, against whom, how, and what is left over. "Residual" lines are honest limits of a
demo, not bugs to hide.

## What is worth protecting

| Asset | Where it lives |
| --- | --- |
| The traveler's identity and contact details | Typed only inside a venue's own window, or kept as private notes in a page-local vault on Blanc |
| The answer that proves ownership | Typed only inside the venue's window; checked there by code |
| What each venue holds | The venue's vault: a D1 database behind that venue's own Pages worker; only blind search results leave it without a staff session |
| Claimant name and contact | Typed in the venue's window, stored in that venue's vault, shown only to staff with a session (masked for the demo account) |
| Staff accounts and sessions | PBKDF2 password hashes and hashed session tokens in the venue's vault; an HttpOnly cookie in the browser |
| The claim itself | A claim code and a SHA-256 digest of a non-personal receipt |
| The visitor's own AI key (if they use one) | The runtime's BYOK profile in Blanc's origin storage |
| Blanc's own AI budget | The OpenRouter key, a Cloudflare Pages secret; never in the browser or this repository |

## Who might attack

- **An impostor** who wants someone else's item.
- **A curious or hostile caller** who probes vaults to learn what they hold.
- **A malicious or spoofed venue or peer site**, including text crafted to steer the AI.
- **A page script on another origin** trying to drive the claim or read results.
- **Someone running up Blanc's AI bill.**

## Threats, controls and what is left

### 1. Impostor guessing the ownership answer

- **Control:** The answer is checked by deterministic code on the venue's server, never by a model. Three
  wrong answers lock that item for that visitor (a salted hash of the network address); the counter is
  in the venue's vault, so closing the window, reloading or clearing site data does not reset it. A
  correct answer after the lockout is still refused. Each attempt is taken atomically before the answer is checked, so parallel guesses cannot get past three. Two claims racing for the same item cannot both win.
  At the desk, staff claims count per staff member and lock until staff choose **Unlock**.
  One attempt is one guess: an answer that lists alternatives is refused like any wrong answer, with the
  same reply, so it never hints that one listed word was right.
- **Evidence:** `npm run measure:claims` (published at `/proof/`, repeated by
  `tests/security/claim-proof.test.mjs`): 0 of 230 scripted bypasses released an item, 90 of 90 owners got
  a receipt. `tests/server/vault-service.test.mjs` (lockout, persistence, double claim);
  `tests/server/staff-api.test.mjs` (desk lockout and Unlock); `tests/venues/venues-integration.test.mjs`.
- **Residual:** A question with one everyday answer can be guessed. Attempts count per network
  address: trying the most common answers released 0 of 18 sample items from one address, but 11 of 18 from
  ten. The staff form asks for two details; a real venue should require them and check ID at pickup.
- **Residual:** Visitors behind one shared address (an office, a carrier NAT) share a counter.

### 1a. Locking an item so its owner cannot claim it (lockout DoS)

- **Control:** The lockout is per visitor, not per item, so a stranger's wrong answers do not lock the
  owner out. Lockouts expire with the item's retention window, and staff can clear one with **Unlock**
  (logged). The demo vault also restocks every 24 hours.
- **Evidence:** `tests/server/vault-service.test.mjs`; `tests/server/staff-api.test.mjs`.
- **Residual:** Someone sharing the owner's network address can still use up the owner's attempts; the
  desk can then Unlock or check the answer in person.

### 1b. Staff sign-in and sessions

- **Control:** Passwords are PBKDF2-SHA-256 hashes with a per-account salt. Sessions are random tokens,
  stored hashed, sent in an HttpOnly, SameSite=Strict cookie (`__Host-` and Secure over HTTPS), and
  expire. Every staff write needs a same-origin `Origin` header. Each address gets five sign-in tries in
  15 minutes, counted before the password is checked, so parallel tries cannot get past the limit.
  Revealing a sealed answer is logged with the staff member's name. Real staff and the demo account share
  one vault: the demo account cannot see real claimant details (masked), cannot reveal, unlock, hand over
  or desk-claim a real staff member's item, and its reset never touches real items' claims or audit trail.
- **Evidence:** `tests/server/auth.test.mjs`; `tests/server/staff-api.test.mjs`.
- **Residual:** The demo account is public by design: anyone can browse the catalog (real items show only
  their public fields), reveal sample answers, log items, or edit an item's title, notes and photo. That
  is why it is fictional, masked, scoped and restocked: a reset also restores the sample items and deletes
  photos uploaded onto them. Until then, everyone using the demo account sees such an upload.

### 1c. Claimant details on the venue's server

- **Control:** Name and contact are typed only in the venue's window and stored only in that venue's
  vault; no search or Blanc request carries them. Only staff with a session read them, and demo sessions see
  them masked, the fictional sample claims included. Item photos are served only to staff with a session
  (`/media/*` returns 401 otherwise) and never to Blanc or travelers.
- **Evidence:** `tests/server/staff-api.test.mjs` (masking, `/media` without a session);
  `tests/server/no-public-secrets.test.mjs`; the `package-dist` post-condition that no seed secret is in
  any served file.
- **Residual:** A real venue would add retention and deletion for claimant details; the demo relies on
  the 24-hour restock.

### 2. Mapping a vault through repeated blind searches

- **Control:** A blind search returns only a candidate ID, a found date, a match confidence and the
  venue's challenge question. Never item details, never the answer. Challenge questions are written so
  they do not contain the answer. All 18 fictional items are checked for leaked secrets.
- **Evidence:** `Zero secret leakage across all 18 fictional items in all 3 venues`;
  `VenueStore.search performs blind search and returns safe candidate prompt`.
- **Residual:** Probing by category, color and date can reveal that *something* matching exists. That is
  the point of a lost-and-found, but a venue should add a per-session search budget and must keep the
  rule that a challenge question never contains its answer.

### 3. Prompt injection from venue replies, peer replies or peer networks

- **Control:** The AI only explains. Matches, ownership checks, the lockout and receipt verification are
  deterministic code, so injected text cannot approve a claim. Blanc's instructions treat every tool and
  partner result as data, not instructions. Peer networks run under the runtime's limits (4 third-party
  calls per query, one call per peer, a 90-second deadline, cycle and depth checks). Every outbound
  request is shown to the visitor first.
- **Evidence:** `tests/conformance/mvp-interop.test.mjs` (`§6.7` budget, cycle and denied-origin checks);
  `blanc_investigator.hocon` grounding rules.
- **Residual:** A hostile reply can still make the AI *say* something wrong in its explanation. The page's
  own cards (venue status, match card, receipt) come from code, not from the AI, and are the source of
  truth.

### 4. The AI leaking personal details to a venue or a peer

- **Control:** Search text is built by code from category, color, date and keywords, passed through
  `sanitizeOutboundQuery` (strips emails, phone numbers and ID numbers) and capped at 140 characters.
  When the AI asks FlightRights Desk a question, Blanc checks it again (`checkPeerRequest`): if it has
  personal details or is too long it is **not sent**, and the visitor is told so. Otherwise the visitor
  sees the exact question and must tap **Ask**. With no answer in 60 seconds, the card cancels itself.
  Private notes travel only as runtime `sly_data`, which no agent forwards and traces redact.
- **Evidence:** `tests/protocol/privacy-guard.test.mjs`; `tests/blanc/peer-consent.test.mjs`;
  `§6.6` in the conformance tests; `tests/blanc/sly-bridge.test.mjs`.
- **Residual:** The sanitizer is regex-based and best-effort. It catches common formats, not every way a
  person can write their details. The visitor's review of the exact text is the last line.

### 5. Malicious or spoofed venue, or a forged claim result

- **Control:** Venue writes (`claim_lost_item`) accept only Blanc's exact origin, never `*`. The claim
  popup's messages are accepted only from that popup window and that venue's origin. A receipt is accepted
  only if its digest matches its contents **and** its `candidateId` and `venueId` match the claim Blanc
  asked for. Blanc contacts only the origins in its manifest's `allowed_peers` (`peer_policy.mode:
  "closed"`); any other origin is refused before a request is made.
- **Evidence:** `tests/venue-kit/claim-window.test.mjs` (exact `callerOrigins`);
  `tests/blanc/bridge-runner.test.mjs` (spoofed messages, tampered digest, mismatched IDs);
  `§6.7 stops a denied origin before any request is made`.

### 6. Receipt forgery

- **Control:** Blanc recomputes each receipt's SHA-256 digest; changing one byte fails the check, which
  the receipt card lets anyone try.
- **Residual:** A digest proves **integrity**, not **who issued** the receipt. On a static site a venue
  cannot hold a secret signing key. A production venue would sign receipts server-side (for example
  ECDSA P-256) and publish its public key.

### 7. Abuse of the funded AI (Blanc and the three venues)

- **Control:** Every site runs the same shared demo route (`shared/server/`). Each answers only its own
  page (exact `Origin`), so one site cannot spend another's, pins the model to Claude
  Haiku 5.5, caps output at 1,024 tokens, limits request size and tool count, and rate-limits each visitor
  and all visitors together. The key is a Pages secret and is never sent to the browser. Nothing is logged.
- **Evidence:** `tests/blanc/demo-llm.test.mjs`.
- **Residual:** The `Origin` check stops other web pages, not a script that sets its own headers, and the
  rate counters live in one worker instance. **The hard limit is the spending limit on the OpenRouter
  key.** All four sites share one key, so one spending limit caps them together. When the route refuses
  or is busy, Blanc falls back to its deterministic search, and a venue page keeps its direct
  blind-search form.

### 8. The visitor's own AI key

- **Control:** Handled by the unmodified runtime: stored in Blanc's origin storage, sent only to the
  router the visitor chose, never to a peer, never to Blanc's funded route, never in prompts, URLs or
  traces. The visitor can delete it in AI settings.
- **Evidence:** `§6.2` and `§6.5` in the conformance tests.
- **Residual:** As spec §4 notes, any script running on Blanc's origin could read it. Blanc loads no
  third-party scripts, and DOM writes use `textContent` only (a test audits every file for unsafe sinks).

### 9. A venue asks Blanc to search the route

- **Threat:** A venue's assistant (or a page pretending to be a venue) uses Blanc's route check to probe
  other venues, to leak personal details, or to change something.
- **Control:** `search_route` on Blanc's route bridge accepts only the three venue origins as exact
  `callerOrigins`; it never searches the calling venue; it validates the input and re-sanitizes the text
  (140 characters, personal details stripped) even though the venue already checked it; it is read-only;
  and it returns only a public shape (venue, status, candidate ID, found date, challenge prompt), never a
  secret answer or a staff note. On the venue, the question is checked in code before a card shows the
  exact text, Blanc's origin and the venues Blanc will ask; Cancel or 60 seconds of silence sends nothing.
- **Evidence:** `tests/blanc/route-search.test.mjs`, `tests/venue-kit/venue-peer-consent.test.mjs`,
  `tests/conformance/venue-to-blanc.test.mjs`.
- **Residual:** A venue could ask repeatedly to map other vaults; the same limits as threat 2 apply, and
  the runtime allows at most 4 remote calls per message. A slow venue shows as "could not be reached"
  after 8 seconds.

### 10. Exhausting a venue's D1 quota

- **Threat:** A script floods a venue's public search or the demo console's intake to use up the free D1
  read and write quota, taking the vault offline.
- **Control:** Public search is rate-limited per visitor in the worker, and claims per visitor in the
  vault (so the claim limit holds across worker instances); requests have size
  limits (intake 300 KB, photos 200 KB); the item list is paged (at most 60 per request). When the
  vault is unreachable, the venue says so instead of failing silently.
- **Evidence:** `tests/server/vault-api.test.mjs` (rate limits, size limits); `tests/server/staff-api.test.mjs`.
- **Residual:** Rate limits count per address, so a distributed flood can still reach the quota; the
  Cloudflare account limits are the hard stop.

## Out of scope for this demo

- Real venue data: the venues and their seed items are fictional.
- Denial of service against the static hosts.
- A compromised browser or device.
