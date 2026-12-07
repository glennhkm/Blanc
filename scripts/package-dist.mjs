// Packages the four sites into dist/ for one origin profile (config/origins.json) without
// touching the source tree. Source keeps the local origins so `npm run dev` always works.
//
//   node scripts/package-dist.mjs --profile production [--out dist]
//
// Steps: copy each site; in text files outside runtime/, replace every local origin with the
// profile origin (exact matches, longest first); rebuild each network with the official
// build_network.mjs and --check it; then assert the post-conditions below. Never throws past
// main(): a failed post-condition stops with a clear message and exit code 1.

import { execFile } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PATHS } from "./paths.mjs";
import { checkRuntimeParity, isSameOrSubpath, listFilesRecursive } from "./sync-runtime.mjs";

const execFileAsync = promisify(execFile);
const CONFIG_FILE = path.join(PATHS.root, "config/origins.json");
const TEXT_FILE_RE = /\.(js|mjs|json|hocon|html|css|md|txt)$|(^|\/)_headers$/;
const PROTECTED_TOP_DIRS = new Set(["sites", "shared", "vendor", "scripts", "tests", "config", "docs"]);

/** A loopback URL in shipped text. The official runtime/ is exempt (checked by parity instead). */
export const LOCAL_URL_RE = /https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?![\w.-])/;

