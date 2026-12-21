// Staff routes for a venue vault (session required): overview, catalog, item actions, intake,
// claims, desk claims, demo reset and private media. Every POST also needs this venue's Origin.
//
// Demo rules (spec §7.4): a demo session sees every claimant's details masked, samples included; only demo
// sessions may reset; the same reset runs by itself 24 hours after the last one.

import { ITEM_CATEGORIES } from "../../protocol/schema.js";
import { normalizeText } from "../../protocol/vault-engine.js";
import { json, readJson, refuse, sameOrigin } from "./http.mjs";
import { readMeta, seedRestoreStatements } from "./schema.mjs";
import { toBytes } from "./db.mjs";

const DAY_MS = 86_400_000;
const RESET_EVERY_MS = DAY_MS;
const INTAKE_BODY_BYTES = 300 * 1024;
const MAX_PHOTO_BYTES = 200 * 1024;
const STATUSES = ["stored", "claimed", "handed_over", "expired"];
const DOT = "•••";

// ---------------------------------------------------------------- masking

/** "Rina Putri" -> "R••• P•••" */
export function maskName(name) {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  return words.length ? words.map((w) => `${w[0]}${DOT}`).join(" ") : DOT;
}

/** "rina@mail.com" -> "r•••@•••.com"; "+62 812-3456-7789" -> "••••••89" */
export function maskContact(contact) {
  const text = String(contact || "").trim();
  if (!text) return DOT;
  const at = text.indexOf("@");
  if (at > 0) {
    const domain = text.slice(at + 1);
    const dot = domain.lastIndexOf(".");
    return `${text[0]}${DOT}@${DOT}${dot >= 0 ? domain.slice(dot) : ""}`;
  }
  const digits = text.replace(/\D/g, "");
  return `••••••${digits.slice(-2)}`;
}

// ---------------------------------------------------------------- helpers

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function parseJson(text, fallback) {
  try {
    return JSON.parse(text) ?? fallback;
  } catch {
    return fallback;
  }
}

function isCalendarDate(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || ""));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** Last day an item may still be claimed: found date + retentionDays. */
function retentionCutoff(now, retentionDays) {
  return isoDay(Date.parse(`${isoDay(now)}T00:00:00Z`) - Number(retentionDays || 0) * DAY_MS);
}

/**
 * What the console shows for an item (alias `i`). A sample item stays claimable for everyone, so its stored status
 * never changes; the console shows its latest real claim instead (claimed or handed over), until a reset removes it.
 */
const EFFECTIVE_STATUS = `CASE WHEN i.is_seed = 1 THEN COALESCE((
    SELECT CASE WHEN c.handed_over_at IS NULL THEN 'claimed' ELSE 'handed_over' END FROM claims c
     WHERE c.candidate_id = i.candidate_id AND c.is_seed = 0 ORDER BY c.issued_at DESC, c.created_at DESC, c.rowid DESC LIMIT 1
  ), 'stored') ELSE i.status END`;

function displayStatus(row, cutoff) {
  if (row.is_seed === 1) return row.eff_status || "stored";
  if (row.status === "stored" && row.found_date < cutoff) return "expired";
  return row.status;
}

function claimView(row, session) {
  const masked = Boolean(session.isDemo);
  return {
    claimCode: row.claim_code,
    candidateId: row.candidate_id,
    title: row.title || "",
    issuedAt: row.issued_at,
    receiptHash: row.receipt_hash,
    claimantName: masked ? maskName(row.claimant_name) : row.claimant_name,
    claimantContact: masked ? maskContact(row.claimant_contact) : row.claimant_contact,
    masked,
    via: String(row.caller_origin || "").startsWith("desk:") ? "desk" : row.caller_origin === "seed" ? "sample" : "online",
    handedOverAt: row.handed_over_at || null,
    isSeed: row.is_seed === 1,
  };
}

