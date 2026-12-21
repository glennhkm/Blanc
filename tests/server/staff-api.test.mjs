import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createSqliteDb } from "../../shared/server/vault/db.mjs";
import { ensureVault } from "../../shared/server/vault/schema.mjs";
import { createVaultApi } from "../../shared/server/vault/vault-api.mjs";
import { hashPassword } from "../../shared/server/vault/auth.mjs";
import { maskName, maskContact } from "../../shared/server/vault/staff-service.mjs";
import { SEED } from "../../db/seed/windbell.mjs";
import { VENUE_CONFIG } from "../../sites/windbell-grand/venue-config.js";

const ORIGIN = "http://127.0.0.1:8083";
const T0 = Date.parse("2026-12-05T10:00:00Z");
const HOUR = 3600_000;

/** A tiny valid-looking WebP header followed by filler bytes. */
function webp(size) {
  const bytes = new Uint8Array(size);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  bytes.set([0x57, 0x45, 0x42, 0x50], 8);
  return Buffer.from(bytes).toString("base64");
}

/** The same database, but every call waits like a network round trip to D1, so parallel requests interleave. */
function withLatency(db, ms) {
  const wait = () => new Promise((r) => setTimeout(r, ms));
  const out = {};
  for (const key of ["all", "first", "run", "batch", "exec"]) {
    out[key] = async (...args) => {
      await wait();
      return db[key](...args);
    };
  }
  return out;
}

async function setup({ latencyMs = 0, photos } = {}) {
  const raw = new DatabaseSync(":memory:");
  const db = latencyMs ? withLatency(createSqliteDb(raw), latencyMs) : createSqliteDb(raw);
  const clock = { t: T0 };
  const now = () => clock.t;
  await ensureVault(db, { seed: SEED, photos, now });
  await db.run(
    "INSERT INTO staff (id, email, display_name, password_hash, is_demo, created_at) VALUES ('s1', 'sari@windbell.example', 'Sari', ?, 0, ?)",
    await hashPassword("correct horse battery", { iterations: 1000 }), T0
  );
  const api = createVaultApi({ db, config: VENUE_CONFIG, seed: SEED, photos, now });
  const call = async (path, { method = "GET", body, cookie, ip = "203.0.113.20", origin = ORIGIN } = {}) => {
    const headers = new Headers({ "X-Blanc-Client-IP": ip });
    if (method !== "GET" && origin) headers.set("Origin", origin);
    if (cookie) headers.set("Cookie", cookie);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    return api.handle(new Request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  };
  const cookieFrom = (res) => (res.headers.get("set-cookie") || "").split(";")[0];
  const demo = cookieFrom(await call("/api/auth/demo", { method: "POST" }));
  const staff = cookieFrom(await call("/api/auth/login", { method: "POST", body: { email: "sari@windbell.example", password: "correct horse battery" } }));
  return { raw, db, call, clock, demo, staff };
}

const publicClaim = (call, answer = "green turtle", ip = "198.51.100.1") =>
  call("/api/public/claim", {
    method: "POST",
    ip,
    body: { candidateId: "WG-204", secretAnswer: answer, claimantName: "Rina Putri", claimantContact: "rina@mail.com", callerOrigin: "http://localhost:8080" },
  });

const newItem = {
  category: "accessory",
  color: "yellow",
  keywords: "umbrella compact",
  foundDate: "2026-12-04",
  challengePrompt: "What word is printed on the strap?",
  secretAnswer: "kiwi",
  staffNotes: "Lobby umbrella stand",
};

test("maskName and maskContact follow the spec's format", () => {
  assert.equal(maskName("Rina Putri"), "R••• P•••");
  assert.equal(maskName("  Ana  "), "A•••");
  assert.equal(maskContact("rina@mail.com"), "r•••@•••.com");
  assert.equal(maskContact("+62 812-3456-7789"), "••••••89");
  assert.equal(maskContact(""), "•••");
});

test("staff routes are 401 without a session", async () => {
  const { call } = await setup();
  for (const path of ["/api/staff/overview", "/api/staff/items", "/api/staff/items/WG-204", "/api/staff/claims", "/media/seed-WG-204"]) {
    assert.equal((await call(path)).status, 401, path);
  }
  assert.equal((await call("/api/staff/items/WG-204/reveal", { method: "POST" })).status, 401);
});

test("staff writes need this venue's own Origin", async () => {
  const { call, demo } = await setup();
  assert.equal((await call("/api/staff/items/WG-204/reveal", { method: "POST", cookie: demo, origin: "http://localhost:8080" })).status, 403);
});

test("overview counts items and today's searches, without search text", async () => {
  const { call, demo } = await setup();
  await call("/api/public/search", { method: "POST", body: { category: "backpack", color: "gray" } });
  await call("/api/public/search", { method: "POST", body: { category: "wallet", color: "pink" } });
  const res = await call("/api/staff/overview", { cookie: demo });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.counts.stored, 6);
  assert.equal(body.searchesToday, 2);
  assert.deepEqual(Object.keys(body.counts).sort(), ["awaiting", "claimed", "handedOver", "locked", "stored"]);
  assert.ok(!JSON.stringify(body).includes("pink"));
  assert.deepEqual(body.nearRetention, []);
});

