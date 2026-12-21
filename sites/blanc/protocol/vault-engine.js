// Deterministic Blanc Vault Protocol v1 core engine.
// Runs identically in Node.js 22+ and modern browsers with zero dependencies.

export const MAX_CHALLENGE_ATTEMPTS = 3;
export const MAX_ANSWER_CHARS = 160;
export const MAX_ANSWER_TOKENS = 24;
// One attempt is one guess. Words that are neither everyday filler nor in the venue's own record of
// the item are treated as further guesses; an answer may carry this many before it counts as a list.
export const MAX_UNRECOGNIZED_WORDS = 1;

// Blind matching is tiered. Exact attributes and a found date soon after the loss can be
// "high"; a near miss (a shade of the same color family, a category travelers often confuse,
// an item handed in long after) is only ever "possible". Replies are ranked and capped, so
// widening never lists a vault.
//
// The query date is when the traveler LOST it; the vault holds when staff FOUND it. An item
// cannot be found before it was lost, so only DATE_TOLERANCE_DAYS of slack (a misremembered
// day) is allowed before the loss date. After it there is no limit: the venue's retention
// period already decides what is still in the vault.
export const DATE_TOLERANCE_DAYS = 2;
export const DATE_HIGH_AFTER_DAYS = 7;
export const MAX_SEARCH_CANDIDATES = 5;

// Shade → family. A shade may sit in two families ("tan" is beige and brown).
const COLOR_FAMILIES = Object.freeze({
  gray: ["gray", "grey", "charcoal", "graphite", "slate", "ash", "gunmetal"],
  black: ["black", "obsidian", "onyx", "jet", "ebony"],
  white: ["white", "ivory", "cream", "pearl", "offwhite"],
  beige: ["beige", "tan", "cream", "khaki", "sand", "camel", "taupe"],
  brown: ["brown", "tan", "camel", "cognac", "chocolate", "chestnut", "tortoiseshell", "mocha", "coffee"],
  red: ["red", "burgundy", "maroon", "crimson", "wine", "scarlet", "cherry"],
  pink: ["pink", "rose", "blush", "fuchsia", "magenta", "salmon"],
  orange: ["orange", "rust", "coral", "amber", "peach", "terracotta"],
  yellow: ["yellow", "mustard", "lemon", "amber"],
  gold: ["gold", "golden", "brass"],
  silver: ["silver", "steel", "chrome", "platinum", "metallic"],
  green: ["green", "emerald", "olive", "lime", "mint", "sage", "teal", "khaki"],
  blue: ["blue", "navy", "cobalt", "azure", "sky", "teal", "denim", "indigo", "turquoise"],
  purple: ["purple", "violet", "lilac", "lavender", "plum", "mauve", "indigo"],
});

const FAMILIES_BY_SHADE = (() => {
  const map = new Map();
  for (const [family, shades] of Object.entries(COLOR_FAMILIES)) {
    for (const shade of shades) map.set(shade, [...(map.get(shade) || []), family]);
  }
  return map;
})();

// Categories travelers and staff often file differently: a duffel is a backpack to one and
// luggage to the other; a passport wallet is a wallet or a document; a scarf is clothing or
// an accessory. Only these pairs widen; electronics and "other" never do.
const RELATED_CATEGORIES = Object.freeze({
  backpack: ["luggage"],
  luggage: ["backpack"],
  wallet: ["documents"],
  documents: ["wallet"],
  clothing: ["accessory"],
  accessory: ["clothing"],
});

// Everyday words an honest sentence may add. No color, animal, place, number or object belongs here:
// anything that could itself be an answer must count as a guess.
const FILLER_WORDS = new Set(
  (
    "a an the this that these those there here it its i im ive id me my mine we our you your he she his her they their them " +
    "is was are were be been being am isn wasn s t m ve re d ll " +
    "has have had having do does did got get put think thought believe know remember guess sure say says said see seen " +
    "and or but with without of on in at to from for by as into onto inside outside under over near around between next " +
    "very really just only also maybe probably about like some any one kind sort type looks look looking looked " +
    "small little tiny big large old new nice yes no not please should would could will can so because if then which what " +
    "called named written says reads shows showing made attached bought given gave using used"
  ).split(" ")
);

