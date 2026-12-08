# Blanc QA checklist

Run before the demo video and before submission, on the production URLs
(https://blanc-travel.pages.dev and the three venue sites). Each line says who can run it:
**auto** (a command), **agent** (the built-in browser can do it) or **Glenn** (needs a real device,
Chrome popups, a screen reader or a personal key).

Record the date and result next to each line. A failure gets a one-line note and a fix or a ruling.

## 1. Automated gates

- [ ] **auto** `npm run check:all` on a fresh clone: vendored runtime hashes, runtime and shared parity,
  network `--check`, all tests, including `tests/conformance/`.
- [ ] **auto** `npm run check:live`: official `check_partner.mjs` against all four origins, CORS on the
  public agent files, strict CSP on `runtime/sandbox-worker.js`, bridge pages that allow framing.
- [ ] **auto** Lighthouse on https://blanc-travel.pages.dev (desktop and mobile):
  `npx --yes lighthouse@12 https://blanc-travel.pages.dev/ --only-categories=accessibility,best-practices --chrome-flags="--headless=new"`.
  Target: Accessibility ≥ 95, Best Practices ≥ 95, and no console errors on load.
  2026-12-07 (mobile, dark): Performance 100, Accessibility 100, Best Practices 100, SEO 91 (no
  `robots.txt`; added since).
- [x] **auto** Lighthouse on one venue site (https://windbell-grand.pages.dev), same targets.
  2026-12-07: Accessibility 95 with two contrast failures (sealed tag, Windbell dark-mode button);
  fixed and pinned by `tests/venue-kit/contrast.test.mjs`. Re-run after deploy.

## 2. Browsers

All three scenarios (gray backpack, red suitcase, black earbuds) in each browser:

| Browser | Voice | Popup claim | Result |
| --- | --- | --- | --- |
| Chrome desktop (**Glenn**) | Speech recognition | Must open as a popup | |
| Edge desktop (**Glenn**) | Speech recognition | Must open as a popup | |
| Safari macOS (**Glenn**) | Speech recognition | Check popup handling | |
| Firefox desktop (**Glenn**) | None: typing must be the obvious path | Must open as a popup | |
| Android Chrome (**Glenn**) | Speech recognition | Opens as a new tab; claim still completes | |
| iOS Safari (**Glenn**) | Speech recognition | Opens as a new tab; claim still completes | |

## 3. Accessibility

- [ ] **agent** Keyboard only: reach the field, examples, consent card (Space toggles a place, Enter
  allows), match card button and receipt details, all with a visible focus ring.
- [ ] **Glenn** Screen reader (VoiceOver or NVDA): the consent card, each venue status, the match and the
  receipt are announced; focus returns sensibly after the venue window closes.
- [ ] **agent** `prefers-reduced-motion`: no pulsing or sliding; the "PII stripped" badge does not animate.
- [ ] **agent** Text zoomed to 200%: no clipped text, no horizontal scroll at 375 px wide.

## 4. Failure drills

Each must show a clear, human message, and nothing must claim success. Screenshot each.

| Drill | How | Expected | Who | Result |
| --- | --- | --- | --- | --- |
| Demo AI unavailable | Locally, move `.dev.vars` aside and restart | The AI pill shows off; the quick search still finds the backpack | agent | Passed 2026-12-07 |
| Demo AI busy (rate limit) | Repeat requests past the limit | "AI is busy, using quick search." and the search still runs | agent | |
| One venue offline | Stop one venue's local server | That venue shows "could not be reached"; the others answer | agent | |
| Popup blocked | Block popups for Blanc | A message says the venue window was blocked and how to allow it | Glenn | |
| Venue window closed mid-claim | Close the popup before answering | "Not completed"; no receipt; no retry | Glenn | |
| FlightRights Desk offline | Block `flightrights-desk.bedir-ai.workers.dev` | The rights card shows the offline variant with the link and no amounts | agent | |
| FlightRights question not approved | Leave the card for 60 seconds | Card says it was cancelled; the AI says nothing was sent | agent | Passed 2026-12-07 |
| FlightRights question approved | Scenario 2, **Ask about my rights**, then **Ask** | Answer names FlightRights Desk as the source and invents no amounts | agent | Passed 2026-12-07 (through `baggage_rights`) |
| Search not approved | Tap Cancel on the consent card | Nothing sent; the AI says so | agent | |
| Venue asks Blanc (Larkspur) | On Larkspur, **Desk AI assistant**: gray canvas backpack lost 2026-12-02, then **Ask** on the card | Card shows the exact question, Blanc's origin and "Alderfield Airport, Windbell Grand Hotel"; reply: Windbell WG-204 with its link, Alderfield no match | agent | Passed 2026-12-07 (local) |
| Venue asks Blanc (Windbell, Alderfield) | Same question on each | The card and the reply never list the calling venue | agent | |
| Venue asks Blanc, Cancel | Tap **Cancel** on the card | Nothing sent; the assistant says so | agent | |
| Venue asks Blanc, no answer | Leave the card for 60 seconds | Card closes as Cancel; nothing sent | agent | |
| Venue demo AI not set up | Deploy a venue without its `OPENROUTER_API_KEY` secret | The status asks for a key or points to the direct form; the page still works | Glenn | |
| Nested bridges in Firefox and Safari | Venue asks Blanc in each browser | Same reply as Chrome; no popup | Glenn | |
| Own AI key invalid | Enter a wrong key in AI settings | A clear provider error; the quick search still works | Glenn | |
| Lockout | Scenario 3: three wrong answers, close and reopen, then `MKP` | Locked; the right answer is refused after the lockout | Glenn | |

## 4a. Staff console drills

On each venue's `/staff/`, using the demo account.

| Drill | How | Expected | Who | Result |
| --- | --- | --- | --- | --- |
| Demo sign-in | **Use the demo account** | Overview with counts, recent activity and the demo notice | agent | Passed 2026-12-08 (local) |
| Catalog | Grid, then Table; filter by category and status; search an ID | Photos (or placeholders), status pills; the view choice is remembered | agent | Passed 2026-12-08 (local) |
| Reveal | Open an item, **Reveal** | Answer and staff description show; History logs the reveal | agent | Passed 2026-12-08 (local) |
| Desk lockout | **Claim at the desk**, wrong answer three times | Locked with the message kept; **Unlock** clears it | agent | Passed 2026-12-08 (local) |
| Desk claim | Right answer, name and contact | A claim code; **Mark handed over** moves it to Handed over | agent | Passed 2026-12-08 (local) |
| Log item | Fill the form with a photo | A new ID; Blanc's blind search finds it at once | agent | Passed 2026-12-08 (local) |
| Edit item | Open WG-204, **Edit**, add a photo, change the title and note, **Save changes** | Panel and catalog card show the new photo and title; History logs "edit"; Blanc's gray backpack search still finds WG-204 | agent | Passed 2026-12-08 (local) |
| Media needs a session | Open `/media/<id>` after **Sign out** | 401 | agent | Passed 2026-12-08 (local) |
| Masking | Claims as demo staff | Traveler details masked except the fictional sample claims | agent | Passed 2026-12-08 (local) |
| Route check | **Route check**, ask about a gray backpack lost 2026-12-02 | The consent card names Blanc and the other two venues; reply from code | agent | Passed 2026-12-08 (local, Larkspur) |
| Reset demo | **Reset demo data**, confirm | Seed items back; logged items gone | agent | Passed 2026-12-08 (local) |
| Session ended | Sign out in another tab, then act | "Your session ended. Sign in again." | agent | Passed 2026-12-08 (local) |
| Seed is private (live) | `GET /_worker.js/seed.mjs` on each venue | Not 200 (`npm run check:live`) | Glenn | |

## 5. Privacy spot checks

- [ ] **agent** Type a report with an email and a phone number: the consent card text has neither, and the
  Privacy panel shows "PII stripped".
- [ ] **agent** Privacy panel after a full claim: only claim codes and integrity results, no names or
  contact details.
- [ ] **agent** Network panel during a search: requests go only to the venue origins shown on the card,
  plus Blanc's own `/api/demo/v1`.