test("items list filters with bound parameters and pages at most 60", async () => {
  const { db, call, demo } = await setup();
  const all = await (await call("/api/staff/items", { cookie: demo })).json();
  assert.equal(all.total, 6);
  assert.deepEqual(Object.keys(all.items[0]).sort(), ["candidateId", "category", "claimCount", "colors", "foundDate", "isSeed", "photoId", "status", "title"]);
  const backpacks = await (await call("/api/staff/items?category=backpack", { cookie: demo })).json();
  assert.deepEqual(backpacks.items.map((i) => i.candidateId), ["WG-204"]);
  const byText = await (await call("/api/staff/items?q=WG-20", { cookie: demo })).json();
  assert.equal(byText.total, 6);
  const evil = await (await call(`/api/staff/items?q=${encodeURIComponent("'; DROP TABLE items;--")}`, { cookie: demo })).json();
  assert.equal(evil.total, 0);
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM items")).n, 6);
  const page = await (await call("/api/staff/items?limit=999&offset=2", { cookie: demo })).json();
  assert.equal(page.items.length, 4);
  assert.equal((await call("/api/staff/items?status=bogus", { cookie: demo })).status, 400);
});

test("item detail hides the secret until reveal, and reveal is logged", async () => {
  const { raw, call, demo } = await setup();
  const detail = await (await call("/api/staff/items/WG-204", { cookie: demo })).json();
  assert.deepEqual(detail.item.secret, { hidden: true });
  assert.ok(!JSON.stringify(detail).includes("turtle"));
  assert.equal(detail.item.isSeed, true);
  const rev = await (await call("/api/staff/items/WG-204/reveal", { method: "POST", cookie: demo })).json();
  assert.match(rev.secretAnswer, /turtle/);
  const ev = raw.prepare("SELECT kind, staff_id, candidate_id FROM events WHERE kind = 'reveal'").all();
  assert.deepEqual(ev.map((e) => ({ ...e })), [{ kind: "reveal", staff_id: "demo", candidate_id: "WG-204" }]);
  assert.equal((await call("/api/staff/items/WG-999", { cookie: demo })).status, 404);
});

test("unlock clears a seed visitor lockout", async () => {
  const { call, demo } = await setup();
  for (let i = 0; i < 3; i += 1) await publicClaim(call, "red fox");
  assert.equal((await (await publicClaim(call)).json()).locked, true);
  const detail = await (await call("/api/staff/items/WG-204", { cookie: demo })).json();
  assert.equal(detail.item.attempts[0].locked, true);
  assert.equal(detail.item.attempts[0].who, "Traveler 1");
  assert.equal((await call("/api/staff/items/WG-204/unlock", { method: "POST", cookie: demo })).status, 200);
  assert.equal((await (await publicClaim(call)).json()).ok, true);
});

