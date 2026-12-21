// Cross-origin popup verification window for Blanc-compatible venue sites.
// Opens on the venue's own origin so secret answers and claimant PII never pass through callers.

import { CLAIM_LOST_ITEM_SCHEMA } from "../protocol/schema.js";
import { createVenueApi } from "./venue-api.js";

function el(tag, text = "", className = "") {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function hostOf(origin) {
  try {
    return new URL(origin).host || "another site";
  } catch {
    return "another site";
  }
}

function filterExactOrigins(origins) {
  if (!Array.isArray(origins)) return [];
  const seen = new Set();
  const valid = [];
  for (const raw of origins) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "*") continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
      if (parsed.username || parsed.password) continue;
      if (parsed.origin !== trimmed) continue;
      if (!seen.has(parsed.origin)) {
        seen.add(parsed.origin);
        valid.push(parsed.origin);
      }
    } catch {
      continue;
    }
  }
  return valid;
}

/**
 * @param {object} venueConfig public desk facts plus allowedClaimOrigins
 * @param {{ api?: ReturnType<typeof createVenueApi> }} options defaults to this venue's own API
 */
export function createClaimWindow(venueConfig, { api } = {}) {
  const safeConfig =
    venueConfig && typeof venueConfig === "object" && !Array.isArray(venueConfig)
      ? venueConfig
      : {};
  const allowedOrigins = filterExactOrigins(safeConfig.allowedClaimOrigins);
  const vault = api || createVenueApi({ base: new URL("../", import.meta.url), venueName: safeConfig.venueName });

  return {
    definition() {
      return {
        name: "claim_lost_item",
        description:
          "Open this venue's own verification window for a candidateId returned by search_lost_items. The visitor answers the secret challenge question and types their own name and contact directly inside this venue's window — NEVER ask for them in chat. Returns only the non-PII SHA-256 claim receipt (claimCode, pickupDesk, pickupHours, receiptHash) or ok false if refused or cancelled.",
        effect: "irreversible",
        availability: "bridge",
        callerOrigins: [...allowedOrigins],
        confirmsInWindow: true,
        inputSchema: CLAIM_LOST_ITEM_SCHEMA,
        async execute(args, context) {
          const candidateId = typeof args?.candidateId === "string" ? args.candidateId : "";
          const candidate = await vault.getBlindCandidate(candidateId);
          if (!candidate.ok) {
            return { ok: false, reason: candidate.reason };
          }
          if (typeof document === "undefined") {
            return {
              ok: false,
              reason: "Claim verification window requires a browser window.",
            };
          }
          return new Promise((resolve) => {
            renderPopupWindow({
              venueConfig: safeConfig,
              vault,
              candidate,
              callerOrigin: typeof context?.callerOrigin === "string" ? context.callerOrigin : "",
              callerHost: hostOf(context?.callerOrigin),
              resolve,
            });
          });
        },
      };
    },
  };
}

