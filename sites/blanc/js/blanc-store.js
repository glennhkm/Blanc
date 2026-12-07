// Pure state manager for the Blanc Detective Travel Board.
// Keeps claimant PII inside createPrivateVault (sly_data) and tracks live route progress.

import { createPrivateVault, sanitizeOutboundQuery } from "../protocol/privacy-guard.js";
import { ITEM_CATEGORIES } from "../protocol/schema.js";
import { VENUES, ECOSYSTEM_PEERS, DEMO_SCENARIOS } from "./blanc-config.js";
import { isValidCalendarDate } from "./date-parser.js";
import { shouldOfferFlightRights as shouldOfferFlightRightsRule } from "./investigation-runner.js";

const VALID_STATUSES = new Set([
  "idle",
  "awaiting_consent",
  "checking",
  "no_match",
  "matched",
  "declined",
  "error",
  "verified",
]);

const RESET_MATCH_STATUSES = new Set(["no_match", "declined", "error", "idle"]);
const VALID_VENUE_IDS = new Set(VENUES.map((v) => v.venueId));

const RECEIPT_PAYLOAD_KEYS = [
  "claimCode",
  "candidateId",
  "venueId",
  "venueName",
  "pickupDesk",
  "pickupHours",
  "issuedAt",
];

const CANONICAL_CLAIM_CODE_RE = /^BLC-[A-Z0-9]{1,8}-\d{1,6}-[A-Z0-9]{4,12}$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function truncateSafe(text, maxLen) {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen).replace(/[\uD800-\uDBFF]$/, "").trim();
}

function sanitizeClaimCode(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (CANONICAL_CLAIM_CODE_RE.test(trimmed)) return trimmed;
  const clean = sanitizeOutboundQuery({ keywords: trimmed }).sanitizedFields?.keywords ?? "";
  return clean.trim();
}

function sanitizeReceiptField(value, maxLen = 120) {
  if (typeof value !== "string") return "";
  const clean = sanitizeOutboundQuery({ keywords: value }).sanitizedFields?.keywords ?? "";
  return truncateSafe(clean, maxLen);
}

function sanitizeReceiptHash(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return SHA256_HEX_RE.test(trimmed) ? trimmed.toLowerCase() : "";
}

function sanitizeReceiptEnvelope(envelope) {
  if (!isPlainObject(envelope) || envelope.version !== 1 || !isPlainObject(envelope.payload)) {
    return null;
  }
  const receiptHash = sanitizeReceiptHash(envelope.receiptHash);
  if (!receiptHash) return null;

  const payload = {};
  for (const key of RECEIPT_PAYLOAD_KEYS) {
    const val = envelope.payload[key];
    if (typeof val !== "string" || val.trim().length === 0) return null;
    if (key === "claimCode") {
      const cleanCode = sanitizeClaimCode(val);
      if (cleanCode.length < 2 || cleanCode.length > 40 || cleanCode !== val.trim()) return null;
    } else {
      const check = sanitizeOutboundQuery({ keywords: val });
      if (check.strippedTypes.length > 0) return null;
    }
    payload[key] = val;
  }

  return {
    version: 1,
    payload,
    receiptHash,
  };
}

function cloneReceipt(r) {
  const copy = {
    claimCode: r.claimCode,
    candidateId: r.candidateId,
    venueId: r.venueId,
    venueName: r.venueName,
    pickupDesk: r.pickupDesk,
    pickupHours: r.pickupHours,
    issuedAt: r.issuedAt,
    receiptHash: r.receiptHash,
    signatureValid: Boolean(r.signatureValid),
  };
  if (r.receiptEnvelope) {
    copy.receiptEnvelope = {
      version: 1,
      payload: { ...r.receiptEnvelope.payload },
      receiptHash: r.receiptEnvelope.receiptHash,
    };
  }
  return copy;
}

function cloneCandidates(candidates) {
  if (!Array.isArray(candidates)) return [];
  return candidates.map((c) => (isPlainObject(c) ? { ...c } : c));
}

function cloneEcosystemPeers() {
  const cloned = {};
  for (const [key, peer] of Object.entries(ECOSYSTEM_PEERS)) {
    cloned[key] = { ...peer };
  }
  return cloned;
}

function emptyStrippedByField() {
  return {
    category: [],
    color: [],
    date: [],
    keywords: [],
  };
}

export class BlancStore {
  constructor() {
    this.privateVault = createPrivateVault();
    this.report = {
      category: "backpack",
      color: "gray",
      date: "2026-12-02",
      keywords: "canvas laptop",
    };
    this.draftStrippedByField = emptyStrippedByField();
    this.selectedVenueIds = VENUES.map((v) => v.venueId);
    this.activeScenarioId = null;
    this.venueStates = new Map();
    this.receipts = [];
    this.resetVenueStates();
  }

