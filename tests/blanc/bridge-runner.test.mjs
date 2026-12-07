import test from "node:test";
import assert from "node:assert/strict";
import { createClaimReceipt } from "../../shared/protocol/vault-engine.js";
import {
  runVenueBlindSearch,
  runVenueClaimPopup,
} from "../../sites/blanc/js/bridge-runner.js";

const MOCK_VENUE = {
  venueId: "windbell_grand",
  venueName: "Windbell Grand Hotel",
  origin: "http://127.0.0.1:8083",
  bridgeUrl: "http://127.0.0.1:8083/bridge/action-bridge.html",
};

function createFakeWindow() {
  const listeners = new Set();
  return {
    listeners,
    addEventListener(type, fn) {
      if (type === "message") listeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === "message") listeners.delete(fn);
    },
    dispatchMessage(event) {
      for (const fn of [...listeners]) {
        fn(event);
      }
    },
  };
}

function createMockPopup({ onConnect } = {}) {
  let popupClosed = false;
  const openPorts = [];
  const popup = {
    get closed() {
      return popupClosed;
    },
    close() {
      popupClosed = true;
      for (const p of openPorts) {
        try {
          p.close();
        } catch {
          // ignore close errors
        }
      }
      openPorts.length = 0;
    },
    postMessage(msg, targetOrigin, transfer) {
      const port2 = transfer?.[0];
      if (port2) openPorts.push(port2);
      onConnect?.(msg, targetOrigin, port2);
    },
  };
  return popup;
}

test("runVenueBlindSearch connects hidden iframe, executes search_lost_items, and always disposes client", async () => {
  const calls = [];
  class FakeClient {
    constructor(url, brand) {
      this.url = url;
      this.brand = brand;
    }
    async connect(popup) {
      calls.push({ step: "connect", popup, url: this.url, brand: this.brand });
    }
    async request(type, payload) {
      calls.push({ step: "request", type, payload });
      return {
        ok: true,
        matched: true,
        candidateCount: 1,
        candidates: [{ candidateId: "WG-204" }],
      };
    }
    dispose() {
      calls.push({ step: "dispose" });
    }
  }

  const res = await runVenueBlindSearch(
    MOCK_VENUE,
    { category: "backpack", color: "gray", date: "2026-12-02" },
    { ClientClass: FakeClient }
  );

  assert.equal(res.ok, true);
  assert.equal(res.matched, true);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].step, "connect");
  assert.equal(calls[0].popup, false);
  assert.equal(calls[0].url, MOCK_VENUE.bridgeUrl);
  assert.equal(calls[1].step, "request");
  assert.equal(calls[1].type, "execute");
  assert.equal(calls[1].payload.name, "search_lost_items");
  assert.equal(typeof calls[1].payload.requestId, "string");
  assert.equal(calls[2].step, "dispose");
});

test("runVenueBlindSearch disposes client and returns clean error object when bridge fails, constructor throws, or returns array", async () => {
  let disposeCount = 0;
  class FailingClient {
    async connect() {
      throw new Error("Bridge unreachable");
    }
    dispose() {
      disposeCount += 1;
    }
  }

  const res = await runVenueBlindSearch(
    MOCK_VENUE,
    { category: "backpack", color: "gray" },
    { ClientClass: FailingClient }
  );
  assert.equal(res.ok, false);
  assert.match(res.reason, /Bridge unreachable/);
  assert.equal(disposeCount, 1);

  class ThrowingCtorClient {
    constructor() {
      throw new Error("Client init failed");
    }
  }
  const ctorRes = await runVenueBlindSearch(
    MOCK_VENUE,
    { category: "backpack", color: "gray" },
    { ClientClass: ThrowingCtorClient }
  );
  assert.equal(ctorRes.ok, false);
  assert.match(ctorRes.reason, /Client init failed/);

  let arrayDisposed = false;
  class ArrayReturningClient {
    async connect() {}
    async request() {
      return ["unexpected", "array"];
    }
    dispose() {
      arrayDisposed = true;
    }
  }
  const arrRes = await runVenueBlindSearch(
    MOCK_VENUE,
    { category: "backpack", color: "gray" },
    { ClientClass: ArrayReturningClient }
  );
  assert.equal(arrRes.ok, false);
  assert.match(arrRes.reason, /invalid search payload/i);
  assert.equal(arrayDisposed, true);
});

