# AI-first Blanc Hub Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the visible Quick/AI switch. The AI (demo: Claude Haiku 5.5 through Blanc's proxy, or the visitor's own provider) leads the conversation in the existing Blanc canvas. Search, consent, claims and receipts stay deterministic code, and the deterministic parser stays as an invisible fallback.

**Architecture:**
- **Turns:** `page.js` keeps owning every pixel. `site.js` gives it an AI runner, which wraps the official runtime's `engine.streamTurn`, plus a canvas-styled peer-consent handler.
- **Search:** a new page-local action, `search_venues`, lets the model start the canvas's own `investigate()` pipeline and get a non-personal summary back.
- **Pure logic, unit-tested:** reducing the turn stream, plain-text conversion, the fallback decision, back-off, peer-request checks and the search summary live in small modules under `sites/blanc/js/`.

**Tech Stack:**
- Vanilla ES modules; Node 22 `node:test`; zero npm dependencies.
- The official Open Agentic Web runtime (`sites/blanc/runtime/`, never edited).

**Spec:** `docs/superpowers/specs/2026-12-07-ai-first-hub-design.md` (approved by Glenn 2026-12-07)

## Global Constraints

- Never edit `sites/*/runtime/`, `sites/*/protocol/`, `sites/*/kit/`, `vendor/`, `*.network.json` or `.well-known/*` by hand. Edit `.hocon` or `agent-manifest.json`, then run `npm run build:networks`.
- DOM writes use `textContent` only. Never use `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval` or `new Function` (`tests/` audits this).
- Outbound text to any venue or partner is at most 140 characters (`MAX_CONSENT_CHARS`) and holds no PII. Venue search text is built only by `sanitizeOutboundQuery` from structured args.
- Code decides, the model explains. The model never decides a match, an ownership check or a receipt's validity.
- The claim popup opens synchronously inside the match card's click handler.
- Zero npm dependencies. Node ≥ 22.
- UI copy, code and docs are in English. Say "integrity" or "digest", never "signature".
- `auto_commit: false`: do not run `git commit`. At each "Checkpoint" step, print the suggested message instead.
- Gate before claiming any task done: `npm run check:all` exits 0.

## Review Focus

1. **The visitor taps an example chip or sends a message while a turn streams.** Expected: the chip or message is ignored with the composer disabled, and the AI isn't called twice. Covered in Task 5 by the `createTurnGate` tests.
2. **The demo proxy answers 429 or 503 in plain text mid-session.** Expected: exactly one tertiary "AI is busy" line, then the deterministic path, with no stack trace in the bubble. Covered by the `decideFallback` and `consumeTurnStream` tests in Task 1.
3. **The model streams Markdown (`**bold**`, `- list`, a `| table |`, a code fence).** Expected: readable plain text in the bubble, with no stray asterisks or pipes. Covered by the `toPlainText` tests in Task 1.
4. **The model calls `website_search_venues` with an unknown venue id or a PII-laden keyword.** Expected: the unknown id is ignored, and the PII is stripped and shown in X-Ray exactly as for typed reports. Covered by the `normalizeSearchArgs` tests in Task 3.
5. **The visitor never answers the consent card.** Expected: after 60 s the action returns `waiting_for_consent`, and when the visitor finally answers, the result appears and is recorded for the next turn. Covered by the `withConsentTimeout` tests in Task 3 and the manual check in Task 7.

---

### Task 1: Turn-stream helpers (`js/ai-turn.js`)

**Files:**
- Create: `sites/blanc/js/ai-turn.js`
- Test: `tests/blanc/ai-turn.test.mjs`

**Interfaces:**
- Produces:
  - `toPlainText(markdown: string): string`
  - `consumeTurnStream(stream: AsyncIterable<Event>, { onDelta(text), onToolStarted(name) }): Promise<{ ok: boolean, text: string, searchStarted: boolean, error: string }>`. `text` is `result.text` from `turn.completed` (after `toPlainText`), or the joined deltas when that is missing.
  - `decideFallback({ searchStarted: boolean, parsed: { category: string, color: string } }): "none" | "quick-search" | "ask-again"`
  - `class AiBackoff { constructor(limit = 3); fail(): void; succeed(): void; get open(): boolean }`. `open` is false once `limit` failures have happened in a row.
  - `SEARCH_TOOL = "website_search_venues"`

