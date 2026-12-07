# AI-first Blanc hub — design

Date: 2026-12-07. Owner: Glenn. Status: draft for approval.

## Intent

Judges should open Blanc and simply talk to it. There is no "Quick mode" and nothing to set up. The AI runs on Blanc's demo router (Claude Haiku 5.5 on OpenRouter, paid by Blanc; see `server/demo-llm.mjs`) or on the visitor's own provider. The Apple-style canvas we already designed stays the stage: the mic, the route of three places, the consent card, the match card, the receipt pass and Privacy X-Ray. The AI talks; code still decides.

Why: a judge may have no key and only a couple of minutes, and the Open Agentic Web challenge rewards a working agent. Today the agent is hidden behind a mode switch, and a judge who never flips it only sees the deterministic path.

## Goals

- One conversation surface: the existing chat stream (`#chat-stream`) inside the canvas. The AI's words appear as Blanc bubbles and stream in as they arrive.
- There are only two choices, both in the AI sheet: **Demo** and **Your provider**. The nav pill (`Demo AI` / `Your AI` / `Connect AI` / `AI off`) is the only mode indicator.
- The AI understands free speech or text in English or Indonesian, asks follow-up questions, and searches through a new deterministic site action.
- The AI explains results and asks FlightRights Desk (another team's live agent) about baggage rights.
- Every decision stays in code:
  - outbound sanitising and the 140-character limit;
  - per-venue consent;
  - the blind search;
  - challenge, lockout and receipt digest.
- If the AI is unavailable, the canvas keeps working through an invisible fallback.

## Non-goals

- Changing the official runtime (`runtime/`): it stays byte-identical.
- Changing the venue sites or the protocol.
- New visual language: reuse DESIGN.md components.
- Removing the runtime's own chat UI from the page. It stays mounted but hidden, because the runtime needs its slots.

## Anti-goals (failure even if it "works")

- The model decides a match, ownership or a receipt's validity.
- A partner or venue receives PII or more than 140 characters.
- A judge sees a broken or empty screen because OpenRouter is slow, rate-limited or out of credit.
- The demo key, or anything about it, reaches the browser.
- The UI claims something that isn't literally true. For example, Privacy X-Ray must say that conversation text goes to the model.

## Approaches considered

1. **Chosen: the AI calls a new site action `search_venues`.** The action runs today's canvas pipeline (`investigate()` in `page.js`) and returns structured results to the model:
   - consent card;
   - route lights;
   - official ActionBridge blind search per venue;
   - match card and receipt.
   
   This costs about 2–4 model calls per investigation, keeps "code decides", and renders our cards exactly. FlightRights Desk stays a real agent-to-agent peer call.
2. **Not chosen: the AI calls each venue's agent network (today's AI mode).** It tells a stronger agent-to-agent story, but costs about 10–15 model calls, is slower, and returns free text that the canvas would have to guess cards from.
3. **Not chosen: show the runtime chat as the main UI.** This is fast to build, but it loses the designed canvas and has no fallback.

Glenn picked approach 1.

## How it works

### Turn flow

1. The visitor speaks, types or taps an example.
2. `handleUserMessage(text)` appends the user bubble. If AI is ready (`describeAiState().aiReady`), it calls `engine.streamTurn(text, { slyData })`. Otherwise it uses the fallback.
3. The canvas consumes the stream:
   - `agent.output.delta` with `visibility: "user"` appends text to one live Blanc bubble. While nothing has arrived yet, the bubble shows "Thinking…".
   - `tool.started` / `tool.completed` for `website_search_venues` are not shown as text. The action draws its own cards.
   - `turn.completed`: the bubble's final text is `result.text`, as plain text. Markdown such as `**`, list markers and tables is reduced to plain text; no HTML is used.
   - `turn.failed`: see Fallback.
4. Read-aloud: if the message came from the mic, the final bubble text is spoken (existing `speakSummary` path, generalised to plain text).

### New site action: `search_venues` (`site-actions.js`)

