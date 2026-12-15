// The hub's "For venues" entry shows the true protocol: the snippet comes from venue-protocol.js,
// the copy says how joining really works, and the full guide is one click from the top bar.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const html = await readFile(path.join(ROOT, "sites/blanc/index.html"), "utf8");
const page = await readFile(path.join(ROOT, "sites/blanc/page.js"), "utf8");

test("the dialog snippet is the protocol's tested snippet, not a copy", () => {
  assert.match(page, /import \{[^}]*JOIN_SNIPPET[^}]*\} from "\.\/protocol\/venue-protocol\.js"/);
  assert.doesNotMatch(page, /PROTOCOL_SNIPPET\s*=/);
  assert.doesNotMatch(page, /blanc\.example/);
});

test("the top bar links to the join guide", () => {
  const topbar = html.slice(html.indexOf('<header class="topbar">'), html.indexOf("</header>"));
  assert.match(topbar, /<a [^>]*href="\.\/join\/"[^>]*>For venues<\/a>/);
});

test("the dialog says joining needs a review and links to the guide", () => {
  const dialog = html.slice(html.indexOf('<dialog id="protocol-dialog"'), html.indexOf("</dialog>", html.indexOf('<dialog id="protocol-dialog"')));
  assert.match(dialog, /review/);
  assert.match(dialog, /integrity digest/);
  assert.match(dialog, /href="\.\/join\/"/);
  assert.doesNotMatch(dialog, /Any airport, airline or hotel can join/);
});
