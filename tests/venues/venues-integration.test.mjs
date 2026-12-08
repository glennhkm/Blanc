import test from "node:test";
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { PATHS } from "../../scripts/paths.mjs";

import { VENUE_CONFIG as ALDERFIELD } from "../../sites/alderfield-airport/venue-config.js";
import { VENUE_CONFIG as LARKSPUR } from "../../sites/larkspur-air/venue-config.js";
import { VENUE_CONFIG as WINDBELL } from "../../sites/windbell-grand/venue-config.js";
import { SEED as ALDERFIELD_SEED } from "../../db/seed/alderfield.mjs";
import { SEED as LARKSPUR_SEED } from "../../db/seed/larkspur.mjs";
import { SEED as WINDBELL_SEED } from "../../db/seed/windbell.mjs";
import { DatabaseSync } from "node:sqlite";
import { createSqliteDb } from "../../shared/server/vault/db.mjs";
import { ensureVault } from "../../shared/server/vault/schema.mjs";
import { createVaultService } from "../../shared/server/vault/vault-service.mjs";
import { MAX_CHALLENGE_ATTEMPTS, verifyClaimReceipt } from "../../shared/protocol/vault-engine.js";

const execFileAsync = promisify(execFile);
const BLANC_ROOT = path.resolve(import.meta.dirname, "../..");
const SERVE_SCRIPT = PATHS.serveSite;
const CHECK_PARTNER = PATHS.checkPartner;

const ALL_VENUES = [
  { name: "Alderfield Airport", dir: "sites/alderfield-airport", network: "alderfield_vault", config: ALDERFIELD, seed: ALDERFIELD_SEED },
  { name: "Larkspur Air", dir: "sites/larkspur-air", network: "larkspur_vault", config: LARKSPUR, seed: LARKSPUR_SEED },
  { name: "Windbell Grand Hotel", dir: "sites/windbell-grand", network: "windbell_vault", config: WINDBELL, seed: WINDBELL_SEED },
];

const SEEDS = new Map([[ALDERFIELD, ALDERFIELD_SEED], [LARKSPUR, LARKSPUR_SEED], [WINDBELL, WINDBELL_SEED]]);
const NOW = () => Date.parse("2026-12-05T10:00:00Z");
const WHO = { visitorKey: "v:integration", callerOrigin: "http://localhost:8080" };

/** A venue's server-side vault on a fresh in-memory database, seeded from db/seed. */
async function vaultFor(config) {
  const db = createSqliteDb(new DatabaseSync(":memory:"));
  await ensureVault(db, { seed: SEEDS.get(config), now: NOW });
  const service = createVaultService({ db, config, now: NOW });
  return { search: (q) => service.search(q), verifyAndIssueClaim: (input) => service.claim(input, WHO) };
}

const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

async function startVenueServer(siteDir, venueName) {
  const server = spawn(
    process.execPath,
    [SERVE_SCRIPT, siteDir, "--host", "127.0.0.1", "--port", "0"],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  let stdoutBuf = "";
  let stderrBuf = "";

  let baseUrl;
  try {
    baseUrl = await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(value);
      };

      const timer = setTimeout(() => {
        finish(
          reject,
          new Error(`Server startup timeout for ${venueName}.\nstdout: ${stdoutBuf}\nstderr: ${stderrBuf}`)
        );
      }, 5000);

      server.stdout.on("data", (chunk) => {
        stdoutBuf += chunk.toString();
        const match = stdoutBuf.match(/^Open (http:\/\/127\.0\.0\.1:\d+\/)/m);
        if (match) {
          finish(resolve, match[1].replace(/\/$/, ""));
        }
      });

      server.stderr.on("data", (chunk) => {
        stderrBuf += chunk.toString();
      });

      server.once("error", (err) => {
        finish(reject, new Error(`Server spawn error for ${venueName}: ${err.message}\nstderr: ${stderrBuf}`));
      });

      server.once("exit", (code, signal) => {
        finish(
          reject,
          new Error(
            `Server exited early for ${venueName} (code=${code}, signal=${signal}).\nstdout: ${stdoutBuf}\nstderr: ${stderrBuf}`
          )
        );
      });
    });
  } catch (err) {
    await stopVenueServer(server);
    throw err;
  }

  return { server, baseUrl };
}

async function stopVenueServer(server) {
  if (!server || server.exitCode !== null || server.signalCode !== null) {
    return;
  }
  const exited = new Promise((resolve) => server.once("exit", resolve));
  server.kill("SIGINT");
  const killTimer = setTimeout(() => {
    if (server.exitCode === null && server.signalCode === null) {
      server.kill("SIGKILL");
    }
  }, 2000);
  try {
    await exited;
  } finally {
    clearTimeout(killTimer);
  }
}

