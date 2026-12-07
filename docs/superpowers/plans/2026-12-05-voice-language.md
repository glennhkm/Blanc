# Voice Language (Approach A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Voice input recognizes the language actually spoken (English or Indonesian), on-device when the browser offers it, and the deterministic parser understands Indonesian.

**Architecture:** This plan uses the W3C Web Speech API and adds no recognizer of our own. A new pure module, `speech-config.js`, picks the language, decides where audio is processed, chooses the best of 3 alternatives, and maps errors to messages. `voice-parser.js` and `date-parser.js` gain Indonesian lexicons and rules that map to the existing canonical English values, so outbound text stays English.

**Tech Stack:** Browser `SpeechRecognition` (`lang`, `maxAlternatives`, `processLocally`, static `available()` / `install()`), `node:test`. Zero dependencies.

**Spec:** `docs/superpowers/specs/2026-12-05-voice-language-design.md`

## Global Constraints

- UI, replies, read-aloud and outbound venue text stay **English**.
- Outbound text comes only from `sanitizeOutboundQuery`, ≤ 140 chars, and contains no Indonesian words.
- DOM writes use `textContent` / `createElement` only (no `innerHTML`).
- Storage reads and writes are wrapped in `try/catch`; the page works without storage.
- `SpeechRecognition.install()` is called only from a user click.
- Never imply on-device processing unless `available(..., processLocally:true)` returned `"available"`.
- TDD; `npm run check:all` green before done. No commit (auto_commit false).

## Review Focus

