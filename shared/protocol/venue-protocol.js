// venue-protocol.js: "Join with two actions", the contract between Blanc and a venue, as data.
// One source for the hub's "For venues" dialog, the /join/ page, /join/venue-protocol-v1.json and the
// "Check my venue" self-check. Tests hold every rule here to the real venue kit and vault engine.
// Origins are the local profile; scripts/package-dist.mjs rewrites them for production.

import { SEARCH_LOST_ITEMS_SCHEMA, CLAIM_LOST_ITEM_SCHEMA } from "./schema.js";
import { BLANC_ORIGIN } from "./route-venues.js";

export const PROTOCOL_VERSION = "blanc-venue/1";

/** Join requests are GitHub issues on Blanc's public repository, from this issue form. */
export const BLANC_REPO = "https://github.com/glennhkm/Blanc";
export const JOIN_TEMPLATE = "join-venue.yml";

/** The only candidate fields Blanc keeps from a reply, with their maximum lengths. */
export const CANDIDATE_LIMITS = Object.freeze({
  candidateId: 32,
  venueDesk: 120,
  foundDate: 32,
  matchConfidence: 32,
  challengePrompt: 200,
});

export const MAX_CANDIDATES = 5;

/** Fields that must never appear in a search reply: item secrets, staff notes, claimant data. */
export const FORBIDDEN_FIELDS = Object.freeze([
  "secretAnswer",
  "secretAnswers",
  "secretTokenGroups",
  "secret_groups",
  "answer",
  "internalNotes",
  "notes",
  "storageLocation",
  "claimantName",
  "claimantContact",
  "email",
  "phone",
]);

const REPLY_KEYS = Object.freeze(["ok", "venueId", "venueName", "pickupDesk", "pickupHours", "matched", "candidateCount", "candidates"]);

export const REQUIRED_ACTIONS = Object.freeze([
  Object.freeze({
    name: "search_lost_items",
    effect: "read",
    callers: "any",
    confirmsInWindow: false,
    inputSchema: SEARCH_LOST_ITEMS_SCHEMA,
    summary: "Blind search. Open to any caller because it returns only five non-sensitive fields per candidate.",
  }),
  Object.freeze({
    name: "claim_lost_item",
    effect: "irreversible",
    callers: "blanc",
    confirmsInWindow: true,
    inputSchema: CLAIM_LOST_ITEM_SCHEMA,
    summary:
      "Opens the venue's own window. The traveler answers the challenge and types their name and contact there. Only Blanc's exact origin may call it.",
  }),
]);

export const CLAIM_RULES = Object.freeze([
  "The challenge answer is checked by the venue's code, never by a model.",
  "Three wrong answers lock the item.",
  "The traveler types name and contact only inside the venue's window.",
  "The reply carries only a claim code, the pickup desk and hours, and a SHA-256 integrity digest of the receipt.",
]);

export const PRIVACY_RULES = Object.freeze([
  "Blanc sends at most 140 characters per search, with personal details stripped in the browser.",
  "Blanc asks the traveler before any venue is searched.",
  "Blanc keeps only the five candidate fields and drops everything else.",
]);

export const JOIN_STEPS = Object.freeze([
  Object.freeze({
    title: "Register the two actions",
    body: "Add bridge/bridge-actions.js and bridge/agent-manifest.json as below. The official build copies action-bridge.html next to them.",
  }),
  Object.freeze({
    title: "Keep the vault on your server",
    body: "Your search answers from your own data and returns only the five candidate fields. Your claim window checks the answer in code.",
  }),
  Object.freeze({
    title: "Run Check my venue",
    body: "Paste your site's address on this page. It calls your bridge the way Blanc does and lists anything that would stop Blanc from using it.",
  }),
  Object.freeze({
    title: "Ask to be added",
    body: "When every step passes, press Request to join. It opens a pre-filled issue in Blanc's public repository. Blanc checks only the venues on its route list, a closed list by design, and adds a venue after a review.",
  }),
]);

export const JOIN_SNIPPET = `// bridge/bridge-actions.js: the two actions Blanc calls on your site.
import { SEARCH_LOST_ITEMS_SCHEMA, CLAIM_LOST_ITEM_SCHEMA } from "../protocol/schema.js";
import { searchMyVault, openMyClaimWindow } from "../my-desk.js";

const BLANC = "${BLANC_ORIGIN}";

export function registerActions(actions) {
  actions.register({
    name: "search_lost_items",
    description: "Blind-search this venue's lost-and-found vault. Returns only candidateId, venueDesk, foundDate, matchConfidence and challengePrompt.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: SEARCH_LOST_ITEMS_SCHEMA,
    // Resolve to { ok: true, venueId, matched, candidates: [...] }
    execute: (args) => searchMyVault(args),
  });
  actions.register({
    name: "claim_lost_item",
    description: "Open this venue's own window to verify ownership. Returns a claim code and receipt digest only.",
    effect: "irreversible",
    availability: "bridge",
    callerOrigins: [BLANC],
    confirmsInWindow: true,
    inputSchema: CLAIM_LOST_ITEM_SCHEMA,
    // Resolve to { ok: true, claimCode, pickupDesk, pickupHours, receiptHash } or { ok: false, reason }
    execute: (args, context) => openMyClaimWindow(args.candidateId, context),
  });
}`;

