import test from "node:test";
import assert from "node:assert/strict";
import {
  ITEM_CATEGORIES,
  SEARCH_LOST_ITEMS_SCHEMA,
  CLAIM_LOST_ITEM_SCHEMA,
} from "../../shared/protocol/schema.js";

// Exact allow-list from skills/agentify-website/runtime/actions.js
const ALLOWED_SCHEMA_KEYS = new Set([
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "enum",
  "minimum",
  "maximum",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "format",
  "title",
  "description",
  "default",
]);

function assertRuntimeSafeSchema(node, path = "root", depth = 0) {
  assert.ok(depth <= 8, `${path} exceeds max depth 8`);
  assert.equal(typeof node, "object", `${path} must be an object`);
  for (const [key, value] of Object.entries(node)) {
    const allowed = ALLOWED_SCHEMA_KEYS.has(key) || key.startsWith("x-");
    assert.ok(allowed, `Unsupported schema keyword "${key}" at ${path}`);
    if (key === "additionalProperties") {
      assert.equal(value, false, `${path}.additionalProperties must be false`);
    }
    if (key === "format") {
      assert.ok(
        value === "date" || value === "email",
        `Unsupported format "${value}" at ${path}`
      );
    }
    if (key === "properties" && value && typeof value === "object") {
      for (const [propName, propSchema] of Object.entries(value)) {
        assertRuntimeSafeSchema(propSchema, `${path}.${propName}`, depth + 1);
      }
    }
    if (key === "items" && value && typeof value === "object") {
      assertRuntimeSafeSchema(value, `${path}[]`, depth + 1);
    }
  }
}

test("ITEM_CATEGORIES includes core travel lost-item categories", () => {
  assert.ok(Array.isArray(ITEM_CATEGORIES));
  assert.ok(ITEM_CATEGORIES.includes("backpack"));
  assert.ok(ITEM_CATEGORIES.includes("luggage"));
  assert.ok(ITEM_CATEGORIES.includes("electronics"));
  assert.ok(ITEM_CATEGORIES.includes("wallet"));
});

test("SEARCH_LOST_ITEMS_SCHEMA passes runtime schema constraints and excludes PII fields", () => {
  assertRuntimeSafeSchema(SEARCH_LOST_ITEMS_SCHEMA, "search_lost_items");
  assert.equal(SEARCH_LOST_ITEMS_SCHEMA.type, "object");
  assert.equal(SEARCH_LOST_ITEMS_SCHEMA.additionalProperties, false);
  assert.deepEqual(SEARCH_LOST_ITEMS_SCHEMA.required, ["category", "color"]);
  const props = Object.keys(SEARCH_LOST_ITEMS_SCHEMA.properties);
  for (const forbidden of ["name", "email", "phone", "passport", "secretAnswer"]) {
    assert.ok(!props.includes(forbidden), `PII field "${forbidden}" must not be in search schema`);
  }
});

test("CLAIM_LOST_ITEM_SCHEMA passes runtime schema constraints and accepts only candidateId", () => {
  assertRuntimeSafeSchema(CLAIM_LOST_ITEM_SCHEMA, "claim_lost_item");
  assert.equal(CLAIM_LOST_ITEM_SCHEMA.type, "object");
  assert.equal(CLAIM_LOST_ITEM_SCHEMA.additionalProperties, false);
  assert.deepEqual(CLAIM_LOST_ITEM_SCHEMA.required, ["candidateId"]);
  const props = Object.keys(CLAIM_LOST_ITEM_SCHEMA.properties);
  assert.deepEqual(props, ["candidateId"]);
});
