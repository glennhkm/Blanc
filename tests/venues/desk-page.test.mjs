import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "../..");
const VENUES = ["alderfield-airport", "larkspur-air", "windbell-grand"];
const exists = (p) => access(path.join(ROOT, p)).then(() => true, () => false);

for (const v of VENUES) {
  test(`${v}: the public desk page is a static desk card, never inventory`, async () => {
    const html = await readFile(path.join(ROOT, "sites", v, "index.html"), "utf8");
    const { VENUE_CONFIG: c } = await import(pathToFileURL(path.join(ROOT, "sites", v, "venue-config.js")).href);
    assert.doesNotMatch(html, /runtime\//);
    assert.doesNotMatch(html, /site\.js/);
    assert.match(html, /How to claim/);
    for (const fact of [c.pickupDesk, c.pickupHours, c.contactPhone, `${c.retentionDays} days`]) {
      assert.ok(html.includes(fact.replace(/&/g, "&amp;")), `${v}: missing "${fact}"`);
    }
    assert.match(html, /href="staff\/"/);
    assert.match(html, /href="http:\/\/localhost:8080\/"/, "links to Blanc");
    assert.match(html, /fictional demo venue/i);
    assert.doesNotMatch(html, /[A-Z]{2}-\d{3}/, "no candidate IDs");
    assert.equal(await exists(`sites/${v}/site.js`), false, "site.js is gone");
  });
}
