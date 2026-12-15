// Staff sign-in for a venue vault: PBKDF2-SHA256 password hashes, server sessions, one cookie.
//
// - Passwords: "pbkdf2-sha256$<iterations>$<salt b64>$<hash b64>", 16-byte salt, 32-byte hash.
// - Sessions: a random 32-byte token in the cookie; only its SHA-256 is stored. 8 hours.
// - Cookie: __Host-staff (HttpOnly, Secure, SameSite=Strict, Path=/) on https; on plain-http
//   loopback in local dev, "staff" without Secure (browsers refuse __Host- without it).
// - The demo account (is_demo = 1, no password) is entered only through POST /api/auth/demo.

import { allowStored, refuse, json, readJson, sameOrigin, sha256Hex, visitorKey } from "./http.mjs";
import { readMeta } from "./schema.mjs";

/** Workers allow at most 100 000 PBKDF2 iterations. Set from the deploy spike (plan Task 1). */
export const PBKDF2_ITERATIONS = 100_000;
export const SESSION_MS = 8 * 60 * 60 * 1000;
const LOGIN_FAILURES = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const WRONG = "Email or password is incorrect.";
const AUTH_BODY_BYTES = 2 * 1024;

const enc = new TextEncoder();
// Checked when the email is unknown or is the passwordless demo row, so every refused sign-in runs one full
// PBKDF2 and the response time does not tell which staff emails exist. It never matches: its hash is all zeros.
const DECOY_HASH = `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${"A".repeat(22)}==$${"A".repeat(43)}=`;

function b64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function unb64(text) {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function b64url(bytes) {
  return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", enc.encode(String(password)), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}

export async function hashPassword(password, { iterations = PBKDF2_ITERATIONS, salt } = {}) {
  const s = salt || crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${iterations}$${b64(s)}$${b64(await derive(password, s, iterations))}`;
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function verifyPassword(password, stored) {
  if (typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256") return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 100_000) return false;
  try {
    const expected = unb64(parts[3]);
    return sameBytes(await derive(password, unb64(parts[2]), iterations), expected);
  } catch {
    return false;
  }
}

export function cookieName(request) {
  return new URL(request.url).protocol === "https:" ? "__Host-staff" : "staff";
}

function cookieFlags(request) {
  return new URL(request.url).protocol === "https:" ? "Path=/; HttpOnly; Secure; SameSite=Strict" : "Path=/; HttpOnly; SameSite=Strict";
}

export function sessionCookie(request, token) {
  return `${cookieName(request)}=${token}; ${cookieFlags(request)}; Max-Age=${SESSION_MS / 1000}`;
}

export function clearedCookie(request) {
  return `${cookieName(request)}=; ${cookieFlags(request)}; Max-Age=0`;
}

function readToken(request) {
  const name = cookieName(request);
  for (const part of (request.headers.get("Cookie") || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) {
      const v = part.slice(i + 1).trim();
      return /^[A-Za-z0-9_-]{43}$/.test(v) ? v : "";
    }
  }
  return "";
}

export async function createSession(db, staffId, now) {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const t = now();
  await db.run(
    "DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions WHERE expires_at <= ? LIMIT 50)",
    t
  );
  await db.run(
    "INSERT INTO sessions (token_hash, staff_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
    await sha256Hex(token), staffId, t + SESSION_MS, t
  );
  return token;
}

/** @returns {Promise<{ staffId: string, displayName: string, isDemo: boolean, tokenHash: string } | null>} */
export async function readSession(db, request, now) {
  const token = readToken(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await db.first(
    `SELECT s.staff_id, s.expires_at, st.display_name, st.is_demo FROM sessions s
       JOIN staff st ON st.id = s.staff_id WHERE s.token_hash = ?`,
    tokenHash
  );
  if (!row || Number(row.expires_at) <= now()) return null;
  return { staffId: row.staff_id, displayName: row.display_name, isDemo: row.is_demo === 1, tokenHash };
}

/** For staff routes: the session, or a 401 Response. */
export async function requireStaff(ctx) {
  const session = await readSession(ctx.db, ctx.request, ctx.now);
  return session || refuse(401, "Sign in to continue.");
}

function signedInBody(row) {
  return { ok: true, displayName: row.display_name, isDemo: row.is_demo === 1 };
}

/** Routes under /api/auth/. Returns a Response. */
export async function authRoute(ctx) {
  const { request, url, method, db, now } = ctx;
  const sub = url.pathname.slice("/api/auth/".length);

  if (sub === "me") {
    if (method !== "GET") return refuse(405, "This method is not allowed here.");
    const session = await readSession(db, request, now);
    return session ? json(200, { ok: true, displayName: session.displayName, isDemo: session.isDemo }) : refuse(401, "Sign in to continue.");
  }
  if (!["demo", "login", "logout"].includes(sub)) return refuse(404, "Not found.");
  if (method !== "POST") return refuse(405, "This method is not allowed here.");
  if (!sameOrigin(request)) return refuse(403, "This vault only answers its own pages.");

  if (sub === "logout") {
    const session = await readSession(db, request, now);
    if (session) await db.run("DELETE FROM sessions WHERE token_hash = ?", session.tokenHash);
    return json(200, { ok: true }, { "Set-Cookie": clearedCookie(request) });
  }

  if (sub === "demo") {
    const demo = await db.first("SELECT id, display_name, is_demo FROM staff WHERE is_demo = 1 ORDER BY id LIMIT 1");
    if (!demo) return refuse(503, "The demo account is not set up on this venue.");
    const token = await createSession(db, demo.id, now);
    return json(200, signedInBody(demo), { "Set-Cookie": sessionCookie(request, token) });
  }

  // login
  const body = await readJson(request, AUTH_BODY_BYTES);
  if (!body.ok) return body.response;
  const email = typeof body.value?.email === "string" ? body.value.email.trim().toLowerCase() : "";
  const password = typeof body.value?.password === "string" ? body.value.password : "";
  const limitKey = `login:${await visitorKey(request, (await readMeta(db, "visitor_salt")) || "")}`;
  // Count the attempt atomically before the password hash runs, so parallel tries cannot all pass the
  // check and each costs a full PBKDF2 run. A successful sign-in gives its attempt back.
  if (!(await allowStored(db, limitKey, { max: LOGIN_FAILURES, windowMs: LOGIN_WINDOW_MS, now }))) {
    return refuse(429, "Too many sign-in attempts. Wait 15 minutes and try again.");
  }
  const row = email ? await db.first("SELECT id, display_name, password_hash, is_demo FROM staff WHERE email = ?", email) : null;
  const real = Boolean(row) && row.is_demo !== 1 && typeof row.password_hash === "string";
  const matched = await verifyPassword(password, real ? row.password_hash : DECOY_HASH);
  const ok = real && matched;
  if (!ok) return refuse(401, WRONG);
  const windowStart = Math.floor(now() / LOGIN_WINDOW_MS) * LOGIN_WINDOW_MS;
  await db.run("UPDATE rate_limits SET count = MAX(count - 1, 0) WHERE key = ? AND window_start = ?", limitKey, windowStart);
  const token = await createSession(db, row.id, now);
  return json(200, signedInBody(row), { "Set-Cookie": sessionCookie(request, token) });
}
