import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createSqliteDb } from "../../shared/server/vault/db.mjs";
import { ensureVault } from "../../shared/server/vault/schema.mjs";
import { createVaultApi } from "../../shared/server/vault/vault-api.mjs";
import { hashPassword, verifyPassword, PBKDF2_ITERATIONS } from "../../shared/server/vault/auth.mjs";
import { SEED } from "../../db/seed/larkspur.mjs";
import { VENUE_CONFIG } from "../../sites/larkspur-air/venue-config.js";

const T0 = Date.parse("2026-12-05T10:00:00Z");

async function setup({ origin = "http://[::1]:8082", clock = { t: T0 } } = {}) {
  const raw = new DatabaseSync(":memory:");
  const db = createSqliteDb(raw);
  const now = () => clock.t;
  await ensureVault(db, { seed: SEED, now });
  const hash = await hashPassword("correct horse battery", { iterations: 1000 });
  await db.run("INSERT INTO staff (id, email, display_name, password_hash, is_demo, created_at) VALUES ('s1', 'dimas@larkspur.example', 'Dimas', ?, 0, ?)", hash, T0);
  const api = createVaultApi({ db, config: VENUE_CONFIG, seed: SEED, now });
  const call = (path, { method = "GET", body, cookie, ip = "203.0.113.9", sendOrigin = true } = {}) => {
    const headers = new Headers({ "X-Blanc-Client-IP": ip });
    if (sendOrigin && method !== "GET") headers.set("Origin", origin);
    if (cookie) headers.set("Cookie", cookie);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    return api.handle(new Request(`${origin}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  };
  return { raw, db, call, clock };
}

function cookieOf(res) {
  return (res.headers.get("set-cookie") || "").split(";")[0];
}

test("hash then verify round-trips; wrong password false; malformed hash false", async () => {
  const stored = await hashPassword("s3cret-passphrase", { iterations: 1000 });
  assert.match(stored, /^pbkdf2-sha256\$1000\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  assert.equal(await verifyPassword("s3cret-passphrase", stored), true);
  assert.equal(await verifyPassword("s3cret-passphrasE", stored), false);
  for (const bad of [null, "", "plain", "pbkdf2-sha256$x$y$z", "md5$1$a$b"]) assert.equal(await verifyPassword("x", bad), false, String(bad));
  assert.ok(PBKDF2_ITERATIONS >= 10000 && PBKDF2_ITERATIONS <= 100000);
});

test("demo sign-in sets an HttpOnly SameSite=Strict cookie on http loopback", async () => {
  const { call } = await setup();
  const res = await call("/api/auth/demo", { method: "POST" });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, displayName: "Demo desk agent", isDemo: true });
  const set = res.headers.get("set-cookie");
  assert.match(set, /^staff=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=28800$/);
  assert.doesNotMatch(set, /Secure/);
});

test("on https the cookie is __Host-staff and Secure", async () => {
  const { call } = await setup({ origin: "https://larkspur-air.pages.dev" });
  const res = await call("/api/auth/demo", { method: "POST" });
  assert.match(res.headers.get("set-cookie"), /^__Host-staff=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800$/);
  const me = await call("/api/auth/me", { cookie: cookieOf(res) });
  assert.equal(me.status, 200);
  // The plain-http cookie name is not accepted on https.
  const wrongName = await call("/api/auth/me", { cookie: cookieOf(res).replace("__Host-staff", "staff") });
  assert.equal(wrongName.status, 401);
});

test("auth writes need this venue's own Origin", async () => {
  const { call } = await setup();
  assert.equal((await call("/api/auth/demo", { method: "POST", sendOrigin: false })).status, 403);
});

test("password sign-in works for a staff account and me reports it", async () => {
  const { call } = await setup();
  const res = await call("/api/auth/login", { method: "POST", body: { email: "Dimas@Larkspur.example ", password: "correct horse battery" } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, displayName: "Dimas", isDemo: false });
  const me = await (await call("/api/auth/me", { cookie: cookieOf(res) })).json();
  assert.deepEqual(me, { ok: true, displayName: "Dimas", isDemo: false });
});

test("login refuses the demo row and unknown emails with the same message", async () => {
  const { call } = await setup();
  const messages = [];
  for (const body of [
    { email: "demo@larkspur.example", password: "" },
    { email: "demo@larkspur.example", password: "anything" },
    { email: "nobody@larkspur.example", password: "correct horse battery" },
    { email: "dimas@larkspur.example", password: "wrong" },
  ]) {
    const res = await call("/api/auth/login", { method: "POST", body });
    assert.equal(res.status, 401);
    messages.push((await res.json()).reason);
  }
  assert.deepEqual(new Set(messages), new Set(["Email or password is incorrect."]));
});

test("6th failed login in 15 minutes is 429", async () => {
  const { call, clock } = await setup();
  const bad = { email: "dimas@larkspur.example", password: "wrong" };
  for (let i = 0; i < 5; i += 1) assert.equal((await call("/api/auth/login", { method: "POST", body: bad })).status, 401);
  assert.equal((await call("/api/auth/login", { method: "POST", body: bad })).status, 429);
  const good = { email: "dimas@larkspur.example", password: "correct horse battery" };
  assert.equal((await call("/api/auth/login", { method: "POST", body: good })).status, 429, "still limited, even with the right password");
  clock.t += 15 * 60_000;
  assert.equal((await call("/api/auth/login", { method: "POST", body: good })).status, 200);
});

test("session expires after 8 hours", async () => {
  const { call, clock } = await setup();
  const cookie = cookieOf(await call("/api/auth/demo", { method: "POST" }));
  clock.t += 8 * 3600_000 - 1;
  assert.equal((await call("/api/auth/me", { cookie })).status, 200);
  clock.t += 2;
  const res = await call("/api/auth/me", { cookie });
  assert.equal(res.status, 401);
  assert.equal((await res.json()).reason, "Sign in to continue.");
});

test("only the SHA-256 of the token is stored", async () => {
  const { raw, call } = await setup();
  const token = cookieOf(await call("/api/auth/demo", { method: "POST" })).split("=")[1];
  const rows = raw.prepare("SELECT * FROM sessions").all();
  assert.equal(rows.length, 1);
  assert.ok(!JSON.stringify(rows).includes(token));
  assert.match(rows[0].token_hash, /^[0-9a-f]{64}$/);
});

test("logout invalidates the session and clears the cookie", async () => {
  const { raw, call } = await setup();
  const cookie = cookieOf(await call("/api/auth/demo", { method: "POST" }));
  const out = await call("/api/auth/logout", { method: "POST", cookie });
  assert.equal(out.status, 200);
  assert.match(out.headers.get("set-cookie"), /^staff=; Path=\/; HttpOnly; SameSite=Strict; Max-Age=0$/);
  assert.equal((await call("/api/auth/me", { cookie })).status, 401);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM sessions").get().n, 0);
});

test("a forged or unknown token is 401", async () => {
  const { call } = await setup();
  assert.equal((await call("/api/auth/me", { cookie: "staff=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" })).status, 401);
  assert.equal((await call("/api/auth/me")).status, 401);
});

test("parallel sign-in attempts cannot get past the five-failure limit", async () => {
  const { call } = await setup();
  const bad = { email: "dimas@larkspur.example", password: "wrong" };
  const statuses = (await Promise.all(Array.from({ length: 10 }, () => call("/api/auth/login", { method: "POST", body: bad })))).map((r) => r.status);
  assert.equal(statuses.filter((s) => s === 401).length, 5, statuses.join(","));
  assert.equal(statuses.filter((s) => s === 429).length, 5);
});

test("an unknown email costs the same password hash as a known one, so timing does not reveal staff emails", async () => {
  const { call } = await setup();
  const subtle = globalThis.crypto.subtle;
  const original = subtle.deriveBits;
  let runs = 0;
  subtle.deriveBits = function (...args) {
    runs += 1;
    return original.apply(this, args);
  };
  try {
    runs = 0;
    await call("/api/auth/login", { method: "POST", body: { email: "dimas@larkspur.example", password: "wrong" }, ip: "198.51.100.1" });
    const known = runs;
    runs = 0;
    await call("/api/auth/login", { method: "POST", body: { email: "nobody@larkspur.example", password: "wrong" }, ip: "198.51.100.2" });
    const unknown = runs;
    runs = 0;
    await call("/api/auth/login", { method: "POST", body: { email: "demo@larkspur.example", password: "x" }, ip: "198.51.100.3" });
    assert.equal(known, 1);
    assert.equal(unknown, 1, "unknown email still runs PBKDF2 once");
    assert.equal(runs, 1, "the passwordless demo row still runs PBKDF2 once");
  } finally {
    subtle.deriveBits = original;
  }
});
