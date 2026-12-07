import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { syncSiteShared, checkSiteShared } from "../../scripts/sync-shared.mjs";

const execFileAsync = promisify(execFile);
const PROTOCOL_DIR = path.resolve(import.meta.dirname, "../../shared/protocol");
const SYNC_SHARED_SCRIPT = path.resolve(import.meta.dirname, "../../scripts/sync-shared.mjs");
const BUILD_ALL_SCRIPT = path.resolve(import.meta.dirname, "../../scripts/build-all.mjs");

test("syncSiteShared copies protocol folder unchanged and checkSiteShared catches 1-byte tamper", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "blanc-shared-"));
  const fakeSiteDir = path.join(tempRoot, "demo-site");

  try {
    const synced = await syncSiteShared(fakeSiteDir, {
      protocolSource: PROTOCOL_DIR,
      venueKitSource: null,
    });
    assert.ok(synced.protocolFiles >= 3, "expected protocol files copied");
    assert.equal(synced.venueKitFiles, 0);

    const okRes = await checkSiteShared(fakeSiteDir, {
      protocolSource: PROTOCOL_DIR,
      venueKitSource: null,
    });
    assert.equal(okRes.ok, true);
    assert.deepEqual(okRes.mismatches, []);

    const targetFile = path.join(fakeSiteDir, "protocol", "schema.js");
    const raw = await readFile(targetFile);
    raw[0] ^= 0xff;
    await writeFile(targetFile, raw);

    const badRes = await checkSiteShared(fakeSiteDir, {
      protocolSource: PROTOCOL_DIR,
      venueKitSource: null,
    });
    assert.equal(badRes.ok, false);
    assert.ok(badRes.mismatches.some((m) => m.startsWith("protocol:") && m.includes("schema.js")));
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("syncSiteShared and checkSiteShared fail closed when venueKitSource is missing or siteDir is invalid", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "blanc-missing-kit-"));
  const fakeSiteDir = path.join(tempRoot, "venue-site");
  const missingKitDir = path.join(tempRoot, "does-not-exist-kit");

  try {
    await assert.rejects(
      () => syncSiteShared("", { protocolSource: PROTOCOL_DIR, venueKitSource: null }),
      /non-empty string/i
    );
    await assert.rejects(
      () => checkSiteShared("   ", { protocolSource: PROTOCOL_DIR, venueKitSource: null }),
      /non-empty string/i
    );

    await syncSiteShared(fakeSiteDir, {
      protocolSource: PROTOCOL_DIR,
      venueKitSource: null,
    });

    await assert.rejects(
      () =>
        syncSiteShared(fakeSiteDir, {
          protocolSource: PROTOCOL_DIR,
          venueKitSource: missingKitDir,
        }),
      /Venue kit source directory not found/i
    );

    const badCheck = await checkSiteShared(fakeSiteDir, {
      protocolSource: PROTOCOL_DIR,
      venueKitSource: missingKitDir,
    });
    assert.equal(badCheck.ok, false);
    assert.ok(
      badCheck.mismatches.some(
        (m) => m.startsWith("kit: Missing source directory:") && m.includes(missingKitDir)
      )
    );
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("syncSiteShared copies venue-kit folder when present and checkSiteShared catches kit tamper", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "blanc-kit-"));
  const fakeKitDir = path.join(tempRoot, "fake-venue-kit");
  const fakeSiteDir = path.join(tempRoot, "venue-site");

  try {
    await mkdir(fakeKitDir, { recursive: true });
    await writeFile(path.join(fakeKitDir, "venue-app.js"), "export const v = 1;\n", "utf8");
    await writeFile(path.join(fakeKitDir, "venue.css"), "body { color: #111; }\n", "utf8");

    const synced = await syncSiteShared(fakeSiteDir, {
      protocolSource: PROTOCOL_DIR,
      venueKitSource: fakeKitDir,
    });
    assert.ok(synced.protocolFiles >= 3);
    assert.equal(synced.venueKitFiles, 2);

    const okRes = await checkSiteShared(fakeSiteDir, {
      protocolSource: PROTOCOL_DIR,
      venueKitSource: fakeKitDir,
    });
    assert.equal(okRes.ok, true);
    assert.deepEqual(okRes.mismatches, []);

    const targetKitFile = path.join(fakeSiteDir, "kit", "venue-app.js");
    const raw = await readFile(targetKitFile);
    raw[0] ^= 0xff;
    await writeFile(targetKitFile, raw);

    const badRes = await checkSiteShared(fakeSiteDir, {
      protocolSource: PROTOCOL_DIR,
      venueKitSource: fakeKitDir,
    });
    assert.equal(badRes.ok, false);
    assert.ok(badRes.mismatches.some((m) => m.startsWith("kit:") && m.includes("venue-app.js")));
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("CLI scripts reject unknown flags with exit code 1", async () => {
  await assert.rejects(
    () => execFileAsync(process.execPath, [SYNC_SHARED_SCRIPT, "--badflag"]),
    (err) => err.code === 1 && /Unknown|Usage/i.test(err.stderr)
  );
  await assert.rejects(
    () => execFileAsync(process.execPath, [BUILD_ALL_SCRIPT, "--badflag"]),
    (err) => err.code === 1 && /Unknown|Usage/i.test(err.stderr)
  );
});
