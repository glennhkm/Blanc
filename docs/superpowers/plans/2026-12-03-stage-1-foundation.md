# Blanc Stage 1: Foundation & Shared Vault Protocol Implementation Plan

> **Status (2026-12-05):** Implemented and verified — 192/192 tests passing in the full suite (`npm run check:all`, which now includes Stage 4 tests). Checkboxes were not ticked during execution.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the independent open-source `blanc/` workspace, runtime integrity sync utility, deterministic Blanc Vault Protocol (`vault-engine.js`, `privacy-guard.js`, `schema.js`), and multi-origin local dev runner — all 100% tested with Node 22+ built-in `node:test`.

**Architecture:** Zero-dependency pure ES Modules (`"type": "module"`) shared across Node tests and browser sites. All matching, anti-fraud challenge verification (3-attempt lockout), PII stripping (≤ 140-char consent limit), and Web Crypto SHA-256 claim receipt signing run deterministically in JavaScript with strict data-isolation invariants.

**Tech Stack:** Node.js 22+ (`node:test`, `node:assert/strict`, `node:fs/promises`, `node:crypto`), standard Browser Web Crypto API (`globalThis.crypto.subtle`), Open Agentic Web MVP Profile 0.3 runtime (`../skills/agentify-website/runtime/`).

---

## File Structure

Every file created in Stage 1 has one clear responsibility:

- `blanc/package.json` — Pure ESM package definition with zero external dependencies and npm scripts (`test`, `sync-runtime`, `dev`).
- `blanc/LICENSE` — MIT open-source license required for the Open Agentic Web Challenge.
- `blanc/.gitignore` — Ignores logs, OS files, editor swap files, and temporary test output.
- `blanc/README.md` — Clear English project overview, architecture summary, and local quickstart instructions.
- `blanc/shared/protocol/schema.js` — Canonical item categories and runtime-compliant JSON Schemas for `search_lost_items` and `claim_lost_item`.
- `blanc/shared/protocol/vault-engine.js` — Deterministic blind search, 3-attempt challenge verifier, and Web Crypto SHA-256 claim receipt generator/verifier.
- `blanc/shared/protocol/privacy-guard.js` — Local `sly_data` private vault wrapper and ≤ 140-char outbound PII redactor for the Privacy X-Ray panel.
- `blanc/scripts/sync-runtime.mjs` — Copies `../skills/agentify-website/runtime/` unchanged into target site folders and verifies byte-for-byte SHA-256 parity (`--check` mode).
- `blanc/scripts/dev-all.mjs` — Launches `serve_site.mjs` for all existing Blanc sites on isolated loopback origins (`localhost:8080`, `127.0.0.1:8081`, `[::1]:8082`, `127.0.0.1:8083`).
- `blanc/tests/protocol/schema.test.mjs` — Verifies action schemas only use keywords accepted by `runtime/actions.js`.
- `blanc/tests/protocol/vault-engine.test.mjs` — Verifies blind search non-leakage, date tolerance, challenge matching, 3-attempt lockout, and SHA-256 tamper detection.
- `blanc/tests/protocol/privacy-guard.test.mjs` — Verifies PII redaction (email, phone, ID), 140-char truncation, and masked vault snapshots.
- `blanc/tests/scripts/sync-runtime.test.mjs` — Verifies runtime copy & byte-for-byte integrity check detects tampering.

> **Git / Commit Note:** `.agent/config.yml` in this workspace currently sets `auto_commit: false`. Every task's final step checks `.agent/config.yml` and skips automatic `git add`/`git commit` when `auto_commit: false` (leaving files ready for your manual `git init` and commits inside `blanc/`).

---

### Task 1: Initialize Independent `blanc/` Repository Skeleton

**Files:**
- Create: `blanc/package.json`
- Create: `blanc/LICENSE`
- Create: `blanc/.gitignore`
- Create: `blanc/README.md`

- [ ] **Step 1: Create `blanc/package.json`**

Write `/home/glennhkm/Documents/Agentic Web/blanc/package.json`:

```json
{
  "name": "blanc-agentic-web",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "Blanc — Open Agentic Web multi-origin travel lost-and-found network with blind vault search and code-verified claims.",
  "license": "MIT",
  "engines": {
    "node": ">=22.0.0"
  },
  "scripts": {
    "test": "node --test \"tests/**/*.test.mjs\"",
    "sync-runtime": "node scripts/sync-runtime.mjs",
    "check-runtime": "node scripts/sync-runtime.mjs --check",
    "dev": "node scripts/dev-all.mjs"
  }
}
```