test("runVenueBlindSearch rejects invalid bridgeUrl protocols and embedded credentials", async () => {
  let constructed = false;
  class SpyClient {
    constructor() {
      constructed = true;
    }
    async connect() {}
    async request() {}
    dispose() {}
  }

  const badSchemes = [
    { ...MOCK_VENUE, bridgeUrl: "javascript:alert(1)" },
    { ...MOCK_VENUE, bridgeUrl: "file:///etc/passwd" },
    { ...MOCK_VENUE, bridgeUrl: "http://user:pass@127.0.0.1:8083/bridge/action-bridge.html" },
    { ...MOCK_VENUE, bridgeUrl: "https://token@127.0.0.1:8083/bridge/action-bridge.html" },
    { ...MOCK_VENUE, bridgeUrl: "" },
    null,
  ];

  for (const badVenue of badSchemes) {
    const res = await runVenueBlindSearch(
      badVenue,
      { category: "backpack", color: "gray" },
      { ClientClass: SpyClient }
    );
    assert.equal(res.ok, false);
    assert.match(res.reason, /bridge URL|credential|protocol/i);
  }
  assert.equal(constructed, false);
});

test("runVenueBlindSearch handles pre-aborted and mid-request abort signal without leaking client", async () => {
  let constructed = false;
  class NeverCalledClient {
    constructor() {
      constructed = true;
    }
  }
  const preController = new AbortController();
  preController.abort();
  const preRes = await runVenueBlindSearch(
    MOCK_VENUE,
    { category: "backpack", color: "gray" },
    { ClientClass: NeverCalledClient, signal: preController.signal }
  );
  assert.equal(preRes.ok, false);
  assert.match(preRes.reason, /cancel/i);
  assert.equal(constructed, false);

  let disposeCount = 0;
  class HangingClient {
    async connect() {}
    request() {
      return new Promise(() => {
        // intentionally pending until aborted
      });
    }
    dispose() {
      disposeCount += 1;
    }
  }
  const midController = new AbortController();
  const promise = runVenueBlindSearch(
    MOCK_VENUE,
    { category: "backpack", color: "gray" },
    { ClientClass: HangingClient, signal: midController.signal }
  );
  queueMicrotask(() => midController.abort());
  const midRes = await promise;
  assert.equal(midRes.ok, false);
  assert.match(midRes.reason, /cancel/i);
  assert.equal(disposeCount, 1);
});

