import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { vendorUpstream, checkVendor, VENDORED_FILES } from "../../scripts/vendor-upstream.mjs";
import { PATHS } from "../../scripts/paths.mjs";

const sha = (text) => createHash("sha256").update(text).digest("hex");

async function fakeUpstream() {
  const root = await mkdtemp(path.join(os.tmpdir(), "blanc-up-"));
  const skill = path.join(root, "skills/agentify-website");
  const files = {
    LICENSE: "Apache License 2.0 (fake)\n",
    "skills/agentify-website/runtime/kernel.js": "export const k = 1;\n",
    "skills/agentify-website/runtime/generated/graph.gen.mjs": "export const g = 2;\n",
    "skills/agentify-website/scripts/build_network.mjs": "// build\n",
    "skills/agentify-website/scripts/serve_site.mjs": "// serve\n",
    "skills/agentify-website/scripts/check_partner.mjs": "// check\n",
    "skills/agentify-website/templates/network.hocon": "# template\n",
    "skills/agentify-website/templates/bridge/action-bridge.html": "<!doctype html>\n",
    "skills/agentify-website/templates/site.js": "// not needed by the scripts\n",
    "skills/agentify-website/SKILL.md": "# not vendored\n",
  };
  for (const [rel, body] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await writeFile(path.join(root, rel), body);
  }
  return { root, skill, cleanup: () => rm(root, { recursive: true, force: true }) };
}

const exists = (p) => stat(p).then(() => true, () => false);

test("vendors runtime, the three scripts, the two templates they read, and LICENSE — nothing more", async () => {
  const up = await fakeUpstream();
  const dest = await mkdtemp(path.join(os.tmpdir(), "blanc-vendor-"));
  try {
    const res = await vendorUpstream({ from: up.root, dest, now: () => "2026-12-05T00:00:00.000Z" });
    assert.equal(res.commit, null, "fake upstream is not a git checkout");
    for (const rel of [
      "runtime/kernel.js",
      "runtime/generated/graph.gen.mjs",
      "scripts/build_network.mjs",
      "scripts/serve_site.mjs",
      "scripts/check_partner.mjs",
      "templates/network.hocon",
      "templates/bridge/action-bridge.html",
      "LICENSE",
      "NOTICE",
      "UPSTREAM.json",
    ]) {
      assert.ok(await exists(path.join(dest, rel)), rel);
    }
    assert.equal(await exists(path.join(dest, "templates/site.js")), false);
    assert.equal(await exists(path.join(dest, "SKILL.md")), false);

    const meta = JSON.parse(await readFile(path.join(dest, "UPSTREAM.json"), "utf8"));
    assert.equal(meta.vendoredAt, "2026-12-05T00:00:00.000Z");
    assert.equal(meta.files["runtime/kernel.js"], sha("export const k = 1;\n"));
    assert.equal(meta.files.LICENSE, sha("Apache License 2.0 (fake)\n"));
    assert.equal(Object.keys(meta.files).length, 8);
    assert.match(await readFile(path.join(dest, "NOTICE"), "utf8"), /Apache-2\.0/);
    assert.ok(VENDORED_FILES.includes("templates/network.hocon"));

    assert.deepEqual(await checkVendor(dest), { ok: true, problems: [] });
  } finally {
    await up.cleanup();
    await rm(dest, { recursive: true, force: true });
  }
});

test("checkVendor detects a 1-byte flip, a missing file, and an extra file", async () => {
  const up = await fakeUpstream();
  const dest = await mkdtemp(path.join(os.tmpdir(), "blanc-vendor-"));
  try {
    await vendorUpstream({ from: up.root, dest });
    await writeFile(path.join(dest, "runtime/kernel.js"), "export const k = 2;\n");
    await rm(path.join(dest, "scripts/serve_site.mjs"));
    await writeFile(path.join(dest, "runtime/extra.js"), "// sneaky\n");
    const res = await checkVendor(dest);
    assert.equal(res.ok, false);
    const text = res.problems.join("\n");
    assert.match(text, /runtime\/kernel\.js/);
    assert.match(text, /scripts\/serve_site\.mjs/);
    assert.match(text, /runtime\/extra\.js/);
  } finally {
    await up.cleanup();
    await rm(dest, { recursive: true, force: true });
  }
});

test("refuses --from inside blanc/ and a source without the skill", async () => {
  await assert.rejects(() => vendorUpstream({ from: PATHS.root, dest: "/tmp/never" }), /inside blanc/i);
  await assert.rejects(
    () => vendorUpstream({ from: path.join(PATHS.root, "sites"), dest: "/tmp/never" }),
    /inside blanc/i
  );
  const empty = await mkdtemp(path.join(os.tmpdir(), "blanc-empty-"));
  try {
    await assert.rejects(() => vendorUpstream({ from: empty, dest: path.join(empty, "out") }), /agentify-website/);
  } finally {
    await rm(empty, { recursive: true, force: true });
  }
});

test("a missing UPSTREAM.json fails the check instead of passing silently", async () => {
  const dest = await mkdtemp(path.join(os.tmpdir(), "blanc-vendor-"));
  try {
    const res = await checkVendor(dest);
    assert.equal(res.ok, false);
    assert.match(res.problems[0], /UPSTREAM\.json/);
  } finally {
    await rm(dest, { recursive: true, force: true });
  }
});

test("works when the checkout contains the destination (blanc/ lives inside agentic-web)", async () => {
  const up = await fakeUpstream();
  try {
    const dest = path.join(up.root, "blanc/vendor/agentify-website");
    const res = await vendorUpstream({ from: up.root, dest });
    assert.equal(res.fileCount, 8);
    assert.equal((await checkVendor(dest)).ok, true);
    await assert.rejects(
      () => vendorUpstream({ from: up.root, dest: path.join(up.skill, "vendor") }),
      /overlapping/i
    );
  } finally {
    await up.cleanup();
  }
});