  #buildSanitizedSnapshot() {
    const rawPreview = sanitizeOutboundQuery(this.report);
    const mergedStripped = Array.from(
      new Set([
        ...this.draftStrippedByField.category,
        ...this.draftStrippedByField.color,
        ...this.draftStrippedByField.date,
        ...this.draftStrippedByField.keywords,
        ...rawPreview.strippedTypes,
      ])
    );
    const fields = rawPreview.sanitizedFields || {};
    const category = ITEM_CATEGORIES.includes(fields.category) ? fields.category : "other";
    const color = fields.color || "";
    const date = fields.date ?? "";
    const keywords = fields.keywords ?? "";
    return {
      preview: {
        ...rawPreview,
        strippedTypes: mergedStripped,
        sanitizedFields: { category, color, date, keywords },
      },
      sanitizedReport: { category, color, date, keywords },
    };
  }

  resetVenueStates() {
    this.venueStates.clear();
    for (const v of VENUES) {
      this.venueStates.set(v.venueId, {
        venueId: v.venueId,
        venueName: v.venueName,
        origin: v.origin,
        pageUrl: v.pageUrl,
        status: "idle",
        matched: false,
        candidates: [],
        message: "Ready to check upon your consent.",
        checkedAt: null,
      });
    }
  }

  updatePrivateVault(patch) {
    return this.privateVault.update(patch);
  }

  // Local display only (next to a match, on the Blanc origin). Never sent anywhere.
  getOwnerNote() {
    return this.privateVault.ownerNote();
  }

  // Raw private values for the runtime's sly_data only (see js/sly-bridge.js).
  exportForSlyData() {
    return this.privateVault.exportForSlyData();
  }

  clearPrivateVault() {
    return this.privateVault.clear();
  }

  setReportDraft(draft) {
    if (!isPlainObject(draft)) {
      return { ok: false, reason: "Invalid report draft." };
    }

    const nextReport = { ...this.report };
    const nextStripped = {
      category: [...this.draftStrippedByField.category],
      color: [...this.draftStrippedByField.color],
      date: [...this.draftStrippedByField.date],
      keywords: [...this.draftStrippedByField.keywords],
    };
    let nextSelectedIds = [...this.selectedVenueIds];

    if (draft.category !== undefined) {
      if (typeof draft.category !== "string") {
        return { ok: false, field: "category", reason: "Category must be a string." };
      }
      const cat = draft.category.trim().toLowerCase();
      if (!ITEM_CATEGORIES.includes(cat)) {
        return { ok: false, field: "category", reason: `Unsupported category "${draft.category}".` };
      }
      nextReport.category = cat;
      nextStripped.category = [];
    }

    if (draft.color !== undefined) {
      if (typeof draft.color !== "string") {
        return {
          ok: false,
          field: "color",
          reason: "Primary color must be 2-32 characters of non-personal text.",
        };
      }
      const rawCol = draft.color.trim();
      const colCheck = sanitizeOutboundQuery({ color: rawCol });
      const cleanCol = colCheck.sanitizedFields?.color ?? "";
      if (cleanCol.length < 2 || cleanCol.length > 32) {
        return {
          ok: false,
          field: "color",
          reason: "Primary color must be 2-32 characters of non-personal text.",
        };
      }
      nextReport.color = cleanCol;
      nextStripped.color = [...colCheck.strippedTypes];
    }

    if (draft.date !== undefined) {
      if (draft.date === null) {
        nextReport.date = "";
        nextStripped.date = [];
      } else if (typeof draft.date !== "string") {
        return { ok: false, field: "date", reason: "Date must be a real calendar date (YYYY-MM-DD)." };
      } else {
        const dt = draft.date.trim();
        if (dt && !isValidCalendarDate(dt)) {
          return { ok: false, field: "date", reason: "Date must be a real calendar date (YYYY-MM-DD)." };
        }
        nextReport.date = dt;
        nextStripped.date = [];
      }
    }

    if (draft.keywords !== undefined) {
      if (draft.keywords === null) {
        nextReport.keywords = "";
        nextStripped.keywords = [];
      } else if (typeof draft.keywords !== "string") {
        return { ok: false, field: "keywords", reason: "Keywords must be a string." };
      } else {
        // Strip PII BEFORE slicing to 80 chars so PII crossing char 80 cannot bypass sanitization.
        const kwCheck = sanitizeOutboundQuery({ keywords: draft.keywords.trim() });
        const cleanKw = kwCheck.sanitizedFields?.keywords ?? "";
        nextReport.keywords = truncateSafe(cleanKw, 80);
        nextStripped.keywords = [...kwCheck.strippedTypes];
      }
    }

    if (draft.selectedVenueIds !== undefined) {
      if (!Array.isArray(draft.selectedVenueIds)) {
        return { ok: false, field: "selectedVenueIds", reason: "Select at least one valid venue." };
      }
      const filtered = Array.from(
        new Set(draft.selectedVenueIds.filter((id) => VALID_VENUE_IDS.has(id)))
      );
      if (filtered.length === 0) {
        return { ok: false, field: "selectedVenueIds", reason: "Select at least one valid venue." };
      }
      nextSelectedIds = filtered;
    }

    this.report = nextReport;
    this.draftStrippedByField = nextStripped;
    this.selectedVenueIds = nextSelectedIds;
    this.activeScenarioId = null;
    this.resetVenueStates();
    return { ok: true, state: this.getState() };
  }

  loadScenario(scenarioId) {
    const scenario = DEMO_SCENARIOS.find((s) => s.id === scenarioId);
    if (!scenario) {
      return { ok: false, reason: `Unknown scenario "${scenarioId}".` };
    }
    this.activeScenarioId = scenario.id;
    this.privateVault.clear();
    this.privateVault.update(scenario.samplePrivateVault);
    this.report = { ...scenario.report };
    this.draftStrippedByField = emptyStrippedByField();
    this.selectedVenueIds = [...scenario.selectedVenueIds];
    this.resetVenueStates();

    const safeScenario = {
      id: scenario.id,
      title: scenario.title,
      badge: scenario.badge,
      summary: scenario.summary,
      report: { ...scenario.report },
      selectedVenueIds: [...scenario.selectedVenueIds],
      verificationHint: scenario.verificationHint,
    };

    return { ok: true, scenario: safeScenario, state: this.getState() };
  }

  setVenueStatus(venueId, status, payload = {}) {
    if (!this.venueStates.has(venueId) || !VALID_STATUSES.has(status)) return null;
    const safePayload = isPlainObject(payload) ? payload : {};
    const prev = this.venueStates.get(venueId);
    const shouldResetMatch = RESET_MATCH_STATUSES.has(status);

    const matched =
      safePayload.matched !== undefined
        ? Boolean(safePayload.matched)
        : shouldResetMatch
          ? false
          : prev.matched;

    const candidates = Array.isArray(safePayload.candidates)
      ? cloneCandidates(safePayload.candidates)
      : shouldResetMatch
        ? []
        : cloneCandidates(prev.candidates);

    const next = {
      ...prev,
      status,
      matched,
      candidates,
      message: typeof safePayload.message === "string" ? safePayload.message : prev.message,
      checkedAt: status === "idle" ? null : new Date().toISOString(),
    };
    this.venueStates.set(venueId, next);
    return { ...next, candidates: cloneCandidates(next.candidates) };
  }

  recordReceipt(receipt) {
    if (!isPlainObject(receipt)) {
      return { ok: false, reason: "Invalid receipt payload." };
    }
    const cleanCode = sanitizeClaimCode(receipt.claimCode);
    if (cleanCode.length < 2 || cleanCode.length > 40) {
      return { ok: false, reason: "Missing or invalid claimCode in receipt." };
    }

    const venueId = VALID_VENUE_IDS.has(receipt.venueId) ? receipt.venueId : "";
    const cleanReceipt = {
      claimCode: cleanCode,
      candidateId: sanitizeReceiptField(receipt.candidateId, 32),
      venueId,
      venueName: sanitizeReceiptField(receipt.venueName, 80),
      pickupDesk: sanitizeReceiptField(receipt.pickupDesk, 120),
      pickupHours: sanitizeReceiptField(receipt.pickupHours, 80),
      issuedAt: sanitizeReceiptField(receipt.issuedAt, 64),
      receiptHash: sanitizeReceiptHash(receipt.receiptHash),
      signatureValid: Boolean(receipt.signatureValid),
    };

    const envelope = sanitizeReceiptEnvelope(receipt.receiptEnvelope);
    if (envelope) {
      cleanReceipt.receiptEnvelope = envelope;
    }

    this.receipts.unshift(cleanReceipt);
    if (cleanReceipt.venueId && this.venueStates.has(cleanReceipt.venueId)) {
      this.setVenueStatus(cleanReceipt.venueId, "verified", {
        matched: true,
        message: `Claim verified (${cleanReceipt.claimCode})`,
      });
    }
    return { ok: true, receipt: cloneReceipt(cleanReceipt) };
  }

  getSanitizedSearchArgs() {
    const { preview, sanitizedReport } = this.#buildSanitizedSnapshot();
    const { category, color, date, keywords } = sanitizedReport;
    return {
      preview,
      args: {
        category,
        color,
        ...(date ? { date } : {}),
        ...(keywords ? { keywords } : {}),
      },
    };
  }

  shouldOfferFlightRights() {
    const statuses = this.selectedVenueIds
      .map((id) => this.venueStates.get(id))
      .filter(Boolean)
      .map((v) => ({ venueId: v.venueId, status: v.status }));
    return shouldOfferFlightRightsRule({ category: this.report.category, statuses });
  }

  getState() {
    const { preview, sanitizedReport } = this.#buildSanitizedSnapshot();
    return {
      ok: true,
      activeScenarioId: this.activeScenarioId,
      report: sanitizedReport,
      selectedVenueIds: [...this.selectedVenueIds],
      outboundPreview: preview,
      privacyVault: this.privateVault.snapshot(),
      venues: VENUES.map((v) => {
        const st = this.venueStates.get(v.venueId);
        return {
          ...v,
          ...(st ? { ...st, candidates: cloneCandidates(st.candidates) } : {}),
        };
      }),
      ecosystemPeers: cloneEcosystemPeers(),
      receipts: this.receipts.map(cloneReceipt),
      shouldOfferFlightRights: this.shouldOfferFlightRights(),
    };
  }
}
