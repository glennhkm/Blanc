// Starts all existing Blanc sites on isolated loopback origins using the official serve_site.mjs.
// Blanc runs on localhost:8080 so its loopback API-key cookie never reaches 127.0.0.1 or [::1].

import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PATHS } from "./paths.mjs";

const BLANC_ROOT = path.resolve(import.meta.dirname, "..");
const SERVE_SCRIPT = PATHS.serveSite;
const FRONT = path.join(import.meta.dirname, "dev-front.mjs");

export const SITE_SERVERS = [
  // Each site's static files sit on a private port (1808x); dev-front.mjs owns the public origin and
  // adds that site's demo AI route, the same split production makes with _worker.js and _routes.json.
  { name: "Blanc (static)", dir: "sites/blanc", args: ["--port", "18080", "--open-as", "localhost"] },
  { name: "Blanc", dir: "sites/blanc", script: FRONT, args: ["--host", "127.0.0.1", "--port", "8080", "--upstream", "18080", "--site", path.join(BLANC_ROOT, "sites/blanc")] },
  { name: "Alderfield Airport (static)", dir: "sites/alderfield-airport", args: ["--port", "18081"] },
  { name: "Alderfield Airport", dir: "sites/alderfield-airport", script: FRONT, args: ["--host", "127.0.0.1", "--port", "8081", "--upstream", "18081", "--site", path.join(BLANC_ROOT, "sites/alderfield-airport"), "--vault", "alderfield"] },
  { name: "Larkspur Air (static)", dir: "sites/larkspur-air", args: ["--port", "18082"] },
  { name: "Larkspur Air", dir: "sites/larkspur-air", script: FRONT, args: ["--host", "::1", "--port", "8082", "--upstream", "18082", "--site", path.join(BLANC_ROOT, "sites/larkspur-air"), "--vault", "larkspur"] },
  { name: "Windbell Grand Hotel (static)", dir: "sites/windbell-grand", args: ["--port", "18083"] },
  { name: "Windbell Grand Hotel", dir: "sites/windbell-grand", script: FRONT, args: ["--host", "127.0.0.1", "--port", "8083", "--upstream", "18083", "--site", path.join(BLANC_ROOT, "sites/windbell-grand"), "--vault", "windbell"] },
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
  if (args.length > 0) {
    console.error(`Unknown or unsupported arguments: ${args.join(" ")}`);
    console.error("Usage: node blanc/scripts/dev-all.mjs");
    process.exitCode = 1;
    return;
  }

  if (!(await fileExists(SERVE_SCRIPT))) {
    console.error(`ERROR: Official server script not found at ${SERVE_SCRIPT}`);
    process.exitCode = 1;
    return;
  }

  const children = [];
  let activeChildren = 0;
  let spawnLoopDone = false;

  const onSigInt = () => shutdown("SIGINT");
  const onSigTerm = () => shutdown("SIGTERM");
  const unregisterSignals = () => {
    process.off("SIGINT", onSigInt);
    process.off("SIGTERM", onSigTerm);
  };

  let shuttingDown = false;
  const shutdown = (signal = "SIGTERM") => {
    if (shuttingDown) return;
    shuttingDown = true;
    unregisterSignals();
    for (const { child } of children) {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill(signal);
      }
    }
  };

  for (const site of SITE_SERVERS) {
    if (shuttingDown) break;
    const fullDir = path.join(BLANC_ROOT, site.dir);
    if (!(await dirExists(fullDir))) {
      console.log(`[skip] ${site.name} (${site.dir} not created yet)`);
      continue;
    }
    if (shuttingDown) break;
    const argv = site.script ? [site.script, ...site.args] : [SERVE_SCRIPT, fullDir, ...site.args];
    const child = spawn(process.execPath, argv, {
      stdio: "inherit",
    });
    activeChildren += 1;
    child.on("error", (err) => {
      console.error(`ERROR: Failed to start ${site.name}: ${err.message}`);
      process.exitCode = 1;
      shutdown("SIGTERM");
    });
    child.on("exit", (code, signal) => {
      activeChildren -= 1;
      if (!shuttingDown && (code !== 0 || signal !== null)) {
        console.error(
          `ERROR: ${site.name} server exited unexpectedly (${signal ? `signal ${signal}` : `code ${code}`}).`
        );
        process.exitCode = 1;
        shutdown("SIGTERM");
      } else if (spawnLoopDone && activeChildren === 0) {
        unregisterSignals();
      }
    });
    children.push({ site, child });
  }

  spawnLoopDone = true;

  if (children.length === 0) {
    console.log("No site directories exist yet under blanc/sites/. Build Stage 2 & Stage 3 first.");
    return;
  }

  if (!shuttingDown && activeChildren > 0) {
    process.on("SIGINT", onSigInt);
    process.on("SIGTERM", onSigTerm);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
