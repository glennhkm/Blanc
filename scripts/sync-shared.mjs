// Copies blanc/shared/protocol/ -> <site>/protocol/ (all sites)
// and blanc/shared/venue-kit/ -> <site>/kit/ (venue sites only),
// and blanc/shared/server/ -> <site>/server/demo-llm.mjs, <site>/_worker.js, <site>/_routes.json
// for Blanc. Venue sites get only blanc/shared/server/venue-routes.json -> <site>/_routes.json:
// their server (_worker.js/ with the private seed) is built into dist/ by scripts/package-dist.mjs,
// never kept in the served source tree. With --check byte-for-byte parity verification.

import { copyFile, mkdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { syncRuntime, checkRuntimeParity } from "./sync-runtime.mjs";

const BLANC_ROOT = path.resolve(import.meta.dirname, "..");
const DEFAULT_PROTOCOL_SOURCE = path.join(BLANC_ROOT, "shared", "protocol");
const DEFAULT_VENUE_KIT_SOURCE = path.join(BLANC_ROOT, "shared", "venue-kit");
const DEFAULT_SERVER_SOURCE = path.join(BLANC_ROOT, "shared", "server");

/** Source file in shared/server -> path inside a site. */
export const SERVER_FILES = Object.freeze([
  ["demo-llm.mjs", "server/demo-llm.mjs"],
  ["worker.js", "_worker.js"],
  ["routes.json", "_routes.json"],
]);

/** Venue sites: routes only. Their _worker.js/ is built into dist/ (scripts/package-dist.mjs). */
export const VENUE_SERVER_FILES = Object.freeze([["venue-routes.json", "_routes.json"]]);
/** Paths a venue site must not have in its served source tree. */
const VENUE_FORBIDDEN = Object.freeze(["_worker.js", "server"]);

function isVenueSet(files) {
  return files === VENUE_SERVER_FILES;
}

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function syncServerFiles(serverSource, siteDir, files = SERVER_FILES) {
  if (isVenueSet(files)) {
    for (const rel of VENUE_FORBIDDEN) await rm(path.join(siteDir, rel), { recursive: true, force: true });
  } else {
    await mkdir(path.join(siteDir, "server"), { recursive: true });
  }
  for (const [from, to] of files) {
    await copyFile(path.join(serverSource, from), path.join(siteDir, to));
  }
  return files.length;
}

async function checkServerFiles(serverSource, siteDir, files = SERVER_FILES) {
  const mismatches = [];
  if (isVenueSet(files)) {
    for (const rel of VENUE_FORBIDDEN) {
      if (await exists(path.join(siteDir, rel))) mismatches.push(`server: ${rel} must not exist in a venue site (built into dist/)`);
    }
  }
  for (const [from, to] of files) {
    let expected;
    try {
      expected = await readFile(path.join(serverSource, from));
    } catch {
      mismatches.push(`server: Missing source file: ${from}`);
      continue;
    }
    let actual;
    try {
      actual = await readFile(path.join(siteDir, to));
    } catch {
      mismatches.push(`server: Missing ${to}`);
      continue;
    }
    if (!actual.equals(expected)) mismatches.push(`server: ${to} differs from shared/server/${from}`);
  }
  return mismatches;
}

export const SITE_TARGETS = [
  { dir: "sites/alderfield-airport", includeVenueKit: true, serverFiles: VENUE_SERVER_FILES },
  { dir: "sites/larkspur-air", includeVenueKit: true, serverFiles: VENUE_SERVER_FILES },
  { dir: "sites/windbell-grand", includeVenueKit: true, serverFiles: VENUE_SERVER_FILES },
  { dir: "sites/blanc", includeVenueKit: false },
];

async function dirExists(p) {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

export async function syncSiteShared(
  siteDir,
  {
    protocolSource = DEFAULT_PROTOCOL_SOURCE,
    venueKitSource = DEFAULT_VENUE_KIT_SOURCE,
    serverSource = DEFAULT_SERVER_SOURCE,
    serverFiles = SERVER_FILES,
  } = {}
) {
  if (typeof siteDir !== "string" || siteDir.trim() === "") {
    throw new Error("siteDir must be a non-empty string.");
  }
  await mkdir(siteDir, { recursive: true });
  const protocolFiles = await syncRuntime(protocolSource, path.join(siteDir, "protocol"));
  let venueKitFiles = 0;
  if (venueKitSource) {
    if (!(await dirExists(venueKitSource))) {
      throw new Error(`Venue kit source directory not found: ${venueKitSource}`);
    }
    venueKitFiles = await syncRuntime(venueKitSource, path.join(siteDir, "kit"));
  }
  const serverCount = serverSource ? await syncServerFiles(serverSource, siteDir, serverFiles) : 0;
  return { protocolFiles, venueKitFiles, serverFiles: serverCount };
}

export async function checkSiteShared(
  siteDir,
  {
    protocolSource = DEFAULT_PROTOCOL_SOURCE,
    venueKitSource = DEFAULT_VENUE_KIT_SOURCE,
    serverSource = DEFAULT_SERVER_SOURCE,
    serverFiles = SERVER_FILES,
  } = {}
) {
  if (typeof siteDir !== "string" || siteDir.trim() === "") {
    throw new Error("siteDir must be a non-empty string.");
  }
  const mismatches = [];
  const proto = await checkRuntimeParity(protocolSource, path.join(siteDir, "protocol"));
  if (!proto.ok) {
    for (const m of proto.mismatches) mismatches.push(`protocol: ${m}`);
  }
  if (venueKitSource) {
    if (!(await dirExists(venueKitSource))) {
      mismatches.push(`kit: Missing source directory: ${venueKitSource}`);
    } else {
      const kit = await checkRuntimeParity(venueKitSource, path.join(siteDir, "kit"));
      if (!kit.ok) {
        for (const m of kit.mismatches) mismatches.push(`kit: ${m}`);
      }
    }
  }
  if (serverSource) mismatches.push(...(await checkServerFiles(serverSource, siteDir, serverFiles)));
  return { ok: mismatches.length === 0, mismatches };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--check")) {
    console.error(`Unknown or unsupported arguments: ${args.join(" ")}`);
    console.error("Usage: node blanc/scripts/sync-shared.mjs [--check]");
    process.exitCode = 1;
    return;
  }

  if (!(await dirExists(DEFAULT_PROTOCOL_SOURCE))) {
    console.error(`ERROR: Shared protocol directory not found: ${DEFAULT_PROTOCOL_SOURCE}`);
    process.exitCode = 1;
    return;
  }

  const checkOnly = args[0] === "--check";
  let hadError = false;
  let processed = 0;

  for (const target of SITE_TARGETS) {
    const fullDir = path.join(BLANC_ROOT, target.dir);
    if (!(await dirExists(fullDir))) continue;
    processed += 1;
    const opts = {
      protocolSource: DEFAULT_PROTOCOL_SOURCE,
      venueKitSource: target.includeVenueKit ? DEFAULT_VENUE_KIT_SOURCE : null,
      ...(target.serverFiles ? { serverFiles: target.serverFiles } : {}),
    };
    if (checkOnly) {
      const res = await checkSiteShared(fullDir, opts);
      if (res.ok) {
        console.log(`OK: ${target.dir} shared modules match source.`);
      } else {
        hadError = true;
        console.error(`ERROR: ${target.dir} shared parity failed:`);
        for (const m of res.mismatches) console.error(`  - ${m}`);
      }
    } else {
      const counts = await syncSiteShared(fullDir, opts);
      console.log(
        `Synced ${counts.protocolFiles} protocol + ${counts.venueKitFiles} kit + ${counts.serverFiles} server files -> ${target.dir}`
      );
    }
  }

  if (processed === 0) {
    console.log("No site directories exist yet under blanc/sites/.");
  }
  if (hadError) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