const CLAIM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const RECEIPT_PAYLOAD_KEYS = [
  "claimCode",
  "candidateId",
  "venueId",
  "venueName",
  "pickupDesk",
  "pickupHours",
  "issuedAt",
];

export function normalizeText(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function parseIsoDateUtc(dateStr) {
  if (!dateStr || typeof dateStr !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms);
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return ms;
}

/** Days from dateB to dateA (positive when dateA is later), or null for an invalid date. */
function daysBetween(dateA, dateB) {
  const a = parseIsoDateUtc(dateA);
  const b = parseIsoDateUtc(dateB);
  if (a === null || b === null) return null;
  return (a - b) / (24 * 60 * 60 * 1000);
}

function tokenize(value) {
  const norm = normalizeText(value);
  return norm ? norm.split(" ") : [];
}

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** The color families a color phrase belongs to ("navy" → ["blue"], "tan" → ["beige", "brown"]). */
export function colorFamiliesOf(value) {
  const families = new Set();
  for (const token of tokenize(value)) {
    for (const family of FAMILIES_BY_SHADE.get(token) || []) families.add(family);
  }
  return [...families];
}

/** Categories one search reads: the asked category first, then those travelers confuse it with. */
export function searchCategoriesFor(category) {
  const cat = normalizeText(category);
  if (!cat) return [];
  return [cat, ...(RELATED_CATEGORIES[cat] || [])];
}

function compareMatches(a, b) {
  return (
    Number(b.high) - Number(a.high) ||
    Number(b.exactColor) - Number(a.exactColor) ||
    Number(b.exactCategory) - Number(a.exactCategory) ||
    Number(a.outerDate) - Number(b.outerDate) ||
    b.keywordOverlap - a.keywordOverlap ||
    a.dayGap - b.dayGap ||
    (a.candidateId < b.candidateId ? -1 : a.candidateId > b.candidateId ? 1 : 0)
  );
}

export function searchVault(items, query) {
  if (!Array.isArray(items) || !query || typeof query !== "object") {
    return { matched: false, candidateCount: 0, candidates: [] };
  }

  const categories = searchCategoriesFor(query.category);
  if (categories.length === 0) {
    return { matched: false, candidateCount: 0, candidates: [] };
  }
  const [targetCategory] = categories;

  const targetColorTokens = tokenize(query.color);
  const targetFamilies = new Set(colorFamiliesOf(query.color));
  const targetKeywords = tokenize(query.keywords);

  const matches = [];

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const itemCategory = normalizeText(item.category);
    if (!categories.includes(itemCategory)) continue;

    const itemColorList = Array.isArray(item.colors) ? item.colors : [];
    const itemColors = new Set(itemColorList.flatMap(tokenize));
    const exactColor = targetColorTokens.some((tok) => itemColors.has(tok));
    const familyColor =
      !exactColor && itemColorList.some((c) => colorFamiliesOf(c).some((f) => targetFamilies.has(f)));
    if (!exactColor && !familyColor) continue;

    let dayGap = 0;
    let outerDate = false;
    if (query.date) {
      const foundAfterLoss = daysBetween(item.foundDate, query.date);
      if (foundAfterLoss === null || foundAfterLoss < -DATE_TOLERANCE_DAYS) continue;
      dayGap = Math.abs(foundAfterLoss);
      outerDate = foundAfterLoss > DATE_HIGH_AFTER_DAYS;
    }

    const itemKeywords = new Set((Array.isArray(item.keywords) ? item.keywords : []).flatMap(tokenize));
    const keywordOverlap = targetKeywords.filter((k) => itemKeywords.has(k)).length;
    const exactCategory = itemCategory === targetCategory;
    const high = exactCategory && exactColor && !outerDate && keywordOverlap > 0;

    matches.push({ item, candidateId: String(item.candidateId), high, exactColor, exactCategory, outerDate, keywordOverlap, dayGap });
  }

  // Strictly return ONLY blind public fields — never secrets or internal notes.
  const candidates = matches
    .sort(compareMatches)
    .slice(0, MAX_SEARCH_CANDIDATES)
    .map(({ item, high }) => ({
      candidateId: String(item.candidateId),
      venueDesk: String(item.venueDesk),
      foundDate: String(item.foundDate),
      matchConfidence: high ? "high" : "possible",
      challengePrompt: String(item.challengePrompt),
    }));

  return {
    matched: candidates.length > 0,
    candidateCount: candidates.length,
    candidates,
  };
}

