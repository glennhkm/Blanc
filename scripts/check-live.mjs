// Verifies the deployed sites for one origin profile (config/origins.json).
//
//   node scripts/check-live.mjs [--profile production]
//
// 1. Runs the vendored check_partner.mjs against each venue as seen from the Blanc origin,
//    and against Blanc itself. Any non-zero exit or "ERROR:" line fails; warnings are printed.
// 2. Checks the response headers a calling browser needs: CORS on the public agent files,
//    a strict CSP on runtime/sandbox-worker.js, and a bridge page that does not block framing.
// 3. Checks each venue's private server: public info answers, _worker.js/ (the seed) is never
//    served, staff media needs a session, and the staff console loads.
// Exits 1 on any failure.

import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PATHS } from "./paths.mjs";
import { loadOriginsConfig } from "./package-dist.mjs";

const BLANC_KEY = "blanc";

function networkName(site) {
  return path.basename(site.hocon).replace(/\.hocon$/, "");
}

function profileOf(config, profileName) {
  const profile = config?.profiles?.[profileName];
  if (!profile) throw new Error(`Unknown profile "${profileName}".`);
  return profile;
}

/** Venues first (each checked from the Blanc origin), then Blanc itself. */
export function buildLiveChecks({ config, profileName = "production" }) {
  const profile = profileOf(config, profileName);
  const entries = Object.entries(config.sites);
  const ordered = [...entries.filter(([k]) => k !== BLANC_KEY), ...entries.filter(([k]) => k === BLANC_KEY)];
  const checks = ordered.map(([site, entry]) => {
    const url = `${profile[site]}/${networkName(entry)}`;
    const args = [PATHS.checkPartner, url];
    if (site !== BLANC_KEY) args.push("--origin", profile[BLANC_KEY]);
    return { site, url, args };
  });
  // Sub-path sites (Blanc's route check) are checked as their caller sees them.
  for (const [site, entry] of ordered) {
    for (const sub of entry.subsites || []) {
      const url = `${profile[site]}/${sub.dir}/${networkName(sub)}`;
      checks.push({ site: `${site}/${sub.dir}`, url, args: [PATHS.checkPartner, url, "--origin", profile[sub.callerSite]] });
    }
  }
  return checks;
}

function execNode(args) {
  return new Promise((resolve) => {
    execFile(process.execPath, args, { timeout: 60_000 }, (err, stdout = "", stderr = "") => {
      resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout: `${stdout}${stderr}` });
    });
  });
}

export async function runPartnerChecks(checks, { exec = execNode } = {}) {
  const results = [];
  for (const check of checks) {
    const { code, stdout } = await exec(check.args, check);
    const lines = String(stdout || "").split("\n").map((l) => l.trim());
    const errors = lines.filter((l) => l.startsWith("ERROR:"));
    const warnings = lines.filter((l) => l.startsWith("WARNING:"));
    results.push({ site: check.site, url: check.url, ok: code === 0 && errors.length === 0, code, errors, warnings });
  }
  return { ok: results.every((r) => r.ok), results };
}

const CORS = (h) => (h.get("access-control-allow-origin") === "*" ? "" : "missing Access-Control-Allow-Origin: *");

function frameProblem(h, blancOrigin) {
  const xfo = (h.get("x-frame-options") || "").trim();
  if (xfo) return `sends X-Frame-Options: ${xfo}`;
  const csp = h.get("content-security-policy") || "";
  const directive = csp
    .split(";")
    .map((d) => d.trim())
    .find((d) => d.toLowerCase().startsWith("frame-ancestors"));
  if (!directive) return "";
  const sources = directive.split(/\s+/).slice(1);
  return sources.includes("*") || sources.includes(blancOrigin) ? "" : `frame-ancestors does not allow ${blancOrigin}`;
}