1. **"minggu lalu" ("last week") must not become a Sunday.** Pinned in Task 2.
2. **"jam 3" (3 o'clock) must not become a watch.** Pinned in Task 2.
3. **Browsers without `available()` (Safari, older Chrome)** must still work, labelled as the browser service. Pinned in Task 1.
4. **`available()` that throws or never resolves** must not block the mic. Pinned in Task 1 (timeout).
5. **An Indonesian sentence with an English color** ("payung … berwarna navy") must still yield the color. Pinned in Task 2 with Glenn's fixture.

---

### Task 1: `speech-config.js`

**Files:**
- Create: `sites/blanc/js/speech-config.js`
- Test: `tests/blanc/speech-config.test.mjs`

**Interfaces — Produces:**
- `SPEECH_LANGUAGES` — frozen `[{code:"en-US",label:"English"},{code:"id-ID",label:"Bahasa Indonesia"}]`
- `pickSpeechLanguage({ saved?: string, navigatorLanguages?: string[] }) -> string` (a code from the list)
- `readSpeechLanguage(storage) -> string` ("" when unset or broken); `saveSpeechLanguage(storage, code) -> void`; key `blanc_speech_lang_v1`
- `resolveProcessing(SpeechRec, lang, { timeoutMs = 1500 }) -> Promise<{ processLocally: boolean, where: "on-device" | "service", canInstall: boolean }>`
- `processingLabel(where) -> string`: `"On-device"` / `"Processed by your browser's speech service"`
- `chooseTranscript(alternatives: {transcript, confidence}[], parse: (t)=>report) -> { transcript: string, index: number }`
- `describeSpeechError(code) -> string`

- [x] **Step 1:** Write the failing tests:
  - `pickSpeechLanguage`:
    - `{saved:"id-ID"}` → `id-ID`
    - `{navigatorLanguages:["id","en-US"]}` → `id-ID`
    - `["en-GB"]` → `en-US`
    - `["fr-FR"]` → `en-US`
    - `{saved:"xx"}` → falls through to the navigator language
  - Storage: a round trip works, and throwing storage → `""` with no throw.
  - `resolveProcessing`:
    - fake `available` → `"available"` gives `{true, "on-device", false}`
    - `"downloadable"` gives `{false, "service", true}`
    - `"unavailable"` gives `{false, "service", false}`
    - no `available` gives `{false, "service", false}`
    - a throwing `available` gives the service result
    - a never-resolving `available` with `timeoutMs: 20` gives the service result
    - `available` is called with `{langs:[lang], processLocally:true}`
  - `chooseTranscript`: prefers the alternative with category + color over a higher-confidence one with neither. Equal scores → higher confidence. Empty list → `{transcript:"", index:-1}`.
  - `describeSpeechError("not-allowed")` mentions microphone permission; an unknown code gives a generic message containing the code.
- [x] **Step 2:** `node --test tests/blanc/speech-config.test.mjs` → FAIL (module missing).
- [x] **Step 3:** Implement. Score = `(category !== "other") + !!color + !!date`.
- [x] **Step 4:** Re-run → PASS.

### Task 2: Indonesian parsing

**Files:**
- Modify: `sites/blanc/js/voice-parser.js` (lexicons), `sites/blanc/js/date-parser.js` (rules + month names)
- Test: `tests/blanc/voice-parser.test.mjs`, `tests/blanc/date-parser.test.mjs`

**Interfaces:** the signatures of `parseVoiceReport` and `parseSpokenDate` are unchanged. They also return `{ matchedText }` from Indonesian text.

- [x] **Step 1:** Write the failing tests (`today` = Sat 5 Dec 2026).
  - `parseVoiceReport("payung saya hilang di bali berwarna navy")` → `category:"accessory"`, `color:"navy"`, `keywords` includes `"umbrella"`.
  - `"tas ransel abu-abu saya tertinggal di bandara kemarin"` → `backpack`, `gray`, date `2026-12-04`, `venueHints:["alderfield_airport"]`.
  - `"koper biru dongker hilang di pesawat LK-408"` → `luggage`, `navy`, hints include `larkspur_air`.
  - `"dompet kulit cokelat di lobi hotel"` → `wallet`, `brown`, keywords include `leather`, hints `windbell_grand`.
  - `"jam 3 sore saya kehilangan ponsel"` → `electronics` (not accessory).
  - Dates:
    - `kemarin` → 12-04
    - `kemarin lusa` → 12-03
    - `hari ini` / `tadi pagi` → 12-05
    - `3 hari yang lalu` → 12-02
    - `dua minggu lalu` → 11-21
    - `hari Senin` → 11-30
    - `Senin lalu` → 11-30
    - `hari Minggu` → 11-29
    - `minggu lalu` → `""`
    - `tanggal 2 Desember` → 12-02
    - `2 Des 2026` → 12-02
    - `20 Desember` → 2025-12-20 (rolls back a year)
  - Outbound: `sanitizeOutboundQuery` applied to the parsed Indonesian report gives text containing `umbrella` and `navy` and none of `payung`, `hilang`, `bali`.
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Implement.
  - Indonesian category words are checked together with English per category; the order of categories is unchanged.
  - Colors: Indonesian multi-word phrases first, then English, then Indonesian single words.
  - Keywords: map each Indonesian word to its English canonical value, de-duplicated, max 4.
  - Venue hints get Indonesian words.
  - Dates: add Indonesian month names and abbreviations to `MONTHS`. Add the `kemarin lusa` / `kemarin` / `hari ini|tadi (pagi|siang|sore)` relative rules, the `N hari|minggu (yang) lalu` rule (digits + `satu…sepuluh`), and an Indonesian weekday rule: `(hari )?senin…sabtu ( lalu| kemarin)?`, with `minggu` accepted only after `hari`.
- [x] **Step 4:** Run both test files plus the existing suites → PASS.

### Task 3: Wire recognition, UI and X-Ray

**Files:**
- Modify: `sites/blanc/page.js` (`wireVoice`, `renderXray`), `sites/blanc/index.html` (voice stage), `sites/blanc/styles.css`, `sites/blanc/js/privacy-xray.js` + `xray-panel.js` (speech line)
- Test: `tests/blanc/privacy-xray.test.mjs`

**Interfaces — Consumes:** everything Task 1 produces.

- [x] **Step 1:** Write a failing X-Ray test: `buildXrayModel({ ...state, speechProcessing: "on-device" }, [])` → `model.speech.label === "On-device"`. Absent → `model.speech === null`.
- [x] **Step 2:** Run → FAIL; implement the model field and one panel line; run → PASS.
- [x] **Step 3:** HTML: add a `<label>Speak in <select id="speech-lang"></select></label>`, a `<p id="speech-processing" class="speech-processing">` and a `<button id="speech-install-btn" class="link-btn" hidden>Keep audio on this device (one-time download)</button>` under `#voice-status`. Options are built in JS from `SPEECH_LANGUAGES`.
- [x] **Step 4:** In `page.js`:
  - Load the language on boot. On change, save it and re-resolve.
  - On mic start: `rec.lang = lang`, `maxAlternatives = 3`, and `processLocally` only if `"processLocally" in rec`.
  - On the final result, use `chooseTranscript` over `result[0..n]` with `parseVoiceReport`.
  - On `language-not-supported` while local, retry once with the service and relabel.
  - Errors go through `describeSpeechError`.
  - The install button calls `SpeechRec.install({langs:[lang]})` and then re-resolves.
  - The X-Ray receives `speechProcessing`.
- [x] **Step 5:** Browser check with a fake `SpeechRecognition` injected before boot. With the language set to Bahasa Indonesia, assert:
  - `lang === "id-ID"` and `maxAlternatives === 3`;
  - the label says the browser service;
  - feeding Glenn's sentence yields a consent card whose outbound text has `umbrella navy` and no Indonesian;
  - no console errors.
- [x] **Step 6:** `npm run sync:all && npm run check:all` → all green. Mark the spec "Implemented".
