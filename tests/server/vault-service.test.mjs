import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createSqliteDb } from "../../shared/server/vault/db.mjs";
import { ensureVault } from "../../shared/server/vault/schema.mjs";
import { createVaultService } from "../../shared/server/vault/vault-service.mjs";
import { verifyClaimReceipt } from "../../shared/protocol/vault-engine.js";
import { SEED as WINDBELL } from "../../db/seed/windbell.mjs";
import { VENUE_CONFIG as WINDBELL_CONFIG } from "../../sites/windbell-grand/venue-config.js";

const DEC_5 = Date.parse("2026-12-05T10:00:00Z");

async function setup({ now = () => DEC_5 } = {}) {
  const raw = new DatabaseSync(":memory:");
  const db = createSqliteDb(raw);
  await ensureVault(db, { seed: WINDBELL, now });
  return { raw, db, service: createVaultService({ db, config: WINDBELL_CONFIG, now }) };
}

const claimant = { claimantName: "Rina Putri", claimantContact: "rina@example.org" };
const visitor = (key) => ({ visitorKey: key, callerOrigin: "http://localhost:8080" });

async function insertStaffItem(db, { id = "WG-310", foundDate = "2026-12-04" } = {}) {
  await db.run(
    `INSERT INTO items (candidate_id, category, colors, keywords, found_date, venue_desk, challenge_prompt, secret_groups,
       internal_description, staff_notes, status, created_at, created_by, is_seed)
     VALUES (?, 'umbrella', '["yellow"]', '["umbrella"]', ?, 'Lobby desk', 'What is written on the strap?', '[["kiwi"]]',
       'Yellow umbrella, KIWI on strap', 'Lobby stand', 'stored', ?, 'demo', 0)`,
    id, foundDate, DEC_5
  );
}

test("info keeps today's public shape and says the lockout lives on the venue server", async () => {
  const { service } = await setup();
  const info = await service.info();
  assert.equal(info.ok, true);
  assert.equal(info.venueId, "windbell_grand");
  assert.equal(info.catalogPublic, false);
  assert.equal(info.lockoutPersistence, "venue-server");
  assert.equal(info.today, "2026-12-05");
});

test("search returns only blind fields", async () => {
  const { service } = await setup();
  const res = await service.search({ category: "backpack", color: "gray", date: "2026-12-02" });
  assert.equal(res.ok, true);
  assert.equal(res.matched, true);
  assert.equal(res.candidates[0].candidateId, "WG-204");
  const text = JSON.stringify(res);
  for (const secret of ["secretTokenGroups", "secret_groups", "internalDescription", "staffNotes", "turtle"]) {
    assert.ok(!text.includes(secret), secret);
  }
  assert.deepEqual(Object.keys(res).sort(), ["candidateCount", "candidates", "matched", "ok", "pickupDesk", "pickupHours", "venueId", "venueName"]);
});

test("search refuses a missing query honestly", async () => {
  const { service } = await setup();
  assert.equal((await service.search(null)).ok, false);
});

test("seed item stays searchable and claimable after a claim", async () => {
  const { service } = await setup();
  const one = await service.claim({ candidateId: "WG-204", secretAnswer: "green turtle", ...claimant }, visitor("v:a"));
  const two = await service.claim({ candidateId: "wg-204", secretAnswer: "a green turtle", ...claimant }, visitor("v:b"));
  assert.equal(one.ok, true);
  assert.equal(two.ok, true);
  assert.notEqual(one.publicReceipt.claimCode, two.publicReceipt.claimCode);
  assert.equal((await verifyClaimReceipt(one.receipt)).valid, true);
  assert.equal((await verifyClaimReceipt(two.receipt)).valid, true);
  const res = await service.search({ category: "backpack", color: "gray" });
  assert.equal(res.matched, true);
  assert.equal((await service.candidate("WG-204")).ok, true);
});