test("runVenueClaimPopup opens popup synchronously, ignores spoofed messages, completes nsdeploy-actions-v1 MessageChannel handshake, and verifies SHA-256 receipt", async () => {
  const signed = await createClaimReceipt({
    claimCode: "BLC-WG-204-AB12CD",
    candidateId: "WG-204",
    venueId: "windbell_grand",
    venueName: "Windbell Grand Hotel",
    pickupDesk: "Lobby Concierge Desk",
    pickupHours: "24 hours daily",
    issuedAt: "2026-12-04T02:00:00.000Z",
  });

  const fakeWindow = createFakeWindow();
  let openedSynchronously = false;
  let receivedExecute = null;
  let connectCount = 0;

  const fakePopup = createMockPopup({
    onConnect(msg, targetOrigin, port2) {
      connectCount += 1;
      assert.equal(targetOrigin, MOCK_VENUE.origin);
      assert.equal(msg.protocol, "nsdeploy-actions-v1");
      assert.equal(msg.type, "connect");
      port2.onmessage = ({ data }) => {
        receivedExecute = data;
        port2.postMessage({
          id: data.id,
          ok: true,
          value: {
            ok: true,
            ...signed.payload,
            receiptHash: signed.receiptHash,
          },
        });
      };
      port2.start?.();
    },
  });

  const openWindow = (url, target, features) => {
    openedSynchronously = true;
    assert.equal(url, MOCK_VENUE.bridgeUrl);
    assert.equal(target, "_blank");
    assert.match(features, /popup/);
    queueMicrotask(() => {
      // Spoofed wrong origin -> must be ignored
      fakeWindow.dispatchMessage({
        source: fakePopup,
        origin: "https://evil.example",
        data: { protocol: "nsdeploy-actions-v1", type: "ready" },
      });
      // Spoofed wrong source -> must be ignored
      fakeWindow.dispatchMessage({
        source: {},
        origin: MOCK_VENUE.origin,
        data: { protocol: "nsdeploy-actions-v1", type: "ready" },
      });
      // Genuine ready message
      fakeWindow.dispatchMessage({
        source: fakePopup,
        origin: MOCK_VENUE.origin,
        data: { protocol: "nsdeploy-actions-v1", type: "ready" },
      });
    });
    return fakePopup;
  };

  const promise = runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindow,
    openWindow,
    ChannelClass: MessageChannel,
    handshakeTimeoutMs: 2000,
    executeTimeoutMs: 2000,
  });

  assert.equal(openedSynchronously, true);

  const res = await promise;
  assert.equal(res.ok, true);
  assert.equal(res.integrityValid, true);
  assert.equal(res.receipt.claimCode, "BLC-WG-204-AB12CD");
  assert.equal(res.receiptEnvelope.receiptHash, signed.receiptHash);
  assert.equal(connectCount, 1);
  assert.equal(receivedExecute.type, "execute");
  assert.equal(receivedExecute.name, "claim_lost_item");
  assert.deepEqual(receivedExecute.args, { candidateId: "WG-204" });
  assert.equal(typeof receivedExecute.requestId, "string");
  assert.equal(fakePopup.closed, true);
  assert.equal(fakeWindow.listeners.size, 0);
});

test("runVenueClaimPopup validates bridgeUrl and candidateId before opening any popup", async () => {
  const fakeWindow = createFakeWindow();
  let opened = false;
  const openWindow = () => {
    opened = true;
    return {};
  };

  const badInputs = [
    [MOCK_VENUE, ""],
    [MOCK_VENUE, "   "],
    [MOCK_VENUE, null],
    [MOCK_VENUE, 12345],
    [{ ...MOCK_VENUE, bridgeUrl: "javascript:alert(1)" }, "WG-204"],
    [{ ...MOCK_VENUE, bridgeUrl: "http://user:secret@127.0.0.1:8083/bridge/action-bridge.html" }, "WG-204"],
    [null, "WG-204"],
  ];

  for (const [venue, candidateId] of badInputs) {
    const res = await runVenueClaimPopup(venue, candidateId, {
      windowObj: fakeWindow,
      openWindow,
      ChannelClass: MessageChannel,
    });
    assert.equal(res.ok, false);
    assert.ok(res.reason.length > 0);
  }

  assert.equal(opened, false);
  assert.equal(fakeWindow.listeners.size, 0);
});

test("runVenueClaimPopup reports a clear error if browser blocks popup", async () => {
  const fakeWindow = createFakeWindow();
  const res = await runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindow,
    openWindow: () => null,
    ChannelClass: MessageChannel,
  });
  assert.equal(res.ok, false);
  assert.match(res.reason, /popup/i);
  assert.equal(fakeWindow.listeners.size, 0);
});

