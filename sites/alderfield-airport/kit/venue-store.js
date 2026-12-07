// Pure business logic for any Blanc-compatible lost-and-found venue.
// Wraps ../protocol/vault-engine.js so both Staff Console UI and cross-origin bridge actions share one set of rules.

import {
  MAX_CHALLENGE_ATTEMPTS,
  normalizeText,
  searchVault,
  verifyChallenge,
  createClaimReceipt,
} from "../protocol/vault-engine.js";
import { ITEM_CATEGORIES } from "../protocol/schema.js";

function todayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isValidCalendarDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || "").trim());
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const da = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, da));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === da;
}

function safeReadJson(storage, key, fallback) {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson(storage, key, value) {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota/privacy-mode errors
  }
}

function inferPrefix(items, venueId) {
  for (const it of items) {
    const m = /^([A-Z]{2,4})-(\d+)$/.exec(String(it?.candidateId || ""));
    if (m) return m[1];
  }
  const letters = String(venueId || "VN").replace(/[^a-z]/gi, "").slice(0, 2).toUpperCase();
  return letters || "VN";
}

export class VenueStore {
  constructor(config, { storage } = {}) {
    this.config = config && typeof config === "object" && !Array.isArray(config) ? config : {};
    this.items = Array.isArray(this.config.items) ? this.config.items : [];
    // ponytail: native origin-scoped localStorage lets Staff Console and bridge popup sync live without a backend.
    this.storage =
      storage !== undefined
        ? storage
        : typeof globalThis.localStorage !== "undefined"
          ? globalThis.localStorage
          : null;
    this.attemptMap = new Map();
    this.claimedMap = new Map();
    this.pendingClaims = new Set();
  }

  get staffItemsKey() {
    return `blanc_staff_items_v1_${this.config.venueId || "venue"}`;
  }

  get claimedStorageKey() {
    return `blanc_claimed_v1_${this.config.venueId || "venue"}`;
  }

