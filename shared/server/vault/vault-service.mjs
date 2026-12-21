// Public vault logic on the venue's database: blind search, blind candidate, and the claim with
// its deterministic challenge check, lockout and SHA-256 receipt (shared/protocol/vault-engine.js).
//
// Demo rules (spec §7.4):
// - Seed items are always ready: they stay searchable and claimable after a claim, and their
//   three-strike lockout counts per visitor (a salted IP hash), so one judge never locks another.
// - Items logged by staff behave like real items: claimable once, then gone from search; their
//   lockout counts per item until staff choose Unlock. They also expire after retentionDays.
// Nothing here stores a traveler's answer or search text.

import {
  MAX_CHALLENGE_ATTEMPTS,
  createClaimReceipt,
  searchVault,
  searchCategoriesFor,
  verifyChallenge,
} from "../../protocol/vault-engine.js";
import { checkClaimInputs } from "../../protocol/claim-inputs.js";

const DAY_MS = 24 * 60 * 60 * 1000;
export const STAFF_ITEM_KEY = "item";

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function parseJson(text, fallback) {
  try {
    const v = JSON.parse(text);
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

/** Database row -> the item shape vault-engine.js expects. */
export function rowToItem(row) {
  return {
    candidateId: row.candidate_id,
    title: row.title,
    category: row.category,
    colors: parseJson(row.colors, []),
    keywords: parseJson(row.keywords, []),
    foundDate: row.found_date,
    venueDesk: row.venue_desk,
    challengePrompt: row.challenge_prompt,
    secretTokenGroups: parseJson(row.secret_groups, []),
    internalDescription: row.internal_description,
    status: row.status,
    isSeed: row.is_seed === 1,
  };
}

/** Whether an item may be searched and claimed now. Seed items never expire (spec §7.8). */
export function isAvailable(item, { retentionDays, now }) {
  if (item.isSeed) return true;
  if (item.status !== "stored") return false;
  const found = Date.parse(`${item.foundDate}T00:00:00Z`);
  if (Number.isNaN(found)) return false;
  return found + Number(retentionDays || 0) * DAY_MS >= Date.parse(`${isoDay(now)}T00:00:00Z`);
}

const ITEM_COLUMNS =
  "candidate_id, title, category, colors, keywords, found_date, venue_desk, challenge_prompt, secret_groups, internal_description, status, is_seed";

/**
 * @param {{ db: object, config: object, now?: () => number }} options
 */
export function createVaultService({ db, config, now = Date.now }) {
  const c = config || {};

  async function loadItem(candidateId) {
    const id = String(candidateId || "").trim().toUpperCase();
    if (!id) return null;
    const row = await db.first(`SELECT ${ITEM_COLUMNS} FROM items WHERE candidate_id = ?`, id);
    return row ? rowToItem(row) : null;
  }

  async function logEvent(kind, candidateId = null, detail = "", staffId = null) {
    await db.run(
      "INSERT INTO events (at, kind, staff_id, candidate_id, detail) VALUES (?, ?, ?, ?, ?)",
      now(), kind, staffId, candidateId, detail
    );
  }

  return {
    async info() {
      return {
        ok: true,
        venueId: c.venueId,
        venueName: c.venueName,
        venueType: c.venueType,
        location: c.location,
        pickupDesk: c.pickupDesk,
        pickupHours: c.pickupHours,
        contactPhone: c.contactPhone,
        retentionDays: c.retentionDays,
        today: isoDay(now()),
        catalogPublic: false,
        lockoutPersistence: "venue-server",
        policyNote:
          "For anti-fraud protection, full vault listings are private. Provide your item category, color, and approximate date to check for a blind match.",
      };
    },

    async search(query) {
      if (!query || typeof query !== "object" || Array.isArray(query)) {
        return { ok: false, reason: "Please provide category and color to search.", field: "category" };
      }
      // The asked category plus the ones travelers confuse it with; searchVault ranks them.
      const categories = searchCategoriesFor(query.category);
      const rows = categories.length
        ? await db.all(
            `SELECT ${ITEM_COLUMNS} FROM items WHERE category IN (${categories.map(() => "?").join(", ")}) AND (is_seed = 1 OR status = 'stored') LIMIT 200`,
            ...categories
          )
        : [];
      const t = now();
      const items = rows.map(rowToItem).filter((it) => isAvailable(it, { retentionDays: c.retentionDays, now: t }));
      const res = searchVault(items, query);
      await logEvent("search", null, res.matched ? "matched" : "no match");
      return {
        ok: true,
        venueId: c.venueId,
        venueName: c.venueName,
        pickupDesk: c.pickupDesk,
        pickupHours: c.pickupHours,
        matched: res.matched,
        candidateCount: res.candidateCount,
        candidates: res.candidates,
      };
    },

    async candidate(candidateId) {
      const item = await loadItem(candidateId);
      if (!item) {
        return { ok: false, code: "not_found", reason: `No vault record found for candidate ID "${String(candidateId || "")}".` };
      }
      if (!isAvailable(item, { retentionDays: c.retentionDays, now: now() })) {
        return { ok: false, code: "already_claimed", reason: `Candidate ${item.candidateId} has already been claimed.` };
      }
      return {
        ok: true,
        candidateId: item.candidateId,
        venueDesk: item.venueDesk,
        foundDate: item.foundDate,
        challengePrompt: item.challengePrompt,
      };
    },

    /**
     * @param {object} input { candidateId, secretAnswer, claimantName, claimantContact }
     * @param {{ visitorKey: string, callerOrigin: string }} who
     */
    async claim(input, { visitorKey, callerOrigin } = {}) {
      const check = checkClaimInputs(input);
      if (!check.ok) return check;
      const item = await loadItem(check.candidateId);
      if (!item) {
        return {
          ok: false,
          field: "candidateId",
          code: "not_found",
          reason: `No vault record found for ID "${check.candidateId}".`,
        };
      }
      if (!isAvailable(item, { retentionDays: c.retentionDays, now: now() })) {
        return {
          ok: false,
          field: "candidateId",
          code: "already_claimed",
          reason: `Candidate ${item.candidateId} has already been claimed.`,
        };
      }

      const attemptKey = item.isSeed ? String(visitorKey || "v:unknown") : STAFF_ITEM_KEY;
      // Take an attempt atomically before checking the answer, so parallel requests cannot all read the
      // same count and slip past the lockout. No row back means this key is already locked.
      const reserved = await db.first(
        `INSERT INTO claim_attempts (candidate_id, visitor_key, attempts, locked, last_attempt_at) VALUES (?, ?, 1, 0, ?)
         ON CONFLICT(candidate_id, visitor_key) DO UPDATE SET attempts = attempts + 1, last_attempt_at = excluded.last_attempt_at
           WHERE locked = 0 AND attempts < ?
         RETURNING attempts`,
        item.candidateId, attemptKey, now(), MAX_CHALLENGE_ATTEMPTS
      );
      const before = reserved ? Number(reserved.attempts) - 1 : MAX_CHALLENGE_ATTEMPTS;
      const state = { attempts: before, locked: !reserved };
      const verdict = verifyChallenge(item, check.answer, state);
      const counted = !verdict.ok && reserved && state.attempts > before;
      if (reserved && !counted) {
        // A right answer, or a refusal that is not a wrong answer (empty, too long): give the attempt back.
        // Drop the row when nothing is left on it, so a first-try right answer leaves no empty attempt row.
        await db.batch([
          {
            sql: "UPDATE claim_attempts SET attempts = MAX(attempts - 1, 0) WHERE candidate_id = ? AND visitor_key = ?",
            params: [item.candidateId, attemptKey],
          },
          {
            sql: "DELETE FROM claim_attempts WHERE candidate_id = ? AND visitor_key = ? AND attempts = 0 AND locked = 0",
            params: [item.candidateId, attemptKey],
          },
        ]);
      }
      if (!verdict.ok) {
        const statements = [
          {
            sql: "INSERT INTO events (at, kind, candidate_id, detail) VALUES (?, ?, ?, ?)",
            params: [now(), verdict.locked ? "claim_locked" : "claim_refused", item.candidateId, ""],
          },
        ];
        if (counted && verdict.locked) {
          statements.push({
            sql: "UPDATE claim_attempts SET locked = 1 WHERE candidate_id = ? AND visitor_key = ?",
            params: [item.candidateId, attemptKey],
          });
        }
        await db.batch(statements);
        return {
          ok: false,
          field: "secretAnswer",
          code: verdict.locked ? "locked" : "wrong_answer",
          locked: verdict.locked,
          attemptsRemaining: verdict.attemptsRemaining,
          maxAttempts: MAX_CHALLENGE_ATTEMPTS,
          reason: verdict.reason,
        };
      }

      if (!item.isSeed) {
        const taken = await db.run(
          "UPDATE items SET status = 'claimed' WHERE candidate_id = ? AND status = 'stored'",
          item.candidateId
        );
        if (taken.changes !== 1) {
          return {
            ok: false,
            field: "candidateId",
            code: "already_claimed",
            reason: `Candidate ${item.candidateId} has already been claimed.`,
          };
        }
      }

      const receipt = await createClaimReceipt({
        claimCode: verdict.claimCode,
        candidateId: item.candidateId,
        venueId: c.venueId,
        venueName: c.venueName,
        pickupDesk: item.venueDesk || c.pickupDesk,
        pickupHours: c.pickupHours,
        issuedAt: new Date(now()).toISOString(),
      });
      await db.batch([
        {
          sql: `INSERT INTO claims (claim_code, candidate_id, receipt_hash, issued_at, claimant_name, claimant_contact,
                  caller_origin, is_seed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
          params: [
            receipt.payload.claimCode, item.candidateId, receipt.receiptHash, receipt.payload.issuedAt,
            check.name, check.contact, String(callerOrigin || "unknown"), now(),
          ],
        },
        {
          sql: "INSERT INTO events (at, kind, candidate_id, detail) VALUES (?, 'claim', ?, ?)",
          params: [now(), item.candidateId, receipt.payload.claimCode],
        },
      ]);

      const p = receipt.payload;
      return {
        ok: true,
        receipt,
        publicReceipt: {
          ok: true,
          claimCode: p.claimCode,
          candidateId: p.candidateId,
          venueId: p.venueId,
          venueName: p.venueName,
          pickupDesk: p.pickupDesk,
          pickupHours: p.pickupHours,
          issuedAt: p.issuedAt,
          receiptHash: receipt.receiptHash,
          note: "Verified deterministically by venue vault code. Claimant contact details stayed inside the venue window and were not returned to the caller.",
        },
      };
    },
  };
}
