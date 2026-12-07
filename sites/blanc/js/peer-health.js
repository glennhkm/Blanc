// Liveness probe for third-party ecosystem peers (e.g. FlightRights Desk, another team's site).
// Fetches the peer's public network file without credentials. Never throws: a dead peer is a
// normal state that the UI explains honestly instead of showing a broken link.

export const PEER_HEALTH_CACHE_MS = 60_000;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const cache = new Map(); // url -> { at, promise }

export function clearPeerHealthCache() {
  cache.clear();
}

export function peerNetworkFileUrl(networkUrl) {
  return `${String(networkUrl).replace(/\/+$/, "")}.network.json`;
}

function offline(reason, now) {
  return { online: false, checkedAt: new Date(now()).toISOString(), reason };
}

function safeProbeUrl(networkUrl) {
  if (typeof networkUrl !== "string" || !networkUrl.trim()) return null;
  let url;
  try {
    url = new URL(peerNetworkFileUrl(networkUrl.trim()));
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (url.protocol === "https:") return url.href;
  if (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname)) return url.href;
  return null;
}

async function probe(href, { fetchImpl, timeoutMs, now }) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve("timeout");
    }, timeoutMs);
  });
  try {
    const request = Promise.resolve().then(() =>
      fetchImpl(href, { mode: "cors", credentials: "omit", cache: "no-store", signal: controller.signal })
    );
    request.catch(() => {});
    const res = await Promise.race([request, timeout]);
    if (res === "timeout") return offline(`Peer did not answer within ${Math.round(timeoutMs / 1000) || 1} s.`, now);
    if (!res || !res.ok) return offline(`Peer answered HTTP ${res?.status ?? "error"}.`, now);
    let body;
    try {
      body = await Promise.race([res.json(), timeout]);
    } catch {
      return offline("Peer sent an invalid network file.", now);
    }
    if (body === "timeout") return offline(`Peer did not answer within ${Math.round(timeoutMs / 1000) || 1} s.`, now);
    if (!body || typeof body !== "object" || !Array.isArray(body.tools)) {
      return offline("Peer sent an invalid network file.", now);
    }
    return { online: true, checkedAt: new Date(now()).toISOString(), reason: "" };
  } catch {
    if (controller.signal.aborted) return offline(`Peer did not answer within ${Math.round(timeoutMs / 1000) || 1} s.`, now);
    return offline("Peer could not be reached.", now);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {string} networkUrl peer network URL without ".network.json"
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number, now?: () => number }} [options]
 * @returns {Promise<{ online: boolean, checkedAt: string, reason: string }>}
 */
export function checkPeerHealth(
  networkUrl,
  { fetchImpl = globalThis.fetch, timeoutMs = 4000, now = Date.now } = {}
) {
  const href = safeProbeUrl(networkUrl);
  if (!href) return Promise.resolve(offline("Peer address is not a safe HTTPS URL.", now));
  if (typeof fetchImpl !== "function") return Promise.resolve(offline("This browser cannot check the peer.", now));

  const hit = cache.get(href);
  if (hit && now() - hit.at < PEER_HEALTH_CACHE_MS) return hit.promise;

  const promise = probe(href, { fetchImpl, timeoutMs, now });
  cache.set(href, { at: now(), promise });
  return promise;
}
