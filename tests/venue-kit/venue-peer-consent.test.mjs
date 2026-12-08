import test from "node:test";
import assert from "node:assert/strict";
import { describePeerAsk, installVenuePeerConsent } from "../../shared/venue-kit/venue-peer-consent.js";
import { BLANC_ORIGIN, ROUTE_VENUES } from "../../shared/protocol/route-venues.js";
import { PEER_ALLOW, PEER_DECLINE } from "../../shared/protocol/peer-consent.js";

const LARKSPUR = "http://[::1]:8082";
const ask = (requestText, peerOrigin = BLANC_ORIGIN) => ({ peerOrigin, peerLabel: "Blanc", requestText });

function fakeEngine() {
  const calls = [];
  const engine = { onConsent: (info) => { calls.push(info); return Promise.resolve("allow-from-default"); } };
  return { engine, calls };
}

test("route venues are the three demo venues and Blanc's origin is local in source", () => {
  assert.deepEqual(ROUTE_VENUES.map((v) => v.venueName), ["Alderfield Airport", "Larkspur Air", "Windbell Grand Hotel"]);
  assert.equal(BLANC_ORIGIN, "http://localhost:8080");
});

test("lists the other venues Blanc will ask", () => {
  const d = describePeerAsk(ask("Gray canvas backpack lost 2026-12-02"), { selfOrigin: LARKSPUR, routeVenues: ROUTE_VENUES });
  assert.equal(d.ok, true);
  assert.deepEqual(d.venuesAsked, ["Alderfield Airport", "Windbell Grand Hotel"]);
  assert.equal(d.destinationOrigin, BLANC_ORIGIN);
  assert.equal(d.question, "Gray canvas backpack lost 2026-12-02");
});

test("refuses personal details before showing the card", async () => {
  const { engine } = fakeEngine();
  let rendered = 0;
  installVenuePeerConsent(engine, { selfOrigin: LARKSPUR, routeVenues: ROUTE_VENUES, render: () => { rendered += 1; return Promise.resolve("allow"); } });
  assert.equal(describePeerAsk(ask("Backpack, email jane@example.com"), { selfOrigin: LARKSPUR, routeVenues: ROUTE_VENUES }).ok, false);
  assert.equal(await engine.onConsent(ask("Backpack, email jane@example.com")), PEER_DECLINE);
  assert.equal(rendered, 0);
});

test("refuses text over 140 characters", async () => {
  const { engine } = fakeEngine();
  let rendered = 0;
  installVenuePeerConsent(engine, { selfOrigin: LARKSPUR, routeVenues: ROUTE_VENUES, render: () => { rendered += 1; return Promise.resolve("allow"); } });
  const d = describePeerAsk(ask("a".repeat(141)), { selfOrigin: LARKSPUR, routeVenues: ROUTE_VENUES });
  assert.deepEqual([d.ok, d.reason], [false, "too-long"]);
  assert.equal(await engine.onConsent(ask("a".repeat(141))), PEER_DECLINE);
  assert.equal(rendered, 0);
});

test("cancel sends nothing", async () => {
  const { engine } = fakeEngine();
  let shown = null;
  installVenuePeerConsent(engine, { selfOrigin: LARKSPUR, routeVenues: ROUTE_VENUES, render: (d) => { shown = d; return Promise.resolve("decline"); } });
  assert.equal(await engine.onConsent(ask("Black earbuds lost 2026-12-02")), PEER_DECLINE);
  assert.deepEqual(shown.venuesAsked, ["Alderfield Airport", "Windbell Grand Hotel"]);
});

test("60 seconds of silence cancels", async () => {
  const { engine } = fakeEngine();
  installVenuePeerConsent(engine, { selfOrigin: LARKSPUR, routeVenues: ROUTE_VENUES, timeoutMs: 20, render: () => new Promise(() => {}) });
  assert.equal(await engine.onConsent(ask("Red suitcase lost 2026-12-02")), PEER_DECLINE);
});

