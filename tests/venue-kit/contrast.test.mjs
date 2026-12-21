import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

// WCAG AA (4.5:1) for small text, on the venue tokens Lighthouse flagged.
const ROOT = path.resolve(import.meta.dirname, "../..");
const VENUES = ["alderfield-airport", "larkspur-air", "windbell-grand"];

function luminance(hex) {
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255);
  const lin = c.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** Token values in the light block (first) and in the dark media block. */
function tokens(css) {
  const darkAt = css.indexOf("prefers-color-scheme: dark");
  const pick = (part) => Object.fromEntries([...part.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
  return darkAt < 0 ? { light: pick(css), dark: {} } : { light: pick(css.slice(0, darkAt)), dark: pick(css.slice(darkAt)) };
}

const kitCss = await readFile(path.join(ROOT, "shared/venue-kit/venue-styles.css"), "utf8");
const kit = tokens(kitCss);

test("the sealed status tag is readable in light and dark mode", () => {
  const rule = kitCss.match(/\.status-tag\.sealed\s*\{([^}]*)\}/)[1];
  const bgToken = rule.match(/background:\s*var\((--[\w-]+)\)/)[1];
  const fgToken = rule.match(/color:\s*var\((--[\w-]+)\)/)[1];
  for (const mode of ["light", "dark"]) {
    const t = { ...kit.light, ...kit[mode] };
    const r = ratio(t[fgToken], t[bgToken]);
    assert.ok(r >= 4.5, `${mode}: ${t[fgToken]} on ${t[bgToken]} is ${r.toFixed(2)}`);
  }
});

test("white text on each venue's accent button meets 4.5:1 in light and dark mode", async () => {
  for (const venue of VENUES) {
    const t = tokens(await readFile(path.join(ROOT, "sites", venue, "styles.css"), "utf8"));
    for (const mode of ["light", "dark"]) {
      const accent = { ...t.light, ...t[mode] }["--venue-accent"];
      const r = ratio("#ffffff", accent);
      assert.ok(r >= 4.5, `${venue} ${mode}: white on ${accent} is ${r.toFixed(2)}`);
    }
  }
});

test("Blanc's amber accent: its ink on the accent and links on the ground meet 4.5:1 in both modes", async () => {
  const hub = tokens(await readFile(path.join(ROOT, "sites/blanc/styles.css"), "utf8"));
  for (const mode of ["light", "dark"]) {
    const t = { ...hub.light, ...hub[mode] };
    const onAccent = ratio(t["--accent-ink"], t["--accent"]);
    assert.ok(onAccent >= 4.5, `${mode}: ${t["--accent-ink"]} on ${t["--accent"]} is ${onAccent.toFixed(2)}`);
    for (const ground of ["--bg", "--surface"]) {
      const link = ratio(t["--link"], t[ground]);
      assert.ok(link >= 4.5, `${mode}: link ${t["--link"]} on ${ground} ${t[ground]} is ${link.toFixed(2)}`);
    }
  }
});

test("staff console tokens: pills, notice and secondary text meet 4.5:1 in light and dark", async () => {
  const consoleCss = tokens(await readFile(path.join(ROOT, "shared/venue-kit/console.css"), "utf8"));
  const pairs = [
    ["--pill-stored-ink", "--pill-stored-bg"],
    ["--pill-claimed-ink", "--pill-claimed-bg"],
    ["--pill-handed-ink", "--pill-handed-bg"],
    ["--pill-locked-ink", "--pill-locked-bg"],
    ["--pill-expired-ink", "--pill-expired-bg"],
    ["--notice-ink", "--notice-bg"],
    ["--photo-ink", "--photo-bg"],
  ];
  for (const mode of ["light", "dark"]) {
    const t = { ...kit.light, ...kit[mode], ...consoleCss.light, ...consoleCss[mode] };
    for (const [fg, bg] of pairs) {
      const r = ratio(t[fg], t[bg]);
      assert.ok(r >= 4.5, `${mode}: ${fg} ${t[fg]} on ${bg} ${t[bg]} is ${r.toFixed(2)}`);
    }
    const side = ratio(t["--ink-2"], t["--side-bg"]);
    assert.ok(side >= 4.5, `${mode}: --ink-2 on the sidebar is ${side.toFixed(2)}`);
  }
});

test("the empty-photo icon is hidden while a photo is present", async () => {
  // A failed image removes itself (console-catalog.js), which brings the icon back.
  const css = await readFile(path.join(ROOT, "shared/venue-kit/console.css"), "utf8");
  assert.match(css, /\.photo img ~ svg\s*\{\s*display:\s*none;?\s*\}/);
});
