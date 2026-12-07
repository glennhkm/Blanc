// Pure view-model for the Privacy X-Ray panel (no DOM).
// Everything is copied through a whitelist: the panel can show WHICH private fields exist,
// WHAT text left the browser, and WHO was contacted, but never a private value.

import { processingLabel } from "./speech-config.js";
import { MAX_CONSENT_CHARS } from "../protocol/privacy-guard.js";

export const MAX_CONTACT_LOG = 50;

const VAULT_FIELDS = Object.freeze([
  ["fullName", "Full name"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["idNumber", "ID / passport number"],
  ["secretDetails", "Secret detail about the item"],
]);

const STRIPPED_LABELS = Object.freeze({
  email: "email removed",
  phone: "phone removed",
  id_number: "ID number removed",
});

const CONTACT_ACTIONS = new Set(["search_lost_items", "claim_lost_item", "ask_partner"]);

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const shortString = (v, max) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);

function buildVault(snapshot) {
  const fields = isObject(snapshot?.fields) ? snapshot.fields : {};
  const list = VAULT_FIELDS.map(([key, label]) => ({ key, label, held: Boolean(fields[key]) }));
  return {
    policy: "deny-by-default",
    heldCount: list.filter((f) => f.held).length,
    fields: list,
  };
}

function buildOutbound(preview) {
  if (!isObject(preview) || typeof preview.outboundText !== "string" || !preview.outboundText) return null;
  const text = preview.outboundText;
  const charCount = Number.isInteger(preview.charCount) ? preview.charCount : text.length;
  const types = Array.isArray(preview.strippedTypes) ? preview.strippedTypes : [];
  return {
    text,
    charCount,
    limit: MAX_CONSENT_CHARS,
    withinLimit: charCount <= MAX_CONSENT_CHARS,
    stripped: types.filter((t) => Object.hasOwn(STRIPPED_LABELS, t)).map((t) => STRIPPED_LABELS[t]),
  };
}

function buildContacts(log) {
  if (!Array.isArray(log)) return [];
  const clean = [];
  for (const entry of log) {
    if (!isObject(entry) || !CONTACT_ACTIONS.has(entry.action)) continue;
    const host = shortString(entry.host, 255);
    const at = shortString(entry.at, 40);
    if (!host || !at) continue;
    clean.push({
      host,
      at,
      action: entry.action,
      requestChars: Number.isInteger(entry.requestChars) && entry.requestChars >= 0 ? entry.requestChars : 0,
      personalDataSent: "none",
    });
  }
  return clean.slice(-MAX_CONTACT_LOG).reverse();
}

function buildReceipts(receipts) {
  if (!Array.isArray(receipts)) return [];
  const out = [];
  for (const r of receipts) {
    if (!isObject(r)) continue;
    const claimCode = shortString(r.claimCode, 40);
    if (!claimCode) continue;
    const valid = r.integrityValid ?? r.signatureValid;
    out.push({
      claimCode,
      venueName: shortString(r.venueName, 80) || "Venue",
      integrity: valid === true ? "verified" : "not verified",
    });
  }
  return out;
}

/**
 * @param {object} state BlancStore.getState() (outboundPreview may be null before any search)
 * @param {Array<{host, at, action, requestChars}>} contactLog oldest first
 */
function buildSpeech(where) {
  return where === "on-device" || where === "service" ? { where, label: processingLabel(where) } : null;
}

// Who reads the conversation text: the AI model in use (demo router or the visitor's own provider).
function buildAi(ai) {
  if (!isObject(ai) || typeof ai.label !== "string") return null;
  const label = ai.label.trim().slice(0, 80);
  return label ? { label } : null;
}

export function buildXrayModel(state, contactLog, ai = null) {
  const s = isObject(state) ? state : {};
  return {
    ai: buildAi(ai),
    speech: buildSpeech(s.speechProcessing),
    vault: buildVault(s.privacyVault),
    outbound: buildOutbound(s.outboundPreview),
    contacts: buildContacts(contactLog),
    receipts: buildReceipts(s.receipts),
  };
}
