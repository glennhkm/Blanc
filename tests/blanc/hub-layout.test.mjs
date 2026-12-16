// Hub markup: the route list sits behind one disclosure button, and the top bar keeps the AI
// button outside the phone menu while "For venues" and "Privacy" live inside it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const html = await readFile(path.join(ROOT, "sites/blanc/index.html"), "utf8");
const tag = (id) => html.match(new RegExp(`<[a-z]+[^>]*\\bid="${id}"[^>]*>`, "s"))?.[0] || "";

test("the route list is closed behind a disclosure button", () => {
  const btn = tag("route-toggle");
  assert.match(btn, /^<button/);
  assert.match(btn, /aria-expanded="false"/);
  assert.match(btn, /aria-controls="route-preview"/);
  assert.match(tag("route-preview"), /\bhidden\b/);
});

test("the phone menu holds For venues and Privacy, not the AI button", () => {
  const menuBtn = tag("menu-btn");
  assert.match(menuBtn, /aria-controls="topbar-menu"/);
  assert.match(menuBtn, /aria-expanded="false"/);
  assert.match(menuBtn, /aria-label="Menu"/);
  const start = html.indexOf('id="topbar-menu"');
  const menu = html.slice(start, html.indexOf("</div>", start));
  assert.match(menu, /href="\.\/join\/"/);
  assert.match(menu, /id="xray-toggle-btn"/);
  assert.doesNotMatch(menu, /id="ai-pill"/);
  assert.ok(html.indexOf('id="ai-pill"') < start, "AI button stays outside, before the menu");
});
