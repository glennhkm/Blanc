# Blanc Voice Input — Language-Correct, Standards-Based Speech (Approach A)

**Date:** 2026-12-05 · **Status:** Implemented 2026-12-05 (approved by Glenn) · **Size:** small change

## Why

In a live test, Glenn said in Indonesian *"payung saya hilang di bali berwarna navy"* and Blanc heard
*"Lang di Bali Brna Abu Varna"*. There are two causes:

1. `page.js` hard-codes `recognition.lang = "en-US"`, so the browser decodes every language with its
   English model. The recognizer itself is good; it is just being told the wrong language.
2. `voice-parser.js` only knows English words. A perfect Indonesian transcript would still yield
   `category: other`, no color, no keywords.

Glenn wants voice input that is standard and reliable, built on established technology rather than a
home-grown recognizer.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | W3C Web Speech API with the right language, on-device when the browser offers it, plus a bilingual deterministic parser | Best Indonesian accuracy in Chrome/Safari, no download. When not on-device, the browser's speech service (Google/Apple) processes audio, so we must say so. Firefox stays typed-only. |
| B | Whisper on-device only (transformers.js + ONNX Whisper) | Audio never leaves the device, but the first-use download is 77–250 MB and it is slow on phones without WebGPU. |
| C | A + Whisper "Private mode" | Best of both, but the most work. **Deferred:** a later phase may add it on top of A. |

## Goals

- Indonesian and English speech are transcribed in the language actually spoken.
- *"payung saya hilang di bali berwarna navy"* → category `accessory`, color `navy`, keyword `umbrella`.
- Use on-device recognition when the browser supports it; otherwise say plainly that the browser's
  speech service processes the audio.
- Typed Indonesian works through the same parser.

## Non-goals / anti-goals

- No Indonesian UI. The UI, replies, read-aloud and outbound venue text stay English (spec §1).
- No new npm dependency and no third-party script.
- **Anti-goal:** an Indonesian word reaching a venue request. Outbound text is still built only from
  canonical English values by `sanitizeOutboundQuery`, ≤ 140 chars.
- **Anti-goal:** silently sending audio to a cloud service while the UI implies it stays local.

## Design

### 1. `sites/blanc/js/speech-config.js` (pure, unit-tested)

- `SPEECH_LANGUAGES`: `en-US` "English" and `id-ID` "Bahasa Indonesia". The list is open to more later.
- `pickSpeechLanguage({ saved, navigatorLanguages })`: a saved choice wins. Otherwise use the first
  browser language whose base (`id`, `en`) is supported. Otherwise `en-US`.
- `read/saveSpeechLanguage(storage)`: key `blanc_speech_lang_v1`. Every storage call is wrapped in
  `try/catch`.
- `resolveProcessing(SpeechRec, lang)`: if `SpeechRec.available` exists, query
  `{langs:[lang], processLocally:true}`.
  - `"available"` → `{ processLocally: true, where: "on-device" }`.
  - `"downloadable"` → service now, plus `canInstall: true`.
  - Anything else, a missing API, or a throw → `{ processLocally: false, where: "service" }`.
- `chooseTranscript(alternatives, parse)`: request `maxAlternatives = 3`. Code picks the alternative
  that yields the most report fields (category, color, date), with ties broken by confidence. Code
  decides; the model is not asked.
- `describeSpeechError(code)`: human messages for `not-allowed`, `no-speech`, `audio-capture`,
  `network`, `language-not-supported` and `aborted`.

### 2. Recognition in `page.js`

- Set `lang` to the chosen language and `processLocally` per `resolveProcessing`, but only when the
  property exists.
- Keep `interimResults: true` and `continuous: false`; set `maxAlternatives: 3`.
- If on-device start fails with `language-not-supported`, retry once with the service and update the
  label. There is no silent switch.
- `canInstall` shows a small "Keep audio on this device (one-time download)" link. It calls
  `SpeechRecognition.install()` only on that click, as the API requires.

### 3. UI (English)

- A language select next to the mic, *Speak in: English / Bahasa Indonesia*, remembered per device.
- The voice status shows where audio is processed: **"On-device"** or **"Processed by your browser's
  speech service"**. The Privacy X-Ray gets the same line.
- Firefox, with no `SpeechRecognition`, keeps the typed fallback. The message is unchanged in meaning.

### 4. Bilingual parser

- `voice-parser.js` gets Indonesian lexicons mapped to the canonical English values:
  - **Categories:** payung, ransel/tas punggung, koper, dompet, paspor, ponsel/HP, laptop, earphone,
    kacamata, jam tangan, kunci, jaket, syal, topi…
  - **Colors:** multi-word first, e.g. "biru dongker" / "biru tua" → navy, "abu-abu" → gray, and
    "merah muda" → pink before "merah".
  - **Keywords:** kulit → leather, lipat → folding, nirkabel → wireless…
  - **Venue hints:** bandara/gerbang → airport, pesawat/penerbangan/kabin → airline, hotel/kamar/lobi
    → hotel.
- `date-parser.js` gets Indonesian rules:
  - kemarin, hari ini, tadi pagi/malam;
  - kemarin lusa / N hari (yang) lalu;
  - weekday names (Senin…Minggu, where "hari Minggu" means Sunday);
  - "2 Desember [2026]" / "tanggal 2 Desember".
  - "Minggu lalu" means "last week", which is too vague to pin to a date, so it is not read as one.
  - The same 365-day lookback and no-future rules apply.
- The parser tries both lexicons whatever the recognition language, so typed and mixed sentences
  work too.

## Testing

- **Unit tests first:** `speech-config.test.mjs`, plus Indonesian cases in `voice-parser.test.mjs`
  and `date-parser.test.mjs`. Glenn's exact sentence is a fixture.
- **Browser check:** a simulated `SpeechRecognition` asserts `lang = "id-ID"`, `maxAlternatives = 3`,
  the processing label, and the full pipeline to a consent card that contains only English canonical
  terms.
- Then `npm run check:all`.
- Real speech is verified by Glenn on a device. Redeploying to production needs Glenn's go-ahead.

## Left to the builder

- Exact lexicon lists beyond the examples above.
- Placement and styling of the select, which must match the existing mic area.
