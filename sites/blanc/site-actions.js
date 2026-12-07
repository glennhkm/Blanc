// Registers Blanc Hub's page-local actions for blanc_investigator.
import { ITEM_CATEGORIES } from "./protocol/schema.js";
import { verifyClaimReceipt } from "./protocol/vault-engine.js";
import { EMPTY_SCHEMA, buildProtocolDirectory } from "./bridge/bridge-actions.js";
import { SEARCH_VENUES_SCHEMA } from "./js/ai-search.js";

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

const SET_DRAFT_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["category", "color"],
  properties: {
    category: {
      type: "string",
      enum: [...ITEM_CATEGORIES],
      description: "General category of the lost item.",
    },
    color: {
      type: "string",
      minLength: 2,
      maxLength: 32,
      description: "Primary visible color of the lost item.",
    },
    date: {
      type: "string",
      format: "date",
      description: "Approximate date lost (YYYY-MM-DD).",
    },
    keywords: {
      type: "string",
      maxLength: 80,
      description:
        "Short non-personal keywords (material, type). Never include names, emails, phones, or IDs.",
    },
  },
});

const VERIFY_RECEIPT_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: [
    "claimCode",
    "candidateId",
    "venueId",
    "venueName",
    "pickupDesk",
    "pickupHours",
    "issuedAt",
    "receiptHash",
  ],
  properties: {
    claimCode: { type: "string", minLength: 4, maxLength: 40, description: "Issued claim code." },
    candidateId: { type: "string", minLength: 3, maxLength: 32, description: "Venue candidate ID." },
    venueId: { type: "string", minLength: 2, maxLength: 40, description: "Venue identifier." },
    venueName: { type: "string", minLength: 2, maxLength: 80, description: "Venue display name." },
    pickupDesk: { type: "string", minLength: 2, maxLength: 120, description: "Pickup desk name." },
    pickupHours: { type: "string", minLength: 2, maxLength: 80, description: "Pickup desk hours." },
    issuedAt: { type: "string", minLength: 10, maxLength: 40, description: "ISO timestamp when issued." },
    receiptHash: { type: "string", minLength: 64, maxLength: 64, description: "64-hex SHA-256 digest." },
  },
});

export function registerBlancSiteActions(actions, storeOrPage) {
  const store = storeOrPage?.store ?? storeOrPage;
  if (
    !store ||
    typeof store.getState !== "function" ||
    typeof store.setReportDraft !== "function"
  ) {
    throw new TypeError(
      "registerBlancSiteActions requires a BlancStore or page adapter with getState() and setReportDraft()."
    );
  }

  actions.register({
    name: "get_investigation_state",
    description:
      "Read the current report, venue links and statuses, and verified receipts. Call it when you need a venue link or the current report.",
    effect: "read",
    inputSchema: EMPTY_SCHEMA,
    execute: () => store.getState(),
  });

  actions.register({
    name: "set_report_draft",
    description:
      "Call it only when the visitor asks to set or update their lost-item report on the Detective Travel Board (category, color, optional date YYYY-MM-DD, optional non-personal keywords). Updates the visible form and Privacy X-Ray preview without contacting any partner site.",
    effect: "write",
    inputSchema: SET_DRAFT_SCHEMA,
    execute: (args) => {
      const res = store.setReportDraft(args);
      if (res?.ok && typeof storeOrPage?.syncFromStore === "function") {
        try {
          storeOrPage.syncFromStore();
        } catch (err) {
          console.error("Failed to sync board UI after set_report_draft", err);
        }
      }
      return res;
    },
  });

  actions.register({
    name: "verify_receipt_hash",
    description:
      "Deterministically verify a SHA-256 claim receipt's cryptographic integrity using Web Crypto. Returns valid true or false. Changes nothing.",
    effect: "read",
    inputSchema: VERIFY_RECEIPT_SCHEMA,
    execute: async (args) => {
      if (!args || typeof args !== "object" || Array.isArray(args)) {
        return { ok: false, valid: false, reason: "Invalid receipt payload." };
      }
      if (typeof args.receiptHash !== "string" || !SHA256_HEX_RE.test(args.receiptHash)) {
        return { ok: true, valid: false };
      }
      try {
        const res = await verifyClaimReceipt({
          version: 1,
          payload: {
            claimCode: args.claimCode,
            candidateId: args.candidateId,
            venueId: args.venueId,
            venueName: args.venueName,
            pickupDesk: args.pickupDesk,
            pickupHours: args.pickupHours,
            issuedAt: args.issuedAt,
          },
          receiptHash: args.receiptHash.toLowerCase(),
        });
        return { ok: true, valid: Boolean(res?.valid) };
      } catch {
        return { ok: false, valid: false, reason: "Receipt verification failed." };
      }
    },
  });

  actions.register({
    name: "get_protocol_directory",
    description:
      "Read Blanc's open Blanc Vault Protocol v1 overview, supported categories, and all partner venue network URLs and page links. Changes nothing.",
    effect: "read",
    inputSchema: EMPTY_SCHEMA,
    execute: () => buildProtocolDirectory(),
  });

  if (typeof storeOrPage?.runAiSearch === "function") {
    actions.register({
      name: "search_venues",
      description:
        "Search the venues on the visitor's route for a lost item. Call it as soon as you know the item's category and color. The browser shows the visitor a consent card first; only non-personal details are sent. Returns each venue's status and any matched candidate.",
      effect: "write",
      inputSchema: SEARCH_VENUES_SCHEMA,
      execute: (args) => storeOrPage.runAiSearch(args),
    });
  }
}

// Default runtime entrypoint used by agent-manifest.json ("actions.module": "./site-actions.js").
export async function registerActions(actions) {
  const { App } = await import("./page.js");
  registerBlancSiteActions(actions, App.page);
}