test("runVenueClaimPopup reports a clear error when popup closes early during handshake or mid-execute", async () => {
  // 1. Closes during handshake
  const fakeWindow1 = createFakeWindow();
  const fakePopup1 = createMockPopup();
  const res1 = await runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindow1,
    openWindow: () => {
      setTimeout(() => fakePopup1.close(), 15);
      return fakePopup1;
    },
    ChannelClass: MessageChannel,
    handshakeTimeoutMs: 5000,
    executeTimeoutMs: 5000,
    closeWatchIntervalMs: 10,
  });
  assert.equal(res1.ok, false);
  assert.match(res1.reason, /closed/i);
  assert.equal(fakeWindow1.listeners.size, 0);

  // 2. Closes mid-execute (after connect, before replying)
  const fakeWindow2 = createFakeWindow();
  const fakePopup2 = createMockPopup({
    onConnect(_msg, _origin, port2) {
      port2.onmessage = () => {
        setTimeout(() => fakePopup2.close(), 15);
      };
      port2.start?.();
    },
  });
  const res2 = await runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindow2,
    openWindow: () => {
      queueMicrotask(() => {
        fakeWindow2.dispatchMessage({
          source: fakePopup2,
          origin: MOCK_VENUE.origin,
          data: { protocol: "nsdeploy-actions-v1", type: "ready" },
        });
      });
      return fakePopup2;
    },
    ChannelClass: MessageChannel,
    handshakeTimeoutMs: 5000,
    executeTimeoutMs: 5000,
    closeWatchIntervalMs: 10,
  });
  assert.equal(res2.ok, false);
  assert.match(res2.reason, /closed/i);
  assert.equal(fakePopup2.closed, true);
  assert.equal(fakeWindow2.listeners.size, 0);
});

test("runVenueClaimPopup handles handshakeTimeoutMs and executeTimeoutMs cleanly", async () => {
  // 1. Handshake timeout
  const fakeWindow1 = createFakeWindow();
  const fakePopup1 = createMockPopup();
  const res1 = await runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindow1,
    openWindow: () => fakePopup1,
    ChannelClass: MessageChannel,
    handshakeTimeoutMs: 25,
    executeTimeoutMs: 5000,
  });
  assert.equal(res1.ok, false);
  assert.match(res1.reason, /did not respond/i);
  assert.equal(fakePopup1.closed, true);
  assert.equal(fakeWindow1.listeners.size, 0);

  // 2. Execute timeout
  const fakeWindow2 = createFakeWindow();
  const fakePopup2 = createMockPopup({
    onConnect(_msg, _origin, port2) {
      port2.onmessage = () => {
        // intentionally never responds
      };
      port2.start?.();
    },
  });
  const res2 = await runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindow2,
    openWindow: () => {
      queueMicrotask(() => {
        fakeWindow2.dispatchMessage({
          source: fakePopup2,
          origin: MOCK_VENUE.origin,
          data: { protocol: "nsdeploy-actions-v1", type: "ready" },
        });
      });
      return fakePopup2;
    },
    ChannelClass: MessageChannel,
    handshakeTimeoutMs: 5000,
    executeTimeoutMs: 25,
  });
  assert.equal(res2.ok, false);
  assert.match(res2.reason, /timed out/i);
  assert.equal(fakePopup2.closed, true);
  assert.equal(fakeWindow2.listeners.size, 0);
});

test("runVenueClaimPopup handles declined and error bridge responses cleanly", async () => {
  // 1. Bridge transport error (data.ok === false)
  const fakeWindow1 = createFakeWindow();
  const fakePopup1 = createMockPopup({
    onConnect(_msg, _origin, port2) {
      port2.onmessage = ({ data }) => {
        port2.postMessage({ id: data.id, ok: false, error: "User declined; action not started." });
      };
      port2.start?.();
    },
  });
  const res1 = await runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindow1,
    openWindow: () => {
      queueMicrotask(() => {
        fakeWindow1.dispatchMessage({
          source: fakePopup1,
          origin: MOCK_VENUE.origin,
          data: { protocol: "nsdeploy-actions-v1", type: "ready" },
        });
      });
      return fakePopup1;
    },
    ChannelClass: MessageChannel,
  });
  assert.equal(res1.ok, false);
  assert.match(res1.reason, /declined/i);
  assert.equal(fakePopup1.closed, true);

  // 2. Action returned ok: false with non-string reason
  const fakeWindow2 = createFakeWindow();
  const fakePopup2 = createMockPopup({
    onConnect(_msg, _origin, port2) {
      port2.onmessage = ({ data }) => {
        port2.postMessage({ id: data.id, ok: true, value: { ok: false, reason: 403 } });
      };
      port2.start?.();
    },
  });
  const res2 = await runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindow2,
    openWindow: () => {
      queueMicrotask(() => {
        fakeWindow2.dispatchMessage({
          source: fakePopup2,
          origin: MOCK_VENUE.origin,
          data: { protocol: "nsdeploy-actions-v1", type: "ready" },
        });
      });
      return fakePopup2;
    },
    ChannelClass: MessageChannel,
  });
  assert.equal(res2.ok, false);
  assert.equal(res2.reason, "403");
  assert.equal(fakePopup2.closed, true);
});

