// Shared site-actions and bridge-actions registration for Blanc-compatible venue sites.
// Every action calls the venue's own vault API (venue-api.js); the vault itself, with its secret
// answers and lockouts, lives on the venue's server.

import { SEARCH_LOST_ITEMS_SCHEMA } from "../protocol/schema.js";
import { createVenueApi } from "./venue-api.js";

/** The kit sits in <site>/kit/, so the site root is one folder up. */
function defaultApi(venueConfig) {
  return createVenueApi({ base: new URL("../", import.meta.url), venueName: venueConfig?.venueName });
}

const VENUE_INFO_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  properties: {},
});

const LOCAL_CLAIM_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["candidateId", "secretAnswer", "claimantName", "claimantContact"],
  properties: {
    candidateId: {
      type: "string",
      minLength: 3,
      maxLength: 32,
      description: "Candidate ID returned by website_search_lost_items in this turn.",
    },
    secretAnswer: {
      type: "string",
      minLength: 1,
      maxLength: 160,
      description: "Visitor's concise answer to the item's secret verification question.",
    },
    claimantName: {
      type: "string",
      minLength: 2,
      maxLength: 80,
      description: "Full name of the claimant for desk pickup.",
    },
    claimantContact: {
      type: "string",
      minLength: 5,
      maxLength: 120,
      description: "Email or phone number for desk pickup confirmation.",
    },
  },
});

/**
 * Staff console actions (the venue's own assistant). submit_local_claim is a desk-assisted claim.
 * @param {{ api: ReturnType<typeof createVenueApi>, onClaimIssued?: (receipt: object) => void }} options
 */
export function registerVenueSiteActions(actions, { api, onClaimIssued } = {}) {

  actions.register({
    name: "get_venue_info",
    description:
      "Read this venue's public lost-and-found desk location, hours, phone, retention policy, and today's date. Never lists vault items. Call before answering venue questions and again in each turn that needs it.",
    effect: "read",
    inputSchema: VENUE_INFO_SCHEMA,
    execute: () => api.getPublicInfo(),
  });

  actions.register({
    name: "search_lost_items",
    description:
      "Run a blind search of this venue's private lost-and-found vault by category, primary color, optional approximate date (YYYY-MM-DD), and optional non-personal keywords. Returns only whether a candidate matches plus its candidateId and secret challenge prompt. Never leaks item secrets. Call again in each turn that needs it.",
    effect: "read",
    inputSchema: SEARCH_LOST_ITEMS_SCHEMA,
    execute: (args) => api.search(args),
  });

  actions.register({
    name: "submit_local_claim",
    description:
      "Verify a visitor's secret challenge answer on this venue's own page and issue a SHA-256 pickup claim receipt. First call website_search_lost_items to obtain candidateId and the challengePrompt, then ask the visitor for their answer, full name, and contact. The browser asks the visitor to confirm before submitting.",
    effect: "irreversible",
    inputSchema: LOCAL_CLAIM_SCHEMA,
    execute: async (args) => {
      const res = await api.deskClaim(args);
      if (res.ok && typeof onClaimIssued === "function") {
        try {
          onClaimIssued(res.receipt);
        } catch (err) {
          console.error("Failed to render claim receipt in venue UI:", err);
        }
      }
      return res.ok ? res.publicReceipt : res;
    },
  });
}

export function registerVenueBridgeActions(actions, venueConfig, claimWindow, { api = defaultApi(venueConfig) } = {}) {

  actions.register({
    name: "get_venue_info",
    description:
      "Read this venue's public lost-and-found desk location, hours, retention policy, and today's date. Changes nothing.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: VENUE_INFO_SCHEMA,
    execute: () => api.getPublicInfo(),
  });

  actions.register({
    name: "search_lost_items",
    description:
      "Blind-search this venue's private lost-and-found vault by category, color, optional date (YYYY-MM-DD), and optional non-personal keywords. Returns only whether a match exists, candidateId, desk name, and secret challenge prompt — never item secrets or internal notes.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: SEARCH_LOST_ITEMS_SCHEMA,
    execute: (args) => api.search(args),
  });

  if (claimWindow && typeof claimWindow.definition === "function") {
    actions.register(claimWindow.definition());
  }
}
