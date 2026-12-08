# Blanc Stages 4–7: Harden, Ship to Production, Prove Conformance, Submit — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Use superpowers:test-driven-development for every code task and superpowers:verification-before-completion before ticking any box. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Status 2026-12-07:** the venue-to-Blanc route check (two-way composition, venue-funded demo AI) is in [2026-12-07-venue-to-blanc.md](2026-12-07-venue-to-blanc.md).

**Goal:** Turn the working Stage 1–3 build (4 local origins, 89 tests) into a **winning, live, honest, and conformant** submission for The Open Agentic Web Challenge (deadline **Mon 11 Jan 2027 08:00 PT = 16:00 UTC = 23:00 WIB**; internal freeze **Sat 9 Jan 2027 23:00 WIB**).

**Architecture (unchanged principles):** static, zero-dependency ESM sites; official runtime copied byte-for-byte; *code decides, model explains*; blind search over bridge (`callerOrigins: ["*"]`), claim in a venue-owned window (exact origins, `confirmsInWindow`); every dynamic DOM write via `textContent`. New in this plan: an extracted, testable **investigation runner**, a **production packaging step** that never mutates source files, a **vendored upstream** so `blanc/` becomes a standalone public repo, and a **conformance evidence pack** mapped to spec §6.

**Tech Stack:** Browser + Node.js 22+ (`node:test`, `node:assert/strict`), Web Crypto, Web Speech API (recognition + `speechSynthesis`), official MVP Profile 0.3 runtime, `build_network.mjs` / `serve_site.mjs` / `check_partner.mjs`, Cloudflare Pages (deploy-time `npx wrangler` only — never a project dependency).

> **Git / Commit Note:** `.agent/config.yml` sets `auto_commit: false`. Never `git add` / `git commit` / `git push` unless Glenn asks in the session. End each task by printing the suggested commit message instead.

---

## 0. Current State Audit (read before starting)