- [ ] **Step 1: Write the failing tests** in `tests/blanc/ai-turn.test.mjs`:
  - `toPlainText strips markdown but keeps words`:
    - `"**Good news**: the _gray_ backpack"` → `"Good news: the gray backpack"`;
    - `"- one\n- two"` → `"one\ntwo"`;
    - a 2-row pipe table → rows as `"a — b"` lines;
    - a fenced block → its inner text;
    - `"[Visit](https://x.test)"` → `"Visit (https://x.test)"`;
    - three or more newlines collapse to two.
  - `consumeTurnStream streams only user-visible deltas`:
    - fake async iterable with `agent.output.delta` events, `visibility` `"user"` ("Hel", "lo") and `"developer"` ("x"), then `turn.completed` with `result.text: "Hello **there**"`;
    - `onDelta` receives `"Hel"` and `"lo"` only;
    - the result is `{ ok: true, text: "Hello there", searchStarted: false, error: "" }`.
  - `consumeTurnStream marks the search tool`: a `tool.started` with `tool.name: "website_search_venues"` → `searchStarted: true` and `onToolStarted` gets the name.
  - `consumeTurnStream reports failure without throwing`:
    - an iterable that yields `turn.failed` (`error: "LLM HTTP 429"`) and then throws → `{ ok: false, error: "LLM HTTP 429" }`;
    - an iterable that throws immediately → `ok: false` and a non-empty `error`.
  - `decideFallback`:
    - `{ searchStarted: true }` → `"none"`;
    - `{ searchStarted: false, parsed: { category: "backpack", color: "gray" } }` → `"quick-search"`;
    - `{ searchStarted: false, parsed: { category: "other", color: "" } }` → `"ask-again"`;
    - category known but no color → `"quick-search"`, because the quick path asks for the color itself.
  - `AiBackoff closes after 3 failures in a row and resets on success`.

- [ ] **Step 2: Run** `node --test tests/blanc/ai-turn.test.mjs`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement `sites/blanc/js/ai-turn.js`** with the exports above.
  - `toPlainText` is a line-based pass with regular expressions; no HTML parsing.
  - `consumeTurnStream` wraps the `for await` in try/catch and keeps the last `turn.failed` error.

- [ ] **Step 4: Run** `node --test tests/blanc/ai-turn.test.mjs`. Expected: PASS.

- [ ] **Step 5: Checkpoint.** Suggested commit message: `feat(blanc): AI turn stream helpers with plain-text and fallback decisions`

### Task 2: Peer-request guard (`js/peer-consent.js`)

**Files:**
- Create: `sites/blanc/js/peer-consent.js`
- Test: `tests/blanc/peer-consent.test.mjs`

**Interfaces:**
- Consumes: `sanitizeOutboundQuery`, `MAX_CONSENT_CHARS` from `../protocol/privacy-guard.js`.
- Produces:
  - `checkPeerRequest(text: string): { ok: true } | { ok: false, why: "too-long" | "personal-details" | "empty" }`
  - `PEER_DECLINE = "decline"`, `PEER_ALLOW = "allow"`.

- [ ] **Step 1: Write the failing tests:**
  - a 140-character request → `ok: true`;
  - a 141-character request → `why: "too-long"`;
  - `"Bag lost on LK 214, email jane@example.com"` → `why: "personal-details"`;
  - `""` or whitespace → `why: "empty"`;
  - `PEER_DECLINE === "decline"`, which is the runtime's only refusal value (see `runtime/engine.js` `requestConsent`).
