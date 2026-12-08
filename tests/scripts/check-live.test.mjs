import test from "node:test";
import assert from "node:assert/strict";
import { buildLiveChecks, runPartnerChecks, checkHeaders, checkVenueServers, HEADER_RULES } from "../../scripts/check-live.mjs";
import { loadOriginsConfig } from "../../scripts/package-dist.mjs";
import { PATHS } from "../../scripts/paths.mjs";

test("checks each venue from the Blanc origin, and Blanc itself, with the vendored check_partner", async () => {
  const config = await loadOriginsConfig();
  const checks = buildLiveChecks({ config, profileName: "production" });
  assert.deepEqual(
    checks.map((c) => c.args.slice(1)),
    [
      ["https://alderfield-airport.pages.dev/alderfield_vault", "--origin", "https://blanc-travel.pages.dev"],
      ["https://larkspur-air.pages.dev/larkspur_vault", "--origin", "https://blanc-travel.pages.dev"],
      ["https://windbell-grand.pages.dev/windbell_vault", "--origin", "https://blanc-travel.pages.dev"],
      ["https://blanc-travel.pages.dev/blanc_investigator"],
      ["https://blanc-travel.pages.dev/route/blanc_route_check", "--origin", "https://larkspur-air.pages.dev"],
    ]
  );
  for (const c of checks) assert.equal(c.args[0], PATHS.checkPartner);
  assert.throws(() => buildLiveChecks({ config, profileName: "nope" }), /unknown profile/i);
});

test("a partner check fails on a non-zero exit or any ERROR: line; warnings are reported, not fatal", async () => {
  const config = await loadOriginsConfig();
  const checks = buildLiveChecks({ config, profileName: "production" });
  const outputs = {
    alderfield: { code: 0, stdout: "WARNING: redirect\nOK: callable\n" },
    larkspur: { code: 0, stdout: "ERROR: bridge missing\nOK: callable\n" },
    windbell: { code: 1, stdout: "" },
    blanc: { code: 0, stdout: "OK: callable\n" },
    "blanc/route": { code: 0, stdout: "OK: callable\n" },
  };
  const res = await runPartnerChecks(checks, { exec: async (args, check) => outputs[check.site] });
  assert.equal(res.ok, false);
  const bySite = Object.fromEntries(res.results.map((r) => [r.site, r]));
  assert.equal(bySite.alderfield.ok, true);
  assert.deepEqual(bySite.alderfield.warnings, ["WARNING: redirect"]);
  assert.equal(bySite.larkspur.ok, false);
  assert.deepEqual(bySite.larkspur.errors, ["ERROR: bridge missing"]);
  assert.equal(bySite.windbell.ok, false);
  assert.equal(bySite.blanc.ok, true);

  const allOk = await runPartnerChecks(checks, { exec: async () => ({ code: 0, stdout: "OK: fine\n" }) });
  assert.equal(allOk.ok, true);
});

function headers(map) {
  const lower = Object.fromEntries(Object.entries(map).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (k) => lower[k.toLowerCase()] ?? null };
}

test("header rules: CORS on public agent files, CSP on sandbox-worker.js, bridge never blocks framing", async () => {
  const config = await loadOriginsConfig();
  const good = async (url) => {
    const h = { "Access-Control-Allow-Origin": "*" };
    if (url.endsWith("/runtime/sandbox-worker.js")) {
      h["Content-Security-Policy"] = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
    }
    return { ok: true, status: 200, headers: headers(h) };
  };
  const ok = await checkHeaders({ config, profileName: "production", fetchImpl: good });
  assert.equal(ok.ok, true, JSON.stringify(ok.problems));
  assert.ok(ok.checked >= 4 * HEADER_RULES.length);

  const bad = async (url) => {
    if (url.includes("larkspur-air") && url.endsWith("agent-manifest.json")) {
      return { ok: true, status: 200, headers: headers({}) };
    }
    if (url.includes("windbell-grand") && url.includes("/bridge/")) {
      return { ok: true, status: 200, headers: headers({ "Access-Control-Allow-Origin": "*", "X-Frame-Options": "DENY" }) };
    }
    if (url.includes("alderfield-airport") && url.endsWith("sandbox-worker.js")) {
      return { ok: true, status: 200, headers: headers({ "Access-Control-Allow-Origin": "*" }) };
    }
    if (url.includes("blanc-travel") && url.endsWith("links.json")) {
      return { ok: false, status: 404, headers: headers({}) };
    }
    return good(url);
  };
  const res = await checkHeaders({ config, profileName: "production", fetchImpl: bad });
  assert.equal(res.ok, false);
  const text = res.problems.join("\n");
  assert.match(text, /larkspur-air.*agent-manifest\.json.*Access-Control-Allow-Origin/);
  assert.match(text, /windbell-grand.*bridge.*X-Frame-Options/);
  assert.match(text, /alderfield-airport.*sandbox-worker\.js.*Content-Security-Policy/);
  assert.match(text, /blanc-travel.*links\.json.*404/);
});