export const BRIDGE_MANIFEST_SNIPPET = `{
  "networks": [{ "name": "your_vault" }],
  "actions": { "version": 1, "module": "./bridge-actions.js" }
}`;

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Checks registered action definitions (what a venue passes to actions.register) against the protocol.
 * @returns {string[]} problems; empty when the venue satisfies the protocol
 */
export function checkActionDefinitions(defs, { blancOrigin = BLANC_ORIGIN } = {}) {
  const list = Array.isArray(defs) ? defs : [];
  const problems = [];
  for (const rule of REQUIRED_ACTIONS) {
    const def = list.find((d) => isPlainObject(d) && d.name === rule.name);
    if (!def) {
      problems.push(`${rule.name} is missing.`);
      continue;
    }
    if (def.effect !== rule.effect) problems.push(`${rule.name} must have effect "${rule.effect}".`);
    if (def.availability !== "bridge") problems.push(`${rule.name} must have availability "bridge".`);
    if (def.inputSchema !== rule.inputSchema && JSON.stringify(def.inputSchema) !== JSON.stringify(rule.inputSchema)) {
      problems.push(`${rule.name} must use the protocol's input schema.`);
    }
    if (typeof def.execute !== "function") problems.push(`${rule.name} needs an execute function.`);
    const origins = Array.isArray(def.callerOrigins) ? def.callerOrigins : [];
    if (rule.callers === "any" && !(origins.length === 1 && origins[0] === "*")) {
      problems.push(`${rule.name} must allow any caller with callerOrigins ["*"].`);
    }
    if (rule.callers === "blanc") {
      if (origins.length !== 1 || origins[0] !== blancOrigin) {
        problems.push(`${rule.name} must list exactly Blanc's origin (${blancOrigin}) in callerOrigins, never "*".`);
      }
      if (def.confirmsInWindow !== true) problems.push(`${rule.name} must set confirmsInWindow: true.`);
    }
  }
  return problems;
}

/**
 * Checks the catalog a venue bridge returns to Blanc's origin.
 * @returns {string[]} problems
 */
export function checkCatalog(catalog) {
  if (!Array.isArray(catalog)) return ["The bridge did not return an action list."];
  const problems = [];
  for (const rule of REQUIRED_ACTIONS) {
    const entry = catalog.find((d) => isPlainObject(d) && d.name === rule.name);
    if (!entry) {
      problems.push(
        rule.callers === "blanc"
          ? `${rule.name} is not offered to Blanc's origin. Add it, with Blanc's exact origin in callerOrigins.`
          : `${rule.name} is not offered to Blanc's origin.`
      );
      continue;
    }
    if (entry.effect !== rule.effect) problems.push(`${rule.name} must have effect "${rule.effect}".`);
  }
  return problems;
}

function forbiddenKeysIn(obj, where) {
  return Object.keys(obj)
    .filter((k) => FORBIDDEN_FIELDS.includes(k))
    .map((k) => `${where} carries "${k}", which must never leave the venue.`);
}

/**
 * Checks one search_lost_items reply the way Blanc reads it, and stricter: extra fields are flagged.
 * @returns {string[]} problems
 */