export async function loadOriginsConfig(file = CONFIG_FILE) {
  return JSON.parse(await readFile(file, "utf8"));
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Throws when a deployable profile is incomplete, not HTTPS, not a bare origin, or reuses an origin. */
export function validateProfile(name, profile, siteKeys = ["blanc", "alderfield", "larkspur", "windbell"]) {
  if (!profile || typeof profile !== "object") throw new Error(`Unknown profile "${name}".`);
  const seen = new Set();
  for (const key of siteKeys) {
    const value = profile[key];
    if (typeof value !== "string" || !value) throw new Error(`Profile "${name}" is missing an origin for "${key}".`);
    let url;
    try {
      url = new URL(value);
    } catch {
      throw new Error(`Profile "${name}": "${value}" is not a valid origin.`);
    }
    if (url.origin !== value) throw new Error(`Profile "${name}": "${value}" must be a bare origin (no path or trailing slash).`);
    if (url.protocol !== "https:") throw new Error(`Profile "${name}": "${value}" must use https.`);
    if (seen.has(value)) throw new Error(`Profile "${name}": duplicate origin "${value}".`);
    seen.add(value);
  }
}

function assertSafeOut(out) {
  const target = path.resolve(out);
  if (isSameOrSubpath(target, PATHS.root)) throw new Error(`Refusing to write dist over the repo itself: ${target}`);
  if (isSameOrSubpath(PATHS.root, target)) {
    const top = path.relative(PATHS.root, target).split(path.sep)[0];
    if (PROTECTED_TOP_DIRS.has(top)) throw new Error(`Refusing to write dist inside ${top}/: ${target}`);
  }
  return target;
}

/** Ordered [regex, replacement] pairs: longest local origin first, never matching a longer port. */
function replacementsFor(localProfile, profile) {
  return Object.keys(localProfile)
    .sort((a, b) => localProfile[b].length - localProfile[a].length)
    .map((key) => [new RegExp(`${escapeRegExp(localProfile[key])}(?![0-9])`, "g"), profile[key]]);
}

async function rewriteSite(distSite, replacements) {
  const { files } = await listFilesRecursive(distSite);
  let changed = 0;
  for (const rel of files) {
    if (!TEXT_FILE_RE.test(rel) || rel.split("/")[0] === "runtime") continue;
    const file = path.join(distSite, rel);
    const before = await readFile(file, "utf8");
    let after = before;
    for (const [re, value] of replacements) after = after.replace(re, value);
    if (after !== before) {
      await writeFile(file, after);
      changed += 1;
    }
  }
  return changed;
}

async function buildNetwork(distSite, hocon, check) {
  const args = [PATHS.buildNetwork, path.join(distSite, hocon), "--manifest", path.join(distSite, "agent-manifest.json")];
  if (check) args.push("--check");
  try {
    await execFileAsync(process.execPath, args);
  } catch (err) {
    throw new Error(`build_network.mjs ${check ? "--check " : ""}failed for ${path.basename(distSite)}:\n${err.stdout || ""}${err.stderr || err.message}`);
  }
}

async function postConditions({ out, config, profile }) {
  const problems = [];
  const localOrigins = Object.values(config.profiles.local);
  for (const site of Object.values(config.sites)) {
    const distSite = path.join(out, path.basename(site.dir));
    const parity = await checkRuntimeParity(path.join(PATHS.root, site.dir, "runtime"), path.join(distSite, "runtime"));
    if (!parity.ok) problems.push(`${site.dir}: runtime differs from source`);
    const { files } = await listFilesRecursive(distSite);
    for (const rel of files) {
      if (!TEXT_FILE_RE.test(rel) || rel.split("/")[0] === "runtime") continue;
      const text = await readFile(path.join(distSite, rel), "utf8");
      const leftover = localOrigins.find((o) => text.includes(o));
      if (leftover) problems.push(`${path.basename(site.dir)}/${rel}: still contains ${leftover}`);
      else if (LOCAL_URL_RE.test(text)) problems.push(`${path.basename(site.dir)}/${rel}: contains a loopback URL`);
    }
    if (site.dir !== config.sites.blanc.dir) {
      const venueConfig = await readFile(path.join(distSite, "venue-config.js"), "utf8");
      if (!venueConfig.includes(`"${profile.blanc}"`)) problems.push(`${site.dir}: allowedClaimOrigins lacks ${profile.blanc}`);
    }
  }
  return problems;
}

/**
 * @param {{ config: object, profileName: string, out: string }} options
 * @returns {Promise<{ profile: string, out: string, sites: Array<{ site: string, origin: string, rewritten: number }> }>}
 */
export async function packageDist({ config, profileName, out }) {
  if (profileName === "local") throw new Error('The "local" profile is the source tree itself; use npm run dev.');
  const profile = config?.profiles?.[profileName];
  if (!profile) throw new Error(`Unknown profile "${profileName}".`);
  validateProfile(profileName, profile, Object.keys(config.sites));
  const target = assertSafeOut(out);

  const replacements = replacementsFor(config.profiles.local, profile);
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });

  const sites = [];
  for (const [key, site] of Object.entries(config.sites)) {
    const distSite = path.join(target, path.basename(site.dir));
    await cp(path.join(PATHS.root, site.dir), distSite, { recursive: true });
    const rewritten = await rewriteSite(distSite, replacements);
    await buildNetwork(distSite, site.hocon, false);
    await buildNetwork(distSite, site.hocon, true);
    sites.push({ site: key, origin: profile[key], rewritten });
  }

  const problems = await postConditions({ out: target, config, profile });
  if (problems.length) throw new Error(`dist post-conditions failed:\n${problems.join("\n")}`);
  // deploy.mjs refuses to upload a dist built for another profile or for stale origins.
  await writeFile(
    path.join(target, "PROFILE.json"),
    `${JSON.stringify({ profile: profileName, origins: profile }, null, 2)}\n`
  );
  return { profile: profileName, out: target, sites };
}

async function main(argv) {
  const flag = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const profileName = flag("--profile");
  const out = flag("--out") ?? path.join(PATHS.root, "dist");
  if (!profileName) {
    console.error("Usage: node scripts/package-dist.mjs --profile <name> [--out dist]");
    process.exitCode = 1;
    return;
  }
  try {
    const summary = await packageDist({ config: await loadOriginsConfig(), profileName, out });
    console.log(`Packaged profile "${summary.profile}" -> ${path.relative(process.cwd(), summary.out) || summary.out}`);
    console.table(summary.sites);
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2));
}