test("intake refuses a non-WebP photo and a 201 KB photo", async () => {
  const { call, demo } = await setup();
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]).toString("base64");
  const a = await call("/api/staff/items", { method: "POST", cookie: demo, body: { ...newItem, photo: { mime: "image/webp", base64: png, width: 10, height: 10 } } });
  assert.equal(a.status, 400);
  assert.equal((await a.json()).field, "photo");
  const b = await call("/api/staff/items", { method: "POST", cookie: demo, body: { ...newItem, photo: { mime: "image/webp", base64: webp(201 * 1024), width: 10, height: 10 } } });
  assert.equal(b.status, 400);
  assert.equal((await b.json()).field, "photo");
  const c = await call("/api/staff/items", { method: "POST", cookie: demo, body: { ...newItem, challengePrompt: "short" } });
  assert.equal((await c.json()).field, "challengePrompt");
});

test("intake item is searchable via /api/public/search immediately, with its photo private", async () => {
  const { call, demo } = await setup();
  const res = await call("/api/staff/items", { method: "POST", cookie: demo, body: { ...newItem, photo: { mime: "image/webp", base64: webp(2048), width: 40, height: 30 } } });
  assert.equal(res.status, 200);
  const { item } = await res.json();
  assert.equal(item.candidateId, "WG-210");
  const search = await (await call("/api/public/search", { method: "POST", body: { category: "accessory", color: "yellow" } })).json();
  assert.deepEqual(search.candidates.map((c) => c.candidateId), ["WG-210"]);
  const media = await call(`/media/${item.photoId}`, { cookie: demo });
  assert.equal(media.status, 200);
  assert.equal(media.headers.get("content-type"), "image/webp");
  assert.equal(media.headers.get("cache-control"), "private, max-age=3600");
  assert.equal((await media.arrayBuffer()).byteLength, 2048);
  assert.equal((await call(`/media/${item.photoId}`)).status, 401);
  assert.equal((await call("/media/nope", { cookie: demo })).status, 404);
  assert.equal((await call("/media/%E0%A4%A", { cookie: demo })).status, 404, "a malformed escape is not found, not a 503");
});

test("handover sets status handed_over for a staff item", async () => {
  const { call, demo } = await setup();
  const { item } = await (await call("/api/staff/items", { method: "POST", cookie: demo, body: newItem })).json();
  const claim = await (await call("/api/staff/claims", { method: "POST", cookie: demo, body: { candidateId: item.candidateId, secretAnswer: "kiwi", claimantName: "Ana Lee", claimantContact: "ana@example.org" } })).json();
  assert.equal(claim.ok, true);
  const done = await call(`/api/staff/items/${item.candidateId}/handover`, { method: "POST", cookie: demo, body: { claimCode: claim.publicReceipt.claimCode } });
  assert.equal(done.status, 200);
  const detail = await (await call(`/api/staff/items/${item.candidateId}`, { cookie: demo })).json();
  assert.equal(detail.item.status, "handed_over");
  assert.ok(detail.item.claims[0].handedOverAt);
  const again = await call(`/api/staff/items/${item.candidateId}/handover`, { method: "POST", cookie: demo, body: { claimCode: claim.publicReceipt.claimCode } });
  assert.equal(again.status, 409);
});

test("desk claim records caller_origin desk:<id>", async () => {
  const { raw, call, staff } = await setup();
  const res = await call("/api/staff/claims", { method: "POST", cookie: staff, body: { candidateId: "WG-204", secretAnswer: "green turtle", claimantName: "Ana Lee", claimantContact: "ana@example.org" } });
  assert.equal(res.status, 200);
  assert.equal(raw.prepare("SELECT caller_origin FROM claims WHERE is_seed = 0").get().caller_origin, "desk:s1");
});

test("demo session never sees unmasked claimant details", async () => {
  const { call, demo, staff } = await setup();
  await publicClaim(call);
  const list = JSON.stringify(await (await call("/api/staff/claims", { cookie: demo })).json());
  const detail = JSON.stringify(await (await call("/api/staff/items/WG-204", { cookie: demo })).json());
  const overview = JSON.stringify(await (await call("/api/staff/overview", { cookie: demo })).json());
  for (const text of [list, detail, overview]) {
    assert.ok(!text.includes("Rina"), "name masked");
    assert.ok(!text.includes("rina@mail.com"), "contact masked");
  }
  assert.ok(list.includes("R••• P•••"));
  for (const claim of SEED.claims) {
    assert.ok(!list.includes(claim.claimantName) && !list.includes(claim.claimantContact), `${claim.claimCode} is masked too`);
  }
  assert.ok(list.includes("S••• P•••"), "sample claims show the same masking");
  const full = JSON.stringify(await (await call("/api/staff/claims", { cookie: staff })).json());
  assert.ok(full.includes("Rina Putri") && full.includes("rina@mail.com"), "a real staff account sees full details");
  assert.ok(full.includes(SEED.claims[0].claimantName), "and the sample claims too");
});

