// Deterministic English + Indonesian voice-report parser for Blanc Hub.
// Extracts category, primary color, and non-personal keywords without calling an LLM.
// Indonesian words map to the same canonical English values, so the outbound venue text
// (built by sanitizeOutboundQuery from those values) is always English.

import { sanitizeOutboundQuery } from "../protocol/privacy-guard.js";
import { parseSpokenDate } from "./date-parser.js";

function compileWordRegex(word) {
  return new RegExp(`\\b${word.replaceAll("-", "[-\\s]?")}\\b`, "i");
}

// Order matters: the first category with a matching word wins ("tas laptop" is a bag).
const CATEGORY_PATTERNS = [
  {
    category: "backpack",
    words: ["backpack", "daypack", "rucksack", "knapsack", "ransel", "tas punggung", "tas laptop"],
  },
  { category: "luggage", words: ["suitcase", "luggage", "trolley", "carry-on", "carryon", "baggage", "koper", "bagasi"] },
  {
    category: "electronics",
    words: [
      "laptop", "earbuds", "headphones", "tablet", "ipad", "phone", "charger", "powerbank", "power bank", "camera",
      "ponsel", "handphone", "hp", "telepon genggam", "earphone", "headset", "kamera", "pengisi daya", "casan",
    ],
  },
  { category: "wallet", words: ["wallet", "cardholder", "purse", "bifold", "dompet"] },
  { category: "documents", words: ["passport", "visa", "folder", "document", "documents", "paspor", "dokumen"] },
  {
    category: "accessory",
    // "jam" alone is a time of day ("jam 3"), so only "jam tangan" means a watch.
    words: ["umbrella", "sunglasses", "glasses", "watch", "spectacles", "keys", "keychain", "payung", "kacamata", "jam tangan", "kunci"],
  },
  {
    category: "clothing",
    words: ["cardigan", "sweater", "scarf", "jacket", "coat", "hat", "shawl", "jaket", "syal", "topi", "sweter", "kardigan", "mantel", "selendang"],
  },
];

const KNOWN_COLORS = [
  "gray", "grey", "charcoal", "black", "white", "ivory", "red", "burgundy",
  "blue", "navy", "cobalt", "green", "emerald", "olive", "brown", "tan",
  "beige", "silver", "gold", "yellow", "orange", "pink", "purple", "tortoiseshell",
];

const USEFUL_KEYWORDS = [
  "canvas", "leather", "hardshell", "laptop", "wireless", "earbuds",
  "headphones", "over-ear", "tablet", "stylus", "charger", "usb-c",
  "umbrella", "folding", "sunglasses", "glasses", "reading", "watch",
  "suitcase", "trolley", "scarf", "silk", "cardigan", "passport",
  "notebook", "journal", "powerbank", "cardholder", "sleeve",
];

const COMPILED_CATEGORIES = CATEGORY_PATTERNS.map(({ category, words }) => ({
  category,
  regexes: words.map(compileWordRegex),
}));

// Indonesian multi-word colors first ("biru dongker" is navy, "merah muda" is pink), then
// English, then Indonesian single words.
const ID_COLOR_PHRASES = [
  ["biru dongker", "navy"], ["biru tua", "navy"], ["biru navy", "navy"], ["merah muda", "pink"],
  ["merah marun", "burgundy"], ["abu-abu", "gray"],
];
const ID_COLOR_WORDS = [
  ["hitam", "black"], ["putih", "white"], ["merah", "red"], ["biru", "blue"], ["hijau", "green"],
  ["cokelat", "brown"], ["coklat", "brown"], ["kuning", "yellow"], ["oranye", "orange"], ["jingga", "orange"],
  ["ungu", "purple"], ["perak", "silver"], ["emas", "gold"], ["krem", "beige"], ["marun", "burgundy"], ["abu", "gray"],
];

const COMPILED_COLORS = [
  ...ID_COLOR_PHRASES,
  ...KNOWN_COLORS.map((c) => [c, c === "grey" ? "gray" : c]),
  ...ID_COLOR_WORDS,
].map(([word, value]) => ({ value, regex: compileWordRegex(word) }));