- [ ] **Step 2: Create `blanc/LICENSE` (MIT)**

Write `/home/glennhkm/Documents/Agentic Web/blanc/LICENSE`:

```text
MIT License

Copyright (c) 2026 Blanc Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

- [ ] **Step 3: Create `blanc/.gitignore`**

Write `/home/glennhkm/Documents/Agentic Web/blanc/.gitignore`:

```text
.DS_Store
*.log
*.jsonl
tmp/
.env
.env.*
node_modules/
```

- [ ] **Step 4: Create `blanc/README.md`**

Write `/home/glennhkm/Documents/Agentic Web/blanc/README.md`:

```markdown
# Blanc — Open Agentic Travel Lost & Found Network

**One report. Every stop on your journey checks its private vault — no open catalogs, no leaked IDs, code-verified claims.**

Built for **The Open Agentic Web Challenge** (MVP Profile 0.3).

## Architecture (4 Origins + Live Ecosystem Peer)

| Site | Role | Local Origin |
| --- | --- | --- |
| **Blanc** | Traveler investigation board & agent (`blanc_investigator`) | `http://localhost:8080` |
| **Alderfield Airport** | Fictional demo airport vault (`alderfield_vault`) | `http://127.0.0.1:8081` |
| **Larkspur Air** | Fictional demo airline vault (`larkspur_vault`) | `http://[::1]:8082` |
| **Windbell Grand Hotel** | Fictional demo hotel vault (`windbell_vault`) | `http://127.0.0.1:8083` |
| **FlightRights Desk** | Live third-party peer for Montreal Convention rights | `https://flightrights-desk.bedir-ai.workers.dev` |

## Requirements

- Node.js 22 or newer (zero external npm dependencies).

## Quick Commands

```bash
npm test
npm run check-runtime
npm run dev
```

## License

MIT — see [LICENSE](./LICENSE).
```

- [ ] **Step 5: Verify Node package setup**

Run: `node -e 'import fs from "node:fs"; const p = JSON.parse(fs.readFileSync("blanc/package.json","utf8")); console.log(p.name, p.type, p.license);'`  
Expected: `blanc-agentic-web module MIT`

- [ ] **Step 6: Commit check**

Check `.agent/config.yml` for `auto_commit`. Because `auto_commit: false`, skip `git add`/`git commit` and print: `Skipping commit (auto_commit: false).`

---

### Task 2: Shared Action Schemas (`blanc/shared/protocol/schema.js`)

**Files:**
- Create: `blanc/shared/protocol/schema.js`
- Test: `blanc/tests/protocol/schema.test.mjs`

- [ ] **Step 1: Write the failing test**

Write `/home/glennhkm/Documents/Agentic Web/blanc/tests/protocol/schema.test.mjs`:

```javascript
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test "blanc/tests/protocol/schema.test.mjs"`  
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `../../shared/protocol/schema.js`.

- [ ] **Step 3: Write minimal implementation**

Write `/home/glennhkm/Documents/Agentic Web/blanc/shared/protocol/schema.js`:

```javascript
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test "blanc/tests/protocol/schema.test.mjs"`  
Expected: PASS (3 tests passing, 0 failed).

- [ ] **Step 5: Commit check**

Check `.agent/config.yml` for `auto_commit`. Because `auto_commit: false`, skip commit and print: `Skipping commit (auto_commit: false).`

---

### Task 3: Deterministic Blind Search, Anti-Fraud Challenge, & SHA-256 Receipts (`blanc/shared/protocol/vault-engine.js`)

**Files:**
- Create: `blanc/shared/protocol/vault-engine.js`
- Test: `blanc/tests/protocol/vault-engine.test.mjs`

- [ ] **Step 1: Write the failing test**

Write `/home/glennhkm/Documents/Agentic Web/blanc/tests/protocol/vault-engine.test.mjs`:

```javascript
import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_CHALLENGE_ATTEMPTS,
  normalizeText,
  searchVault,
  verifyChallenge,
  createClaimReceipt,
  verifyClaimReceipt,
} from "../../shared/protocol/vault-engine.js";