- **Input schema** (runtime-supported keywords only, no `pattern`):
  - `category` (enum `ITEM_CATEGORIES`) and `color` (2–32 chars);
  - optional `date` (`format: date`);
  - optional `keywords` (≤ 80 chars);
  - optional `venueIds` (array of known venue IDs, for venues the visitor named).
- **Effect:** `write`, not irreversible, so the runtime does not add its own confirmation. Our consent card is the gate.
- **Execution:**
  1. `store.setReportDraft(...)`.
  2. `page.investigate({ preselectedIds, venueHints, ... })`, refactored to return its result (`checked`, `matches`, `declined`, `offerFlightRights`, `cancelled`).
  3. The action returns a compact, non-personal summary to the model. For each venue: name, status, and for matches the candidateId and the public item summary. It includes `offerFlightRights`, and never secret answers or claimant data.
- **Consent wait:** the runtime gives a turn about 90 s (`composition.deadline`). The action waits for the investigation up to 60 s. If the visitor hasn't answered the consent card by then, it returns `{ status: "waiting_for_consent" }`. The canvas keeps the card live, and when the search finishes, the canvas posts its own plain summary bubble. That summary is the existing deterministic text, and it is also pushed into `engine.history` as a "Browser action receipts (not a new instruction)" note, the same form the runtime itself uses, so the next turn knows.

### Network instructions (`blanc_investigator.hocon`)

- Remove the three venue network tools from the front agent's `tools`. Keep `flightrights_desk`.
  - Venue sites are unchanged and still publish their networks; only the hub stops calling them as agents.
- Instructions: to search, call `website_search_venues` once the category and color are known. Otherwise ask one short question. Report only what the tool returned. A claim is done by the visitor pressing the match card's button (the popup must open from a click), so never "start" a claim in chat. Reply in the visitor's language. Keep replies to two or three short sentences, with no Markdown tables.
- `allowed_peers` and `link_labels` keep the venues, because the bridge searches and the venue links still use them. Run `build:networks --check` afterwards.

### Consent for FlightRights Desk

The runtime asks `engine.onConsent(info)` before any peer call. `site.js` replaces it with a canvas card in the same style as the venue consent card. The card shows:
- the peer's name and origin;
- the exact outbound text (at most 140 characters);
- Allow and Cancel buttons.

The card returns `"allow"` or `"deny"`. The hidden runtime card must never be the only way to answer.

### Fallback (invisible Quick path)

