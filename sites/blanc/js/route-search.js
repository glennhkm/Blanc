// route-search.js: search_route, the action a venue calls (through Blanc's /route/ bridge) to
// check the rest of a traveler's route. Code decides everything here: who may ask, what is
// sent (sanitized, ≤ 140 characters), which venues are searched, and what comes back.

import { ITEM_CATEGORIES } from "../protocol/schema.js";
import { sanitizeOutboundQuery } from "../protocol/privacy-guard.js";
import { VENUES } from "./blanc-config.js";
import { normalizeSearchArgs } from "./ai-search.js";
import { evaluateReply } from "./investigation-runner.js";
import { runVenueBlindSearch } from "./bridge-runner.js";

const VENUE_IDS = VENUES.map((v) => v.venueId);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Only the three route venues may ask; never "*", because this action fans out to other origins. */
export const ROUTE_CALLER_ORIGINS = Object.freeze(VENUES.map((v) => v.origin));

export const SEARCH_ROUTE_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["category", "color"],
  properties: {
    category: { type: "string", enum: [...ITEM_CATEGORIES], description: "General category of the lost item." },
    color: { type: "string", minLength: 2, maxLength: 32, description: "Primary visible color of the lost item, in English." },
    date: { type: "string", format: "date", description: "Approximate date lost (YYYY-MM-DD)." },
    keywords: {
      type: "string",
      maxLength: 80,
      description: "Short non-personal keywords (material, type). Never names, emails, phone numbers or booking codes.",
    },
    venues: {
      type: "array",
      maxItems: 3,
      items: { type: "string", enum: [...VENUE_IDS] },
      description: "Only these venues. Leave out to search every other venue on the route.",
    },
  },
});

function validIsoDate(value) {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** One venue search that gives up after `ms`; the abort also closes that venue's bridge frame. */
function searchWithin(search, venue, args, ms) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("The venue did not answer in time."));
    }, ms);
  });
  const run = Promise.resolve().then(() => search(venue, args, { signal: controller.signal }));
  return Promise.race([run, timeout]).finally(() => clearTimeout(timer));
}

function publicResult(venue, outcome) {
  const base = { venueId: venue.venueId, venueName: venue.venueName, venueType: venue.venueType, pageUrl: venue.pageUrl };
  if (outcome.status === "matched") {
    return {
      ...base,
      status: "matched",
      candidates: outcome.candidates.map((c) => ({
        candidateId: c.candidateId,
        foundDate: c.foundDate,
        challengePrompt: c.challengePrompt,
      })),
    };
  }
  return { ...base, status: outcome.status === "no_match" ? "no_match" : "unreachable" };
}

/**
 * @returns {Promise<{ ok: true, searchedText: string, strippedTypes: string[], checkedAt: string,
 *   results: Array<{ venueId, venueName, venueType, pageUrl, status: "matched"|"no_match"|"unreachable",
 *   candidates?: Array<{ candidateId, foundDate, challengePrompt }> }> } | { ok: false, reason: string }>}
 */
export async function searchRoute(
  args,
  { callerOrigin, venues = VENUES, search = runVenueBlindSearch, timeoutMs = 8000, now = () => new Date() } = {}
) {
  const caller = venues.find((v) => v.origin === callerOrigin);
  if (!caller) return { ok: false, reason: "Only a lost-and-found desk on this route can ask Blanc to check it." };

  const input = args && typeof args === "object" && !Array.isArray(args) ? args : null;
  if (!input) return { ok: false, reason: "Say the item's category and color." };
  const date = typeof input.date === "string" ? input.date.trim() : "";
  if (date && !validIsoDate(date)) return { ok: false, reason: "Give the date as YYYY-MM-DD.", field: "date" };

  const normalized = normalizeSearchArgs({ category: input.category, color: input.color, date, keywords: input.keywords });
  if (!normalized.ok) return { ok: false, reason: normalized.reason, field: normalized.field };

  const wanted = Array.isArray(input.venues) && input.venues.length ? new Set(input.venues) : null;
  const targets = venues.filter((v) => v.venueId !== caller.venueId && (!wanted || wanted.has(v.venueId)));
  if (!targets.length) return { ok: false, reason: "No other venue on the route to check." };

  const clean = sanitizeOutboundQuery(normalized.report);
  const fields = clean.sanitizedFields;
  if (!fields.category || !fields.color) return { ok: false, reason: "Nothing searchable is left after removing personal details." };
  const searchArgs = { category: fields.category, color: fields.color };
  if (fields.date) searchArgs.date = fields.date;
  if (fields.keywords) searchArgs.keywords = fields.keywords.slice(0, 80);

  const results = await Promise.all(
    targets.map(async (venue) => {
      let outcome;
      try {
        outcome = evaluateReply(venue, await searchWithin(search, venue, { ...searchArgs }, timeoutMs));
      } catch {
        outcome = { status: "error" };
      }
      return publicResult(venue, outcome);
    })
  );

  return {
    ok: true,
    searchedText: clean.outboundText,
    strippedTypes: clean.strippedTypes,
    checkedAt: now().toISOString(),
    results,
  };
}