function generateClaimCode(candidateId) {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  let suffix = "";
  for (const b of bytes) {
    suffix += CLAIM_ALPHABET[b % CLAIM_ALPHABET.length];
  }
  const cleanId = String(candidateId).toUpperCase().replace(/[^A-Z0-9-]/g, "");
  return `BLC-${cleanId}-${suffix}`;
}

/** How many answer words are neither filler nor anywhere in the venue's own record of the item. */
function unrecognizedWords(item, answerTokens) {
  const groups = Array.isArray(item.secretTokenGroups) ? item.secretTokenGroups : [];
  const record = new Set(
    [item.challengePrompt, item.title, item.category, item.internalDescription, item.colors, item.keywords, groups]
      .flat(Infinity)
      .flatMap(tokenize)
  );
  // When the answer is itself a color, every other color is a rival guess, even the item's own.
  const secret = new Set(groups.flat(Infinity).flatMap(tokenize));
  // Only a group's first word says what is asked: "compass, rose" asks for a shape, not a color.
  const asksForColor = groups.some((g) => Array.isArray(g) && tokenize(g[0]).some((tok) => FAMILIES_BY_SHADE.has(tok)));
  const isGuess = (tok) => !record.has(tok) || (asksForColor && FAMILIES_BY_SHADE.has(tok) && !secret.has(tok));
  return [...answerTokens].filter((tok) => !FILLER_WORDS.has(tok) && isGuess(tok)).length;
}

