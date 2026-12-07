// Deterministic Blanc Vault Protocol v1 core engine.
// Runs identically in Node.js 22+ and modern browsers with zero dependencies.

export const MAX_CHALLENGE_ATTEMPTS = 3;
export const MAX_ANSWER_CHARS = 160;
export const MAX_ANSWER_TOKENS = 24;

const DATE_TOLERANCE_DAYS = 2;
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

function daysApart(dateA, dateB) {
  const a = parseIsoDateUtc(dateA);
  const b = parseIsoDateUtc(dateB);
  if (a === null || b === null) return null;
  return Math.abs(a - b) / (24 * 60 * 60 * 1000);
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

export function searchVault(items, query) {
  if (!Array.isArray(items) || !query || typeof query !== "object") {
    return { matched: false, candidateCount: 0, candidates: [] };
  }

  const targetCategory = normalizeText(query.category);
  if (!targetCategory) {
    return { matched: false, candidateCount: 0, candidates: [] };
  }

  const targetColorTokens = tokenize(query.color);
  const targetKeywords = tokenize(query.keywords);

  const candidates = [];

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    if (normalizeText(item.category) !== targetCategory) continue;

    const itemColors = new Set((Array.isArray(item.colors) ? item.colors : []).flatMap(tokenize));
    const colorMatches =
      targetColorTokens.length > 0 &&
      targetColorTokens.some((tok) => itemColors.has(tok));
    if (!colorMatches) continue;

    if (query.date) {
      const diff = daysApart(item.foundDate, query.date);
      if (diff === null || diff > DATE_TOLERANCE_DAYS) continue;
    }

    const itemKeywords = new Set(
      (Array.isArray(item.keywords) ? item.keywords : []).flatMap(tokenize)
    );
    const keywordOverlap = targetKeywords.filter((k) => itemKeywords.has(k)).length;
    const matchConfidence = keywordOverlap > 0 ? "high" : "possible";

    // Strictly return ONLY blind public fields — never secrets or internal notes.
    candidates.push({
      candidateId: String(item.candidateId),
      venueDesk: String(item.venueDesk),
      foundDate: String(item.foundDate),
      matchConfidence,
      challengePrompt: String(item.challengePrompt),
    });
  }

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

  if (allGroupsMatched) {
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
      : `That detail does not match our vault record. ${remaining} attempt(s) remaining.`,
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