test("reset keeps seed items and removes demo-created items and public claims", async () => {
  const { db, call, demo, staff } = await setup();
  await call("/api/staff/items", { method: "POST", cookie: demo, body: { ...newItem, photo: { mime: "image/webp", base64: webp(512), width: 1, height: 1 } } });
  await call("/api/staff/items", { method: "POST", cookie: staff, body: { ...newItem, color: "red" } });
  await publicClaim(call);
  await publicClaim(call, "red fox", "198.51.100.77");
  assert.equal((await call("/api/staff/demo/reset", { method: "POST", cookie: staff })).status, 403);
  const res = await call("/api/staff/demo/reset", { method: "POST", cookie: demo });
  assert.equal(res.status, 200);
  const n = async (sql) => (await db.first(sql)).n;
  assert.equal(await n("SELECT COUNT(*) AS n FROM items WHERE is_seed = 1"), 6);
  assert.equal(await n("SELECT COUNT(*) AS n FROM items WHERE is_seed = 0"), 1, "the real staff member's item stays");
  assert.equal(await n("SELECT COUNT(*) AS n FROM photos"), 0);
  assert.equal(await n("SELECT COUNT(*) AS n FROM claims WHERE is_seed = 0"), 0);
  assert.equal(await n("SELECT COUNT(*) AS n FROM claims WHERE is_seed = 1"), SEED.claims.length);
  assert.equal(await n("SELECT COUNT(*) AS n FROM claim_attempts"), 0);
  assert.equal(await n("SELECT COUNT(*) AS n FROM staff"), 2);
});

test("auto-reset runs once 24h after last_reset_at", async () => {
  const { db, call, clock, demo } = await setup();
  await publicClaim(call);
  clock.t += 23 * HOUR;
  await call("/api/public/info");
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM claims WHERE is_seed = 0")).n, 1);
  clock.t += 1 * HOUR + 1;
  await call("/api/public/info");
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM claims WHERE is_seed = 0")).n, 0);
  assert.equal(Number((await db.first("SELECT value FROM meta WHERE key = 'last_reset_at'")).value), clock.t);
  assert.equal((await call("/api/auth/me", { cookie: demo })).status, 401, "8 hours have passed, but sessions are not touched by reset");
});

/** Every sample item's picture, as the worker gets them. */
const samplePhotos = () => new Map(SEED.items.map((i) => [i.photo, new Uint8Array(Buffer.from(webp(256), "base64"))]));
const sampleRows = (db) => db.all("SELECT candidate_id, title, staff_notes, photo_id FROM items WHERE is_seed = 1 ORDER BY candidate_id");

async function editSamples(call, cookie) {
  const photo = { mime: "image/webp", base64: webp(1024), width: 4, height: 3 };
  const first = await (await call("/api/staff/items/WG-204/edit", { method: "POST", cookie, body: { title: "Changed", staffNotes: "Changed", photo } })).json();
  await call("/api/staff/items/WG-205/edit", { method: "POST", cookie, body: { removePhoto: true } });
  return first.item.photoId;
}

test("a demo reset gives sample items their own title, notes and picture back", async () => {
  const { db, call, demo, staff } = await setup({ photos: samplePhotos() });
  const before = await sampleRows(db);
  assert.equal(before[0].photo_id, "seed-WG-204");
  const own = await (await call("/api/staff/items", { method: "POST", cookie: staff, body: { ...newItem, photo: { mime: "image/webp", base64: webp(512), width: 1, height: 1 } } })).json();
  const uploaded = await editSamples(call, demo);
  assert.equal((await call(`/media/${uploaded}`, { cookie: demo })).status, 200);
  assert.equal((await call("/api/staff/demo/reset", { method: "POST", cookie: demo })).status, 200);
  assert.deepEqual(await sampleRows(db), before);
  assert.equal((await call(`/media/${uploaded}`, { cookie: demo })).status, 404, "the uploaded photo is deleted");
  for (const id of ["WG-204", "WG-205"]) assert.equal((await call(`/media/seed-${id}`, { cookie: demo })).status, 200, id);
  const { n } = await db.first("SELECT COUNT(*) AS n FROM photos");
  assert.equal(n, SEED.items.length + 1, "the samples plus the real staff member's own photo");
  assert.ok(own.ok);
});