const SAMPLE_ITEMS = [
  {
    candidateId: "WG-204",
    category: "backpack",
    colors: ["gray", "grey", "charcoal"],
    keywords: ["canvas", "laptop", "daypack"],
    foundDate: "2026-12-02",
    venueDesk: "Windbell Grand Lobby Concierge",
    challengePrompt: "What small charm or keychain is clipped inside the front zippered pocket?",
    secretTokenGroups: [["turtle", "tortoise"], ["green", "emerald"]],
    internalDescription: "Charcoal canvas backpack containing silver laptop and green turtle keychain",
    staffNotes: "Found near lounge sofa by staff Adi",
  },
  {
    candidateId: "WG-209",
    category: "electronics",
    colors: ["black"],
    keywords: ["headphones", "over-ear", "case"],
    foundDate: "2026-11-20",
    venueDesk: "Windbell Grand Lobby Concierge",
    challengePrompt: "What sticker is placed inside the headphone carrying case?",
    secretTokenGroups: [["rocket", "spaceship"]],
    internalDescription: "Black wireless headphones with red rocket sticker inside lid",
    staffNotes: "Found in Room 412",
  },
];

test("normalizeText lowercases, removes punctuation, and collapses whitespace", () => {
  assert.equal(normalizeText("  Green, TURTLE!! Key-Chain  "), "green turtle key chain");
});

test("searchVault matches gray backpack within +-2 days and NEVER leaks secret or internal fields", () => {
  const result = searchVault(SAMPLE_ITEMS, {
    category: "backpack",
    color: "Grey",
    date: "2026-12-03",
    keywords: "laptop",
  });

  assert.equal(result.matched, true);
  assert.equal(result.candidateCount, 1);
  assert.equal(result.candidates[0].candidateId, "WG-204");
  assert.equal(result.candidates[0].matchConfidence, "high");
  assert.equal(
    result.candidates[0].challengePrompt,
    "What small charm or keychain is clipped inside the front zippered pocket?"
  );

  const serialized = JSON.stringify(result).toLowerCase();
  assert.ok(!serialized.includes("turtle"), "secret answer token leaked");
  assert.ok(!serialized.includes("green"), "secret color token leaked");
  assert.ok(!serialized.includes("staff adi"), "internal staff notes leaked");
  assert.ok(!serialized.includes("secretTokenGroups".toLowerCase()), "secret schema key leaked");
});

test("searchVault returns matched false when date is outside +-2 day tolerance", () => {
  const result = searchVault(SAMPLE_ITEMS, {
    category: "electronics",
    color: "black",
    date: "2026-12-03",
  });
  assert.equal(result.matched, false);
  assert.equal(result.candidateCount, 0);
  assert.deepEqual(result.candidates, []);
});

test("verifyChallenge accepts matching secret tokens regardless of case or extra words", () => {
  const state = { attempts: 0, locked: false };
  const res = verifyChallenge(
    SAMPLE_ITEMS[0],
    "There is a small GREEN turtle keychain clipped inside!",
    state
  );
  assert.equal(res.ok, true);
  assert.equal(res.locked, false);
  assert.match(res.claimCode, /^BLC-WG-204-[A-Z0-9]{6}$/);
});

test("verifyChallenge rejects wrong answers and locks out after 3 failed attempts", () => {
  const state = { attempts: 0, locked: false };
  assert.equal(MAX_CHALLENGE_ATTEMPTS, 3);

  const r1 = verifyChallenge(SAMPLE_ITEMS[0], "red car keychain", state);
  assert.equal(r1.ok, false);
  assert.equal(r1.locked, false);
  assert.equal(r1.attemptsRemaining, 2);

  const r2 = verifyChallenge(SAMPLE_ITEMS[0], "blue bear charm", state);
  assert.equal(r2.ok, false);
  assert.equal(r2.locked, false);
  assert.equal(r2.attemptsRemaining, 1);

  const r3 = verifyChallenge(SAMPLE_ITEMS[0], "yellow star", state);
  assert.equal(r3.ok, false);
  assert.equal(r3.locked, true);
  assert.equal(r3.attemptsRemaining, 0);

  // Even the right answer must be refused once locked
  const r4 = verifyChallenge(SAMPLE_ITEMS[0], "green turtle", state);
  assert.equal(r4.ok, false);
  assert.equal(r4.locked, true);
});

