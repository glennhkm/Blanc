import test from "node:test";
import assert from "node:assert/strict";
import {
  checkPeerHealth,
  clearPeerHealthCache,
  peerNetworkFileUrl,
  PEER_HEALTH_CACHE_MS,
} from "../../sites/blanc/js/peer-health.js";

const PEER = "https://flightrights-desk.bedir-ai.workers.dev/flightrights_desk";

function response(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (typeof body === "string") throw new SyntaxError("Unexpected token");
      return body;
    },
  };
}

function recordingFetch(impl) {
  const calls = [];
  const fn = (url, init) => {
    calls.push({ url, init });
    return impl(url, init);
  };
  fn.calls = calls;
  return fn;
}

test.beforeEach(() => clearPeerHealthCache());

test("probe URL is the peer's public network file", () => {
  assert.equal(peerNetworkFileUrl(PEER), `${PEER}.network.json`);
  assert.equal(peerNetworkFileUrl(`${PEER}/`), `${PEER}.network.json`);
});

test("200 with a tools array → online; request is credential-free and uncached", async () => {
  const fetchImpl = recordingFetch(async () => response(200, { tools: [{ name: "x" }] }));
  const r = await checkPeerHealth(PEER, { fetchImpl });
  assert.equal(r.online, true);
  assert.equal(r.reason, "");
  assert.match(r.checkedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(fetchImpl.calls.length, 1);
  const { url, init } = fetchImpl.calls[0];
  assert.equal(url, `${PEER}.network.json`);
  assert.equal(init.credentials, "omit");
  assert.equal(init.cache, "no-store");
  assert.equal(init.mode, "cors");
  assert.ok(init.signal, "request is abortable");
});

const OFFLINE_CASES = [
  ["non-200", async () => response(503, {}), /HTTP 503/],
  ["invalid JSON", async () => response(200, "<html>"), /invalid network file/i],
  ["JSON without tools", async () => response(200, { hello: "world" }), /invalid network file/i],
  ["network error", async () => {
    throw new TypeError("Failed to fetch");
  }, /could not be reached/i],
];

for (const [name, impl, reason] of OFFLINE_CASES) {
  test(`${name} → offline with a human reason`, async () => {
    const r = await checkPeerHealth(PEER, { fetchImpl: recordingFetch(impl) });
    assert.equal(r.online, false);
    assert.match(r.reason, reason);
  });
}

test("timeout → offline, and the request is aborted", async () => {
  let aborted = false;
  const fetchImpl = (url, init) =>
    new Promise((_, reject) => {
      init.signal.addEventListener("abort", () => {
        aborted = true;
        reject(new DOMException("aborted", "AbortError"));
      });
    });
  const r = await checkPeerHealth(PEER, { fetchImpl, timeoutMs: 20 });
  assert.equal(r.online, false);
  assert.match(r.reason, /did not answer/i);
  assert.equal(aborted, true);
});

test("a fetch that ignores abort still times out", async () => {
  const r = await checkPeerHealth(PEER, { fetchImpl: () => new Promise(() => {}), timeoutMs: 20 });
  assert.equal(r.online, false);
  assert.match(r.reason, /did not answer/i);
});

test("results are cached for 60 s per URL, and concurrent checks share one request", async () => {
  let clock = 1_000_000;
  const now = () => clock;
  const fetchImpl = recordingFetch(async () => response(200, { tools: [] }));
  assert.equal(PEER_HEALTH_CACHE_MS, 60_000);

  const [a, b] = await Promise.all([
    checkPeerHealth(PEER, { fetchImpl, now }),
    checkPeerHealth(PEER, { fetchImpl, now }),
  ]);
  assert.equal(a.online, true);
  assert.deepEqual(a, b);
  assert.equal(fetchImpl.calls.length, 1);

  clock += 59_000;
  await checkPeerHealth(PEER, { fetchImpl, now });
  assert.equal(fetchImpl.calls.length, 1, "still cached");

  clock += 2_000;
  await checkPeerHealth(PEER, { fetchImpl, now });
  assert.equal(fetchImpl.calls.length, 2, "re-probed after 60 s");

  await checkPeerHealth("https://other.example/net", { fetchImpl, now });
  assert.equal(fetchImpl.calls.length, 3, "cache is per URL");
});

test("unsafe or malformed peer URLs are refused without any request", async () => {
  const fetchImpl = recordingFetch(async () => response(200, { tools: [] }));
  for (const bad of ["javascript:alert(1)", "http://evil.example/net", "not a url", "", null]) {
    const r = await checkPeerHealth(bad, { fetchImpl });
    assert.equal(r.online, false, String(bad));
  }
  assert.equal(fetchImpl.calls.length, 0);
  const local = await checkPeerHealth("http://127.0.0.1:9000/peer", { fetchImpl });
  assert.equal(local.online, true, "plain http is allowed on loopback for local dev");
});

test("missing fetch implementation → offline, never throws", async () => {
  const r = await checkPeerHealth(PEER, { fetchImpl: null });
  assert.equal(r.online, false);
});