test("the daily reset restores sample items too", async () => {
  const { db, call, clock, demo } = await setup({ photos: samplePhotos() });
  const before = await sampleRows(db);
  await editSamples(call, demo);
  clock.t += 24 * HOUR + 1;
  await call("/api/public/info");
  assert.deepEqual(await sampleRows(db), before);
});

test("a reset without picture files removes an upload and leaves no broken photo", async () => {
  const { db, call, demo } = await setup();
  await editSamples(call, demo);
  await call("/api/staff/demo/reset", { method: "POST", cookie: demo });
  assert.equal((await sampleRows(db))[0].photo_id, null);
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM photos")).n, 0);
});

test("media is private and has the stored mime", async () => {
  const { db, call, demo } = await setup();
  await db.run("INSERT INTO photos (id, mime, bytes, width, height, is_seed, created_at) VALUES ('p1', 'image/webp', ?, 1, 1, 0, 0)", new Uint8Array([1, 2, 3]));
  const res = await call("/media/p1", { cookie: demo });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Array.from(new Uint8Array(await res.arrayBuffer())), [1, 2, 3]);
});

test("the demo account cannot reveal, unlock, hand over or read notes on a real staff member's item", async () => {
  const { call, demo, staff } = await setup();
  const { item } = await (await call("/api/staff/items", { method: "POST", cookie: staff, body: { ...newItem, color: "red" } })).json();
  const id = item.candidateId;
  const claim = await (await call("/api/staff/claims", { method: "POST", cookie: staff, body: { candidateId: id, secretAnswer: "kiwi", claimantName: "Ana Lee", claimantContact: "ana@example.org" } })).json();
  assert.equal(claim.ok, true);
  for (const [action, body] of [["reveal"], ["unlock"], ["handover", { claimCode: claim.publicReceipt.claimCode }]]) {
    const res = await call(`/api/staff/items/${id}/${action}`, { method: "POST", cookie: demo, body });
    assert.equal(res.status, 403, action);
    const out = await res.json();
    assert.equal(out.ok, false);
    assert.ok(!JSON.stringify(out).includes("kiwi"), `${action} leaks nothing`);
  }
  const desk = await call("/api/staff/claims", { method: "POST", cookie: demo, body: { candidateId: id, secretAnswer: "kiwi", claimantName: "Ana Lee", claimantContact: "ana@example.org" } });
  assert.equal(desk.status, 403, "no desk claims on a real item from the demo account");
  const detail = await (await call(`/api/staff/items/${id}`, { cookie: demo })).json();
  assert.equal(detail.item.staffNotes, null, "staff notes hidden from demo on a real item");
  assert.equal((await (await call(`/api/staff/items/${id}`, { cookie: staff })).json()).item.staffNotes, newItem.staffNotes);
  assert.equal((await call("/api/staff/items/WG-204/reveal", { method: "POST", cookie: demo })).status, 200, "sample items stay open to demo");
  const own = await (await call("/api/staff/items", { method: "POST", cookie: demo, body: newItem })).json();
  assert.equal((await call(`/api/staff/items/${own.item.candidateId}/reveal`, { method: "POST", cookie: demo })).status, 200, "demo-created items too");
});

