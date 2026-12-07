// Copies blanc/shared/protocol/ -> <site>/protocol/ (all sites)
// and blanc/shared/venue-kit/ -> <site>/kit/ (venue sites only),
// with --check byte-for-byte SHA-256 parity verification.

import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { syncRuntime, checkRuntimeParity } from "./sync-runtime.mjs";

const BLANC_ROOT = path.resolve(import.meta.dirname, "..");
const DEFAULT_PROTOCOL_SOURCE = path.join(BLANC_ROOT, "shared", "protocol");
const DEFAULT_VENUE_KIT_SOURCE = path.join(BLANC_ROOT, "shared", "venue-kit");

export const SITE_TARGETS = [
  { dir: "sites/alderfield-airport", includeVenueKit: true },
  { dir: "sites/larkspur-air", includeVenueKit: true },
  { dir: "sites/windbell-grand", includeVenueKit: true },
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
  return { protocolFiles, venueKitFiles };
}

export async function checkSiteShared(
  siteDir,
  {
    protocolSource = DEFAULT_PROTOCOL_SOURCE,
    venueKitSource = DEFAULT_VENUE_KIT_SOURCE,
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
        `Synced ${counts.protocolFiles} protocol + ${counts.venueKitFiles} kit files -> ${target.dir}`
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
