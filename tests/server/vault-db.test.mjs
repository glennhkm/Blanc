import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createSqliteDb, createD1Db, toBytes } from "../../shared/server/vault/db.mjs";
import { ensureVault, SCHEMA_VERSION } from "../../shared/server/vault/schema.mjs";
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