test("a demo reset never touches a real item's claims, status or audit trail", async () => {
  const { db, call, demo, staff } = await setup();
  const { item } = await (await call("/api/staff/items", { method: "POST", cookie: staff, body: { ...newItem, color: "red" } })).json();
  const id = item.candidateId;
  await call(`/api/staff/items/${id}/reveal`, { method: "POST", cookie: staff });
  const online = await (await call("/api/public/claim", {
    method: "POST",
    ip: "198.51.100.5",
    body: { candidateId: id, secretAnswer: "kiwi", claimantName: "Rina Putri", claimantContact: "rina@mail.com", callerOrigin: "http://localhost:8080" },
  })).json();
  assert.equal(online.ok, true);
  await publicClaim(call);
  assert.equal((await call("/api/staff/demo/reset", { method: "POST", cookie: demo })).status, 200);
  const n = async (sql, ...p) => (await db.first(sql, ...p)).n;
  assert.equal(await n("SELECT COUNT(*) AS n FROM claims WHERE candidate_id = ?", id), 1, "the traveler's real claim stays");
  assert.equal((await db.first("SELECT status FROM items WHERE candidate_id = ?", id)).status, "claimed");
  assert.equal(await n("SELECT COUNT(*) AS n FROM events WHERE kind = 'reveal' AND staff_id = 's1'"), 1, "the real reveal stays logged");
  assert.equal(await n("SELECT COUNT(*) AS n FROM claims WHERE candidate_id = 'WG-204' AND is_seed = 0"), 0, "demo claims on sample items still go");
});

test("edit changes the title and staff notes, logs it, and never touches what search reads", async () => {
  const { db, call, demo } = await setup();
  const before = await db.first("SELECT category, colors, keywords, found_date, secret_groups, challenge_prompt FROM items WHERE candidate_id = 'WG-204'");
  const res = await call("/api/staff/items/WG-204/edit", {
    method: "POST",
    cookie: demo,
    body: { title: "  Gray canvas backpack (laptop)  ", staffNotes: "Shelf C1", category: "electronics", color: "red", foundDate: "2026-11-01", secretAnswer: "x" },
  });
  assert.equal(res.status, 200);
  const out = await res.json();
  assert.equal(out.ok, true);
  assert.equal(out.item.title, "Gray canvas backpack (laptop)");
  const after = await db.first("SELECT title, staff_notes, category, colors, keywords, found_date, secret_groups, challenge_prompt FROM items WHERE candidate_id = 'WG-204'");
  assert.equal(after.title, "Gray canvas backpack (laptop)");
  assert.equal(after.staff_notes, "Shelf C1");
  for (const k of Object.keys(before)) assert.equal(after[k], before[k], `${k} unchanged`);
  const search = await (await call("/api/public/search", { method: "POST", body: { category: "backpack", color: "gray", date: "2026-12-02" } })).json();
  assert.ok(search.candidates.some((c) => c.candidateId === "WG-204"), "the judges' scenario still finds WG-204");
  const detail = await (await call("/api/staff/items/WG-204", { cookie: demo })).json();
  assert.equal(detail.item.history[0].kind, "edit");
});

test("edit leaves a field alone when the body leaves it out, and refuses an empty title", async () => {
  const { db, call, staff } = await setup();
  const was = (await db.first("SELECT staff_notes FROM items WHERE candidate_id = 'WG-204'")).staff_notes;
  assert.equal((await call("/api/staff/items/WG-204/edit", { method: "POST", cookie: staff, body: { title: "Backpack" } })).status, 200);
  assert.equal((await db.first("SELECT staff_notes FROM items WHERE candidate_id = 'WG-204'")).staff_notes, was);
  const empty = await call("/api/staff/items/WG-204/edit", { method: "POST", cookie: staff, body: { title: "   " } });
  assert.equal(empty.status, 400);
  assert.equal((await empty.json()).field, "title");
  assert.equal((await call("/api/staff/items/WG-999/edit", { method: "POST", cookie: staff, body: { title: "X" } })).status, 404);
});