  #readPersistedItems() {
    const stored = safeReadJson(this.storage, this.staffItemsKey, []);
    return Array.isArray(stored) ? stored.filter((it) => it && typeof it === "object" && !Array.isArray(it)) : [];
  }

  #readPersistedClaims() {
    const stored = safeReadJson(this.storage, this.claimedStorageKey, {});
    return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  }

  getAllItems() {
    return [...this.items, ...this.#readPersistedItems()];
  }

  getClaimRecord(candidateId) {
    if (this.claimedMap.has(candidateId)) return this.claimedMap.get(candidateId);
    const persisted = this.#readPersistedClaims();
    return Object.hasOwn(persisted, candidateId) ? persisted[candidateId] : null;
  }

  isClaimed(candidateId) {
    return Boolean(this.getClaimRecord(candidateId));
  }

  getPublicInfo() {
    const c = this.config;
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
      today: todayIso(),
      catalogPublic: false,
      lockoutPersistence: this.lockoutPersistence,
      policyNote:
        "For anti-fraud protection, full vault listings are private. Provide your item category, color, and approximate date to check for a blind match.",
    };
  }

  // Staff-only operational inventory view for the venue's own Console UI (never exposed to bridge/agent tools).
  getStaffInventory() {
    const persistedIds = new Set(this.#readPersistedItems().map((it) => it.candidateId));
    return this.getAllItems().map((item) => {
      const claim = this.getClaimRecord(item.candidateId);
      const claimCode = claim?.receipt?.payload?.claimCode || claim?.claimCode || null;
      return {
        candidateId: item.candidateId,
        category: item.category,
        colors: Array.isArray(item.colors) ? [...item.colors] : [],
        keywords: Array.isArray(item.keywords) ? [...item.keywords] : [],
        foundDate: item.foundDate,
        venueDesk: item.venueDesk || this.config.pickupDesk,
        challengePrompt: item.challengePrompt,
        staffNotes: item.staffNotes || "",
        status: claim ? "claimed" : "in_vault",
        claimCode,
        isCustom: persistedIds.has(item.candidateId),
      };
    });
  }

  addStaffItem(rawInput) {
    const input = rawInput && typeof rawInput === "object" && !Array.isArray(rawInput) ? rawInput : {};
    const category = String(input.category ?? "").trim().toLowerCase();
    if (!ITEM_CATEGORIES.includes(category)) {
      return { ok: false, field: "category", reason: "Select a valid item category." };
    }
    const colors = String(input.color ?? "")
      .split(/[,/]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (colors.length === 0 || colors[0].length < 2) {
      return { ok: false, field: "color", reason: "Enter a primary color (at least 2 characters)." };
    }
    const foundDate = String(input.foundDate ?? "").trim() || todayIso();
    if (!isValidCalendarDate(foundDate)) {
      return { ok: false, field: "foundDate", reason: "Enter a valid calendar date (YYYY-MM-DD)." };
    }
    const challengePrompt = String(input.challengePrompt ?? "").trim();
    if (challengePrompt.length < 8 || challengePrompt.length > 180) {
      return {
        ok: false,
        field: "challengePrompt",
        reason: "Enter a clear verification question (8–180 characters).",
      };
    }
    const secretTokens = normalizeText(input.secretAnswer)
      .split(" ")
      .filter((t) => t.length >= 2);
    if (secretTokens.length === 0) {
      return {
        ok: false,
        field: "secretAnswer",
        reason: "Enter the sealed secret answer (at least one 2+ char word/code).",
      };
    }

    const keywords = String(input.keywords ?? "")
      .split(/[\s,]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 8);
    const venueDesk = String(input.venueDesk ?? "").trim() || this.config.pickupDesk || "Lost & Found Desk";
    const staffNotes = String(input.staffNotes ?? "").trim().slice(0, 140);

    const all = this.getAllItems();
    const prefix = inferPrefix(all, this.config.venueId);
    let maxNum = 100;
    for (const it of all) {
      const m = /^[A-Z]{2,4}-(\d+)$/.exec(String(it?.candidateId || ""));
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
    const candidateId = `${prefix}-${maxNum + 1}`;

    const item = {
      candidateId,
      category,
      colors,
      keywords,
      foundDate,
      venueDesk,
      challengePrompt,
      secretTokenGroups: secretTokens.slice(0, 4).map((tok) => [tok]),
      staffNotes: staffNotes || "Logged via Staff Vault Console.",
    };

    const persisted = this.#readPersistedItems();
    persisted.unshift(item);
    safeWriteJson(this.storage, this.staffItemsKey, persisted);
    return { ok: true, item };
  }

  resetDemoVaultState() {
    this.attemptMap.clear();
    this.claimedMap.clear();
    if (this.storage) {
      try {
        this.storage.removeItem(this.staffItemsKey);
        this.storage.removeItem(this.claimedStorageKey);
        this.storage.removeItem(this.attemptsStorageKey);
      } catch {
        // ignore storage errors
      }
    }
  }

  findItemById(candidateId) {
    const clean = typeof candidateId === "string" ? candidateId.trim().toUpperCase() : "";
    if (!clean) return null;
    return (
      this.getAllItems().find(
        (it) =>
          it &&
          typeof it === "object" &&
          !Array.isArray(it) &&
          typeof it.candidateId === "string" &&
          it.candidateId.toUpperCase() === clean
      ) || null
    );
  }

  getBlindCandidate(candidateId) {
    const item = this.findItemById(candidateId);
    if (!item) return null;
    if (this.isClaimed(item.candidateId)) {
      return { alreadyClaimed: true, candidateId: item.candidateId };
    }
    return {
      alreadyClaimed: false,
      candidateId: item.candidateId,
      venueDesk: item.venueDesk,
      foundDate: item.foundDate,
      challengePrompt: item.challengePrompt,
    };
  }

  search(query) {
    if (!query || typeof query !== "object" || Array.isArray(query)) {
      return { ok: false, reason: "Please provide category and color to search.", field: "category" };
    }
    const availableItems = this.getAllItems().filter(
      (it) => it && typeof it === "object" && !Array.isArray(it) && !this.isClaimed(it.candidateId)
    );
    const res = searchVault(availableItems, query);
    return {
      ok: true,
      venueId: this.config.venueId,
      venueName: this.config.venueName,
      pickupDesk: this.config.pickupDesk,
      pickupHours: this.config.pickupHours,
      matched: res.matched,
      candidateCount: res.candidateCount,
      candidates: res.candidates,
    };
  }

  checkClaimInputs(rawInput) {
    const input = rawInput && typeof rawInput === "object" && !Array.isArray(rawInput) ? rawInput : {};
    const { candidateId, secretAnswer, claimantName, claimantContact } = input;
    const item = this.findItemById(candidateId);
    if (!item) {
      const displayId = typeof candidateId === "string" ? candidateId : "";
      return { ok: false, field: "candidateId", reason: `No vault record found for ID "${displayId}".` };
    }
    if (this.isClaimed(item.candidateId)) {
      return {
        ok: false,
        field: "candidateId",
        reason: `Candidate ${item.candidateId} has already been verified and claimed in this session.`,
      };
    }
    if (this.pendingClaims.has(item.candidateId)) {
      return {
        ok: false,
        field: "candidateId",
        reason: `Claim verification for ${item.candidateId} is already in progress.`,
      };
    }
    const name = typeof claimantName === "string" ? claimantName.trim() : "";
    if (name.length < 2) {
      return { ok: false, field: "claimantName", reason: "Please enter your full name (at least 2 characters)." };
    }
    const contact = typeof claimantContact === "string" ? claimantContact.trim() : "";
    if (contact.length < 5) {
      return {
        ok: false,
        field: "claimantContact",
        reason: "Please enter a valid email address or phone number for pickup notification.",
      };
    }
    const answer = typeof secretAnswer === "string" ? secretAnswer.trim() : "";
    if (!answer) {
      return {
        ok: false,
        field: "secretAnswer",
        reason: "Please answer the secret verification question.",
      };
    }
    return { ok: true, item, name, contact, answer };
  }

  get attemptsStorageKey() {
    return `blanc_attempts_v1_${this.config.venueId || "venue"}`;
  }

  get lockoutPersistence() {
    return this.storage ? "origin-storage" : "memory";
  }

  #readAttemptRecords() {
    const raw = safeReadJson(this.storage, this.attemptsStorageKey, {});
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  }

  #persistAttemptState(candidateId, state) {
    if (!this.storage) return;
    const all = this.#readAttemptRecords();
    all[candidateId] = {
      attempts: state.attempts,
      locked: state.locked === true,
      updatedAt: new Date().toISOString(),
    };
    safeWriteJson(this.storage, this.attemptsStorageKey, all);
  }

  // Origin storage is the source of truth so that closing/reopening the claim popup,
  // reloading the page, or using a second tab cannot reset the 3-attempt counter.
  // Fail closed: take the stricter of the in-memory and persisted state.
  getAttemptState(candidateId) {
    const records = this.#readAttemptRecords();
    const rec = Object.hasOwn(records, candidateId) ? records[candidateId] : null;
    const storedAttempts = Number.isInteger(rec?.attempts) && rec.attempts >= 0 ? rec.attempts : 0;
    const storedLocked = rec?.locked === true;
    const mem = this.attemptMap.get(candidateId) || { attempts: 0, locked: false };
    const memAttempts = Number.isInteger(mem.attempts) && mem.attempts >= 0 ? mem.attempts : 0;
    const state = {
      attempts: Math.max(storedAttempts, memAttempts),
      locked: storedLocked || mem.locked === true,
    };
    this.attemptMap.set(candidateId, state);
    return state;
  }

  async verifyAndIssueClaim(rawInput) {
    const check = this.checkClaimInputs(rawInput);
    if (!check.ok) {
      return check;
    }

    const candidateId = check.item.candidateId;
    if (this.pendingClaims.has(candidateId)) {
      return {
        ok: false,
        field: "candidateId",
        reason: `Claim verification for ${candidateId} is already in progress.`,
      };
    }

    let verdict;
    try {
      const attemptState = this.getAttemptState(candidateId);
      verdict = verifyChallenge(check.item, check.answer, attemptState);
      this.#persistAttemptState(candidateId, attemptState);
    } catch {
      return {
        ok: false,
        field: "secretAnswer",
        reason: "Unable to complete cryptographic claim verification in this browser context.",
      };
    }

    if (!verdict.ok) {
      return {
        ok: false,
        field: "secretAnswer",
        locked: verdict.locked,
        attemptsRemaining: verdict.attemptsRemaining,
        maxAttempts: MAX_CHALLENGE_ATTEMPTS,
        reason: verdict.reason,
      };
    }

    this.pendingClaims.add(candidateId);
    try {
      const receipt = await createClaimReceipt({
        claimCode: verdict.claimCode,
        candidateId,
        venueId: this.config.venueId,
        venueName: this.config.venueName,
        pickupDesk: check.item.venueDesk || this.config.pickupDesk,
        pickupHours: this.config.pickupHours,
        issuedAt: new Date().toISOString(),
      });

      const record = {
        receipt,
        claimCode: receipt.payload.claimCode,
        issuedAt: receipt.payload.issuedAt,
      };
      this.claimedMap.set(candidateId, record);

      const persistedClaims = this.#readPersistedClaims();
      persistedClaims[candidateId] = {
        claimCode: receipt.payload.claimCode,
        issuedAt: receipt.payload.issuedAt,
      };
      safeWriteJson(this.storage, this.claimedStorageKey, persistedClaims);

      const publicReceipt = {
        ok: true,
        claimCode: receipt.payload.claimCode,
        candidateId: receipt.payload.candidateId,
        venueId: receipt.payload.venueId,
        venueName: receipt.payload.venueName,
        pickupDesk: receipt.payload.pickupDesk,
        pickupHours: receipt.payload.pickupHours,
        issuedAt: receipt.payload.issuedAt,
        receiptHash: receipt.receiptHash,
        note: "Verified deterministically by venue vault code. Claimant contact details stayed inside the venue window and were not returned to the caller.",
      };

      return {
        ok: true,
        receipt,
        publicReceipt,
      };
    } catch {
      return {
        ok: false,
        field: "secretAnswer",
        reason: "Unable to complete cryptographic claim verification in this browser context.",
      };
    } finally {
      this.pendingClaims.delete(candidateId);
    }
  }
}
