import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { syncRuntime, checkRuntimeParity } from "../../scripts/sync-runtime.mjs";
import { PATHS } from "../../scripts/paths.mjs";

const execFileAsync = promisify(execFile);

const OFFICIAL_RUNTIME = PATHS.runtime;
const SCRIPT_PATH = path.resolve(import.meta.dirname, "../../scripts/sync-runtime.mjs");

test("syncRuntime copies official runtime unchanged and checkRuntimeParity detects same-length 1-byte flip", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "blanc-rt-"));
  const targetDir = path.join(tempRoot, "runtime");

  try {
    const copiedCount = await syncRuntime(OFFICIAL_RUNTIME, targetDir);
    assert.ok(copiedCount > 10, "expected runtime files to be copied");

    const okResult = await checkRuntimeParity(OFFICIAL_RUNTIME, targetDir);
    assert.equal(okResult.ok, true);
    assert.deepEqual(okResult.mismatches, []);

    // Flip 1 byte in-place (preserving exact byte length) to prove SHA-256 content verification
    const enginePath = path.join(targetDir, "engine.js");
    const original = await readFile(enginePath);
    const tampered = Buffer.from(original);
    tampered[0] ^= 0xff;
    assert.equal(tampered.length, original.length);
    await writeFile(enginePath, tampered);

    const badResult = await checkRuntimeParity(OFFICIAL_RUNTIME, targetDir);
    assert.equal(badResult.ok, false);
    assert.ok(badResult.mismatches.includes("Modified file: engine.js"));
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("checkRuntimeParity reports missing runtime folder when targetDir does not exist", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "blanc-rt-missing-"));
  const missingDir = path.join(tempRoot, "does-not-exist");

  try {
    const res = await checkRuntimeParity(OFFICIAL_RUNTIME, missingDir);
    assert.equal(res.ok, false);
    assert.ok(res.mismatches.some((m) => m.includes("Missing runtime folder")));
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("checkRuntimeParity detects deleted and extra files and re-running syncRuntime restores clean parity", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "blanc-rt-diff-"));
  const targetDir = path.join(tempRoot, "runtime");

  try {
    await syncRuntime(OFFICIAL_RUNTIME, targetDir);

    await unlink(path.join(targetDir, "engine.js"));
    await writeFile(path.join(targetDir, "stale-extra.js"), "// extra\n", "utf8");

    const badResult = await checkRuntimeParity(OFFICIAL_RUNTIME, targetDir);
    assert.equal(badResult.ok, false);
    assert.ok(badResult.mismatches.includes("Missing file: engine.js"));
    assert.ok(badResult.mismatches.includes("Extra file: stale-extra.js"));

    // Re-running syncRuntime removes stale extra files and restores deleted files
    await syncRuntime(OFFICIAL_RUNTIME, targetDir);
    const restored = await checkRuntimeParity(OFFICIAL_RUNTIME, targetDir);
    assert.equal(restored.ok, true);
    assert.deepEqual(restored.mismatches, []);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("checkRuntimeParity fails closed when a symlink is injected into targetDir", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "blanc-rt-symlink-"));
  const targetDir = path.join(tempRoot, "runtime");

  try {
    await syncRuntime(OFFICIAL_RUNTIME, targetDir);
    await symlink(
      path.join(targetDir, "engine.js"),
      path.join(targetDir, "injected-link.js")
    );

    const res = await checkRuntimeParity(OFFICIAL_RUNTIME, targetDir);
    assert.equal(res.ok, false);
    assert.ok(res.mismatches.some((m) => m.includes("Unexpected symlink: injected-link.js")));
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("syncRuntime path-safety guards reject bad/missing source and overlapping paths without deleting targetDir", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "blanc-rt-guards-"));
  const existingTarget = path.join(tempRoot, "existing-target");
  const sentinelFile = path.join(existingTarget, "keep.txt");
  const fakeSourceFile = path.join(tempRoot, "not-a-dir.txt");

  try {
    await syncRuntime(OFFICIAL_RUNTIME, existingTarget);
    await writeFile(sentinelFile, "do-not-delete", "utf8");
    await writeFile(fakeSourceFile, "file-not-dir", "utf8");

    // Missing sourceDir must throw and leave existingTarget intact
    await assert.rejects(
      () => syncRuntime(path.join(tempRoot, "missing-source"), existingTarget),
      /source/i
    );
    assert.equal(await readFile(sentinelFile, "utf8"), "do-not-delete");

    // Non-directory sourceDir must throw and leave existingTarget intact
    await assert.rejects(() => syncRuntime(fakeSourceFile, existingTarget), /directory/i);
    assert.equal(await readFile(sentinelFile, "utf8"), "do-not-delete");

    // Equal source and target paths must throw
    await assert.rejects(() => syncRuntime(existingTarget, existingTarget), /overlap|equal|same/i);
    assert.equal(await readFile(sentinelFile, "utf8"), "do-not-delete");

    // Target inside source must throw
    await assert.rejects(
      () => syncRuntime(existingTarget, path.join(existingTarget, "nested")),
      /overlap|contain/i
    );
    assert.equal(await readFile(sentinelFile, "utf8"), "do-not-delete");

    // Source inside target must throw
    await assert.rejects(
      () => syncRuntime(existingTarget, tempRoot),
      /overlap|contain/i
    );
    assert.equal(await readFile(sentinelFile, "utf8"), "do-not-delete");

    // Filesystem root as target must throw
    await assert.rejects(
      () => syncRuntime(OFFICIAL_RUNTIME, path.parse(tempRoot).root),
      /root/i
    );

    // Empty arguments must throw
    await assert.rejects(() => syncRuntime("", existingTarget), /non-empty/i);
    await assert.rejects(() => syncRuntime(OFFICIAL_RUNTIME, "   "), /non-empty/i);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("CLI rejects unknown flags with non-zero exit code", async () => {
  await assert.rejects(
    () => execFileAsync(process.execPath, [SCRIPT_PATH, "--chek"]),
    (err) => err.code === 1 && /Unknown|Usage/i.test(err.stderr)
  );
});