test("runVenueClaimPopup returns clear error with integrityValid: false when receipt SHA-256 is tampered", async () => {
  const signed = await createClaimReceipt({
    claimCode: "BLC-WG-204-AB12CD",
    candidateId: "WG-204",
    venueId: "windbell_grand",
    venueName: "Windbell Grand Hotel",
    pickupDesk: "Lobby Concierge Desk",
    pickupHours: "24 hours daily",
    issuedAt: "2026-12-04T02:00:00.000Z",
  });

  const lastChar = signed.receiptHash.slice(-1);
  const tamperedHash = `${signed.receiptHash.slice(0, -1)}${lastChar === "0" ? "1" : "0"}`;

  const fakeWindow = createFakeWindow();
  const fakePopup = createMockPopup({
    onConnect(_msg, _origin, port2) {
      port2.onmessage = ({ data }) => {
        port2.postMessage({
          id: data.id,
          ok: true,
          value: {
            ok: true,
            ...signed.payload,
            receiptHash: tamperedHash,
          },
        });
      };
      port2.start?.();
    },
  });

  const res = await runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindow,
    openWindow: () => {
      queueMicrotask(() => {
        fakeWindow.dispatchMessage({
          source: fakePopup,
          origin: MOCK_VENUE.origin,
          data: { protocol: "nsdeploy-actions-v1", type: "ready" },
        });
      });
      return fakePopup;
    },
    ChannelClass: MessageChannel,
    handshakeTimeoutMs: 2000,
    executeTimeoutMs: 2000,
  });

  assert.equal(res.ok, false);
  assert.equal(res.integrityValid, false);
  assert.match(res.reason, /integrity/i);
  assert.doesNotMatch(res.reason, /signature/i);
  assert.equal(res.receipt.claimCode, "BLC-WG-204-AB12CD");
  assert.equal(res.receiptEnvelope.receiptHash, tamperedHash);
  assert.equal(fakePopup.closed, true);
  assert.equal(fakeWindow.listeners.size, 0);
});