function renderPopupWindow({ venueConfig, vault, candidate, callerOrigin, callerHost, resolve }) {
  let done = false;
  let submitting = false;
  document.title = `Verify & Claim — ${venueConfig.venueName}`;

  const sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../styles.css", import.meta.url).href;
  document.head.append(sheet);
  document.body.classList.add("claim-window-body");

  const header = el("header", "", "venue-header claim-header");
  const brand = el("div", "", "venue-brand");
  brand.append(
    el("span", venueConfig.venueName, "venue-brand-title"),
    el("span", "Verification", "venue-badge")
  );
  header.append(brand);

  const main = el("main", "", "claim-main");
  const intro = el("section", "", "venue-card");
  intro.append(
    el("h1", `Is ${candidate.candidateId} yours?`),
    el(
      "p",
      `Requested by ${callerHost}. Your answer, name and contact stay on ${venueConfig.venueName}. ${callerHost} only receives a claim code and a SHA-256 receipt digest.`,
      "lede"
    ),
    el(
      "p",
      "Fictional demo venue. No real lost property is stored.",
      "demo-pill"
    )
  );

  const challengeCard = el("section", "", "venue-card challenge-box");
  challengeCard.append(
    el("h2", "Security question"),
    el("p", candidate.challengePrompt, "challenge-prompt"),
    el("p", "Give one short answer. A list of guesses counts as a wrong answer.", "muted small"),
    el("p", `${candidate.venueDesk} · found ${candidate.foundDate}`, "muted small")
  );

  const form = el("form", "", "venue-card claim-form");
  form.noValidate = true;

  const errorBanner = el("p", "", "field-error");
  errorBanner.setAttribute("role", "alert");
  errorBanner.hidden = true;

  const answerWrap = makeField(
    "secretAnswer",
    "Your answer",
    "text",
    "off",
    160
  );
  const nameWrap = makeField(
    "claimantName",
    "Full name (stays on this website)",
    "text",
    "name",
    80
  );
  const contactWrap = makeField(
    "claimantContact",
    "Email or phone (stays on this website)",
    "text",
    "email",
    120
  );

  const submitBtn = el("button", "Verify and claim", "btn-primary");
  submitBtn.type = "submit";
  const cancelBtn = el("button", "Cancel", "btn-secondary");
  cancelBtn.type = "button";
  const actions = el("div", "", "form-actions");
  actions.append(submitBtn, cancelBtn);

  form.append(errorBanner, answerWrap, nameWrap, contactWrap, actions);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (done || submitting) return;
    submitting = true;
    submitBtn.disabled = true;
    errorBanner.hidden = true;

    let result;
    try {
      result = await vault.claim({
        candidateId: candidate.candidateId,
        secretAnswer: form.elements.secretAnswer.value,
        claimantName: form.elements.claimantName.value,
        claimantContact: form.elements.claimantContact.value,
        callerOrigin,
      });
    } catch {
      result = {
        ok: false,
        field: "secretAnswer",
        reason: "Unable to complete claim verification right now. Please try again.",
      };
    } finally {
      submitting = false;
    }

    if (!result.ok) {
      errorBanner.textContent = result.reason;
      errorBanner.hidden = false;
      if (result.locked) {
        submitBtn.disabled = true;
        form.elements.secretAnswer.disabled = true;
        form.elements.claimantName.disabled = true;
        form.elements.claimantContact.disabled = true;
        cancelBtn.focus();
      } else {
        submitBtn.disabled = false;
        (result.field && form.elements[result.field] ? form.elements[result.field] : form.elements.secretAnswer).focus();
      }
      return;
    }

    done = true;
    const receiptCard = el("section", "", "venue-card receipt-card");
    const receiptHeading = el("h2", "Claim approved");
    receiptHeading.tabIndex = -1;
    receiptCard.append(
      receiptHeading,
      el("p", result.receipt.payload.claimCode, "claim-code"),
      el(
        "p",
        `${result.receipt.payload.pickupDesk} · ${result.receipt.payload.pickupHours}`
      ),
      el("p", `SHA-256 digest: ${result.receipt.receiptHash}`, "hash-line"),
      el(
        "p",
        `Your details stayed on ${venueConfig.venueName}. Only the claim code and its SHA-256 digest went back to ${callerHost}.`,
        "muted small"
      )
    );
    main.replaceChildren(receiptCard);
    receiptHeading.focus();
    resolve(result.publicReceipt);
  });

  cancelBtn.addEventListener("click", () => {
    if (done || submitting) return;
    done = true;
    const notice = el("section", "", "venue-card");
    const cancelHeading = el("h2", "Claim cancelled");
    cancelHeading.tabIndex = -1;
    notice.append(
      cancelHeading,
      el("p", `Nothing was claimed. You can close this window and return to ${callerHost}.`)
    );
    main.replaceChildren(notice);
    cancelHeading.focus();
    resolve({
      ok: false,
      reason: "The visitor cancelled verification in the venue window. Nothing was claimed.",
    });
  });

  main.append(intro, challengeCard, form);
  document.body.replaceChildren(header, main);
  form.elements.secretAnswer.focus();
}

function makeField(name, labelText, type, autocomplete, maxLength) {
  const wrap = el("div", "", "field-row");
  const id = `claim-${name}`;
  const label = el("label", labelText);
  label.htmlFor = id;
  const input = document.createElement("input");
  input.id = id;
  input.name = name;
  input.type = type;
  input.autocomplete = autocomplete;
  input.maxLength = maxLength;
  input.required = true;
  wrap.append(label, input);
  return wrap;
}