test("Scenario 1 (Hero Demo): Gray canvas backpack matches ONLY at Windbell Grand Hotel (WG-204)", async () => {
  const query = { category: "backpack", color: "gray", date: "2026-12-02", keywords: "canvas laptop" };
  const af = await (await vaultFor(ALDERFIELD)).search(query);
  const la = await (await vaultFor(LARKSPUR)).search(query);
  const wgStore = await vaultFor(WINDBELL);
  const wg = await wgStore.search(query);

  assert.equal(af.matched, false);
  assert.equal(la.matched, false);
  assert.equal(wg.matched, true);
  assert.equal(wg.candidateCount, 1);
  assert.equal(wg.candidates[0].candidateId, "WG-204");
  assert.equal(wg.candidates[0].matchConfidence, "high");

  // Secret answer must never leak in search response
  const searchJson = JSON.stringify(wg).toLowerCase();
  assert.ok(!searchJson.includes("turtle"));
  assert.ok(!searchJson.includes("green"));
  assert.ok(!searchJson.includes("conservatory"));

  // Claim verification succeeds with correct secret answer and produces valid non-PII SHA-256 receipt
  const claim = await wgStore.verifyAndIssueClaim({
    candidateId: "WG-204",
    secretAnswer: "There is a green turtle keychain inside",
    claimantName: "Rina Pratama",
    claimantContact: "rina@example.com",
  });
  assert.equal(claim.ok, true);
  assert.match(claim.publicReceipt.claimCode, /^BLC-WG-204-[A-Z2-9]{6}$/);
  assert.match(claim.publicReceipt.receiptHash, /^[a-f0-9]{64}$/);

  const check = await verifyClaimReceipt(claim.receipt);
  assert.equal(check.valid, true);

  const publicJson = JSON.stringify(claim.publicReceipt);
  assert.ok(!publicJson.includes("Rina"));
  assert.ok(!publicJson.includes("Pratama"));
  assert.ok(!publicJson.includes("rina@example.com"));
});

test("Scenario 2 (FlightRights Desk handoff): Red hardshell suitcase matches nowhere across all 3 venues", async () => {
  const query = { category: "luggage", color: "red", date: "2026-12-02", keywords: "hardshell suitcase" };
  for (const v of ALL_VENUES) {
    const res = await (await vaultFor(v.config)).search(query);
    assert.equal(res.ok, true);
    assert.equal(res.matched, false, `${v.name} must not match red suitcase`);
    assert.equal(res.candidateCount, 0);
  }
});

test("Scenario 3 (Airport/Airline match + Impostor lockout): AF-102 and LA-301 match and lock after 3 wrong guesses", async () => {
  const cases = [
    {
      name: "Alderfield Airport",
      config: ALDERFIELD,
      candidateId: "AF-102",
      query: { category: "electronics", color: "black", date: "2026-12-02", keywords: "wireless earbuds" },
      wrongGuesses: ["ABC", "XYZ", "JKL"],
      correctAnswer: "MKP",
      secretTokens: ["mkp"],
    },
    {
      name: "Larkspur Air",
      config: LARKSPUR,
      candidateId: "LA-301",
      query: { category: "electronics", color: "black", date: "2026-12-02", keywords: "over-ear headphones" },
      wrongGuesses: ["blue star", "yellow smiley", "silver moon"],
      correctAnswer: "a red rocket sticker",
      secretTokens: ["rocket", "spaceship"],
    },
  ];

  for (const c of cases) {
    const store = await vaultFor(c.config);
    const search = await store.search(c.query);
    assert.equal(search.matched, true, `${c.name} should match ${c.candidateId}`);

    const match = search.candidates.find((cand) => cand.candidateId === c.candidateId);
    assert.ok(match, `${c.name} search results must include ${c.candidateId}`);
    assert.equal(match.matchConfidence, "high");

    const searchText = JSON.stringify(search).toLowerCase();
    for (const tok of c.secretTokens) {
      assert.ok(!searchText.includes(tok), `Secret token "${tok}" leaked by ${c.name} search`);
    }

    assert.equal(c.wrongGuesses.length, MAX_CHALLENGE_ATTEMPTS);
    for (let i = 0; i < c.wrongGuesses.length; i += 1) {
      const res = await store.verifyAndIssueClaim({
        candidateId: c.candidateId,
        secretAnswer: c.wrongGuesses[i],
        claimantName: "Impostor Guest",
        claimantContact: "impostor@example.com",
      });
      assert.equal(res.ok, false);
      const expectedRemaining = MAX_CHALLENGE_ATTEMPTS - (i + 1);
      assert.equal(res.attemptsRemaining, expectedRemaining);
      assert.equal(res.locked, expectedRemaining === 0);
      assert.equal(res.maxAttempts, MAX_CHALLENGE_ATTEMPTS);
    }

    // Even the real secret answer must be refused once locked
    const afterLock = await store.verifyAndIssueClaim({
      candidateId: c.candidateId,
      secretAnswer: c.correctAnswer,
      claimantName: "Real Owner",
      claimantContact: "owner@example.com",
    });
    assert.equal(afterLock.ok, false);
    assert.equal(afterLock.locked, true);
    assert.equal(afterLock.attemptsRemaining, 0);
  }
});