test("runVenueClaimPopup fails closed when a receipt candidateId or venueId mismatches request", async () => {
  // 1. candidateId mismatch
  const wrongCandidate = await createClaimReceipt({
    claimCode: "BLC-WG-999-AB12CD",
    candidateId: "WG-999",
    venueId: "windbell_grand",
    venueName: "Windbell Grand Hotel",
    pickupDesk: "Lobby Concierge Desk",
    pickupHours: "24 hours daily",
    issuedAt: "2026-12-04T02:00:00.000Z",
  });
  const fakeWindow1 = createFakeWindow();
  const fakePopup1 = createMockPopup({
    onConnect(_msg, _origin, port2) {
      port2.onmessage = ({ data }) => {
        port2.postMessage({
          id: data.id,
          ok: true,
          value: { ok: true, ...wrongCandidate.payload, receiptHash: wrongCandidate.receiptHash },
        });
      };
      port2.start?.();
    },
  });
  const res1 = await runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindow1,
    openWindow: () => {
      queueMicrotask(() => {
        fakeWindow1.dispatchMessage({
          source: fakePopup1,
          origin: MOCK_VENUE.origin,
          data: { protocol: "nsdeploy-actions-v1", type: "ready" },
        });
      });
      return fakePopup1;
    },
    ChannelClass: MessageChannel,
  });
  assert.equal(res1.ok, false);
  assert.equal(res1.integrityValid, false);
  assert.match(res1.reason, /candidateId|venueId|match/i);
  assert.equal(fakePopup1.closed, true);

  // 2. venueId mismatch
  const wrongVenue = await createClaimReceipt({
    claimCode: "BLC-WG-204-XY89ZT",
    candidateId: "WG-204",
    venueId: "other_venue",
    venueName: "Other Venue",
    pickupDesk: "Front Desk",
    pickupHours: "24 hours daily",
    issuedAt: "2026-12-04T02:00:00.000Z",
  });
  const fakeWindow2 = createFakeWindow();
  const fakePopup2 = createMockPopup({
    onConnect(_msg, _origin, port2) {
      port2.onmessage = ({ data }) => {
        port2.postMessage({
          id: data.id,
          ok: true,
          value: { ok: true, ...wrongVenue.payload, receiptHash: wrongVenue.receiptHash },
        });
      };
      port2.start?.();
    },
  });
  const res2 = await runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindow2,
    openWindow: () => {
      queueMicrotask(() => {
        fakeWindow2.dispatchMessage({
          source: fakePopup2,
          origin: MOCK_VENUE.origin,
          data: { protocol: "nsdeploy-actions-v1", type: "ready" },
        });
      });
      return fakePopup2;
    },
    ChannelClass: MessageChannel,
  });
  assert.equal(res2.ok, false);
  assert.equal(res2.integrityValid, false);
  assert.match(res2.reason, /candidateId|venueId|match/i);
  assert.equal(fakePopup2.closed, true);
});

test("runVenueClaimPopup ignores duplicate id: 1 messages sent during async receipt verification", async () => {
  const signed = await createClaimReceipt({
    claimCode: "BLC-WG-204-FIRST1",
    candidateId: "WG-204",
    venueId: "windbell_grand",
    venueName: "Windbell Grand Hotel",
    pickupDesk: "Lobby Concierge Desk",
    pickupHours: "24 hours daily",
    issuedAt: "2026-12-04T02:00:00.000Z",
  });

  const fakeWindow = createFakeWindow();
  const fakePopup = createMockPopup({
    onConnect(_msg, _origin, port2) {
      port2.onmessage = ({ data }) => {
        // First message (valid receipt)
        port2.postMessage({
          id: data.id,
          ok: true,
          value: { ok: true, ...signed.payload, receiptHash: signed.receiptHash },
        });
        // Immediate duplicate id: 1 message with error — must be ignored while verifyClaimReceipt awaits
        port2.postMessage({
          id: data.id,
          ok: false,
          error: "Spoofed second response",
        });
      };
      port2.start?.();
    },
  });

  const res = await runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindow,
    openWindow: () => {
      queueMicrotask(() => {
        fakeWindow.dispatchMessage({
          source: fakePopup,
          origin: MOCK_VENUE.origin,
          data: { protocol: "nsdeploy-actions-v1", type: "ready" },
        });
      });
      return fakePopup;
    },
    ChannelClass: MessageChannel,
  });

  assert.equal(res.ok, true);
  assert.equal(res.integrityValid, true);
  assert.equal(res.receipt.claimCode, "BLC-WG-204-FIRST1");
  assert.equal(fakePopup.closed, true);
  assert.equal(fakeWindow.listeners.size, 0);
});

