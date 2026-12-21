// The venue protocol ("Join with two actions") is data in one module. These tests hold that data
// to the real venue kit, run the published snippet as code, and pin the self-check rules.
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import {
  PROTOCOL_VERSION,
  REQUIRED_ACTIONS,
  CANDIDATE_LIMITS,
  MAX_CANDIDATES,
  JOIN_SNIPPET,
  BRIDGE_MANIFEST_SNIPPET,
  checkActionDefinitions,
  checkCatalog,
  checkSearchReply,
  normalizeVenueUrl,
  protocolDocument,
} from "../../shared/protocol/venue-protocol.js";
import { BLANC_ORIGIN } from "../../shared/protocol/route-venues.js";
import { SEARCH_LOST_ITEMS_SCHEMA, CLAIM_LOST_ITEM_SCHEMA } from "../../shared/protocol/schema.js";
import { searchVault } from "../../shared/protocol/vault-engine.js";
import { registerVenueBridgeActions } from "../../shared/venue-kit/venue-actions.js";
import { createClaimWindow } from "../../shared/venue-kit/venue-claim-window.js";
import { sanitizeCandidates } from "../../sites/blanc/js/investigation-runner.js";

const ROOT = path.resolve(import.meta.dirname, "../..");

function collector() {
  const defs = [];
  return { defs, register: (d) => defs.push(d) };
}

const stubApi = { search: async () => ({ ok: true }), getPublicInfo: async () => ({ ok: true }), getBlindCandidate: async () => ({ ok: false }) };

function realKitDefinitions() {
  const actions = collector();
  const config = { venueId: "v", venueName: "V", allowedClaimOrigins: [BLANC_ORIGIN] };
  registerVenueBridgeActions(actions, config, createClaimWindow(config, { api: stubApi }), { api: stubApi });
  return actions.defs;
}

test("protocol names its version and the two required actions with the real schemas", () => {
  assert.equal(PROTOCOL_VERSION, "blanc-venue/1");
  assert.deepEqual(REQUIRED_ACTIONS.map((a) => a.name), ["search_lost_items", "claim_lost_item"]);
  const [search, claim] = REQUIRED_ACTIONS;
  assert.equal(search.effect, "read");
  assert.equal(search.callers, "any");
  assert.equal(search.inputSchema, SEARCH_LOST_ITEMS_SCHEMA);
  assert.equal(claim.effect, "irreversible");
  assert.equal(claim.callers, "blanc");
  assert.equal(claim.confirmsInWindow, true);
  assert.equal(claim.inputSchema, CLAIM_LOST_ITEM_SCHEMA);
});

test("the real venue kit satisfies the protocol", () => {
  assert.deepEqual(checkActionDefinitions(realKitDefinitions()), []);
});

test("definition check flags a wildcard claim, a missing action and a wrong effect", () => {
  const defs = realKitDefinitions().map((d) => ({ ...d }));
  const claim = defs.find((d) => d.name === "claim_lost_item");
  claim.callerOrigins = ["*"];
  assert.match(checkActionDefinitions(defs).join("\n"), /claim_lost_item.*exact/i);

  claim.callerOrigins = [BLANC_ORIGIN];
  claim.confirmsInWindow = false;
  assert.match(checkActionDefinitions(defs).join("\n"), /confirmsInWindow/);

  const search = defs.find((d) => d.name === "search_lost_items");
  search.effect = "write";
  assert.match(checkActionDefinitions(defs).join("\n"), /search_lost_items.*read/);

  assert.match(checkActionDefinitions(defs.filter((d) => d.name !== "claim_lost_item")).join("\n"), /claim_lost_item.*missing/i);
});