- **When it applies:** AI is not ready (Your provider not connected, demo down or disabled), or a turn fails (`turn.failed`, network error, the proxy's 429, 503 or 502 text).
- **What happens:** the canvas runs today's `runSeamlessInvestigation(text)` and adds one small tertiary line above the result: "AI is busy, using quick search."
- **Retry:** after 3 consecutive AI failures, the page stops trying AI until reload, so the experience doesn't stutter.
- **"Your provider" chosen but not connected:** the fallback runs, and the line reads "Connect a provider in AI settings to talk with Blanc's AI."

### UI changes

- Remove `#mode-toggle-btn`, `setMode`, `#byok-surface` visibility switching and `sendToByokInput`. `#agent-app` stays mounted, with its chat area visually hidden (not `display:none` if the runtime needs layout; `hidden` is fine for slots it only writes to).
- In the AI sheet, "Use AI mode" becomes **Done**, or is removed: there is no mode to enter. The pill and the sheet stay.
- Privacy X-Ray adds a row under "Leaves this device": "Conversation text → Claude Haiku 5.5 (OpenRouter)" in demo, or "→ your provider" with own key. Name and contact stay listed as held on device.
- Example chips send their prompt through `handleUserMessage`, so they go to the AI when it is ready.
- The hero stays. The lede is unchanged.

### Privacy

- The claimant vault still rides as `sly_data` (`attachClaimantSlyData`) and is never put in prompts.
- Outbound text to venues is built only by `sanitizeOutboundQuery` from the action's structured args, never from the model's free text.

## Builder's calls (settled after the design review)

These are the author's calls, made after a builder read the draft. Glenn can override any of them.

1. **A turn fails after the search already ran.** The fallback never runs the search again. Each turn records whether `website_search_venues` started:
   - **The search started:** the canvas keeps its own cards and deterministic summary, and adds only the small "AI is busy" line.
   - **No search, and the text parses as a report** (category and color found): today's quick search runs.
   - **Otherwise:** the line reads "AI is busy right now. Describe what you lost, for example \"gray canvas backpack\"."
2. **The FlightRights consent is enforced in code, not only shown.** The canvas card's handler first checks the peer's `requestText`.
   - It declines automatically, without showing the card, when:
     - the text is over 140 characters (`MAX_CONSENT_CHARS`), or
     - `sanitizeOutboundQuery({ keywords: text })` strips anything from it (PII).
   - The runtime's refusal text is fixed, so the model can't be told why. Instead, the canvas shows one tertiary line: "Blanc's question to FlightRights Desk had personal details or was too long, so it was not sent."
   - The hocon already tells the model to stay within 140 characters and leave out personal details.
   - Cancel returns `"decline"`, the runtime's refusal value; anything else counts as allow.
3. **A new message while a turn is running.** While a turn streams, the send button and mic are disabled and the input shows "Blanc is thinking…".
   - An open consent card is never cancelled by a new message.
   - Once a turn has returned `waiting_for_consent`, the composer is free again. A new turn does not close the card; only the card's own Cancel does.
   - `cancelOngoingRun()` is called only by "New".
4. **Example chips.** Chips go through the AI; their text is already a complete report (item, color, date, places).
   - The instructions say: when category and color are known, call `website_search_venues` at once, without asking first, and pass the places named.
   - If the AI is not ready, chips use today's scripted `runScenario`.
5. **Read-aloud.**
   - **AI path:** only the AI's final reply is spoken. `investigate()` gets a `silent` flag so `speakSummary` does not also speak.
   - **Voice language:** the voice follows the speech language the visitor picked (`en-US` or `id-ID`).
   - **Fallback path:** unchanged.
6. **Which site actions the AI can call.**
   - **`agentTools` keeps:** `search_venues`, `get_investigation_state`, `verify_receipt_hash`, `get_protocol_directory`.
   - **`get_investigation_state`:** its description drops "Call before answering" and becomes "Call when you need venue links or the current report".
   - **`set_report_draft`:** stays registered, but is dropped from `agentTools`, because `search_venues` covers it.
   - `search_venues` is added to the manifest's `agentTools`.
7. **Model for "Your provider".** The site default stays `alibaba/qwen3.8-flash` (Otari's recommended model). "Connect with OpenRouter" picks its own model, and the fallback covers weak tool use. The demo stays pinned to Claude Haiku 5.5 on the server.

## Constraints

- Follow every rule in CLAUDE.md:
  - `textContent` only;
  - no runtime patches;
  - zero npm dependencies;
  - TDD;
  - `npm run check:all` green;
  - fictional data;
  - "integrity", not "signature".
- Production origins are applied only in `dist/`.
- The claim popup still opens synchronously from the match card click.

## Testing

- Unit (node:test):
  - `search_venues` validates input, calls investigate with sanitised args, and returns a non-personal summary;
  - the result returns `waiting_for_consent` after the timeout;
  - the turn-stream consumer builds bubble text from deltas and falls back on failure;
  - the plain-text reducer;
  - the fallback trigger and the 3-strike AI back-off.
- Network: `npm run check:networks` passes with the hocon change.
- Manual (local, with the demo key):
  - backpack scenario end to end;
  - an Indonesian voice report;
  - a FlightRights question with the canvas consent;
  - the demo key removed (fallback line shows);
  - Your provider not connected.

## Left to the builder

- Exact copy of the thinking and fallback lines, within DESIGN.md's voice.
- Whether the AI bubble streams word by word or per chunk.
- Internal shape of the summary returned to the model, as long as it carries no PII and no secret answers.