test("allow passes through", async () => {
  const { engine } = fakeEngine();
  installVenuePeerConsent(engine, { selfOrigin: LARKSPUR, routeVenues: ROUTE_VENUES, render: () => Promise.resolve("allow") });
  assert.equal(await engine.onConsent(ask("Red suitcase lost 2026-12-02")), PEER_ALLOW);
});

test("a render that throws declines", async () => {
  const { engine } = fakeEngine();
  installVenuePeerConsent(engine, { selfOrigin: LARKSPUR, routeVenues: ROUTE_VENUES, render: () => { throw new Error("no DOM"); } });
  assert.equal(await engine.onConsent(ask("Red suitcase lost 2026-12-02")), PEER_DECLINE);
});

test("non-Blanc peers fall back to the runtime's default card", async () => {
  const { engine, calls } = fakeEngine();
  let rendered = 0;
  installVenuePeerConsent(engine, { selfOrigin: LARKSPUR, routeVenues: ROUTE_VENUES, render: () => { rendered += 1; return Promise.resolve("allow"); } });
  const info = ask("anything", "https://flightrights-desk.bedir-ai.workers.dev");
  assert.equal(await engine.onConsent(info), "allow-from-default");
  assert.deepEqual(calls, [info]);
  assert.equal(rendered, 0);
});

test("the runtime's host-only peerOrigin still reaches the route card", async () => {
  // runtime/runner.js passes peerOrigin: hostOfUrl(url), e.g. "localhost:8080".
  const { engine, calls } = fakeEngine();
  let shown = null;
  installVenuePeerConsent(engine, { selfOrigin: LARKSPUR, routeVenues: ROUTE_VENUES, render: (d) => { shown = d; return Promise.resolve("allow"); } });
  assert.equal(await engine.onConsent(ask("Gray backpack lost 2026-12-02", "localhost:8080")), PEER_ALLOW);
  assert.equal(calls.length, 0);
  assert.equal(shown.destinationOrigin, BLANC_ORIGIN);
  const other = describePeerAsk(ask("x", "flightrights-desk.bedir-ai.workers.dev"), { selfOrigin: LARKSPUR, routeVenues: ROUTE_VENUES });
  assert.equal(other.reason, "not-blanc");
});

test("a refused question is reported to the page, so the visitor knows nothing was sent", async () => {
  const { engine } = fakeEngine();
  const refused = [];
  installVenuePeerConsent(engine, {
    selfOrigin: LARKSPUR, routeVenues: ROUTE_VENUES,
    render: () => Promise.resolve("allow"),
    onRefused: (ask) => refused.push(ask.reason),
  });
  await engine.onConsent(ask("a".repeat(141)));
  await engine.onConsent(ask("Backpack, email jane@example.com"));
  assert.deepEqual(refused, ["too-long", "personal-details"]);
});

test("refusedText explains each refusal in plain words", async () => {
  const { refusedText } = await import("../../shared/venue-kit/venue-peer-consent.js");
  assert.equal(refusedText("too-long"), "The question for Blanc was over 140 characters, so it was not sent. Ask again with fewer details.");
  assert.equal(refusedText("personal-details"), "The question for Blanc had personal details, so it was not sent.");
  assert.equal(refusedText("empty"), "The question for Blanc was empty, so it was not sent.");
});

test("the card promises only what the code removes or refuses", async () => {
  const { routeCardDetails } = await import("../../shared/venue-kit/venue-peer-consent.js");
  const details = routeCardDetails(describePeerAsk(ask("Black earbuds lost 2026-12-02"), { selfOrigin: LARKSPUR, routeVenues: ROUTE_VENUES }));
  assert.deepEqual(Object.keys(details), ["Question", "Sent to", "Blanc will ask", "Refused if present"]);
  assert.equal(details["Refused if present"], "emails, phone numbers, ID numbers");
  assert.doesNotMatch(JSON.stringify(details), /names|booking codes/);
});

test("the route card speaks from the desk's point of view", async () => {
  const { ROUTE_CARD_COPY } = await import("../../shared/venue-kit/venue-peer-consent.js");
  assert.equal(ROUTE_CARD_COPY.title, "Ask Blanc to check the rest of this traveler's route?");
  assert.match(ROUTE_CARD_COPY.sentence, /traveler at your desk/);
});