test("the published snippet runs as written and satisfies the protocol", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "blanc-snippet-"));
  try {
    const stub = path.join(dir, "my-desk.js");
    await writeFile(stub, "export const searchMyVault = async () => ({ ok: true });\nexport const openMyClaimWindow = async () => ({ ok: false });\n");
    const schemaUrl = pathToFileURL(path.join(ROOT, "shared/protocol/schema.js")).href;
    const source = JOIN_SNIPPET.replace('"../protocol/schema.js"', JSON.stringify(schemaUrl)).replace('"../my-desk.js"', JSON.stringify(pathToFileURL(stub).href));
    assert.notEqual(source, JOIN_SNIPPET, "snippet imports were rewritten");
    const file = path.join(dir, "bridge-actions.mjs");
    await writeFile(file, source);
    const mod = await import(pathToFileURL(file).href);
    const actions = collector();
    mod.registerActions(actions);
    assert.deepEqual(checkActionDefinitions(actions.defs), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("bridge manifest snippet is valid JSON naming the bridge module", () => {
  const m = JSON.parse(BRIDGE_MANIFEST_SNIPPET);
  assert.equal(m.actions.version, 1);
  assert.equal(m.actions.module, "./bridge-actions.js");
});

test("candidate limits are the ones Blanc enforces on every reply", () => {
  assert.equal(MAX_CANDIDATES, 5);
  const full = Object.fromEntries(Object.keys(CANDIDATE_LIMITS).map((k) => [k, "x"]));
  assert.deepEqual(Object.keys(sanitizeCandidates([full])[0]), Object.keys(CANDIDATE_LIMITS));
  const tooLong = { ...full, challengePrompt: "x".repeat(CANDIDATE_LIMITS.challengePrompt + 1) };
  assert.deepEqual(sanitizeCandidates([tooLong]), []);
});

const ITEM = {
  candidateId: "AF-101", category: "backpack", colors: ["navy"], keywords: ["laptop"],
  foundDate: "2026-12-02", venueDesk: "Gate C desk", challengePrompt: "What sticker is on the front pocket?",
};

test("a real vault-engine reply passes the reply check", () => {
  const res = searchVault([ITEM], { category: "backpack", color: "navy" });
  assert.deepEqual(checkSearchReply({ ok: true, venueId: "alderfield_airport", ...res }), []);
  assert.deepEqual(checkSearchReply({ ok: true, venueId: "x", matched: false, candidates: [] }), []);
});

test("reply check flags leaked secrets, extra candidate fields and broken shapes", () => {
  const good = { candidateId: "AF-101", venueDesk: "Gate C", foundDate: "2026-12-02", matchConfidence: "high", challengePrompt: "Q?" };
  const base = { ok: true, venueId: "v", matched: true, candidates: [good] };
  assert.match(checkSearchReply({ ...base, candidates: [{ ...good, secretAnswer: "red" }] }).join("\n"), /secretAnswer/);
  assert.match(checkSearchReply({ ...base, internalNotes: "x" }).join("\n"), /internalNotes/);
  assert.match(checkSearchReply({ ...base, candidates: [{ ...good, shelf: "B4" }] }).join("\n"), /shelf/);
  assert.match(checkSearchReply({ ...base, candidates: [] }).join("\n"), /no valid candidates/i);
  assert.match(checkSearchReply({ ...base, matched: "yes" }).join("\n"), /matched/);
  assert.match(checkSearchReply({ ...base, venueId: "" }).join("\n"), /venueId/);
  assert.match(checkSearchReply({ ok: false, reason: "down" }).join("\n"), /ok/);
  assert.match(checkSearchReply(null).join("\n"), /object/);
  const six = Array.from({ length: 6 }, (_, i) => ({ ...good, candidateId: `AF-10${i}` }));
  assert.match(checkSearchReply({ ...base, candidates: six }).join("\n"), /5/);
});

test("catalog check wants both actions with the right effects", () => {
  const entry = (name, effect) => ({ name, effect, availability: "bridge", inputSchema: {} });
  assert.deepEqual(checkCatalog([entry("get_venue_info", "read"), entry("search_lost_items", "read"), entry("claim_lost_item", "irreversible")]), []);
  assert.match(checkCatalog([entry("search_lost_items", "read")]).join("\n"), /claim_lost_item/);
  assert.match(checkCatalog([entry("search_lost_items", "read"), entry("claim_lost_item", "write")]).join("\n"), /irreversible/);
  assert.match(checkCatalog("nope").join("\n"), /list/i);
});

test("venue URL normalizes to an origin and its bridge page", () => {
  assert.deepEqual(normalizeVenueUrl("https://desk.example.com/some/page?x=1"), {
    ok: true, origin: "https://desk.example.com", bridgeUrl: "https://desk.example.com/bridge/action-bridge.html",
  });
  assert.equal(normalizeVenueUrl("desk.example.com").origin, "https://desk.example.com");
  assert.equal(normalizeVenueUrl("http://desk.example.com").ok, false);
  assert.equal(normalizeVenueUrl("http://127.0.0.1:8081").ok, false);
  assert.equal(normalizeVenueUrl("http://127.0.0.1:8081", { allowLoopbackHttp: true }).ok, true);
  assert.equal(normalizeVenueUrl("http://[::1]:8082", { allowLoopbackHttp: true }).origin, "http://[::1]:8082");
  assert.equal(normalizeVenueUrl("https://user:pw@desk.example.com").ok, false);
  assert.equal(normalizeVenueUrl("javascript:alert(1)").ok, false);
  assert.equal(normalizeVenueUrl("").ok, false);
});

test("protocol document is plain JSON carrying the rules", () => {
  const doc = protocolDocument();
  assert.deepEqual(JSON.parse(JSON.stringify(doc)), doc);
  assert.equal(doc.version, PROTOCOL_VERSION);
  assert.deepEqual(doc.actions.map((a) => a.name), ["search_lost_items", "claim_lost_item"]);
  assert.deepEqual(doc.actions[1].callerOrigins, [BLANC_ORIGIN]);
  assert.deepEqual(doc.actions[0].callerOrigins, ["*"]);
  assert.deepEqual(Object.keys(doc.searchReply.candidateFields), Object.keys(CANDIDATE_LIMITS));
  assert.ok(doc.searchReply.forbiddenFields.includes("secretAnswer"));
});

test("join request URL opens Blanc's pre-filled issue form for a checked venue", async () => {
  const { BLANC_REPO, JOIN_TEMPLATE, joinRequestUrl } = await import("../../shared/protocol/venue-protocol.js");
  assert.equal(BLANC_REPO, "https://github.com/glennhkm/Blanc");
  assert.equal(JOIN_TEMPLATE, "join-venue.yml");
  const url = new URL(joinRequestUrl("https://desk.example.com"));
  assert.equal(url.origin + url.pathname, "https://github.com/glennhkm/Blanc/issues/new");
  assert.equal(url.searchParams.get("template"), "join-venue.yml");
  assert.equal(url.searchParams.get("site"), "https://desk.example.com");
  assert.equal(url.searchParams.get("title"), "Join request: desk.example.com");
  assert.equal(url.searchParams.get("protocol"), PROTOCOL_VERSION);
  assert.equal(joinRequestUrl("not a url"), null);
  assert.equal(joinRequestUrl("javascript:alert(1)"), null);
});

test("the last join step points to the Request to join button", () => {
  const last = protocolDocument().joinSteps.at(-1);
  assert.match(last.body, /Request to join/);
  assert.equal(protocolDocument().joinRequest.template, "join-venue.yml");
});

test("a join request is assigned to the repository owner, so GitHub notifies them", () => {
  const form = readFileSync(new URL("../../.github/ISSUE_TEMPLATE/join-venue.yml", import.meta.url), "utf8");
  assert.match(form, /^assignees: \["glennhkm"\]$/m);
});
