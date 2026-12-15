// "Check my venue": calls a venue's action bridge from Blanc's origin, the way Blanc does, and
// reports each step. No DOM here; the page passes the official ActionBridgeClient in.

import { checkCatalog, checkSearchReply, normalizeVenueUrl } from "../protocol/venue-protocol.js";

/** The route venue at this origin, if Blanc already checks it. */
export function routeVenueFor(origin, venues) {
  if (typeof origin !== "string" || !Array.isArray(venues)) return null;
  return venues.find((v) => v?.origin === origin) || null;
}

/** The one search the check runs: neutral, with no personal detail. */
export const SEARCH_PROBE = Object.freeze({ category: "other", color: "gray" });

export const CHECK_STEPS = Object.freeze([
  Object.freeze({ id: "address", label: "Address" }),
  Object.freeze({ id: "bridge", label: "Bridge opens for Blanc" }),
  Object.freeze({ id: "catalog", label: "Both actions offered to Blanc" }),
  Object.freeze({ id: "search", label: "Blind search reply" }),
]);

function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  promise?.catch?.(() => {});
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const reasonOf = (err) => String(err?.message || err || "Unknown error").slice(0, 200);

/**
 * @param {string} input what the visitor typed
 * @param {object} options
 * @param {new (url: string, brand: string) => { connect(): Promise<void>, request(type: string, payload?: object): Promise<any>, dispose(): void }} options.ClientClass
 * @param {boolean} [options.allowLoopbackHttp]
 * @param {(step: object) => void} [options.onStep]
 * @param {number} [options.timeoutMs]
 * @returns {Promise<{ ok: boolean, origin?: string, steps: Array<{ id: string, label: string, status: "pass"|"fail"|"skip", problems: string[] }> }>}
 */
export async function runVenueCheck(input, { ClientClass, allowLoopbackHttp = false, onStep, timeoutMs = 15000 } = {}) {
  const steps = CHECK_STEPS.map((s) => ({ ...s, status: "skip", problems: [] }));
  const settle = (i, status, problems = []) => {
    steps[i].status = status;
    steps[i].problems = problems;
    try {
      onStep?.({ ...steps[i], problems: [...problems] });
    } catch {
      // a broken UI callback must not stop the check
    }
    return status === "pass";
  };
  const finish = (origin) => ({ ok: steps.every((s) => s.status === "pass"), origin, steps });

  const address = normalizeVenueUrl(input, { allowLoopbackHttp });
  if (!settle(0, address.ok ? "pass" : "fail", address.ok ? [] : [address.reason])) return finish();

  let client;
  try {
    client = new ClientClass(address.bridgeUrl, address.origin);
    await withTimeout(client.connect(), timeoutMs, "The bridge did not answer in time.");
    settle(1, "pass");
  } catch (err) {
    settle(1, "fail", [`${reasonOf(err)} Blanc opens ${address.origin}/bridge/action-bridge.html in a hidden frame; check that it exists and may be framed.`]);
    try { client?.dispose(); } catch { /* ignore */ }
    return finish(address.origin);
  }

  try {
    const catalog = await withTimeout(client.request("catalog"), timeoutMs, "The bridge did not list its actions in time.");
    const catalogProblems = checkCatalog(catalog);
    if (!settle(2, catalogProblems.length ? "fail" : "pass", catalogProblems)) return finish(address.origin);

    let reply;
    try {
      reply = await withTimeout(
        client.request("execute", { name: "search_lost_items", args: { ...SEARCH_PROBE }, requestId: `blanc-check-${Date.now()}` }),
        timeoutMs,
        "The search did not answer in time."
      );
    } catch (err) {
      settle(3, "fail", [`The search failed: ${reasonOf(err)}`]);
      return finish(address.origin);
    }
    const replyProblems = checkSearchReply(reply);
    settle(3, replyProblems.length ? "fail" : "pass", replyProblems);
  } catch (err) {
    settle(2, "fail", [reasonOf(err)]);
  } finally {
    try { client.dispose(); } catch { /* ignore */ }
  }
  return finish(address.origin);
}