- [ ] **Step 2: Run** `node --test tests/blanc/peer-consent.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Personal details = `sanitizeOutboundQuery({ keywords: text }).strippedTypes.length > 0`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Checkpoint.** Suggested commit message: `feat(blanc): code-enforced 140-char, PII-free guard for partner requests`

### Task 3: `search_venues` action and its summary (`js/ai-search.js`, `site-actions.js`)

**Files:**
- Create: `sites/blanc/js/ai-search.js`
- Modify: `sites/blanc/site-actions.js` (add the action; change the `get_investigation_state` description)
- Test: `tests/blanc/ai-search.test.mjs`; update `tests/blanc/blanc-actions.test.mjs` (five tools now)

**Interfaces:**
- Consumes: `VENUES` from `js/blanc-config.js` (ids `alderfield_airport`, `larkspur_air`, `windbell_grand`).
- Produces:
  - `normalizeSearchArgs(args): { ok: true, report: { category, color, date, keywords }, venueIds: string[] } | { ok: false, reason: string, field: string }`. Unknown venue ids are dropped. An empty or missing list means all three. Category must be in `ITEM_CATEGORIES`.
  - `buildSearchSummary(result, venues): { status: "done" | "cancelled" | "nothing_sent", venues: Array<{ name, status, matches?: Array<{ candidateId, summary }> }>, offerFlightRights: boolean }`.
    - `result` has the shape `runInvestigation` returns (`checked`, `matches`, `declined`, `cancelled`, `offerFlightRights`).
    - `summary` holds only public item fields: category, color, date, description. It never holds `challengePrompt`, a challenge answer, a desk or claimant data.
  - `withConsentTimeout(promise, ms = 60000, { setTimer = setTimeout } = {}): Promise<value | { status: "waiting_for_consent" }>`.
  - `SEARCH_VENUES_SCHEMA`:
    - `category` (enum `ITEM_CATEGORIES`) and `color` (2–32 characters), both required;
    - `date` (`format: date`) and `keywords` (≤ 80 characters), optional;
    - `venueIds`: array, `items` enum of the three ids, `maxItems: 3`, optional;
    - `additionalProperties: false`. No `pattern`.
  - In `site-actions.js`:
    - `registerBlancSiteActions(actions, page)` registers `search_venues`, with `effect: "write"`.
    - Its `execute` is `(args) => page.runAiSearch(args)`, registered only when `typeof page.runAiSearch === "function"`.
    - Description: "Search the venues on the visitor's route for a lost item. Call it as soon as you know the item's category and color. The browser shows the visitor a consent card first; only non-personal details are sent. Returns each venue's status and any matched candidate."

- [ ] **Step 1: Write the failing tests** in `tests/blanc/ai-search.test.mjs`:
  - `normalizeSearchArgs`:
    - drops `"evil_venue"`;
    - defaults to all three ids;
    - rejects category `"spaceship"` with `field: "category"`;
    - keeps keywords as given (stripping happens later in `sanitizeOutboundQuery`).
  - `buildSearchSummary`:
    - a matched result whose candidate has `challengePrompt: "Name the keychain"` gives a summary with no `challengePrompt` key anywhere (`JSON.stringify` does not contain `"keychain"`);
    - `cancelled: true` → `status: "cancelled"`;
    - no checked venues → `"nothing_sent"`.
  - `withConsentTimeout`:
    - with a fake timer that fires at once and a never-settling promise → `{ status: "waiting_for_consent" }`;
    - a resolved promise wins.
- [ ] **Step 2: Update `tests/blanc/blanc-actions.test.mjs`:**
  - The catalog is `["get_investigation_state", "set_report_draft", "verify_receipt_hash", "get_protocol_directory", "search_venues"]` when the adapter has `runAiSearch`.
  - `search_venues.effect === "write"`.
  - A store-only adapter still registers four tools.
- [ ] **Step 3: Run** `node --test tests/blanc/ai-search.test.mjs tests/blanc/blanc-actions.test.mjs`. Expected: FAIL.
- [ ] **Step 4: Implement `js/ai-search.js` and the `site-actions.js` changes.** The `get_investigation_state` description becomes: "Read the current report, venue links and statuses, and verified receipts. Call it when you need a venue link or the current report."
- [ ] **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Checkpoint.** Suggested commit message: `feat(blanc): search_venues action runs the deterministic canvas search for the AI`

### Task 4: Network and manifest (`blanc_investigator.hocon`, `agent-manifest.json`)

**Files:**
- Modify: `sites/blanc/blanc_investigator.hocon`
  - front agent `tools`: keep only `"https://flightrights-desk.bedir-ai.workers.dev/flightrights_desk"`;
  - rewrite the "How to work" block.
- Modify: `sites/blanc/agent-manifest.json`: `actions.agentTools` becomes `["search_venues", "get_investigation_state", "verify_receipt_hash", "get_protocol_directory"]`.
- Generated: `npm run build:networks` regenerates `blanc_investigator.network.json` and `.well-known/*`.
- Test: `npm run check:networks`.

**"How to work" content (exact rules):**
- When the category and color of the lost item are known, call `website_search_venues` at once, without asking first. Pass `venueIds` for places the visitor named.
- If they are unknown, ask one short question.
- After the tool returns, report only what it returned:
  - for each venue: found, not found or skipped;
  - for a match: its candidateId and that the visitor proves ownership with the button on the card. Never start a claim in chat.
- If the tool returns `waiting_for_consent`, say the visitor can choose the places on the card.
- If an airline bag was not found and the visitor asks about compensation or rights, ask `flightrights_desk` in ≤ 140 characters with no personal details.
- Reply in the visitor's language, in two or three short sentences, with no tables.

Keep `{grounding_rules}`, `{partner_rules}` and `{cruse_rules}`. Keep `link_labels` and `allowed_peers` (the venue bridges and links use them).

- [ ] **Step 1: Edit both files** as above.
- [ ] **Step 2: Run** `npm run build:networks`, then `npm run check:networks`. Expected: both exit 0 and print "OK: these files are up to date". The "Before hosting" loopback notes are expected locally.
- [ ] **Step 3: Run** `npm test`. Expected: PASS. If `blanc-e2e.test.mjs` asserts the four venue partners on the hub network, update that expectation to the single FlightRights tool. Venue partner checks against the venue sites stay.
- [ ] **Step 4: Checkpoint.** Suggested commit message: `feat(blanc): hub agent searches venues via search_venues; FlightRights stays a peer agent`

### Task 5: Canvas turn loop in `page.js`

**Files:**
- Modify: `sites/blanc/page.js`
- Create: `sites/blanc/js/turn-gate.js`
- Test: `tests/blanc/turn-gate.test.mjs`

**Interfaces:**
- Consumes:
  - Task 1: `consumeTurnStream`, `decideFallback`, `AiBackoff`, `SEARCH_TOOL`;
  - Task 3: `normalizeSearchArgs`, `buildSearchSummary`, `withConsentTimeout`;
  - `parseVoiceReport` from `js/voice-parser.js`.
- Produces (on the `page` object):
  - `setAiRunner(runner: ((text: string) => AsyncIterable<Event>) | null)`
  - `setAiReady(ready: boolean, hint: "" | "connect" = "")`, which replaces `setByokAvailable`
  - `runAiSearch(args): Promise<summary | { ok: false, reason, field }>`
  - `askPeerConsent(info): Promise<"allow" | "decline">`
  - `onLateSearchResult(cb: (summary) => void)`
- `js/turn-gate.js` exports `createTurnGate(): { tryStart(): boolean, end(): void, get busy(): boolean }`.

**Behavior:**
- **`handleUserMessage(text, { fromVoice })`:**
  - If `!gate.tryStart()`, return.
  - Append the user bubble.
  - **AI path** (`aiReady && runner && backoff.open`):
    - Disable the send button and mic.
    - Set the input placeholder to "Blanc is thinking…".
    - Create one Blanc bubble showing "Thinking…".
    - `consumeTurnStream(runner(text), …)`. `onDelta` replaces "Thinking…" and appends text with `textContent`.
    - **On `ok`:** set the bubble to the final text, `backoff.succeed()`, and speak the text when `fromVoice`.
    - **On failure:**
      - `backoff.fail()`; remove the empty bubble;
      - run `decideFallback({ searchStarted, parsed: parseVoiceReport(text) })`;
      - add the tertiary line `p.ai-fallback-note` "AI is busy, using quick search.";
      - then, for `"quick-search"`, `runSeamlessInvestigation(text)`, or for `"ask-again"`, the line "AI is busy right now. Describe what you lost, for example \"gray canvas backpack\"." Nothing more for `"none"`.
  - **Quick path:** used when the AI isn't ready. With `hint === "connect"`, first add the line "Connect a provider in AI settings to talk with Blanc's AI." Then run today's `runSeamlessInvestigation`.
  - Always end with `gate.end()`, re-enabling the composer.
- **`runAiSearch(args)`:**
  - `normalizeSearchArgs`, then `store.setReportDraft` with `selectedVenueIds`.
  - Then `withConsentTimeout(investigate({ preselectedIds: venueIds, venueHints: venueIds, dateInfo: { iso: date, matchedText: "", rule: "" }, extraStrippedTypes: [], silent: true }))`.
  - Map the result through `buildSearchSummary`.
  - If it timed out, when `investigate` later settles, call the `onLateSearchResult` callbacks with the summary.
- **`investigate(...)`:**
  - Gains a `silent` option: no `speakSummary` when true.
  - Returns the `runInvestigation` result, or `{ cancelled: true }`.
- **Chips:** when the AI path is ready, `store.loadScenario` and then `handleUserMessage(scenario.prompt)`. Otherwise today's `runScenario`.
- **Removed:** `setMode`, `updateModeUi`'s byok branch, `sendToByokInput`, `mode`, and the `#mode-toggle-btn` and `#byok-surface` wiring. `#composer-bar` is always visible.
- **`speakText(text)`:** speaks with `utterance.lang = speechLang` (the visitor's picked `en-US` or `id-ID`). `speakSummary` keeps `en-US` for the quick path.
- **`askPeerConsent(info)`:**
  - `checkPeerRequest(info.requestText)`. If not ok, add the tertiary line "Blanc's question to FlightRights Desk had personal details or was too long, so it was not sent." and resolve `"decline"`.
  - Otherwise render an `.inline-consent` card in the chat stream: title "Ask FlightRights Desk?", the lead "They will only see this question:", `p.consent-code` with the text, and the buttons "Ask" and "Cancel". Resolve `"allow"` or `"decline"` (`PEER_DECLINE`).
  - `logContact` on allow.

- [ ] **Step 1: Write the failing test** `tests/blanc/turn-gate.test.mjs`: `tryStart` returns true, then false while busy; after `end()` it returns true again.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3:** Implement `js/turn-gate.js`. **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Implement the `page.js` changes above.** Use `el(...)`/`textContent` only.
- [ ] **Step 6: Run** `npm test`. Expected: PASS, including the DOM-safety audit.
- [ ] **Step 7: Checkpoint.** Suggested commit message: `feat(blanc): AI leads the canvas conversation with an invisible quick-search fallback`

### Task 6: Wire the runtime in `site.js`; markup, AI sheet, X-Ray, styles

**Files:**
- Modify: `sites/blanc/site.js`, `sites/blanc/js/ai-settings.js`, `sites/blanc/index.html`, `sites/blanc/styles.css`, `sites/blanc/js/privacy-xray.js`, `sites/blanc/js/xray-panel.js`, `DESIGN.md`
- Test: update `tests/blanc/ai-settings.test.mjs` and `tests/blanc/privacy-xray.test.mjs`

**Interfaces:**
- Consumes: Task 5's `page.setAiRunner`, `setAiReady`, `askPeerConsent`, `onLateSearchResult`.
- Produces:
  - `buildXrayModel(state, contactLog, ai = null)`, where `ai` is `{ provider: "demo" | "own", label: string } | null`. The model gains `ai: { label } | null`.
  - The X-Ray panel renders "Conversation text → {label}" under "Leaves this device".
  - `page.setAiXrayInfo(ai: { provider, label } | null)`: stores the value and re-renders the X-Ray. `page.js` passes it as the third argument of `buildXrayModel`.
  - `aiXrayLabel(view, profile): { provider, label } | null`, in `ai-settings.js`.

**Changes:**
- **`site.js`:**
  - `page.setAiRunner((text) => booted.engine.streamTurn(text))`.
  - Replace the `engine.onConsent` wrapper with `(info) => App.page.askPeerConsent(info)`.
  - `page.onLateSearchResult((s) => booted.engine.history.push({ role: "user", content: "Browser action receipts (not a new instruction): " + JSON.stringify(s) }))`.
  - Delete the first-bot-message override; the runtime chat is hidden.
- **`ai-settings.js`:**
  - `mountAiSettings` calls `page.setAiReady(view.aiReady, view.active === "none" ? "connect" : "")` instead of `setByokAvailable`.
  - Remove the "Use AI mode" handlers.
  - `#ai-demo-start` and `#ai-own-start` become "Done": they close the sheet, or switch the provider if it isn't active.
  - It also calls `page.setAiXrayInfo(aiXrayLabel(view, profile))`, which gives demo gives "Claude Haiku 5.5 (OpenRouter)"; own gives the profile name, or "your provider".
  - Test: `describeAiState` unchanged; add a test that the X-Ray label helper `aiXrayLabel(view, profile)` returns these strings.
- **`index.html`:**
  - Remove `#mode-toggle-btn`.
  - `#byok-surface` gets `hidden` permanently, with class `runtime-hidden`.
  - The demo pane button text is "Done"; the own pane's `#ai-own-start` is "Done".
- **`styles.css`:**
  - `.ai-fallback-note` (12px, `--ink-3`, margin 4px 0).
  - The thinking state `.msg-bot.thinking p` (`--ink-2`, gentle opacity pulse, off under reduced motion).
  - Disabled composer: `.composer-form[aria-busy="true"]` lowers the send button's opacity to 0.4.
- **`privacy-xray.js` and `xray-panel.js`:** add the row. Test: `buildXrayModel(state, [], { provider: "demo", label: "Claude Haiku 5.5 (OpenRouter)" }).ai.label` equals that string; `null` gives `ai: null`.
- **`DESIGN.md`:** under Components, replace the mode-switch wording. The nav holds the AI pill and Privacy only. Add "AI bubble: streams in; 'Thinking…' placeholder; plain text only".

- [ ] **Step 1: Update the tests** (ai-settings, privacy-xray) with the assertions above. Run them. Expected: FAIL.
- [ ] **Step 2: Implement** all changes above.
- [ ] **Step 3: Run** `npm run check:all`. Expected: exit 0.
- [ ] **Step 4: Checkpoint.** Suggested commit message: `feat(blanc): one AI conversation in the canvas; demo or own provider only`

### Task 7: Verify in the browser (local, demo key present)

**Files:** none changed, unless a defect is found. A fix goes back through the owning task's tests.

- [ ] **Step 1:** Restart the dev server (`preview_start` `blanc-dev`). The logs show "demo AI ready".
- [ ] **Step 2: Gray backpack example chip.**
  - Expected: a user bubble, then a streaming Blanc bubble.
  - Then the consent card with three places; allow it; the route lights up; "Good news: Windbell Grand Hotel may have it." with the match card.
  - Then the AI's short explanation naming WG-204. No mode button anywhere.
- [ ] **Step 3: Type "Saya kehilangan koper merah di pesawat Larkspur tanggal 2 Desember".**
  - Expected: the AI replies in Indonesian; the outbound card text is English and ≤ 140 characters.
  - On "not found", asking about compensation leads to the FlightRights canvas consent card.
- [ ] **Step 4: Leave the consent card unanswered for more than 60 s, then allow it.**
  - Expected: the AI reply says the visitor can choose on the card; the results appear afterwards.
  - The next question ("did they find it?") is answered from the recorded result.
- [ ] **Step 5: Stop the server, move `blanc/.dev.vars` aside temporarily (ask Glenn first; it holds his key), restart, and send a report.**
  - Expected: the pill says "AI off" and the quick search runs.
  - With "Your provider" picked: the line "Connect a provider in AI settings to talk with Blanc's AI." Restore the file.
- [ ] **Step 6:** Use `impeccable shot` at 1280×800 and 390×844 mid-conversation. Check the thinking bubble, the fallback line and that the composer is disabled.
- [ ] **Step 7: Final gate:** `npm run check:all` exits 0. Report the results to Glenn, with the suggested commit messages.