test("a frame-ancestors CSP on the bridge that does not allow Blanc fails; one that allows it passes", async () => {
  const config = await loadOriginsConfig();
  const withBridgeCsp = (csp) => async (url) => {
    const h = { "Access-Control-Allow-Origin": "*" };
    if (url.endsWith("/runtime/sandbox-worker.js")) h["Content-Security-Policy"] = "default-src 'none'; script-src blob:";
    if (url.includes("/bridge/")) h["Content-Security-Policy"] = csp;
    return { ok: true, status: 200, headers: headers(h) };
  };
  const blocked = await checkHeaders({ config, profileName: "production", fetchImpl: withBridgeCsp("frame-ancestors 'self'") });
  assert.equal(blocked.ok, false);
  assert.match(blocked.problems.join("\n"), /frame-ancestors/);
  const allowed = await checkHeaders({
    config,
    profileName: "production",
    fetchImpl: withBridgeCsp("frame-ancestors 'self' https://blanc-travel.pages.dev"),
  });
  assert.equal(allowed.ok, true, JSON.stringify(allowed.problems));
});

test("a network failure is a problem, not a crash", async () => {
  const config = await loadOriginsConfig();
  const res = await checkHeaders({
    config,
    profileName: "production",
    fetchImpl: async () => {
      throw new TypeError("fetch failed");
    },
  });
  assert.equal(res.ok, false);
  assert.match(res.problems[0], /fetch failed/);
});

function fakeServer(overrides = {}) {
  return async (url) => {
    const { pathname } = new URL(url);
    const status = overrides[pathname] ?? { "/api/public/info": 200, "/_worker.js/seed.mjs": 404, "/media/x": 401, "/staff/": 200 }[pathname] ?? 404;
    const body =
      pathname === "/api/public/info" ? JSON.stringify({ ok: status === 200 }) : pathname === "/_worker.js/seed.mjs" && status === 200 ? overrides.seedBody ?? "export const SEED = {}" : "";
    return new Response(body, { status, headers: { "content-type": "application/json" } });
  };
}

test("venue servers: public info answers, the seed is private, media needs a session, the console loads", async () => {
  const config = await loadOriginsConfig();
  const seen = [];
  const good = await checkVenueServers({
    config,
    profileName: "production",
    fetchImpl: async (url, init) => {
      seen.push(url);
      return fakeServer()(url, init);
    },
  });
  assert.equal(good.ok, true, JSON.stringify(good.problems));
  assert.equal(good.checked, 12);
  assert.ok(seen.includes(`${config.profiles.production.alderfield}/_worker.js/seed.mjs`));
  assert.ok(!seen.some((u) => u.startsWith(config.profiles.production.blanc)), "Blanc has no venue server");

  const leaky = await checkVenueServers({ config, profileName: "production", fetchImpl: fakeServer({ "/_worker.js/seed.mjs": 200 }) });
  assert.equal(leaky.ok, false);
  assert.ok(leaky.problems.some((p) => /seed\.mjs/.test(p)));

  const open = await checkVenueServers({ config, profileName: "production", fetchImpl: fakeServer({ "/media/x": 404 }) });
  assert.ok(open.problems.some((p) => /media\/x: expected 401/.test(p)));

  const down = await checkVenueServers({ config, profileName: "production", fetchImpl: fakeServer({ "/api/public/info": 503 }) });
  assert.ok(down.problems.some((p) => /api\/public\/info/.test(p)));
});

test("venue servers: Pages' HTML fallback for an unknown path is not a leaked seed", async () => {
  const config = await loadOriginsConfig();
  const fallback = "<!doctype html><title>Desk</title>";
  const res = await checkVenueServers({ config, profileName: "production", fetchImpl: fakeServer({ "/_worker.js/seed.mjs": 200, seedBody: fallback }) });
  assert.equal(res.ok, true, JSON.stringify(res.problems));
});
