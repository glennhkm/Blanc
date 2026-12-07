// Vendors the unmodified upstream agentify-website skill into vendor/agentify-website/ so this
// repo builds, serves and tests with no parent checkout. Records the upstream commit and the
// SHA-256 of every vendored file in UPSTREAM.json; --check re-hashes and fails on any drift.
//
//   node scripts/vendor-upstream.mjs --from <agentic-web checkout>
//   node scripts/vendor-upstream.mjs --check
//
// Vendored set (nothing more): runtime/** (copied into every site), the three scripts Blanc
// runs, and the two templates build_network.mjs reads (scripts import ../runtime and ../templates).

import { execFile } from "node:child_process";
import { copyFile, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PATHS } from "./paths.mjs";
import { hashFile, isSameOrSubpath, listFilesRecursive, syncRuntime } from "./sync-runtime.mjs";

const execFileAsync = promisify(execFile);
const SKILL_REL = "skills/agentify-website";
const UPSTREAM_REPO = "cognizant-ai-labs/agentic-web";
const DEFAULT_DEST = path.join(PATHS.root, "vendor/agentify-website");
const META_FILES = new Set(["UPSTREAM.json", "NOTICE"]);

/** Single files copied from the skill folder, in addition to runtime/**. */
export const VENDORED_FILES = Object.freeze([
  "scripts/build_network.mjs",
  "scripts/serve_site.mjs",
  "scripts/check_partner.mjs",
  "templates/network.hocon",
  "templates/bridge/action-bridge.html",
]);

async function isDir(p) {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

async function gitCommit(dir) {
  try {
    const { stdout } = await execFileAsync("git", ["-C", dir, "rev-parse", "HEAD"]);
    const sha = stdout.trim();
    return /^[0-9a-f]{40}$/.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

function noticeText(commit) {
  return [
    `Contains unmodified files from ${UPSTREAM_REPO} (Apache-2.0), commit ${commit ?? "unknown"}.`,
    `Source folder: ${SKILL_REL}/ (runtime/**, three scripts, two templates) plus the upstream LICENSE.`,
    "These files are not modified. Re-vendor with: node scripts/vendor-upstream.mjs --from <checkout>",
    "",
  ].join("\n");
}

async function hashTree(dest) {
  const { files, unexpected } = await listFilesRecursive(dest);
  const hashes = {};
  for (const rel of files.filter((f) => !META_FILES.has(f)).sort()) {
    hashes[rel] = await hashFile(path.join(dest, rel));
  }
  return { hashes, unexpected };
}

/**
 * @param {{ from: string, dest?: string, now?: () => string }} options
 * @returns {Promise<{ commit: string|null, fileCount: number, dest: string }>}
 */
export async function vendorUpstream({ from, dest = DEFAULT_DEST, now = () => new Date().toISOString() } = {}) {
  if (typeof from !== "string" || !from.trim()) throw new Error("--from <agentic-web checkout> is required");
  const source = path.resolve(from);
  if (isSameOrSubpath(PATHS.root, source)) {
    throw new Error(`Refusing --from inside blanc/ (${source}); point it at the agentic-web checkout.`);
  }
  const skill = path.join(source, SKILL_REL);
  if (!(await isDir(path.join(skill, "runtime")))) {
    throw new Error(`No ${SKILL_REL}/runtime under ${source}; is this an agentic-web checkout?`);
  }
  const target = path.resolve(dest);
  // The checkout normally contains blanc/ (and so dest); only the skill folder must not overlap.
  if (isSameOrSubpath(target, skill) || isSameOrSubpath(skill, target)) {
    throw new Error(`Refusing overlapping paths: ${skill} <-> ${target}`);
  }

  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  await syncRuntime(path.join(skill, "runtime"), path.join(target, "runtime"));
  for (const rel of VENDORED_FILES) {
    await mkdir(path.dirname(path.join(target, rel)), { recursive: true });
    await copyFile(path.join(skill, rel), path.join(target, rel));
  }
  await copyFile(path.join(source, "LICENSE"), path.join(target, "LICENSE"));

  const commit = await gitCommit(source);
  const { hashes, unexpected } = await hashTree(target);
  if (unexpected.length) throw new Error(`Upstream contains unexpected entries:\n${unexpected.join("\n")}`);
  const meta = { repository: UPSTREAM_REPO, path: SKILL_REL, commit, vendoredAt: now(), files: hashes };
  await writeFile(path.join(target, "UPSTREAM.json"), `${JSON.stringify(meta, null, 2)}\n`);
  await writeFile(path.join(target, "NOTICE"), noticeText(commit));
  return { commit, fileCount: Object.keys(hashes).length, dest: target };
}

/** Re-hashes the vendored tree against UPSTREAM.json. Never throws. */
export async function checkVendor(dest = DEFAULT_DEST) {
  const target = path.resolve(dest);
  let meta;
  try {
    meta = JSON.parse(await readFile(path.join(target, "UPSTREAM.json"), "utf8"));
  } catch {
    return { ok: false, problems: [`Missing or unreadable UPSTREAM.json in ${target}`] };
  }
  const expected = meta && typeof meta.files === "object" && meta.files ? meta.files : {};
  let actual;
  try {
    actual = await hashTree(target);
  } catch (err) {
    return { ok: false, problems: [`Cannot read ${target}: ${err.message}`] };
  }
  const problems = [...actual.unexpected];
  for (const [rel, hash] of Object.entries(expected)) {
    if (!(rel in actual.hashes)) problems.push(`Missing: ${rel}`);
    else if (actual.hashes[rel] !== hash) problems.push(`Changed: ${rel}`);
  }
  for (const rel of Object.keys(actual.hashes)) {
    if (!(rel in expected)) problems.push(`Unexpected file: ${rel}`);
  }
  return { ok: problems.length === 0, problems };
}

async function main(argv) {
  if (argv.includes("--check")) {
    const res = await checkVendor();
    if (res.ok) {
      console.log("Vendored upstream matches UPSTREAM.json.");
    } else {
      console.error(`Vendored upstream drifted:\n${res.problems.join("\n")}`);
      process.exitCode = 1;
    }
    return;
  }
  const i = argv.indexOf("--from");
  const from = i >= 0 ? argv[i + 1] : undefined;
  try {
    const res = await vendorUpstream({ from });
    console.log(`Vendored ${res.fileCount} files from commit ${res.commit ?? "unknown"} -> ${path.relative(PATHS.root, res.dest)}`);
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2));
}
