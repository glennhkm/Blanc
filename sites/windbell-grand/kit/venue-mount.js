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

/**
 * Which AI answers the desk assistant, in words for the status line above the chat.
 * source: "none" (no AI yet), "own" (the visitor's key), "mock", or "demo" (this site's
 * publisher-funded route, paid for with the site owner's OpenRouter key).
 * @param {{ needsKey: boolean, byokKey?: string, mockLLM?: boolean,
 *   demo?: { model?: string, provider?: string } | null }} state
 * @returns {{ source: "none"|"own"|"mock"|"demo", text: string }}
 */
export function assistantStatus({ needsKey, byokKey = "", mockLLM = false, demo = null } = {}) {
  if (needsKey) return { source: "none", text: KEY_NEEDED_TEXT };
  if (mockLLM) return { source: "mock", text: "Mock AI for local tests. Nothing is sent to a model." };
  if (byokKey && byokKey !== "demo") {
    return { source: "own", text: "Your AI provider is in use. Your key stays in this browser." };
  }
  const model = typeof demo?.model === "string" ? demo.model.trim() : "";
  const provider = typeof demo?.provider === "string" ? demo.provider.trim() : "";
  const runs = model && provider ? `: ${model} on ${provider},` : ",";
  return { source: "demo", text: `Demo AI${runs} paid for by this site's owner. Use is limited.` };
}

/** Asks this site's demo route whether it has a key. Any failure counts as unavailable. */
async function demoStatus(siteBase) {
  try {
    const res = await fetch(new URL("api/demo/v1/status", siteBase), { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const body = await res.json();
    return body && typeof body === "object" ? body : null;
  } catch {
    return null;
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
    const demo = publisherFunded ? await demoStatus(siteBase) : null;
    const needsKey = needsOwnKey({
      publisherFunded,
      demoAvailable: demo?.available === true,
      byokKey: booted.engine.byokKey,
      mockLLM: booted.engine.mockLLM,
    });
    if (status) {
      const ai = assistantStatus({ needsKey, byokKey: booted.engine.byokKey, mockLLM: booted.engine.mockLLM, demo });
      status.textContent = ai.text;
      status.dataset.ai = ai.source;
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
