// Boots the official Open Agentic Web browser runtime inside the staff console's Route check view.
// The console keeps working even if the assistant fails to load.

import { checkClaimInputs } from "../protocol/claim-inputs.js";
import { openConfirmDialog } from "./venue-dialog.js";
import { installVenuePeerConsent, refusedText } from "./venue-peer-consent.js";

const KEY_NEEDED_TEXT =
  "Assistant ready. Add an AI key in settings below; the catalog and claims work without one.";

/**
 * Whether the visitor must add their own AI key before the assistant can answer.
 * A publisher-funded router (this venue's own /api/demo/v1) needs no key while its demo is
 * available; a real visitor key always works because the runtime moves it to byok_router.
 * @param {{ publisherFunded?: boolean, demoAvailable?: boolean, byokKey?: string, mockLLM?: boolean }} state
 */
export function needsOwnKey({ publisherFunded = false, demoAvailable = true, byokKey = "", mockLLM = false } = {}) {
  if (mockLLM) return false;
  if (byokKey && byokKey !== "demo") return false;
  return !(publisherFunded && demoAvailable !== false);
}

/** The status line under the assistant. */
export function assistantStatusText({ needsKey, venueName }) {
  return needsKey ? KEY_NEEDED_TEXT : `Connected to ${venueName}'s private vault.`;
}

/** Asks this site's demo route whether it has a key. Any failure counts as unavailable. */
async function demoAvailable(siteBase) {
  try {
    const res = await fetch(new URL("api/demo/v1/status", siteBase), { headers: { Accept: "application/json" } });
    if (!res.ok) return false;
    const body = await res.json();
    return body?.available === true;
  } catch {
    return false;
  }
}

/**
 * @param {{ api?: object, venueConfig: object, siteBase: string, container?: HTMLElement }} options
 *   siteBase: the venue site root, so the root manifest and site-actions.js load.
 *   container: holds `.route-status` and the `.route-app` mount point.
 */
export async function mountVenueAssistant({ venueConfig, siteBase, container } = {}) {
  if (typeof window === "undefined" || typeof document === "undefined") return null;

  const scope = container || document;
  const status = scope.querySelector(".route-status, #assistant-status");
  const mountPoint = scope.querySelector(".route-app, #agent-app");
  siteBase = new URL("./", siteBase).href;

  try {
    const { boot } = await import(new URL("runtime/index.js", siteBase).href);
    const booted = await boot(mountPoint, {
      originUrl: siteBase,
      sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
    });

    const defaultReview = booted.engine.onActionConfirm;
    booted.engine.onActionConfirm = async (items) => {
      const pageOrigin = new URL(document.URL).origin;
      const list = Array.isArray(items) ? items : [];
      const hasLocalClaim = list.some(
        (item) => item && item.origin === pageOrigin && item.action === "submit_local_claim"
      );

      if (hasLocalClaim && list.length > 1) {
        throw new Error(
          "submit_local_claim cannot be bundled with other actions and must be confirmed individually."
        );
      }

      if (list.length === 1 && hasLocalClaim) {
        const args = list[0].arguments || {};
        const check = checkClaimInputs(args);
        if (!check.ok) {
          throw new Error(check.reason);
        }
        const safeArgs = {
          candidateId: args.candidateId,
          claimantName: args.claimantName,
          claimantContact: args.claimantContact,
          secretAnswer: "[provided — hidden]",
        };
        return openConfirmDialog({
          title: `Issue a desk claim at ${venueConfig.venueName}?`,
          sentence:
            "This checks the traveler's answer against this vault and issues a claim code if it matches. A wrong answer counts toward the 3-try lockout.",
          details: {
            "Candidate ID": args.candidateId,
            "Claimant Name": args.claimantName,
            "Contact": args.claimantContact,
            "Secret Answer": "[provided — hidden]",
          },
          exact: `${list[0].action} on ${list[0].origin} (${list[0].effect})\n${JSON.stringify(safeArgs, null, 2)}`,
          okLabel: "Check and issue claim",
          cancelLabel: "Cancel",
        });
      }

      return typeof defaultReview === "function" ? defaultReview(items) : false;
    };

    // Asking Blanc to check the rest of the route needs the visitor's OK on a venue card.
    installVenuePeerConsent(booted.engine, {
      selfOrigin: new URL(document.URL).origin,
      onRefused: (ask) => {
        if (status) status.textContent = refusedText(ask.reason);
      },
    });

    // The venue pays for the demo AI on its own origin (llm_router.publisher_funded), as Blanc does.
    const publisherFunded = booted.engine.top?.manifest?.llm_router?.publisher_funded === true;
    const needsKey = needsOwnKey({
      publisherFunded,
      demoAvailable: publisherFunded ? await demoAvailable(siteBase) : false,
      byokKey: booted.engine.byokKey,
      mockLLM: booted.engine.mockLLM,
    });
    if (status) {
      status.textContent = assistantStatusText({ needsKey, venueName: venueConfig.venueName });
    }
    if (!needsKey) {
      const first = document.querySelector("#ns-msgs .ns-msg.bot");
      if (first) {
        first.textContent = `I can search ${venueConfig.venueName}'s vault for the traveler at your desk, issue a desk claim, or ask Blanc to check the rest of their route.`;
      }
    }
    return booted.engine;
  } catch (err) {
    if (status) {
      status.textContent = "The desk assistant could not load. The catalog and claims still work.";
    }
    console.error("Venue assistant boot failed", err);
    return null;
  }
}