test("seed lockout is per visitor and survives a new request", async () => {
  const { db, service } = await setup();
  for (let i = 0; i < 3; i += 1) {
    await service.claim({ candidateId: "WG-204", secretAnswer: "red dragon", ...claimant }, visitor("v:a"));
  }
  const again = createVaultService({ db, config: WINDBELL_CONFIG, now: () => DEC_5 });
  const locked = await again.claim({ candidateId: "WG-204", secretAnswer: "green turtle", ...claimant }, visitor("v:a"));
  assert.equal(locked.ok, false);
  assert.equal(locked.locked, true);
  const other = await again.claim({ candidateId: "WG-204", secretAnswer: "green turtle", ...claimant }, visitor("v:b"));
  assert.equal(other.ok, true);
});

test("a wrong answer counts down and reports attempts remaining", async () => {
  const { service } = await setup();
  const res = await service.claim({ candidateId: "WG-204", secretAnswer: "red dragon", ...claimant }, visitor("v:a"));
  assert.equal(res.ok, false);
  assert.equal(res.field, "secretAnswer");
  assert.equal(res.attemptsRemaining, 2);
  assert.equal(res.maxAttempts, 3);
});

test("staff item leaves search once claimed", async () => {
  const { db, service } = await setup();
  await insertStaffItem(db);
  assert.equal((await service.search({ category: "umbrella", color: "yellow" })).matched, true);
  const ok = await service.claim({ candidateId: "WG-310", secretAnswer: "kiwi", ...claimant }, visitor("v:a"));
  assert.equal(ok.ok, true);
  assert.equal((await service.search({ category: "umbrella", color: "yellow" })).matched, false);
  const again = await service.claim({ candidateId: "WG-310", secretAnswer: "kiwi", ...claimant }, visitor("v:b"));
  assert.equal(again.ok, false);
  assert.equal(again.code, "already_claimed");
  assert.match(again.reason, /already been claimed/);
  assert.equal((await service.candidate("WG-310")).ok, false);
});

test("staff item lockout is per item, whoever answers", async () => {
  const { db, service } = await setup();
  await insertStaffItem(db);
  for (const key of ["v:a", "v:b", "v:c"]) {
    await service.claim({ candidateId: "WG-310", secretAnswer: "lemon", ...claimant }, visitor(key));
  }
  const res = await service.claim({ candidateId: "WG-310", secretAnswer: "kiwi", ...claimant }, visitor("v:d"));
  assert.equal(res.locked, true);
});

test("concurrent claims on a staff item issue one receipt", async () => {
  const { db, service } = await setup();
  await insertStaffItem(db);
  const input = { candidateId: "WG-310", secretAnswer: "kiwi", ...claimant };
  const results = await Promise.all([service.claim(input, visitor("v:a")), service.claim(input, visitor("v:b"))]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM claims WHERE candidate_id = 'WG-310'")).n, 1);
});

test("expired staff item is not searchable; seed item from 2026-12-02 is searchable on 2027-01-11", async () => {
  const jan11 = () => Date.parse("2027-01-11T12:00:00Z");
  const { db, service } = await setup({ now: jan11 });
  await insertStaffItem(db, { id: "WG-311", foundDate: "2026-11-01" }); // Windbell keeps 60 days.
  assert.equal((await service.search({ category: "umbrella", color: "yellow" })).matched, false);
  assert.equal((await service.candidate("WG-311")).ok, false);
  assert.equal((await service.search({ category: "backpack", color: "gray", date: "2026-12-02" })).matched, true);
});

test("claim records callerOrigin and never stores the answer", async () => {
  const { raw, service } = await setup();
  await service.claim({ candidateId: "WG-204", secretAnswer: "green turtle", ...claimant }, visitor("v:a"));
  const rows = raw.prepare("SELECT * FROM claims WHERE is_seed = 0").all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].caller_origin, "http://localhost:8080");
  assert.ok(!JSON.stringify(rows).includes("turtle"));
  const events = raw.prepare("SELECT * FROM events").all();
  assert.ok(!JSON.stringify(events).includes("turtle"));
  assert.ok(!JSON.stringify(events).includes("Rina"));
});

test("unknown candidate is refused with field candidateId", async () => {
  const { service } = await setup();
  const res = await service.claim({ candidateId: "WG-999", secretAnswer: "x", ...claimant }, visitor("v:a"));
  assert.equal(res.ok, false);
  assert.equal(res.field, "candidateId");
  assert.equal(res.code, "not_found");
});

