import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseRoute, fitWithin, formatDate, statusLabel } from "../../shared/venue-kit/console-ui.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const VENUES = ["alderfield-airport", "larkspur-air", "windbell-grand"];

test("parseRoute covers every view and falls back to overview", () => {
  assert.deepEqual(parseRoute(""), { view: "overview" });
  assert.deepEqual(parseRoute("#/"), { view: "overview" });
  assert.deepEqual(parseRoute("#/overview"), { view: "overview" });
  assert.deepEqual(parseRoute("#/catalog"), { view: "catalog" });
  assert.deepEqual(parseRoute("#/items/LA-301"), { view: "item", id: "LA-301" });
  assert.deepEqual(parseRoute("#/items/la-301"), { view: "item", id: "LA-301" });
  assert.deepEqual(parseRoute("#/log"), { view: "log" });
  assert.deepEqual(parseRoute("#/claims"), { view: "claims" });
  assert.deepEqual(parseRoute("#/route"), { view: "route" });
  assert.deepEqual(parseRoute("#/nope"), { view: "overview" });
  assert.deepEqual(parseRoute("#/items/"), { view: "catalog" });
  assert.deepEqual(parseRoute("#/items/<script>"), { view: "catalog" });
});

test("fitWithin keeps the aspect ratio and never upscales", () => {
  assert.deepEqual(fitWithin(4000, 3000), { width: 1200, height: 900 });
  assert.deepEqual(fitWithin(3000, 4000), { width: 900, height: 1200 });
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
  assert.deepEqual(fitWithin(2000, 1000, 1000), { width: 1000, height: 500 });
  assert.deepEqual(fitWithin(0, 0), { width: 0, height: 0 });
});

test("formatDate and statusLabel read plainly", () => {
  assert.equal(formatDate("2026-12-02"), "2 Dec 2026");
  assert.equal(formatDate("bogus"), "bogus");
  assert.equal(statusLabel("handed_over"), "Handed over");
  assert.equal(statusLabel("stored"), "Stored");
});

test("dom-safety: no unsafe sink in the venue kit or the staff console pages", async () => {
  const { readdir } = await import("node:fs/promises");
  const unsafeRe = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\s*\(|new Function)/;
  const files = (await readdir(path.join(ROOT, "shared/venue-kit"))).filter((f) => f.endsWith(".js")).map((f) => `shared/venue-kit/${f}`);
  for (const v of VENUES) files.push(`sites/${v}/staff/app.js`);
  assert.ok(files.length >= 12);
  for (const f of files) assert.ok(!unsafeRe.test(await readFile(path.join(ROOT, f), "utf8")), f);
});

test("staff/index.html loads app.js and no runtime script at page load", async () => {
  for (const v of VENUES) {
    const html = await readFile(path.join(ROOT, `sites/${v}/staff/index.html`), "utf8");
    const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(scripts, ["app.js"], v);
    assert.match(html, /kit\/console\.css/, v);
    const app = await readFile(path.join(ROOT, `sites/${v}/staff/app.js`), "utf8");
    assert.doesNotMatch(app, /runtime\//, `${v}: app.js must not import the runtime statically`);
  }
});

test("venue manifests say (staff) in brand and keep the four agentTools", async () => {
  for (const v of VENUES) {
    const m = JSON.parse(await readFile(path.join(ROOT, `sites/${v}/agent-manifest.json`), "utf8"));
    assert.match(m.brand, /lost property desk assistant \(staff\)$/, v);
    assert.deepEqual(m.actions.agentTools, ["get_venue_info", "search_lost_items", "submit_local_claim", "claim_lost_item"], v);
    assert.equal(m.actions.module, "./site-actions.js", v);
  }
});

test("site-actions.js stands alone (no import of the root page module)", async () => {
  for (const v of VENUES) {
    const src = await readFile(path.join(ROOT, `sites/${v}/site-actions.js`), "utf8");
    assert.doesNotMatch(src, /\.\/page\.js/, v);
  }
});