/** One rule per public file; `file` gets the site's network name. */
export const HEADER_RULES = Object.freeze([
  { file: () => "agent-manifest.json", check: (h) => CORS(h) },
  { file: (net) => `${net}.network.json`, check: (h) => CORS(h) },
  { file: () => "links.json", check: (h) => CORS(h) },
  { file: () => ".well-known/nsdeploy.json", check: (h) => CORS(h) },
  {
    file: () => "runtime/sandbox-worker.js",
    check: (h) =>
      /default-src 'none'/.test(h.get("content-security-policy") || "")
        ? ""
        : "missing strict Content-Security-Policy (default-src 'none')",
  },
  { file: () => "bridge/action-bridge.html", check: (h, ctx) => frameProblem(h, ctx.blancOrigin) },
]);

export async function checkHeaders({ config, profileName = "production", fetchImpl = globalThis.fetch }) {
  const profile = profileOf(config, profileName);
  const problems = [];
  let checked = 0;
  for (const [site, entry] of Object.entries(config.sites)) {
    const net = networkName(entry);
    for (const rule of HEADER_RULES) {
      const url = `${profile[site]}/${rule.file(net)}`;
      checked += 1;
      let res;
      try {
        res = await fetchImpl(url, { redirect: "follow", cache: "no-store", credentials: "omit" });
      } catch (err) {
        problems.push(`${url}: ${err?.message || "request failed"}`);
        continue;
      }
      if (!res.ok) {
        problems.push(`${url}: HTTP ${res.status}`);
        continue;
      }
      const problem = rule.check(res.headers, { blancOrigin: profile[BLANC_KEY] });
      if (problem) problems.push(`${url}: ${problem}`);
    }
  }
  return { ok: problems.length === 0, checked, problems };
}

/** [path, expectation, describe] per venue. */
export const VENUE_SERVER_RULES = Object.freeze([
  ["/api/public/info", async (res) => (res.status === 200 && (await res.json().catch(() => null))?.ok === true ? "" : `expected 200 with ok:true, got HTTP ${res.status}`)],
  // Pages answers an unknown path with the site's index.html (200), so judge by the body, not the status.
  ["/_worker.js/seed.mjs", async (res) => (res.status === 200 && /export const SEED\b/.test(await res.text().catch(() => "")) ? "is served: the private seed is public" : "")],
  ["/media/x", async (res) => (res.status === 401 ? "" : `expected 401 without a session, got HTTP ${res.status}`)],
  ["/staff/", async (res) => (res.status === 200 ? "" : `expected 200, got HTTP ${res.status}`)],
]);

export async function checkVenueServers({ config, profileName = "production", fetchImpl = globalThis.fetch }) {
  const profile = profileOf(config, profileName);
  const problems = [];
  let checked = 0;
  for (const site of Object.keys(config.sites)) {
    if (site === BLANC_KEY) continue;
    for (const [pathname, check] of VENUE_SERVER_RULES) {
      const url = `${profile[site]}${pathname}`;
      checked += 1;
      try {
        const res = await fetchImpl(url, { redirect: "manual", cache: "no-store", credentials: "omit" });
        const problem = await check(res);
        if (problem) problems.push(`${url}: ${problem}`);
      } catch (err) {
        problems.push(`${url}: ${err?.message || "request failed"}`);
      }
    }
  }
  return { ok: problems.length === 0, checked, problems };
}

async function main(argv) {
  const i = argv.indexOf("--profile");
  const profileName = i >= 0 ? argv[i + 1] : "production";
  try {
    const config = await loadOriginsConfig();
    const partner = await runPartnerChecks(buildLiveChecks({ config, profileName }));
    for (const r of partner.results) {
      console.log(`${r.ok ? "OK   " : "FAIL "} check_partner ${r.url}`);
      for (const line of [...r.errors, ...r.warnings]) console.log(`      ${line}`);
      if (!r.ok && r.errors.length === 0) console.log(`      exit code ${r.code}`);
    }
    const headers = await checkHeaders({ config, profileName });
    console.log(`${headers.ok ? "OK   " : "FAIL "} headers (${headers.checked} files)`);
    for (const p of headers.problems) console.log(`      ${p}`);
    const servers = await checkVenueServers({ config, profileName });
    console.log(`${servers.ok ? "OK   " : "FAIL "} venue servers (${servers.checked} requests)`);
    for (const p of servers.problems) console.log(`      ${p}`);
    if (!partner.ok || !headers.ok || !servers.ok) process.exitCode = 1;
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2));
}