test("runVenueClaimPopup closes untransferred port2 cleanly if popup.postMessage throws", async () => {
  const fakeWindow = createFakeWindow();
  let port2Closed = false;
  let port1Closed = false;

  class TrackingChannel {
    constructor() {
      this.port1 = {
        onmessage: null,
        start() {},
        postMessage() {},
        close() {
          port1Closed = true;
        },
      };
      this.port2 = {
        close() {
          port2Closed = true;
        },
      };
    }
  }

  let popupClosed = false;
  const fakePopup = {
    get closed() {
      return popupClosed;
    },
    close() {
      popupClosed = true;
    },
    postMessage() {
      throw new Error("Transfer failed");
    },
  };

  const res = await runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindow,
    openWindow: () => {
      queueMicrotask(() => {
        fakeWindow.dispatchMessage({
          source: fakePopup,
          origin: MOCK_VENUE.origin,
          data: { protocol: "nsdeploy-actions-v1", type: "ready" },
        });
      });
      return fakePopup;
    },
    ChannelClass: TrackingChannel,
  });

  assert.equal(res.ok, false);
  assert.match(res.reason, /Transfer failed/);
  assert.equal(port1Closed, true);
  assert.equal(port2Closed, true);
  assert.equal(popupClosed, true);
  assert.equal(fakeWindow.listeners.size, 0);
});

test("runVenueClaimPopup handles pre-abort, sync abort during openWindow, mid-handshake abort, and mid-execute abort cleanly", async () => {
  // 1. Pre-aborted signal -> must not open popup
  const fakeWindowPre = createFakeWindow();
  let openedPre = false;
  const preController = new AbortController();
  preController.abort();
  const preRes = await runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindowPre,
    openWindow: () => {
      openedPre = true;
      return {};
    },
    ChannelClass: MessageChannel,
    signal: preController.signal,
  });
  assert.equal(preRes.ok, false);
  assert.match(preRes.reason, /cancel/i);
  assert.equal(openedPre, false);
  assert.equal(fakeWindowPre.listeners.size, 0);

  // 2. Synchronous abort triggered inside openWindow -> closes popup and starts no timers
  const fakeWindowSync = createFakeWindow();
  const syncPopup = createMockPopup();
  const syncController = new AbortController();
  const syncRes = await runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindowSync,
    openWindow: () => {
      syncController.abort();
      return syncPopup;
    },
    ChannelClass: MessageChannel,
    signal: syncController.signal,
    handshakeTimeoutMs: 60000,
    executeTimeoutMs: 60000,
  });
  assert.equal(syncRes.ok, false);
  assert.match(syncRes.reason, /cancel/i);
  assert.equal(syncPopup.closed, true);
  assert.equal(fakeWindowSync.listeners.size, 0);

  // 3. Aborted mid-handshake -> closes popup, cleans listeners and timers
  const fakeWindowMid = createFakeWindow();
  const fakePopupMid = createMockPopup();
  const midController = new AbortController();
  const midPromise = runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindowMid,
    openWindow: () => fakePopupMid,
    ChannelClass: MessageChannel,
    signal: midController.signal,
    handshakeTimeoutMs: 60000,
    executeTimeoutMs: 60000,
  });
  queueMicrotask(() => midController.abort());
  const midRes = await midPromise;
  assert.equal(midRes.ok, false);
  assert.match(midRes.reason, /cancel/i);
  assert.equal(fakePopupMid.closed, true);
  assert.equal(fakeWindowMid.listeners.size, 0);

  // 4. Aborted mid-execute -> closes popup, port, and timers
  const fakeWindowExec = createFakeWindow();
  const execController = new AbortController();
  const fakePopupExec = createMockPopup({
    onConnect(_msg, _origin, port2) {
      port2.onmessage = () => {
        execController.abort();
      };
      port2.start?.();
    },
  });
  const execRes = await runVenueClaimPopup(MOCK_VENUE, "WG-204", {
    windowObj: fakeWindowExec,
    openWindow: () => {
      queueMicrotask(() => {
        fakeWindowExec.dispatchMessage({
          source: fakePopupExec,
          origin: MOCK_VENUE.origin,
          data: { protocol: "nsdeploy-actions-v1", type: "ready" },
        });
      });
      return fakePopupExec;
    },
    ChannelClass: MessageChannel,
    signal: execController.signal,
    handshakeTimeoutMs: 60000,
    executeTimeoutMs: 60000,
  });
  assert.equal(execRes.ok, false);
  assert.match(execRes.reason, /cancel/i);
  assert.equal(fakePopupExec.closed, true);
  assert.equal(fakeWindowExec.listeners.size, 0);
});