test("Zero secret leakage across all 18 fictional items in all 3 venues", async () => {
  let totalItems = 0;
  for (const v of ALL_VENUES) {
    assert.equal(v.seed.items.length, 6, `${v.name} should have 6 items`);
    totalItems += v.seed.items.length;
    const store = await vaultFor(v.config);

    for (const item of v.seed.items) {
      const res = await store.search({
        category: item.category,
        color: item.colors[0],
        date: item.foundDate,
      });
      assert.equal(res.ok, true);
      assert.equal(res.matched, true, `${v.name} item ${item.candidateId} should match its own attributes`);
      assert.ok(
        res.candidates.some((cand) => cand.candidateId === item.candidateId),
        `${v.name} search must return candidate ${item.candidateId}`
      );

      const text = JSON.stringify(res).toLowerCase();
      for (const group of item.secretTokenGroups) {
        for (const tok of group) {
          assert.ok(
            !text.includes(tok.toLowerCase()),
            `Secret token "${tok}" leaked by ${v.name} for ${item.candidateId}`
          );
        }
      }
      assert.ok(!text.includes(item.staffNotes.toLowerCase()), `staffNotes leaked in ${v.name} for ${item.candidateId}`);
      assert.ok(
        !text.includes(item.internalDescription.toLowerCase()),
        `internalDescription leaked in ${v.name} for ${item.candidateId}`
      );
    }
  }
  assert.equal(totalItems, 18);
});

test("All 3 venues ship valid _headers with CORS on public files and strict CSP on sandbox-worker.js", async () => {
  for (const v of ALL_VENUES) {
    const headers = await readFile(path.join(BLANC_ROOT, v.dir, "_headers"), "utf8");
    const requiredPublicPaths = [
      "/agent-manifest.json",
      `/${v.network}.network.json`,
      "/links.json",
      "/agent-mcp.json",
      "/.well-known/nsdeploy.json",
      "/.well-known/nsdeploy-agent.json",
    ];
    for (const publicPath of requiredPublicPaths) {
      assert.ok(headers.includes(publicPath), `${v.name} _headers missing ${publicPath}`);
      const rulePattern = new RegExp(`${publicPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\r?\\n\\s+Access-Control-Allow-Origin:\\s*\\*`);
      assert.match(headers, rulePattern, `${v.name} _headers missing CORS header for ${publicPath}`);
    }
    assert.ok(headers.includes("/runtime/sandbox-worker.js"), `${v.name} _headers missing /runtime/sandbox-worker.js`);
    const cspPattern = new RegExp(
      `/runtime/sandbox-worker\\.js\\r?\\n\\s+Content-Security-Policy:\\s*${WORKER_CSP.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`
    );
    assert.match(headers, cspPattern, `${v.name} _headers missing strict CSP for /runtime/sandbox-worker.js`);
  }
});

test("All 3 served venues pass live check_partner.mjs from http://localhost:8080", async () => {
  for (const v of ALL_VENUES) {
    const siteDir = path.join(BLANC_ROOT, v.dir);
    const { server, baseUrl } = await startVenueServer(siteDir, v.name);

    try {
      const networkUrl = `${baseUrl}/${v.network}`;
      const { stdout, stderr } = await execFileAsync(process.execPath, [
        CHECK_PARTNER,
        networkUrl,
        "--origin",
        "http://localhost:8080",
      ]);
      assert.equal(stderr.trim(), "", `Unexpected stderr from check_partner for ${v.name}:\n${stderr}`);
      assert.ok(stdout.includes("OK:"), `check_partner failed for ${v.name}:\n${stdout}`);
      assert.ok(stdout.includes("bridge-actions.js"), `bridge-actions.js missing for ${v.name}:\n${stdout}`);
      assert.ok(!stdout.includes("ERROR:"), `check_partner reported errors for ${v.name}:\n${stdout}`);
    } finally {
      await stopVenueServer(server);
    }
  }
});
