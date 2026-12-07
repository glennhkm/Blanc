import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildDeployPlan, runDeploy, formatCommand } from "../../scripts/deploy.mjs";
import { loadOriginsConfig } from "../../scripts/package-dist.mjs";
import { PATHS } from "../../scripts/paths.mjs";

async function fakeDist(config, profileName, { skip = [] } = {}) {
  const out = await mkdtemp(path.join(os.tmpdir(), "blanc-deploy-"));
  for (const site of Object.values(config.sites)) {
    const dir = path.basename(site.dir);
    if (skip.includes(dir)) continue;
    await mkdir(path.join(out, dir), { recursive: true });
    await writeFile(path.join(out, dir, "index.html"), "<!doctype html>\n");
  }
  await writeFile(
    path.join(out, "PROFILE.json"),
    JSON.stringify({ profile: profileName, origins: config.profiles[profileName] })
  );
  return out;
}

test("plans one wrangler pages deploy per site, in config order, on branch main", async () => {
  const config = await loadOriginsConfig();
  const out = await fakeDist(config, "production");
  try {
    const plan = await buildDeployPlan({ config, profileName: "production", out });
    assert.equal(plan.length, 4);
    assert.deepEqual(
      plan.map((p) => p.project),
      ["blanc-travel", "alderfield-airport", "larkspur-air", "windbell-grand"]
    );
    assert.deepEqual(plan[0].args, [
      "--yes", "wrangler", "pages", "deploy", path.join(out, "blanc"),
      "--project-name", "blanc-travel", "--branch", "main",
    ]);
    assert.match(formatCommand(plan[0]), /^npx --yes wrangler pages deploy .+ --project-name blanc-travel --branch main$/);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test("refuses a dist built for another profile, a missing PROFILE.json, or a missing site", async () => {
  const config = await loadOriginsConfig();
  const other = { ...config, profiles: { ...config.profiles, staging: { ...config.profiles.production } } };
  const wrong = await fakeDist(other, "staging");
  const partial = await fakeDist(config, "production", { skip: ["larkspur-air"] });
  const bare = await mkdtemp(path.join(os.tmpdir(), "blanc-deploy-"));
  try {
    await assert.rejects(() => buildDeployPlan({ config, profileName: "production", out: wrong }), /built for profile "staging"/);
    await assert.rejects(() => buildDeployPlan({ config, profileName: "production", out: partial }), /larkspur-air/);
    await assert.rejects(() => buildDeployPlan({ config, profileName: "production", out: bare }), /PROFILE\.json/);
  } finally {
    for (const d of [wrong, partial, bare]) await rm(d, { recursive: true, force: true });
  }
});

test("refuses a dist whose recorded origins no longer match config/origins.json", async () => {
  const config = await loadOriginsConfig();
  const out = await fakeDist(config, "production");
  try {
    const changed = {
      ...config,
      profiles: { ...config.profiles, production: { ...config.profiles.production, larkspur: "https://larkspur-air-2.pages.dev" } },
    };
    await assert.rejects(() => buildDeployPlan({ config: changed, profileName: "production", out }), /re-run npm run package:prod/i);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test("refuses unsafe Pages project names", async () => {
  const config = await loadOriginsConfig();
  const out = await fakeDist(config, "production");
  try {
    const bad = { ...config, sites: { ...config.sites, blanc: { ...config.sites.blanc, pagesProject: "x; rm -rf /" } } };
    await assert.rejects(() => buildDeployPlan({ config: bad, profileName: "production", out }), /project name/i);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test("--run executes sequentially and stops at the first failure", async () => {
  const config = await loadOriginsConfig();
  const out = await fakeDist(config, "production");
  try {
    const plan = await buildDeployPlan({ config, profileName: "production", out });
    const calls = [];
    const exec = async (cmd, args) => {
      calls.push(args[args.indexOf("--project-name") + 1]);
      return args[args.indexOf("--project-name") + 1] === "alderfield-airport" ? 1 : 0;
    };
    const res = await runDeploy(plan, { exec });
    assert.equal(res.ok, false);
    assert.equal(res.failed, "alderfield-airport");
    assert.deepEqual(calls, ["blanc-travel", "alderfield-airport"]);

    const ok = await runDeploy(plan, { exec: async () => 0 });
    assert.deepEqual(ok, { ok: true, deployed: 4, failed: null });
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test("wrangler is never a package.json dependency", async () => {
  const pkg = JSON.parse(await readFile(path.join(PATHS.root, "package.json"), "utf8"));
  for (const key of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    assert.equal(pkg[key], undefined, key);
  }
});