test("edit replaces or removes the photo; the old photo is gone and the new one stays private", async () => {
  const { db, call, demo } = await setup();
  const first = await (await call("/api/staff/items/WG-204/edit", { method: "POST", cookie: demo, body: { photo: { mime: "image/webp", base64: webp(1024), width: 4, height: 3 } } })).json();
  assert.equal(first.ok, true);
  const p1 = first.item.photoId;
  assert.ok(p1);
  assert.equal((await call(`/media/${p1}`, { cookie: demo })).status, 200);
  assert.equal((await call(`/media/${p1}`)).status, 401);
  const second = await (await call("/api/staff/items/WG-204/edit", { method: "POST", cookie: demo, body: { photo: { mime: "image/webp", base64: webp(2048), width: 4, height: 3 } } })).json();
  assert.notEqual(second.item.photoId, p1);
  assert.equal((await call(`/media/${p1}`, { cookie: demo })).status, 404, "the replaced photo is deleted");
  const bad = await call("/api/staff/items/WG-204/edit", { method: "POST", cookie: demo, body: { photo: { mime: "image/png", base64: "AAAA" } } });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).field, "photo");
  const removed = await (await call("/api/staff/items/WG-204/edit", { method: "POST", cookie: demo, body: { removePhoto: true } })).json();
  assert.equal(removed.item.photoId, null);
  assert.equal((await db.first("SELECT COUNT(*) AS n FROM photos")).n, 0);
});

test("every account, demo included, can edit any item", async () => {
  const { call, demo, staff } = await setup();
  const { item } = await (await call("/api/staff/items", { method: "POST", cookie: staff, body: { ...newItem, color: "red" } })).json();
  const res = await call(`/api/staff/items/${item.candidateId}/edit`, { method: "POST", cookie: demo, body: { title: "Red umbrella" } });
  assert.equal(res.status, 200);
  assert.equal((await (await call(`/api/staff/items/${item.candidateId}`, { cookie: staff })).json()).item.staffNotes, newItem.staffNotes, "demo cannot see or blank the hidden notes by leaving them out");
});

test("a sample item shows its latest claim's status in the console, and stays claimable for everyone", async () => {
  const { call, demo } = await setup();
  const status = async () => (await (await call("/api/staff/items/WG-204", { cookie: demo })).json()).item.status;
  const listed = async (q = "") => (await (await call(`/api/staff/items?q=WG-204${q}`, { cookie: demo })).json()).items.map((i) => `${i.candidateId}:${i.status}`);
  const stored0 = (await (await call("/api/staff/overview", { cookie: demo })).json()).counts.stored;
  assert.equal(await status(), "stored");
  const desk = await (await call("/api/staff/claims", { method: "POST", cookie: demo, body: { candidateId: "WG-204", secretAnswer: "green turtle", claimantName: "Ana Lee", claimantContact: "ana@example.org" } })).json();
  assert.equal(desk.ok, true);
  assert.equal(await status(), "claimed");
  assert.deepEqual(await listed(), ["WG-204:claimed"]);
  assert.deepEqual(await listed("&status=claimed"), ["WG-204:claimed"]);
  assert.deepEqual(await listed("&status=stored"), []);
  assert.equal((await (await call("/api/staff/overview", { cookie: demo })).json()).counts.stored, stored0 - 1);
  await call("/api/staff/items/WG-204/handover", { method: "POST", cookie: demo, body: { claimCode: desk.publicReceipt.claimCode } });
  assert.equal(await status(), "handed_over");
  const detail = (await (await call("/api/staff/items/WG-204", { cookie: demo })).json()).item;
  assert.equal(detail.isSeed, true);
  const search = await (await call("/api/public/search", { method: "POST", body: { category: "backpack", color: "gray", date: "2026-12-02" } })).json();
  assert.ok(search.candidates.some((c) => c.candidateId === "WG-204"), "still found by Blanc");
  assert.equal((await (await publicClaim(call)).json()).ok, true, "still claimable online");
  assert.equal(await status(), "claimed", "the latest claim decides");
  await call("/api/staff/demo/reset", { method: "POST", cookie: demo });
  assert.equal(await status(), "stored", "a demo reset puts it back");
});

test("parallel intakes each get their own candidate ID instead of a 503", async () => {
  const { call, demo } = await setup({ latencyMs: 3 });
  const results = await Promise.all(
    [1, 2, 3].map(() => call("/api/staff/items", { method: "POST", cookie: demo, body: newItem }))
  );
  assert.deepEqual(results.map((r) => r.status), [200, 200, 200]);
  const ids = await Promise.all(results.map(async (r) => (await r.json()).item.candidateId));
  assert.equal(new Set(ids).size, 3, `distinct IDs: ${ids.join(", ")}`);
});
