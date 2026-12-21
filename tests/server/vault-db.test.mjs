import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createSqliteDb, createD1Db, toBytes } from "../../shared/server/vault/db.mjs";
import { SEED_VERSION, ensureVault, SCHEMA_VERSION } from "../../shared/server/vault/schema.mjs";
import { SEED as ALDERFIELD } from "../../db/seed/alderfield.mjs";
import { SEED as LARKSPUR } from "../../db/seed/larkspur.mjs";
import { SEED as WINDBELL } from "../../db/seed/windbell.mjs";
import { FakeD1 } from "../helpers/fake-d1.mjs";

const TABLES = ["meta", "items", "claim_attempts", "claims", "photos", "staff", "sessions", "events", "rate_limits"];

async function counts(db) {
  const out = {};
  for (const t of TABLES) out[t] = (await db.first(`SELECT COUNT(*) AS n FROM ${t}`)).n;
  return out;
}

test("ensureVault creates every table and seeds 6 items, 1 demo staff, the seed claims", async () => {
  const db = createSqliteDb(new DatabaseSync(":memory:"));
  await ensureVault(db, { seed: WINDBELL });
  const c = await counts(db);
  assert.equal(c.items, 6);
  assert.equal(c.staff, 1);
  assert.equal(c.claims, WINDBELL.claims.length);
  assert.ok(WINDBELL.claims.length >= 2);
  const demo = await db.first("SELECT id, display_name, is_demo, password_hash FROM staff");
  assert.deepEqual({ ...demo }, { id: "demo", display_name: "Demo desk agent", is_demo: 1, password_hash: null });
  const seeded = await db.first("SELECT COUNT(*) AS n FROM items WHERE is_seed = 1");
  assert.equal(seeded.n, 6);
  const version = await db.first("SELECT value FROM meta WHERE key = 'schema_version'");
  assert.equal(version.value, String(SCHEMA_VERSION));
});

test("ensureVault twice leaves the same row counts", async () => {
  const raw = new DatabaseSync(":memory:");
  await ensureVault(createSqliteDb(raw), { seed: LARKSPUR });
  const first = await counts(createSqliteDb(raw));
  // A second adapter over the same file is a new isolate: it must not re-seed.
  await ensureVault(createSqliteDb(raw), { seed: LARKSPUR });
  assert.deepEqual(await counts(createSqliteDb(raw)), first);
});

test("visitor_salt is 64 hex chars and stable across ensureVault calls", async () => {
  const raw = new DatabaseSync(":memory:");
  await ensureVault(createSqliteDb(raw), { seed: ALDERFIELD });
  const a = (await createSqliteDb(raw).first("SELECT value FROM meta WHERE key = 'visitor_salt'")).value;
  await ensureVault(createSqliteDb(raw), { seed: ALDERFIELD });
  const b = (await createSqliteDb(raw).first("SELECT value FROM meta WHERE key = 'visitor_salt'")).value;
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, b);
});

test("createD1Db maps prepare/bind/all/first/run/batch", async () => {
  const fake = new FakeD1();
  const db = createD1Db(fake);
  await db.exec("CREATE TABLE t(id TEXT PRIMARY KEY, n INTEGER, b BLOB)");
  const r = await db.run("INSERT INTO t(id, n) VALUES (?, ?)", "a", 1);
  assert.equal(r.changes, 1);
  await db.batch([
    { sql: "INSERT INTO t(id, n) VALUES (?, ?)", params: ["b", 2] },
    { sql: "UPDATE t SET n = n + 10 WHERE id = ?", params: ["a"] },
  ]);
  assert.deepEqual((await db.all("SELECT id, n FROM t ORDER BY id")).map((x) => [x.id, x.n]), [["a", 11], ["b", 2]]);
  assert.equal(await db.first("SELECT id FROM t WHERE id = ?", "zzz"), null);
  await db.run("UPDATE t SET b = ? WHERE id = ?", new Uint8Array([1, 2, 3]), "a");
  const blob = await db.first("SELECT b FROM t WHERE id = ?", "a");
  assert.deepEqual(Array.from(toBytes(blob.b)), [1, 2, 3]);
  for (const call of ["prepare", "batch"]) assert.ok(fake.calls.includes(call), call);
});

test("a failed batch changes nothing", async () => {
  const db = createSqliteDb(new DatabaseSync(":memory:"));
  await db.exec("CREATE TABLE t(id TEXT PRIMARY KEY)");
  await assert.rejects(
    db.batch([
      { sql: "INSERT INTO t(id) VALUES (?)", params: ["x"] },
      { sql: "INSERT INTO t(id) VALUES (?)", params: ["x"] },
    ])
  );
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM t")).n, 0);
});

