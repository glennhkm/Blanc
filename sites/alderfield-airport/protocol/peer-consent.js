// peer-consent.js: code-enforced guard for questions an AI sends to a partner agent (Blanc to
// FlightRights Desk, a venue to Blanc's route check). The runtime asks engine.onConsent before
// every peer call; this check runs first, so text over 140 characters or with personal details
// never leaves the browser, whatever the model wrote.

import { MAX_CONSENT_CHARS, sanitizeOutboundQuery } from "./privacy-guard.js";

/** The runtime's only refusal value (runtime/engine.js requestConsent); anything else allows. */
export const PEER_DECLINE = "decline";
export const PEER_ALLOW = "allow";

/** @returns {{ ok: true } | { ok: false, why: "too-long" | "personal-details" | "empty" }} */
export function checkPeerRequest(text) {
  const value = String(text ?? "");
  if (!value.trim()) return { ok: false, why: "empty" };
  if (value.length > MAX_CONSENT_CHARS) return { ok: false, why: "too-long" };
  if (sanitizeOutboundQuery({ keywords: value }).strippedTypes.length > 0) return { ok: false, why: "personal-details" };
  return { ok: true };
}

/**
 * Resolve with `fallback` when nobody answers in time, so a partner card left open (or removed
 * by "New") never holds the AI turn past the runtime's deadline.
 */
export function settleWithin(promise, ms, fallback, { setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  return new Promise((resolve) => {
    let done = false;
    let timer = null;
    const finish = (value) => {
      if (done) return;
      done = true;
      if (timer !== null) clearTimer(timer);
      resolve(value);
    };
    timer = setTimer(() => finish(fallback), ms);
    Promise.resolve(promise).then(finish, () => finish(fallback));
  });
}
