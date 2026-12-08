// Runs the official build_network.mjs (see scripts/paths.mjs) across all existing Blanc sites.
// Supports --check to verify built files are valid and up to date without writing.

import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PATHS } from "./paths.mjs";

const execFileAsync = promisify(execFile);
const BLANC_ROOT = path.resolve(import.meta.dirname, "..");
const BUILD_SCRIPT = PATHS.buildNetwork;

export const NETWORK_TARGETS = [
  { name: "Alderfield Airport", dir: "sites/alderfield-airport", hocon: "alderfield_vault.hocon" },
  { name: "Larkspur Air", dir: "sites/larkspur-air", hocon: "larkspur_vault.hocon" },
  { name: "Windbell Grand Hotel", dir: "sites/windbell-grand", hocon: "windbell_vault.hocon" },
  { name: "Blanc", dir: "sites/blanc", hocon: "blanc_investigator.hocon" },
  // Blanc's route check for venues. A sub-path site: the official build allows one network per manifest.
  { name: "Blanc route check", dir: "sites/blanc/route", hocon: "blanc_route_check.hocon" },
];

async function dirExists(p) {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

async function fileExists(p) {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--check")) {
    console.error(`Unknown or unsupported arguments: ${args.join(" ")}`);
    console.error("Usage: node blanc/scripts/build-all.mjs [--check]");
    process.exitCode = 1;
    return;
  }
  if (!(await fileExists(BUILD_SCRIPT))) {
    console.error(`ERROR: Official build script not found at ${BUILD_SCRIPT}`);
    process.exitCode = 1;
    return;
  }

  const checkOnly = args[0] === "--check";
  let processed = 0;
  let hadError = false;

  for (const target of NETWORK_TARGETS) {
    const siteDir = path.join(BLANC_ROOT, target.dir);
    if (!(await dirExists(siteDir))) continue;

    processed += 1;
    const hoconPath = path.join(siteDir, target.hocon);
    const manifestPath = path.join(siteDir, "agent-manifest.json");
    const missing = [];
    if (!(await fileExists(hoconPath))) missing.push(target.hocon);
    if (!(await fileExists(manifestPath))) missing.push("agent-manifest.json");
    if (missing.length > 0) {
      hadError = true;
      console.error(
        `ERROR: ${target.name} is missing required network file(s): ${missing.join(", ")}`
      );
      continue;
    }

    const cliArgs = [BUILD_SCRIPT, hoconPath, "--manifest", manifestPath];
    if (checkOnly) cliArgs.push("--check");

    console.log(`\n=== ${checkOnly ? "Checking" : "Building"} ${target.name} ===`);
    try {
      const { stdout, stderr } = await execFileAsync(process.execPath, cliArgs, {
        cwd: BLANC_ROOT,
      });
      if (stdout) process.stdout.write(stdout);
      if (stderr) process.stderr.write(stderr);
    } catch (err) {
      hadError = true;
      if (err.stdout) process.stdout.write(err.stdout);
      if (err.stderr) process.stderr.write(err.stderr);
      if (!err.stderr && err.message) console.error(err.message);
      console.error(`ERROR: ${target.name} network ${checkOnly ? "check" : "build"} failed.`);
    }
  }

  if (processed === 0) {
    console.log("No site networks exist yet under blanc/sites/.");
  }
  if (hadError) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
