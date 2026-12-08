// Local stand-in for a site's Pages worker (shared/server/worker.js). One front owns one site's
// public origin (Blanc http://localhost:8080, or a venue on 127.0.0.1 / [::1]): /api/demo/v1/*
// goes to the same demo handler production runs, and every other request is passed through to
// the official serve_site.mjs on a private port. So each page sees one origin locally and in
// production, exactly like _worker.js + _routes.json.
//
//   node scripts/dev-front.mjs --host ::1 --port 8082 --upstream 18082
//
// A venue front (--vault alderfield|larkspur|windbell) also serves the venue vault API
// (/api/public, /api/auth, /api/staff, /media) from .data/<venue>.sqlite via node:sqlite, with
// the same handler the venue's Pages worker runs on D1.
//
// The demo key is read from the OPENROUTER_API_KEY environment variable or from blanc/.dev.vars
// (git-ignored, wrangler's convention). Without it the demo answers "not set up".

import http from "node:http";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createDemoLlm, isDemoPath } from "../shared/server/demo-llm.mjs";
import { createSqliteDb } from "../shared/server/vault/db.mjs";
import { createVaultApi, isVaultPath } from "../shared/server/vault/vault-api.mjs";

const BLANC_ROOT = path.resolve(import.meta.dirname, "..");

/** Venue key -> site folder. The seed is db/seed/<key>.mjs, the local vault .data/<key>.sqlite. */
export const VAULT_SITES = Object.freeze({
  alderfield: "sites/alderfield-airport",
  larkspur: "sites/larkspur-air",
  windbell: "sites/windbell-grand",
});

async function loadSeedPhotos(key) {
  const dir = path.join(BLANC_ROOT, "db", "seed", "photos", key);
  const photos = new Map();
  let names = [];
  try {
    names = await readdir(dir);
  } catch {
    return photos;
  }
  for (const name of names) if (name.endsWith(".webp")) photos.set(name, new Uint8Array(await readFile(path.join(dir, name))));
  return photos;
}

/** Opens .data/<key>.sqlite (created on first use) and returns the venue's vault API. */
export async function openLocalVault(key, { dataDir = path.join(BLANC_ROOT, ".data") } = {}) {
  const siteDir = VAULT_SITES[key];
  if (!siteDir) throw new Error(`Unknown vault "${key}".`);
  const { VENUE_CONFIG } = await import(pathToFileURL(path.join(BLANC_ROOT, siteDir, "venue-config.js")).href);
  const { SEED } = await import(pathToFileURL(path.join(BLANC_ROOT, "db", "seed", `${key}.mjs`)).href);
  await mkdir(dataDir, { recursive: true });
  const raw = new DatabaseSync(path.join(dataDir, `${key}.sqlite`));
  return createVaultApi({ db: createSqliteDb(raw), config: VENUE_CONFIG, seed: SEED, photos: await loadSeedPhotos(key) });
}

/** Parse KEY=VALUE lines (wrangler .dev.vars format). Quotes around a value are removed. */
export function parseDevVars(text) {
  const vars = {};
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    vars[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return vars;
}

export async function loadDemoKey({ env = process.env, file = path.join(BLANC_ROOT, ".dev.vars") } = {}) {
  if (env.OPENROUTER_API_KEY) return env.OPENROUTER_API_KEY;
  try {
    return parseDevVars(await readFile(file, "utf8")).OPENROUTER_API_KEY || "";
  } catch {
    return "";
  }
}

/**
 * Parse a Cloudflare Pages _headers file. Only exact paths are used (all this project writes).
 * @returns {Array<{ path: string, headers: Record<string, string> }>}
 */
export function parseHeadersFile(text) {
  const rules = [];
  let current = null;
  for (const line of String(text || "").split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      current = { path: line.trim(), headers: {} };
      rules.push(current);
      continue;
    }
    const m = line.match(/^\s+([^:]+):\s*(.*)$/);
    if (m && current) current.headers[m[1].trim()] = m[2].trim();
  }
  return rules;
}

/** Headers the _headers rules give one URL path. */
export function headersForPath(rules, pathname) {
  const out = {};
  for (const rule of rules) if (rule.path === pathname) Object.assign(out, rule.headers);
  return out;
}

