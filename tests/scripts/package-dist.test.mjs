import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { packageDist, validateProfile, loadOriginsConfig, LOCAL_URL_RE } from "../../scripts/package-dist.mjs";
import { listFilesRecursive, checkRuntimeParity } from "../../scripts/sync-runtime.mjs";
import { PATHS } from "../../scripts/paths.mjs";

const execFileAsync = promisify(execFile);
const FLIGHTRIGHTS = "https://flightrights-desk.bedir-ai.workers.dev";
const TEST_PROFILE = Object.freeze({
  blanc: "https://a.example",
  alderfield: "https://b.example",
  larkspur: "https://c.example",
  windbell: "https://d.example",
});
const TEXT_RE = /\.(js|mjs|json|hocon|html|css|md|txt)$|(^|\/)_headers$/;

async function treeHash(dir) {
  const { files } = await listFilesRecursive(dir);
  const h = createHash("sha256");
  for (const rel of files.sort()) h.update(rel).update("\0").update(await readFile(path.join(dir, rel)));
  return h.digest("hex");
}

async function withConfig() {
  const config = await loadOriginsConfig();
  return { ...config, profiles: { ...config.profiles, test: { ...TEST_PROFILE } } };
}

// One package run shared by the post-condition tests (each build_network run takes a while).
let shared;
async function packaged() {
  if (!shared) {
    const out = await mkdtemp(path.join(os.tmpdir(), "blanc-dist-"));
    const before = await treeHash(path.join(PATHS.root, "sites"));
    const summary = await packageDist({ config: await withConfig(), profileName: "test", out });
    const after = await treeHash(path.join(PATHS.root, "sites"));
    shared = { out, summary, before, after };
  }
  return shared;
}

test.after(async () => {
  if (shared) await rm(shared.out, { recursive: true, force: true });
});

test("every site is packaged and its runtime stays byte-identical", async () => {
  const { out, summary } = await packaged();
  const config = await loadOriginsConfig();
  assert.equal(summary.sites.length, 4);
  for (const [key, site] of Object.entries(config.sites)) {
    const distSite = path.join(out, path.basename(site.dir));
    assert.ok((await stat(distSite)).isDirectory(), key);
    const parity = await checkRuntimeParity(path.join(PATHS.root, site.dir, "runtime"), path.join(distSite, "runtime"));
    assert.equal(parity.ok, true, `${key}: ${JSON.stringify(parity)}`);
  }
});

test("no local origin or loopback URL survives outside runtime/", async () => {
  const { out } = await packaged();
  const config = await loadOriginsConfig();
  const localOrigins = Object.values(config.profiles.local);
  const { files } = await listFilesRecursive(out);
  let scanned = 0;
  for (const rel of files) {
    if (!TEXT_RE.test(rel) || rel.split("/").includes("runtime")) continue;
    scanned += 1;
    const text = await readFile(path.join(out, rel), "utf8");
    for (const origin of localOrigins) assert.ok(!text.includes(origin), `${rel} still has ${origin}`);
    assert.doesNotMatch(text, LOCAL_URL_RE, rel);
  }
  assert.ok(scanned > 50, `scanned ${scanned} files`);
});

test("each venue accepts claims only from the profile's Blanc origin", async () => {
  const { out } = await packaged();
  for (const dir of ["alderfield-airport", "larkspur-air", "windbell-grand"]) {
    const mod = await import(`${pathToFileURL(path.join(out, dir, "venue-config.js")).href}?t=${Date.now()}`);
    assert.deepEqual(mod.VENUE_CONFIG.allowedClaimOrigins, [TEST_PROFILE.blanc], dir);
  }
});

test("Blanc's manifest, HOCON and compiled network use profile origins; FlightRights is unchanged", async () => {
  const { out } = await packaged();
  const manifest = JSON.parse(await readFile(path.join(out, "blanc/agent-manifest.json"), "utf8"));
  assert.deepEqual(manifest.allowed_peers, [TEST_PROFILE.alderfield, TEST_PROFILE.larkspur, TEST_PROFILE.windbell, FLIGHTRIGHTS]);
  const hocon = await readFile(path.join(out, "blanc/blanc_investigator.hocon"), "utf8");
  const network = await readFile(path.join(out, "blanc/blanc_investigator.network.json"), "utf8");
  for (const text of [hocon, network]) {
    assert.ok(text.includes(`${TEST_PROFILE.alderfield}/alderfield_vault`));
    assert.ok(text.includes(`${TEST_PROFILE.larkspur}/larkspur_vault`));
    assert.ok(text.includes(`${TEST_PROFILE.windbell}/windbell_vault`));
    assert.ok(text.includes(`${FLIGHTRIGHTS}/flightrights_desk`));
  }
  const config = await readFile(path.join(out, "blanc/js/blanc-config.js"), "utf8");
  assert.ok(config.includes(`${TEST_PROFILE.larkspur}/bridge/action-bridge.html`));
});

test("every dist network passes the official build_network.mjs --check", async () => {
  const { out } = await packaged();
  const config = await loadOriginsConfig();
  for (const site of Object.values(config.sites)) {
    const dir = path.join(out, path.basename(site.dir));
    await execFileAsync(process.execPath, [
      PATHS.buildNetwork,
      path.join(dir, site.hocon),
      "--manifest",
      path.join(dir, "agent-manifest.json"),
      "--check",
    ]);
  }
});

test("packaging never edits the source tree", async () => {
  const { before, after } = await packaged();
  assert.equal(after, before);
});

test("refuses production profiles with http: or duplicate origins, and an unknown profile", async () => {
  assert.throws(() => validateProfile("production", { ...TEST_PROFILE, larkspur: "http://c.example" }), /https/i);
  assert.throws(() => validateProfile("production", { ...TEST_PROFILE, windbell: TEST_PROFILE.blanc }), /duplicate/i);
  assert.throws(() => validateProfile("production", { ...TEST_PROFILE, blanc: "https://a.example/path" }), /origin/i);
  assert.throws(() => validateProfile("production", { blanc: TEST_PROFILE.blanc }), /missing/i);
  assert.doesNotThrow(() => validateProfile("production", TEST_PROFILE));
  const out = await mkdtemp(path.join(os.tmpdir(), "blanc-dist-bad-"));
  const config = await withConfig();
  try {
    await assert.rejects(() => packageDist({ config, profileName: "nope", out }), /unknown profile/i);
    await assert.rejects(() => packageDist({ config, profileName: "local", out }), /local/i);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test("refuses an output directory that overlaps the source tree", async () => {
  const config = await withConfig();
  for (const bad of [PATHS.root, path.join(PATHS.root, "sites"), path.join(PATHS.root, "sites/blanc/dist")]) {
    await assert.rejects(() => packageDist({ config, profileName: "test", out: bad }), /refusing/i, bad);
  }
});

test("dist records which profile and origins it was built for", async () => {
  const { out } = await packaged();
  const meta = JSON.parse(await readFile(path.join(out, "PROFILE.json"), "utf8"));
  assert.equal(meta.profile, "test");
  assert.deepEqual(meta.origins, TEST_PROFILE);
});
