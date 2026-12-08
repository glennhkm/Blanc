// Pure orchestration for a zero-key Blanc investigation (no DOM, no globals):
// one consent step listing every origin → parallel blind searches of the approved venues only
// → venue replies validated before anything is rendered. Venue replies are untrusted data.

export const MAX_CANDIDATES_PER_VENUE = 5;

const CANDIDATE_LIMITS = Object.freeze({
  candidateId: 32,
  venueDesk: 120,
  foundDate: 32,
  matchConfidence: 32,
  challengePrompt: 200,
});

const AIRLINE_VENUE_ID = "larkspur_air";
const BAG_CATEGORIES = new Set(["luggage", "backpack"]);
const PENDING_STATUSES = new Set(["idle", "awaiting_consent", "checking"]);
const MATCH_STATUSES = new Set(["matched", "verified"]);

/**
 * The single rule for offering the FlightRights Desk peer: every considered venue is done,
 * nothing matched, the airline itself was searched with no match, and the item is a bag.
 * @param {{ category?: string, statuses?: Array<{ venueId: string, status: string }> }} input
 */
export function shouldOfferFlightRights({ category, statuses } = {}) {
  const list = Array.isArray(statuses) ? statuses.filter((s) => s && typeof s === "object") : [];
  if (list.length === 0 || !BAG_CATEGORIES.has(category)) return false;
  if (list.some((s) => PENDING_STATUSES.has(s.status) || MATCH_STATUSES.has(s.status))) return false;
  return list.some((s) => s.venueId === AIRLINE_VENUE_ID && s.status === "no_match");
}

/** Keep only the five public candidate fields, within length limits; drop anything else. */
export function sanitizeCandidates(raw) {
  if (!Array.isArray(raw)) return [];
  const clean = [];
  for (const item of raw) {
    if (clean.length >= MAX_CANDIDATES_PER_VENUE) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const out = {};
    let valid = true;
    for (const [key, max] of Object.entries(CANDIDATE_LIMITS)) {
      const value = item[key];
      if (typeof value !== "string") {
        valid = false;
        break;
      }
      const trimmed = value.trim();
      if (!trimmed || trimmed.length > max) {
        valid = false;
        break;
      }
      out[key] = trimmed;
    }
    if (valid) clean.push(Object.freeze(out));
  }
  return clean;
}

function errorMessage(err) {
  const text = String(err?.message || err || "").trim();
  return text ? text.slice(0, 200) : "Could not reach venue.";
}

/** Judge one venue reply: matched (sanitized candidates), no_match, or error with a reason. */
export function evaluateReply(venue, reply) {
  if (!reply || typeof reply !== "object" || Array.isArray(reply)) {
    return { status: "error", reason: "Venue returned an invalid reply." };
  }
  if (reply.ok !== true) {
    const reason = typeof reply.reason === "string" && reply.reason.trim() ? reply.reason.trim().slice(0, 200) : "Venue refused the search.";
    return { status: "error", reason };
  }
  if (reply.venueId !== venue.venueId) {
    return { status: "error", reason: "Venue answered as a different venue." };
  }
  if (reply.matched !== true) return { status: "no_match", candidates: [] };
  const candidates = sanitizeCandidates(reply.candidates);
  if (candidates.length === 0) {
    return { status: "error", reason: "Venue reported a match but sent no valid candidates." };
  }
  return { status: "matched", candidates };
}

/**
 * @param {object} options
 * @param {ReadonlyArray<{ venueId: string }>} options.venues route venues, in display order
 * @param {object} options.args sanitized search args sent to every approved venue
 * @param {object} [options.preview] exact outbound text shown on the consent card
 * @param {(venues, preview) => Promise<string[] | null>} options.askConsent approved venue ids
 * @param {(venue, args, { signal }) => Promise<object>} options.search one blind search
 * @param {(venueId: string, status: string, payload?: object) => void} [options.onUpdate]
 * @param {AbortSignal} [options.signal]
 */
export async function runInvestigation({ venues, args, preview, askConsent, search, onUpdate, signal } = {}) {
  const route = Array.isArray(venues) ? venues : [];
  const cancelled = () => ({ cancelled: true, matches: [], checked: [], declined: [], errors: [], offerFlightRights: false });
  const emit = (venueId, status, payload = {}) => {
    if (signal?.aborted || typeof onUpdate !== "function") return;
    try {
      onUpdate(venueId, status, payload);
    } catch {
      // a broken UI callback must not stop the investigation
    }
  };

  if (signal?.aborted) return cancelled();
  for (const v of route) emit(v.venueId, "awaiting_consent");

  let answer;
  try {
    answer = await askConsent(route, preview);
  } catch {
    answer = null;
  }
  if (signal?.aborted) return cancelled();

  const approvedIds = new Set(Array.isArray(answer) ? answer : []);
  const approved = route.filter((v) => approvedIds.has(v.venueId));
  const declined = route.filter((v) => !approvedIds.has(v.venueId)).map((v) => v.venueId);
  for (const id of declined) emit(id, "declined");

  const finalStatus = new Map(declined.map((id) => [id, "declined"]));
  const matches = [];
  const errors = [];

  const searches = approved.map(async (venue) => {
    emit(venue.venueId, "checking");
    let outcome;
    try {
      outcome = evaluateReply(venue, await search(venue, args, { signal }));
    } catch (err) {
      outcome = { status: "error", reason: errorMessage(err) };
    }
    if (signal?.aborted) return;
    finalStatus.set(venue.venueId, outcome.status);
    if (outcome.status === "error") {
      errors.push({ venueId: venue.venueId, reason: outcome.reason });
      emit(venue.venueId, "error", { reason: outcome.reason });
    } else if (outcome.status === "matched") {
      for (const candidate of outcome.candidates) matches.push({ venue, candidate });
      emit(venue.venueId, "matched", { candidates: outcome.candidates });
    } else {
      emit(venue.venueId, "no_match");
    }
  });

  const abortWait = signal
    ? new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }))
    : null;
  await (abortWait ? Promise.race([Promise.allSettled(searches), abortWait]) : Promise.allSettled(searches));
  if (signal?.aborted) return cancelled();

  const statuses = route.map((v) => ({ venueId: v.venueId, status: finalStatus.get(v.venueId) || "error" }));
  return {
    cancelled: false,
    matches,
    checked: approved.map((v) => v.venueId),
    declined,
    errors,
    offerFlightRights: shouldOfferFlightRights({ category: args?.category, statuses }),
  };
}