test("createClaimReceipt produces verifiable SHA-256 digest and detects 1-byte tampering", async () => {
  const receipt = await createClaimReceipt({
    claimCode: "BLC-WG-204-AB12CD",
    candidateId: "WG-204",
    venueId: "windbell_grand",
    venueName: "Windbell Grand Hotel",
    pickupDesk: "Lobby Concierge Desk",
    pickupHours: "06:00-23:00 daily",
    issuedAt: "2026-12-03T07:00:00.000Z",
  });

  assert.equal(receipt.version, 1);
  assert.match(receipt.receiptHash, /^[a-f0-9]{64}$/);
  assert.equal("fullName" in receipt.payload, false);
  assert.equal("email" in receipt.payload, false);

  const checkValid = await verifyClaimReceipt(receipt);
  assert.equal(checkValid.valid, true);

  const tampered = structuredClone(receipt);
  tampered.payload.claimCode = "BLC-WG-204-AB12CE";
  const checkTampered = await verifyClaimReceipt(tampered);
  assert.equal(checkTampered.valid, false);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test "blanc/tests/protocol/vault-engine.test.mjs"`  
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `../../shared/protocol/vault-engine.js`.

- [ ] **Step 3: Write minimal implementation**

Write `/home/glennhkm/Documents/Agentic Web/blanc/shared/protocol/vault-engine.js`:

```javascript
// Deterministic Blanc Vault Protocol v1 core engine.
// Runs identically in Node.js 22+ and modern browsers with zero dependencies.

export const MAX_CHALLENGE_ATTEMPTS = 3;
const DATE_TOLERANCE_DAYS = 2;
const CLAIM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function normalizeText(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function parseIsoDateUtc(dateStr) {
  if (!dateStr || typeof dateStr !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(ms) ? null : ms;
}

function daysApart(dateA, dateB) {
  const a = parseIsoDateUtc(dateA);
  const b = parseIsoDateUtc(dateB);
  if (a === null || b === null) return null;
  return Math.abs(a - b) / (24 * 60 * 60 * 1000);
}

function tokenize(value) {
  const norm = normalizeText(value);
  return norm ? norm.split(" ") : [];
}

export function searchVault(items, query) {
  if (!Array.isArray(items) || !query || typeof query !== "object") {
    return { matched: false, candidateCount: 0, candidates: [] };
  }

  const targetCategory = normalizeText(query.category);
  const targetColorTokens = tokenize(query.color);
  const targetKeywords = tokenize(query.keywords);

  const candidates = [];

  for (const item of items) {
    if (normalizeText(item.category) !== targetCategory) continue;

    const itemColors = (item.colors || []).map(normalizeText);
    const colorMatches =
      targetColorTokens.length > 0 &&
      targetColorTokens.some((tok) => itemColors.includes(tok));
    if (!colorMatches) continue;

    if (query.date) {
      const diff = daysApart(item.foundDate, query.date);
      if (diff === null || diff > DATE_TOLERANCE_DAYS) continue;
    }

    const itemKeywords = new Set((item.keywords || []).map(normalizeText));
    const keywordOverlap = targetKeywords.filter((k) => itemKeywords.has(k)).length;
    const matchConfidence = keywordOverlap > 0 ? "high" : "possible";

    // Strictly return ONLY blind public fields — never secrets or internal notes.
    candidates.push({
      candidateId: String(item.candidateId),
      venueDesk: String(item.venueDesk),
      foundDate: String(item.foundDate),
      matchConfidence,
      challengePrompt: String(item.challengePrompt),
    });
  }

  return {
    matched: candidates.length > 0,
    candidateCount: candidates.length,
    candidates,
  };
}

function generateClaimCode(candidateId) {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  let suffix = "";
  for (const b of bytes) {
    suffix += CLAIM_ALPHABET[b % CLAIM_ALPHABET.length];
  }
  const cleanId = String(candidateId).toUpperCase().replace(/[^A-Z0-9-]/g, "");
  return `BLC-${cleanId}-${suffix}`;
}

export function verifyChallenge(item, submittedAnswer, attemptState) {
  if (!item || !attemptState) {
    return {
      ok: false,
      locked: false,
      attemptsRemaining: 0,
      reason: "Invalid verification request.",
    };
  }

  if (attemptState.locked || attemptState.attempts >= MAX_CHALLENGE_ATTEMPTS) {
    attemptState.locked = true;
    return {
      ok: false,
      locked: true,
      attemptsRemaining: 0,
      reason: "Verification locked after 3 failed attempts. Please visit the venue desk in person with photo ID.",
    };
  }

  const normalized = normalizeText(submittedAnswer);
  if (!normalized) {
    return {
      ok: false,
      locked: false,
      attemptsRemaining: MAX_CHALLENGE_ATTEMPTS - attemptState.attempts,
      reason: "Please enter an answer to the secret verification question.",
    };
  }

  const answerTokens = new Set(normalized.split(" "));
  const groups = Array.isArray(item.secretTokenGroups) ? item.secretTokenGroups : [];
  const allGroupsMatched =
    groups.length > 0 &&
    groups.every((group) =>
      group.some((synonym) => {
        const synNorm = normalizeText(synonym);
        return synNorm.includes(" ")
          ? normalized.includes(synNorm)
          : answerTokens.has(synNorm);
      })
    );

  if (allGroupsMatched) {
    return {
      ok: true,
      locked: false,
      attemptsRemaining: MAX_CHALLENGE_ATTEMPTS - attemptState.attempts,
      claimCode: generateClaimCode(item.candidateId),
    };
  }

  attemptState.attempts += 1;
  const remaining = Math.max(0, MAX_CHALLENGE_ATTEMPTS - attemptState.attempts);
  if (remaining === 0) {
    attemptState.locked = true;
  }

  return {
    ok: false,
    locked: attemptState.locked,
    attemptsRemaining: remaining,
    reason: attemptState.locked
      ? "That detail does not match our vault record. Verification is now locked after 3 attempts."
      : `That detail does not match our vault record. ${remaining} attempt(s) remaining.`,
  };
}

function canonicalPayload(details) {
  return {
    claimCode: String(details.claimCode),
    candidateId: String(details.candidateId),
    venueId: String(details.venueId),
    venueName: String(details.venueName),
    pickupDesk: String(details.pickupDesk),
    pickupHours: String(details.pickupHours),
    issuedAt: String(details.issuedAt || new Date().toISOString()),
  };
}

async function sha256Hex(text) {
  const encoded = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function createClaimReceipt(details) {
  const payload = canonicalPayload(details);
  const receiptHash = await sha256Hex(JSON.stringify(payload));
  return {
    version: 1,
    payload,
    receiptHash,
  };
}

export async function verifyClaimReceipt(receipt) {
  if (!receipt || receipt.version !== 1 || !receipt.payload || !receipt.receiptHash) {
    return { valid: false, expectedHash: "", actualHash: "" };
  }
  const payload = canonicalPayload(receipt.payload);
  const expectedHash = await sha256Hex(JSON.stringify(payload));
  const actualHash = String(receipt.receiptHash);
  return {
    valid: expectedHash === actualHash,
    expectedHash,
    actualHash,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test "blanc/tests/protocol/vault-engine.test.mjs"`  
Expected: PASS (6 tests passing, 0 failed).

- [ ] **Step 5: Commit check**

Check `.agent/config.yml` for `auto_commit`. Because `auto_commit: false`, skip commit and print: `Skipping commit (auto_commit: false).`

---

### Task 4: Privacy Boundary & ≤ 140-Char Outbound Guard (`blanc/shared/protocol/privacy-guard.js`)

**Files:**
- Create: `blanc/shared/protocol/privacy-guard.js`
- Test: `blanc/tests/protocol/privacy-guard.test.mjs`

- [ ] **Step 1: Write the failing test**

Write `/home/glennhkm/Documents/Agentic Web/blanc/tests/protocol/privacy-guard.test.mjs`:

```javascript
import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_CONSENT_CHARS,
  createPrivateVault,
  sanitizeOutboundQuery,
} from "../../shared/protocol/privacy-guard.js";

test("createPrivateVault keeps raw PII private and exposes only masked status in snapshot", () => {
  const vault = createPrivateVault({
    fullName: "Rina Pratama",
    email: "rina@example.com",
    phone: "+62-812-3456-7890",
    idNumber: "A9876543",
    secretDetails: "Green turtle keychain inside front pocket",
  });

  const snap = vault.snapshot();
  assert.equal(snap.lockedFieldCount, 5);
  assert.equal(snap.fields.fullName, true);
  assert.equal(snap.fields.email, true);
  assert.equal(snap.fields.phone, true);
  assert.equal(snap.fields.idNumber, true);
  assert.equal(snap.fields.secretDetails, true);

  const serialized = JSON.stringify(snap);
  assert.ok(!serialized.includes("Rina"));
  assert.ok(!serialized.includes("rina@example.com"));
  assert.ok(!serialized.includes("812"));
  assert.ok(!serialized.includes("A9876543"));
  assert.ok(!serialized.includes("turtle"));
});

test("sanitizeOutboundQuery strips emails, phones, and ID numbers and stays within 140 chars", () => {
  assert.equal(MAX_CONSENT_CHARS, 140);

  const res = sanitizeOutboundQuery({
    category: "backpack",
    color: "gray",
    date: "2026-12-02",
    keywords: "canvas laptop rina@example.com +62 812-3456-7890 passport P1234567",
  });

  assert.equal(res.withinConsentLimit, true);
  assert.ok(res.charCount <= 140);
  assert.ok(!res.outboundText.includes("rina@example.com"));
  assert.ok(!res.outboundText.includes("812"));
  assert.ok(!res.outboundText.includes("P1234567"));
  assert.ok(res.strippedTypes.includes("email"));
  assert.ok(res.strippedTypes.includes("phone"));
  assert.ok(res.strippedTypes.includes("id_number"));
  assert.ok(res.outboundText.includes("gray"));
  assert.ok(res.outboundText.includes("backpack"));
});

test("sanitizeOutboundQuery truncates overly long text cleanly to <= 140 chars", () => {
  const res = sanitizeOutboundQuery({
    category: "luggage",
    color: "navy",
    date: "2026-12-02",
    keywords: "very ".repeat(40) + "long description",
  });

  assert.ok(res.charCount <= 140);
  assert.equal(res.withinConsentLimit, true);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test "blanc/tests/protocol/privacy-guard.test.mjs"`  
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `../../shared/protocol/privacy-guard.js`.

- [ ] **Step 3: Write minimal implementation**

Write `/home/glennhkm/Documents/Agentic Web/blanc/shared/protocol/privacy-guard.js`:

```javascript
// Browser-local private context (sly_data) guard and outbound consent-card sanitizer.
// Ensures no PII leaves the browser during blind searches and requests stay <= 140 chars.

export const MAX_CONSENT_CHARS = 140;

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_RE = /(?:\+?\d[\d\s\-()]{6,}\d)/g;
const ID_RE = /\b(?:passport|id|nik|ktp)?\s*[A-Z]{1,2}\d{6,9}\b/gi;

export function createPrivateVault(initial = {}) {
  const store = {
    fullName: String(initial.fullName || "").trim(),
    email: String(initial.email || "").trim(),
    phone: String(initial.phone || "").trim(),
    idNumber: String(initial.idNumber || "").trim(),
    secretDetails: String(initial.secretDetails || "").trim(),
  };

  return {
    update(patch = {}) {
      for (const key of Object.keys(store)) {
        if (Object.hasOwn(patch, key)) {
          store[key] = String(patch[key] || "").trim();
        }
      }
      return this.snapshot();
    },
    clear() {
      for (const key of Object.keys(store)) {
        store[key] = "";
      }
      return this.snapshot();
    },
    // Masked status only — safe to render in the Privacy X-Ray panel or logs.
    snapshot() {
      const fields = {
        fullName: Boolean(store.fullName),
        email: Boolean(store.email),
        phone: Boolean(store.phone),
        idNumber: Boolean(store.idNumber),
        secretDetails: Boolean(store.secretDetails),
      };
      const lockedFieldCount = Object.values(fields).filter(Boolean).length;
      return {
        policy: "deny-by-default",
        forwardedToPeers: [],
        lockedFieldCount,
        fields,
      };
    },
  };
}

export function sanitizeOutboundQuery({ category = "", color = "", date = "", keywords = "" } = {}) {
  const strippedTypes = [];
  let cleanKeywords = String(keywords || "");

  const withoutEmail = cleanKeywords.replace(EMAIL_RE, " ");
  if (withoutEmail !== cleanKeywords) {
    strippedTypes.push("email");
    cleanKeywords = withoutEmail;
  }
  const withoutId = cleanKeywords.replace(ID_RE, " ");
  if (withoutId !== cleanKeywords) {
    strippedTypes.push("id_number");
    cleanKeywords = withoutId;
  }
  const withoutPhone = cleanKeywords.replace(PHONE_RE, " ");
  if (withoutPhone !== cleanKeywords) {
    strippedTypes.push("phone");
    cleanKeywords = withoutPhone;
  }

  cleanKeywords = cleanKeywords.replace(/\s+/g, " ").trim();

  const parts = [];
  const itemLabel = [String(color || "").trim(), String(category || "").trim()]
    .filter(Boolean)
    .join(" ");
  if (itemLabel) parts.push(`Check lost ${itemLabel}`);
  if (date) parts.push(`around ${String(date).trim()}`);
  if (cleanKeywords) parts.push(`(${cleanKeywords})`);

  let outboundText = parts.join(" ").replace(/\s+/g, " ").trim();
  if (outboundText.length > MAX_CONSENT_CHARS) {
    outboundText = `${outboundText.slice(0, MAX_CONSENT_CHARS - 1).trimEnd()}…`;
  }

  return {
    outboundText,
    charCount: outboundText.length,
    strippedTypes,
    withinConsentLimit: outboundText.length <= MAX_CONSENT_CHARS,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test "blanc/tests/protocol/privacy-guard.test.mjs"`  
Expected: PASS (3 tests passing, 0 failed).

- [ ] **Step 5: Commit check**

Check `.agent/config.yml` for `auto_commit`. Because `auto_commit: false`, skip commit and print: `Skipping commit (auto_commit: false).`

---

### Task 5: Official Runtime Sync & Integrity Verifier (`blanc/scripts/sync-runtime.mjs`)

**Files:**
- Create: `blanc/scripts/sync-runtime.mjs`
- Test: `blanc/tests/scripts/sync-runtime.test.mjs`

- [ ] **Step 1: Write the failing test**

Write `/home/glennhkm/Documents/Agentic Web/blanc/tests/scripts/sync-runtime.test.mjs`:

```javascript
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { syncRuntime, checkRuntimeParity } from "../../scripts/sync-runtime.mjs";

const OFFICIAL_RUNTIME = path.resolve(
  import.meta.dirname,
  "../../../skills/agentify-website/runtime"
);

test("syncRuntime copies official runtime unchanged and checkRuntimeParity detects 1-byte tamper", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "blanc-rt-"));
  const targetDir = path.join(tempRoot, "runtime");

  try {
    const copiedCount = await syncRuntime(OFFICIAL_RUNTIME, targetDir);
    assert.ok(copiedCount > 10, "expected runtime files to be copied");

    const okResult = await checkRuntimeParity(OFFICIAL_RUNTIME, targetDir);
    assert.equal(okResult.ok, true);
    assert.deepEqual(okResult.mismatches, []);

    // Tamper 1 byte in engine.js and ensure parity fails closed
    await writeFile(path.join(targetDir, "engine.js"), "// tampered\n", "utf8");
    const badResult = await checkRuntimeParity(OFFICIAL_RUNTIME, targetDir);
    assert.equal(badResult.ok, false);
    assert.ok(badResult.mismatches.some((m) => m.includes("engine.js")));
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test "blanc/tests/scripts/sync-runtime.test.mjs"`  
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `../../scripts/sync-runtime.mjs`.

- [ ] **Step 3: Write minimal implementation**

Write `/home/glennhkm/Documents/Agentic Web/blanc/scripts/sync-runtime.mjs`:

```javascript
// Copies skills/agentify-website/runtime/ unchanged into Blanc site folders
// and verifies byte-for-byte SHA-256 parity (--check).

import { createHash } from "node:crypto";
import { cp, readdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BLANC_ROOT = path.resolve(import.meta.dirname, "..");
const OFFICIAL_RUNTIME = path.resolve(BLANC_ROOT, "../skills/agentify-website/runtime");
const DEFAULT_SITE_DIRS = [
  "sites/alderfield-airport",
  "sites/larkspur-air",
  "sites/windbell-grand",
  "sites/blanc",
];

async function listFilesRecursive(root, prefix = "") {
  const entries = await readdir(root, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFilesRecursive(full, rel)));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files.sort();
}

async function hashFile(filePath) {
  const data = await readFile(filePath);
  return createHash("sha256").update(data).digest("hex");
}

export async function syncRuntime(sourceDir, targetDir) {
  await rm(targetDir, { recursive: true, force: true });
  await cp(sourceDir, targetDir, { recursive: true });
  const files = await listFilesRecursive(targetDir);
  return files.length;
}

export async function checkRuntimeParity(sourceDir, targetDir) {
  const mismatches = [];
  const sourceFiles = await listFilesRecursive(sourceDir);
  let targetFiles;
  try {
    targetFiles = await listFilesRecursive(targetDir);
  } catch {
    return { ok: false, mismatches: [`Missing runtime folder: ${targetDir}`] };
  }

  const targetSet = new Set(targetFiles);
  const sourceSet = new Set(sourceFiles);

  for (const rel of sourceFiles) {
    if (!targetSet.has(rel)) {
      mismatches.push(`Missing file: ${rel}`);
      continue;
    }
    const [srcHash, dstHash] = await Promise.all([
      hashFile(path.join(sourceDir, rel)),
      hashFile(path.join(targetDir, rel)),
    ]);
    if (srcHash !== dstHash) {
      mismatches.push(`Modified file: ${rel}`);
    }
  }

  for (const rel of targetFiles) {
    if (!sourceSet.has(rel)) {
      mismatches.push(`Extra file: ${rel}`);
    }
  }

  return { ok: mismatches.length === 0, mismatches };
}

async function pathExists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const checkOnly = process.argv.includes("--check");
  let hadError = false;
  let processed = 0;

  for (const relSite of DEFAULT_SITE_DIRS) {
    const siteDir = path.join(BLANC_ROOT, relSite);
    if (!(await pathExists(siteDir))) continue;
    processed += 1;
    const targetRuntime = path.join(siteDir, "runtime");
    if (checkOnly) {
      const res = await checkRuntimeParity(OFFICIAL_RUNTIME, targetRuntime);
      if (res.ok) {
        console.log(`OK: ${relSite}/runtime matches official runtime.`);
      } else {
        hadError = true;
        console.error(`ERROR: ${relSite}/runtime parity failed:`);
        for (const m of res.mismatches) console.error(`  - ${m}`);
      }
    } else {
      const count = await syncRuntime(OFFICIAL_RUNTIME, targetRuntime);
      console.log(`Synced ${count} runtime files -> ${relSite}/runtime`);
    }
  }

  if (processed === 0) {
    console.log("No site directories exist yet under blanc/sites/. Ready for Stage 2.");
  }
  if (hadError) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test "blanc/tests/scripts/sync-runtime.test.mjs"`  
Expected: PASS (1 test passing, 0 failed).

- [ ] **Step 5: Run CLI check**

Run: `node blanc/scripts/sync-runtime.mjs --check`  
Expected: `No site directories exist yet under blanc/sites/. Ready for Stage 2.`

- [ ] **Step 6: Commit check**

Check `.agent/config.yml` for `auto_commit`. Because `auto_commit: false`, skip commit and print: `Skipping commit (auto_commit: false).`

---

### Task 6: Multi-Origin Local Dev Launcher (`blanc/scripts/dev-all.mjs`) & Full Stage 1 Verification

**Files:**
- Create: `blanc/scripts/dev-all.mjs`

- [ ] **Step 1: Create `blanc/scripts/dev-all.mjs`**

Write `/home/glennhkm/Documents/Agentic Web/blanc/scripts/dev-all.mjs`:

```javascript
// Starts all existing Blanc sites on isolated loopback origins using the official serve_site.mjs.
// Blanc runs on localhost:8080 so its loopback API-key cookie never reaches 127.0.0.1 or [::1].

import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";

const BLANC_ROOT = path.resolve(import.meta.dirname, "..");
const SERVE_SCRIPT = path.resolve(BLANC_ROOT, "../skills/agentify-website/scripts/serve_site.mjs");

export const SITE_SERVERS = [
  { name: "Blanc", dir: "sites/blanc", args: ["--port", "8080", "--open-as", "localhost"] },
  { name: "Alderfield Airport", dir: "sites/alderfield-airport", args: ["--port", "8081", "--open-as", "127.0.0.1"] },
  { name: "Larkspur Air", dir: "sites/larkspur-air", args: ["--host", "::1", "--port", "8082"] },
  { name: "Windbell Grand Hotel", dir: "sites/windbell-grand", args: ["--port", "8083", "--open-as", "127.0.0.1"] },
];

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const children = [];

  for (const site of SITE_SERVERS) {
    const fullDir = path.join(BLANC_ROOT, site.dir);
    if (!(await exists(fullDir))) {
      console.log(`[skip] ${site.name} (${site.dir} not created yet)`);
      continue;
    }
    const child = spawn(process.execPath, [SERVE_SCRIPT, fullDir, ...site.args], {
      stdio: "inherit",
    });
    children.push(child);
  }

  if (children.length === 0) {
    console.log("No site directories exist yet under blanc/sites/. Build Stage 2 & Stage 3 first.");
    return;
  }

  const shutdown = () => {
    for (const child of children) child.kill("SIGINT");
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

await main();
```

- [ ] **Step 2: Verify `dev-all.mjs` runs cleanly before sites exist**

Run: `node blanc/scripts/dev-all.mjs`  
Expected: prints `[skip]` for the 4 site folders and exits cleanly with code 0.

- [ ] **Step 3: Run the complete Stage 1 test suite**

Run: `cd "/home/glennhkm/Documents/Agentic Web/blanc" && npm test`  
Expected: All 13 Stage 1 tests PASS (`schema.test.mjs`, `vault-engine.test.mjs`, `privacy-guard.test.mjs`, `sync-runtime.test.mjs`), 0 failures.

- [ ] **Step 4: Stage 1 Definition of Done Verification**

Verify every Stage 1 acceptance criterion:
- [ ] `blanc/package.json`, `blanc/LICENSE` (MIT), `blanc/.gitignore`, `blanc/README.md` exist with zero external npm dependencies.
- [ ] `npm test` inside `blanc/` passes 100% (13/13 tests).
- [ ] `npm run check-runtime` exits 0.
- [ ] Parent `cognizant-ai-labs/agentic-web` files remain untouched (`git diff` empty in parent repo).
- [ ] Manual commit note printed (`auto_commit: false` in `.agent/config.yml`).
