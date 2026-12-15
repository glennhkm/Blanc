// "Request to join" opens a GitHub issue form; the form must exist and its prefilled field ids must
// match the ones the link sets. A venue already on Blanc's route is told so instead.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { JOIN_TEMPLATE } from "../../shared/protocol/venue-protocol.js";
import { routeVenueFor } from "../../sites/blanc/join/venue-check.js";

const ROOT = path.resolve(import.meta.dirname, "../..");

test("the issue form exists with the fields the link prefills", async () => {
  const yml = await readFile(path.join(ROOT, ".github/ISSUE_TEMPLATE", JOIN_TEMPLATE), "utf8");
  assert.match(yml, /^name: /m);
  assert.match(yml, /^title: "Join request: "/m);
  for (const id of ["venue-name", "site", "venue-type", "protocol", "attest"]) {
    assert.match(yml, new RegExp(`^\\s+id: ${id}$`, "m"), id);
  }
  assert.match(yml, /exact origin/);
});

test("route venues are recognized by origin", () => {
  const venues = [{ venueId: "a", venueName: "A", origin: "http://127.0.0.1:8081" }];
  assert.equal(routeVenueFor("http://127.0.0.1:8081", venues)?.venueName, "A");
  assert.equal(routeVenueFor("https://desk.example.com", venues), null);
  assert.equal(routeVenueFor(undefined, venues), null);
});

test("the join page shows Request to join only through the link builder", async () => {
  const js = await readFile(path.join(ROOT, "sites/blanc/join/join.js"), "utf8");
  assert.match(js, /joinRequestUrl\(/);
  assert.match(js, /routeVenueFor\(/);
  const html = await readFile(path.join(ROOT, "sites/blanc/join/index.html"), "utf8");
  assert.match(html, /<a id="join-request"[^>]*target="_blank"[^>]*rel="noopener"[^>]*hidden/);
});
