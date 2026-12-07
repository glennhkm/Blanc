// Deploys dist/<site> to its Cloudflare Pages project (one project = one origin).
//
//   node scripts/deploy.mjs [--profile production] [--out dist]          print the commands
//   node scripts/deploy.mjs [--profile production] [--out dist] --run    run them in order
//
// wrangler is run ad hoc through npx (--yes: no install prompt in CI) and is never added to package.json. Refuses a dist that
// was packaged for another profile or for origins that changed since (see PROFILE.json).

import { spawn } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PATHS } from "./paths.mjs";
import { loadOriginsConfig } from "./package-dist.mjs";

const PROJECT_NAME_RE = /^[a-z0-9][a-z0-9-]{0,57}$/;

async function isDir(p) {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

function sameOrigins(a, b) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) if (a?.[k] !== b?.[k]) return false;
  return true;
}

/**
 * @returns {Promise<Array<{ site: string, project: string, dir: string, args: string[] }>>}
 */
export async function buildDeployPlan({ config, profileName = "production", out = path.join(PATHS.root, "dist") }) {
  const profile = config?.profiles?.[profileName];
  if (!profile) throw new Error(`Unknown profile "${profileName}".`);
  const distRoot = path.resolve(out);

  let meta;
  try {
    meta = JSON.parse(await readFile(path.join(distRoot, "PROFILE.json"), "utf8"));
  } catch {
    throw new Error(`No PROFILE.json in ${distRoot}. Run npm run package:prod first.`);
  }
  if (meta.profile !== profileName) {
    throw new Error(`dist was built for profile "${meta.profile}", not "${profileName}".`);
  }
  if (!sameOrigins(meta.origins, profile)) {
    throw new Error("config/origins.json changed since dist was packaged; re-run npm run package:prod.");
  }

  const plan = [];
  for (const [site, entry] of Object.entries(config.sites)) {
    const project = entry.pagesProject;
    if (typeof project !== "string" || !PROJECT_NAME_RE.test(project)) {
      throw new Error(`Invalid Pages project name for "${site}": ${JSON.stringify(project)}`);
    }
    const dir = path.join(distRoot, path.basename(entry.dir));
    if (!(await isDir(dir))) throw new Error(`Missing ${dir}. Re-run npm run package:prod.`);
    plan.push({
      site,
      project,
      dir,
      args: ["--yes", "wrangler", "pages", "deploy", dir, "--project-name", project, "--branch", "main"],
    });
  }
  return plan;
}

function quote(arg) {
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, "'\\''")}'`;
}

export function formatCommand(step) {
  return ["npx", ...step.args].map(quote).join(" ");
}

function spawnExec(cmd, args) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: "inherit" });
    child.on("error", () => resolve(1));
    child.on("close", (code) => resolve(code ?? 1));
  });
}

/** Runs each step in order; stops at the first non-zero exit. */
export async function runDeploy(plan, { exec = spawnExec } = {}) {
  let deployed = 0;
  for (const step of plan) {
    console.log(`\n=== Deploying ${step.site} -> ${step.project} ===`);
    const code = await exec("npx", step.args);
    if (code !== 0) return { ok: false, deployed, failed: step.project };
    deployed += 1;
  }
  return { ok: true, deployed, failed: null };
}

async function main(argv) {
  const flag = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  try {
    const plan = await buildDeployPlan({
      config: await loadOriginsConfig(),
      profileName: flag("--profile") ?? "production",
      out: flag("--out") ?? path.join(PATHS.root, "dist"),
    });
    if (!argv.includes("--run")) {
      for (const step of plan) console.log(formatCommand(step));
      return;
    }
    const res = await runDeploy(plan);
    if (!res.ok) {
      console.error(`ERROR: deploy of ${res.failed} failed; stopped after ${res.deployed} of ${plan.length}.`);
      process.exitCode = 1;
    } else {
      console.log(`\nDeployed ${res.deployed} sites.`);
    }
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2));
}