export function checkSearchReply(reply) {
  if (!isPlainObject(reply)) return ["The reply must be an object."];
  if (reply.ok !== true) {
    const why = typeof reply.reason === "string" && reply.reason.trim() ? ` Reason given: ${reply.reason.trim().slice(0, 160)}` : "";
    return [`The reply must have ok: true.${why}`];
  }
  const problems = [...forbiddenKeysIn(reply, "The reply")];
  for (const k of Object.keys(reply)) {
    if (!REPLY_KEYS.includes(k) && !FORBIDDEN_FIELDS.includes(k)) problems.push(`The reply has an unknown field "${k}"; Blanc drops it.`);
  }
  if (typeof reply.venueId !== "string" || !reply.venueId.trim()) problems.push("The reply must name its venueId.");
  if (typeof reply.matched !== "boolean") problems.push("matched must be true or false.");
  const candidates = reply.candidates;
  if (candidates !== undefined && !Array.isArray(candidates)) problems.push("candidates must be a list.");
  const list = Array.isArray(candidates) ? candidates : [];
  if (list.length > MAX_CANDIDATES) problems.push(`Send at most ${MAX_CANDIDATES} candidates; Blanc ignores the rest.`);
  let valid = 0;
  list.forEach((c, i) => {
    const where = `Candidate ${i + 1}`;
    if (!isPlainObject(c)) {
      problems.push(`${where} must be an object.`);
      return;
    }
    problems.push(...forbiddenKeysIn(c, where));
    for (const k of Object.keys(c)) {
      if (!(k in CANDIDATE_LIMITS) && !FORBIDDEN_FIELDS.includes(k)) problems.push(`${where} has an extra field "${k}"; only the five protocol fields are allowed.`);
    }
    let ok = true;
    for (const [k, max] of Object.entries(CANDIDATE_LIMITS)) {
      const v = c[k];
      if (typeof v !== "string" || !v.trim()) {
        problems.push(`${where} needs ${k} as a non-empty string.`);
        ok = false;
      } else if (v.trim().length > max) {
        problems.push(`${where} ${k} is longer than ${max} characters.`);
        ok = false;
      }
    }
    if (ok) valid += 1;
  });
  if (reply.matched === true && valid === 0) problems.push("matched is true but the reply has no valid candidates.");
  return problems;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Turns what a visitor pastes into a venue origin and its bridge page.
 * @param {string} input
 * @param {{ allowLoopbackHttp?: boolean }} [options] plain http only for loopback, and only when Blanc itself runs locally
 */
export function normalizeVenueUrl(input, { allowLoopbackHttp = false } = {}) {
  const raw = typeof input === "string" ? input.trim() : "";
  if (!raw) return { ok: false, reason: "Enter your site's address." };
  if (raw.length > 300) return { ok: false, reason: "That address is too long." };
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[^/]+:\d+(\/|$)/.test(raw) ? raw : `https://${raw}`;
  let url;
  try {
    url = new URL(withScheme);
  } catch {
    return { ok: false, reason: "That is not a web address." };
  }
  if (url.username || url.password) return { ok: false, reason: "Remove the user name and password from the address." };
  const loopback = LOOPBACK_HOSTS.has(url.hostname);
  if (url.protocol === "http:") {
    if (!(allowLoopbackHttp && loopback)) return { ok: false, reason: "Use an https:// address." };
  } else if (url.protocol !== "https:") {
    return { ok: false, reason: "Use an https:// address." };
  }
  return { ok: true, origin: url.origin, bridgeUrl: `${url.origin}/bridge/action-bridge.html` };
}

/**
 * The pre-filled GitHub issue for a venue that passed the self-check.
 * @param {string} origin the venue's origin
 * @returns {string | null} null when origin is not an http(s) address
 */
export function joinRequestUrl(origin) {
  let url;
  try {
    url = new URL(String(origin ?? ""));
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const params = new URLSearchParams({
    template: JOIN_TEMPLATE,
    title: `Join request: ${url.host}`,
    site: url.origin,
    protocol: PROTOCOL_VERSION,
  });
  return `${BLANC_REPO}/issues/new?${params}`;
}

/** The protocol as plain JSON, published at /join/venue-protocol-v1.json. */
export function protocolDocument() {
  return {
    version: PROTOCOL_VERSION,
    hub: BLANC_ORIGIN,
    bridge: { page: "/bridge/action-bridge.html", manifest: "/bridge/agent-manifest.json", module: "/bridge/bridge-actions.js" },
    actions: REQUIRED_ACTIONS.map((a) => ({
      name: a.name,
      effect: a.effect,
      availability: "bridge",
      callerOrigins: a.callers === "any" ? ["*"] : [BLANC_ORIGIN],
      confirmsInWindow: a.confirmsInWindow,
      summary: a.summary,
      inputSchema: JSON.parse(JSON.stringify(a.inputSchema)),
    })),
    searchReply: {
      required: ["ok", "venueId", "matched", "candidates"],
      maxCandidates: MAX_CANDIDATES,
      candidateFields: { ...CANDIDATE_LIMITS },
      forbiddenFields: [...FORBIDDEN_FIELDS],
    },
    claimReply: {
      fields: ["ok", "claimCode", "candidateId", "venueId", "pickupDesk", "pickupHours", "issuedAt", "receiptHash"],
      rules: [...CLAIM_RULES],
    },
    privacy: [...PRIVACY_RULES],
    joinSteps: JOIN_STEPS.map((s) => ({ ...s })),
    joinRequest: { repository: BLANC_REPO, template: JOIN_TEMPLATE },
  };
}
