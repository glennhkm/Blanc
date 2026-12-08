import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

// Each origin has its own mark (sites/<site>/icon.svg): the tab icon, the venue header mark and
// the staff console mark. Blanc's is ink on amber; each venue's is white on its own accent.
const ROOT = path.resolve(import.meta.dirname, "../..");
const SITES = {
  blanc: "#f5a524",
  "alderfield-airport": null,
  "larkspur-air": null,
  "windbell-grand": null,
};
const VENUES = Object.keys(SITES).filter((s) => s !== "blanc");
const read = (...p) => readFile(path.join(ROOT, ...p), "utf8");

async function accentOf(site) {
  if (SITES[site]) return SITES[site];
  const css = await read("sites", site, "styles.css");
  return css.match(/--venue-accent:\s*(#[0-9a-f]{6})/i)[1].toLowerCase();
}

test("every site ships a self-contained 32x32 SVG mark in its own accent", async () => {
  for (const site of Object.keys(SITES)) {
    const svg = await read("sites", site, "icon.svg");
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 32 32">/, site);
    assert.ok(svg.toLowerCase().includes(`fill="${await accentOf(site)}"`), `${site} uses its accent`);
    assert.doesNotMatch(svg, /<script|href=|<image|<foreignObject|url\(/i, `${site} has no scripts or external refs`);
    assert.ok(svg.length < 2048, `${site} stays tiny`);
  }
});

test("every page links its site's mark as the tab icon", async () => {
  for (const site of Object.keys(SITES)) {
    assert.match(await read("sites", site, "index.html"), /<link rel="icon" href="icon\.svg" type="image\/svg\+xml">/, site);
  }
  for (const site of VENUES) {
    assert.match(await read("sites", site, "staff", "index.html"), /<link rel="icon" href="\.\.\/icon\.svg" type="image\/svg\+xml">/, site);
  }
});

test("the marks replace the color square and the initials", async () => {
  const kit = await read("shared/venue-kit/venue-styles.css");
  const header = kit.match(/\.venue-brand-title::before\s*\{([^}]*)\}/)[1];
  assert.match(header, /background:\s*url\("\.\.\/icon\.svg"\)/);
  const consoleCss = await read("shared/venue-kit/console.css");
  const mark = consoleCss.match(/^\.venue-mark\s*\{([^}]*)\}/m)[1];
  assert.match(mark, /background:\s*url\("\.\.\/icon\.svg"\)/);
  assert.match(await read("sites/blanc/index.html"), /class="brand"[^>]*>\s*<img class="brand-mark" src="icon\.svg" alt="" width="22" height="22">/);
});
