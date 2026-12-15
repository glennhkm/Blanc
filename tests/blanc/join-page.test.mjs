// /join/ publishes the venue protocol as a page and as JSON. The JSON must equal the module's
// document, carry CORS like Blanc's other public files, and the page must render from the module.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { protocolDocument } from "../../shared/protocol/venue-protocol.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const JOIN = path.join(ROOT, "sites/blanc/join");

test("venue-protocol-v1.json equals the protocol module's document", async () => {
  const json = JSON.parse(await readFile(path.join(JOIN, "venue-protocol-v1.json"), "utf8"));
  assert.deepEqual(json, protocolDocument());
});

test("the protocol JSON is readable from any origin", async () => {
  const headers = await readFile(path.join(ROOT, "sites/blanc/_headers"), "utf8");
  assert.match(headers, /\/join\/venue-protocol-v1\.json\n\s+Access-Control-Allow-Origin: \*/);
});

test("the join page renders from the protocol module and runs the official bridge client", async () => {
  const js = await readFile(path.join(JOIN, "join.js"), "utf8");
  assert.match(js, /from "\.\.\/protocol\/venue-protocol\.js"/);
  assert.match(js, /ActionBridgeClient } from "\.\.\/runtime\/action-transport\.js"/);
  const html = await readFile(path.join(JOIN, "index.html"), "utf8");
  for (const id of ["join-steps", "join-actions", "join-snippet", "manifest-snippet", "reply-fields", "check-form", "check-results"]) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  assert.match(html, /href="\.\/venue-protocol-v1\.json"/);
});