test("parallel wrong answers cannot get past the three-strike lockout", async () => {
  const { db, service } = await setup();
  await insertStaffItem(db);
  const wrong = { candidateId: "WG-310", secretAnswer: "lemon", ...claimant };
  const results = await Promise.all(Array.from({ length: 10 }, (_, i) => service.claim(wrong, visitor(`v:${i}`))));
  assert.ok(results.filter((r) => r.code === "wrong_answer").length <= 2, JSON.stringify(results.map((r) => r.code)));
  assert.equal(results.filter((r) => r.code === "locked").length >= 8, true);
  const row = await db.first("SELECT attempts, locked FROM claim_attempts WHERE candidate_id = 'WG-310'");
  assert.equal(row.locked, 1);
  assert.equal((await service.claim({ ...wrong, secretAnswer: "kiwi" }, visitor("v:z"))).locked, true);

  const seed = { candidateId: "WG-204", secretAnswer: "red fox", ...claimant };
  const same = await Promise.all(Array.from({ length: 6 }, () => service.claim(seed, visitor("v:one"))));
  assert.ok(same.filter((r) => r.code === "wrong_answer").length <= 2, "one visitor, parallel: still three strikes");
  assert.equal((await service.claim({ ...seed, secretAnswer: "green turtle" }, visitor("v:one"))).locked, true);
  assert.equal((await service.claim({ ...seed, secretAnswer: "green turtle" }, visitor("v:two"))).ok, true, "another visitor is not locked");
});

test("a right answer does not use up an attempt", async () => {
  const { db, service } = await setup();
  const seed = { candidateId: "WG-204", ...claimant };
  await service.claim({ ...seed, secretAnswer: "red fox" }, visitor("v:a"));
  await service.claim({ ...seed, secretAnswer: "red fox" }, visitor("v:a"));
  assert.equal((await service.claim({ ...seed, secretAnswer: "green turtle" }, visitor("v:a"))).ok, true);
  assert.equal((await service.claim({ ...seed, secretAnswer: "green turtle" }, visitor("v:a"))).ok, true, "seed stays claimable");
  const row = await db.first("SELECT attempts, locked FROM claim_attempts WHERE candidate_id = 'WG-204' AND visitor_key = 'v:a'");
  assert.equal(Number(row.attempts), 2);
  assert.equal(row.locked, 0);
});

test("a right answer on the first try leaves no empty attempt row", async () => {
  const { db, service } = await setup();
  assert.equal((await service.claim({ candidateId: "WG-204", secretAnswer: "green turtle", ...claimant }, visitor("v:a"))).ok, true);
  await insertStaffItem(db);
  assert.equal((await service.claim({ candidateId: "WG-310", secretAnswer: "kiwi", ...claimant }, visitor("v:b"))).ok, true);
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM claim_attempts")).n, 0);
});

test("search reads related categories, so luggage finds the gray backpack as a possible match", async () => {
  const { service } = await setup();
  const res = await service.search({ category: "luggage", color: "gray", date: "2026-12-02", keywords: "canvas" });
  assert.equal(res.ok, true);
  assert.deepEqual(res.candidates.map((c) => c.candidateId), ["WG-204"]);
  assert.equal(res.candidates[0].matchConfidence, "possible");
});

test("search follows the found-after-loss date rule on the real seed (WG-204 found 2026-12-02)", async () => {
  const { service } = await setup();
  const q = { category: "backpack", color: "gray", keywords: "canvas" };
  const conf = async (date) => (await service.search({ ...q, date })).candidates.find((c) => c.candidateId === "WG-204")?.matchConfidence;
  assert.equal(await conf("2026-11-25"), "high"); // handed in 7 days after the loss
  assert.equal(await conf("2026-11-10"), "possible"); // handed in 22 days after the loss
  assert.equal(await conf("2026-12-04"), "high"); // traveler's date 2 days late
  assert.equal(await conf("2026-12-05"), undefined); // found 3 days before the loss: impossible
});
