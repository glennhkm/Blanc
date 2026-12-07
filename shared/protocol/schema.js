// Canonical Blanc Vault Protocol v1 action schemas.
// Strictly uses only JSON Schema keywords supported by runtime/actions.js.

export const ITEM_CATEGORIES = Object.freeze([
  "backpack",
  "luggage",
  "electronics",
  "wallet",
  "documents",
  "accessory",
  "clothing",
  "other",
]);

export const SEARCH_LOST_ITEMS_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["category", "color"],
  properties: {
    category: {
      type: "string",
      enum: [...ITEM_CATEGORIES],
      description: "General item category such as backpack, luggage, or electronics.",
    },
    color: {
      type: "string",
      minLength: 2,
      maxLength: 32,
      description: "Primary visible color of the lost item, e.g. gray, black, navy.",
    },
    date: {
      type: "string",
      format: "date",
      description: "Approximate date lost in YYYY-MM-DD format.",
    },
    keywords: {
      type: "string",
      maxLength: 80,
      description: "Short non-personal keywords like brand or material. Never include names, emails, or IDs.",
    },
  },
});

export const CLAIM_LOST_ITEM_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["candidateId"],
  properties: {
    candidateId: {
      type: "string",
      minLength: 3,
      maxLength: 32,
      description: "Candidate ID returned by search_lost_items, e.g. WG-204. Never pass personal details or answers.",
    },
  },
});
