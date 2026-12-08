// Copies the upstream agentify-website runtime (see scripts/paths.mjs) unchanged into Blanc site folders
// and verifies byte-for-byte SHA-256 parity (--check).

import { createHash } from "node:crypto";
import { cp, lstat, readdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PATHS } from "./paths.mjs";

const BLANC_ROOT = path.resolve(import.meta.dirname, "..");
const OFFICIAL_RUNTIME = PATHS.runtime;
const DEFAULT_SITE_DIRS = [
  "sites/alderfield-airport",
  "sites/larkspur-air",
  "sites/windbell-grand",
  "sites/blanc",
  "sites/blanc/route",
];

export function isSameOrSubpath(parent, child) {
  const rel = path.relative(parent, child);
  return (
    rel === "" ||
    (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
  );
}

export async function listFilesRecursive(root, prefix = "") {
  const entries = await readdir(root, { withFileTypes: true });
  const files = [];
  const unexpected = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(root, entry.name);
    if (entry.isSymbolicLink()) {
      unexpected.push(`Unexpected symlink: ${rel}`);
    } else if (entry.isDirectory()) {
      const sub = await listFilesRecursive(full, rel);
      files.push(...sub.files);
      unexpected.push(...sub.unexpected);
    } else if (entry.isFile()) {
      files.push(rel);
    } else {
      unexpected.push(`Unexpected non-regular entry: ${rel}`);
    }
  }
  return { files: files.sort(), unexpected: unexpected.sort() };
}

export async function hashFile(filePath) {
  const data = await readFile(filePath);
  return createHash("sha256").update(data).digest("hex");
}

export async function syncRuntime(sourceDir, targetDir) {
  if (typeof sourceDir !== "string" || sourceDir.trim() === "") {
    throw new Error("sourceDir must be a non-empty string");
  }
  if (typeof targetDir !== "string" || targetDir.trim() === "") {
    throw new Error("targetDir must be a non-empty string");
  }

  const resolvedSource = path.resolve(sourceDir);
  const resolvedTarget = path.resolve(targetDir);

  if (resolvedTarget === path.parse(resolvedTarget).root) {
    throw new Error(`Refusing to overwrite filesystem root: ${resolvedTarget}`);
  }
  if (resolvedSource === resolvedTarget) {
    throw new Error(`Refusing to sync overlapping equal paths: ${resolvedSource}`);
  }
  if (
    isSameOrSubpath(resolvedSource, resolvedTarget) ||
    isSameOrSubpath(resolvedTarget, resolvedSource)
  ) {
    throw new Error(
      `Refusing to sync overlapping paths (one contains the other): ${resolvedSource} <-> ${resolvedTarget}`
    );
  }

  let srcStat;
  try {
    srcStat = await stat(resolvedSource);
  } catch (err) {
    const detail = err?.code ? `${err.code}: ${err.message}` : String(err);
    throw new Error(`Invalid source directory (${resolvedSource}): ${detail}`);
  }
  if (!srcStat.isDirectory()) {
    throw new Error(`Source path is not a directory: ${resolvedSource}`);
  }

  await rm(resolvedTarget, { recursive: true, force: true });
  await cp(resolvedSource, resolvedTarget, { recursive: true });
  const { files } = await listFilesRecursive(resolvedTarget);
  return files.length;
}

export async function checkRuntimeParity(sourceDir, targetDir) {
  const mismatches = [];
  const { files: sourceFiles, unexpected: sourceUnexpected } =
    await listFilesRecursive(sourceDir);

  for (const entry of sourceUnexpected) {
    mismatches.push(`Source ${entry}`);
  }

  let targetStat;
  try {
    targetStat = await lstat(targetDir);
  } catch (err) {
    if (err?.code === "ENOENT") {
      return { ok: false, mismatches: [`Missing runtime folder: ${targetDir}`] };
    }
    const detail = err?.code ? `${err.code}: ${err.message}` : String(err);
    return {
      ok: false,
      mismatches: [`Unable to read runtime folder (${targetDir}): ${detail}`],
    };
  }
  if (targetStat.isSymbolicLink()) {
    return { ok: false, mismatches: [`Unexpected symlink runtime folder: ${targetDir}`] };
  }

  let targetListing;
  try {
    targetListing = await listFilesRecursive(targetDir);
  } catch (err) {
    if (err?.code === "ENOENT") {
      return { ok: false, mismatches: [`Missing runtime folder: ${targetDir}`] };
    }
    const detail = err?.code ? `${err.code}: ${err.message}` : String(err);
    return {
      ok: false,
      mismatches: [`Unable to read runtime folder (${targetDir}): ${detail}`],
    };
  }

  const { files: targetFiles, unexpected: targetUnexpected } = targetListing;
  mismatches.push(...targetUnexpected);

  const targetSet = new Set(targetFiles);
  const sourceSet = new Set(sourceFiles);

  for (const rel of sourceFiles) {
    if (!targetSet.has(rel)) {
      mismatches.push(`Missing file: ${rel}`);
      continue;
    }
    const [srcHash, dstHash] = await Promise.all([
      hashFile(path.join(sourceDir, rel)),
      hashFile(path.join(targetDir, rel)),
    ]);
    if (srcHash !== dstHash) {
      mismatches.push(`Modified file: ${rel}`);
    }
  }

  for (const rel of targetFiles) {
    if (!sourceSet.has(rel)) {
      mismatches.push(`Extra file: ${rel}`);
    }
  }

  return { ok: mismatches.length === 0, mismatches };
}

async function dirExists(p) {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--check")) {
    console.error(`Unknown or unsupported arguments: ${args.join(" ")}`);
    console.error("Usage: node blanc/scripts/sync-runtime.mjs [--check]");
    process.exitCode = 1;
    return;
  }

  const checkOnly = args[0] === "--check";

  if (!(await dirExists(OFFICIAL_RUNTIME))) {
    console.error(`ERROR: Official runtime directory not found: ${OFFICIAL_RUNTIME}`);
    process.exitCode = 1;
    return;
  }

  let hadError = false;
  let processed = 0;

  for (const relSite of DEFAULT_SITE_DIRS) {
    const siteDir = path.join(BLANC_ROOT, relSite);
    if (!(await dirExists(siteDir))) continue;
    processed += 1;
    const targetRuntime = path.join(siteDir, "runtime");
    if (checkOnly) {
      const res = await checkRuntimeParity(OFFICIAL_RUNTIME, targetRuntime);
      if (res.ok) {
        console.log(`OK: ${relSite}/runtime matches official runtime.`);
      } else {
        hadError = true;
        console.error(`ERROR: ${relSite}/runtime parity failed:`);
        for (const m of res.mismatches) console.error(`  - ${m}`);
      }
    } else {
      const count = await syncRuntime(OFFICIAL_RUNTIME, targetRuntime);
      console.log(`Synced ${count} runtime files -> ${relSite}/runtime`);
    }
  }

  if (processed === 0) {
    console.log("No site directories exist yet under blanc/sites/. Ready for Stage 2.");
  }
  if (hadError) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
