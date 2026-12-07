// Short text Blanc reads aloud after a voice report (speechSynthesis), plus the read-aloud
// preference. Built only from venue names and the item's color/category — never from
// candidate details (challenge prompts, desks, ids) or the private vault.

export const MAX_SPOKEN_CHARS = 220;
const PREF_KEY = "blanc_read_aloud_v1";

const SPOKEN_NOUNS = Object.freeze({
  backpack: "backpack",
  luggage: "bag",
  electronics: "device",
  wallet: "wallet",
  documents: "documents",
  accessory: "item",
  clothing: "clothing",
});

function itemPhrase({ color, category } = {}) {
  const cleanColor = String(color ?? "")
    .toLowerCase()
    .replace(/[^a-z\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24)
    .trim();
  const noun = SPOKEN_NOUNS[category] || "item";
  return cleanColor ? `${cleanColor} ${noun}` : noun;
}

function fitSentences(sentences) {
  let out = "";
  for (const s of sentences) {
    const next = out ? `${out} ${s}` : s;
    if (next.length > MAX_SPOKEN_CHARS) break;
    out = next;
  }
  return out || sentences[0].slice(0, MAX_SPOKEN_CHARS);
}

/**
 * @param {object} result runInvestigation() result
 * @param {{ color?: string, category?: string }} item sanitized report fields
 */
export function buildSpokenSummary(result, item = {}) {
  if (!result || typeof result !== "object" || result.cancelled) return "";
  const thing = itemPhrase(item);
  const checked = Array.isArray(result.checked) ? result.checked : [];
  const errors = Array.isArray(result.errors) ? result.errors : [];
  const matches = Array.isArray(result.matches) ? result.matches : [];

  if (checked.length === 0) return "Nothing was sent. No venue was contacted.";

  const names = [];
  for (const m of matches) {
    const name = m?.venue?.venueName;
    if (typeof name === "string" && name && !names.includes(name)) names.push(name);
  }

  const unreachable =
    errors.length === 1 ? "One venue could not be reached." : errors.length > 1 ? `${errors.length} venues could not be reached.` : "";

  if (names.length > 0) {
    const who =
      names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.length} places`;
    return fitSentences(
      [
        "Good news.",
        `${who} may have your ${thing}.`,
        "Tap Verify to answer their question in their own window.",
        unreachable,
      ].filter(Boolean)
    );
  }

  if (result.offerFlightRights) {
    return fitSentences(
      [`No venue on your route has your ${thing}.`, "FlightRights Desk can explain your airline baggage rights.", unreachable].filter(Boolean)
    );
  }
  return fitSentences(
    [`No venue on your route reported your ${thing} yet.`, unreachable, "Ask again later, staff may log it soon."].filter(Boolean)
  );
}

/** Default on. Any storage failure (private mode, blocked site data) falls back to on. */
export function readAloudPreference(storage) {
  try {
    return storage?.getItem(PREF_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveReadAloudPreference(storage, enabled) {
  try {
    storage?.setItem(PREF_KEY, enabled ? "on" : "off");
  } catch {
    // preference is a convenience; ignore storage errors
  }
}

export function shouldSpeak({ fromVoice, enabled, canSpeak } = {}) {
  return fromVoice === true && enabled === true && canSpeak === true;
}
