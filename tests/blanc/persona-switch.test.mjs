// The labelled persona switch: from Blanc (the traveler side) one "Staff view" button opens a
// dialog with each venue's staff console, and each staff console links back with "Traveler view".
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { travelerViewUrl } from "../../shared/venue-kit/console-ui.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const html = await readFile(path.join(ROOT, "sites/blanc/index.html"), "utf8");
const page = await readFile(path.join(ROOT, "sites/blanc/page.js"), "utf8");
const origins = JSON.parse(await readFile(path.join(ROOT, "config/origins.json"), "utf8")).profiles.local;
const tag = (id) => html.match(new RegExp(`<[a-z]+[^>]*\\bid="${id}"[^>]*>`, "s"))?.[0] || "";
const dialog = (() => {
  const start = html.indexOf('<dialog id="persona-dialog"');
  return start < 0 ? "" : html.slice(start, html.indexOf("</dialog>", start));
})();

test("the top bar menu has a labelled Staff view button that opens the persona dialog", () => {
  const start = html.indexOf('id="topbar-menu"');
  const menu = html.slice(start, html.indexOf("</div>", start));
  assert.match(menu, /id="persona-btn"/);
  const btn = tag("persona-btn");
  assert.match(btn, /^<button/);
  assert.match(btn, /aria-haspopup="dialog"/);
  assert.match(btn, /aria-controls="persona-dialog"/);
  assert.match(menu, /<button[^>]*id="persona-btn"[^>]*>\s*Staff view\s*<\/button>/);
});

test("the persona dialog names both roles and links every venue's staff console", () => {
  assert.ok(dialog, "persona dialog exists");
  assert.match(dialog, /aria-labelledby="persona-dialog-title"/);
  assert.match(dialog, /traveler/i);
  assert.match(dialog, /demo account/i);
  for (const key of ["alderfield", "larkspur", "windbell"]) {
    const href = `${origins[key]}/staff/`;
    const link = dialog.match(new RegExp(`<a [^>]*href="${href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>`))?.[0];
    assert.ok(link, `links ${href}`);
    assert.match(link, /target="_blank"/);
    assert.match(link, /rel="noopener noreferrer"/);
  }
  assert.match(dialog, /id="persona-close-btn"/);
});

test("page.js opens and closes the persona dialog", () => {
  assert.match(page, /getElementById\("persona-dialog"\)/);
  assert.match(page, /personaBtn\?\.addEventListener\("click", \(\) => els\.personaDialog\?\.showModal\(\)\)/);
  assert.match(page, /personaCloseBtn\?\.addEventListener\("click", \(\) => els\.personaDialog\?\.close\(\)\)/);
});

test("travelerViewUrl points a staff console back at Blanc's origin", () => {
  assert.equal(travelerViewUrl({ allowedClaimOrigins: ["http://localhost:8080"] }), "http://localhost:8080/");
  assert.equal(travelerViewUrl({ allowedClaimOrigins: ["https://blanc-travel.pages.dev"] }), "https://blanc-travel.pages.dev/");
  assert.equal(travelerViewUrl({ allowedClaimOrigins: [] }), null);
  assert.equal(travelerViewUrl({ allowedClaimOrigins: ["javascript:alert(1)"] }), null);
  assert.equal(travelerViewUrl({}), null);
  assert.equal(travelerViewUrl(null), null);
});

test("the staff console offers Traveler view on sign-in and in its top bar", async () => {
  const signin = await readFile(path.join(ROOT, "shared/venue-kit/console-signin.js"), "utf8");
  const app = await readFile(path.join(ROOT, "shared/venue-kit/console-app.js"), "utf8");
  for (const src of [signin, app]) {
    assert.match(src, /travelerViewUrl\(venueConfig\)/);
    assert.match(src, /"Traveler view"/);
  }
});
