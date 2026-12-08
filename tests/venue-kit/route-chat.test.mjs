import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

// The staff console's Route check chat reads like Blanc's conversation: bubbles, a pill
// composer, and none of the runtime's developer chrome. The official runtime stays byte
// identical; only console.css restyles it.
const ROOT = path.resolve(import.meta.dirname, "../..");
const css = await readFile(path.join(ROOT, "shared/venue-kit/console.css"), "utf8");

/** The declarations of the first rule whose selector list contains `selector` exactly. */
function rule(selector) {
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = m[1].split(",").map((s) => s.trim());
    if (selectors.includes(selector)) return m[2];
  }
  assert.fail(`no rule for ${selector}`);
}

function luminance(hex) {
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255);
  const lin = c.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test("the runtime's developer chrome is hidden in Route check", () => {
  for (const sel of [".route-app .ns-header", '.route-app [data-ns-slot="agents"]', ".route-app .ns-action-status"]) {
    assert.match(rule(sel), /display:\s*none/, sel);
  }
});

test("messages are Blanc bubbles: round, tailed, the user's in the venue accent", () => {
  assert.match(rule(".route-app .ns-msg"), /border-radius:\s*20px/);
  const user = rule(".route-app .ns-msg.user");
  assert.match(user, /background:\s*var\(--venue-accent\)/);
  assert.match(user, /color:\s*#fff/);
  assert.match(user, /border-bottom-right-radius:\s*6px/);
  const bot = rule(".route-app .ns-msg.bot");
  assert.match(bot, /background:\s*var\(--bubble\)/);
  assert.match(bot, /border-bottom-left-radius:\s*6px/);
});

test("the composer is one pill with a round send button", () => {
  assert.match(rule(".route-app .ns-inputbar"), /border-radius:\s*999px/);
  assert.match(rule(".route-app .ns-send"), /border-radius:\s*50%/);
});

test("the send arrow is centered on its own, not stacked with the hidden label", () => {
  assert.match(rule(".route-app .ns-send"), /position:\s*relative/);
  const arrow = rule(".route-app .ns-send::before");
  assert.match(arrow, /position:\s*absolute/);
  assert.match(arrow, /inset:\s*0/);
  assert.match(arrow, /margin:\s*auto/);
});

test("the AI source line is a chip with a status dot: green when an AI answers, orange when none does", () => {
  assert.match(rule(".route-status[data-ai]"), /border-radius/);
  assert.match(rule(".route-status[data-ai]::before"), /border-radius:\s*50%/);
  assert.match(rule('.route-status[data-ai="demo"]::before'), /background:\s*var\(--green\)/);
  assert.match(rule('.route-status[data-ai="own"]::before'), /background:\s*var\(--green\)/);
  assert.match(rule('.route-status[data-ai="none"]::before'), /background:\s*var\(--orange\)/);
});

test("the composer input is 16px so phones do not zoom on focus", () => {
  assert.match(rule(".route-app .ns-input"), /font-size:\s*16px/);
});

test("bubble text is readable on --bubble in light and dark mode", () => {
  const kitCss = (p) => readFile(path.join(ROOT, p), "utf8");
  const pick = (part) => Object.fromEntries([...part.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
  return kitCss("shared/venue-kit/venue-styles.css").then((kit) => {
    const split = (text) => {
      const at = text.indexOf("prefers-color-scheme: dark");
      return { light: pick(text.slice(0, at)), dark: pick(text.slice(at)) };
    };
    const k = split(kit);
    const c = split(css);
    for (const mode of ["light", "dark"]) {
      const t = { ...k.light, ...c.light, ...k[mode], ...c[mode] };
      assert.ok(t["--bubble"], `${mode}: --bubble is defined`);
      const r = ratio(t["--ink"], t["--bubble"]);
      assert.ok(r >= 4.5, `${mode}: ${t["--ink"]} on ${t["--bubble"]} is ${r.toFixed(2)}`);
    }
  });
});
