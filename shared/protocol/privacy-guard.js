// Browser-local private context (sly_data) guard and outbound consent-card sanitizer.
// Ensures no PII leaves the browser during blind searches and requests stay <= 140 chars.

export const MAX_CONSENT_CHARS = 140;

const EMAIL_RE = /\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,24}\b/g;
const ID_RE =
  /\b(?:passport|id|nik|ktp)(?:\s{1,4}number)?[\s:#-]{0,6}(?:[A-Z]{1,2}\d{6,9}|\d{8,19})\b|\b[A-Z]{1,2}\d{6,9}\b|(?<!\+)\b\d{10,19}\b/gi;
const PHONE_RE = /(?<!\d)(?!\d{4}-\d{2}-\d{2}\b)(?:\+?\d|\(\d)(?:[\s\-()]{0,3}\d){6,14}\b/g;

// Order matters: email first, then id_number (before phone so numeric IDs are classified as IDs).
const PII_RULES = [
  {
    type: "email",
    regex: EMAIL_RE,
    guard: (text) => text.includes("@"),
  },
  {
    type: "id_number",
    regex: ID_RE,
  },
  {
    type: "phone",
    regex: PHONE_RE,
  },
];

function asPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function stripPii(value, strippedTypesSet) {
  let clean = String(value ?? "");
  if (!clean) return "";

  for (const rule of PII_RULES) {
    if (rule.guard && !rule.guard(clean)) continue;
    const next = clean.replace(rule.regex, " ");
    if (next !== clean) {
      strippedTypesSet.add(rule.type);
      clean = next;
    }
  }

  return clean.replace(/\s+/g, " ").trim();
}

export function createPrivateVault(initial = {}) {
  const init = asPlainObject(initial);
  const store = {
    fullName: String(init.fullName ?? "").trim(),
    email: String(init.email ?? "").trim(),
    phone: String(init.phone ?? "").trim(),
    idNumber: String(init.idNumber ?? "").trim(),
    secretDetails: String(init.secretDetails ?? "").trim(),
  };

  return {
    update(patch = {}) {
      const safePatch = asPlainObject(patch);
      for (const key of Object.keys(store)) {
        if (Object.hasOwn(safePatch, key)) {
          store[key] = String(safePatch[key] ?? "").trim();
        }
      }
      return this.snapshot();
    },
    clear() {
      for (const key of Object.keys(store)) {
        store[key] = "";
      }
      return this.snapshot();
    },
    // Frozen copy for the runtime's private context (sly_data). The runtime keeps it out of
    // LLM prompts and forwards nothing to peers unless a network's `allow` block says so.
    exportForSlyData() {
      const out = {};
      for (const [key, value] of Object.entries(store)) if (value) out[key] = value;
      return Object.freeze(out);
    },
    // The owner's own secret detail, so they can answer a venue's question themselves.
    // Render it only on the owner's origin; never put it in outbound args or partner calls.
    ownerNote() {
      return store.secretDetails;
    },
    // Masked status only — safe to render in the Privacy X-Ray panel or logs.
    snapshot() {
      const fields = {
        fullName: Boolean(store.fullName),
        email: Boolean(store.email),
        phone: Boolean(store.phone),
        idNumber: Boolean(store.idNumber),
        secretDetails: Boolean(store.secretDetails),
      };
      const lockedFieldCount = Object.values(fields).filter(Boolean).length;
      return {
        policy: "deny-by-default",
        forwardedToPeers: [],
        lockedFieldCount,
        fields,
      };
    },
  };
}

export function sanitizeOutboundQuery(input = {}) {
  const { category = "", color = "", date = "", keywords = "" } = asPlainObject(input);
  const strippedTypesSet = new Set();

  const cleanColor = stripPii(color, strippedTypesSet);
  const cleanCategory = stripPii(category, strippedTypesSet);
  const cleanDate = stripPii(date, strippedTypesSet);
  const cleanKeywords = stripPii(keywords, strippedTypesSet);

  const parts = [];
  const itemLabel = [cleanColor, cleanCategory].filter(Boolean).join(" ");
  if (itemLabel) parts.push(`Check lost ${itemLabel}`);
  if (cleanDate) parts.push(`around ${cleanDate}`);
  if (cleanKeywords) parts.push(`(${cleanKeywords})`);

  let outboundText = parts.join(" ").replace(/\s+/g, " ").trim();
  if (outboundText.length > MAX_CONSENT_CHARS) {
    const truncated = outboundText
      .slice(0, MAX_CONSENT_CHARS - 1)
      .replace(/[\uD800-\uDBFF]$/, "")
      .trimEnd();
    outboundText = `${truncated}…`;
  }

  return {
    outboundText,
    charCount: outboundText.length,
    strippedTypes: Array.from(strippedTypesSet),
    withinConsentLimit: outboundText.length <= MAX_CONSENT_CHARS,
    sanitizedFields: {
      category: cleanCategory,
      color: cleanColor,
      date: cleanDate,
      keywords: cleanKeywords,
    },
  };
}
