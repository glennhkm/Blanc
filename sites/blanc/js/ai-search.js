// ai-search.js: the pure half of the search_venues site action.
//
// The model calls website_search_venues with structured args. Code checks them, the canvas
// runs its own deterministic investigation (consent card, blind searches, match cards), and
// the model gets back a short summary with no personal data and no challenge prompts.

import { ITEM_CATEGORIES } from "../protocol/schema.js";
import { VENUES } from "./blanc-config.js";
import { parseVoiceReport } from "./voice-parser.js";

const VENUE_IDS = VENUES.map((v) => v.venueId);

export const SEARCH_VENUES_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["category", "color"],
  properties: {
    category: { type: "string", enum: [...ITEM_CATEGORIES], description: "General category of the lost item." },
    color: { type: "string", minLength: 2, maxLength: 32, description: "Primary visible color of the lost item." },
    date: { type: "string", format: "date", description: "Approximate date lost (YYYY-MM-DD)." },
    keywords: {
      type: "string",
      maxLength: 80,
      description: "Short non-personal keywords (material, type). Never include names, emails, phones or IDs.",
    },
    venueIds: {
      type: "array",
      maxItems: 3,
      items: { type: "string", enum: [...VENUE_IDS] },
      description: "Only the places the visitor named. Leave out to search the whole route.",
    },
  },
});

const str = (value) => (typeof value === "string" ? value.trim() : "");

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Check the model's args. Unknown venues are dropped; no venues means the whole route.
 * `fallbackDate` is the date Blanc's own parser read from the visitor's message; it fills a
 * date the model left out.
 */
export function normalizeSearchArgs(args, { fallbackDate = "" } = {}) {
  const input = args && typeof args === "object" && !Array.isArray(args) ? args : {};
  const category = str(input.category);
  if (!ITEM_CATEGORIES.includes(category)) {
    return { ok: false, reason: "Unknown item category.", field: "category" };
  }
  const said = str(input.color);
  if (said.length < 2 || said.length > 32) {
    return { ok: false, reason: "Say the item's color.", field: "color" };
  }
  // Venues index colors in English; Blanc's parser knows the Indonesian names ("merah" → red).
  const color = parseVoiceReport(said).color || said;
  const wanted = new Set(Array.isArray(input.venueIds) ? input.venueIds : []);
  const venueIds = VENUE_IDS.filter((id) => wanted.has(id));
  return {
    ok: true,
    report: {
      category,
      color,
      date: str(input.date) || (ISO_DATE.test(str(fallbackDate)) ? str(fallbackDate) : ""),
      keywords: str(input.keywords),
    },
    venueIds: venueIds.length ? venueIds : [...VENUE_IDS],
  };
}

/**
 * Non-personal summary of a runInvestigation result for the model.
 * Matches carry only candidateId, foundDate and matchConfidence.
 */
export function buildSearchSummary(result, venues = VENUES, sentText = "") {
  const route = Array.isArray(venues) ? venues : [];
  const r = result && typeof result === "object" ? result : {};
  const checked = new Set(Array.isArray(r.checked) ? r.checked : []);
  const declined = new Set(Array.isArray(r.declined) ? r.declined : []);
  const failed = new Set((Array.isArray(r.errors) ? r.errors : []).map((e) => e?.venueId));
  const matches = Array.isArray(r.matches) ? r.matches : [];

  const status = r.cancelled ? "cancelled" : checked.size === 0 ? "nothing_sent" : "done";
  const list = route
    .filter((v) => checked.has(v.venueId) || declined.has(v.venueId))
    .map((v) => {
      const found = matches
        .filter((m) => m?.venue?.venueId === v.venueId && m.candidate)
        .map((m) => ({
          candidateId: String(m.candidate.candidateId || ""),
          foundDate: String(m.candidate.foundDate || ""),
          matchConfidence: String(m.candidate.matchConfidence || ""),
        }));
      if (!checked.has(v.venueId)) return { name: v.venueName, status: "skipped" };
      if (found.length) return { name: v.venueName, status: "found", matches: found };
      if (failed.has(v.venueId)) return { name: v.venueName, status: "error" };
      return { name: v.venueName, status: "not_found" };
    });
  const summary = { status, venues: status === "cancelled" ? [] : list, offerFlightRights: status === "done" && r.offerFlightRights === true };
  // The exact consent-card text (already sanitized, at most 140 characters).
  if (status === "done" && typeof sentText === "string" && sentText) summary.sent = sentText;
  return summary;
}

/** Wait for the search, but answer the model before the runtime's turn deadline. */
export function withConsentTimeout(promise, ms = 60000, { setTimer = setTimeout } = {}) {
  return new Promise((resolve, reject) => {
    let done = false;
    setTimer(() => {
      if (done) return;
      done = true;
      resolve({ status: "waiting_for_consent" });
    }, ms);
    Promise.resolve(promise).then(
      (value) => {
        if (done) return;
        done = true;
        resolve(value);
      },
      (err) => {
        if (done) return;
        done = true;
        reject(err);
      },
    );
  });
}