export function verifyChallenge(item, submittedAnswer, attemptState) {
  if (!item || typeof item !== "object" || !attemptState || typeof attemptState !== "object") {
    return {
      ok: false,
      locked: false,
      attemptsRemaining: 0,
      reason: "Invalid verification request.",
    };
  }

  if (!Number.isInteger(attemptState.attempts) || attemptState.attempts < 0) {
    attemptState.attempts = 0;
  }

  if (attemptState.locked || attemptState.attempts >= MAX_CHALLENGE_ATTEMPTS) {
    attemptState.locked = true;
    return {
      ok: false,
      locked: true,
      attemptsRemaining: 0,
      reason: `Verification locked after ${MAX_CHALLENGE_ATTEMPTS} failed attempts. Please visit the venue desk in person with photo ID.`,
    };
  }

  const rawTrimmed = String(submittedAnswer ?? "").trim();
  if (rawTrimmed.length > MAX_ANSWER_CHARS) {
    return {
      ok: false,
      locked: false,
      attemptsRemaining: MAX_CHALLENGE_ATTEMPTS - attemptState.attempts,
      reason: `Answer is too long. Please give a concise answer (max ${MAX_ANSWER_TOKENS} words / ${MAX_ANSWER_CHARS} characters).`,
    };
  }

  const normalized = normalizeText(rawTrimmed);
  if (!normalized) {
    return {
      ok: false,
      locked: false,
      attemptsRemaining: MAX_CHALLENGE_ATTEMPTS - attemptState.attempts,
      reason: "Please enter an answer to the secret verification question.",
    };
  }

  const tokens = normalized.split(" ");
  if (tokens.length > MAX_ANSWER_TOKENS) {
    return {
      ok: false,
      locked: false,
      attemptsRemaining: MAX_CHALLENGE_ATTEMPTS - attemptState.attempts,
      reason: `Answer is too long. Please give a concise answer (max ${MAX_ANSWER_TOKENS} words / ${MAX_ANSWER_CHARS} characters).`,
    };
  }

  const answerTokens = new Set(tokens);
  const groups = Array.isArray(item.secretTokenGroups) ? item.secretTokenGroups : [];
  const allGroupsMatched =
    groups.length > 0 &&
    groups.every(
      (group) =>
        Array.isArray(group) &&
        group.some((synonym) => {
          const synNorm = normalizeText(synonym);
          if (!synNorm) return false;
          return synNorm.includes(" ")
            ? ` ${normalized} `.includes(` ${synNorm} `)
            : answerTokens.has(synNorm);
        })
    );

  // A list of alternatives is refused exactly like a wrong answer (same reply, same cost), so the reply
  // never hints that one of the listed words was right.
  if (allGroupsMatched && unrecognizedWords(item, answerTokens) <= MAX_UNRECOGNIZED_WORDS) {
    return {
      ok: true,
      locked: false,
      attemptsRemaining: MAX_CHALLENGE_ATTEMPTS - attemptState.attempts,
      claimCode: generateClaimCode(item.candidateId),
    };
  }

  attemptState.attempts += 1;
  const remaining = Math.max(0, MAX_CHALLENGE_ATTEMPTS - attemptState.attempts);
  if (remaining === 0) {
    attemptState.locked = true;
  }

  return {
    ok: false,
    locked: attemptState.locked,
    attemptsRemaining: remaining,
    reason: attemptState.locked
      ? `That detail does not match our vault record. Verification is now locked after ${MAX_CHALLENGE_ATTEMPTS} attempts.`
      : `That detail does not match our vault record. Give one short answer, only the detail asked for. ${remaining} attempt(s) remaining.`,
  };
}

function canonicalPayload(details) {
  return {
    claimCode: String(details.claimCode),
    candidateId: String(details.candidateId),
    venueId: String(details.venueId),
    venueName: String(details.venueName),
    pickupDesk: String(details.pickupDesk),
    pickupHours: String(details.pickupHours),
    issuedAt: String(details.issuedAt || new Date().toISOString()),
  };
}

async function sha256Hex(text) {
  const encoded = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function createClaimReceipt(details) {
  const payload = canonicalPayload(details);
  const receiptHash = await sha256Hex(JSON.stringify(payload));
  return {
    version: 1,
    payload,
    receiptHash,
  };
}

export async function verifyClaimReceipt(receipt) {
  if (
    !receipt ||
    typeof receipt !== "object" ||
    receipt.version !== 1 ||
    !isPlainObject(receipt.payload) ||
    typeof receipt.receiptHash !== "string" ||
    !receipt.receiptHash
  ) {
    return { valid: false, expectedHash: "", actualHash: "" };
  }

  const keys = Object.keys(receipt.payload);
  if (
    keys.length !== RECEIPT_PAYLOAD_KEYS.length ||
    !RECEIPT_PAYLOAD_KEYS.every((k) => Object.prototype.hasOwnProperty.call(receipt.payload, k))
  ) {
    return { valid: false, expectedHash: "", actualHash: receipt.receiptHash };
  }

  const payload = {};
  for (const k of RECEIPT_PAYLOAD_KEYS) {
    const val = receipt.payload[k];
    if (typeof val !== "string" || val.trim().length === 0) {
      return { valid: false, expectedHash: "", actualHash: receipt.receiptHash };
    }
    payload[k] = val;
  }

  const expectedHash = await sha256Hex(JSON.stringify(payload));
  const actualHash = receipt.receiptHash;
  return {
    valid: expectedHash === actualHash,
    expectedHash,
    actualHash,
  };
}
