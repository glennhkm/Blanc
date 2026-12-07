// Local stand-in for the blanc-travel Pages worker. It owns Blanc's public origin
// (http://localhost:8080): /api/demo/v1/* goes to the same demo handler production runs,
// and every other request is passed through to the official serve_site.mjs on a private port.
// So the page sees one origin locally and in production, exactly like _worker.js + _routes.json.
//
// The demo key is read from the OPENROUTER_API_KEY environment variable or from blanc/.dev.vars
// (git-ignored, wrangler's convention). Without it the demo answers "not set up".

import http from "node:http";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import path from "node:path";
import { createDemoLlm, isDemoPath } from "../sites/blanc/server/demo-llm.mjs";

const BLANC_ROOT = path.resolve(import.meta.dirname, "..");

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

function passThrough(req, res, upstreamPort) {
  const upstream = http.request(
    { host: "127.0.0.1", port: upstreamPort, method: req.method, path: req.url, headers: req.headers },
    (up) => {
      res.writeHead(up.statusCode || 502, up.headers);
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
 * @param {{ port: number, upstreamPort: number, apiKey: string, host?: string }} options
 * @returns {Promise<http.Server>}
 */
export async function startBlancFront({ port, upstreamPort, apiKey, host = "127.0.0.1" }) {
  const demo = createDemoLlm({ apiKey });
  const server = http.createServer(async (req, res) => {
    const pathname = (req.url || "/").split("?")[0];
    if (!isDemoPath(pathname)) return passThrough(req, res, upstreamPort);
    try {
      await sendResponse(res, await demo.handle(toRequest(req)));
    } catch {
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/plain" });
      res.end("The demo AI could not answer right now.");
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const port = Number(process.env.BLANC_PORT || 8080);
  const upstreamPort = Number(process.env.BLANC_UPSTREAM_PORT || 18080);
  const apiKey = await loadDemoKey();
  await startBlancFront({ port, upstreamPort, apiKey });
  console.log(`Blanc front on http://localhost:${port} (demo AI ${apiKey ? "ready" : "not set up: add OPENROUTER_API_KEY to blanc/.dev.vars"})`);
}