function base64ToBytes(text) {
  try {
    const bin = atob(String(text || ""));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function isWebp(bytes) {
  const tag = (o) => String.fromCharCode(...bytes.slice(o, o + 4));
  return bytes.length >= 12 && tag(0) === "RIFF" && tag(8) === "WEBP";
}

function randomId(prefix) {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return `${prefix}${Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")}`;
}

async function logEvent(db, now, kind, staffId, candidateId = null, detail = "") {
  await db.run("INSERT INTO events (at, kind, staff_id, candidate_id, detail) VALUES (?, ?, ?, ?, ?)", now(), kind, staffId, candidateId, detail);
}

// ---------------------------------------------------------------- demo scope

const DEMO_OFF_LIMITS = "The demo account can only open sealed details on sample items and items it logged.";
const DEMO_SCOPED_ITEMS = "SELECT candidate_id FROM items WHERE is_seed = 1 OR created_by IN (SELECT id FROM staff WHERE is_demo = 1)";

/** Demo sessions may act only on sample items and items a demo session logged, never on real staff items. */
async function demoMayTouch(db, row) {
  if (row.is_seed === 1) return true;
  const by = await db.first("SELECT is_demo FROM staff WHERE id = ?", row.created_by);
  return by?.is_demo === 1;
}

// ---------------------------------------------------------------- reset

/**
 * Deletes what demo sessions created, and online or demo-desk claims on sample and demo-made items, and puts the
 * sample items' title, notes and picture back, whoever edited them. Never touches staff, sessions, or a real staff
 * item with its claims, attempts and audit trail.
 * @param {{ seed?: object, photos?: Map<string, Uint8Array>, now: () => number }} options
 */
export async function resetDemo(db, { seed, photos, now }) {
  const t = now();
  const demoIds = "SELECT id FROM staff WHERE is_demo = 1";
  await db.batch([
    { sql: `DELETE FROM photos WHERE id IN (SELECT photo_id FROM items WHERE is_seed = 0 AND created_by IN (${demoIds}))`, params: [] },
    { sql: `DELETE FROM claims WHERE candidate_id IN (SELECT candidate_id FROM items WHERE is_seed = 0 AND created_by IN (${demoIds}))`, params: [] },
    { sql: `DELETE FROM items WHERE is_seed = 0 AND created_by IN (${demoIds})`, params: [] },
    {
      sql: `DELETE FROM claims WHERE is_seed = 0 AND candidate_id IN (${DEMO_SCOPED_ITEMS})
              AND (caller_origin NOT LIKE 'desk:%' OR substr(caller_origin, 6) IN (${demoIds}))`,
      params: [],
    },
    {
      sql: `UPDATE items SET status = 'stored' WHERE is_seed = 0 AND status = 'claimed'
              AND created_by IN (${demoIds}) AND candidate_id NOT IN (SELECT candidate_id FROM claims)`,
      params: [],
    },
    { sql: `UPDATE claims SET handed_over_at = NULL, handed_over_by = NULL WHERE is_seed = 1 AND handed_over_by IN (${demoIds})`, params: [] },
    { sql: `DELETE FROM claim_attempts WHERE candidate_id IN (${DEMO_SCOPED_ITEMS}) OR candidate_id NOT IN (SELECT candidate_id FROM items)`, params: [] },
    {
      sql: `DELETE FROM events WHERE at < ? AND (staff_id IN (${demoIds}) OR candidate_id IS NULL
              OR candidate_id IN (${DEMO_SCOPED_ITEMS}) OR candidate_id NOT IN (SELECT candidate_id FROM items))`,
      params: [t],
    },
    ...seedRestoreStatements(seed, photos, t),
    { sql: "INSERT OR REPLACE INTO meta (key, value) VALUES ('last_reset_at', ?)", params: [String(t)] },
  ]);
}

/** Runs resetDemo when 24 hours have passed; checks at most once a minute per isolate. */
export function createAutoReset() {
  let lastCheck = -Infinity;
  return async function maybeReset(db, options) {
    const t = options.now();
    if (t - lastCheck < 60_000) return false;
    lastCheck = t;
    const last = Number((await readMeta(db, "last_reset_at")) || 0);
    if (t - last < RESET_EVERY_MS) return false;
    await resetDemo(db, options);
    return true;
  };
}

// ---------------------------------------------------------------- intake

/** The venue's ID prefix: whatever its seed items use (WG, AF, LA), else two letters of venueId. */
function itemPrefix(config, ids) {
  for (const { candidate_id: id } of ids) {
    const m = /^([A-Z]{2,4})-\d+$/.exec(id);
    if (m) return m[1];
  }
  return String(config?.venueId || "VN").replace(/[^a-z]/gi, "").slice(0, 2).toUpperCase() || "VN";
}

/** Same checks and messages the old Staff Vault Console used, plus a title and an optional WebP photo. */
/** A WebP photo from the console ({ mime, base64, width, height }), or null when none was sent. */
function checkPhoto(p) {
  if (p === undefined || p === null) return { ok: true, photo: null };
  const bytes = p && p.mime === "image/webp" ? base64ToBytes(p.base64) : null;
  if (!bytes || !isWebp(bytes)) return { ok: false, field: "photo", reason: "The photo must be a WebP image." };
  if (bytes.length > MAX_PHOTO_BYTES) return { ok: false, field: "photo", reason: "This photo is too large. Try a smaller one." };
  return { ok: true, photo: { bytes, width: Math.max(0, Math.min(10_000, Number(p.width) || 0)), height: Math.max(0, Math.min(10_000, Number(p.height) || 0)) } };
}

/**
 * Edits staff may make to an existing item: the title, the staff notes and the photo. What the blind search reads
 * (category, colors, keywords, found date) and the sealed question stay as logged. A field left out stays unchanged.
 * @returns {{ ok: true, title?: string, staffNotes?: string, photo: object | null, removePhoto: boolean } | { ok: false, field: string, reason: string }}
 */
export function checkEdit(raw) {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = { ok: true, photo: null, removePhoto: input.removePhoto === true };
  if (input.title !== undefined) {
    const title = String(input.title ?? "").trim();
    if (!title) return { ok: false, field: "title", reason: "Enter a short title." };
    out.title = title.slice(0, 60);
  }
  if (input.staffNotes !== undefined) out.staffNotes = String(input.staffNotes ?? "").trim().slice(0, 140);
  const photoCheck = checkPhoto(input.photo);
  if (!photoCheck.ok) return photoCheck;
  out.photo = photoCheck.photo;
  return out;
}

export function checkIntake(raw) {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const category = String(input.category ?? "").trim().toLowerCase();
  if (!ITEM_CATEGORIES.includes(category)) return { ok: false, field: "category", reason: "Select a valid item category." };
  const colors = String(input.color ?? "").split(/[,/]+/).map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 4);
  if (colors.length === 0 || colors[0].length < 2 || colors.some((c) => c.length > 32)) {
    return { ok: false, field: "color", reason: "Enter a primary color (at least 2 characters)." };
  }
  const foundDate = String(input.foundDate ?? "").trim();
  if (!isCalendarDate(foundDate)) return { ok: false, field: "foundDate", reason: "Enter a valid calendar date (YYYY-MM-DD)." };
  const challengePrompt = String(input.challengePrompt ?? "").trim();
  if (challengePrompt.length < 8 || challengePrompt.length > 180) {
    return { ok: false, field: "challengePrompt", reason: "Enter a clear verification question (8–180 characters)." };
  }
  const secretTokens = normalizeText(input.secretAnswer).split(" ").filter((t) => t.length >= 2);
  if (secretTokens.length === 0 || String(input.secretAnswer ?? "").length > 100) {
    return { ok: false, field: "secretAnswer", reason: "Enter the sealed secret answer (at least one 2+ char word/code)." };
  }
  const title = String(input.title ?? "").trim().slice(0, 60) || `${colors[0][0].toUpperCase()}${colors[0].slice(1)} ${category}`;
  const keywords = String(input.keywords ?? "").split(/[\s,]+/).map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 8);
  const photoCheck = checkPhoto(input.photo);
  if (!photoCheck.ok) return photoCheck;
  const photo = photoCheck.photo;
  return {
    ok: true,
    item: {
      title,
      category,
      colors,
      keywords,
      foundDate,
      challengePrompt,
      secretTokenGroups: secretTokens.slice(0, 4).map((tok) => [tok]),
      venueDesk: String(input.venueDesk ?? "").trim().slice(0, 120),
      staffNotes: String(input.staffNotes ?? "").trim().slice(0, 140),
      internalDescription: String(input.internalDescription ?? "").trim().slice(0, 200),
    },
    photo,
  };
}

