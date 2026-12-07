// Speech-recognition settings for Blanc's mic, on top of the standard W3C Web Speech API.
// Pure helpers (no DOM): which language to listen in, where the browser will process audio,
// which of several recognition alternatives to trust, and what to say when it fails.
//
// Honesty rule: Blanc only says "On-device" when SpeechRecognition.available() confirmed an
// installed on-device language pack. Otherwise the browser's speech service (e.g. Google in
// Chrome, Apple in Safari) may process the audio, and the label says so.

export const SPEECH_LANGUAGES = Object.freeze([
  Object.freeze({ code: "en-US", label: "English" }),
  Object.freeze({ code: "id-ID", label: "Bahasa Indonesia" }),
]);

const DEFAULT_LANGUAGE = "en-US";
const PREF_KEY = "blanc_speech_lang_v1";
const SERVICE = Object.freeze({ processLocally: false, where: "service", canInstall: false });

const byCode = (code) => SPEECH_LANGUAGES.find((l) => l.code === code)?.code || "";
const byBase = (tag) => {
  const base = String(tag || "").toLowerCase().split("-")[0];
  return SPEECH_LANGUAGES.find((l) => l.code.toLowerCase().split("-")[0] === base)?.code || "";
};

/** A saved choice wins; then the first browser language we support (by base); then English. */
export function pickSpeechLanguage({ saved, navigatorLanguages } = {}) {
  const fromSaved = byCode(saved);
  if (fromSaved) return fromSaved;
  for (const tag of Array.isArray(navigatorLanguages) ? navigatorLanguages : []) {
    const code = byBase(tag);
    if (code) return code;
  }
  return DEFAULT_LANGUAGE;
}

export function readSpeechLanguage(storage) {
  try {
    return byCode(storage?.getItem(PREF_KEY));
  } catch {
    return "";
  }
}

export function saveSpeechLanguage(storage, code) {
  try {
    if (byCode(code)) storage?.setItem(PREF_KEY, code);
  } catch {
    // a remembered language is a convenience; ignore storage errors
  }
}

/**
 * Decide whether recognition can run on-device for `lang`.
 * @returns {Promise<{ processLocally: boolean, where: "on-device" | "service", canInstall: boolean }>}
 */
export async function resolveProcessing(SpeechRec, lang, { timeoutMs = 1500 } = {}) {
  if (!SpeechRec || typeof SpeechRec.available !== "function") return { ...SERVICE };
  let timer;
  try {
    const status = await Promise.race([
      Promise.resolve().then(() => SpeechRec.available({ langs: [lang], processLocally: true })),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve("timeout"), timeoutMs);
      }),
    ]);
    if (status === "available") return { processLocally: true, where: "on-device", canInstall: false };
    if (status === "downloadable") return { ...SERVICE, canInstall: true };
    return { ...SERVICE };
  } catch {
    return { ...SERVICE };
  } finally {
    clearTimeout(timer);
  }
}

export function processingLabel(where) {
  return where === "on-device" ? "On-device" : "Processed by your browser's speech service";
}

function reportScore(report) {
  if (!report || typeof report !== "object") return 0;
  return (report.category && report.category !== "other" ? 1 : 0) + (report.color ? 1 : 0) + (report.date ? 1 : 0);
}

/**
 * Code, not a model, picks among the recognizer's alternatives: the one that fills the most
 * report fields (category, color, date) wins; ties go to the higher confidence, then order.
 * @param {{ transcript: string, confidence?: number }[]} alternatives
 * @param {(text: string) => object} parse
 */
export function chooseTranscript(alternatives, parse) {
  let best = { transcript: "", index: -1, score: -1, confidence: -1 };
  (Array.isArray(alternatives) ? alternatives : []).forEach((alt, index) => {
    const transcript = String(alt?.transcript ?? "").trim();
    if (!transcript) return;
    const score = reportScore(parse(transcript));
    const confidence = Number.isFinite(alt?.confidence) ? alt.confidence : 0;
    if (score > best.score || (score === best.score && confidence > best.confidence)) {
      best = { transcript, index, score, confidence };
    }
  });
  return { transcript: best.transcript, index: best.index };
}

const ERROR_MESSAGES = Object.freeze({
  "not-allowed": "Microphone permission was denied. Allow the microphone for this site, or type below.",
  "service-not-allowed": "This browser blocked its speech service. Type below instead.",
  "no-speech": "I didn't hear anything. Tap the mic and try again, or type below.",
  "audio-capture": "No microphone was found. Check your microphone, or type below.",
  network: "The speech service needs an internet connection. Check your connection, or type below.",
  "language-not-supported": "This browser can't recognize the selected language. Pick another language, or type below.",
  aborted: "Listening stopped. Tap the mic anytime.",
});

export function describeSpeechError(code) {
  if (typeof code === "string" && ERROR_MESSAGES[code]) return ERROR_MESSAGES[code];
  return `Voice input paused (${typeof code === "string" && code ? code : "unavailable"}). You can type below.`;
}
