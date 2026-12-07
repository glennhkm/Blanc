// Public read-only bridge action exposed by Blanc Hub to peer sites & directories.
import { VENUES, ECOSYSTEM_PEERS } from "../js/blanc-config.js";
import { ITEM_CATEGORIES } from "../protocol/schema.js";

export const EMPTY_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  properties: {},
});

export function buildProtocolDirectory() {
  return {
    ok: true,
    protocol: "blanc-vault-protocol/v1",
    specProfile: "Worldwide Agentic Web MVP Profile 0.3",
    description:
      "Open multi-origin lost-and-found protocol: blind search via hidden iframe (callerOrigins ['*']) and code-verified claims with SHA-256 receipts via venue-owned popup window.",
    supportedCategories: [...ITEM_CATEGORIES],
    venues: VENUES.map((v) => ({
      venueId: v.venueId,
      venueName: v.venueName,
      venueType: v.venueType,
      networkUrl: v.networkUrl,
      pageUrl: v.pageUrl,
    })),
    ecosystemPeers: Object.values(ECOSYSTEM_PEERS).map((peer) => ({
      name: peer.name,
      networkUrl: peer.networkUrl,
      pageUrl: peer.pageUrl,
      purpose: peer.purpose,
    })),
  };
}

export function registerActions(actions) {
  actions.register({
    name: "get_protocol_directory",
    description:
      "Read Blanc's open Blanc Vault Protocol v1 metadata, supported item categories, and directory of participating lost-and-found venue networks and links. Changes nothing.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: EMPTY_SCHEMA,
    execute: () => buildProtocolDirectory(),
  });
}