async function loadHeaderRules(siteDir) {
  if (!siteDir) return [];
  try {
    return parseHeadersFile(await readFile(path.join(siteDir, "_headers"), "utf8"));
  } catch {
    return [];
  }
}

function toRequest(req) {
  const url = `http://${req.headers.host || "localhost"}${req.url}`;
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value !== undefined && name !== "x-blanc-client-ip") headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  }
  headers.set("X-Blanc-Client-IP", req.socket.remoteAddress || "local");
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  return new Request(url, { method: req.method, headers, body: hasBody ? Readable.toWeb(req) : undefined, duplex: "half" });
}

async function sendResponse(res, response) {
  const headers = {};
  response.headers.forEach((value, name) => { headers[name] = value; });
  res.writeHead(response.status, headers);
  if (!response.body) return res.end();
  Readable.fromWeb(response.body).pipe(res);
}

function passThrough(req, res, upstreamPort, extraHeaders = {}) {
  const upstream = http.request(
    { host: "127.0.0.1", port: upstreamPort, method: req.method, path: req.url, headers: req.headers },
    (up) => {
      const headers = { ...up.headers };
      for (const [name, value] of Object.entries(extraHeaders)) headers[name.toLowerCase()] = value;
      res.writeHead(up.statusCode || 502, headers);
      up.pipe(res);
    }
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "Content-Type": "text/plain" });
    res.end("Local site server is not reachable.");
  });
  req.pipe(upstream);
}

/**
 * @param {{ port: number, upstreamPort: number, apiKey: string, host?: string, siteDir?: string }} options
 *   host is the public loopback address the site is opened on; the static server behind it
 *   always listens on 127.0.0.1:upstreamPort. siteDir's _headers is applied like Pages does
 *   (serve_site.mjs only knows the root agent files, not a sub-path site such as /route/).
 * @returns {Promise<http.Server>}
 */
export async function startFront({ port, upstreamPort, apiKey, host = "127.0.0.1", siteDir = "", vault = "", dataDir }) {
  const demo = createDemoLlm({ apiKey });
  const rules = await loadHeaderRules(siteDir);
  const vaultApi = vault ? await openLocalVault(vault, dataDir ? { dataDir } : {}) : null;
  const server = http.createServer(async (req, res) => {
    const pathname = (req.url || "/").split("?")[0];
    const handler = isDemoPath(pathname) ? demo : vaultApi && isVaultPath(pathname) ? vaultApi : null;
    if (!handler) return passThrough(req, res, upstreamPort, headersForPath(rules, pathname));
    try {
      await sendResponse(res, await handler.handle(toRequest(req)));
    } catch {
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/plain" });
      res.end("The local server could not answer right now.");
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  return server;
}

/** Parse --host, --port, --upstream, --site and --vault. Unknown arguments are an error. */
export function parseFrontArgs(argv) {
  const options = { host: "127.0.0.1", port: 8080, upstreamPort: 18080, siteDir: "", vault: "" };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (value === undefined) throw new Error(`Missing value for ${flag}`);
    if (flag === "--host") options.host = value;
    else if (flag === "--port") options.port = Number(value);
    else if (flag === "--upstream") options.upstreamPort = Number(value);
    else if (flag === "--site") options.siteDir = value;
    else if (flag === "--vault") {
      if (!Object.hasOwn(VAULT_SITES, value)) throw new Error(`Unknown vault "${value}": use ${Object.keys(VAULT_SITES).join(", ")}.`);
      options.vault = value;
    } else throw new Error(`Unknown argument: ${flag}`);
  }
  if (!["127.0.0.1", "localhost", "::1"].includes(options.host)) throw new Error("The dev front listens on loopback only.");
  for (const n of [options.port, options.upstreamPort]) {
    if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error("Ports must be whole numbers from 1 to 65535.");
  }
  return options;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const options = parseFrontArgs(process.argv.slice(2));
  const apiKey = await loadDemoKey();
  await startFront({ ...options, apiKey });
  const shown = options.host.includes(":") ? `[${options.host}]` : options.host;
  const vaultNote = options.vault ? `, vault .data/${options.vault}.sqlite` : "";
  console.log(`Front on http://${shown}:${options.port} (demo AI ${apiKey ? "ready" : "not set up: add OPENROUTER_API_KEY to blanc/.dev.vars"}${vaultNote})`);
}