// Indonesian word → the English keyword venues search for.
const ID_KEYWORDS = [
  ["payung", "umbrella"], ["lipat", "folding"], ["kulit", "leather"], ["kanvas", "canvas"],
  ["nirkabel", "wireless"], ["koper", "suitcase"], ["kacamata hitam", "sunglasses"], ["kacamata", "glasses"],
  ["jam tangan", "watch"], ["syal", "scarf"], ["sutra", "silk"], ["kardigan", "cardigan"], ["paspor", "passport"],
  ["pengisi daya", "charger"], ["casan", "charger"], ["tas laptop", "laptop"],
];

const COMPILED_KEYWORDS = [...USEFUL_KEYWORDS.map((kw) => [kw, kw]), ...ID_KEYWORDS].map(([word, keyword]) => ({
  keyword,
  regex: compileWordRegex(word),
}));

// Where on the route the traveler says they lost it. Order = route order (VENUES).
// Hints only pre-select venues; the traveler can still widen the search.
const VENUE_HINTS = [
  {
    venueId: "alderfield_airport",
    regexes: [
      /\b(?:airport|terminal|security|gate|checkpoint|alderfield)\b/i,
      /\b(?:bandara|bandar\s+udara|gerbang|pemeriksaan\s+keamanan|imigrasi)\b/i,
    ],
  },
  {
    venueId: "larkspur_air",
    regexes: [
      /\b(?:flight|plane|airplane|seat|cabin|overhead\s+bin|larkspur)\b/i,
      /\b(?:pesawat|penerbangan|kabin|maskapai)\b/i,
      /\bLK-?\d+\b/i,
    ],
  },
  {
    venueId: "windbell_grand",
    regexes: [/\b(?:hotel|room|lobby|shuttle|concierge|windbell)\b/i, /\b(?:kamar|lobi|resepsionis|penginapan)\b/i],
  },
];

export function parseVoiceReport(transcript, { today = new Date() } = {}) {
  const raw = String(transcript ?? "").trim();
  const cleanTranscript = sanitizeOutboundQuery({ keywords: raw }).sanitizedFields?.keywords ?? "";
  const lower = cleanTranscript.toLowerCase();

  let category = "other";
  for (const rule of COMPILED_CATEGORIES) {
    if (rule.regexes.some((re) => re.test(lower))) {
      category = rule.category;
      break;
    }
  }

  // "kacamata hitam" is the name of sunglasses, not a color.
  const colorText = lower.replace(/\bkacamata\s+hitam\b/g, "kacamata");
  let color = "";
  for (const entry of COMPILED_COLORS) {
    if (entry.regex.test(colorText)) {
      color = entry.value;
      break;
    }
  }

  const foundKeywords = [];
  for (const entry of COMPILED_KEYWORDS) {
    if (entry.regex.test(lower) && !foundKeywords.includes(entry.keyword)) {
      foundKeywords.push(entry.keyword);
    }
  }

  // Read from the PII-stripped transcript so dateText can never echo stripped data.
  const spoken = parseSpokenDate(cleanTranscript, today);
  const venueHints = VENUE_HINTS.filter((h) => h.regexes.some((re) => re.test(cleanTranscript))).map(
    (h) => h.venueId
  );

  return {
    transcript: cleanTranscript,
    category,
    color,
    keywords: foundKeywords.slice(0, 4).join(" "),
    date: spoken.iso,
    dateText: spoken.matchedText,
    dateRule: spoken.rule,
    venueHints,
  };
}

const CATEGORY_PHRASES = Object.freeze({
  backpack: "a backpack",
  luggage: "a piece of luggage",
  electronics: "an electronic item",
  wallet: "a wallet",
  documents: "a document",
  accessory: "an accessory",
  clothing: "a clothing item",
});

/** Natural phrase for a bot reply ("Got it — a piece of luggage."). */
export function describeCategory(category) {
  return CATEGORY_PHRASES[category] || "an item";
}