// ---------------------------------------------------------------- routes

/** The next free ID for an item logged at this desk, such as WG-211. */
async function nextCandidateId(db, config) {
  const ids = await db.all("SELECT candidate_id FROM items ORDER BY is_seed DESC, candidate_id");
  const prefix = itemPrefix(config, ids);
  let max = 100;
  for (const { candidate_id: id } of ids) {
    const m = /^([A-Z]{2,4})-(\d+)$/.exec(id);
    if (m && m[1] === prefix) max = Math.max(max, Number(m[2]));
  }
  return `${prefix}-${max + 1}`;
}

/**
 * Staff routes (/api/staff/* and /media/*). ctx: { request, url, method, db, config, now, service }.
 * @param {{ staffId: string, displayName: string, isDemo: boolean }} session
 */
export async function staffRoute(ctx, session) {
  const { request, url, method, db, config, seed, photos, now, service } = ctx;
  const path = url.pathname;
  const cutoff = retentionCutoff(now(), config?.retentionDays);

  if (path.startsWith("/media/")) {
    if (method !== "GET") return refuse(405, "This method is not allowed here.");
    let photoId;
    try {
      photoId = decodeURIComponent(path.slice(7));
    } catch {
      return refuse(404, "Not found.");
    }
    const row = await db.first("SELECT mime, bytes FROM photos WHERE id = ?", photoId);
    if (!row) return refuse(404, "Not found.");
    return new Response(toBytes(row.bytes), {
      status: 200,
      headers: { "Content-Type": row.mime, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" },
    });
  }

  const sub = path.slice("/api/staff/".length).split("/").map(decodeURIComponent);
  if (method === "POST" && !sameOrigin(request)) return refuse(403, "This vault only answers its own pages.");

  // GET /api/staff/overview
  if (sub[0] === "overview" && sub.length === 1) {
    if (method !== "GET") return refuse(405, "This method is not allowed here.");
    const one = async (sql, ...p) => Number((await db.first(sql, ...p))?.n || 0);
    const dayStart = Date.parse(`${isoDay(now())}T00:00:00Z`);
    const counts = {
      stored: await one(`SELECT COUNT(*) AS n FROM items i WHERE ${EFFECTIVE_STATUS} = 'stored' AND (i.is_seed = 1 OR i.found_date >= ?)`, cutoff),
      awaiting: await one(
        "SELECT COUNT(*) AS n FROM items i WHERE i.status = 'stored' AND (i.is_seed = 1 OR i.found_date >= ?) AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.candidate_id = i.candidate_id)",
        cutoff
      ),
      claimed: await one("SELECT COUNT(*) AS n FROM claims WHERE handed_over_at IS NULL"),
      handedOver: await one("SELECT COUNT(*) AS n FROM claims WHERE handed_over_at IS NOT NULL"),
      locked: await one("SELECT COUNT(*) AS n FROM claim_attempts WHERE locked = 1"),
    };
    const soon = isoDay(Date.parse(`${cutoff}T00:00:00Z`) + 7 * DAY_MS);
    const near = await db.all(
      "SELECT candidate_id, title, found_date FROM items WHERE is_seed = 0 AND status = 'stored' AND found_date >= ? AND found_date <= ? ORDER BY found_date LIMIT 10",
      cutoff, soon
    );
    const recent = await db.all(
      `SELECT e.at, e.kind, e.candidate_id, st.display_name FROM events e LEFT JOIN staff st ON st.id = e.staff_id
         WHERE e.kind != 'search' ORDER BY e.at DESC, e.id DESC LIMIT 10`
    );
    return json(200, {
      ok: true,
      counts,
      nearRetention: near.map((r) => ({
        candidateId: r.candidate_id,
        title: r.title,
        daysLeft: Math.round((Date.parse(`${r.found_date}T00:00:00Z`) - Date.parse(`${cutoff}T00:00:00Z`)) / DAY_MS),
      })),
      recent: recent.map((r) => ({ at: r.at, kind: r.kind, candidateId: r.candidate_id, staff: r.display_name || null })),
      searchesToday: await one("SELECT COUNT(*) AS n FROM events WHERE kind = 'search' AND at >= ?", dayStart),
      isDemo: session.isDemo,
    });
  }

  // /api/staff/items
  if (sub[0] === "items" && sub.length === 1) {
    if (method === "GET") {
      const q = url.searchParams;
      const status = q.get("status") || "";
      if (status && !STATUSES.includes(status)) return refuse(400, "Unknown status filter.", { field: "status" });
      const where = [];
      const params = [];
      const text = (q.get("q") || "").trim().slice(0, 60);
      if (text) {
        where.push("(candidate_id LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\' OR keywords LIKE ? ESCAPE '\\' OR colors LIKE ? ESCAPE '\\')");
        const like = `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        params.push(like, like, like, like);
      }
      if (q.get("category")) {
        where.push("category = ?");
        params.push(q.get("category").trim().toLowerCase());
      }
      if (q.get("color")) {
        where.push("colors LIKE ? ESCAPE '\\'");
        params.push(`%"${q.get("color").trim().toLowerCase().replace(/[\\%_"]/g, "")}"%`);
      }
      if (q.get("from")) {
        where.push("found_date >= ?");
        params.push(q.get("from"));
      }
      if (q.get("to")) {
        where.push("found_date <= ?");
        params.push(q.get("to"));
      }
      if (status === "expired") {
        where.push("is_seed = 0 AND status = 'stored' AND found_date < ?");
        params.push(cutoff);
      } else if (status === "stored") {
        where.push(`${EFFECTIVE_STATUS} = 'stored' AND (is_seed = 1 OR found_date >= ?)`);
        params.push(cutoff);
      } else if (status) {
        where.push(`${EFFECTIVE_STATUS} = ?`);
        params.push(status);
      }
      const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
      const limit = Math.max(1, Math.min(60, Number(q.get("limit")) || 30));
      const offset = Math.max(0, Number(q.get("offset")) || 0);
      const total = Number((await db.first(`SELECT COUNT(*) AS n FROM items i ${clause}`, ...params))?.n || 0);
      const rows = await db.all(
        `SELECT i.candidate_id, i.title, i.category, i.colors, i.found_date, i.status, i.photo_id, i.is_seed, ${EFFECTIVE_STATUS} AS eff_status,
                (SELECT COUNT(*) FROM claims c WHERE c.candidate_id = i.candidate_id) AS claim_count
           FROM items i ${clause} ORDER BY i.found_date DESC, i.candidate_id LIMIT ? OFFSET ?`,
        ...params, limit, offset
      );
      return json(200, {
        ok: true,
        total,
        items: rows.map((r) => ({
          candidateId: r.candidate_id,
          title: r.title,
          category: r.category,
          colors: parseJson(r.colors, []),
          foundDate: r.found_date,
          status: displayStatus(r, cutoff),
          photoId: r.photo_id || null,
          isSeed: r.is_seed === 1,
          claimCount: Number(r.claim_count || 0),
        })),
      });
    }
    if (method !== "POST") return refuse(405, "This method is not allowed here.");
    const body = await readJson(request, INTAKE_BODY_BYTES);
    if (!body.ok) return body.response;
    const check = checkIntake(body.value);
    if (!check.ok) return json(400, check);
    const it = check.item;
    // Two desks logging at once read the same highest ID. The batch is atomic, so the one that loses the
    // primary key writes nothing (photo included) and tries again with a fresh number.
    for (let attempt = 1; ; attempt += 1) {
      const candidateId = await nextCandidateId(db, config);
      const photoId = check.photo ? randomId("p") : null;
      const statements = [];
      if (check.photo) {
        statements.push({
          sql: "INSERT INTO photos (id, mime, bytes, width, height, is_seed, created_at) VALUES (?, 'image/webp', ?, ?, ?, 0, ?)",
          params: [photoId, check.photo.bytes, check.photo.width, check.photo.height, now()],
        });
      }
      statements.push(
        {
          sql: `INSERT INTO items (candidate_id, title, category, colors, keywords, found_date, venue_desk, challenge_prompt, secret_groups,
                  internal_description, staff_notes, status, photo_id, created_at, created_by, is_seed)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'stored', ?, ?, ?, 0)`,
          params: [
            candidateId, it.title, it.category, JSON.stringify(it.colors), JSON.stringify(it.keywords), it.foundDate,
            it.venueDesk || config?.pickupDesk || "Lost & Found Desk", it.challengePrompt, JSON.stringify(it.secretTokenGroups),
            it.internalDescription, it.staffNotes || "Logged at the desk.", photoId, now(), session.staffId,
          ],
        },
        { sql: "INSERT INTO events (at, kind, staff_id, candidate_id, detail) VALUES (?, 'intake', ?, ?, '')", params: [now(), session.staffId, candidateId] }
      );
      try {
        await db.batch(statements);
      } catch (err) {
        if (attempt >= 5 || !/unique|primary key|constraint/i.test(String(err?.message || err))) throw err;
        continue;
      }
      return json(200, { ok: true, item: { candidateId, title: it.title, photoId } });
    }
  }

  // /api/staff/items/:id[/action]
  if (sub[0] === "items" && (sub.length === 2 || sub.length === 3)) {
    const id = String(sub[1] || "").trim().toUpperCase();
    const row = await db.first(`SELECT i.*, ${EFFECTIVE_STATUS} AS eff_status FROM items i WHERE i.candidate_id = ?`, id);
    if (!row) return refuse(404, `No vault record found for ID "${id}".`);
    const action = sub[2] || "";
    const demoBlocked = session.isDemo && !(await demoMayTouch(db, row));

    if (!action) {
      if (method !== "GET") return refuse(405, "This method is not allowed here.");
      const attempts = await db.all(
        "SELECT visitor_key, attempts, locked, last_attempt_at FROM claim_attempts WHERE candidate_id = ? ORDER BY last_attempt_at LIMIT 50",
        id
      );
      const claims = await db.all(
        "SELECT c.*, i.title FROM claims c JOIN items i ON i.candidate_id = c.candidate_id WHERE c.candidate_id = ? ORDER BY c.issued_at DESC LIMIT 50",
        id
      );
      const history = await db.all(
        `SELECT e.at, e.kind, st.display_name FROM events e LEFT JOIN staff st ON st.id = e.staff_id
           WHERE e.candidate_id = ? ORDER BY e.at DESC, e.id DESC LIMIT 30`,
        id
      );
      let traveler = 0;
      return json(200, {
        ok: true,
        item: {
          candidateId: row.candidate_id,
          title: row.title,
          category: row.category,
          colors: parseJson(row.colors, []),
          keywords: parseJson(row.keywords, []),
          foundDate: row.found_date,
          venueDesk: row.venue_desk,
          challengePrompt: row.challenge_prompt,
          staffNotes: demoBlocked ? null : row.staff_notes,
          status: displayStatus(row, cutoff),
          photoId: row.photo_id || null,
          isSeed: row.is_seed === 1,
          createdAt: row.created_at,
          secret: { hidden: true },
          attempts: attempts.map((a) => ({
            who: a.visitor_key === "item" ? "Any traveler" : String(a.visitor_key).startsWith("desk:") ? "At the desk" : `Traveler ${(traveler += 1)}`,
            attempts: Number(a.attempts),
            locked: a.locked === 1,
            lastAttemptAt: a.last_attempt_at,
          })),
          claims: claims.map((c) => claimView(c, session)),
          history: history.map((h) => ({ at: h.at, kind: h.kind, staff: h.display_name || null })),
        },
      });
    }

    if (method !== "POST") return refuse(405, "This method is not allowed here.");
    if (action === "edit") {
      const body = await readJson(request, INTAKE_BODY_BYTES);
      if (!body.ok) return body.response;
      const edit = checkEdit(body.value);
      if (!edit.ok) return json(400, edit);
      const title = edit.title ?? row.title;
      const staffNotes = edit.staffNotes ?? row.staff_notes;
      let photoId = row.photo_id || null;
      const statements = [];
      if (edit.photo || edit.removePhoto) {
        const old = photoId;
        photoId = edit.photo ? randomId("p") : null;
        if (edit.photo) {
          statements.push({
            sql: "INSERT INTO photos (id, mime, bytes, width, height, is_seed, created_at) VALUES (?, 'image/webp', ?, ?, ?, 0, ?)",
            params: [photoId, edit.photo.bytes, edit.photo.width, edit.photo.height, now()],
          });
        }
        if (old) {
          statements.push({
            sql: "DELETE FROM photos WHERE id = ? AND id NOT IN (SELECT photo_id FROM items WHERE photo_id IS NOT NULL AND candidate_id <> ?)",
            params: [old, id],
          });
        }
      }
      statements.push(
        { sql: "UPDATE items SET title = ?, staff_notes = ?, photo_id = ? WHERE candidate_id = ?", params: [title, staffNotes, photoId, id] },
        { sql: "INSERT INTO events (at, kind, staff_id, candidate_id, detail) VALUES (?, 'edit', ?, ?, '')", params: [now(), session.staffId, id] }
      );
      await db.batch(statements);
      return json(200, { ok: true, item: { candidateId: id, title, photoId } });
    }
    if (demoBlocked && ["reveal", "unlock", "handover"].includes(action)) return refuse(403, DEMO_OFF_LIMITS);
    if (action === "reveal") {
      await logEvent(db, now, "reveal", session.staffId, id);
      const groups = parseJson(row.secret_groups, []);
      return json(200, {
        ok: true,
        secretAnswer: groups.map((g) => (Array.isArray(g) ? g.join(" / ") : String(g))).join(" + "),
        internalDescription: row.internal_description || "",
      });
    }
    if (action === "unlock") {
      await db.run("DELETE FROM claim_attempts WHERE candidate_id = ?", id);
      await logEvent(db, now, "unlock", session.staffId, id);
      return json(200, { ok: true });
    }
    if (action === "handover") {
      const body = await readJson(request, 1024);
      if (!body.ok) return body.response;
      const code = String(body.value?.claimCode || "").trim();
      const claim = await db.first("SELECT claim_code, handed_over_at FROM claims WHERE claim_code = ? AND candidate_id = ?", code, id);
      if (!claim) return refuse(404, "That claim code does not belong to this item.", { field: "claimCode" });
      if (claim.handed_over_at) return refuse(409, "This claim was already handed over.");
      const statements = [
        { sql: "UPDATE claims SET handed_over_at = ?, handed_over_by = ? WHERE claim_code = ?", params: [new Date(now()).toISOString(), session.staffId, code] },
        { sql: "INSERT INTO events (at, kind, staff_id, candidate_id, detail) VALUES (?, 'handover', ?, ?, ?)", params: [now(), session.staffId, id, code] },
      ];
      if (row.is_seed !== 1) statements.push({ sql: "UPDATE items SET status = 'handed_over' WHERE candidate_id = ?", params: [id] });
      await db.batch(statements);
      return json(200, { ok: true });
    }
    return refuse(404, "Not found.");
  }

  // /api/staff/claims
  if (sub[0] === "claims" && sub.length === 1) {
    if (method === "GET") {
      const rows = await db.all(
        "SELECT c.*, i.title FROM claims c LEFT JOIN items i ON i.candidate_id = c.candidate_id ORDER BY c.issued_at DESC LIMIT 100"
      );
      return json(200, { ok: true, claims: rows.map((r) => claimView(r, session)) });
    }
    if (method !== "POST") return refuse(405, "This method is not allowed here.");
    const body = await readJson(request, 4 * 1024);
    if (!body.ok) return body.response;
    if (session.isDemo) {
      const target = await db.first("SELECT is_seed, created_by FROM items WHERE candidate_id = ?", String(body.value?.candidateId || "").trim().toUpperCase());
      if (target && !(await demoMayTouch(db, target))) return refuse(403, DEMO_OFF_LIMITS);
    }
    const desk = `desk:${session.staffId}`;
    const res = await service.claim(body.value, { visitorKey: desk, callerOrigin: desk });
    const status = res.ok ? 200 : res.code === "not_found" ? 404 : res.code === "already_claimed" ? 409 : 400;
    return json(status, res);
  }

  // POST /api/staff/demo/reset
  if (sub[0] === "demo" && sub[1] === "reset" && sub.length === 2) {
    if (method !== "POST") return refuse(405, "This method is not allowed here.");
    if (!session.isDemo) return refuse(403, "Only the demo account can reset the demo vault.");
    await resetDemo(db, { seed, photos, now });
    return json(200, { ok: true });
  }

  return refuse(404, "Not found.");
}