Verified by reading every file under `blanc/` on 2026-12-05 and running the pure-logic tests (44/44 pass; the 2 live-server tests need the parent repo's `skills/` scripts).

**Done (Stage 1–3):** shared protocol (`schema`, `vault-engine`, `privacy-guard`), venue kit (store, actions, claim window, staff console, mount), 3 fictional venues × 6 items, Blanc hub (voice-first zero-key canvas, BYOK `blanc_investigator` linked to 3 venues + live FlightRights Desk), sync/build/dev scripts, 89 tests.

**Findings this plan fixes (ranked):**

| # | Severity | Finding | Fixed in |
|---|---|---|---|
| F1 | **Critical (anti-fraud)** | Lockout state lives in an in-memory `Map` per `VenueStore`. Every claim popup is a fresh page load of the venue bridge, so **closing and reopening the popup resets the 3-attempt counter** — an impostor gets unlimited guesses. Same for `submit_local_claim` after a page reload. | Task 4.1 |
| F2 | **High (honesty)** | UI, README and code comments call the SHA-256 digest a **"signature"**. A plain hash proves *integrity*, not *authenticity* — anyone can recompute it. Judges from MIT/Cognizant will notice. | Task 6.3 |
| F3 | High | The **Privacy X-Ray panel** promised in the design spec is not rendered; `DEMO_SCENARIOS` / `loadScenario()` are unused, so Blanc's own `sly_data` vault is never filled in the real UI. The main selling point is invisible. | Task 4.4 |
| F4 | High (deploy blocker) | All origins are hard-coded to loopback (`blanc-config.js`, HOCON `tools` + `link_labels`, manifest `allowed_peers`, venue `allowedClaimOrigins`). A deployed Blanc would be refused by every venue claim window. | Task 5.2 |
| F5 | High (deploy blocker) | `blanc/` lives inside the upstream fork and its scripts import `../skills/...`. The submission must be an open-source repo that builds on its own. | Task 5.1 |
| F6 | Medium | Zero-key flow asks 3 sequential consent cards, then searches serially — slow for the "< 30 s" north star and clunky on video. | Task 4.3 |
| F7 | Medium | Voice parser only understands `YYYY-MM-DD`; "yesterday" / "December second" are silently dropped. No venue hints from speech ("on the plane"). | Task 4.2 |
| F8 | Medium | Hub trusts venue search payloads (no `venueId` check, no shape allow-list, no candidate cap) before rendering. | Task 4.3 |
| F9 | Medium | Hard dependency on a third-party live peer (FlightRights Desk). If it is down during judging, Scenario 2 degrades to a bare link with no explanation. | Task 4.6 |
| F10 | Low | Design spec claims "roughly 50% of lost items are never returned" without a source. Plans 1–3 checkboxes never ticked; README is 30 lines. | Tasks 4.8, 7.4 |

**Competitive reality check (from `docs/agentic_websites.md`, 65 rows on 2026-12-05):** 11 sites already ship SHA-256 receipts, 6 have a zero-key mode, 2 are voice-related, **0 cover lost & found**. Our differentiators to emphasise everywhere: *the domain*, *blind search that never reveals the vault*, *claims that only happen inside the venue's own window*, and *a 2-action open protocol any venue can adopt*.

---

## File Structure (new / modified)

```
blanc/
├── CLAUDE.md                                   # (already added) agent context & golden rules
├── config/origins.json                         # NEW  origin profiles: local / production
├── vendor/agentify-website/                    # NEW  vendored upstream runtime + 3 scripts (Apache-2.0)
│   ├── runtime/ …                              #      byte-identical to upstream
│   ├── scripts/{build_network,serve_site,check_partner}.mjs
│   ├── LICENSE  NOTICE
│   └── UPSTREAM.json                           #      { repo, commit, syncedAt, files: { path: sha256 } }
├── scripts/
│   ├── paths.mjs                               # NEW  single source of upstream paths (vendor or $BLANC_UPSTREAM)
│   ├── vendor-upstream.mjs                     # NEW  --from <agentic-web checkout> [--check]
│   ├── package-dist.mjs                        # NEW  --profile production → dist/<site>/ (source untouched)
│   ├── deploy.mjs                              # NEW  prints / runs wrangler pages deploy (dry-run default)
│   ├── check-live.mjs                          # NEW  check_partner against deployed origins
│   ├── sync-runtime.mjs  sync-shared.mjs  build-all.mjs  dev-all.mjs   # MODIFY → use paths.mjs
├── shared/venue-kit/venue-store.js             # MODIFY persistent attempt/lock state (F1)
├── sites/blanc/
│   ├── js/date-parser.js                       # NEW  spoken/relative date → ISO (F7)
│   ├── js/voice-parser.js                      # MODIFY dates + venue hints (F7)
│   ├── js/investigation-runner.js              # NEW  pure orchestration: consent → parallel search → validated results (F6, F8)
│   ├── js/spoken-summary.js                    # NEW  text for speechSynthesis readback
│   ├── js/peer-health.js                       # NEW  FlightRights liveness probe (F9)
│   ├── js/privacy-xray.js                      # NEW  pure view-model for the X-Ray panel (F3)
│   ├── page.js  index.html  styles.css  site.js  # MODIFY wire all of the above
├── tests/
│   ├── venue-kit/venue-store.test.mjs          # EXTEND lockout survives new instance
│   ├── blanc/date-parser.test.mjs              # NEW
│   ├── blanc/voice-parser.test.mjs             # NEW (split from blanc-store.test.mjs cases)
│   ├── blanc/investigation-runner.test.mjs     # NEW
│   ├── blanc/spoken-summary.test.mjs           # NEW
│   ├── blanc/peer-health.test.mjs              # NEW
│   ├── blanc/privacy-xray.test.mjs             # NEW
│   ├── scripts/package-dist.test.mjs           # NEW
│   ├── scripts/vendor-upstream.test.mjs        # NEW
│   └── conformance/*.test.mjs                  # NEW  spec §6 evidence (Stage 6)
├── docs/
│   ├── CONFORMANCE.md   THREAT-MODEL.md   DEMO-SCRIPT.md   DEVPOST.md   QA-CHECKLIST.md   # NEW
└── README.md                                   # REWRITE
```

---

## Timeline (WIB)

| Dates | Work | Notes |
|---|---|---|
| Sun 6 – Thu 10 Dec | **Stage 4** Tasks 4.1–4.8 | 4.1 first, it is a security bug |
| Fri 11 – Mon 14 Dec | **Stage 5** Tasks 5.1–5.5 (standalone repo, dist, Cloudflare Pages live) | Get real URLs early; everything later records against them |
| Tue 15 – Wed 23 Dec | **Pause Blanc** — Codegeist / Clausa (internal submit 21 Dec, hard deadline 23 Dec 03:00 WIB) | Only Task 6.1 writing if time allows |
| Thu 24 – Thu 31 Dec | **Stage 6** Tasks 6.1–6.6 (conformance, threat model, wording, QA) | Re-check upstream for the official validation script |
| Fri 1 – Tue 5 Jan | **Stage 7** Tasks 7.1–7.3 (listing PR, NANDA, video) | |
| Wed 6 – Fri 8 Jan | Tasks 7.4–7.5 (Devpost write-up, dry run submission) | |
| **Sat 9 Jan 23:00** | **Internal freeze + submit** | |
| Sun 10 – Mon 11 Jan | Buffer only (no features) | Deadline 11 Jan 23:00 WIB |

---

# STAGE 4 — Hardening & the Missing Showpieces (Blanc v0.2)

### Task 4.1: Persist anti-fraud lockout across popups, reloads, and tabs (F1)

**Files:** Modify `shared/venue-kit/venue-store.js`; extend `tests/venue-kit/venue-store.test.mjs`; then `npm run sync-shared`.

- [x] **Step 1: Write the failing tests**

```js
// tests/venue-kit/venue-store.test.mjs (append)
function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

test("lockout survives a brand-new VenueStore on the same origin storage (popup reopen)", async () => {
  const storage = memoryStorage();
  const first = new VenueStore(WINDBELL_CONFIG, { storage });
  const claim = (store, answer) =>
    store.verifyAndIssueClaim({
      candidateId: "WG-204",
      secretAnswer: answer,
      claimantName: "Test User",
      claimantContact: "test@example.com",
    });
  assert.equal((await claim(first, "red cat")).attemptsRemaining, 2);
  assert.equal((await claim(first, "blue dog")).attemptsRemaining, 1);

  const reopened = new VenueStore(WINDBELL_CONFIG, { storage }); // simulates closing and reopening the popup
  const third = await claim(reopened, "pink owl");
  assert.equal(third.locked, true);

  const afterLock = new VenueStore(WINDBELL_CONFIG, { storage });
  const correct = await claim(afterLock, "green turtle");
  assert.equal(correct.ok, false, "correct answer must still be refused after lockout");
  assert.equal(correct.locked, true);
});

test("attempt state is per candidate and resetDemoVaultState clears it", async () => {
  const storage = memoryStorage();
  const store = new VenueStore(WINDBELL_CONFIG, { storage });
  // 3 wrong on WG-204 → locked; WG-205 must still be open
  // resetDemoVaultState() → WG-204 open again
});

test("persisted attempt records ignore malformed JSON and non-integer counters", () => {
  // storage holds '{"WG-204":{"attempts":"999","locked":"yes"}}' → treated as {attempts:0, locked:false}
  // storage holds 'not json' → treated as empty
});
```

- [x] **Step 2: Run** `node --test tests/venue-kit/venue-store.test.mjs`. Expected: the first test **fails** (`locked` false on the reopened store).

- [x] **Step 3: Implement.** Replace the in-memory `attemptMap` source of truth with origin storage. Always read fresh before verifying (another tab may have failed in between), then write back.

```js
// venue-store.js — inside class VenueStore
get attemptsStorageKey() {
  return `blanc_attempts_v1_${this.config.venueId || "venue"}`;
}

#readAttemptRecords() {
  const raw = safeReadJson(this.storage, this.attemptsStorageKey, {});
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
}

getAttemptState(candidateId) {
  const rec = this.#readAttemptRecords()[candidateId];
  const attempts = Number.isInteger(rec?.attempts) && rec.attempts >= 0 ? rec.attempts : 0;
  const locked = rec?.locked === true;
  const state = { attempts, locked };
  this.attemptMap.set(candidateId, state); // keep for same-instance callers
  return state;
}

#persistAttemptState(candidateId, state) {
  const all = this.#readAttemptRecords();
  all[candidateId] = { attempts: state.attempts, locked: state.locked, updatedAt: new Date().toISOString() };
  safeWriteJson(this.storage, this.attemptsStorageKey, all);
}
```

In `verifyAndIssueClaim`, call `this.#persistAttemptState(candidateId, attemptState)` right after `verifyChallenge(...)` returns (both success and failure). In `resetDemoVaultState`, also `removeItem(this.attemptsStorageKey)`.

- [x] **Step 4:** If `storage` is `null` (no localStorage, e.g. Safari private mode quirks), keep in-memory behaviour but make `getPublicInfo()` return `lockoutPersistence: "memory"` vs `"origin-storage"`; render that on the staff console so the limitation is visible, not hidden.
- [x] **Step 5:** `npm run sync-shared && npm test`. All green.
- [ ] **Step 6:** Manual proof in Chrome: Scenario 3 → wrong answer twice → close popup → reopen → third wrong → locked → close/reopen → correct `MKP` refused. Record this as a 10-second clip for the video (anti-fraud beat).
- [ ] **Step 7:** Suggested commit: `fix(venue-kit): persist challenge lockout in origin storage so popups cannot reset attempts`

> Document the remaining limitation in `docs/THREAT-MODEL.md` (Task 6.2): clearing site data resets the counter; a real venue would keep the counter server-side. That is an honest, expected boundary for a 100% static demo.

---

### Task 4.2: Understand how people actually say dates and places (F7)

**Files:** Create `sites/blanc/js/date-parser.js`, `tests/blanc/date-parser.test.mjs`, `tests/blanc/voice-parser.test.mjs`; modify `sites/blanc/js/voice-parser.js`, `sites/blanc/page.js`.

- [x] **Step 1: Failing tests for the date parser** (inject `today` so tests are deterministic; today = Sat 2026-12-05):

| Input | Expected `iso` | `rule` |
|---|---|---|
| `"on 2026-12-02"` | `2026-12-02` | `iso` |
| `"yesterday"` | `2026-12-04` | `relative` |
| `"the day before yesterday"` | `2026-12-03` | `relative` |
| `"earlier today"` / `"this morning"` / `"tonight"` | `2026-12-05` | `relative` |
| `"three days ago"` / `"3 days ago"` | `2026-12-02` | `relative` |
| `"last wednesday"` / `"on wednesday"` | `2026-12-02` | `weekday` |
| `"last saturday"` (today is Saturday) | `2026-11-28` | `weekday` |
| `"December 2nd"` / `"dec 2"` / `"2 December"` / `"the 2nd of December"` | `2026-12-02` | `month-day` |
| `"December second"` | `2026-12-02` | `month-day` (ordinal words first…thirty-first) |
| `"December 20"` (future this year) | `2025-12-20` | `month-day` (roll back one year) |
| `"February 30"` | `""` | invalid calendar date |
| `"my flight LK408 on the 4th"` | `""` | bare day without month is ambiguous → ignore |
| `"call me at 2026 1202"` | `""` | not a date |
| `"400 days ago"` | `""` | lookback capped at 365 |

- [x] **Step 2: Implement** `parseSpokenDate(text, today = new Date())` → `{ iso, matchedText, rule }` (empty `iso` when nothing reliable). Rules evaluated in the table order; work in UTC from the local calendar day of `today` (`Date.UTC(y, m, d)`) to avoid timezone drift; reject future results except for the explicit year roll-back rule; reuse the same calendar validation as `blanc-store.js` (move `isValidCalendarDate` into `date-parser.js` and import it from the store to remove the duplicate).
- [x] **Step 3: Venue hints in `parseVoiceReport`.** Add `venueHints: string[]` (venue IDs) using word-boundary regexes:
  - airport / terminal / security / gate / checkpoint / Alderfield → `alderfield_airport`
  - flight / plane / seat / cabin / overhead bin / Larkspur / `LK-?\d+` → `larkspur_air`
  - hotel / room / lobby / shuttle / concierge / Windbell → `windbell_grand`
  - none matched → `[]` (meaning "check every stop").
  Also return `date` from `parseSpokenDate` and `dateText` (the phrase it read).
- [x] **Step 4: Tests for the voice parser** (new file; keep existing cases passing): `"I left my black earbuds at security yesterday"` → electronics/black/`2026-12-04`/hints `["alderfield_airport"]`; `"grey rucksack on the plane, seat 14A, December second"` → backpack/gray/`2026-12-02`/`["larkspur_air"]`; `"my email is a@b.com and I lost a red suitcase"` → transcript contains no email, category luggage.
- [x] **Step 5: Wire into `page.js`:** _(2026-12-05: done — date readback shown, hinted venues searched first; pre-ticking in the grouped consent card moves to Task 4.3)_ remove `ISO_DATE_RE`; use `parsed.date`. When `dateText` was relative, the bot bubble says it out loud: *"I read 'yesterday' as Fri 4 Dec 2026."* When `venueHints` is non-empty, pre-tick only those venues in the consent card (Task 4.3) but still list the others unticked, so the traveler can widen the search.
- [x] **Step 6:** `npm test`; commit message `feat(blanc): understand spoken dates and venue hints`.

---

### Task 4.3: Extract a testable Investigation Runner — one consent card, parallel blind search, validated results (F6, F8)

**Files:** Create `sites/blanc/js/investigation-runner.js`, `tests/blanc/investigation-runner.test.mjs`; modify `page.js`.

**Consent design (spec-safe):** one card lists **every origin by host** with its own checkbox (pre-ticked per Task 4.2 hints), the **exact ≤140-char text** that will leave the browser, and the stripped-PII notice. Nothing is contacted before the click; unticked origins are never contacted. This keeps explicit, per-origin consent while cutting three modal stops to one. BYOK mode is untouched — the runtime still shows its own consent card per partner call.

- [x] **Step 1: Failing tests** with injected fakes (no DOM):

```js
const result = await runInvestigation({
  venues: VENUES,
  args: { category: "backpack", color: "gray", date: "2026-12-02" },
  askConsent: async (venues, preview) => ["alderfield_airport", "windbell_grand"], // user unticked Larkspur
  search: async (venue, args, { signal }) => FAKE_RESULTS[venue.venueId],
  onUpdate: (venueId, status, payload) => updates.push([venueId, status]),
  signal: new AbortController().signal,
});
```

Assert:
  1. Larkspur is never passed to `search` and ends `declined`.
  2. The two approved searches start **concurrently** (fake search records start timestamps; both start before either resolves).
  3. A venue result whose `venueId` ≠ the asked venue → status `error`, reason `"Venue answered as a different venue."`, candidates dropped.
  4. Candidates are allow-listed to `{candidateId, venueDesk, foundDate, matchConfidence, challengePrompt}`; extra fields (e.g. `secretTokenGroups`, `internalDescription`) are stripped; strings over limits (id 32, desk 120, prompt 200) are rejected; at most 5 candidates per venue are kept.
  5. A rejected / throwing `search` → `error` for that venue only; others still complete (`Promise.allSettled`).
  6. Abort mid-flight → runner resolves `{ cancelled: true }` and emits no further updates.
  7. Return value: `{ cancelled, matches: [{venue, candidate}], checked, declined, errors, offerFlightRights }`, where `offerFlightRights` = no matches AND Larkspur was checked with `no_match` AND category ∈ {luggage, backpack} (moves the rule out of `BlancStore.shouldOfferFlightRights` — keep the store method delegating to a shared pure function so existing tests still pass).
- [x] **Step 2: Implement** the runner (pure, no DOM, no globals).
- [x] **Step 3: Replace the serial loop in `page.js`** with `runInvestigation`. `askConsent` renders the grouped card (`textContent` only, `role="region"`, heading focus, Allow/Cancel, Space toggles checkboxes, Enter = Allow). Pills update live from `onUpdate`.
- [x] **Step 4: Timing check:** _(2026-12-05: 103 ms from Allow to all 3 venues answered on localhost)_ Scenario 1 from chip click to match card must take **< 3 s** on localhost (log `performance.now()` deltas to console in dev only).
- [x] **Step 5:** `npm test`; commit `refactor(blanc): grouped per-origin consent and parallel validated blind search`.

---

### Task 4.4: Privacy X-Ray panel + private notes + 1-click scenarios (F3)

**Files:** Create `sites/blanc/js/privacy-xray.js`, `tests/blanc/privacy-xray.test.mjs`; modify `index.html`, `styles.css`, `page.js`, `js/blanc-store.js`.

**What the visitor sees** (right-side panel on desktop, bottom sheet on mobile, collapsed by default, opened automatically the first time PII is stripped):

1. **Stays in your browser 🔒** — field names currently held in the private vault (`fullName`, `email`, `phone`, `idNumber`, `secretDetails`) with a lock icon and *never* their values.
2. **Leaves your browser →** — the exact outbound text, `charCount/140`, and stripped PII types ("email removed", "phone removed").
3. **Who was contacted** — a running log: origin host, time, action (`search_lost_items` / `claim_lost_item`), bytes of the request, and `personal data sent: none`.
4. **Receipts** — claim codes with integrity status (wording per Task 6.3).

- [x] **Step 1: Failing tests** for `buildXrayModel(state, contactLog)`: returns only booleans for vault fields (assert no raw value from the scenario's `samplePrivateVault` appears anywhere in `JSON.stringify(model)`); outbound section mirrors `state.outboundPreview`; contact log entries are copied with a whitelist (`host`, `at`, `action`, `requestChars`) and capped at 50.
- [x] **Step 2: Private notes form** ("Optional — private notes only you see. Never sent to any venue."): name, email, phone, secret detail. Writes to `store.updatePrivateVault`. Show the user's own `secretDetails` back to them **only on the Blanc origin** next to a matched candidate's challenge ("Your note: green turtle keychain…") so they can answer the venue window — Blanc never types it into the venue window.
- [x] **Step 3: Scenario chips** call `store.loadScenario(id)` and then run the investigation (`DEMO_SCENARIOS` replaces `QUICK_PROMPTS`; keep the same three stories). The verification hint stays visible under the match card for judges.
- [x] **Step 4: Live "PII stripped" moment:** if the typed/spoken report contains an email/phone/ID, the X-Ray opens and the stripped badge pulses once (respect `prefers-reduced-motion`).
- [x] **Step 5: Extend the existing DOM-sink audit test** (`blanc-e2e.test.mjs`) so the new modules are scanned too (no `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`).
- [x] **Step 6:** `npm test`; commit `feat(blanc): Privacy X-Ray panel, private notes vault, and 1-click scenarios`.

---

### Task 4.5 (stretch, only if 4.1–4.4 are green by Wed 9 Dec): carry the private vault into BYOK mode as real `sly_data`

The runtime already supports private context: `engine.runTurn(userText, { slyData })`, and `kernel.js` exports `redactSlyData` / `filterSlyData` for trust boundaries.

- [x] **Step 1: Read first, code second.** Read `runtime/engine.js` (around `runTurn`, `_makeCtx`, and where `request.sly_data` is traced/redacted) and `runtime/ui.js` (how the chat panel calls `runTurn`). Write down in the PR description: (a) does sly_data ever enter the LLM prompt? (b) is it redacted on every partner call? Proceed **only if** (a) is "no" and (b) is "yes".
- [x] **Step 2:** In `site.js` (never in `runtime/`), wrap the booted instance: `const orig = engine.runTurn.bind(engine); engine.runTurn = (t, o = {}) => orig(t, { ...o, slyData: { ...(o.slyData || {}), blanc_claimant: store.exportForSlyData() } });` where `exportForSlyData()` is a new `privacy-guard` function returning a frozen copy.
- [ ] **Step 3:** _(needs a real BYOK key — Glenn; the mock router only runs on sites whose manifest declares `mock: true`. Node proofs below stand in until then.)_ Prove isolation: open DevTools → trace panel → a partner call shows `sly_data` keys with `<redacted>` values. Screenshot into `docs/CONFORMANCE.md`.
- [x] **Step 4:** _(not needed — (a) and (b) passed)_ If (a)/(b) fail, drop this task and state in CONFORMANCE.md that Blanc keeps PII in a page-local vault outside the runtime instead. Honest either way.

---

> **Findings (2026-12-05, read from `runtime/` before coding):**
> (a) **No** — `ctx.slyData` is read only by coded-tool sandbox calls (allow-filtered), peer calls, and the REST bearer token; `llm.js` / `model.js` never touch it.
> (b) **Yes, stricter than redaction** — `runner.js:473` forwards only keys in the front-man's `allow.to_downstream.sly_data`; `blanc_investigator` has no `allow` block, so peers receive `{}`; `engine.js:610` still runs `redactSlyData` on the trace.
> `ui.js` calls `engine.streamTurn()` (not `runTurn`) with its own `slyData`; `streamTurn` calls `this.runTurn`, so `js/sly-bridge.js` wraps `runTurn` on the instance and merges, keeping the runtime's keys.
> Evidence: `tests/blanc/sly-bridge.test.mjs` (runtime-pin test fails if a runtime update changes either line; real-network test runs the runtime's own `filterSlyData` / `redactSlyData`).

### Task 4.6: FlightRights Desk resilience (F9)

**Files:** Create `sites/blanc/js/peer-health.js`, `tests/blanc/peer-health.test.mjs`; modify `page.js`.

- [x] **Step 1: Failing tests** for `checkPeerHealth(networkUrl, { fetchImpl, timeoutMs = 4000 })` → `{ online: boolean, checkedAt, reason }`: 200 + JSON with `tools` array → online; non-200, invalid JSON, timeout (fake fetch never resolves + AbortController), network error → offline with a human reason. Cache result for 60 s per URL.
- [x] **Step 2:** Probe `${ECOSYSTEM_PEERS.flightRights.networkUrl}.network.json` (CORS `*` is published by the peer; verify with `check_partner.mjs` once). Escalation card shows **"Live peer online"** or an offline variant: plain-language explanation that airline baggage compensation is handled by the airline under its conditions of carriage and applicable conventions, **no amounts** (we never invent numbers), plus the link.
- [x] **Step 3:** `npm test`; commit `feat(blanc): live-peer health probe with honest offline fallback`.

---

### Task 4.7: Spoken readback (voice-first both ways)

**Files:** Create `sites/blanc/js/spoken-summary.js`, `tests/blanc/spoken-summary.test.mjs`; modify `page.js`, `index.html`.

- [x] **Step 1: Failing tests** for `buildSpokenSummary(runnerResult)`: one match → *"Good news. Windbell Grand Hotel may have your gray backpack. Tap Verify to answer their question in their own window."*; zero matches + flight rights → mentions FlightRights Desk; never includes candidate secrets, never includes vault fields, ≤ 220 characters.
- [x] **Step 2:** Speak with `speechSynthesis` only when the report came from the mic **and** the "Read results aloud" toggle is on (default on for voice input, persisted in `localStorage` in a `try/catch`). Cancel speech on new search / reset.
- [x] **Step 3:** `npm test`; commit `feat(blanc): optional spoken readback of results`.

---

### Task 4.8: Stage 4 gate + documentation truth-up (F10)

- [x] `npm run sync:all && npm run check:all` green (runtime parity, shared parity, 4 networks `--check`, all tests).
- [x] Add a status block at the top of the Stage 1, 2, 3 plan files: `> **Status (2026-12-xx):** Implemented and verified — N/N tests passing. Checkboxes were not ticked during execution.`
- [x] Update `docs/superpowers/specs/2026-12-03-blanc-design.md`: replace the unsourced "roughly 50%" sentence with sourced figures (Task 7.4 sources table), add the grouped-consent decision, persistent lockout, and the integrity-vs-signature wording.
- [~] Manual smoke test of all three scenarios in Chrome via `npm run dev`. *2026-12-05, built-in browser:* Scenario 1 → Windbell WG-204 match; Scenario 2 → no match, live FlightRights peer online; Scenario 3 → AF-101, AF-102, LA-301 candidates; no console errors. **Not covered:** the claim popup (the pane opens it in the same tab, so the opener is lost) and the 3-strike lockout. Glenn must test both in real Chrome. Also fixed: the scenario's demo hint ("answer: MKP") used to show on every match card; it now shows only on the scenario's target candidate (`hintFor` + `demoHintFor`, `tests/blanc/demo-hint.test.mjs`).

---

# STAGE 5 — Standalone Repo, Production Origins, Live on HTTPS

### Task 5.1: Make `blanc/` a standalone open-source repo (F5)

**Decision for Glenn before starting:** repo name (suggest `glennhkm/blanc`), public from day one (the challenge requires open source).

- [x] **Step 1: `scripts/paths.mjs`** — the only place that knows where upstream lives:

```js
import path from "node:path";
const ROOT = path.resolve(import.meta.dirname, "..");
const UPSTREAM = process.env.BLANC_UPSTREAM
  ? path.resolve(process.env.BLANC_UPSTREAM, "skills/agentify-website")
  : path.join(ROOT, "vendor/agentify-website");
export const PATHS = Object.freeze({
  root: ROOT,
  runtime: path.join(UPSTREAM, "runtime"),
  buildNetwork: path.join(UPSTREAM, "scripts/build_network.mjs"),
  serveSite: path.join(UPSTREAM, "scripts/serve_site.mjs"),
  checkPartner: path.join(UPSTREAM, "scripts/check_partner.mjs"),
});
```

  Refactor `sync-runtime.mjs`, `build-all.mjs`, `dev-all.mjs`, and any test that builds `../skills/...` paths to import `PATHS`.
- [x] **Step 2: `scripts/vendor-upstream.mjs --from <agentic-web checkout> [--check]`** copies `skills/agentify-website/runtime/**`, the three scripts, and upstream `LICENSE` (Apache-2.0) into `vendor/agentify-website/`; writes `UPSTREAM.json` with the upstream `git rev-parse HEAD`, ISO time, and SHA-256 of every vendored file. `--check` re-hashes and fails on any drift. Reuse `syncRuntime` / `checkRuntimeParity`. **Check before writing:** the vendored scripts may import sibling files — list their `import` statements and vendor whatever they need, nothing more.
- [x] **Step 3: Tests** (`tests/scripts/vendor-upstream.test.mjs`) against a temp fake upstream tree: copies, records hashes, detects a 1-byte flip, refuses `--from` pointing inside `blanc/`.
- [x] **Step 4: Licensing:** keep Blanc `LICENSE` (MIT). Add `vendor/agentify-website/NOTICE`: "Contains unmodified files from cognizant-ai-labs/agentic-web (Apache-2.0), commit <sha>." Mention it in README.
- [x] **Step 5:** *(2026-12-05: vendored commit d6d1591, 44 files; `check:all` 199/199 in a copy with no parent directory; `--from` overlap guard checks the skill folder, since the checkout normally contains `blanc/`.)* Run `node scripts/vendor-upstream.mjs --from ..` (from inside the fork), then `npm run check:all` **with no parent directory available**: copy `blanc/` to `/tmp/blanc-standalone` and run there. Must pass.
- [ ] **Step 6:** Glenn creates the GitHub repo and pushes (manual; agent only prints the commands): `gh repo create glennhkm/blanc --public --source . --remote origin`.

### Task 5.2: Origin profiles and a non-mutating production package (F4)

**Principle:** source files keep the **local** origins (so `npm run dev` always works). Production is produced into `dist/` by exact string replacement, then rebuilt and verified. Source is never edited by packaging.

- [x] **Step 1: `config/origins.json`**

```json
{
  "profiles": {
    "local": {
      "blanc": "http://localhost:8080",
      "alderfield": "http://127.0.0.1:8081",
      "larkspur": "http://[::1]:8082",
      "windbell": "http://127.0.0.1:8083"
    },
    "production": {
      "blanc": "https://blanc-travel.pages.dev",
      "alderfield": "https://alderfield-airport.pages.dev",
      "larkspur": "https://larkspur-air.pages.dev",
      "windbell": "https://windbell-grand.pages.dev"
    }
  },
  "sites": {
    "blanc": { "dir": "sites/blanc", "hocon": "blanc_investigator.hocon", "pagesProject": "blanc-travel" },
    "alderfield": { "dir": "sites/alderfield-airport", "hocon": "alderfield_vault.hocon", "pagesProject": "alderfield-airport" },
    "larkspur": { "dir": "sites/larkspur-air", "hocon": "larkspur_vault.hocon", "pagesProject": "larkspur-air" },
    "windbell": { "dir": "sites/windbell-grand", "hocon": "windbell_vault.hocon", "pagesProject": "windbell-grand" }
  }
}
```

  Production hostnames are placeholders until Task 5.3 Step 1 reserves the real Pages projects.
- [x] **Step 2: Failing tests** (`tests/scripts/package-dist.test.mjs`) using a temp profile `https://a.example` … `https://d.example`:
  1. `dist/<site>/` exists for all 4 sites; `runtime/` byte-identical to source runtime (parity check).
  2. **No local origin string** (`localhost`, `127.0.0.1`, `[::1]`) remains in any text file under `dist/`.
  3. Each venue's `venue-config.js` `allowedClaimOrigins` equals exactly `[profile.blanc]`.
  4. Blanc manifest `allowed_peers`, HOCON `tools`, `link_labels`, and compiled `.network.json` all use profile origins; FlightRights origin unchanged.
  5. `build_network.mjs <dist hocon> --manifest <dist manifest> --check` passes for all 4.
  6. Source tree unchanged (hash the `sites/` tree before/after).
  7. Refuses a production profile containing any `http:` origin or a duplicate origin.
- [x] **Step 3: Implement `scripts/package-dist.mjs --profile <name> [--out dist]`:** clean `out`; copy each site dir; for text files (`.js .mjs .json .hocon .html .css .md`, and `_headers`) outside `runtime/`, replace every local origin with its profile origin (longest string first, exact matches only); run `build_network.mjs` (build, then `--check`) on each dist site; run the assertions from Step 2 as post-conditions; print a summary table.
- [x] **Step 4:** Add `dist/` to `.gitignore`; scripts `"package:prod": "node scripts/package-dist.mjs --profile production"`.

  *Done 2026-12-05 — notes:* (a) Check 2 cannot be "no `localhost` string anywhere". The official `runtime/` ships loopback URLs (Ollama, dev servers) and must stay byte-identical, and `peer-health.js` / `page.js` hold bare loopback hostnames for local-dev checks. So the rule is: no local-profile origin and no `http(s)://localhost|127.0.0.1|[::1]` URL in any text file outside `runtime/`; `runtime/` is covered by the parity check instead. (b) `--profile local` is refused (the source tree *is* local). (c) `--out` may not be the repo, an ancestor of it, or inside `sites/ shared/ vendor/ scripts/ tests/ config/ docs/`. (d) The first production package rewrote 10 files (Blanc 4, each venue 2), and all 4 networks pass `--check`.

### Task 5.3: Deploy to Cloudflare Pages (4 projects = 4 origins)

Why Cloudflare Pages: native `_headers` support (CORS on public agent files, CSP on `sandbox-worker.js`), free HTTPS, and each `*.pages.dev` subdomain is its own origin. `pages.dev` is on the Public Suffix List, so cookies (including the loopback BYOK cookie logic) never cross between our sites.

- [x] **Step 1 (Glenn, manual):** `npx wrangler login`, then create the four projects (`npx wrangler pages project create <name> --production-branch main`). If a name is taken, pick another and **update `config/origins.json` before packaging**.
- [x] **Step 2: `scripts/deploy.mjs [--profile production] [--run]`** — default prints the 4 `npx wrangler pages deploy dist/<site> --project-name <pagesProject> --branch main` commands; `--run` executes them sequentially and stops at the first failure. `wrangler` is never added to `package.json`.
- [x] **Step 3:** `npm run package:prod && node scripts/deploy.mjs --run`.
- [x] **Step 4:** Verify headers on the live sites with `curl -sI` for `agent-manifest.json`, `*.network.json`, `links.json`, `.well-known/nsdeploy.json`, `runtime/sandbox-worker.js`, and `bridge/action-bridge.html` (must **not** send `X-Frame-Options: DENY` or a `frame-ancestors` that blocks Blanc).

  *2026-12-05 — live:* `https://blanc-travel.pages.dev`, `https://alderfield-airport.pages.dev`, `https://larkspur-air.pages.dev`, `https://windbell-grand.pages.dev`. All subdomains match `config/origins.json`; no suffixes.
  - `package-dist` writes `dist/PROFILE.json`, and `deploy.mjs` refuses a dist built for another profile or for stale origins (`tests/scripts/deploy.test.mjs`).
  - wrangler 4.171 delegates `pages project create` to "Pages on Workers", and that failed with "Could not detect a directory containing static files". The projects were created once with `--force` (classic Pages), as wrangler itself instructs. `pages deploy` needs no `--force` after that.
  - Headers verified with `curl -sI` on all 4 sites: `Access-Control-Allow-Origin: *` on the public agent files, the CSP on `runtime/sandbox-worker.js`, and no `X-Frame-Options` or `frame-ancestors` anywhere.
  - Pages "pretty URLs" answer `/bridge/action-bridge.html` with **308 → `/bridge/action-bridge`** (same origin). Official `check_partner.mjs` from the Blanc origin returns OK for all 3 venues, with the warning "The runtime follows it".
  - Live smoke test: Scenario 1 on blanc-travel → consent → blind search to the 3 HTTPS origins → WG-204 match.
  - **Not yet verified live:** the claim popup and the lockout (need real Chrome; Task 5.4).

### Task 5.4: Live verification script

- [x] `scripts/check-live.mjs --profile production` runs vendored `check_partner.mjs` against each venue **as seen from the Blanc origin** and against Blanc itself; exits 1 on any `ERROR:`. Add `"check:live"` npm script.
  *2026-12-05:* Also automates the Task 5.3 Step 4 header checks: CORS on the 4 public agent files, the strict CSP on `sandbox-worker.js`, and no `X-Frame-Options` or blocking `frame-ancestors` on the bridge. Tests: `tests/scripts/check-live.test.mjs`. First live run: 4/4 `check_partner` OK, headers OK on 24 files, exit 0. Each site prints the same warning: the `.html` → pretty-URL 308 on the bridge, which the runtime follows.
- [ ] Manual end-to-end on the production URLs in Chrome desktop + Android Chrome + iOS Safari: all 3 scenarios, zero-key **and** BYOK (with an Otari key).

### Task 5.5: Inference funding decision (Glenn decides)

> **Status (2026-12-07):** Decided by Glenn: neither (a) nor (b) — a publisher-funded demo route on Blanc's own Pages worker (OpenRouter key as a Pages secret, model pinned to Claude Haiku 5.5, origin check, rate limits, spending limit on the key). Recorded in README "Who pays for the AI"; pinned by `tests/readme.test.mjs`.

- [x] Read `docs/providers/otari.md` (upstream) on publisher-funded routing. Options: **(a)** keep zero-key + BYOK only (safest, no cost, no leaked key); **(b)** add publisher-funded Otari credits for judges if the router supports an origin-restricted key. Choose (a) unless (b) is verifiably safe. Record the decision in README.

---

# STAGE 6 — Prove It: Conformance, Threat Model, Honest Wording, QA

### Task 6.1: Conformance evidence pack (`docs/CONFORMANCE.md` + `tests/conformance/`)

> **Status (2026-12-07):** Steps 1–3 done; Step 4 waits for upstream. Re-vendored upstream `e648b7e` (runtime bug fixes in `llm.js`, `model.js`, `ui.js`; no spec change; no official validator yet), browser smoke test passed. `docs/CONFORMANCE.md` + `tests/conformance/mvp-interop.test.mjs` (10 tests, runtime's own code).
> **Ruling:** the matrix below was wrong on two rows. Venues are reached by the cross-site action bridge (an extension), not as peer networks, and no published network had two agents. Added the internal agent `baggage_rights` (front → `baggage_rights` → FlightRights Desk) so §6.1/§6.3 hold; denied origin is proven with the runtime's `allowed_peers` gate rather than the bridge. Cost if wrong: one extra model call per rights question.

- [x] **Step 1:** Re-read `docs/worldwide_agentic_web_mvp_spec.md` §6 (interoperability checks) and §3.3 (minimum public files) from the **latest upstream** (`git fetch upstream` in the fork; re-vendor if the runtime changed).
- [x] **Step 2:** Build a matrix: *Spec requirement → How Blanc meets it → Evidence (test name / screenshot / live URL) → How a judge reproduces it in < 1 minute.* Rows at minimum:

| §6 check | Blanc evidence |
|---|---|
| Two-agent network | `blanc_investigator` → `alderfield_vault` / `larkspur_vault` / `windbell_vault` (remote front-men) |
| Default router + BYOK | `llm_router` Otari base + `byok_router`; settings drawer screenshot |
| Internal agent + grounded capability | `website_get_investigation_state`, `website_verify_receipt_hash` called and quoted verbatim |
| Peer loaded from a second origin | each venue origin + FlightRights Desk (another team's live site) |
| Key isolation | separate `pages.dev` hosts; key only sent to router (network tab screenshot) |
| `sly_data` isolation | Task 4.5 trace screenshot, or the page-local vault statement |
| Visible error: invalid network | test feeding a broken `.network.json` fixture to the runtime validator → visible error text |
| Visible error: cycle | fixture network whose tools reference each other → runtime refuses with a visible message |
| Visible error: over-budget | fixture exceeding the call budget → visible message |
| Visible error: denied origin | `claim_lost_item` invoked from a non-allowed origin → refusal (bridge `callerOrigins` exact match) |

- [x] **Step 3:** Write `tests/conformance/*.test.mjs` for every row that can run in Node (validator fixtures, origin denial via the bridge registry, budget). Use the **runtime's own** validators — never re-implement the spec.
- [ ] **Step 4:** If upstream has published the promised **official validation script** by then (README: "will be in this repo before the challenge deadline"), vendor it and add `npm run check:official`; its output goes verbatim into CONFORMANCE.md. Re-check upstream on 24 Dec, 2 Jan, and 8 Jan.

### Task 6.2: Threat model (`docs/THREAT-MODEL.md`)

> **Status (2026-12-07):** Done in `docs/THREAT-MODEL.md`, plus AI-specific threats (the AI leaking details to a peer, abuse of the funded AI, the visitor's own key).

Cover, each with *threat → mitigation → residual risk*:
- [x] Impostor guessing (3-attempt persistent lockout; residual: clearing site data; real deployments keep the counter server-side).
- [x] Vault enumeration via repeated blind searches (only challenge prompts leak; prompts are written to not reveal the answer; residual: category×color probing reveals that *something* exists — add a staff guideline that prompts must never contain the answer, plus an optional per-session search budget).
- [x] Prompt injection from venue/peer replies (grounding rules: results are data; consent card shows exact outbound text; runtime treats peer text as untrusted).
- [x] Malicious or spoofed venue (exact `callerOrigins`, `postMessage` origin + source checks, receipt `venueId`/`candidateId` must match the request — already tested).
- [x] PII leakage (sanitizer + 140-char cap + venue-window-only contact entry; residual: regex sanitizers are best-effort — say so).
- [x] Receipt forgery (see 6.3: integrity, not authenticity).

### Task 6.3: Integrity, not signatures — fix the wording everywhere (F2)

> **Status (2026-12-07):** Done. `signatureValid` → `integrityValid`; `tests/blanc/wording.test.mjs` audits `sites/`, `shared/` and README; receipt card and README carry the explanation. `check:all` 318/318.

- [x] Replace "signature" / "signed" / "signatureValid" in **user-facing text and docs** with "integrity digest" / "integrity verified". Keep internal field names only if renaming would churn tests heavily; otherwise rename `signatureValid` → `integrityValid` with a test update in the same task.
- [x] Tamper demo label: "Change 1 byte → integrity check fails". Add one sentence in the receipt card and README: *"A SHA-256 digest proves the receipt was not altered after issue. It does not prove who issued it; on a static site a venue cannot hold a secret signing key. A production venue would sign receipts server-side (e.g. ECDSA P-256) and publish its public key."*
- [x] `grep -rniE "signature|signed" sites shared docs README.md` must return only that explanatory sentence (and runtime files, which are not ours).

### Task 6.4: Cross-browser, accessibility, and resilience QA (`docs/QA-CHECKLIST.md`)

> **Status (2026-12-07):** `docs/QA-CHECKLIST.md` written; each line marked auto / agent / Glenn. Two drills passed (demo AI down, FlightRights question not approved). Device, popup and screen-reader runs are Glenn's.

- [ ] Browsers: Chrome, Edge (voice ✓), Safari macOS + iOS (voice ✓, check popup handling), Firefox (no SpeechRecognition → typed fallback must be obvious), Android Chrome.
- [ ] Keyboard-only run of all 3 scenarios; screen reader (VoiceOver or NVDA) announces consent, results, and receipt; focus returns sensibly after the popup closes.
- [ ] Lighthouse on the production Blanc page: Accessibility ≥ 95, Best Practices ≥ 95; no console errors on load.
- [ ] Failure drills: one venue site offline; popup blocked; popup closed mid-claim; FlightRights offline; Otari key invalid. Each must show a clear, human message (screenshot each into the checklist).

### Task 6.5: Optional hardening (only if time remains)

> **Status (2026-12-07):** Not started. CSP needs a full browser pass on every flow (AI, venue iframes, claim popup, FlightRights), so it waits for the QA run. **Ruling:** skip the A2A Agent Card — spec §3.3 says a site MAY publish it and the nsDeploy loader does not consume it; cost if wrong: one optional discovery file.

- [ ] Page CSP via `_headers` for `index.html` (`default-src 'self'`; `connect-src 'self'` + router + peer origins; `frame-src` venue origins; `script-src 'self'`). **Must be verified in the browser on all flows** — revert if the runtime breaks.
- [ ] A2A Agent Card (`.well-known/agent-card.json`) per spec §3.3, if the spec text recommends it for discovery.

### Task 6.6: Stage 6 gate

> **Status (2026-12-07):** `check:all` 335/335 and `check:live` OK. No official script upstream yet. CONFORMANCE.md has no empty evidence cells. Lighthouse: Blanc 100/100/100 (a11y/BP/perf); Windbell a11y 95 with contrast fixes since. FlightRights answer through `baggage_rights` verified in the browser. Open: re-run `check:live` and Lighthouse after deploy; CSP (6.5); Glenn's device runs.

- [ ] `npm run check:all`, `npm run check:live`, and the official script (if available) all green; CONFORMANCE.md has no empty evidence cells.

---

# STAGE 7 — Ecosystem & Submission

### Task 7.1: Get listed (`docs/agentic_websites.md` PR)

- [ ] Fork-sync upstream, then add **one row** (venues are fictional demos; mention them in the description instead of listing them separately):

```
|https://blanc-travel.pages.dev/|Blanc|Voice-first travel lost & found: one report checks the private vaults of an airport, an airline and a hotel on three other origins after a single per-origin consent card. Venues answer a blind search (never their catalog); ownership is proven inside the venue's own window with a 3-strike lockout, and only a non-personal claim code with a SHA-256 integrity digest returns. Works with zero AI key; optional BYOK investigator also consults FlightRights Desk. Callable by peers: open 2-action Blanc Vault Protocol.|Glenn|[Link](https://blanc-travel.pages.dev/blanc_investigator.network.json)|
```

- [ ] Open the PR with a short body (what it does, live URL, repo URL, that venue sites are fictional demos). Glenn submits it from his GitHub account.

### Task 7.2: NANDA Index + community

- [ ] Glenn registers the Blanc agent on https://nandaindex.org/ (manual; follow their current form). Save the registry URL in README.
- [ ] Optional ecosystem story: message FlightRights Desk's author (Mevlana Yalcin) on the challenge Discord, offering the open `get_protocol_directory` bridge action so FlightRights can point travelers with *unfound* bags to Blanc. A two-way link between independent teams is strong "open web" evidence — only claim it in the video if it actually exists.

### Task 7.3: Demo video < 2:00 (`docs/DEMO-SCRIPT.md`)

Record on the **production URLs**, 1080p, human English voice-over, captions burned in. Target 1:50.

| Time | Shot | Voice-over (draft) |
|---|---|---|
| 0:00–0:12 | Busy terminal stock-free title card → stat on screen | "Travelers lose hundreds of thousands of items a year, and most are never reunited — not because nobody found them, but because the owner asked the wrong place." |
| 0:12–0:30 | Blanc home, tap mic: *"I lost my grey canvas backpack yesterday, either on the plane or at my hotel."* | "With Blanc you say it once." |
| 0:30–0:45 | Grouped consent card: three origins, exact 140-char text, X-Ray shows nothing personal leaves | "Every venue is a different website. You approve exactly what leaves your browser — no names, no contacts." |
| 0:45–1:00 | Pills turn: airport no match, airline no match, hotel match WG-204 + its question | "Each venue searches its own private vault and only says *maybe — prove it*." |
| 1:00–1:20 | Popup on Windbell's origin, answer "green turtle", receipt; back in Blanc integrity ✓; 1-byte tamper ✗ | "Proof happens on the hotel's own site, checked by code, not by AI. Only a claim code comes back." |
| 1:20–1:32 | Scenario 3 fast-cut: wrong ×3 → locked, even after reopening | "Impostors get three tries. Then the vault locks." |
| 1:32–1:45 | "For Venues" dialog: 2 actions snippet; FlightRights Desk peer for unfound bags | "Any airport, airline or hotel can join with two actions. And it plugs into agents other teams built." |
| 1:45–1:55 | Logo + live URL + repo | "Blanc. One report. Every stop checks. Nothing personal leaks." |

- [ ] Upload to YouTube (public or unlisted per Devpost rules), verify length < 2:00 on the uploaded file.

### Task 7.4: Devpost write-up (`docs/DEVPOST.md`)

- [ ] Sections: Inspiration · What it does · How we built it · Challenges · Accomplishments · What we learned · What's next · Built with.
- [ ] **Every statistic must have a source link.** Re-verify each before use (they were gathered in early Dec 2026; a figure that cannot be re-found gets dropped):

| Claim | Source to re-check |
|---|---|
| TSA: ~90,000–100,000 items left at checkpoints per month (the 552,000 figure was dropped: no primary source found on 2026-12-05) | [TSA FAQ](https://www.tsa.gov/travel/frequently-asked-questions/how-many-lost-and-found-items-are-found-tsa-annually) |
| Return rates ~25% (Boise), ~28% (Phoenix Sky Harbor) | [KIVI TV](https://www.kivitv.com/boise-airport/rushing-through-boi-heres-what-happens-to-the-items-you-leave-behind), [Phoenix New Times](https://www.phoenixnewtimes.com/news/lost-your-teeth-at-phoenix-sky-harbor-airport-theres-an-office-for-that-16825225) |
| East Midlands: almost 4,000 items handed in (2023), only ~1,000 reported lost | [EMA media centre](https://mediacentre.eastmidlandsairport.com/the-weird-things-left-behind-at-east-midlands-airport/) |
| Denver returned items to ~90% of the 11,000 people who filed claims (per claimant, not per item) | [CBS Colorado](https://www.cbsnews.com/colorado/news/dia-releases-lost-items-statistics/) |

- [ ] Map the write-up explicitly to the 4 judging criteria (25% each): **Technological Implementation** (multi-origin bridge, popup protocol, persistent lockout, tests, conformance pack), **Design** (voice-first, one consent card, X-Ray), **Potential Impact** (venues join with 2 actions; travelers need no app/account; no central database of lost items), **Quality of the Idea** (blind vaults + owner-side proof; empty niche in the 65-site list). There is no separate business-model criterion; adoption cost and the open protocol go under Potential Impact.

### Task 7.5: Submission checklist (dry run Thu 8 Jan, submit Sat 9 Jan)

- [ ] Public repo with MIT license, vendored NOTICE, README (live URLs, 60-second judge quickstart, run-locally, scenario answers, architecture diagram, privacy guarantees, limitations).
- [ ] Live URLs healthy (`npm run check:live`), FlightRights probe green or fallback verified.
- [ ] Video < 2:00 linked; Devpost text final; screenshots (home, consent, X-Ray, venue window, receipt, staff console).
- [ ] Listing PR opened; NANDA registration done.
- [ ] Final `npm run check:all` on a fresh clone; tag `v1.0.0` (Glenn pushes).
- [ ] Submit on Devpost **by Sat 9 Jan 23:00 WIB**. After submission: no feature changes; only fixes for outages.

---

## Definition of Done (whole plan)

- [ ] F1–F10 closed, each with a test or documented evidence.
- [ ] `npm run check:all` green on a fresh standalone clone (no parent repo).
- [ ] Four HTTPS origins live; `check:live` green; all 3 scenarios pass in zero-key and BYOK.
- [ ] `docs/CONFORMANCE.md`, `THREAT-MODEL.md`, `QA-CHECKLIST.md`, `DEMO-SCRIPT.md`, `DEVPOST.md` complete.
- [ ] Listing PR + NANDA + video + Devpost submitted before the internal freeze.
