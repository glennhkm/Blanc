// Executes real cross-origin venue bridge actions in Zero-Key Guided Mode:
// - Blind search_lost_items reads: hidden iframe via official ActionBridgeClient.
// - claim_lost_item verifications: synchronous user-gesture popup speaking
//   nsdeploy-actions-v1 (MessageChannel) directly so it never collides with
//   runtime/ui.js's #ns-msgs actionWindowPrompt.

import { ActionBridgeClient } from "../runtime/action-transport.js";
import { verifyClaimReceipt } from "../protocol/vault-engine.js";

const BRIDGE_PROTOCOL = "nsdeploy-actions-v1";

function makeRequestId(prefix) {
  const rand =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${rand}`;
}

function validateBridgeUrl(venue) {
  const rawUrl = typeof venue?.bridgeUrl === "string" ? venue.bridgeUrl.trim() : "";
  if (!rawUrl) {
    return { ok: false, reason: "Invalid or missing venue bridge URL." };
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "Invalid venue bridge URL." };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, reason: "Venue bridge URL must use http: or https: protocol." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: "Venue bridge URL must not contain embedded credentials." };
  }
  return { ok: true, href: parsed.href, origin: parsed.origin };
}

function raceWithAbort(promise, abortPromise) {
  if (!abortPromise) return promise;
  promise.catch(() => {});
  return Promise.race([promise, abortPromise]);
}

export async function runVenueBlindSearch(
  venue,
  args,
  { ClientClass = ActionBridgeClient, signal } = {}
) {
  const validated = validateBridgeUrl(venue);
  if (!validated.ok) {
    return { ok: false, reason: validated.reason };
  }

  if (signal?.aborted) {
    return { ok: false, reason: "Blind search was cancelled." };
  }

  let client;
  try {
    client = new ClientClass(validated.href, venue.venueName);
  } catch (err) {
    return {
      ok: false,
      reason: String(err?.message || err || "Could not initialize venue bridge client."),
    };
  }
  let disposed = false;
  let aborted = false;
  let onAbort = null;

  const safeDispose = () => {
    if (disposed) return;
    disposed = true;
    try {
      client.dispose();
    } catch {
      // ignore dispose errors
    }
  };

  const abortPromise = signal
    ? new Promise((_, reject) => {
        onAbort = () => {
          aborted = true;
          safeDispose();
          reject(new Error("Blind search was cancelled."));
        };
        signal.addEventListener("abort", onAbort, { once: true });
      })
    : null;
  abortPromise?.catch(() => {});

  try {
    await raceWithAbort(client.connect(false, signal), abortPromise);
    if (aborted || signal?.aborted) {
      return { ok: false, reason: "Blind search was cancelled." };
    }
    const result = await raceWithAbort(
      client.request("execute", {
        name: "search_lost_items",
        args,
        requestId: makeRequestId("blanc-search"),
      }),
      abortPromise
    );
    if (aborted || signal?.aborted) {
      return { ok: false, reason: "Blind search was cancelled." };
    }
    return result && typeof result === "object" && !Array.isArray(result)
      ? result
      : { ok: false, reason: "Venue bridge returned an invalid search payload." };
  } catch (err) {
    if (aborted || signal?.aborted) {
      return { ok: false, reason: "Blind search was cancelled." };
    }
    return {
      ok: false,
      reason: String(err?.message || err || "Could not reach venue bridge."),
    };
  } finally {
    if (onAbort && signal) {
      signal.removeEventListener("abort", onAbort);
    }
    safeDispose();
  }
}

export function runVenueClaimPopup(
  venue,
  candidateId,
  {
    windowObj = globalThis.window,
    openWindow = (url, target, features) => windowObj?.open?.(url, target, features),
    ChannelClass = globalThis.MessageChannel,
    signal,
    handshakeTimeoutMs = 30000,
    executeTimeoutMs = 180000,
    closeWatchIntervalMs = 500,
  } = {}
) {
  const validated = validateBridgeUrl(venue);
  if (!validated.ok) {
    return Promise.resolve({ ok: false, reason: validated.reason });
  }

  const cleanCandidateId = typeof candidateId === "string" ? candidateId.trim() : "";
  if (!cleanCandidateId) {
    return Promise.resolve({
      ok: false,
      reason: "Invalid or missing candidateId for claim verification.",
    });
  }

  if (
    !windowObj ||
    typeof windowObj.addEventListener !== "function" ||
    typeof windowObj.removeEventListener !== "function" ||
    typeof openWindow !== "function"
  ) {
    return Promise.resolve({
      ok: false,
      reason: "Browser popup window is unavailable in this environment.",
    });
  }

  if (typeof ChannelClass !== "function") {
    return Promise.resolve({
      ok: false,
      reason: "MessageChannel is unavailable in this environment.",
    });
  }

  if (signal?.aborted) {
    return Promise.resolve({ ok: false, reason: "Claim verification was cancelled." });
  }

  const targetOrigin = validated.origin;

  // Register listener and call window.open SYNCHRONOUSLY before returning a Promise
  // so browser popup blockers always honor the user's button-click gesture.
  let settled = false;
  let popup = null;
  let port = null;
  let handshakeTimer = null;
  let executeTimer = null;
  let closeWatcher = null;
  let onMessage = null;
  let onAbort = null;

  const cleanup = ({ closePopup = true } = {}) => {
    clearTimeout(handshakeTimer);
    handshakeTimer = null;
    clearTimeout(executeTimer);
    executeTimer = null;
    clearInterval(closeWatcher);
    closeWatcher = null;
    if (onMessage) {
      windowObj.removeEventListener("message", onMessage);
      onMessage = null;
    }
    if (onAbort && signal) {
      signal.removeEventListener("abort", onAbort);
      onAbort = null;
    }
    if (port) {
      port.onmessage = null;
      try {
        port.close();
      } catch {
        // ignore close errors
      }
      port = null;
    }
    if (closePopup && popup && !popup.closed) {
      try {
        popup.close();
      } catch {
        // ignore close errors
      }
    }
  };

  return new Promise((resolve) => {
    const finish = (outcome, opts) => {
      if (settled) return;
      settled = true;
      cleanup(opts);
      resolve(outcome);
    };

    onAbort = () => finish({ ok: false, reason: "Claim verification was cancelled." });
    signal?.addEventListener("abort", onAbort, { once: true });

    onMessage = (event) => {
      if (
        settled ||
        !popup ||
        event.source !== popup ||
        event.origin !== targetOrigin ||
        event.data?.protocol !== BRIDGE_PROTOCOL ||
        event.data?.type !== "ready"
      ) {
        return;
      }

      clearTimeout(handshakeTimer);
      handshakeTimer = null;
      windowObj.removeEventListener("message", onMessage);
      onMessage = null;

      let channel;
      try {
        channel = new ChannelClass();
      } catch (err) {
        finish({ ok: false, reason: String(err?.message || "MessageChannel unavailable.") });
        return;
      }

      port = channel.port1;
      const requestId = makeRequestId("blanc-claim");

      executeTimer = setTimeout(() => {
        finish({
          ok: false,
          reason: "Verification timed out in the venue window. Please try again.",
        });
      }, executeTimeoutMs);

      port.onmessage = async ({ data }) => {
        if (settled || !data || data.id !== 1) return;
        if (port) port.onmessage = null;
        clearTimeout(executeTimer);
        executeTimer = null;
        clearInterval(closeWatcher);
        closeWatcher = null;

        if (!data.ok) {
          finish({
            ok: false,
            reason: String(data.error || "Claim verification was declined or failed."),
          });
          return;
        }
        const result = data.value;
        if (!result || typeof result !== "object" || Array.isArray(result) || result.ok !== true) {
          finish({
            ok: false,
            reason: String(result?.reason || "Claim was not completed in the venue window."),
          });
          return;
        }

        const receiptObj = {
          version: 1,
          payload: {
            claimCode: result.claimCode,
            candidateId: result.candidateId,
            venueId: result.venueId,
            venueName: result.venueName,
            pickupDesk: result.pickupDesk,
            pickupHours: result.pickupHours,
            issuedAt: result.issuedAt,
          },
          receiptHash: result.receiptHash,
        };
        try {
          const verified = await verifyClaimReceipt(receiptObj);
          if (!verified.valid) {
            finish({
              ok: false,
              signatureValid: false,
              reason:
                "Receipt SHA-256 signature verification failed; receipt integrity could not be verified.",
              receipt: result,
              receiptEnvelope: receiptObj,
            });
            return;
          }

          const expectedVenueId =
            typeof venue?.venueId === "string" ? venue.venueId.trim() : "";
          if (
            result.candidateId !== cleanCandidateId ||
            (expectedVenueId && result.venueId !== expectedVenueId)
          ) {
            finish({
              ok: false,
              signatureValid: false,
              reason:
                "Receipt candidateId or venueId does not match the requested claim.",
              receipt: result,
              receiptEnvelope: receiptObj,
            });
            return;
          }

          finish({
            ok: true,
            signatureValid: true,
            receipt: result,
            receiptEnvelope: receiptObj,
          });
        } catch (err) {
          finish({
            ok: false,
            reason: String(err?.message || "Failed to verify receipt signature."),
          });
        }
      };
      port.start?.();

      let port2Transferred = false;
      try {
        popup.postMessage({ protocol: BRIDGE_PROTOCOL, type: "connect" }, targetOrigin, [
          channel.port2,
        ]);
        port2Transferred = true;
        port.postMessage({
          id: 1,
          type: "execute",
          name: "claim_lost_item",
          args: { candidateId: cleanCandidateId },
          requestId,
        });
      } catch (err) {
        if (!port2Transferred) {
          try {
            channel.port2?.close?.();
          } catch {
            // ignore close errors
          }
        }
        finish({ ok: false, reason: String(err?.message || "Could not send claim request.") });
      }
    };

    windowObj.addEventListener("message", onMessage);

    try {
      popup = openWindow(validated.href, "_blank", "popup,width=720,height=700");
    } catch (err) {
      finish(
        {
          ok: false,
          reason: String(err?.message || "Could not open venue verification popup."),
        },
        { closePopup: false }
      );
      return;
    }

    if (!popup) {
      finish(
        {
          ok: false,
          reason:
            "Popup was blocked by your browser. Please allow popups for this site and click again.",
        },
        { closePopup: false }
      );
      return;
    }

    if (settled) {
      if (!popup.closed) {
        try {
          popup.close();
        } catch {
          // ignore close errors
        }
      }
      return;
    }

    handshakeTimer = setTimeout(() => {
      finish({
        ok: false,
        reason:
          "Venue verification window did not respond. Make sure all local venue servers are running.",
      });
    }, handshakeTimeoutMs);

    closeWatcher = setInterval(() => {
      if (popup?.closed) {
        finish(
          {
            ok: false,
            reason: "Venue verification window was closed before the claim was submitted.",
          },
          { closePopup: false }
        );
      }
    }, closeWatchIntervalMs);
  });
}
