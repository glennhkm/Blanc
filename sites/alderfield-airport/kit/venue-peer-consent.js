// venue-peer-consent.js: before a venue's assistant asks Blanc to check the rest of the route,
// code checks the question (140 characters, no personal details) and the visitor approves it on
// a card that shows exactly what is sent and where. Anything else declines; nothing is sent.

import { PEER_ALLOW, PEER_DECLINE, checkPeerRequest, settleWithin } from "../protocol/peer-consent.js";
import { BLANC_ORIGIN, ROUTE_VENUES } from "../protocol/route-venues.js";
import { openConfirmDialog } from "./venue-dialog.js";

const originOf = (value) => {
  try {
    return new URL(String(value)).origin;
  } catch {
    return "";
  }
};

/** The runtime passes peerOrigin as a bare host ("localhost:8080"); manifests use full origins. */
const hostOf = (value) => {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (!text.includes("://")) return text.toLowerCase();
  try {
    return new URL(text).host;
  } catch {
    return "";
  }
};

/**
 * @returns {{ ok: boolean, reason?: string, question: string, destinationOrigin: string, venuesAsked: string[] }}
 */
export function describePeerAsk(info, { selfOrigin, routeVenues = ROUTE_VENUES, blancOrigin = BLANC_ORIGIN } = {}) {
  const question = String(info?.requestText ?? "");
  const isBlanc = Boolean(hostOf(info?.peerOrigin)) && hostOf(info?.peerOrigin) === hostOf(blancOrigin);
  const destinationOrigin = isBlanc ? originOf(blancOrigin) : String(info?.peerOrigin ?? "");
  const self = originOf(selfOrigin);
  const venuesAsked = routeVenues.filter((v) => originOf(v.origin) !== self).map((v) => v.venueName);
  const base = { question, destinationOrigin, venuesAsked };
  if (!isBlanc) return { ok: false, reason: "not-blanc", ...base };
  const check = checkPeerRequest(question);
  if (!check.ok) return { ok: false, reason: check.why, ...base };
  return { ok: true, ...base };
}

const REFUSED = Object.freeze({
  "too-long": "The question for Blanc was over 140 characters, so it was not sent. Ask again with fewer details.",
  "personal-details": "The question for Blanc had personal details, so it was not sent.",
  empty: "The question for Blanc was empty, so it was not sent.",
});

/** Plain words for a question the code refused before any card. */
export function refusedText(reason) {
  return REFUSED[reason] || "The question for Blanc was not sent.";
}

/**
 * The card's rows. The last row names only what code enforces (checkPeerRequest refuses the
 * question, and Blanc strips it again): never a promise the code does not keep.
 */
export function routeCardDetails(ask) {
  return {
    Question: ask.question,
    "Sent to": ask.destinationOrigin,
    "Blanc will ask": ask.venuesAsked.join(", "),
    "Refused if present": "emails, phone numbers, ID numbers",
  };
}

export const ROUTE_CARD_COPY = Object.freeze({
  title: "Ask Blanc to check the rest of this traveler's route?",
  sentence: "Blanc will blind-search the other desks on the route of the traveler at your desk with this one question.",
});

/** The DOM card. Resolves "allow" or "decline". */
export function renderRouteConsentCard(ask, { signal } = {}) {
  return openConfirmDialog({
    title: ROUTE_CARD_COPY.title,
    sentence: ROUTE_CARD_COPY.sentence,
    details: routeCardDetails(ask),
    okLabel: "Ask",
    cancelLabel: "Cancel",
    signal,
  }).then((ok) => (ok ? "allow" : "decline"));
}

/**
 * Wraps engine.onConsent. Questions to Blanc get the route card; other peers keep the runtime's
 * own card. Silence past timeoutMs, a refused question or a failing card all decline.
 */
export function installVenuePeerConsent(engine, { selfOrigin, routeVenues = ROUTE_VENUES, blancOrigin = BLANC_ORIGIN, timeoutMs = 60000, render = renderRouteConsentCard, onRefused = () => {} } = {}) {
  const fallback = engine.onConsent;
  engine.onConsent = (info) => {
    const ask = describePeerAsk(info, { selfOrigin, routeVenues, blancOrigin });
    if (ask.reason === "not-blanc") {
      return typeof fallback === "function" ? fallback(info) : Promise.resolve(PEER_DECLINE);
    }
    if (!ask.ok) {
      try {
        onRefused(ask);
      } catch {
        // the refusal stands even if the page cannot show it
      }
      return Promise.resolve(PEER_DECLINE);
    }
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    let answer;
    try {
      answer = Promise.resolve(render(ask, { signal: controller?.signal })).then((d) => (d === "allow" ? PEER_ALLOW : PEER_DECLINE));
    } catch {
      return Promise.resolve(PEER_DECLINE);
    }
    return settleWithin(answer, timeoutMs, PEER_DECLINE).then((d) => {
      if (d === PEER_DECLINE) controller?.abort();
      return d;
    });
  };
  return engine;
}
