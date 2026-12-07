# Blanc threat model

What Blanc protects, against whom, how, and what is left over. "Residual" lines are honest limits of a
static demo, not bugs to hide.

## What is worth protecting

| Asset | Where it lives |
| --- | --- |
| The traveler's identity and contact details | Typed only inside a venue's own window, or kept as private notes in a page-local vault on Blanc |
| The answer that proves ownership | Typed only inside the venue's window; checked there by code |
| What each venue holds | The venue's private vault on its own origin; only blind search results leave it |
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

- **Control:** The answer is checked by deterministic code in the venue's own window, never by a model.
  Three wrong answers lock that item. The counter lives in the venue origin's storage and is re-read
  before every check, so closing the window, reloading or opening another tab does not reset it. A
  correct answer after the lockout is still refused. Two claims racing for the same item cannot both win.
- **Evidence:** `tests/venue-kit/venue-store.test.mjs` (lockout across case variants, persistent lockout,
  concurrent double claim); `tests/venues/venues-integration.test.mjs` (scenario 3).
- **Residual:** Clearing that venue's site data resets the counter. A real venue keeps the counter on its
  server, keyed to the item. The staff console says whether the lockout is held in origin storage or only
  in memory (when storage is unavailable).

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

### 7. Abuse of Blanc's funded AI

- **Control:** The demo route answers only Blanc's own page (exact `Origin`), pins the model to Claude
  Haiku 5.5, caps output at 1,024 tokens, limits request size and tool count, and rate-limits each visitor
  and all visitors together. The key is a Pages secret and is never sent to the browser. Nothing is logged.
- **Evidence:** `tests/blanc/demo-llm.test.mjs`.
- **Residual:** The `Origin` check stops other web pages, not a script that sets its own headers, and the
  rate counters live in one worker instance. **The hard limit is the spending limit on the OpenRouter
  key.** When the route refuses or is busy, Blanc falls back to its deterministic search.

### 8. The visitor's own AI key

- **Control:** Handled by the unmodified runtime: stored in Blanc's origin storage, sent only to the
  router the visitor chose, never to a peer, never to Blanc's funded route, never in prompts, URLs or
  traces. The visitor can delete it in AI settings.
- **Evidence:** `§6.2` and `§6.5` in the conformance tests.
- **Residual:** As spec §4 notes, any script running on Blanc's origin could read it. Blanc loads no
  third-party scripts, and DOM writes use `textContent` only (a test audits every file for unsafe sinks).

## Out of scope for this demo

- Real venue data, staff authentication and server-side vaults: the venues are fictional and static.
- Denial of service against the static hosts.
- A compromised browser or device.