test("seed matches the old public config", () => {
  const ids = (seed) => seed.items.map((i) => i.candidateId);
  assert.deepEqual(ids(ALDERFIELD), ["AF-101", "AF-102", "AF-103", "AF-104", "AF-105", "AF-106"]);
  assert.deepEqual(ids(LARKSPUR), ["LA-301", "LA-302", "LA-303", "LA-304", "LA-305", "LA-306"]);
  assert.deepEqual(ids(WINDBELL), ["WG-204", "WG-205", "WG-206", "WG-207", "WG-208", "WG-209"]);
  const wg204 = WINDBELL.items.find((i) => i.candidateId === "WG-204");
  assert.ok(wg204.secretTokenGroups.flat().includes("turtle"));
  for (const seed of [ALDERFIELD, LARKSPUR, WINDBELL]) {
    for (const claim of seed.claims) {
      assert.ok(!["AF-101", "AF-102", "LA-301", "WG-204", "WG-209"].includes(claim.candidateId), claim.candidateId);
    }
  }
});

test("a vault seeded by an older version gets the new questions and keeps everything staff changed", async () => {
  const raw = new DatabaseSync(":memory:");
  const db = createSqliteDb(raw);
  await ensureVault(db, { seed: WINDBELL });
  // Rewind to version 1: old question on one sample item, plus staff edits, an own item, a claim and a lockout.
  await db.batch([
    { sql: "UPDATE meta SET value = '1' WHERE key = 'seed_version'", params: [] },
    {
      sql: `UPDATE items SET challenge_prompt = 'Old question?', secret_groups = '[["old"]]', internal_description = 'Old',
              title = 'Renamed by staff', staff_notes = 'Moved to shelf 4', photo_id = 'p-live' WHERE candidate_id = 'WG-208'`,
      params: [],
    },
    {
      sql: `INSERT INTO items (candidate_id, category, colors, keywords, found_date, venue_desk, challenge_prompt, secret_groups, status, created_at, created_by, is_seed)
              VALUES ('WG-310', 'umbrella', '["yellow"]', '[]', '2026-12-04', 'Lobby', 'What is on the strap?', '[["kiwi"]]', 'stored', 1, 'demo', 0)`,
      params: [],
    },
    { sql: "INSERT INTO claim_attempts (candidate_id, visitor_key, attempts, locked, last_attempt_at) VALUES ('WG-310', 'item', 3, 1, 1)", params: [] },
  ]);
  const all = async () => Object.fromEntries((await createSqliteDb(raw).all("SELECT * FROM items")).map((r) => [r.candidate_id, { ...r }]));
  const [before, beforeCounts] = [await all(), await counts(db)];

  await ensureVault(createSqliteDb(raw), { seed: WINDBELL }); // a new isolate after the deploy

  const after = await all();
  const wg208 = WINDBELL.items.find((i) => i.candidateId === "WG-208");
  assert.deepEqual(after["WG-208"], {
    ...before["WG-208"],
    challenge_prompt: wg208.challengePrompt,
    secret_groups: JSON.stringify(wg208.secretTokenGroups),
    internal_description: wg208.internalDescription,
  });
  for (const id of Object.keys(before)) if (id !== "WG-208") assert.deepEqual(after[id], before[id], id);
  assert.deepEqual(await counts(db), beforeCounts);
  assert.equal((await db.first("SELECT value FROM meta WHERE key = 'seed_version'")).value, String(SEED_VERSION));
});

test("an older vault gets the sample photos, but keeps a photo staff chose", async () => {
  const raw = new DatabaseSync(":memory:");
  const db = createSqliteDb(raw);
  await ensureVault(db, { seed: WINDBELL });
  await db.batch([
    { sql: "UPDATE meta SET value = '2' WHERE key = 'seed_version'", params: [] },
    { sql: "UPDATE items SET photo_id = NULL", params: [] },
    { sql: "DELETE FROM photos", params: [] },
    { sql: "UPDATE items SET photo_id = 'p-live' WHERE candidate_id = 'WG-208'", params: [] },
  ]);
  const seed = { ...WINDBELL, items: WINDBELL.items.map((i) => ({ ...i, photo: `${i.candidateId}.webp`, photoWidth: 1200, photoHeight: 900 })) };
  const photos = new Map(seed.items.filter((i) => i.candidateId !== "WG-209").map((i) => [i.photo, new Uint8Array([1, 2, 3])]));

  await ensureVault(createSqliteDb(raw), { seed, photos });

  const ids = Object.fromEntries((await db.all("SELECT candidate_id, photo_id FROM items")).map((r) => [r.candidate_id, r.photo_id]));
  assert.equal(ids["WG-204"], "seed-WG-204");
  assert.equal(ids["WG-208"], "p-live", "the photo staff chose stays");
  assert.equal(ids["WG-209"], null, "no file, no photo");
  const row = await db.first("SELECT bytes, width, height, is_seed FROM photos WHERE id = 'seed-WG-204'");
  assert.deepEqual([Array.from(row.bytes), row.width, row.height, row.is_seed], [[1, 2, 3], 1200, 900, 1]);
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM photos")).n, 4, "no unused photo is stored");
});
